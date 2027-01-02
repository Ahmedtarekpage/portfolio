// PUBLIC read-only client view, gated by an unguessable share token (no login).
//   GET /api/share?token=T          -> client name + hours data (no admin notes/contact info)
//   GET /api/share?token=T&pdf=N    -> download that client's session-minutes PDF
//   GET|POST /api/share?cron=reminders -> send whatever meeting reminders have come due
//   GET|POST /api/share?cron=portal    -> the daily clean-up; needs Authorization: Bearer <CRON_SECRET> -> { ok }
//
// The reminder run is here because it has to be callable without a login (a
// scheduler has no passkey) and this is the one function that already is. It
// takes no input and says nothing about anyone: each reminder is claimed in
// the database before it is sent, so calling it a thousand times sends the
// same emails as calling it once.
import { financeAlerts } from "./_lib/finance-alerts.js";
import { push } from "./_lib/push.js";
import { db } from "./_lib/db.js";
import { withErrors, json, safeEqual, isAuthed } from "./_lib/util.js";
import { computeClient } from "./_lib/hours.js";
import { serveSessionFile, serveMeetingFile, handleUpload } from "./_lib/files.js";
import { clientPortal, portalSummary, ziinaWebhook, portalCron, clientAuth, clientSignedIn, clientCalendar, balancesFor } from "./_lib/portal.js";
import { syncMeetingsToGoogle } from "./_lib/gcal.js";
import { ogImage, sharePage } from "./_lib/og.js";
import { estateCron, alive } from "./_lib/estate.js";
import { runReminders, remindersOn, shape, getSettings, adminZone, todayIn, calendarFeed, isZone } from "./_lib/meetings.js";


export default withErrors(async (req, res) => {
  if (req.query.cron === "reminders" && (req.method === "GET" || req.method === "POST")) {
    // Off unless MEETING_REMINDERS=on: with it off this does not so much as
    // open the database.
    if (!remindersOn()) return json(res, 200, { ok: true, sent: 0 });
    // The links in the emails are never built from the request: anyone can
    // call this, and a forged Host header must not end up in a client's inbox.
    const r = await runReminders(await db(), process.env.SITE_URL || "https://ahmedtarek.tech");
    res.setHeader("Cache-Control", "no-store");
    return json(res, 200, { ok: true, sent: r.sent });
  }

  // the client portal's daily clean-up: 30-day-old files go, Ziina payments nobody came back for are checked.
  // Vercel Cron calls it with "Authorization: Bearer <CRON_SECRET>" (sent by itself once CRON_SECRET is set),
  // and that secret is its only guard: without one configured it refuses everything. It answers nothing but ok.
  if (req.query.cron === "portal" && (req.method === "GET" || req.method === "POST")) {
    res.setHeader("Cache-Control", "no-store");
    const secret = process.env.CRON_SECRET;
    if (!secret) return json(res, 503, { error: "not configured" });
    if (!safeEqual(String(req.headers.authorization || ""), `Bearer ${secret}`)) return json(res, 401, { error: "unauthorised" });
    const sql = await db();
    await portalCron(sql);
    // 🕊 the estate switch rides on this daily run (see _lib/estate.js)
    await estateCron(sql).catch((e) => { console.error("estate cron", e.message); });
    // 📅 once a day the client meetings are put in step with Google Calendar too (G1), whatever was missed
    await syncMeetingsToGoogle(sql).then((r) => { if (r && r.error && r.status !== 409) console.error("google sync", r.error); })
      .catch((e) => { console.error("google sync", e.message); });
    // 💳 Floosy: debts and bills due in the next days, as one notification (only if switched on there) —
    // once per Dubai day, however often this is called: the day is claimed before the push goes out
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Dubai" });
    const claimed = await sql`INSERT INTO app_settings (key, value) VALUES ('finance_alerts_day', ${today})
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value WHERE app_settings.value IS DISTINCT FROM EXCLUDED.value
      RETURNING key`;
    if (claimed.length) {
      await financeAlerts(sql, push).catch(async (e) => {
        console.error("finance alerts", e.message);
        // not sent: hand the day back so the next run tries again
        await sql`DELETE FROM app_settings WHERE key = 'finance_alerts_day' AND value = ${today}`.catch(() => {});
      });
    }
    return json(res, 200, { ok: true });
  }
  // 🕊 "I'm here" — from the 30-day warning email or the trusted person's statement
  if (req.query.alive !== undefined && req.method === "GET") return alive(req, res, await db());
  // Ziina tells us a payment changed; the status is read back from Ziina before anything is added
  if (req.query.ziina === "webhook" && req.method === "POST") return ziinaWebhook(req, res, await db());

  // the private calendar feed, /cal/<token>.ics — a calendar app has no login,
  // so the long random token in the address is the key
  if (req.query.calendar !== undefined && req.method === "GET") {
    const given = String(req.query.calendar).replace(/\.ics$/, "");
    const sql = await db();
    const [row] = given.length >= 24 ? await sql`SELECT value FROM app_settings WHERE key = 'calendar_token'` : [];
    if (!row || !safeEqual(given, row.value)) return json(res, 404, { error: "This calendar link is not valid anymore" });
    const body = await calendarFeed(sql, process.env.SITE_URL || "https://ahmedtarek.tech");
    res.setHeader("Content-Type", "text/calendar; charset=utf-8");
    res.setHeader("Content-Disposition", 'inline; filename="client-meetings.ics"');
    res.setHeader("Cache-Control", "private, max-age=300");
    return res.status(200).send(body);
  }

  // a client's own calendar feed, by its own key (50): /api/share?cal=<key>
  if (req.query.cal !== undefined && req.method === "GET") return clientCalendar(req, res, await db());

  // (2027-01-02) a link pasted with the message after it ("…/c/<token> Hi Anfaal! …") still opens: the token is its
  // first run of URL-safe letters (tokens are base64url), the rest is left out
  const token = (String(req.query.token || "").trim().match(/^[A-Za-z0-9_-]+/) || [""])[0];
  if (token.length < 16) return json(res, 404, { error: "Invalid link" });

  const sql = await db();
  const [client] = await sql`SELECT * FROM clients WHERE share_token = ${token}`;
  if (!client) return json(res, 404, { error: "This link is not valid anymore" });

  // the link's preview: this client's page with their own thumbnail (Ahmed + them), and that picture
  if (req.query.page && req.method === "GET") {
    try {
      const html = await sharePage(client, token);
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.setHeader("Cache-Control", "private, no-cache");
      return res.status(200).send(html);
    } catch (e) {
      console.error("share page", e);
      res.statusCode = 302; res.setHeader("Location", "/share.html?token=" + encodeURIComponent(token)); return res.end();
    }
  }
  if (req.query.do === "og" && req.method === "GET") {
    const png = await ogImage(client);
    res.setHeader("Content-Type", "image/png");
    res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=86400");
    return res.status(200).send(png);
  }

  // 👁 Ahmed sees the page as the client does (owner, 2026-12-21): signed in as admin, read-only, leaves no trace
  const preview = req.query.preview !== undefined;
  if (preview) {
    res.setHeader("Cache-Control", "no-store");
    if (!isAuthed(req)) return json(res, 401, { error: "Log in to your admin page first to preview." });
    if (req.method !== "GET") return json(res, 403, { error: "Preview only — nothing is saved. The client does this from their own page.", preview: true });
    if (req.query.do === "auth") return json(res, 200, { has_pass: true, signed_in: true, must_change: false, preview: true, name: String(client.name || "").trim().split(/\s+/)[0], photo: client.photo || null });
    req.query.peek = "1";   // reading the chat must not mark your messages as seen
    req.preview = true;
  }
  // the password (owner, 2026-12-02): everything below needs the client signed in with their own password
  const authReply = await clientAuth(req, res, sql, client);
  if (authReply || res.writableEnded || res.headersSent) return;   // json() returns nothing, so check the reply itself
  const openCall = req.query.do === "ics" || req.query.do === "manifest";
  if (!openCall && !preview && (!clientSignedIn(req, client) || client.pass_temp)) {
    res.setHeader("Cache-Control", "no-store");
    return json(res, 401, { error: "Please log in to your page.", auth: !client.pass_hash ? "create" : clientSignedIn(req, client) ? "change" : "login" });
  }

  // the client portal (owner, 2026-12-02): chat, booking requests, cancelling, paying, files
  // the pieces are kept behind this client's own prefix (49)
  if (req.query.do === "chunk" && req.method === "POST") return handleUpload(req, res, sql, `c${client.id}:`);
  if (req.query.do) return clientPortal(req, res, sql, client);
  if (req.method !== "GET") return json(res, 405, { error: "Method not allowed" });

  const lectureId = Number(req.query.meeting);
  if (lectureId) return serveMeetingFile(sql, res, req.query, lectureId, client.id);

  const pdfId = Number(req.query.pdf);
  if (pdfId) {
    return serveSessionFile(sql, res, req.query, pdfId, client.id);
  }

  // NOTE: no amount_paid / currency here — payment amounts are admin-only
  // and must never be exposed through the public share link.
  const packages = await sql`SELECT id, hours, purchased_at, expires_at
    FROM hour_packages WHERE client_id = ${client.id} ORDER BY purchased_at DESC, id DESC`;
  const sessions = await sql`SELECT id, session_date, hours, topic, pdf_name, file_type,
      coalesce(file_size, octet_length(pdf)) AS file_size, (pdf IS NOT NULL) AS has_pdf, pdf_deleted_at
    FROM client_sessions WHERE client_id = ${client.id} ORDER BY session_date DESC, id DESC`;

  // what is coming, and the last week of what has been — enough for the page
  // to say "yesterday" without turning into an archive
  const meetingRows = await sql`SELECT * FROM meetings
    WHERE client_id = ${client.id} AND starts_at > now() - interval '7 days'
    ORDER BY starts_at ASC`;
  const meetings = meetingRows.map((m) => shape(m));

  // "today" on the client's own calendar (#2); overdraft (hours used with nothing to pay for them) is in totals (33)
  const today = todayIn(isZone(client.timezone) ? client.timezone : adminZone(await getSettings(sql)));
  const { timeline, totals } = computeClient(packages, sessions, today);
  // the same free/booked hours the booking checks and the admin use (G6)
  const bal = (await balancesFor(sql, [client.id])).get(Number(client.id));
  if (bal) Object.assign(totals, { free_h: bal.free, booked_h: bal.booked, booked_ahead_h: bal.booked_ahead, waiting_h: bal.waiting });
  res.setHeader("Cache-Control", "private, no-store");
  const extra = await portalSummary(sql, client);
  return json(res, 200, { name: client.name, gender: client.gender, photo: client.photo, packages, sessions, timeline, totals, meetings, ...extra });
});
