// Passkey (WebAuthn) authentication.
//
//   GET  /api/auth?action=me               -> { authed, hasCredentials }
//   POST /api/auth?action=login-options    -> WebAuthn authentication options
//   POST /api/auth?action=login-verify     -> verify assertion, start session
//   POST /api/auth?action=register-options -> WebAuthn registration options (ONLY while no device is registered)
//   POST /api/auth?action=register-verify  -> verify attestation, save credential, start session
//   POST /api/auth?action=logout
//
// The camera snapshots, the security log (/security) and address blocking were
// removed at the owner's request on 2026-11-24.
//
// Registration is first-device-only: once one passkey exists, registration is
// permanently closed (enforced with a guarded INSERT). To reset, delete the
// rows in wa_credentials.
//
// The WebAuthn challenge is kept server-side (wa_challenges, 5 minutes) under a
// random id that rides in a short-lived cookie; it is deleted the moment it is
// used, so an answer to it can be replayed never, not even within the 5 minutes.
// Failed sign-ins are counted per address (auth_fails): 10 in 10 minutes -> 429.
// Logging out and resetting move the session epoch on (util.js), which ends
// every session made before, on every device. Signing in from a laptop shows the
// browser's QR code for the iPhone automatically (hybrid transport).
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from "@simplewebauthn/server";
import { db } from "./_lib/db.js";
import {
  withErrors, json, rp, parseCookies, setCookie, clearCookie,
  createSession, destroySession, isAuthed, safeEqual, bumpSessionEpoch, cleanText,
} from "./_lib/util.js";
import crypto from "node:crypto";

const RP_NAME = "Ahmed Tarek — Admin";
const CHALLENGE_COOKIE = "wa_challenge";
const CHALLENGE_TTL_MS = 5 * 60 * 1000;

async function saveChallenge(sql, res, type, challenge) {
  const id = crypto.randomBytes(24).toString("base64url");
  await sql`DELETE FROM wa_challenges WHERE expires_at < now() - interval '1 hour'`;
  await sql`INSERT INTO wa_challenges (id, type, challenge, expires_at)
    VALUES (${id}, ${type}, ${challenge}, now() + ${CHALLENGE_TTL_MS / 1000} * interval '1 second')`;
  setCookie(res, CHALLENGE_COOKIE, id, CHALLENGE_TTL_MS / 1000);
}

// one use only: the row is deleted as it is read, so a second answer to it finds nothing
async function readChallenge(sql, req, res, type) {
  const id = String(parseCookies(req)[CHALLENGE_COOKIE] || "");
  clearCookie(res, CHALLENGE_COOKIE);
  if (!id || id.length > 100) return null;
  const [row] = await sql`DELETE FROM wa_challenges WHERE id = ${id} RETURNING type, challenge, expires_at > now() AS live`;
  if (!row || !row.live || row.type !== type) return null;
  return row.challenge;
}

const MAX_FAILS = 10; // per address, per 10 minutes
const ipOf = (req) => String(req.headers["x-real-ip"] || String(req.headers["x-forwarded-for"] || "").split(",")[0] || "").trim().slice(0, 64) || "?";
async function tooManyFails(sql, ip) {
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM auth_fails WHERE ip = ${ip} AND at > now() - interval '10 minutes'`;
  return n >= MAX_FAILS;
}
async function failed(sql, ip) {
  await sql`DELETE FROM auth_fails WHERE at < now() - interval '1 day'`;
  await sql`INSERT INTO auth_fails (ip) VALUES (${ip})`;
}

const LOCKED_MSG = "Setup is locked — the admin device is already registered";

async function credentialCount(sql) {
  const [{ count }] = await sql`SELECT count(*)::int AS count FROM wa_credentials`;
  return count;
}

export default withErrors(async (req, res) => {
  const action = req.query.action;
  const { rpID, origin } = rp(req);
  const body = req.body || {};

  if (action === "me" && req.method === "GET") {
    // hasCredentials stays public on purpose: the sign-in page needs it to choose between "set up" and
    // "log in", and register-options answers the same question (403 vs 200) to anyone anyway.
    const sql = await db();
    const [{ any }] = await sql`SELECT EXISTS (SELECT 1 FROM wa_credentials) AS any`;
    return json(res, 200, { authed: isAuthed(req), hasCredentials: !!any });
  }

  if (req.method !== "POST") return json(res, 405, { error: "Method not allowed" });

  if (action === "logout") {
    // only a signed-in logout ends the sessions everywhere: a stranger posting here cannot sign the owner out
    if (isAuthed(req)) await bumpSessionEpoch();
    destroySession(res);
    return json(res, 200, { ok: true });
  }

  // Recovery: wipe registered passkeys (client data untouched) so a new device
  // can register. Needs the ADMIN_RESET_SECRET env var; used for lost/replaced
  // phones. curl -X POST '.../api/auth?action=reset' -H 'Content-Type: application/json' -d '{"secret":"…"}'
  if (action === "reset") {
    const expected = process.env.ADMIN_RESET_SECRET;
    if (!expected || !safeEqual(String(body.secret || ""), expected)) {
      return json(res, 403, { error: "Not allowed" });
    }
    const sql = await db();
    await sql`DELETE FROM wa_credentials`;
    await bumpSessionEpoch();
    destroySession(res);
    return json(res, 200, { ok: true, message: "Passkeys wiped — first-time setup is open again" });
  }

  if (action === "login-options") {
    const sql = await db();
    const options = await generateAuthenticationOptions({ rpID, userVerification: "required" });
    await saveChallenge(sql, res, "auth", options.challenge);
    return json(res, 200, options);
  }

  if (action === "login-verify") {
    const sql = await db();
    const ip = ipOf(req);
    if (await tooManyFails(sql, ip)) return json(res, 429, { error: "Too many tries — wait a few minutes and try again" });
    const challenge = await readChallenge(sql, req, res, "auth");
    if (!challenge) { await failed(sql, ip); return json(res, 400, { error: "Challenge expired — try again" }); }
    const credId = typeof body.response?.id === "string" ? body.response.id.slice(0, 1024) : "";
    const rows = credId ? await sql`SELECT * FROM wa_credentials WHERE id = ${credId}` : [];
    if (!rows.length) { await failed(sql, ip); return json(res, 401, { error: "Unknown passkey" }); }
    const cred = rows[0];

    let verification;
    try {
      verification = await verifyAuthenticationResponse({
        response: body.response,
        expectedChallenge: challenge,
        expectedOrigin: origin,
        expectedRPID: rpID,
        credential: {
          id: cred.id,
          publicKey: Buffer.from(cred.public_key, "base64url"),
          counter: Number(cred.counter),
          transports: cred.transports ? JSON.parse(cred.transports) : undefined,
        },
        requireUserVerification: true,
      });
    } catch (e) {
      verification = { verified: false };
    }
    if (!verification.verified) { await failed(sql, ip); return json(res, 401, { error: "Passkey verification failed" }); }

    await sql`UPDATE wa_credentials SET counter = ${verification.authenticationInfo.newCounter} WHERE id = ${cred.id}`;
    await createSession(res);
    return json(res, 200, { ok: true });
  }

  if (action === "register-options") {
    const sql = await db();
    if ((await credentialCount(sql)) > 0) return json(res, 403, { error: LOCKED_MSG });
    const options = await generateRegistrationOptions({
      rpName: RP_NAME,
      rpID,
      userName: "admin",
      userDisplayName: "Admin",
      attestationType: "none",
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
    });
    // Prefer the phone/QR flow on desktop browsers so password-manager
    // extensions (LastPass etc.) don't grab the passkey. Safari on iPhone
    // ignores hints and uses Face ID locally, which is what we want.
    options.hints = ["hybrid", "client-device"];
    await saveChallenge(sql, res, "reg", options.challenge);
    return json(res, 200, options);
  }

  if (action === "register-verify") {
    const sql = await db();
    const challenge = await readChallenge(sql, req, res, "reg");
    if (!challenge) return json(res, 400, { error: "Challenge expired — try again" });

    let verification;
    try {
      verification = await verifyRegistrationResponse({
        response: body.response,
        expectedChallenge: challenge,
        expectedOrigin: origin,
        expectedRPID: rpID,
        requireUserVerification: true,
      });
    } catch { verification = { verified: false }; }
    if (!verification.verified) return json(res, 400, { error: "Registration failed" });

    const { credential } = verification.registrationInfo;
    const label = cleanText(body.label, 60) || "admin device";
    // guarded insert: succeeds only while the table is empty, so exactly one
    // device can ever register — no race, no way to add a second passkey
    const inserted = await sql`INSERT INTO wa_credentials (id, public_key, counter, transports, label)
      SELECT ${credential.id}, ${Buffer.from(credential.publicKey).toString("base64url")},
             ${credential.counter}, ${JSON.stringify(credential.transports || [])},
             ${label}
      WHERE NOT EXISTS (SELECT 1 FROM wa_credentials)
      RETURNING id`;
    if (!inserted.length) return json(res, 403, { error: LOCKED_MSG });
    await createSession(res);
    return json(res, 200, { ok: true });
  }

  return json(res, 400, { error: "Unknown action" });
});
