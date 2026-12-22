// The client portal (owner, 2026-12-02): what a client can do from their own link (/c/<token>),
// and what the admin sees of it.
//
//   client (public, the share token is the key)  -> /api/share?token=T&do=…   handled by clientPortal()
//   admin (passkey)                              -> /api/sessions?resource=portal&…   handled by adminPortal()
//   Ziina webhook                                -> /api/share?ziina=webhook   handled by ziinaWebhook()
//   daily clean-up                               -> /api/share?cron=portal     handled by portalCron()
//
// What a client can do:
//   • fill in who they are the first time (name, email, phone with country code)
//   • ask for a lesson: they pick the times THEY are free, in their own time zone; the admin
//     confirms one, declines, or offers another time (which the client accepts or not)
//   • ask to move a lesson (same flow), or cancel one: early enough → the hours come back;
//     too late → the lesson's hours are used (they are told before they confirm)
//   • chat with the admin, with files (Cloudflare R2 when set up, otherwise the database),
//     every file deleted after 30 days
//   • buy a package of hours with Ziina; the hours land when Ziina says "completed"
//   • every visit and tap that matters is logged, so the admin can see who is drifting away
//
// Environment (set in Vercel by the owner, never in this repo):
//   ZIINA_API_KEY            Ziina API token (write_payment_intents)
//   ZIINA_TEST=on            payments are test payments (no money moves)
//   ZIINA_WEBHOOK_SECRET     optional; checks X-Hmac-Signature on the webhook
//   R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET   optional; files go to Cloudflare R2
//   PORTAL_EMAILS=on         emails about requests, payments, messages and offers are sent
import crypto from "node:crypto";
import { json, safeEqual, sign, verifyToken } from "./util.js";
import { computeClient } from "./hours.js";
import { getSettings, adminZone, todayIn, dayIn, isZone, shape, clashesFor, busyBetween, zonedToUtc, tombstone, planSeries, creditFor, lessonDay, heldMeetings } from "./meetings.js";
import { toBuf, ownerOf } from "./files.js";
import { kickGoogle } from "./gcal.js";
import { freeStarts, lostRace, NOTICE_H } from "./freetime.js";
import { suggestFloosyAdd } from "./suggestions.js";
import { mailConfig, renderEmail, renderText, sendBatch, parseFrom } from "./mail.js";
import { push, savePush, pushKey } from "./push.js";

const DAY = 86400000;
const FILE_DAYS = 30;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const SITE = () => process.env.SITE_URL || "https://ahmedtarek.tech";
const clean = (v, n) => String(v == null ? "" : v).trim().slice(0, n);
const firstName = (n) => String(n || "").trim().split(/\s+/)[0] || "there";

/* ---------------- settings ---------------- */

export async function portalSettings(sql) {
  const [row] = await sql`SELECT value FROM app_settings WHERE key = 'portal'`;
  let v = {};
  try { v = row ? JSON.parse(row.value) : {}; } catch { v = {}; }
  return {
    vat: Number.isFinite(Number(v.vat)) ? Math.max(0, Math.min(30, Number(v.vat))) : 5,
    trn: String(v.trn || ""),
    biz: String(v.biz || "Ahmed Tarek"),
    biz_address: String(v.biz_address || "Dubai, United Arab Emirates"),
    cancel_hours: Number.isFinite(Number(v.cancel_hours)) ? Math.max(0, Math.min(168, Number(v.cancel_hours))) : 24,
    lengths: Array.isArray(v.lengths) && v.lengths.length ? v.lengths.map(Number).filter((n) => n >= 15 && n <= 240) : [30, 60, 90, 120],
    ziina: !!process.env.ZIINA_API_KEY,
    ziina_test: String(process.env.ZIINA_TEST || "").toLowerCase() === "on",
    r2: !!r2cfg(),
    emails: emailsOn(),
  };
}
const emailsOn = () => String(process.env.PORTAL_EMAILS || "").toLowerCase() === "on" && mailConfig().configured;

/* ---------------- activity ---------------- */

const TRACKED = new Set(["open", "pack_view", "book_start", "book_send", "pay_click", "cancel_open", "chat_send"]);
async function log(sql, clientId, kind, meta) {
  await sql`INSERT INTO portal_events (client_id, kind, meta) VALUES (${clientId}, ${kind}, ${meta ? JSON.stringify(meta) : null}::jsonb)`;
}

/* ---------------- email ---------------- */

async function mail(to, subject, heading, body, cta) {
  if (!emailsOn() || !to || !EMAIL_RE.test(to)) return;
  const cfg = mailConfig();
  const fields = { subject, heading, body, ctaLabel: cta && cta.label, ctaUrl: cta && cta.url, preheader: heading };
  // owner, 2026-12-02: these come from "Ahmed Tarek", whatever name the newsletter sender carries
  const from = `Ahmed Tarek <${parseFrom(cfg.from).email}>`;
  try {
    await sendBatch([{ from, to: [to], reply_to: cfg.replyTo, subject, html: renderEmail({ ...fields, siteUrl: SITE(), kicker: "Your lessons" }), text: renderText(fields) }]);
  } catch (e) { console.error("portal mail", e); }
}
/** Ahmed hears of what a client did: a push every time, an email at most once per 30 minutes per client (53) —
 *  except money (force), which always emails. The 30 minutes are claimed before the email goes, so two at once send one. */
async function mailAdmin(sql, subject, body, clientId, force = false) {
  try { await push(sql, null, { title: subject, body: String(body || "").slice(0, 160), url: `/admin#client/${clientId}`, tag: "admin-" + clientId }); } catch (e) { console.error("push", e); }
  if (!emailsOn()) return;
  if (!force && clientId) {
    const key = "mail_admin:" + clientId, now = new Date().toISOString();
    const [won] = await sql`INSERT INTO app_settings (key, value) VALUES (${key}, ${now})
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value WHERE app_settings.value::timestamptz < now() - interval '30 minutes'
      RETURNING key`;
    if (!won) return;
  }
  const s = await getSettings(sql);
  await mail(s.notify_email_effective, subject, subject, body, { label: "Open in admin", url: `${SITE()}/admin#client/${clientId}` });
}
/** Ahmed changed a lesson (owner, 2026-12-21): a chat line they're notified of, and an email */
export async function tellClient(sql, clientId, text, subject) {
  const [c] = await sql`SELECT * FROM clients WHERE id = ${clientId}`;
  if (!c || c.archived_at) return;
  await addMessage(sql, clientId, "admin", text, null, "text");
  await mailClient(c, subject, subject, text);
}
async function mailClient(client, subject, heading, body) {
  await mail(client.email, subject, heading, body, client.share_token ? { label: "Open your page", url: `${SITE()}/c/${client.share_token}` } : null);
}
/* a chat message by email at most every 30 minutes per side, so a conversation is not a flood */
async function mailAboutMessage(sql, client, from, text) {
  const kind = from === "client" ? "mail_msg_admin" : "mail_msg_client";
  const [last] = await sql`SELECT at FROM portal_events WHERE client_id = ${client.id} AND kind = ${kind} ORDER BY at DESC LIMIT 1`;
  if (last && Date.now() - new Date(last.at).getTime() < 30 * 60000) return;
  if (!emailsOn()) return;
  await log(sql, client.id, kind);
  if (from === "client") await mailAdmin(sql, `💬 ${client.name}: new message`, text || "(a file)", client.id);
  else await mailClient(client, "💬 New message from Ahmed", "You have a new message", `${text || "Ahmed sent you a file."}\n\nReply from your page.`);
}

/* ---------------- Cloudflare R2 (S3 API, presigned URLs signed here) ---------------- */

function r2cfg() {
  const a = process.env.R2_ACCOUNT_ID, k = process.env.R2_ACCESS_KEY_ID, s = process.env.R2_SECRET_ACCESS_KEY, b = process.env.R2_BUCKET;
  return a && k && s && b ? { a, k, s, b } : null;
}
const enc = (v) => encodeURIComponent(v).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
const hmac = (key, data) => crypto.createHmac("sha256", key).update(data).digest();
function presign(cfg, method, key, expires = 900, extra = {}) {
  const host = `${cfg.a}.r2.cloudflarestorage.com`;
  const amz = new Date().toISOString().replace(/[:-]|\.\d{3}/g, "");
  const date = amz.slice(0, 8), scope = `${date}/auto/s3/aws4_request`;
  const path = `/${cfg.b}/${key.split("/").map(enc).join("/")}`;
  const q = { "X-Amz-Algorithm": "AWS4-HMAC-SHA256", "X-Amz-Credential": `${cfg.k}/${scope}`, "X-Amz-Date": amz, "X-Amz-Expires": String(expires), "X-Amz-SignedHeaders": "host", ...extra };
  const qs = Object.keys(q).sort().map((k) => `${enc(k)}=${enc(q[k])}`).join("&");
  const canonical = [method, path, qs, `host:${host}\n`, "host", "UNSIGNED-PAYLOAD"].join("\n");
  const sts = ["AWS4-HMAC-SHA256", amz, scope, crypto.createHash("sha256").update(canonical).digest("hex")].join("\n");
  const kSign = hmac(hmac(hmac(hmac("AWS4" + cfg.s, date), "auto"), "s3"), "aws4_request");
  return `https://${host}${path}?${qs}&X-Amz-Signature=${hmac(kSign, sts).toString("hex")}`;
}
async function r2Delete(key) {
  const cfg = r2cfg(); if (!cfg) return;
  await fetch(presign(cfg, "DELETE", key, 300), { method: "DELETE" }).catch(() => {});
}
/* what a chat file may be: pictures, voice notes, video, PDFs, office files, zips — never HTML or scripts
   (they would run on this site when opened) */
const CHAT_TYPES = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", heic: "image/heic",
  mp3: "audio/mpeg", m4a: "audio/mp4", ogg: "audio/ogg", wav: "audio/wav", webm: "audio/webm", mp4: "video/mp4", mov: "video/quicktime",
  pdf: "application/pdf", txt: "text/plain", csv: "text/csv", zip: "application/zip",
  doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ppt: "application/vnd.ms-powerpoint", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", key: "application/vnd.apple.keynote",
  py: "text/plain", ipynb: "application/json", java: "text/plain", c: "text/plain", cpp: "text/plain", sql: "text/plain",
};
const MAGIC = { "image/jpeg": [0xff, 0xd8, 0xff], "image/png": [0x89, 0x50, 0x4e, 0x47], "application/pdf": [0x25, 0x50, 0x44, 0x46], "image/gif": [0x47, 0x49, 0x46] };
function chatKind(name, head) {
  const ext = (/\.([a-z0-9]+)$/i.exec(String(name || "")) || [])[1]?.toLowerCase() || "";
  const type = CHAT_TYPES[ext];
  if (!type) return "This kind of file can't be sent here. Pictures, voice notes, PDFs, Office files and zips are fine.";
  const m = MAGIC[type];
  if (head && m && !m.every((x, i) => head[i] === x)) return "That file is not what its name says (." + ext + ")";
  return { type };
}
const INLINE = /^(image\/(jpeg|png|webp|gif)|application\/pdf|audio\/|video\/)/;
const MAX_DB_FILE = 20 * 1024 * 1024;
async function checkChatUpload(sql, rawId, name, owner) {
  const id = ownerOf(owner, rawId);   // only the pieces this side sent (49)
  if (!id) return "The upload was not found";
  const [st] = await sql`SELECT count(*)::int AS n, max(idx) AS last, coalesce(sum(length(data)), 0)::bigint AS size FROM upload_chunks WHERE upload_id = ${id}`;
  if (!st.n) return "The upload was not found — try again";
  if (st.n !== Number(st.last) + 1) return "Part of the file is missing — try again";
  if (Number(st.size) > MAX_DB_FILE) return "The file is too large here (max 20 MB)";
  const [first] = await sql`SELECT substring(data from 1 for 8) AS head FROM upload_chunks WHERE upload_id = ${id} AND idx = 0`;
  const k = chatKind(name, toBuf(first.head));
  if (typeof k === "string") return k;
  return { name, type: k.type, size: Number(st.size), id };
}

const safeName = (n) => clean(n, 160).replace(/[^\w.\- ()؀-ۿ]+/g, "_") || "file";

/** a file for a chat message: { upload_id } (pieces in the database) or { r2_key } (already in R2) */
async function readAttachment(sql, b, clientId, owner) {
  const name = safeName(b.file_name);
  if (b.r2_key) {
    if (!r2cfg()) return { error: "File storage is not set up." };
    const key = String(b.r2_key);
    if (!key.startsWith(`portal/${clientId}/`)) return { error: "That file is not yours." };
    const k = chatKind(name);
    if (typeof k === "string") return { error: k };
    return { store: "r2", ref: key, name, type: k.type, size: Math.max(0, Math.round(Number(b.file_size) || 0)) };
  }
  if (b.upload_id) {
    const f = await checkChatUpload(sql, b.upload_id, name, owner);
    if (typeof f === "string") return { error: f };
    const [row] = await sql`INSERT INTO portal_files (data)
      SELECT string_agg(data, ''::bytea ORDER BY idx) FROM upload_chunks WHERE upload_id = ${f.id} RETURNING id`;
    await sql`DELETE FROM upload_chunks WHERE upload_id = ${f.id}`;
    return { store: "db", ref: String(row.id), name: f.name, type: f.type, size: f.size };
  }
  return null;
}

async function addMessage(sql, clientId, sender, text, file, kind = "text") {
  const exp = file ? new Date(Date.now() + FILE_DAYS * DAY).toISOString() : null;
  const [m] = await sql`INSERT INTO portal_messages (client_id, sender, kind, body, file_store, file_ref, file_name, file_type, file_size, file_expires)
    VALUES (${clientId}, ${sender}, ${kind}, ${text || null}, ${file ? file.store : null}, ${file ? file.ref : null}, ${file ? file.name : null},
      ${file ? file.type : null}, ${file ? file.size : null}, ${exp}::timestamptz) RETURNING *`;
  // the other side gets a notification on their phone, even with the page closed
  try {
    const [c] = await sql`SELECT name, share_token FROM clients WHERE id = ${clientId}`;
    const body = (text || (file ? "📎 " + file.name : "")).slice(0, 160);
    if (sender === "admin") await push(sql, clientId, { title: "Ahmed Tarek", body, url: c && c.share_token ? `/c/${c.share_token}#messages` : "/", tag: "chat" });
    else await push(sql, null, { title: c ? c.name : "Client", body, url: `/admin#client/${clientId}`, tag: "client-" + clientId });
  } catch (e) { console.error("push", e); }
  return m;
}
const msgShape = (m) => ({
  id: m.id, sender: m.sender, kind: m.kind, body: m.body, at: m.created_at, read: !!m.read_at,
  file: m.file_store ? { name: m.file_name, type: m.file_type, size: m.file_size, expires: m.file_expires, gone: m.file_store === "gone" } : null,
});

/** sends a chat file: the bytes from the database, or a short-lived link to R2 */
async function serveFile(sql, res, msg) {
  if (!msg || !msg.file_store || msg.file_store === "gone") return json(res, 410, { error: "This file was deleted after 30 days." });
  if (msg.file_store === "r2") {
    const cfg = r2cfg(); if (!cfg) return json(res, 404, { error: "File storage is not set up." });
    const disp = INLINE.test(msg.file_type || "") ? "inline" : "attachment";
    const url = presign(cfg, "GET", msg.file_ref, 600, { "response-content-disposition": `${disp}; filename="${msg.file_name.replace(/[^\w.\- ()]/g, "_")}"`, "response-content-type": msg.file_type || "application/octet-stream" });
    res.statusCode = 302; res.setHeader("Location", url); return res.end();
  }
  const [f] = await sql`SELECT data FROM portal_files WHERE id = ${Number(msg.file_ref)}`;
  if (!f) return json(res, 410, { error: "This file was deleted after 30 days." });
  res.setHeader("Content-Type", msg.file_type || "application/octet-stream");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Disposition", `${INLINE.test(msg.file_type || "") ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(msg.file_name || "file")}`);
  res.setHeader("Cache-Control", "private, max-age=300");
  return res.status(200).send(toBuf(f.data));
}

/* 🧪 test buyers (owner, 2026-12-02: "only for this account add a test button to buy"): the emails live in the
   TEST_BUYER_EMAILS setting in Vercel, never in this code. Their test purchases go through Ziina test mode. */
// Only the admin's own switch counts. The email list was dropped: a client sets their own email, so it let anyone become a test buyer.
const isTestBuyer = (c) => !!(c && c.test_buyer);

/* ---------------- exchange rates (owner, 2026-12-02: "choose a currency to see the pricing") ----------------
   Prices are set and paid in AED; a client can see them in their own currency. Rates from AED, kept for 12 hours. */
const FX = ["AED", "USD", "EUR", "GBP", "SAR", "EGP", "KWD", "QAR", "OMR", "BHD", "JOD", "TRY", "INR", "PKR", "CAD", "AUD", "MAD"];
async function rates(sql) {
  const [row] = await sql`SELECT value FROM app_settings WHERE key = 'fx'`;
  let cur = null; try { cur = row ? JSON.parse(row.value) : null; } catch { cur = null; }
  if (cur && Date.now() - new Date(cur.at).getTime() < 12 * 3600000) return cur;
  try {
    const r = await fetch("https://open.er-api.com/v6/latest/AED");
    const d = await r.json();
    if (d && d.rates) {
      const pick = {}; for (const c of FX) if (d.rates[c]) pick[c] = d.rates[c];
      const v = { at: new Date().toISOString(), base: "AED", rates: pick };
      await sql`INSERT INTO app_settings (key, value) VALUES ('fx', ${JSON.stringify(v)}) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
      return v;
    }
  } catch (e) { console.error("fx", e); }
  return cur || { at: null, base: "AED", rates: { AED: 1 } };
}

/* ---------------- hours ---------------- */

/**
 * Each client's hours as the portal counts them — the one function for the client page, the booking checks and the
 * admin's list (G6): bought − used − expired (computeClient, "today" on the client's own calendar, #2), minus the lessons
 * that hold hours (heldMeetings: still to come, or ended and not logged yet, #4/#10), minus requests still waiting.
 * ids: the clients. Returns Map(id → totals + { booked, booked_ahead, waiting, room, free }).
 */
export async function balancesFor(sql, ids) {
  const list = [...new Set(ids.map(Number).filter(Boolean))];
  const out = new Map();
  if (!list.length) return out;
  const [clients, packages, sessions, held, open, settings] = await Promise.all([
    sql`SELECT id, timezone FROM clients WHERE id = ANY(${list}::int[])`,
    sql`SELECT id, client_id, hours, purchased_at, expires_at FROM hour_packages WHERE client_id = ANY(${list}::int[])`,
    sql`SELECT id, client_id, session_date, hours FROM client_sessions WHERE client_id = ANY(${list}::int[])`,
    heldMeetings(sql, list),
    // requests still waiting for an answer hold their hours too (owner, 2026-12-21), so three requests can't spend one free hour three times;
    // only while one of their times is still ahead, and a repeating one holds all the lessons it asks for
    sql`SELECT client_id, duration_min, counter, slots, repeat FROM portal_requests WHERE client_id = ANY(${list}::int[]) AND kind = 'book' AND status IN ('pending', 'countered', 'answering', 'approving')`,
    getSettings(sql),
  ]);
  const by = (rows) => { const m = new Map(); for (const r of rows) { const k = Number(r.client_id); if (!m.has(k)) m.set(k, []); m.get(k).push(r); } return m; };
  const P = by(packages), S = by(sessions), H = by(held), O = by(open);
  const tzOf = new Map(clients.map((c) => [Number(c.id), c.timezone]));
  const admin = adminZone(settings);
  for (const id of list) {
    const tz = tzOf.get(id);
    const { totals } = computeClient(P.get(id) || [], S.get(id) || [], todayIn(isZone(tz) ? tz : admin));
    const hs = H.get(id) || [];
    const bookedH = hs.reduce((a, m) => a + Number(m.duration_min) / 60, 0);
    const aheadH = hs.filter((m) => m.ahead).reduce((a, m) => a + Number(m.duration_min) / 60, 0);
    let waiting = 0, all = false;
    for (const r of O.get(id) || []) {
      const n = heldLessons(r);
      if (!n) continue;
      if (n === Infinity) { all = true; continue; }
      waiting += n * (Number(r.counter && r.counter.duration_min) || r.duration_min) / 60;
    }
    // "until my hours run out" promises everything that is left
    if (all) waiting = Math.max(waiting, totals.available - bookedH);
    const room = totals.available - bookedH - waiting;
    out.set(id, { ...totals, booked: bookedH, booked_ahead: aheadH, waiting, room, free: Math.max(0, room) });
  }
  return out;
}
/* One booking step at a time per client (8/16): the balance check and the saving of the request (or the answer to an
   offer) happen under a short lock, so two sent at the same moment cannot both spend the same free hour. */
async function lockClient(sql, id) {
  const [won] = await sql`UPDATE clients SET busy_until = now() + interval '20 seconds' WHERE id = ${id} AND (busy_until IS NULL OR busy_until < now()) RETURNING id`;
  return !!won;
}
const unlockClient = (sql, id) => sql`UPDATE clients SET busy_until = NULL WHERE id = ${id}`.catch(() => {});
const BUSY = { busy: true, error: "Your last request is still being sent — try again in a moment." };

async function balanceOf(sql, clientId) {
  return (await balancesFor(sql, [clientId])).get(Number(clientId));
}
/** how many lessons a waiting request holds: 0 once every time it offers has passed */
function heldLessons(r) {
  const times = r.counter && r.counter.starts_at ? [r.counter.starts_at] : (r.slots || []).map((s) => s.starts_at);
  const ahead = times.filter((t) => new Date(t).getTime() > Date.now());
  if (!ahead.length) return 0;
  const rp = r.repeat;
  if (!rp) return 1;
  if (rp.until === "credit") return Infinity;
  if (rp.until === "count") return Math.max(1, Number(rp.count) || 1);
  const first = Math.min(...ahead.map((t) => new Date(t).getTime())), last = new Date(rp.until_date + "T23:59:59Z").getTime();
  return Math.max(1, Math.floor((last - first) / ((rp.interval || 1) * 7 * 864e5)) + 1);
}

/* ---------------- requests (book / move) ---------------- */

/** slots: [{ local: "YYYY-MM-DDTHH:MM" }] in tz → [{ starts_at }] in the future, at most 8 */
function readSlots(list, tz) {
  const out = [];
  for (const s of Array.isArray(list) ? list.slice(0, 8) : []) {
    const d = s && s.starts_at ? new Date(s.starts_at) : zonedToUtc(String(s && s.local || ""), tz);
    if (!d || isNaN(d) || d.getTime() < Date.now() + 30 * 60000) continue;
    if (!out.some((o) => o.starts_at === d.toISOString())) out.push({ starts_at: d.toISOString() });
  }
  return out.sort((a, b) => a.starts_at.localeCompare(b.starts_at));
}

/* 🔁 a repeating request (owner, 2026-12-02: "as a client, book once or repeating — until the credit runs out,
   a date, or a number of lessons — and review it before sending") */
function readRepeatReq(x) {
  if (!x || typeof x !== "object" || !(Number(x.interval) === 1 || Number(x.interval) === 2)) return null;
  const until = ["credit", "count", "date"].includes(x.until) ? x.until : "credit";
  const count = until === "count" ? Math.max(1, Math.min(60, Math.round(Number(x.count) || 4))) : null;
  const until_date = until === "date" && /^\d{4}-\d{2}-\d{2}$/.test(String(x.until_date || "")) ? String(x.until_date) : null;
  if (until === "date" && !until_date) return null;
  return { interval: Number(x.interval), until, count, until_date };
}
const localIn = (iso, tz) => new Intl.DateTimeFormat("sv-SE", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso)).replace(" ", "T");
function repeatWords(rp) {
  if (!rp) return "once";
  return (rp.interval === 2 ? "every 2 weeks" : "every week") + (rp.until === "count" ? `, ${rp.count} lessons` : rp.until === "date" ? ` until ${rp.until_date}` : " until the credit runs out");
}
/** books a repeating request: each start becomes a weekly (or two-weekly) run, all of them one series */
async function settleSeries(sql, r, starts) {
  const settings = await getSettings(sql);
  const rp = r.repeat;
  let all = [];
  for (const st of starts) {
    const local = localIn(st, r.tz);
    const day = new Date(local.slice(0, 10) + "T00:00:00Z").getUTCDay();
    const rule = { interval: rp.interval, days: [day], until: rp.until === "credit" ? "date" : rp.until, count: rp.count, untilDate: rp.until === "date" ? rp.until_date : null, tz: r.tz };
    if (rp.until === "credit") rule.untilDate = new Date(Date.now() + 365 * 864e5).toISOString().slice(0, 10);
    const plan = await planSeries(sql, r.client_id, { local }, { startsAt: st, tz: r.tz, duration: r.duration_min }, rule);
    if (!plan.error) all = all.concat(plan.occurrences);
  }
  const seen = new Set();
  all = all.filter((o) => (seen.has(o.starts_at) ? false : (seen.add(o.starts_at), true))).sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  if (rp.until === "count") all = all.slice(0, rp.count);
  if (rp.until === "credit") {
    const cr = await creditFor(sql, r.client_id, all, r.duration_min / 60);
    const cut = cr.covered.indexOf(false);
    if (cut >= 0) all = all.slice(0, cut);
  }
  all = all.slice(0, 60);
  if (!all.length) return { error: "The credit doesn't cover even one of these lessons." };
  const seriesId = crypto.randomBytes(9).toString("base64url");
  const rows = await sql`INSERT INTO meetings (client_id, starts_at, duration_min, timezone, link, topic, series_id)
    SELECT ${r.client_id}, t.s::timestamptz, ${r.duration_min}, ${r.tz}, ${settings.default_link || null}, ${r.note ? clean(r.note, 120) : null}, ${seriesId}
    FROM unnest(${all.map((o) => o.starts_at)}::text[]) AS t(s) RETURNING *`;
  await sql`UPDATE portal_requests SET series_id = ${seriesId} WHERE id = ${r.id}`;
  await sql`UPDATE clients SET timezone = ${r.tz} WHERE id = ${r.client_id}`;
  return { rows: rows.sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at)) };
}

const reqShape = (r) => ({
  id: r.id, kind: r.kind, meeting_id: r.meeting_id, duration_min: r.duration_min, tz: r.tz, slots: r.slots, note: r.note,
  status: r.status, counter: r.counter, chosen: r.chosen, answer: r.answer, created_at: r.created_at, decided_at: r.decided_at, repeat: r.repeat || null,
  scope: r.scope || "one", following: r.following || null, late: !!r.late,
});

/** makes or moves the meeting a request ends in */
async function settle(sql, r, startsAt) {
  const settings = await getSettings(sql);
  if (r.kind === "reschedule" && r.meeting_id) {
    const [cur] = await sql`SELECT * FROM meetings WHERE id = ${r.meeting_id} AND client_id = ${r.client_id}`;
    if (cur && r.scope === "following" && cur.series_id) {
      // shift by the change in local clock time (owner, 2026-12-21), so a series that crosses a daylight-saving date stays at its hour
      const tz = isZone(r.tz) ? r.tz : "UTC", from = new Date(cur.starts_at).toISOString(), to = new Date(startsAt).toISOString();
      await sql`UPDATE meetings SET starts_at = ((starts_at AT TIME ZONE ${tz}) + ((${to}::timestamptz AT TIME ZONE ${tz}) - (${from}::timestamptz AT TIME ZONE ${tz}))) AT TIME ZONE ${tz},
        timezone = ${r.tz}, remind_day_at = NULL, remind_2h_at = NULL
        WHERE series_id = ${cur.series_id} AND client_id = ${r.client_id} AND starts_at >= ${new Date(cur.starts_at).toISOString()}::timestamptz`;
      const [m] = await sql`SELECT * FROM meetings WHERE id = ${r.meeting_id}`;
      if (m) return m;
    }
    const [m] = await sql`UPDATE meetings SET starts_at = ${startsAt}::timestamptz, timezone = ${r.tz}, remind_day_at = NULL, remind_2h_at = NULL
      WHERE id = ${r.meeting_id} AND client_id = ${r.client_id} RETURNING *`;
    if (m) return m;
  }
  const [m] = await sql`INSERT INTO meetings (client_id, starts_at, duration_min, timezone, link, topic)
    VALUES (${r.client_id}, ${startsAt}::timestamptz, ${r.duration_min}, ${r.tz}, ${settings.default_link || null}, ${r.note ? clean(r.note, 120) : null})
    RETURNING *`;
  await sql`UPDATE clients SET timezone = ${r.tz} WHERE id = ${r.client_id}`;
  return m;
}

const whenIn = (iso, tz) => new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(iso));

/* ---------------- promo codes ---------------- */

const promoCode = (v) => String(v || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 24);
/** checks a code for this client and package; returns { promo, price, off } or { error } */
async function applyPromo(sql, code, client, pack) {
  const c = promoCode(code);
  if (!c) return { error: "Write the code first." };
  const [p] = await sql`SELECT * FROM portal_promos WHERE code = ${c}`;
  const today = todayIn(adminZone(await getSettings(sql)));
  if (!p || !p.active) return { error: "That code doesn't exist." };
  if (p.expires_at && String(p.expires_at instanceof Date ? p.expires_at.toISOString() : p.expires_at).slice(0, 10) < today) return { error: "That code has expired." };
  if (p.max_uses != null && p.used >= p.max_uses) return { error: "That code has been used up." };
  // payments started with it in the last hour and not finished hold a use too (owner, 2026-12-21), so two open
  // payment pages can't both spend a single-use code
  if (p.max_uses != null) {
    const [h] = await sql`SELECT count(*)::int AS n, count(*) FILTER (WHERE client_id = ${client.id})::int AS mine FROM portal_payments
      WHERE promo_id = ${p.id} AND status NOT IN ('completed', 'failed', 'canceled', 'cancelled') AND created_at > now() - interval '1 hour'`;
    if (p.used + h.n >= p.max_uses) return { error: h.mine ? "You already started a payment with this code — finish it, or try again in an hour." : "That code has been used up." };
  }
  if (p.client_id && p.client_id !== client.id) return { error: "That code is for someone else." };
  if (p.pack_id && p.pack_id !== pack.id) {
    const [only] = await sql`SELECT hours FROM portal_packs WHERE id = ${p.pack_id}`;
    return { error: `That code is only for the ${only ? Number(only.hours) + "h" : "other"} package.` };
  }
  const list = Number(pack.price);
  const off = p.kind === "amount" ? Math.min(list, Number(p.value)) : Math.round(list * Math.min(100, Number(p.value))) / 100;
  const ps = await portalSettings(sql);
  const q = quote(list, off, ps.vat);
  return { promo: p, price: q.total, off: q.discount, list, quote: q };
}
const promoShape = (p) => ({ ...p, value: Number(p.value) });
const r2d = (n) => Math.round(n * 100) / 100;
/** owner, 2026-12-02: "always what has to be paid + VAT" — the package price is before VAT */
function quote(list, off, rate) {
  const subtotal = r2d(Math.max(0, list - off));
  const vat = r2d(subtotal * rate / 100);
  return { list: r2d(list), discount: r2d(off), subtotal, vat, vat_rate: rate, total: r2d(subtotal + vat) };
}
const addMonths = (iso, n) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 10); };
/** the seller details and the code, as they were the day it was paid */
async function freezeInvoice(sql, paymentId) {
  const ps = await portalSettings(sql);
  const seller = { name: ps.biz, address: ps.biz_address, trn: ps.trn, web: "ahmedtarek.tech" };
  await sql`UPDATE portal_payments p SET seller = ${JSON.stringify(seller)}::jsonb,
    promo_code = (SELECT code FROM portal_promos WHERE id = p.promo_id) WHERE id = ${paymentId} AND seller IS NULL`;
  await assignInvoiceNo(sql, paymentId).catch((e) => console.error("invoice no", e.message));
}
/* Invoice numbers (34): AT-YYYY-NNNNN, the year on Dubai's calendar, one after another with no gaps, given once to a
   real (not test) completed payment. The counter is a row in app_settings per year; it starts after the highest number
   already shown that year (old invoices keep theirs: db.js stores them). The payment row is locked and checked before
   the counter moves, so two freezes at once cannot use up a number for nothing. */
async function assignInvoiceNo(sql, paymentId) {
  const [p] = await sql`SELECT paid_at, created_at, invoice_no, status, is_test FROM portal_payments WHERE id = ${paymentId}`;
  if (!p || p.invoice_no || p.status !== "completed" || p.is_test) return p ? p.invoice_no : null;
  const year = new Date(p.paid_at || p.created_at).toLocaleDateString("en-CA", { timeZone: "Asia/Dubai" }).slice(0, 4);
  const key = "invoice_seq:" + year, like = `AT-${year}-%`;
  const [row] = await sql`WITH claim AS (
      SELECT id FROM portal_payments WHERE id = ${paymentId} AND invoice_no IS NULL AND status = 'completed' AND NOT coalesce(is_test, false) FOR UPDATE
    ), n AS (
      INSERT INTO app_settings (key, value)
        SELECT ${key}, (SELECT coalesce(max(nullif(split_part(invoice_no, '-', 3), '')::int), 0) + 1 FROM portal_payments WHERE invoice_no LIKE ${like})::text FROM claim
      ON CONFLICT (key) DO UPDATE SET value = greatest(app_settings.value::int + 1, EXCLUDED.value::int)::text
      RETURNING value
    )
    UPDATE portal_payments SET invoice_no = ${"AT-" + year + "-"} || lpad(n.value, 5, '0') FROM n WHERE portal_payments.id = ${paymentId} RETURNING invoice_no`;
  return row ? row.invoice_no : null;
}
const invoiceNo = (p) => p.invoice_no || `AT-${new Date(p.paid_at || p.created_at).getUTCFullYear()}-${String(p.id).padStart(5, "0")}`;
async function invoiceOf(sql, p) {
  const ps = await portalSettings(sql);
  const [c] = await sql`SELECT name, email, phone FROM clients WHERE id = ${p.client_id}`;
  const [promo] = p.promo_code ? [{ code: p.promo_code }] : p.promo_id ? await sql`SELECT code FROM portal_promos WHERE id = ${p.promo_id}` : [];
  const sel = p.seller || null;   // kept on the payment when it was paid (owner, 2026-12-21), so an old invoice never changes
  const list = Number(p.list_price != null ? p.list_price : p.amount);
  return {
    no: invoiceNo(p), status: p.status, test: !!p.is_test, issued: p.paid_at || p.created_at, created: p.created_at,
    seller: sel || { name: ps.biz, address: ps.biz_address, trn: ps.trn, web: "ahmedtarek.tech" },
    buyer: { name: c ? c.name : "", email: c ? c.email : "", phone: c ? c.phone : "" },
    item: { hours: Number(p.hours), months: p.months, expires_on: p.expires_on },
    currency: p.currency, list, discount: Number(p.discount || 0), code: promo ? promo.code : null,
    subtotal: Number(p.subtotal != null ? p.subtotal : list), vat: Number(p.vat || 0), vat_rate: Number(p.vat_rate || 0), total: Number(p.amount),
    ref: /^(free|test)-/.test(String(p.intent_id || "")) ? null : p.intent_id, method: String(p.intent_id || "").startsWith("free-") ? "Promo code" : String(p.intent_id || "").startsWith("test-") ? "Test (no money)" : "Ziina",
  };
}

/* ---------------- Ziina ---------------- */

const ZIINA = "https://api-v2.ziina.com/api";
async function ziina(path, opts = {}) {
  const r = await fetch(ZIINA + path, { ...opts, headers: { Authorization: "Bearer " + process.env.ZIINA_API_KEY, "Content-Type": "application/json" } });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((d && (d.message || d.error)) || `Ziina said ${r.status}`);
  return d;
}

/** checks a payment with Ziina and, the first time it is completed, adds the hours */
async function confirmPayment(sql, intentId) {
  const [p] = await sql`SELECT * FROM portal_payments WHERE intent_id = ${intentId}`;
  if (!p) return { error: "Payment not found" };
  if (p.status === "completed") return { payment: p, already: true };
  const intent = await ziina("/payment_intent/" + encodeURIComponent(intentId));
  const status = String(intent.status || "");
  if (status !== "completed") {
    await sql`UPDATE portal_payments SET status = ${status || p.status} WHERE id = ${p.id}`;
    return { payment: { ...p, status } };
  }
  // claim it once: two checks at the same moment must not add the hours twice
  const [won] = await sql`UPDATE portal_payments SET status = 'completed', paid_at = now() WHERE id = ${p.id} AND status <> 'completed' RETURNING *`;
  if (!won) return { payment: p, already: true };
  const today = todayIn(adminZone(await getSettings(sql)));
  const [pkg] = await sql`INSERT INTO hour_packages (client_id, hours, amount_paid, currency, purchased_at, expires_at, note)
    VALUES (${p.client_id}, ${p.hours}, ${p.is_test ? 0 : p.amount}, ${p.currency}, ${today}::date, (${today}::date + make_interval(months => ${p.months}))::date,
      ${(p.is_test ? "🧪 TEST (no money) · " : "Paid with Ziina · ") + intentId}) RETURNING id`;
  await sql`UPDATE portal_payments SET package_id = ${pkg.id}, expires_on = (SELECT expires_at FROM hour_packages WHERE id = ${pkg.id}) WHERE id = ${p.id}`;
  await freezeInvoice(sql, p.id);
  // the code's use is claimed with its limit in the same step (8/16). The money has already moved, so the hours stay
  // either way; a code that went over its limit is only told to the admin.
  let over = false;
  if (p.promo_id) {
    const [ok] = await sql`UPDATE portal_promos SET used = used + 1 WHERE id = ${p.promo_id} AND (max_uses IS NULL OR used < max_uses) RETURNING id`;
    if (!ok) { over = true; await sql`UPDATE portal_promos SET used = used + 1 WHERE id = ${p.promo_id}`; }
  }
  await log(sql, p.client_id, "paid", { hours: Number(p.hours), amount: Number(p.amount), currency: p.currency });
  const [c] = await sql`SELECT * FROM clients WHERE id = ${p.client_id}`;
  // 💰 the money can go into Floosy too (G7) — as a suggestion the admin approves or declines, never by itself
  if (!p.is_test && Number(p.amount) > 0) await suggestFloosyAdd(sql, { id: pkg.id, client_id: p.client_id, hours: p.hours, amount: p.amount, currency: p.currency, date: today }, "ziina").catch((e) => console.error("floosy suggestion", e.message));
  await addMessage(sql, p.client_id, "admin", `✅ Payment received: ${Number(p.hours)}h added to your balance. Thank you!`, null, "system");
  await mailAdmin(sql, `💳 ${c.name} paid ${Number(p.amount)} ${p.currency} (${Number(p.hours)}h)`, `${Number(p.hours)} hours were added to ${c.name}'s balance.${over ? "\n\n⚠️ The promo code on it was already used up when the payment finished." : ""}`, c.id, true);
  await mailClient(c, "Payment received ✓", `${Number(p.hours)} hours added`, `Thank you, ${firstName(c.name)}! ${Number(p.hours)} hours are on your balance now.`);
  return { payment: won, credited: true };
}

export async function ziinaWebhook(req, res, sql) {
  const [hk] = await sql`SELECT value FROM app_settings WHERE key = 'ziina_hook'`;
  const secret = process.env.ZIINA_WEBHOOK_SECRET || (hk ? JSON.parse(hk.value).secret : "");
  if (secret) {
    const raw = typeof req.body === "string" ? req.body : JSON.stringify(req.body || {});
    const want = crypto.createHmac("sha256", secret).update(raw).digest("hex");
    // Vercel hands over the parsed body, so a re-serialised copy may not match byte for byte: a mismatch is
    // only logged — nothing is trusted from the body anyway, the status is read back from Ziina below
    if (!safeEqual(String(req.headers["x-hmac-signature"] || ""), want)) console.warn("ziina webhook: signature did not match");
  }
  const b = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
  const id = b && b.data && b.data.id;
  // whatever the webhook says, the status is read back from Ziina itself before anything is added
  if (b.event === "payment_intent.status.updated" && id) await confirmPayment(sql, String(id)).catch((e) => console.error(e));
  return json(res, 200, { ok: true });
}

/* ---------------- calendar for the client (subscribe from Google Calendar) ---------------- */

/* The client's own feed (50): its own key (clients.cal_token), not the page link. meetings: the lessons to show;
   off: lessons to tell the calendar app are cancelled (G2) — only their time, nothing else. */
function icsOf(client, meetings, off = []) {
  const t = (d) => new Date(d).toISOString().replace(/[-:]|\.\d{3}/g, "");
  const esc = (s) => String(s || "").replace(/[\\;,]/g, (c) => "\\" + c).replace(/\n/g, "\\n");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//ahmedtarek.tech//lessons//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "X-WR-CALNAME:" + esc("Lessons with Ahmed"), "REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H"];
  const shown = new Set();
  for (const m of meetings) {
    shown.add(Number(m.id));
    const s = new Date(m.starts_at), e = new Date(s.getTime() + m.duration_min * 60000);
    lines.push("BEGIN:VEVENT", `UID:lesson-${m.id}@ahmedtarek.tech`, `DTSTAMP:${t(new Date())}`, `DTSTART:${t(s)}`, `DTEND:${t(e)}`,
      "SUMMARY:" + esc("Lesson with Ahmed" + (m.topic ? " — " + m.topic : "")),
      "DESCRIPTION:" + esc((m.link ? "Join: " + m.link + "\n" : "") + "Your page has the details."),
      ...(m.link ? ["LOCATION:" + esc(m.link)] : []),
      "SEQUENCE:0", "STATUS:CONFIRMED",
      "BEGIN:VALARM", "TRIGGER:-PT15M", "ACTION:DISPLAY", "DESCRIPTION:Lesson soon", "END:VALARM", "END:VEVENT");
  }
  for (const m of off) {
    const id = Number(m.meeting_id || m.id);
    if (shown.has(id)) continue;
    shown.add(id);
    const s = new Date(m.starts_at), e = new Date(s.getTime() + Number(m.duration_min || 60) * 60000);
    lines.push("BEGIN:VEVENT", `UID:lesson-${id}@ahmedtarek.tech`, `DTSTAMP:${t(new Date())}`, `DTSTART:${t(s)}`, `DTEND:${t(e)}`,
      "SUMMARY:" + esc("Cancelled"), "SEQUENCE:9", "STATUS:CANCELLED", "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map((l) => (l.length > 74 ? l.match(/.{1,74}/g).join("\r\n ") : l)).join("\r\n") + "\r\n";
}

/* ======================================================================
   CLIENT SIDE  (/api/share?token=T&do=…)
   ====================================================================== */

/** Extra fields for the client page's first load. */
export async function portalSummary(sql, client) {
  const ps = await portalSettings(sql);
  const packs = await sql`SELECT id, title, hours, price, currency, months, popular, blurb FROM portal_packs WHERE active ORDER BY position, hours`;
  const requests = await sql`SELECT * FROM portal_requests WHERE client_id = ${client.id}
    AND (status IN ('pending', 'countered') OR decided_at > now() - interval '7 days') ORDER BY created_at DESC LIMIT 20`;
  const [u] = await sql`SELECT count(*)::int AS n FROM portal_messages WHERE client_id = ${client.id} AND sender = 'admin' AND kind <> 'system' AND read_at IS NULL`;
  const payments = await sql`SELECT id, hours, amount, currency, status, created_at, paid_at, expires_on, is_test FROM portal_payments
    WHERE client_id = ${client.id} ORDER BY created_at DESC LIMIT 20`;
  return {
    profile: { name: client.name, email: client.email || "", phone: client.phone || "", timezone: client.timezone || "", onboarded: !!client.onboarded_at, currency: client.currency || "", has_photo: !!client.photo },
    fx: await rates(sql),
    portal: { test_buy: isTestBuyer(client), cancel_hours: ps.cancel_hours, lengths: ps.lengths, pay: ps.ziina, pay_test: ps.ziina_test, r2: ps.r2, vat: ps.vat, push_key: pushKey() },
    packs: packs.map((p) => ({ ...p, hours: Number(p.hours), price: Number(p.price) })),
    requests: requests.map(reqShape),
    unread: u.n,
    payments: payments.map((p) => ({ ...p, hours: Number(p.hours), amount: Number(p.amount) })),
    calendar_url: `${SITE()}/api/share?cal=${encodeURIComponent(await calToken(sql, client))}`,
  };
}

/** the client's calendar key, made the first time it is needed (50) */
export async function calToken(sql, client, rotate = false) {
  if (client.cal_token && !rotate) return client.cal_token;
  const fresh = crypto.randomBytes(24).toString("base64url");
  const [row] = rotate
    ? await sql`UPDATE clients SET cal_token_prev = coalesce(cal_token, cal_token_prev), cal_token = ${fresh} WHERE id = ${client.id} RETURNING cal_token`
    : await sql`UPDATE clients SET cal_token = coalesce(cal_token, ${fresh}) WHERE id = ${client.id} RETURNING cal_token`;
  client.cal_token = row ? row.cal_token : fresh;
  return client.cal_token;
}

/**
 * GET /api/share?cal=<key> — the client's calendar feed (50, G2). Their lessons from 30 days back plus "cancelled"
 * lines for the ones that went (last 60 days). Archived: cancelled lines only, for 60 days, then gone. An old key
 * (rotated on a password reset) gets cancelled lines only, so a calendar that still reads it empties itself.
 */
export async function clientCalendar(req, res, sql) {
  const key = String(req.query.cal || "").replace(/\.ics$/, "");
  if (key.length < 24) return json(res, 404, { error: "This calendar link is not valid anymore" });
  let [c] = await sql`SELECT id, archived_at, cal_token FROM clients WHERE cal_token = ${key}`;
  let onlyOff = false;
  if (!c) { [c] = await sql`SELECT id, archived_at, cal_token FROM clients WHERE cal_token_prev = ${key}`; onlyOff = true; }
  if (!c) return json(res, 404, { error: "This calendar link is not valid anymore" });
  if (c.archived_at) {
    if (Date.now() - new Date(c.archived_at).getTime() > 60 * DAY) return json(res, 404, { error: "This calendar link is not valid anymore" });
    onlyOff = true;
  }
  return sendIcs(res, c, await feedRows(sql, c.id, onlyOff));
}
async function feedRows(sql, clientId, onlyOff) {
  const off = await sql`SELECT meeting_id, starts_at, duration_min FROM cancelled_meetings
    WHERE client_id = ${clientId} AND cancelled_at > now() - interval '60 days' ORDER BY starts_at LIMIT 300`;
  const live = await sql`SELECT * FROM meetings WHERE client_id = ${clientId} AND starts_at > now() - interval '30 days' ORDER BY starts_at`;
  // cancelled-only: every lesson the feed ever showed is said to be off, with nothing but its time
  return onlyOff ? { meetings: [], off: [...live.map((m) => ({ meeting_id: m.id, starts_at: m.starts_at, duration_min: m.duration_min })), ...off] } : { meetings: live, off };
}
function sendIcs(res, client, rows) {
  res.setHeader("Content-Type", "text/calendar; charset=utf-8");
  res.setHeader("Cache-Control", "private, max-age=600");
  return res.status(200).send(icsOf(client, rows.meetings, rows.off));
}


/* ---------------- the client page's password (owner, 2026-12-02) ----------------
   Everyone makes a password the first time they open their link; after that the link asks for it.
   The session is a signed, HttpOnly cookie per client (so photos and files load too); it carries the
   password's version, so a new or reset password signs every other device out.
   Forgot → a flag for the admin, who makes a temporary password; the client must replace it on login. */
const PASS_DAYS = 180;
function hashPass(pw) {
  const salt = crypto.randomBytes(16);
  const h = crypto.scryptSync(String(pw), salt, 32, { N: 16384, r: 8, p: 1 });
  return `s1$${salt.toString("base64url")}$${h.toString("base64url")}`;
}
function passOk(pw, stored) {
  const [v, salt, hash] = String(stored || "").split("$");
  if (v !== "s1" || !salt || !hash) return false;
  const want = Buffer.from(hash, "base64url");
  const got = crypto.scryptSync(String(pw), Buffer.from(salt, "base64url"), want.length, { N: 16384, r: 8, p: 1 });
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}
function readCookie(req, name) {
  const all = String(req.headers.cookie || "").split(/;\s*/);
  for (const c of all) { const i = c.indexOf("="); if (i > 0 && c.slice(0, i) === name) return decodeURIComponent(c.slice(i + 1)); }
  return "";
}
const passCookie = (c) => `pt_${c.id}`;
export function clientSignedIn(req, c) {
  if (!c.pass_hash) return false;
  const p = verifyToken(readCookie(req, passCookie(c)));
  return !!(p && p.c === c.id && p.v === Number(c.pass_ver || 0));
}
function setPassCookie(res, c, ver) {
  const tok = sign({ c: c.id, v: ver, exp: Date.now() + PASS_DAYS * 864e5 });
  res.setHeader("Set-Cookie", `${passCookie(c)}=${tok}; Path=/; Max-Age=${PASS_DAYS * 86400}; HttpOnly; Secure; SameSite=Lax`);
}
export function tempPassword() {
  const abc = "abcdefghjkmnpqrstuvwxyz23456789", r = crypto.randomBytes(10);
  let s = ""; for (let i = 0; i < 10; i++) { s += abc[r[i] % abc.length]; if (i === 4) s += "-"; }
  return s;
}
const goodPass = (pw) => typeof pw === "string" && pw.length >= 8 && pw.length <= 200;

/* wrong passwords per address, across every client page (51): 20 in 15 minutes and that address waits.
   Kept in this instance's memory — a brake on guessing, on top of each page's own lock. */
const IP_FAILS = new Map();
function ipBlocked(ip) {
  if (!ip) return false;
  const e = IP_FAILS.get(ip);
  if (!e || Date.now() - e.at > 15 * 60000) return false;
  return e.n >= 20;
}
function ipFailed(ip) {
  if (!ip) return;
  const e = IP_FAILS.get(ip);
  if (!e || Date.now() - e.at > 15 * 60000) IP_FAILS.set(ip, { n: 1, at: Date.now() });
  else e.n++;
  if (IP_FAILS.size > 5000) IP_FAILS.clear();
}

/** the password screens' calls; returns a response, or null when the call is not one of them */
export async function clientAuth(req, res, sql, c) {
  const act = String(req.query.do || ""), b = req.body || {}, post = req.method === "POST";
  if (!act.startsWith("auth")) return null;
  res.setHeader("Cache-Control", "no-store");
  const signed = clientSignedIn(req, c);
  if (act === "auth" && req.method === "GET") {
    return json(res, 200, { has_pass: !!c.pass_hash, signed_in: signed, must_change: signed && !!c.pass_temp,
      reset_asked: !!c.pass_reset_asked_at, name: String(c.name || "").trim().split(/\s+/)[0], photo: c.photo || null });
  }
  if (!post) return json(res, 405, { error: "Method not allowed" });
  if (act === "auth_create") {   // the first password, or replacing a temporary one after logging in with it
    if (c.pass_hash && !(signed && c.pass_temp)) return json(res, 403, { error: "This page already has a password. Log in instead." });
    if (!goodPass(b.password)) return json(res, 400, { error: "Use at least 8 characters." });
    if (c.pass_hash && passOk(b.password, c.pass_hash)) return json(res, 400, { error: "Pick a new password, not the temporary one." });
    const ver = Number(c.pass_ver || 0) + 1;
    await sql`UPDATE clients SET pass_hash = ${hashPass(b.password)}, pass_ver = ${ver}, pass_temp = false, pass_reset_asked_at = NULL, pass_fails = 0, pass_locked_until = NULL WHERE id = ${c.id}`;
    setPassCookie(res, c, ver);
    return json(res, 200, { ok: true });
  }
  if (act === "auth_login") {
    if (!c.pass_hash) return json(res, 409, { error: "Create your password first.", auth: "create" });
    if (c.pass_locked_until && new Date(c.pass_locked_until) > new Date()) {
      const mins = Math.ceil((new Date(c.pass_locked_until) - Date.now()) / 60000);
      return json(res, 429, { error: `Too many tries. Wait ${mins} min, or tap “Forgot password”.` });
    }
    const ip = String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "").split(",")[0].trim();
    if (ipBlocked(ip)) return json(res, 429, { error: "Too many tries from here. Wait 15 min, or tap “Forgot password”." });
    if (!passOk(b.password || "", c.pass_hash)) {
      ipFailed(ip);
      // counted in the database in one step (8), so tries sent at the same moment can't each see the old count
      const [row] = await sql`UPDATE clients SET pass_fails = coalesce(pass_fails, 0) + 1 WHERE id = ${c.id} RETURNING pass_fails`;
      const fails = row ? Number(row.pass_fails) : 5;
      if (fails >= 5) await sql`UPDATE clients SET pass_fails = 0, pass_locked_until = now() + interval '15 minutes' WHERE id = ${c.id}`;
      return json(res, 401, { error: fails >= 5 ? "Too many tries. Wait 15 min, or tap “Forgot password”." : "That password is not right." });
    }
    await sql`UPDATE clients SET pass_fails = 0, pass_locked_until = NULL WHERE id = ${c.id}`;
    setPassCookie(res, c, Number(c.pass_ver || 0));
    return json(res, 200, { ok: true, must_change: !!c.pass_temp });
  }
  if (act === "auth_forgot") {
    const recent = c.pass_reset_asked_at && Date.now() - new Date(c.pass_reset_asked_at).getTime() < 10 * 60000;
    if (!recent) {
      await sql`UPDATE clients SET pass_reset_asked_at = now() WHERE id = ${c.id}`;
      await mailAdmin(sql, `🔑 ${c.name} forgot their password`, "Open their page in the admin and tap “Reset password” to make a temporary one.", c.id);
    }
    return json(res, 200, { ok: true });
  }
  // owner, 2026-12-21: a new password from the "Me" window; every other device is signed out
  if (act === "auth_change") {
    if (!signed) return json(res, 401, { error: "Please log in first.", auth: "login" });
    if (!passOk(b.old || "", c.pass_hash)) return json(res, 400, { error: "Your current password is not right." });
    if (!goodPass(b.password)) return json(res, 400, { error: "Use at least 8 characters." });
    const ver = Number(c.pass_ver || 0) + 1;
    await sql`UPDATE clients SET pass_hash = ${hashPass(b.password)}, pass_ver = ${ver}, pass_temp = false WHERE id = ${c.id}`;
    setPassCookie(res, c, ver);
    const cal = await calToken(sql, c, true);   // a new password, a new calendar key (50)
    return json(res, 200, { ok: true, calendar_url: `${SITE()}/api/share?cal=${encodeURIComponent(cal)}` });
  }
  if (act === "auth_logout") {
    res.setHeader("Set-Cookie", `${passCookie(c)}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`);
    return json(res, 200, { ok: true });
  }
  return json(res, 404, { error: "Not found" });
}

export async function clientPortal(req, res, sql, client) {
  const act = String(req.query.do || "");
  const b = req.body || {};
  const post = req.method === "POST";

  // the old feed address (the page link + do=ics) leaked the page key: it now only says every lesson is cancelled,
  // so a calendar still subscribed to it empties itself; the page hands out the new address (calendar_url, 50)
  if (act === "ics" && req.method === "GET") return sendIcs(res, client, await feedRows(sql, client.id, true));

  // a visit, a tab, a tap that tells something (package looked at, booking started …)
  if (act === "track" && post) {
    const list = (Array.isArray(b.events) ? b.events : [b]).slice(0, 20);
    for (const e of list) {
      const kind = clean(e && e.kind, 40).replace(/[^\w:.-]/g, "");
      // only what the admin side reads is kept (owner, 2026-12-21: no storage that means nothing)
      if (kind && TRACKED.has(kind)) await log(sql, client.id, "v:" + kind, e.meta && typeof e.meta === "object" ? e.meta : null);
    }
    await sql`UPDATE clients SET last_seen_at = now() WHERE id = ${client.id}`;
    return json(res, 200, { ok: true });
  }

  if (act === "push" && post) {
    const ok = await savePush(sql, b.sub, client.id);
    if (ok === "taken") return json(res, 409, { error: "This device is already linked to someone else." });
    return json(res, ok ? 200 : 400, ok ? { ok: true } : { error: "Couldn't turn notifications on." });
  }
  if (act === "manifest" && req.method === "GET") {
    res.setHeader("Content-Type", "application/manifest+json");
    res.setHeader("Cache-Control", "private, max-age=3600");
    return res.status(200).send(JSON.stringify({
      name: "Lessons with Ahmed", short_name: "Lessons", start_url: `/c/${client.share_token}`, scope: "/", display: "standalone",
      background_color: "#ffffff", theme_color: "#ff2e7e",
      icons: [{ src: "/assets/ahmed-app-192.png", sizes: "192x192", type: "image/png" }, { src: "/assets/ahmed-app-512.png", sizes: "512x512", type: "image/png" }],
    }));
  }
  if (act === "invoice" && req.method === "GET") {
    const [p] = await sql`SELECT * FROM portal_payments WHERE id = ${Number(req.query.id) || 0} AND client_id = ${client.id} AND status = 'completed'`;
    if (!p) return json(res, 404, { error: "Invoice not found." });
    return json(res, 200, { invoice: await invoiceOf(sql, p) });
  }

  if (act === "currency" && post) {
    const c = String(b.currency || "").toUpperCase();
    if (!FX.includes(c)) return json(res, 400, { error: "Unknown currency." });
    await sql`UPDATE clients SET currency = ${c} WHERE id = ${client.id}`;
    return json(res, 200, { ok: true });
  }
  // their own clock (owner, 2026-12-21): what they pick on their page is what Ahmed sees too
  if (act === "timezone" && post) {
    if (!isZone(b.timezone)) return json(res, 400, { error: "Unknown time zone." });
    await sql`UPDATE clients SET timezone = ${b.timezone} WHERE id = ${client.id}`;
    return json(res, 200, { ok: true });
  }
  if (act === "profile" && post) {
    // owner, 2026-12-21: what Ahmed already wrote stays unless they write something new; phone and photo are optional
    const name = clean(b.name, 200) || client.name || "", email = (clean(b.email, 200) || client.email || "").toLowerCase();
    const phone = clean(b.phone, 40).replace(/[^\d+ ]/g, "") || client.phone || "";
    if (name.length < 2) return json(res, 400, { error: "Please write your full name." });
    if (!EMAIL_RE.test(email)) return json(res, 400, { error: "Please write a correct email." });
    if (phone && !/^\+\d[\d ]{6,}$/.test(phone)) return json(res, 400, { error: "Please pick your country code and write your number." });
    const tz = isZone(b.timezone) ? b.timezone : client.timezone;
    const currency = FX.includes(String(b.currency || "").toUpperCase()) ? String(b.currency).toUpperCase() : client.currency || "AED";
    // owner, 2026-12-02: every client has a photo — cropped on their side to a small square
    let photo = client.photo;
    if (typeof b.photo === "string" && b.photo) {
      if (b.photo.length > 400000 || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(b.photo)) return json(res, 400, { error: "Please choose a JPEG, PNG or WebP photo." });
      photo = b.photo;
    }
    await sql`UPDATE clients SET name = ${name}, email = ${email}, phone = ${phone || null}, timezone = ${tz || null}, currency = ${currency}, photo = ${photo}, onboarded_at = coalesce(onboarded_at, now()) WHERE id = ${client.id}`;
    await log(sql, client.id, "profile", { calendar: !!b.calendar });
    return json(res, 200, { ok: true });
  }

  /* ----- chat ----- */
  if (act === "chat" && req.method === "GET") {
    const after = Math.max(0, Number(req.query.after) || 0);
    const rows = await sql`SELECT * FROM (SELECT * FROM portal_messages WHERE client_id = ${client.id} AND id > ${after} ORDER BY id DESC LIMIT 200) x ORDER BY id`;
    if (!req.query.peek) await sql`UPDATE portal_messages SET read_at = now() WHERE client_id = ${client.id} AND sender = 'admin' AND read_at IS NULL`;
    const [un] = await sql`SELECT count(*)::int AS n FROM portal_messages WHERE client_id = ${client.id} AND sender = 'admin' AND kind <> 'system' AND read_at IS NULL`;
    const [seen] = await sql`SELECT max(id) AS id FROM portal_messages WHERE client_id = ${client.id} AND sender = 'client' AND read_at IS NOT NULL`;
    return json(res, 200, { messages: rows.map(msgShape), seen: seen && seen.id ? Number(seen.id) : 0, unread: un.n });
  }
  if (act === "chat" && post) {
    const text = clean(b.text, 4000);
    const file = await readAttachment(sql, b, client.id, `c${client.id}:`);
    if (file && file.error) return json(res, 400, { error: file.error });
    if (!text && !file) return json(res, 400, { error: "Write something first." });
    const m = await addMessage(sql, client.id, "client", text, file);
    await sql`UPDATE clients SET last_seen_at = now() WHERE id = ${client.id}`;
    await mailAboutMessage(sql, client, "client", text);
    return json(res, 201, { message: msgShape(m) });
  }
  if (act === "file" && req.method === "GET") {
    const [m] = await sql`SELECT * FROM portal_messages WHERE id = ${Number(req.query.id) || 0} AND client_id = ${client.id}`;
    return serveFile(sql, res, m);
  }
  if (act === "r2" && post) {
    const cfg = r2cfg(); if (!cfg) return json(res, 409, { error: "File storage is not set up." });
    const name = safeName(b.name), k = chatKind(name);
    if (typeof k === "string") return json(res, 400, { error: k });
    if (!(Number(b.size) > 0 && Number(b.size) <= 100 * 1024 * 1024)) return json(res, 400, { error: "A file can be up to 100 MB." });
    const key = `portal/${client.id}/${Date.now()}-${crypto.randomBytes(6).toString("hex")}-${name}`;
    return json(res, 200, { url: presign(cfg, "PUT", key, 900), key });
  }

  /* ----- booking ----- */
  if (act === "request" && post) {
    const ps = await portalSettings(sql);
    const kind = b.kind === "reschedule" ? "reschedule" : "book";
    const tz = isZone(b.tz) ? b.tz : client.timezone || "UTC";
    let duration = Math.round(Number(b.duration_min) || 60);
    let meetingId = null, lateMove = false;
    if (kind === "reschedule") {
      const [m] = await sql`SELECT * FROM meetings WHERE id = ${Number(b.meeting_id) || 0} AND client_id = ${client.id} AND starts_at > now()`;
      if (!m) return json(res, 404, { error: "That lesson was not found." });
      meetingId = m.id; duration = m.duration_min;
      // owner, 2026-12-21: moving a lesson inside the cancel window is a late cancel unless Ahmed agrees
      if ((new Date(m.starts_at).getTime() - Date.now()) / 3600000 < ps.cancel_hours) {
        if (!b.accept_late) return json(res, 409, { late_move: true, error: `Less than ${ps.cancel_hours}h before the lesson. Moving it this late counts as a late cancel (its ${m.duration_min / 60}h are used) — unless Ahmed agrees to move it for free.` });
        lateMove = true;
      }
      await sql`UPDATE portal_requests SET status = 'withdrawn', decided_at = now() WHERE client_id = ${client.id} AND meeting_id = ${m.id} AND status IN ('pending', 'countered')`;
    } else if (!ps.lengths.includes(duration)) duration = 60;
    const slots = readSlots(b.slots, tz);
    if (!slots.length) return json(res, 400, { error: "Pick at least one time that is still ahead." });
    const mine = await sql`SELECT id, starts_at, duration_min FROM meetings WHERE client_id = ${client.id} AND starts_at + (duration_min * interval '1 minute') > now()`;
    const own = slots.filter((s) => { const a = new Date(s.starts_at).getTime(), z = a + duration * 60000;
      return mine.some((m) => m.id !== meetingId && new Date(m.starts_at).getTime() < z && a < new Date(m.starts_at).getTime() + m.duration_min * 60000); });
    if (own.length) return json(res, 409, { error: own.length === slots.length ? "You already have a lesson at that time — pick another." : "One of those times overlaps a lesson you already have — remove it and send again.", own: true });
    const repeat = kind === "book" ? readRepeatReq(b.repeat) : null;
    const scope = kind === "reschedule" && b.scope === "following" ? "following" : "one";
    if (!(await lockClient(sql, client.id))) return json(res, 409, BUSY);
    let r;
    try {
    if (kind === "book") {
      const bal = await balanceOf(sql, client.id);
      if (bal.free + 1e-9 < duration / 60) return json(res, 400, { error: `Your free balance is ${bal.free}h — not enough for a ${duration / 60}h lesson. Buy hours first.`, buy: true });
      // owner, 2026-12-21: hours that expire before the lesson can't pay for it
      const latest = slots.reduce((a, s) => (s.starts_at > a ? s.starts_at : a), slots[0].starts_at);
      const cf = await creditFor(sql, client.id, [{ date: dayIn(latest, tz) }], duration / 60);
      if (!cf.covered[0]) {
        const ex = (cf.expiries || []).filter((e) => e.date <= dayIn(latest, tz)).pop();
        return json(res, 400, { buy: true, expiry: true, error: ex ? `Your hours expire on ${ex.date} — before that lesson. Pick an earlier time, or buy hours to cover it.` : "Your hours don't cover that date. Pick an earlier time, or buy hours to cover it." });
      }
    }
    [r] = await sql`INSERT INTO portal_requests (client_id, kind, meeting_id, duration_min, tz, slots, note, repeat, scope, late)
      VALUES (${client.id}, ${kind}, ${meetingId}, ${duration}, ${tz}, ${JSON.stringify(slots)}::jsonb, ${clean(b.note, 500) || null}, ${repeat ? JSON.stringify(repeat) : null}::jsonb, ${scope}, ${lateMove}) RETURNING *`;
    } finally { await unlockClient(sql, client.id); }
    await sql`UPDATE clients SET timezone = coalesce(timezone, ${tz}) WHERE id = ${client.id}`;
    await log(sql, client.id, kind === "book" ? "request" : "reschedule", { slots: slots.length, duration });
    // the chat line is the client's own words, so their own clock; Ahmed's email says "their time"
    const lineOf = (who) => slots.map((s) => "• " + whenIn(s.starts_at, tz) + ` (${who} time)`).join("\n");
    await addMessage(sql, client.id, "client", `${kind === "book" ? (repeat ? "🔁 Asked for repeating lessons — " + repeatWords(repeat) : "📅 Asked for a lesson") : scope === "following" ? "🔁 Asked to move this lesson and all the ones after it" : "🔁 Asked to move a lesson"}${lateMove ? " (late — less than " + ps.cancel_hours + "h before)" : ""} (${duration} min). Free at:\n${lineOf("my")}${b.note ? "\n\n" + clean(b.note, 500) : ""}`, null, "system");
    await mailAdmin(sql, `${kind === "book" ? "📅" : "🔁"} ${client.name} ${kind === "book" ? "asks for a lesson" : lateMove ? "asks to move a lesson (late)" : "asks to move a lesson"}`, lineOf("their"), client.id);
    return json(res, 201, { request: reqShape(r) });
  }
  if (act === "answer" && post) {   // the client's answer to a time the admin offered
    // claim it first, so two taps (or the alert and the card) can't both book it
    const [r] = await sql`UPDATE portal_requests SET status = 'answering' WHERE id = ${Number(b.request_id) || 0} AND client_id = ${client.id} AND status = 'countered' RETURNING *`;
    if (!r) return json(res, 404, { error: "That offer is not open any more." });
    const back = () => sql`UPDATE portal_requests SET status = 'countered' WHERE id = ${r.id} AND status = 'answering'`;
    if (b.accept && new Date(r.counter.starts_at).getTime() <= Date.now()) {
      await sql`UPDATE portal_requests SET status = 'expired', decided_at = now() WHERE id = ${r.id}`;
      return json(res, 400, { error: "That time has already passed — please pick new times.", passed: true });
    }
    if (b.accept && !(await lockClient(sql, client.id))) { await back(); return json(res, 409, BUSY); }
    try {
    if (b.accept && r.kind === "book") {
      const bal = await balanceOf(sql, client.id);
      // this request's own hours are already held in "waiting", so they count as free for it
      if (bal.room < -1e-9) { await back(); return json(res, 400, { error: `Your free balance is ${bal.free}h — not enough for this lesson. Buy hours first.`, buy: true }); }
    }
    // the offered day and length are checked against their hours (#5): expiry, and for a move the lesson itself left out
    if (b.accept && !r.repeat) {
      const dur = Number(r.counter && r.counter.duration_min) || r.duration_min;
      const charge = r.kind === "reschedule" && r.late && r.counter && r.counter.charge_late === true;
      const [old] = r.kind === "reschedule" && r.meeting_id ? await sql`SELECT * FROM meetings WHERE id = ${r.meeting_id} AND client_id = ${client.id}` : [];
      const cands = [...(charge && old ? [{ date: lessonDay(old) }] : []), { date: dayIn(r.counter.starts_at, r.tz) }];
      const cf = await creditFor(sql, client.id, cands, dur / 60, old ? [old.id] : []);
      if (!cf.covered[cands.length - 1]) { await back(); return json(res, 409, { beyond: true, buy: true, error: "Your hours don't cover a lesson on that day (they run out or expire before it). Buy hours first, then accept." }); }
    }
    if (!b.accept) {
      await sql`UPDATE portal_requests SET status = 'declined_by_client', decided_at = now() WHERE id = ${r.id}`;
      await addMessage(sql, client.id, "client", "❌ The time you offered doesn't work for me.", null, "system");
      await mailAdmin(sql, `❌ ${client.name} said no to the time you offered`, "Open the chat to find another time.", client.id);
      return json(res, 200, { ok: true });
    }
    // a late move Ahmed offered to count as a late cancel (6): the old lesson's hours are used, dated on its own day
    let charged = 0;
    if (r.kind === "reschedule" && r.late && r.counter && r.counter.charge_late === true && r.meeting_id) {
      const [old] = await sql`SELECT * FROM meetings WHERE id = ${r.meeting_id} AND client_id = ${client.id}`;
      if (old) {
        charged = Math.round(old.duration_min / 15) / 4;
        await sql`INSERT INTO client_sessions (client_id, session_date, hours, topic, meeting_id)
          VALUES (${client.id}, ${lessonDay(old)}::date, ${charged}, ${"Moved late (counts like a late cancel)"}, ${null})`;
      }
    }
    if (r.counter.duration_min && Number(r.counter.duration_min) !== r.duration_min) {
      r.duration_min = Number(r.counter.duration_min);
      await sql`UPDATE portal_requests SET duration_min = ${r.duration_min} WHERE id = ${r.id}`;
      if (r.kind === "reschedule" && r.meeting_id) await sql`UPDATE meetings SET duration_min = ${r.duration_min} WHERE id = ${r.meeting_id} AND client_id = ${client.id}`;
    }
    let m;
    if (r.repeat) { const ss = await settleSeries(sql, r, [r.counter.starts_at]); if (ss.error) { await back(); return json(res, 400, { error: ss.error }); } m = ss.rows[0]; }
    else m = await settle(sql, r, r.counter.starts_at);
    await sql`UPDATE portal_requests SET status = 'approved', chosen = ${r.counter.starts_at}::timestamptz, decided_at = now() WHERE id = ${r.id}`;
    await log(sql, client.id, "accepted_offer");
    kickGoogle(sql);
    await addMessage(sql, client.id, "client", `✅ Accepted: ${whenIn(r.counter.starts_at, r.tz)} (my time).${charged ? ` (late move: ${charged}h used)` : ""}`, null, "system");
    await mailAdmin(sql, `✅ ${client.name} accepted your time`, whenIn(r.counter.starts_at, r.tz) + " (their time)", client.id);
    return json(res, 200, { meeting: shape(m), charged_hours: charged });
    } catch (e) { await back(); throw e; }
    finally { if (b.accept) await unlockClient(sql, client.id); }
  }
  /* ----- booking straight from Ahmed's free time (owner, 2026-12-22; docs/time-booking-logic.md §3) ----- */
  if (act === "free" && req.method === "GET") {
    const ps = await portalSettings(sql);
    const dur = Math.round(Number(req.query.dur) || 60);
    if (!ps.lengths.includes(dur)) return json(res, 400, { error: "Pick one of the lesson lengths." });
    const f = await freeStarts(sql, dur);
    res.setHeader("Cache-Control", "no-store");
    return json(res, 200, { ...f, dur, tz: adminZone(await getSettings(sql)), notice_h: NOTICE_H });
  }
  if (act === "book_free" && post) {
    const ps = await portalSettings(sql);
    const dur = Math.round(Number(b.duration_min) || 0);
    if (!ps.lengths.includes(dur)) return json(res, 400, { error: "Pick one of the lesson lengths." });
    const at = new Date(String(b.starts_at || ""));
    if (isNaN(at)) return json(res, 400, { error: "Pick one of the free times." });
    const startsAt = at.toISOString();
    const tz = isZone(b.tz) ? b.tz : isZone(client.timezone) ? client.timezone : "UTC";
    // one booking step at a time for this client (two taps, two tabs)
    if (!(await lockClient(sql, client.id))) return json(res, 409, BUSY);
    // refusals are answered after the lock is let go, so the client's next tap never meets a lock still held
    const TAKEN = [409, { taken: true, error: "That time was just taken — here are the free times again." }];
    let m = null, no = null;
    try {
      // still free? (another client may have taken it since the list was drawn)
      const f = await freeStarts(sql, dur);
      const bal = f.unpublished || !f.free.includes(startsAt) ? null : await balanceOf(sql, client.id);
      if (!bal) no = TAKEN;
      // the same hours rule as when Ahmed approves a request, but no "book anyway": nothing past the hours they have
      else if (bal.room + 1e-9 < dur / 60) no = [400, { buy: true, error: `Your free balance is ${bal.free}h — not enough for a ${dur / 60}h lesson. Buy hours first.` }];
      else if (!(await creditFor(sql, client.id, [{ date: dayIn(startsAt, tz) }], dur / 60)).covered[0]) {
        no = [400, { buy: true, expiry: true, error: "Your hours don't cover that date (they run out or expire before it). Pick an earlier time, or buy hours first." }];
      } else {
        // made exactly as an approved request makes it
        m = await settle(sql, { kind: "book", client_id: client.id, duration_min: dur, tz, note: null }, startsAt);
        // two clients on one time at the same moment: the first one saved keeps it, the other is taken back
        if (await lostRace(sql, m)) {
          await tombstone(sql, [{ id: m.id }]);
          await sql`DELETE FROM meetings WHERE id = ${m.id} AND client_id = ${client.id}`;
          kickGoogle(sql);
          no = TAKEN;
        }
      }
    } finally { await unlockClient(sql, client.id); }
    if (no) return json(res, no[0], no[1]);
    kickGoogle(sql);
    await log(sql, client.id, "book_free", { starts_at: startsAt, duration: dur });
    await addMessage(sql, client.id, "client", `✅ Booked a free time: ${whenIn(startsAt, tz)} (my time), ${dur} min.`, null, "system");
    const aTz = adminZone(await getSettings(sql));
    await mailAdmin(sql, `✅ ${client.name} booked ${whenIn(startsAt, aTz)}`, `${dur} min, from your free time · ${whenIn(startsAt, tz)} their time (${tz})`, client.id, true);
    await mailClient(client, "Your lesson is booked ✅", "See you then!", `${whenIn(startsAt, tz)} (your time), ${dur} min.`);
    return json(res, 201, { meeting: shape(m) });
  }
  if (act === "withdraw" && post) {
    await sql`UPDATE portal_requests SET status = 'withdrawn', decided_at = now() WHERE id = ${Number(b.request_id) || 0} AND client_id = ${client.id} AND status IN ('pending', 'countered')`;
    return json(res, 200, { ok: true });
  }
  if (act === "cancel" && post) {
    const ps = await portalSettings(sql);
    const [m] = await sql`SELECT * FROM meetings WHERE id = ${Number(b.meeting_id) || 0} AND client_id = ${client.id} AND starts_at > now()`;
    if (!m) return json(res, 404, { error: "That lesson was not found." });
    const hoursBefore = (new Date(m.starts_at).getTime() - Date.now()) / 3600000;
    const late = hoursBefore < ps.cancel_hours;
    if (late && !b.accept_loss) return json(res, 409, { error: `Less than ${ps.cancel_hours}h before the lesson: cancelling now uses its ${m.duration_min / 60}h.`, late: true });
    // claim it first (8/16): only the call that really deletes the lesson goes on to charge for it, so two taps at once
    // cancel it once. The headstone is written before (it needs the row), and is harmless when the other call won.
    await tombstone(sql, [{ id: m.id }]);
    const [gone] = await sql`DELETE FROM meetings WHERE id = ${m.id} AND client_id = ${client.id} RETURNING *`;
    if (!gone) return json(res, 404, { error: "That lesson was already cancelled." });
    // the rest of the series after this one goes too (only ever the ones still more than the window away — no loss)
    let rest = [];
    if (b.scope === "following" && m.series_id) {
      const after = await sql`SELECT id FROM meetings WHERE series_id = ${m.series_id} AND client_id = ${client.id}
        AND starts_at > ${new Date(m.starts_at).toISOString()}::timestamptz`;
      if (after.length) {
        const ids = after.map((x) => Number(x.id));
        await tombstone(sql, ids.map((id) => ({ id })));
        rest = await sql`DELETE FROM meetings WHERE id = ANY(${ids}::int[]) AND client_id = ${client.id} RETURNING *`;
      }
    }
    // a late cancel uses the hours of every lesson inside the window, not only the first (owner, 2026-12-21),
    // each dated on its own lesson day (#2) and linked to its meeting
    const charged = late ? [gone, ...rest.filter((x) => (new Date(x.starts_at).getTime() - Date.now()) / 3600000 < ps.cancel_hours)] : [];
    for (const x of charged) {
      await sql`INSERT INTO client_sessions (client_id, session_date, hours, topic, meeting_id)
        VALUES (${client.id}, ${lessonDay(x)}::date, ${x.duration_min / 60}, ${"Cancelled late (less than " + ps.cancel_hours + "h before)"}, ${x.id})`;
    }
    const goneIds = [gone, ...rest].map((x) => Number(x.id));
    await sql`DELETE FROM meeting_files WHERE meeting_id = ANY(${goneIds}::int[])`;
    await sql`UPDATE portal_requests SET status = 'withdrawn', decided_at = now() WHERE meeting_id = ANY(${goneIds}::int[]) AND status IN ('pending', 'countered')`;
    kickGoogle(sql);
    await log(sql, client.id, late ? "cancel_late" : "cancel", { hours_before: Math.round(hoursBefore) });
    const when = whenIn(m.starts_at, m.timezone || "UTC");
    await addMessage(sql, client.id, "client", `🚫 Cancelled the lesson on ${when}${rest.length ? ` and the ${rest.length} after it` : ""}${late ? ` (late: the hours of ${charged.length > 1 ? charged.length + " lessons" : "the first one"} are used)` : " (hours returned)"}${b.reason ? "\nReason: " + clean(b.reason, 300) : ""}`, null, "system");
    await mailAdmin(sql, `🚫 ${client.name} cancelled ${when}`, late ? "Late cancellation: the hours were used." : "The hours went back to their balance.", client.id);
    return json(res, 200, { ok: true, late, also: rest.length, charged_hours: late ? charged.reduce((h, x) => h + x.duration_min / 60, 0) : 0 });
  }

  /* ----- paying with Ziina ----- */
  if (act === "promo" && post) {
    const [pk] = await sql`SELECT * FROM portal_packs WHERE id = ${Number(b.pack_id) || 0} AND active`;
    if (!pk) return json(res, 404, { error: "That package is not on sale any more." });
    const r = await applyPromo(sql, b.code, client, pk);
    if (r.error) return json(res, 400, { error: r.error });
    return json(res, 200, { code: r.promo.code, kind: r.promo.kind, value: Number(r.promo.value), list: r.list, off: r.off, price: r.price, quote: r.quote });
  }
  if (act === "pay" && post) {
    if (!process.env.ZIINA_API_KEY) return json(res, 409, { error: "Online payment is not set up yet." });
    const [p] = await sql`SELECT * FROM portal_packs WHERE id = ${Number(b.pack_id) || 0} AND active`;
    if (!p) return json(res, 404, { error: "That package is not on sale any more." });
    const testBuy = !!b.test;
    if (testBuy && !isTestBuyer(client)) return json(res, 403, { error: "Test purchases aren't available for this account." });
    // owner, 2026-12-02: before paying they confirm the hours expire and what is not used is lost
    if (!b.agree) return json(res, 400, { error: "Please confirm the hours policy first.", policy: true });
    const psx = await portalSettings(sql);
    let q = quote(Number(p.price), 0, psx.vat), promo = null;
    if (b.code) {
      const r = await applyPromo(sql, b.code, client, p);
      if (r.error) return json(res, 400, { error: r.error });
      q = r.quote; promo = r.promo;
    }
    const price = q.total;
    const todayP = todayIn(adminZone(await getSettings(sql)));
    const expiresOn = addMonths(todayP, p.months);
    // 🧪 a test purchase acts paid and confirmed at once — no Ziina page (owner, 2026-12-02)
    if (testBuy) {
      const [pkg] = await sql`INSERT INTO hour_packages (client_id, hours, amount_paid, currency, purchased_at, expires_at, note)
        VALUES (${client.id}, ${p.hours}, ${0}, ${p.currency || "AED"}, ${todayP}::date, ${expiresOn}::date, ${"🧪 TEST (no money)"}) RETURNING id`;
      const [pay] = await sql`INSERT INTO portal_payments (client_id, pack_id, intent_id, amount, currency, hours, months, status, package_id, promo_id, list_price, paid_at,
          discount, subtotal, vat, vat_rate, agreed_at, expires_on, is_test)
        VALUES (${client.id}, ${p.id}, ${"test-" + crypto.randomBytes(8).toString("hex")}, ${price}, ${p.currency || "AED"}, ${p.hours}, ${p.months}, 'completed', ${pkg.id}, ${promo ? promo.id : null}, ${Number(p.price)}, now(),
          ${q.discount}, ${q.subtotal}, ${q.vat}, ${q.vat_rate}, now(), ${expiresOn}::date, true) RETURNING id`;
      await log(sql, client.id, "paid", { hours: Number(p.hours), amount: price, test: true });
      await addMessage(sql, client.id, "admin", `🧪 Test payment confirmed: ${Number(p.hours)}h added (no money moved).`, null, "system");
      return json(res, 200, { test: true, hours: Number(p.hours), payment_id: pay.id, total: price, currency: p.currency || "AED" });
    }
    // a code that makes it free: no payment page, the hours land straight away
    if (price <= 0 && promo) {
      // the use is claimed with the code's limit in one step before any hours are given (8/16)
      const [won] = await sql`UPDATE portal_promos SET used = used + 1 WHERE id = ${promo.id} AND active AND (max_uses IS NULL OR used < max_uses) RETURNING id`;
      if (!won) return json(res, 400, { error: "That code has been used up." });
      const today = todayIn(adminZone(await getSettings(sql)));
      const [pkg] = await sql`INSERT INTO hour_packages (client_id, hours, amount_paid, currency, purchased_at, expires_at, note)
        VALUES (${client.id}, ${p.hours}, ${0}, ${p.currency || "AED"}, ${today}::date, (${today}::date + make_interval(months => ${p.months}))::date, ${"Free with code " + promo.code}) RETURNING id`;
      await sql`INSERT INTO portal_payments (client_id, pack_id, intent_id, amount, currency, hours, months, status, package_id, promo_id, list_price, paid_at,
          discount, subtotal, vat, vat_rate, agreed_at, expires_on)
        VALUES (${client.id}, ${p.id}, ${"free-" + crypto.randomBytes(8).toString("hex")}, ${0}, ${p.currency || "AED"}, ${p.hours}, ${p.months}, 'completed', ${pkg.id}, ${promo.id}, ${Number(p.price)}, now(),
          ${q.discount}, ${q.subtotal}, ${q.vat}, ${q.vat_rate}, now(), ${expiresOn}::date)`;
      await log(sql, client.id, "paid", { hours: Number(p.hours), amount: 0, code: promo.code });
      await addMessage(sql, client.id, "admin", `🎁 ${Number(p.hours)}h added with code ${promo.code}. Enjoy!`, null, "system");
      await mailAdmin(sql, `🎁 ${client.name} used code ${promo.code} (${Number(p.hours)}h free)`, "The hours were added to their balance.", client.id, true);
      const [fp] = await sql`SELECT id FROM portal_payments WHERE client_id = ${client.id} AND package_id = ${pkg.id}`;
      if (fp) await freezeInvoice(sql, fp.id);
      return json(res, 200, { free: true, hours: Number(p.hours), payment_id: fp ? fp.id : null });
    }
    const amount = Math.round(price * 100);
    if (amount < 200) return json(res, 400, { error: "After the discount the price is below Ziina's 2 AED minimum." });
    const back = `${SITE()}/c/${client.share_token}`;
    const intent = await ziina("/payment_intent", {
      method: "POST",
      body: JSON.stringify({
        amount, currency_code: p.currency || "AED", message: `${Number(p.hours)}h of lessons — ${client.name}${promo ? " (code " + promo.code + ")" : ""}`.slice(0, 120),
        success_url: `${back}?paid={PAYMENT_INTENT_ID}`, cancel_url: `${back}?pay=cancelled`, failure_url: `${back}?pay=failed`,
        test: testBuy || String(process.env.ZIINA_TEST || "").toLowerCase() === "on",
      }),
    });
    if (!intent.id || !intent.redirect_url) return json(res, 502, { error: "Ziina did not give a payment page." });
    await sql`INSERT INTO portal_payments (client_id, pack_id, intent_id, amount, currency, hours, months, status, promo_id, list_price,
        discount, subtotal, vat, vat_rate, agreed_at, expires_on, is_test)
      VALUES (${client.id}, ${p.id}, ${intent.id}, ${price}, ${p.currency || "AED"}, ${p.hours}, ${p.months}, ${intent.status || "created"}, ${promo ? promo.id : null}, ${Number(p.price)},
        ${q.discount}, ${q.subtotal}, ${q.vat}, ${q.vat_rate}, now(), ${expiresOn}::date, ${testBuy})`;
    await log(sql, client.id, "pay_start", { pack: p.id, hours: Number(p.hours), price, code: promo ? promo.code : null });
    return json(res, 200, { url: intent.redirect_url });
  }
  if (act === "paid" && post) {
    const id = clean(b.intent, 100);
    const [mine] = await sql`SELECT id FROM portal_payments WHERE intent_id = ${id} AND client_id = ${client.id}`;
    if (!mine) return json(res, 404, { error: "Payment not found." });
    const r = await confirmPayment(sql, id);
    if (r.error) return json(res, 400, { error: r.error });
    return json(res, 200, { status: r.payment.status, hours: Number(r.payment.hours), credited: !!r.credited || !!r.already, payment_id: r.payment.id });
  }

  return json(res, 404, { error: "Unknown action" });
}

/* ======================================================================
   ADMIN SIDE  (/api/sessions?resource=portal&…)
   ====================================================================== */

/** "who is drifting away": the signals for one client */
async function signalsOf(sql, c) {
  const out = [];
  const bal = await balanceOf(sql, c.id);
  const seen = c.last_seen_at ? (Date.now() - new Date(c.last_seen_at).getTime()) / DAY : null;
  const [next] = await sql`SELECT starts_at FROM meetings WHERE client_id = ${c.id} AND starts_at > now() ORDER BY starts_at LIMIT 1`;
  const [lastS] = await sql`SELECT max(session_date) AS d FROM client_sessions WHERE client_id = ${c.id}`;
  const cancels = await sql`SELECT kind FROM portal_events WHERE client_id = ${c.id} AND kind IN ('cancel', 'cancel_late', 'request', 'paid') ORDER BY at DESC LIMIT 3`;
  const sinceLesson = lastS && lastS.d ? (Date.now() - new Date(lastS.d).getTime()) / DAY : null;
  if (bal.nextExpiry && bal.nextExpiry.hours > 0) {
    const days = Math.round((new Date(bal.nextExpiry.date).getTime() - Date.now()) / DAY);
    if (days <= 10) out.push({ key: "expiring", level: "hot", en: `${bal.nextExpiry.hours}h expire in ${Math.max(0, days)} days`, ar: `${bal.nextExpiry.hours} ساعة هتنتهي بعد ${Math.max(0, days)} يوم`, offer: "extend" });
  }
  if (bal.available > 0 && bal.available <= 2) out.push({ key: "low", level: "warm", en: `Only ${bal.available}h left`, ar: `فاضله ${bal.available} ساعة بس`, offer: "renew" });
  if (bal.available <= 0) out.push({ key: "empty", level: "warm", en: "No hours left", ar: "خلص رصيده", offer: "renew" });
  if (!next && sinceLesson != null && sinceLesson > 14) out.push({ key: "idle", level: "hot", en: `No lesson for ${Math.round(sinceLesson)} days and nothing booked`, ar: `مفيش درس من ${Math.round(sinceLesson)} يوم ومفيش حجز`, offer: "comeback" });
  if (seen != null && seen > 14) out.push({ key: "away", level: "warm", en: `Hasn't opened the page for ${Math.round(seen)} days`, ar: `مفتحش الصفحة من ${Math.round(seen)} يوم`, offer: "comeback" });
  if (cancels.length >= 2 && cancels.slice(0, 2).every((e) => e.kind.startsWith("cancel"))) out.push({ key: "cancels", level: "hot", en: "Cancelled twice in a row", ar: "لغى مرتين ورا بعض", offer: "checkin" });
  return { signals: out, balance: bal, last_seen_at: c.last_seen_at };
}

const OFFERS = {
  extend: (c, s) => ({ subject: "Your hours are about to expire — let's use them", text: `Hi ${firstName(c.name)}, ${s.balance.nextExpiry ? s.balance.nextExpiry.hours + "h of your hours expire on " + s.balance.nextExpiry.date : "some of your hours expire soon"}. Book a lesson this week so you don't lose them — and if this week is hard, reply and we'll find a way.` }),
  renew: (c) => ({ subject: "Keep your progress going 🚀", text: `Hi ${firstName(c.name)}, your hours are almost finished. Want to keep going? Pick a package from your page, or reply if you'd like a plan that fits you better.` }),
  comeback: (c) => ({ subject: "We miss you in class 👋", text: `Hi ${firstName(c.name)}, it's been a while! Want to pick up where we stopped? Pick a time that suits you from your page — I'd love to see you back.` }),
  checkin: (c) => ({ subject: "Is the timing working for you?", text: `Hi ${firstName(c.name)}, I noticed the last lessons were cancelled — no problem at all. Is there a time that suits you better? Tell me and I'll make it work.` }),
};

/** the client's own system lines that are news for Ahmed: a cancel, an offered time taken or turned down */
const CLIENT_ACTS = "^(🚫 Cancelled|✅ Accepted|❌ The time you offered)";

export async function adminPortal(req, res, sql) {
  const q = req.query, b = req.body || {};
  const act = String(q.do || "");

  // the admin's diary between two instants, for planning (owner, 2026-12-02: "while planning a client I must see what I have then")
  if (req.method === "GET" && act === "busy") {
    const lo = Date.parse(q.from), hi = Date.parse(q.to);
    if (!(lo < hi) || hi - lo > 62 * 864e5) return json(res, 400, { error: "Bad range" });
    const skip = String(q.skip || "").split(",").map(Number).filter(Boolean);
    const { busy, tz } = await busyBetween(sql, lo, hi, skip);
    const seen = new Set(), out = [];
    for (const x of busy) {
      if (!(x.win[0] < hi && lo < x.win[1])) continue;
      const key = `${x.title}|${x.win[0]}|${x.win[1]}`; if (seen.has(key)) continue; seen.add(key);
      out.push({ kind: x.kind, title: x.title, who: x.who || null, from_at: new Date(x.win[0]).toISOString(), to_at: new Date(x.win[1]).toISOString() });
    }
    return json(res, 200, { busy: out, tz });
  }
  // everything that wants an answer, across clients
  if (req.method === "GET" && q.inbox) {
    // what a client did on their page (cancelled, took or turned down an offered time) is a line Ahmed has to see (11):
    // those system lines count as unread and as the last message, like a typed one
    const rows = await sql`SELECT c.id, c.name, c.photo, c.gender, c.last_seen_at,
        (SELECT count(*)::int FROM portal_messages m WHERE m.client_id = c.id AND m.sender = 'client' AND m.read_at IS NULL
          AND (m.kind <> 'system' OR m.body ~ ${CLIENT_ACTS})) AS unread,
        (SELECT count(*)::int FROM portal_requests r WHERE r.client_id = c.id AND r.status = 'pending') AS pending,
        (SELECT row_to_json(x) FROM (SELECT body, sender, kind, created_at, file_name FROM portal_messages m WHERE m.client_id = c.id
          AND (m.kind <> 'system' OR (m.sender = 'client' AND m.body ~ ${CLIENT_ACTS})) ORDER BY id DESC LIMIT 1) x) AS last
      FROM clients c ORDER BY c.name`;
    const list = rows.filter((r) => r.unread || r.pending || r.last).sort((a, b2) => String((b2.last || {}).created_at || "").localeCompare(String((a.last || {}).created_at || "")));
    return json(res, 200, { inbox: list, unread: rows.reduce((s, r) => s + r.unread, 0), pending: rows.reduce((s, r) => s + r.pending, 0) });
  }

  // every open request across clients, ready to act on from the clients home (owner, 2026-12-02)
  if (req.method === "GET" && q.requests) {
    const rows = await sql`SELECT r.*, c.name AS client_name, c.photo AS client_photo, c.gender AS client_gender, c.timezone AS client_tz,
        m.starts_at AS current_starts_at, m.duration_min AS current_duration, m.series_id AS current_series
      FROM portal_requests r JOIN clients c ON c.id = r.client_id LEFT JOIN meetings m ON m.id = r.meeting_id
      WHERE r.status = 'pending' ORDER BY r.created_at`;
    // the requests' diary checks and the reset list, all at once rather than one after another (speed)
    const [out, resets] = await Promise.all([
      Promise.all(rows.map(async (r) => {
        const x = reqShape(r);
        const cl = await clashesFor(sql, r.slots, r.duration_min, r.meeting_id ? [r.meeting_id] : []);
        x.slots = r.slots.map((s2, i) => ({ ...s2, clashes: cl[i], past: new Date(s2.starts_at).getTime() < Date.now() }));
        x.client = { id: r.client_id, name: r.client_name, photo: r.client_photo, gender: r.client_gender };
        x.current = r.current_starts_at ? { starts_at: new Date(r.current_starts_at).toISOString(), duration_min: r.current_duration, series: !!r.current_series } : null;
        return x;
      })),
      sql`SELECT id, name, photo, gender, pass_reset_asked_at AS at FROM clients WHERE pass_reset_asked_at IS NOT NULL ORDER BY pass_reset_asked_at`,
    ]);
    return json(res, 200, { resets, requests: out });
  }

  // which of these start times clash with the diary (for planning an offered time)
  if (req.method === "POST" && act === "clashcheck") {
    const starts = (Array.isArray(b.starts) ? b.starts : []).slice(0, 60).filter((x) => !isNaN(new Date(x)));
    const dur = Math.max(15, Math.min(240, Math.round(Number(b.duration_min) || 60)));
    const skip = Number(b.skip_meeting) ? [Number(b.skip_meeting)] : [];
    const cl = starts.length ? await clashesFor(sql, starts.map((x) => ({ starts_at: new Date(x).toISOString() })), dur, skip) : [];
    return json(res, 200, { clashes: cl });
  }

  if (req.method === "GET" && q.packs) {
    const packs = await sql`SELECT * FROM portal_packs ORDER BY position, hours`;
    const promos = await sql`SELECT p.*, c.name AS client_name FROM portal_promos p LEFT JOIN clients c ON c.id = p.client_id ORDER BY p.active DESC, p.created_at DESC`;
    const clients = await sql`SELECT id, name FROM clients ORDER BY name`;
    const [hook] = await sql`SELECT value FROM app_settings WHERE key = 'ziina_hook'`;
    return json(res, 200, { packs: packs.map((p) => ({ ...p, hours: Number(p.hours), price: Number(p.price) })), promos: promos.map(promoShape), clients, settings: { ...(await portalSettings(sql)), hook: hook ? JSON.parse(hook.value).at : null } });
  }
  if (req.method === "POST" && act === "promo") {
    const code = promoCode(b.code);
    if (code.length < 3) return json(res, 400, { error: "The code needs at least 3 letters or numbers." });
    const kind = b.kind === "amount" ? "amount" : "percent";
    const value = Number(b.value);
    if (!(value > 0) || (kind === "percent" && value > 100)) return json(res, 400, { error: kind === "percent" ? "The % has to be between 1 and 100." : "The amount off has to be more than 0." });
    const pack = Number(b.pack_id) || null, cl = Number(b.client_id) || null, max = b.max_uses === "" || b.max_uses == null ? null : Math.max(1, Math.round(Number(b.max_uses)));
    const exp = /^\d{4}-\d{2}-\d{2}$/.test(String(b.expires_at || "")) ? b.expires_at : null;
    try {
      if (b.id) await sql`UPDATE portal_promos SET code = ${code}, kind = ${kind}, value = ${value}, pack_id = ${pack}, client_id = ${cl}, max_uses = ${max}, expires_at = ${exp}::date, active = ${b.active !== false}, note = ${clean(b.note, 120) || null} WHERE id = ${Number(b.id)}`;
      else await sql`INSERT INTO portal_promos (code, kind, value, pack_id, client_id, max_uses, expires_at, note) VALUES (${code}, ${kind}, ${value}, ${pack}, ${cl}, ${max}, ${exp}::date, ${clean(b.note, 120) || null})`;
    } catch (e) {
      if (/unique|duplicate/i.test(String(e.message))) return json(res, 409, { error: "That code already exists." });
      throw e;
    }
    return json(res, 200, { ok: true, code });
  }
  if (req.method === "DELETE" && q.promo) {
    // used on a payment: switched off instead, so its invoices keep the code (owner, 2026-12-21)
    const [used] = await sql`SELECT 1 FROM portal_payments WHERE promo_id = ${Number(q.promo)} LIMIT 1`;
    if (used) { await sql`UPDATE portal_promos SET active = false WHERE id = ${Number(q.promo)}`; return json(res, 200, { ok: true, off: true }); }
    await sql`DELETE FROM portal_promos WHERE id = ${Number(q.promo)}`;
    return json(res, 200, { ok: true });
  }
  if (req.method === "POST" && act === "pack") {
    const hours = Number(b.hours), price = Number(b.price), months = Math.max(1, Math.min(24, Math.round(Number(b.months) || 1)));
    if (!(hours > 0) || !(price >= 0)) return json(res, 400, { error: "Hours and price are needed." });
    const cur = clean(b.currency, 8).toUpperCase() || "AED";
    const blurb = clean(b.blurb, 200) || null;
    if (b.id) await sql`UPDATE portal_packs SET title = ${clean(b.title, 80) || null}, hours = ${hours}, price = ${price}, currency = ${cur}, months = ${months}, popular = ${!!b.popular}, active = ${b.active !== false}, blurb = ${blurb} WHERE id = ${Number(b.id)}`;
    else await sql`INSERT INTO portal_packs (title, hours, price, currency, months, popular, position, blurb) VALUES (${clean(b.title, 80) || null}, ${hours}, ${price}, ${cur}, ${months}, ${!!b.popular}, (SELECT coalesce(max(position), 0) + 1 FROM portal_packs), ${blurb})`;
    const packs = await sql`SELECT * FROM portal_packs ORDER BY position, hours`;
    return json(res, 200, { packs: packs.map((p) => ({ ...p, hours: Number(p.hours), price: Number(p.price) })) });
  }
  if (req.method === "POST" && act === "pack_move") {
    const list = await sql`SELECT id FROM portal_packs ORDER BY position, hours`;
    const ids = list.map((r) => Number(r.id)), i = ids.indexOf(Number(b.id)), j = i + (b.dir === "up" ? -1 : 1);
    if (i >= 0 && j >= 0 && j < ids.length) { [ids[i], ids[j]] = [ids[j], ids[i]]; for (let k = 0; k < ids.length; k++) await sql`UPDATE portal_packs SET position = ${k + 1} WHERE id = ${ids[k]}`; }
    return json(res, 200, { ok: true });
  }
  if (req.method === "DELETE" && q.pack) {
    const [used] = await sql`SELECT 1 FROM portal_payments WHERE pack_id = ${Number(q.pack)} LIMIT 1`;
    if (used) { await sql`UPDATE portal_packs SET active = false WHERE id = ${Number(q.pack)}`; return json(res, 200, { ok: true, off: true }); }
    await sql`DELETE FROM portal_packs WHERE id = ${Number(q.pack)}`;
    return json(res, 200, { ok: true });
  }
  if (req.method === "POST" && act === "push") {
    const ok = await savePush(sql, b.sub, null);
    if (ok === "taken") return json(res, 409, { error: "This device is already linked to a client." });
    return json(res, ok ? 200 : 400, ok ? { ok: true, key: pushKey() } : { error: "Couldn't turn notifications on." });
  }
  if (req.method === "GET" && act === "pushkey") return json(res, 200, { key: pushKey() });
  if (req.method === "GET" && act === "invoice") {
    const [p] = await sql`SELECT * FROM portal_payments WHERE id = ${Number(q.id) || 0}`;
    if (!p) return json(res, 404, { error: "Invoice not found." });
    return json(res, 200, { invoice: await invoiceOf(sql, p) });
  }
  // instant confirmation: Ziina calls us the moment a payment changes (owner, 2026-12-02)
  if (req.method === "POST" && act === "ziina_hook") {
    if (!process.env.ZIINA_API_KEY) return json(res, 409, { error: "Add ZIINA_API_KEY first." });
    const secret = crypto.randomBytes(24).toString("hex");
    const url = `${SITE()}/api/share?ziina=webhook`;
    const r = await ziina("/webhook", { method: "POST", body: JSON.stringify({ url, secret }) });
    if (r && r.success === false) return json(res, 502, { error: r.error || "Ziina refused the webhook." });
    await sql`INSERT INTO app_settings (key, value) VALUES ('ziina_hook', ${JSON.stringify({ secret, url, at: new Date().toISOString() })})
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
    return json(res, 200, { ok: true, url });
  }
  if (req.method === "POST" && act === "settings") {
    const cur = await portalSettings(sql);
    const v = { cancel_hours: b.cancel_hours != null ? Math.max(0, Math.min(168, Number(b.cancel_hours) || 0)) : cur.cancel_hours, lengths: Array.isArray(b.lengths) ? b.lengths.map(Number).filter((n) => n >= 15 && n <= 240) : cur.lengths,
      vat: b.vat != null && b.vat !== "" ? Math.max(0, Math.min(30, Number(b.vat) || 0)) : cur.vat, trn: b.trn != null ? clean(b.trn, 30) : cur.trn,
      biz: b.biz != null ? clean(b.biz, 80) || "Ahmed Tarek" : cur.biz, biz_address: b.biz_address != null ? clean(b.biz_address, 160) : cur.biz_address };
    await sql`INSERT INTO app_settings (key, value) VALUES ('portal', ${JSON.stringify(v)}) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
    return json(res, 200, { settings: await portalSettings(sql) });
  }

  const clientId = Number(q.client_id || b.client_id);
  const [c] = clientId ? await sql`SELECT * FROM clients WHERE id = ${clientId}` : [];

  if (req.method === "GET" && act === "file") {
    const [m] = await sql`SELECT * FROM portal_messages WHERE id = ${Number(q.id) || 0}`;
    return serveFile(sql, res, m);
  }
  if (!c) return json(res, 404, { error: "Client not found" });

  if (req.method === "POST" && act === "r2") {
    const cfg = r2cfg(); if (!cfg) return json(res, 409, { error: "File storage is not set up." });
    const name = safeName(b.name), k = chatKind(name);
    if (typeof k === "string") return json(res, 400, { error: k });
    const key = `portal/${c.id}/${Date.now()}-${crypto.randomBytes(6).toString("hex")}-${name}`;
    return json(res, 200, { url: presign(cfg, "PUT", key, 900), key });
  }
  if (req.method === "GET" && act === "chat") {
    const after = Math.max(0, Number(q.after) || 0);
    const rows = await sql`SELECT * FROM (SELECT * FROM portal_messages WHERE client_id = ${c.id} AND id > ${after} ORDER BY id DESC LIMIT 300) x ORDER BY id`;
    await sql`UPDATE portal_messages SET read_at = now() WHERE client_id = ${c.id} AND sender = 'client' AND read_at IS NULL`;
    const [seen] = await sql`SELECT max(id) AS id FROM portal_messages WHERE client_id = ${c.id} AND sender = 'admin' AND read_at IS NOT NULL`;
    return json(res, 200, { messages: rows.map(msgShape), seen: seen && seen.id ? Number(seen.id) : 0, last_seen_at: c.last_seen_at });
  }
  if (req.method === "POST" && act === "chat") {
    const text = clean(b.text, 4000);
    const file = await readAttachment(sql, b, c.id, "a:");
    if (file && file.error) return json(res, 400, { error: file.error });
    if (!text && !file) return json(res, 400, { error: "Write something first." });
    const m = await addMessage(sql, c.id, "admin", text, file);
    await mailAboutMessage(sql, c, "admin", text);
    return json(res, 201, { message: msgShape(m) });
  }

  // the client page's side panel: requests, payments, activity and signals
  if (req.method === "GET" && act === "overview") {
    const reqs = await sql`SELECT r.*, m.starts_at AS current_starts_at, m.series_id AS current_series FROM portal_requests r LEFT JOIN meetings m ON m.id = r.meeting_id
      WHERE r.client_id = ${c.id} ORDER BY (r.status = 'pending') DESC, r.created_at DESC LIMIT 30`;
    // each open request's times, checked against your diary
    const out = await Promise.all(reqs.map(async (r) => {
      const x = reqShape(r);
      x.current = r.current_starts_at ? { starts_at: new Date(r.current_starts_at).toISOString(), series: !!r.current_series } : null;
      if (r.status === "pending") {
        const cl = await clashesFor(sql, r.slots, r.duration_min, r.meeting_id ? [r.meeting_id] : []);
        x.slots = r.slots.map((s, i) => ({ ...s, clashes: cl[i], past: new Date(s.starts_at).getTime() < Date.now() }));
      }
      return x;
    }));
    const [payments, events, [visits], sig, pset] = await Promise.all([
      sql`SELECT * FROM portal_payments WHERE client_id = ${c.id} ORDER BY created_at DESC LIMIT 20`,
      sql`SELECT kind, meta, at FROM portal_events WHERE client_id = ${c.id} ORDER BY at DESC LIMIT 60`,
      sql`SELECT count(*) FILTER (WHERE kind = 'v:open' AND at > now() - interval '30 days')::int AS month,
        count(*) FILTER (WHERE kind = 'v:pack_view')::int AS packs, count(*) FILTER (WHERE kind = 'v:book_start')::int AS starts,
        count(*) FILTER (WHERE kind = 'request')::int AS requests, count(*) FILTER (WHERE kind LIKE 'cancel%')::int AS cancels
      FROM portal_events WHERE client_id = ${c.id}`,
      signalsOf(sql, c),
      portalSettings(sql),
    ]);
    return json(res, 200, {
      requests: out, payments: payments.map((p) => ({ ...p, hours: Number(p.hours), amount: Number(p.amount) })),
      events, stats: visits, ...sig, profile: { onboarded: !!c.onboarded_at, email: c.email, phone: c.phone, test_buyer: isTestBuyer(c) },
      pass: { set: !!c.pass_hash, temp: !!c.pass_temp, reset_asked_at: c.pass_reset_asked_at || null },
      settings: pset,
      offers: Object.fromEntries(Object.entries(OFFERS).map(([k, f]) => [k, f(c, sig)])),
    });
  }

  if (req.method === "POST" && act === "decide") {
    const [r] = await sql`SELECT * FROM portal_requests WHERE id = ${Number(b.request_id) || 0} AND client_id = ${c.id} AND status = 'pending'`;
    if (!r) return json(res, 404, { error: "That request is not open any more." });
    const note = clean(b.note, 500);
    if (b.action === "decline" && b.duplicate) {   // they asked for a time they already have (owner, 2026-12-02)
      const why = note || "You already have a lesson at that time.";
      await sql`UPDATE portal_requests SET status = 'declined', answer = ${why}, decided_at = now() WHERE id = ${r.id}`;
      await addMessage(sql, c.id, "admin", `↩️ ${why} No need to book it twice — see you then! 🙂`, null, "system");
      await mailClient(c, "You're already booked 🙂", "You already have this lesson", `${why}\n\nNo need to book it twice — see you then!`);
      return json(res, 200, { ok: true });
    }
    if (b.action === "decline") {
      await sql`UPDATE portal_requests SET status = 'declined', answer = ${note || null}, decided_at = now() WHERE id = ${r.id}`;
      await addMessage(sql, c.id, "admin", `❌ I can't make ${r.kind === "book" ? "those times" : "that change"}${note ? ": " + note : "."} Please pick other times.`, null, "system");
      await mailClient(c, "About your lesson request", "Those times don't work", `${note || "Sorry, I can't make those times."}\n\nPlease pick other times from your page.`);
      return json(res, 200, { ok: true });
    }
    if (b.action === "counter") {
      const d = b.counter && b.counter.starts_at ? new Date(b.counter.starts_at) : zonedToUtc(String(b.counter && b.counter.local || ""), isZone(b.counter && b.counter.tz) ? b.counter.tz : r.tz);
      if (!d || isNaN(d) || d < new Date()) return json(res, 400, { error: "Pick a time that is still ahead." });
      // owner, 2026-12-02: the offer can change the length too
      const dur = b.counter && Number(b.counter.duration_min) >= 15 && Number(b.counter.duration_min) <= 240 ? Math.round(Number(b.counter.duration_min)) : r.duration_min;
      const [cl] = await clashesFor(sql, [{ starts_at: d.toISOString() }], dur, r.meeting_id ? [r.meeting_id] : []);
      if (cl.length && !b.allow_overlap) return json(res, 409, { error: "That time overlaps your schedule.", overlap: true, clashes: cl });
      // a late move: Ahmed says with the offer whether it counts as a late cancel (6); it is applied when they accept
      const late = r.kind === "reschedule" && r.late;
      if (late && typeof b.charge_late !== "boolean") return json(res, 409, { late_move: true, error: `${c.name} asked to move this lesson less than the free-cancel window before it. Should it count as a late cancel (their hours for it are used) if they accept your time?` });
      const counter = { starts_at: d.toISOString(), duration_min: dur, ...(late ? { charge_late: b.charge_late } : {}) };
      await sql`UPDATE portal_requests SET status = 'countered', counter = ${JSON.stringify(counter)}::jsonb, answer = ${note || null}, decided_at = now() WHERE id = ${r.id}`;
      const lenTxt = dur !== r.duration_min ? ` · ${dur} min (instead of ${r.duration_min})` : ` · ${dur} min`;
      const lateTxt = late ? (b.charge_late ? `\n⚠️ It's less than the free-cancel window before your lesson, so if you accept, its hours are used.` : `\nMoving it this late is free this time.`) : "";
      await addMessage(sql, c.id, "admin", `🕐 How about ${whenIn(d.toISOString(), r.tz)} (your time)${lenTxt}?${note ? "\n" + note : ""}${lateTxt}\nAccept or decline it from your page.`, null, "system");
      await mailClient(c, "A new time for your lesson", "How about this time?", `${whenIn(d.toISOString(), r.tz)} (your time)${lenTxt}.${note ? "\n\n" + note : ""}\n\nAccept or decline it from your page.`);
      return json(res, 200, { ok: true });
    }
    // approve one of their times — or, for a repeating request, all of them
    const pick = String(b.starts_at || "");
    const picks = b.all ? r.slots.map((s) => s.starts_at).filter((x) => new Date(x) > new Date()) : [pick];
    if (!picks.length || picks.some((x) => !r.slots.some((s) => s.starts_at === x))) return json(res, 400, { error: "Pick one of their times." });
    const cls = await clashesFor(sql, picks.map((x) => ({ starts_at: x })), r.duration_min, r.meeting_id ? [r.meeting_id] : []);
    const cl = cls.flat();
    if (cl.length && !b.allow_overlap) return json(res, 409, { error: "That time overlaps your schedule. Confirm to book anyway.", overlap: true, clashes: cl });
    // owner, 2026-12-21: no lessons beyond what they paid for without saying so
    if (r.kind === "book" && !b.beyond_credit && !(r.repeat && r.repeat.until === "credit")) {
      const bal = await balanceOf(sql, c.id), one = r.duration_min / 60;
      const need = r.repeat && r.repeat.until === "count" ? one * Math.max(1, Number(r.repeat.count) || 1) * picks.length : one * picks.length;
      if (bal.room - (need - one) < -1e-9) return json(res, 409, { beyond: true, error: `${c.name} has ${Math.max(0, bal.room + one)}h free — this needs ${need}h. Book it anyway (it will show as unpaid)?` });
    }
    // owner, 2026-12-21: hours that expire before the lesson day don't pay for it
    if (r.kind === "book" && !b.beyond_credit && !r.repeat) {
      const cf = await creditFor(sql, c.id, [{ date: dayIn(pick, r.tz) }], r.duration_min / 60);
      if (!cf.covered[0]) return json(res, 409, { beyond: true, error: `${c.name}'s hours run out or expire before that day. Book it anyway (it will show as unpaid)?` });
    }
    // a move is checked against their hours again (#5), the lesson itself left out (and a late charge counted first)
    if (r.kind === "reschedule" && r.meeting_id && b.beyond_credit !== true && !r.repeat) {
      const [old] = await sql`SELECT * FROM meetings WHERE id = ${r.meeting_id} AND client_id = ${c.id}`;
      if (old) {
        const cands = [...(r.late && b.charge_late ? [{ date: lessonDay(old) }] : []), { date: dayIn(pick, r.tz) }];
        const cf = await creditFor(sql, c.id, cands, r.duration_min / 60, [old.id]);
        if (!cf.covered[cands.length - 1]) return json(res, 409, { beyond: true, error: `${c.name}'s hours don't cover the lesson on its new day (they run out or expire before it). Move it anyway (it will show as unpaid)?` });
      }
    }
    // claim it, so a second tap (or the other approve button) can't book it again
    const [claimed] = await sql`UPDATE portal_requests SET status = 'approving' WHERE id = ${r.id} AND status = 'pending' RETURNING id`;
    if (!claimed) return json(res, 409, { error: "That request was already answered." });
    const back = () => sql`UPDATE portal_requests SET status = 'pending' WHERE id = ${r.id} AND status = 'approving'`;
    try {
    if (r.repeat) {
      const ss = await settleSeries(sql, r, picks);
      if (ss.error) { await back(); return json(res, 400, { error: ss.error }); }
      await sql`UPDATE portal_requests SET status = 'approved', chosen = ${picks[0]}::timestamptz, answer = ${note || null}, decided_at = now() WHERE id = ${r.id}`;
      kickGoogle(sql);
      const list = ss.rows.slice(0, 8).map((x) => "• " + whenIn(new Date(x.starts_at).toISOString(), r.tz)).join("\n") + (ss.rows.length > 8 ? `\n… and ${ss.rows.length - 8} more` : "");
      await addMessage(sql, c.id, "admin", `✅ Confirmed ${ss.rows.length} lessons (${repeatWords(r.repeat)}), your time:\n${list}${note ? "\n" + note : ""}`, null, "system");
      await mailClient(c, `Your ${ss.rows.length} lessons are confirmed ✅`, "See you every week!", `${list}${note ? "\n\n" + note : ""}`);
      return json(res, 200, { meetings: ss.rows.map((x) => shape(x, { admin: true })) });
    }
    // a late move: Ahmed chose whether it counts as a late cancel (owner, 2026-12-21)
    if (r.kind === "reschedule" && r.late && b.charge_late === undefined) {
      await back();
      return json(res, 409, { late_move: true, error: `${c.name} asked to move this lesson less than the free-cancel window before it. Count it as a late cancel (their hours for it are used)?` });
    }
    let charged = 0;
    if (r.kind === "reschedule" && r.late && b.charge_late && r.meeting_id) {
      const [old] = await sql`SELECT * FROM meetings WHERE id = ${r.meeting_id} AND client_id = ${c.id}`;
      if (old) {
        charged = Math.round(old.duration_min / 15) / 4;
        // not linked to the meeting: the lesson itself still happens at its new time and gets its own record (1)
        await sql`INSERT INTO client_sessions (client_id, session_date, hours, topic, meeting_id)
          VALUES (${c.id}, ${lessonDay(old)}::date, ${charged}, ${"Moved late (counts like a late cancel)"}, ${null})`;
      }
    }
    const m = await settle(sql, r, pick);
    await sql`UPDATE portal_requests SET status = 'approved', chosen = ${pick}::timestamptz, answer = ${note || null}, decided_at = now() WHERE id = ${r.id}`;
    kickGoogle(sql);
    await addMessage(sql, c.id, "admin", `✅ Confirmed: ${whenIn(pick, r.tz)} (your time).${charged ? `\n⚠️ Moved less than the free-cancel window before, so ${charged}h are used.` : ""}${note ? "\n" + note : ""}`, null, "system");
    await mailClient(c, "Your lesson is confirmed ✅", "See you then!", `${whenIn(pick, r.tz)} (your time).${note ? "\n\n" + note : ""}`);
    return json(res, 200, { meeting: shape(m, { admin: true }) });
    } catch (e) { await back(); throw e; }
  }

  // a temporary password for this client; they must make their own when they log in with it
  // owner, 2026-12-09: or no temporary one at all: the password is cleared, so the next time they open
  // their link it asks them to make a new one (every device signed in before is signed out)
  if (req.method === "POST" && act === "reset_pass" && b.open) {
    await sql`UPDATE clients SET pass_hash = NULL, pass_ver = pass_ver + 1, pass_temp = false, pass_reset_asked_at = NULL, pass_fails = 0, pass_locked_until = NULL WHERE id = ${c.id}`;
    await calToken(sql, c, true);   // a reset also gives the calendar feed a new key (50)
    return json(res, 200, { open: true, link: c.share_token ? `${SITE()}/c/${c.share_token}` : null, phone: c.phone || null, email: c.email || null });
  }
  if (req.method === "POST" && act === "reset_pass") {
    const temp = tempPassword();
    await sql`UPDATE clients SET pass_hash = ${hashPass(temp)}, pass_ver = pass_ver + 1, pass_temp = true, pass_reset_asked_at = NULL, pass_fails = 0, pass_locked_until = NULL WHERE id = ${c.id}`;
    await calToken(sql, c, true);
    return json(res, 200, { temp, link: c.share_token ? `${SITE()}/c/${c.share_token}` : null, phone: c.phone || null, email: c.email || null });
  }
  if (req.method === "POST" && act === "mail_pass") {
    const temp = clean(b.temp, b.open ? 600 : 40);
    if (!c.email) return json(res, 400, { error: "This client has no email." });
    if (!temp) return json(res, 400, { error: "No password to send." });
    if (b.open) await mailClient(c, "Choose a new password", "Your password was reset", `Your password was reset. Open your page and choose a new password:\n\n${temp}`);
    else await mailClient(c, "Your temporary password", "Here is your temporary password", `Your temporary password: ${temp}\n\nOpen your page, log in with it, then choose your own password.`);
    return json(res, 200, { ok: true });
  }
  // 🧪 delete this client's test purchases (owner, 2026-12-21): the test payments and the hours they added
  if (req.method === "POST" && act === "purge_test") {
    const tp = await sql`SELECT id, package_id FROM portal_payments WHERE client_id = ${c.id} AND is_test`;
    const pk = tp.map((x) => Number(x.package_id)).filter(Boolean);
    if (pk.length) await sql`DELETE FROM hour_packages WHERE id = ANY(${pk}::int[]) AND client_id = ${c.id}`;
    if (tp.length) await sql`DELETE FROM portal_payments WHERE id = ANY(${tp.map((x) => Number(x.id))}::int[])`;
    return json(res, 200, { ok: true, payments: tp.length, packages: pk.length });
  }
  if (req.method === "POST" && act === "test_buyer") {
    await sql`UPDATE clients SET test_buyer = ${!!b.on} WHERE id = ${c.id}`;
    return json(res, 200, { ok: true, on: !!b.on });
  }
  if (req.method === "POST" && act === "offer") {
    const subject = clean(b.subject, 160), text = clean(b.text, 3000);
    if (!text) return json(res, 400, { error: "Write the offer first." });
    await addMessage(sql, c.id, "admin", `🎁 ${subject ? subject + "\n" : ""}${text}`, null, "text");
    await log(sql, c.id, "offer_sent", { reason: clean(b.reason, 40) });
    let emailed = false;
    if (emailsOn() && c.email) { await mailClient(c, subject || "A little something for you", subject || "An offer for you", text); emailed = true; }
    return json(res, 200, { ok: true, emailed, emails: emailsOn() });
  }

  if (req.method === "POST" && act === "recheck") {
    const open = await sql`SELECT intent_id FROM portal_payments WHERE client_id = ${c.id} AND status NOT IN ('completed', 'failed', 'canceled') AND created_at > now() - interval '30 days'`;
    let credited = 0;
    for (const p of open) { const r = await confirmPayment(sql, p.intent_id).catch(() => ({})); if (r.credited) credited++; }
    return json(res, 200, { checked: open.length, credited });
  }

  return json(res, 404, { error: "Unknown action" });
}

/** a client's chat files, before the client is deleted (G9): out of R2 and out of the database */
export async function dropClientFiles(sql, clientId) {
  const files = await sql`SELECT file_store, file_ref FROM portal_messages WHERE client_id = ${clientId} AND file_store IN ('r2', 'db')`;
  for (const f of files) {
    if (f.file_store === "r2") await r2Delete(f.file_ref);
    else if (Number(f.file_ref)) await sql`DELETE FROM portal_files WHERE id = ${Number(f.file_ref)}`;
  }
  await sql`DELETE FROM upload_chunks WHERE upload_id LIKE ${"c" + Number(clientId) + ":%"}`;
  return files.length;
}

/* ---------------- once a day ---------------- */

export async function portalCron(sql) {
  // requests whose every time has passed with no answer (owner, 2026-12-21): closed, and the client told
  const stale = await sql`SELECT * FROM portal_requests WHERE status IN ('pending', 'countered')`;
  for (const r of stale) {
    if (heldLessons(r) > 0) continue;
    const [done] = await sql`UPDATE portal_requests SET status = 'expired', decided_at = now() WHERE id = ${r.id} AND status IN ('pending', 'countered') RETURNING id`;
    if (done) await addMessage(sql, r.client_id, "admin", `⌛ The times you asked for have passed before we could fix one — sorry! Please pick new times from your page.`, null, "system");
  }
  // files past their 30 days: out of R2 and the database, the message keeps saying a file was here
  const old = await sql`SELECT id, file_store, file_ref FROM portal_messages WHERE file_store IN ('r2', 'db') AND file_expires < now() LIMIT 500`;
  for (const m of old) {
    if (m.file_store === "r2") await r2Delete(m.file_ref);
    else await sql`DELETE FROM portal_files WHERE id = ${Number(m.file_ref)}`;
    await sql`UPDATE portal_messages SET file_store = 'gone' WHERE id = ${m.id}`;
  }
  // a payment Ziina finished while nobody was looking
  let credited = 0;
  if (process.env.ZIINA_API_KEY) {
    const open = await sql`SELECT intent_id FROM portal_payments WHERE status NOT IN ('completed', 'failed', 'canceled') AND created_at > now() - interval '3 days'`;
    for (const p of open) { const r = await confirmPayment(sql, p.intent_id).catch(() => ({})); if (r.credited) credited++; }
  }
  // page visits only feed "this month" counts (owner, 2026-12-21: no storage that means nothing): 90 days; bookings, cancels and payments stay longer
  await sql`DELETE FROM portal_events WHERE kind LIKE 'v:%' AND at < now() - interval '90 days'`;
  await sql`DELETE FROM portal_events WHERE at < now() - interval '400 days'`;
  // owner, 2026-12-02: session minutes and lecture files are deleted 40 days after the lesson
  const mins = await sql`UPDATE client_sessions SET pdf = NULL, pdf_deleted_at = now()
    WHERE pdf IS NOT NULL AND session_date < CURRENT_DATE - 40 RETURNING id`;
  const lecs = await sql`SELECT m.id FROM meetings m JOIN meeting_files f ON f.meeting_id = m.id
    WHERE m.starts_at + (m.duration_min * interval '1 minute') < now() - interval '40 days'`;
  if (lecs.length) {
    const ids = lecs.map((r) => Number(r.id));
    await sql`DELETE FROM meeting_files WHERE meeting_id = ANY(${ids}::int[])`;
    await sql`UPDATE meetings SET lecture_name = NULL, lecture_type = NULL, lecture_size = NULL WHERE id = ANY(${ids}::int[])`;
  }
  return { files: old.length, credited, minutes_deleted: mins.length, lectures_deleted: lecs.length };
}
