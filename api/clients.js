// Clients collection.
//   GET    /api/clients          -> all clients with balance summaries, plus every meeting still to come
//   GET    /api/clients?id=N     -> one client: profile + packages + sessions + timeline + meetings
//   POST   /api/clients          -> create { name, phone, email, nationality, transaction_type, notes, photo? }
//   PATCH  /api/clients?id=N     -> update any of the above fields; photo: "" removes the photo
//   DELETE /api/clients?id=N     -> delete client (cascades to packages/sessions)
//   POST   /api/clients?id=N&share=create -> mint (or return existing) read-only share token
//   POST   /api/clients?id=N&share=revoke -> disable the share link
import crypto from "node:crypto";
import { db } from "./_lib/db.js";
import { withErrors, json, requireAuth } from "./_lib/util.js";
import { computeClient } from "./_lib/hours.js";
import { clientMeetings, upcomingMeetings, getSettings, adminZone, todayIn, tombstone, isZone } from "./_lib/meetings.js";
import { balancesFor, dropClientFiles } from "./_lib/portal.js";
import { kickGoogle } from "./_lib/gcal.js";

/* G6: the admin's numbers come from the same function as the client page and the booking checks (portal.js balancesFor),
   so they never disagree. booked_h: lessons holding hours (to come, or ended and not logged yet); booked_ahead_h: the
   ones still to come; free_h: what is left to book with (requests waiting count against it too). */
const withBalance = (totals, bal) => (bal ? { ...totals, ...bal, booked_h: bal.booked, booked_ahead_h: bal.booked_ahead, waiting_h: bal.waiting, free_h: bal.free } : totals);

const MAX_PHOTO_CHARS = 400_000; // ~300KB decoded — the browser sends a 320px square, far below this
const MAX_CHARS = { name: 200, phone: 60, email: 200, nationality: 100, transaction_type: 100, notes: 5000 };

// A text field cut to its limit; undefined/null pass through (not sent / no value)
// A client row as the admin page gets it: never the password hash or lockout fields
const pub = (c) => { if (!c) return c; const o = {}; for (const k in c) if (!/^pass_/.test(k)) o[k] = c[k]; o.has_pass = !!c.pass_hash; return o; };

const field = (b, k) => (b[k] == null ? b[k] : String(b[k]).slice(0, MAX_CHARS[k]));

// undefined = not sent (leave as is), null = remove, string = the new photo, false = rejected
function readPhoto(b) {
  if (b.photo === undefined) return undefined;
  if (b.photo === null || b.photo === "") return null;
  if (typeof b.photo !== "string" || b.photo.length > MAX_PHOTO_CHARS) return false;
  return /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(b.photo) ? b.photo : false;
}

export default withErrors(async (req, res) => {
  if (!requireAuth(req, res)) return;
  const sql = await db();

  // One client in full. This used to be its own function, but the Hobby plan
  // allows twelve per deployment and the content dashboard needed a slot.
  if (req.method === "GET" && req.query.id) {
    const id = Number(req.query.id);
    if (!id) return json(res, 400, { error: "id is required" });
    const [client] = await sql`SELECT * FROM clients WHERE id = ${id}`;
    if (!client) return json(res, 404, { error: "Client not found" });
    const packages = await sql`SELECT id, client_id, hours, amount_paid, currency, purchased_at, expires_at, note,
        (proof IS NOT NULL) AS has_proof
      FROM hour_packages WHERE client_id = ${id} ORDER BY purchased_at DESC, id DESC`;
    const sessions = await sql`SELECT id, client_id, session_date, hours, topic, pdf_name, file_type,
        coalesce(file_size, octet_length(pdf)) AS file_size, (pdf IS NOT NULL) AS has_pdf
      FROM client_sessions WHERE client_id = ${id} ORDER BY session_date DESC, id DESC`;
    const settings = await getSettings(sql);
    // "today" is the admin's calendar day, not the server's UTC one
    const { timeline, totals } = computeClient(packages, sessions, todayIn(isZone(client.timezone) ? client.timezone : adminZone(settings)));
    const meetings = await clientMeetings(sql, id, { admin: true });
    const bal = (await balancesFor(sql, [id])).get(id);
    return json(res, 200, { client: pub(client), packages, sessions, timeline, totals: withBalance(totals, bal), meetings, settings });
  }

  // 📊 my own numbers as a teacher, month by month for the last 12 (owner, 2026-12-21)
  if (req.method === "GET" && req.query.stats) {
    const LOST = "^(Cancelled late|Missed by the client|Moved late)";   // hours used with no lesson given
    const from = await sql`SELECT to_char(date_trunc('month', current_date) - interval '11 months', 'YYYY-MM-DD') AS d`;
    const since = from[0].d;
    const lessons = await sql`SELECT to_char(session_date, 'YYYY-MM') AS m,
        coalesce(sum(hours) FILTER (WHERE coalesce(topic, '') !~ ${LOST}), 0)::float AS taught,
        coalesce(sum(hours) FILTER (WHERE coalesce(topic, '') ~ ${LOST}), 0)::float AS lost,
        count(DISTINCT client_id) FILTER (WHERE coalesce(topic, '') !~ ${LOST})::int AS active
      FROM client_sessions WHERE session_date >= ${since}::date GROUP BY 1 ORDER BY 1`;
    const money = await sql`SELECT to_char(purchased_at, 'YYYY-MM') AS m, upper(coalesce(nullif(trim(currency), ''), 'AED')) AS cur,
        sum(amount_paid)::float AS amount, sum(hours)::float AS hours, count(*)::int AS n
      FROM hour_packages WHERE purchased_at >= ${since}::date AND coalesce(amount_paid, 0) > 0 GROUP BY 1, 2 ORDER BY 1`;
    const joined = await sql`SELECT to_char(created_at, 'YYYY-MM') AS m, count(*)::int AS n FROM clients WHERE created_at >= ${since}::date GROUP BY 1`;
    const [ahead] = await sql`SELECT coalesce(sum(duration_min), 0)::int AS min, count(*)::int AS n FROM meetings WHERE starts_at > now()`;
    return json(res, 200, { since, lessons, money, joined, ahead: { hours: ahead.min / 60, lessons: ahead.n } });
  }

  if (req.method === "GET") {
    const clients = await sql`SELECT * FROM clients ORDER BY created_at DESC`;
    const packages = await sql`SELECT id, client_id, hours, purchased_at, expires_at FROM hour_packages`;
    const sessions = await sql`SELECT id, client_id, session_date, hours, topic FROM client_sessions`;
    const byClient = (rows) => {
      const map = new Map();
      for (const r of rows) {
        if (!map.has(r.client_id)) map.set(r.client_id, []);
        map.get(r.client_id).push(r);
      }
      return map;
    };
    const pkgMap = byClient(packages);
    const sesMap = byClient(sessions);
    const settings = await getSettings(sql);
    const today = todayIn(adminZone(settings));
    const bals = await balancesFor(sql, clients.map((c) => c.id));
    const list = clients.map((c) => {
      const { totals } = computeClient(pkgMap.get(c.id) || [], sesMap.get(c.id) || [], isZone(c.timezone) ? todayIn(c.timezone) : today);
      return { ...pub(c), totals: withBalance(totals, bals.get(Number(c.id))) };
    });
    const meetings = await upcomingMeetings(sql);
    return json(res, 200, { clients: list, meetings, settings });
  }

  // archive / bring back (owner, 2026-12-21): instead of deleting someone who paid. Archiving closes their page,
  // cancels the lessons still to come and their open requests; payments, invoices and history stay.
  if (req.method === "POST" && req.query.archive != null) {
    const id = Number(req.query.id);
    if (!id) return json(res, 400, { error: "id is required" });
    if (req.query.archive === "0") {
      const [c] = await sql`UPDATE clients SET archived_at = NULL WHERE id = ${id} RETURNING *`;
      return c ? json(res, 200, { client: pub(c) }) : json(res, 404, { error: "Client not found" });
    }
    const future = await sql`SELECT id FROM meetings WHERE client_id = ${id} AND starts_at > now()`;
    if (future.length) {
      await tombstone(sql, future);
      await sql`DELETE FROM meetings WHERE id = ANY(${future.map((m) => Number(m.id))}::int[])`;
    }
    await sql`UPDATE portal_requests SET status = 'withdrawn', decided_at = now() WHERE client_id = ${id} AND status IN ('pending', 'countered')`;
    // the page link closes; the calendar key stays 60 more days, answering "cancelled" lines only (G2)
    const [c] = await sql`UPDATE clients SET archived_at = now(), share_token = NULL WHERE id = ${id} RETURNING *`;
    if (future.length) kickGoogle(sql);
    return c ? json(res, 200, { client: pub(c), cancelled: future.length }) : json(res, 404, { error: "Client not found" });
  }

  if (req.method === "POST" && req.query.share) {
    const id = Number(req.query.id);
    if (!id) return json(res, 400, { error: "id is required" });
    if (req.query.share === "revoke") {
      await sql`UPDATE clients SET share_token = NULL WHERE id = ${id}`;
      return json(res, 200, { ok: true });
    }
    const [client] = await sql`SELECT share_token FROM clients WHERE id = ${id}`;
    if (!client) return json(res, 404, { error: "Client not found" });
    let token = client.share_token;
    if (!token) {
      token = crypto.randomBytes(16).toString("base64url");
      await sql`UPDATE clients SET share_token = ${token} WHERE id = ${id}`;
    }
    return json(res, 200, { token });
  }

  if (req.method === "POST") {
    const b = req.body || {};
    if (!b.name || !String(b.name).trim()) return json(res, 400, { error: "Name is required" });
    const gender = ["male", "female"].includes(b.gender) ? b.gender : null;
    const photo = readPhoto(b);
    if (photo === false) return json(res, 400, { error: "Photo must be a JPEG, PNG or WebP image" });
    const [client] = await sql`INSERT INTO clients (name, phone, email, nationality, transaction_type, notes, gender, photo)
      VALUES (${field(b, "name").trim()}, ${field(b, "phone") || null}, ${field(b, "email") || null},
              ${field(b, "nationality") || null}, ${field(b, "transaction_type") || null}, ${field(b, "notes") || null}, ${gender}, ${photo || null})
      RETURNING *`;
    return json(res, 201, { client: pub(client) });
  }

  const id = Number(req.query.id);
  if (!id) return json(res, 400, { error: "id is required" });

  if (req.method === "PATCH") {
    const b = req.body || {};
    const photo = readPhoto(b);
    if (photo === false) return json(res, 400, { error: "Photo must be a JPEG, PNG or WebP image" });
    if (b.name != null && !String(b.name).trim()) return json(res, 400, { error: "Name is required" });
    const [client] = await sql`UPDATE clients SET
        photo = CASE WHEN ${photo !== undefined}::boolean THEN ${photo ?? null}::text ELSE photo END,
        name = COALESCE(${b.name == null ? null : field(b, "name").trim()}, name),
        phone = COALESCE(${field(b, "phone") ?? null}, phone),
        email = COALESCE(${field(b, "email") ?? null}, email),
        nationality = COALESCE(${field(b, "nationality") ?? null}, nationality),
        transaction_type = COALESCE(${field(b, "transaction_type") ?? null}, transaction_type),
        notes = COALESCE(${field(b, "notes") ?? null}, notes),
        gender = COALESCE(${["male", "female"].includes(b.gender) ? b.gender : null}, gender),
        timezone = COALESCE(${isZone(b.timezone) ? b.timezone : null}, timezone)
      WHERE id = ${id} RETURNING *`;
    if (!client) return json(res, 404, { error: "Client not found" });
    return json(res, 200, { client: pub(client) });
  }

  if (req.method === "DELETE") {
    // money records are never deleted with a client (owner, 2026-12-21): someone who paid is archived instead
    const [paid] = await sql`SELECT
        (SELECT count(*)::int FROM portal_payments WHERE client_id = ${id} AND status = 'completed' AND NOT is_test) AS online,
        (SELECT count(*)::int FROM hour_packages WHERE client_id = ${id} AND coalesce(amount_paid, 0) > 0 AND NOT EXISTS (
          SELECT 1 FROM portal_payments p WHERE p.package_id = hour_packages.id AND p.is_test)) AS paid`;
    if (paid && (paid.online || paid.paid)) return json(res, 409, { archive: true, error: "This client has payments on record, so they can't be deleted. Archive them instead: their page closes and their records stay." });
    // their meetings go with them, so the calendar feed has to be told
    await tombstone(sql, await sql`SELECT id FROM meetings WHERE client_id = ${id}`);
    // their chat files are not tied to the client row: removed first, from R2 and the database (G9)
    await dropClientFiles(sql, id);
    await sql`DELETE FROM clients WHERE id = ${id}`;
    // their questions still waiting go with them (what Floosy already has stays — only the admin changes that)
    await sql`DELETE FROM suggestions WHERE client_id = ${id} AND status = 'pending'`.catch(() => {});
    kickGoogle(sql);
    return json(res, 200, { ok: true });
  }

  return json(res, 405, { error: "Method not allowed" });
});
