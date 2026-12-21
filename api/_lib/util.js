// Shared helpers for the admin API: signed cookies, auth guard, request/response utils.
import crypto from "node:crypto";

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s) throw new Error("SESSION_SECRET env var is not set");
  return s;
}

function hmac(body) {
  return crypto.createHmac("sha256", secret()).update(body).digest("base64url");
}

/** Sign a JSON payload into a tamper-proof token: base64url(json).hmac */
export function sign(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${hmac(body)}`;
}

/** Verify a token produced by sign(). Returns the payload or null (bad sig / expired). */
export function verifyToken(token) {
  if (!token || typeof token !== "string") return null;
  const dot = token.lastIndexOf(".");
  if (dot < 1) return null;
  const body = token.slice(0, dot);
  const mac = token.slice(dot + 1);
  const expect = hmac(body);
  const a = Buffer.from(mac);
  const b = Buffer.from(expect);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString());
    if (payload.exp && Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

/** Constant-time string comparison (for the setup secret). */
export function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const ha = crypto.createHash("sha256").update(a).digest();
  const hb = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

export function parseCookies(req) {
  const out = {};
  const raw = req.headers.cookie || "";
  for (const part of raw.split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export function setCookie(res, name, value, maxAgeSec) {
  const secure = process.env.NODE_ENV !== "development";
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAgeSec}`,
  ];
  if (secure) parts.push("Secure");
  const prev = res.getHeader("Set-Cookie");
  const list = prev ? (Array.isArray(prev) ? prev : [prev]) : [];
  res.setHeader("Set-Cookie", [...list, parts.join("; ")]);
}

export function clearCookie(res, name) {
  setCookie(res, name, "", 0);
}

/** Relying-party info derived from the request host. */
export function rp(req) {
  const host = req.headers["x-forwarded-host"] || req.headers.host || "localhost";
  const rpID = String(host).split(":")[0];
  const proto = req.headers["x-forwarded-proto"] || (rpID === "localhost" ? "http" : "https");
  return { rpID, origin: `${proto}://${host}` };
}

const SESSION_COOKIE = "admin_session";
// One hour, on the owner's instruction (2026-11-18): the tools hold client
// records and personal finances, so a device left open should lock itself
// quickly. The passkey is one tap, so signing in again is cheap.
const SESSION_TTL_MS = 60 * 60 * 1000; // 1 hour

// The session epoch (app_settings 'session_epoch'): every session token carries the epoch it was made in,
// and logging out or resetting the passkeys moves the epoch on, so every token made before stops working at
// once (the token itself is stateless and would otherwise live out its hour). A database that never had an
// epoch is at "0", and only then are the older tokens that carry none still accepted — so the deploy that
// brings this in does not sign anyone out, and the first logout or reset after it ends those tokens too.
const EPOCH_KEY = "session_epoch";
async function readEpoch() {
  const { db } = await import("./db.js");
  const sql = await db();
  const [row] = await sql`SELECT value FROM app_settings WHERE key = ${EPOCH_KEY}`;
  return row ? String(row.value) : "0";
}

/** Move the epoch on: every session made before this moment ends. */
export async function bumpSessionEpoch() {
  const { db } = await import("./db.js");
  const sql = await db();
  await sql`INSERT INTO app_settings (key, value) VALUES (${EPOCH_KEY}, '1')
    ON CONFLICT (key) DO UPDATE SET value = ((CASE WHEN app_settings.value ~ '^[0-9]+$' THEN app_settings.value::bigint ELSE 0 END) + 1)::text`;
}

export async function createSession(res) {
  const token = sign({ t: "sess", ep: await readEpoch(), exp: Date.now() + SESSION_TTL_MS });
  setCookie(res, SESSION_COOKIE, token, SESSION_TTL_MS / 1000);
}

export function destroySession(res) {
  clearCookie(res, SESSION_COOKIE);
}

function sessionPayload(req) {
  const payload = verifyToken(parseCookies(req)[SESSION_COOKIE]);
  return payload && payload.t === "sess" ? payload : null;
}

/** Checks the session against the current epoch, once per request (withErrors calls it before the handler). */
export async function checkSession(req) {
  if (req.__sess !== undefined) return req.__sess;
  const payload = sessionPayload(req);
  if (!payload) return (req.__sess = false);
  const ep = await readEpoch();
  return (req.__sess = payload.ep === undefined ? ep === "0" : String(payload.ep) === ep);
}

export function isAuthed(req) {
  // withErrors has already weighed the token against the epoch; a caller outside it gets the strict answer
  if (req.__sess !== undefined) return req.__sess;
  return false;
}

/** Guard: responds 401 and returns false when not logged in. */
export function requireAuth(req, res) {
  if (isAuthed(req)) return true;
  res.status(401).json({ error: "Not authenticated" });
  return false;
}

/** A short piece of text from a request: a string (or number) trimmed and cut to max; null when empty;
 *  false when it is something else (an object, an array…), which the caller answers with a 400. */
export function cleanText(v, max) {
  if (v === undefined || v === null) return null;
  if (typeof v === "number" && Number.isFinite(v)) v = String(v);
  if (typeof v !== "string") return false;
  const s = v.trim();
  return s ? s.slice(0, max) : null;
}

/** A number from a request: null when empty; NaN when not a finite number or outside [min, max]. */
export function cleanNumber(v, min = -Infinity, max = Infinity) {
  if (v === undefined || v === null || v === "") return null;
  if (typeof v !== "number" && typeof v !== "string") return NaN;
  const n = Number(v);
  return Number.isFinite(n) && n >= min && n <= max ? n : NaN;
}

// ---- secrets at rest (AES-256-GCM). Only when TOKEN_KEY is set (32 bytes, base64 or hex); without it
// values are stored and read exactly as before. Reads take both the old plain values and "enc:v1:…".
function tokenKey() {
  const raw = process.env.TOKEN_KEY;
  if (!raw) return null;
  const k = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, "hex") : Buffer.from(raw, "base64");
  if (k.length !== 32) throw new Error("TOKEN_KEY must be 32 bytes (64 hex characters or base64)");
  return k;
}
export const isSealed = (v) => typeof v === "string" && v.startsWith("enc:v1:");
export function seal(text) {
  const key = tokenKey();
  if (!key || text == null || isSealed(text)) return text;
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([c.update(String(text), "utf8"), c.final()]);
  return `enc:v1:${iv.toString("base64url")}:${c.getAuthTag().toString("base64url")}:${ct.toString("base64url")}`;
}
/** The plain value; null when it is sealed and cannot be opened (no key, or the wrong one). */
export function unseal(v) {
  if (!isSealed(v)) return v;
  const key = tokenKey();
  if (!key) return null;
  try {
    const [iv, tag, ct] = v.slice(7).split(":").map((x) => Buffer.from(x, "base64url"));
    const d = crypto.createDecipheriv("aes-256-gcm", key, iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(ct), d.final()]).toString("utf8");
  } catch { return null; }
}
/** True when a stored value should be rewritten sealed (a key is set and it is still plain). */
export const needsSeal = (v) => !!process.env.TOKEN_KEY && v != null && !isSealed(v);

export function json(res, status, data) {
  res.status(status).json(data);
}

/** Wrap a handler with uniform error reporting. */
export function withErrors(handler) {
  return async (req, res) => {
    try {
      // the session is weighed against the epoch once, here, so isAuthed() below stays a plain check
      await checkSession(req);
      // 🕊 the estate switch: any signed-in request means the owner is here (see estate.js)
      if (isAuthed(req)) {
        try {
          const [{ db }, { touch }] = await Promise.all([import("./db.js"), import("./estate.js")]);
          await touch(await db());
        } catch (e) { console.error("estate touch", e && e.message); }
      }
      await handler(req, res);
    } catch (err) {
      // The real reason goes to the Vercel logs, where only the owner can read
      // it. What comes back over the wire says nothing about the database, the
      // query or the file that failed.
      console.error(err);
      res.status(500).json({ error: "Something went wrong on the server." });
    }
  };
}
