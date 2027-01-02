// Google Calendar for the Time page (owner, 2026-11-24): "add today and tomorrow to Google Calendar
// automatically, in real time when I add, edit or delete", and "any meeting or interview I accepted
// from my email should be in my calendar / my day".
//
// Routed through api/ideas.js (?gcal=...) because api/ is at the 12-function limit.
//
// Two permissions, nothing more:
//   calendar.app.created     — create ONE calendar ("My day") and manage only that calendar: today's and
//                              tomorrow's plan is written there and kept in step with every change.
//   calendar.events.readonly — read the owner's own calendars, so accepted meetings and interviews
//                              (Gmail puts invitations in the calendar by itself) show in Today/Tomorrow.
//
// Needs two environment variables set in Vercel by the owner (never in this repo):
//   GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET  — an OAuth "Web application" client whose redirect URI is
//   https://ahmedtarek.tech/gcal/callback (vercel.json rewrites it to ?gcal=callback).
//
//   GET  ?gcal=status                 -> { configured, connected, calendar }
//   GET  ?gcal=connect                -> 302 to Google's consent screen
//   GET  ?gcal=callback&code&state    -> stores the refresh token, creates "My day", 302 back to /time
//   POST ?gcal=sync  { tz, days: [{ date, events: [{ key, title, from, to, desc }] }] }
//                                     -> creates / updates / deletes that day's events in "My day"
//   GET  ?gcal=events&from&to&tz      -> the owner's accepted events (not "My day") between two dates
//   POST ?gcal=meetings               -> every client meeting from yesterday on, kept in step in "My day"
//   POST ?gcal=disconnect             -> revokes the token, forgets everything
import crypto from "node:crypto";
import { json, sign, verifyToken, seal, unseal, needsSeal } from "./util.js";
import { feedTables, okUrl, parseIcs, expand, fetchFeed } from "./ics.js";

// calendarlist.readonly (owner, 2026-11-26): events.readonly alone cannot LIST the calendars, so no
// calendar (Preply, Gobachaloria, client meetings…) was ever read. Older connections lack it: the
// page asks to connect once more, and until then only the main calendar is read.
const SCOPES = "https://www.googleapis.com/auth/calendar.app.created https://www.googleapis.com/auth/calendar.events.readonly https://www.googleapis.com/auth/calendar.calendarlist.readonly";
const API = "https://www.googleapis.com/calendar/v3";
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ""));
const isHm = (s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(s || ""));
const zoneOk = (tz) => { try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return !!tz; } catch { return false; } };

async function tables(sql) {
  await sql`CREATE TABLE IF NOT EXISTS gcal_auth (
    id INTEGER PRIMARY KEY DEFAULT 1,
    refresh_token TEXT NOT NULL,
    calendar_id TEXT,
    connected_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;
  await sql`CREATE TABLE IF NOT EXISTS gcal_map (
    day DATE NOT NULL,
    key TEXT NOT NULL,
    event_id TEXT NOT NULL,
    hash TEXT NOT NULL,
    PRIMARY KEY (day, key)
  )`;
  // the calendars the owner picked to read (owner, 2026-12-22: "choose the calendar through the access, not by
  // pasting a URL"); NULL = the ones shown in Google (selected)
  await sql`ALTER TABLE gcal_auth ADD COLUMN IF NOT EXISTS pick JSONB`;
  // client meetings in Google (owner, 2026-12-02: "Google Calendar sync for all events")
  await sql`CREATE TABLE IF NOT EXISTS gcal_meet (
    meeting_id INTEGER PRIMARY KEY,
    event_id TEXT NOT NULL,
    hash TEXT NOT NULL
  )`;
}

function redirectUri(req) {
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "ahmedtarek.tech");
  const proto = /^localhost|^127\./.test(host) ? "http" : "https";
  return `${proto}://${host}/gcal/callback`;
}

// The refresh token and the feed addresses are stored sealed (AES-256-GCM, util.js) when TOKEN_KEY is set;
// older plain rows are still read, and sealed the next time they are read.
async function refreshTokenOf(sql, row) {
  const plain = unseal(row.refresh_token);
  if (plain && needsSeal(row.refresh_token)) await sql`UPDATE gcal_auth SET refresh_token = ${seal(plain)} WHERE id = 1`;
  return plain;
}

async function token(sql) {
  const [row] = await sql`SELECT * FROM gcal_auth WHERE id = 1`;
  if (!row) return null;
  const refresh = await refreshTokenOf(sql, row);
  if (!refresh) return null; // sealed with a key this server does not have
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID, client_secret: process.env.GOOGLE_CLIENT_SECRET,
      refresh_token: refresh, grant_type: "refresh_token",
    }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.access_token) {
    // access was removed on Google's side: forget it, so the page offers to connect again
    if (d.error === "invalid_grant") await sql`DELETE FROM gcal_auth WHERE id = 1`;
    return null;
  }
  return { access: d.access_token, calendar: row.calendar_id, scope: String(d.scope || ""), pick: Array.isArray(row.pick) ? row.pick : null };
}

async function gfetch(access, path, opts = {}) {
  const r = await fetch(API + path, {
    ...opts,
    headers: { Authorization: "Bearer " + access, "Content-Type": "application/json", ...(opts.headers || {}) },
  });
  const text = await r.text();
  let body = null; try { body = text ? JSON.parse(text) : null; } catch { body = null; }
  return { ok: r.ok, status: r.status, body };
}

// Google's answer for "that is gone": only these mean deleted. Anything else (a 500, a rate limit, a
// network fault) is a passing failure, and the calendar and its bookkeeping are left as they are.
const isGone = (status) => status === 404 || status === 410;
class GcalError extends Error {}

// An event id of our own making, the same for the same calendar + day + key, so two syncs at once
// cannot both make the event: the second is told 409 and updates it instead. Google takes 5-1024
// characters of base32hex (a-v, 0-9); a sha1 in hex is made of those.
const eventId = (...parts) => "md" + crypto.createHash("sha1").update(parts.join("|")).digest("hex");

// Make an event under its own id; if that id already exists (another sync made it a moment ago, or it was
// deleted in Google and lingers there as cancelled), update it to this instead. Last resort: a fresh id.
async function putEvent(access, path, id, body, query = "") {
  const c = await gfetch(access, path + query, { method: "POST", body: JSON.stringify({ ...body, id }) });
  if (c.ok || c.status !== 409) return c;
  const p = await gfetch(access, path + "/" + encodeURIComponent(id) + query, { method: "PATCH", body: JSON.stringify({ ...body, status: "confirmed" }) });
  if (p.ok) return p;
  return gfetch(access, path + query, { method: "POST", body: JSON.stringify(body) });
}

// "My day": made on connect; made again only if Google says the owner deleted it (404/410)
async function ensureCalendar(sql, access, current, tz) {
  if (current) {
    const g = await gfetch(access, "/calendars/" + encodeURIComponent(current));
    if (g.ok) return current;
    if (!isGone(g.status)) throw new GcalError("Google Calendar did not answer (" + g.status + ") — try again in a minute");
  }
  const c = await gfetch(access, "/calendars", { method: "POST", body: JSON.stringify({ summary: "My day", description: "Today and tomorrow from ahmedtarek.tech/time", timeZone: zoneOk(tz) ? tz : "Asia/Dubai" }) });
  if (!c.ok) throw new GcalError("Could not create the My day calendar");
  await sql`UPDATE gcal_auth SET calendar_id = ${c.body.id} WHERE id = 1`;
  await sql`DELETE FROM gcal_map`;
  await sql`DELETE FROM gcal_meet`;
  return c.body.id;
}

// the saved feeds with their addresses opened (null when sealed with a key this server lacks)
async function feedRows(sql) {
  const rows = await sql`SELECT id, name, url FROM cal_feeds ORDER BY id`;
  for (const r of rows) {
    const plain = unseal(r.url);
    if (plain && needsSeal(r.url)) await sql`UPDATE cal_feeds SET url = ${seal(plain)} WHERE id = ${r.id}`;
    r.url = plain;
  }
  return rows;
}
const hostOf = (u) => { try { return new URL(u).hostname; } catch { return "?"; } };

/* G4 (2026-12-21): the site's own client-meeting feed (/cal/<token>.ics, "Client meetings", UID meeting-<id>@…) and the
   client's lesson feed (UID lesson-<id>@…) are not read back as "other" events, or /time shows every lesson twice. */
const OWN_UID = /^(meeting|lesson)-\d+@/;
const ownFeed = (c) => /^client meetings$/i.test(String(c.summary || "").trim()) || /^lessons with ahmed$/i.test(String(c.summary || "").trim());
const ownEvent = (e) => OWN_UID.test(String(e.iCalUID || "")) || !!(e.extendedProperties && e.extendedProperties.private && e.extendedProperties.private.meeting);
const ownUrl = (u) => { try { const x = new URL(u); return /(^|\.)ahmedtarek\.tech$/.test(x.hostname) && (/^\/cal\//.test(x.pathname) || x.searchParams.has("calendar") || x.searchParams.has("cal")); } catch { return false; } };

function addDay(date, n) {
  const d = new Date(date + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export async function gcal(req, res, sql) {
  const q = req.query, act = String(q.gcal);
  const configured = !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
  await tables(sql);

  if (act === "status") {
    const [row] = await sql`SELECT calendar_id, connected_at FROM gcal_auth WHERE id = 1`;
    return json(res, 200, { configured, connected: !!row, calendar: row ? row.calendar_id : null });
  }
  // calendars by their private iCal address: works without Google's OAuth keys (see ics.js)
  if (act === "feeds") {
    await feedTables(sql);
    if (req.method === "POST") {
      const b = req.body || {}, url = okUrl(b.url), name = String(b.name || "").trim().slice(0, 60) || "Calendar";
      if (!url) return json(res, 400, { error: "Paste the calendar's secret iCal address (https://calendar.google.com/calendar/ical/…/basic.ics)" });
      const t = await fetchFeed(url).catch(() => "");
      if (!/BEGIN:VCALENDAR/.test(t)) return json(res, 400, { error: "That address did not give a calendar. Copy the secret address in iCal format again." });
      await sql`INSERT INTO cal_feeds (name, url) VALUES (${name}, ${seal(url)})`;
    } else if (req.method === "DELETE") {
      await sql`DELETE FROM cal_feeds WHERE id = ${+q.id || 0}`;
    }
    const rows = await feedRows(sql);
    return json(res, 200, { feeds: rows.map((r) => ({ id: r.id, name: r.name, host: hostOf(r.url) })) });
  }
  if (act === "ics") {
    await feedTables(sql);
    const from = isDate(q.from) ? q.from : new Date().toISOString().slice(0, 10);
    let to = isDate(q.to) ? q.to : addDay(from, 1);
    if (to < from || (Date.parse(to) - Date.parse(from)) / 864e5 > 62) to = addDay(from, 62);
    const rows = await feedRows(sql);
    // fetchFeed checks the address again here (not only when it was added), with a time and size limit
    const got = await Promise.all(rows.map((r) => (r.url ? fetchFeed(r.url) : Promise.reject(new Error("cannot read the saved address")))
      .then((t) => ({ r, ev: expand(parseIcs(t), from, to, r.name) })).catch((e) => ({ r, ev: [], err: String((e && e.message) || e) }))));
    return json(res, 200, {
      events: got.flatMap((g) => (ownUrl(g.r.url) ? [] : g.ev.filter((e) => !OWN_UID.test(String(e.id || ""))))),
      seen: got.map((g) => ({ name: g.r.name, n: g.ev.length, err: g.err || "" })),
    });
  }
  if (!configured) return json(res, 409, { error: "Google Calendar is not set up yet (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET)" });

  if (act === "connect") {
    const tz = zoneOk(q.tz) ? String(q.tz) : "Asia/Dubai";
    const state = sign({ t: "gcal", tz, exp: Date.now() + 10 * 60 * 1000 });
    const url = "https://accounts.google.com/o/oauth2/v2/auth?" + new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID, redirect_uri: redirectUri(req), response_type: "code",
      scope: SCOPES, access_type: "offline", prompt: "consent", include_granted_scopes: "true", state,
    });
    res.statusCode = 302; res.setHeader("Location", url); return res.end();
  }

  if (act === "callback") {
    const st = verifyToken(String(q.state || ""));
    const back = (why) => { res.statusCode = 302; res.setHeader("Location", "/time2?gcal=" + why); return res.end(); };
    if (!st || st.t !== "gcal") return back("expired");
    if (q.error || !q.code) return back("cancelled");
    const r = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code: String(q.code), client_id: process.env.GOOGLE_CLIENT_ID, client_secret: process.env.GOOGLE_CLIENT_SECRET,
        redirect_uri: redirectUri(req), grant_type: "authorization_code",
      }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.refresh_token) return back("failed");
    await sql`INSERT INTO gcal_auth (id, refresh_token) VALUES (1, ${seal(d.refresh_token)})
      ON CONFLICT (id) DO UPDATE SET refresh_token = EXCLUDED.refresh_token, connected_at = now()`;
    const [row] = await sql`SELECT calendar_id FROM gcal_auth WHERE id = 1`;
    try { await ensureCalendar(sql, d.access_token, row && row.calendar_id, st.tz); }
    catch (e) { if (e instanceof GcalError) return back("failed"); throw e; }
    return back("ok");
  }

  if (act === "disconnect" && req.method === "POST") {
    const [row] = await sql`SELECT refresh_token FROM gcal_auth WHERE id = 1`;
    const plain = row ? unseal(row.refresh_token) : null;
    if (plain) await fetch("https://oauth2.googleapis.com/revoke?token=" + encodeURIComponent(plain), { method: "POST" }).catch(() => {});
    await sql`DELETE FROM gcal_auth`; await sql`DELETE FROM gcal_map`; await sql`DELETE FROM gcal_meet`;
    return json(res, 200, { ok: true });
  }

  const tk = await token(sql);
  if (!tk) return json(res, 409, { error: "Not connected to Google Calendar" });

  if (act === "sync" && req.method === "POST") {
    const b = req.body || {}, tz = zoneOk(b.tz) ? String(b.tz) : "Asia/Dubai";
    const days = Array.isArray(b.days) ? b.days.filter((d) => d && isDate(d.date)).slice(0, 3) : [];
    let cal;
    try { cal = await ensureCalendar(sql, tk.access, tk.calendar, tz); }
    catch (e) { if (e instanceof GcalError) return json(res, 502, { error: e.message }); throw e; }
    const path = "/calendars/" + encodeURIComponent(cal) + "/events";
    let made = 0, changed = 0, removed = 0, failed = 0;
    const errors = [];
    for (const day of days) {
      const want = (Array.isArray(day.events) ? day.events : []).filter((e) => e && e.key && isHm(e.from) && isHm(e.to)).slice(0, 80);
      const have = await sql`SELECT key, event_id, hash FROM gcal_map WHERE day = ${day.date}::date`;
      const byKey = Object.fromEntries(have.map((h) => [h.key, h]));
      const keep = new Set();
      for (const e of want) {
        const key = String(e.key).slice(0, 60); keep.add(key);
        const end = e.to > e.from ? day.date : addDay(day.date, 1);
        const body = {
          summary: String(e.title || "").slice(0, 200),
          description: String(e.desc || "").slice(0, 900),
          start: { dateTime: `${day.date}T${e.from}:00`, timeZone: tz },
          end: { dateTime: `${end}T${e.to}:00`, timeZone: tz },
          reminders: { useDefault: false, overrides: [] },
          extendedProperties: { private: { myday: key } },
        };
        const hash = crypto.createHash("sha1").update(JSON.stringify(body)).digest("hex");
        const old = byKey[key];
        if (old && old.hash === hash) continue;
        if (old) {
          const p = await gfetch(tk.access, path + "/" + encodeURIComponent(old.event_id), { method: "PATCH", body: JSON.stringify(body) });
          if (p.ok) { changed++; await sql`UPDATE gcal_map SET hash = ${hash} WHERE day = ${day.date}::date AND key = ${key}`; continue; }
          // a passing failure: the event is still there, keep its record and try again next time
          if (!isGone(p.status)) { failed++; errors.push(key + ": " + p.status); continue; }
          // deleted in Google: make it again below
          await sql`DELETE FROM gcal_map WHERE day = ${day.date}::date AND key = ${key}`;
        }
        const c = await putEvent(tk.access, path, eventId(cal, day.date, key), body);
        if (c.ok) {
          made++;
          await sql`INSERT INTO gcal_map (day, key, event_id, hash) VALUES (${day.date}::date, ${key}, ${c.body.id}, ${hash})
            ON CONFLICT (day, key) DO UPDATE SET event_id = EXCLUDED.event_id, hash = EXCLUDED.hash`;
        } else { failed++; errors.push(key + ": " + c.status); }
      }
      for (const h of have) {
        if (keep.has(h.key)) continue;
        await gfetch(tk.access, path + "/" + encodeURIComponent(h.event_id), { method: "DELETE" });
        await sql`DELETE FROM gcal_map WHERE day = ${day.date}::date AND key = ${h.key}`;
        removed++;
      }
    }
    // older days are left in Google as they were; only their bookkeeping is dropped
    await sql`DELETE FROM gcal_map WHERE day < CURRENT_DATE - 3`;
    return json(res, 200, { ok: true, made, changed, removed, failed, errors: errors.slice(0, 10) });
  }

  if (act === "meetings" && req.method === "POST") {
    const r = await syncMeetingsToGoogle(sql, (req.body || {}).tz, tk);
    if (r.error) return json(res, r.status || 502, { error: r.error });
    return json(res, 200, r);
  }

  // GET: the owner's calendars with a tick for the ones read; POST { ids }: keep only those
  if (act === "calendars") {
    const list = await gfetch(tk.access, "/users/me/calendarList?minAccessRole=reader");
    if (!list.ok) return json(res, 502, { error: "Google did not give the list of calendars (" + list.status + ")", reconnect: !/calendarlist/.test(tk.scope) });
    const all = (list.body.items || []).filter((c) => c.id !== tk.calendar && !/#holiday@|#contacts@|#weeknum@/.test(c.id) && !ownFeed(c)).slice(0, 50);
    if (req.method === "POST") {
      const ids = Array.isArray((req.body || {}).ids) ? req.body.ids.map(String) : null;
      if (!ids) return json(res, 400, { error: "ids must be a list" });
      const known = new Set(all.map((c) => c.id)), pick = ids.filter((id) => known.has(id)).slice(0, 50);
      await sql`UPDATE gcal_auth SET pick = ${JSON.stringify(pick)}::jsonb WHERE id = 1`;
      tk.pick = pick;
    }
    return json(res, 200, { calendars: all.map((c) => ({ id: c.id, name: c.summaryOverride || c.summary || c.id, color: /^#[0-9a-f]{6}$/i.test(c.backgroundColor || "") ? c.backgroundColor : "#7c8db5", primary: !!c.primary, on: tk.pick ? tk.pick.includes(c.id) : c.selected !== false })) });
  }
  if (act === "events") {
    const from = isDate(q.from) ? q.from : new Date().toISOString().slice(0, 10);
    let to = isDate(q.to) ? q.to : addDay(from, 1);
    if (to < from || (Date.parse(to) - Date.parse(from)) / 864e5 > 62) to = addDay(from, 62); // at most two months at a time
    const list = await gfetch(tk.access, "/users/me/calendarList?minAccessRole=reader");
    let cals = (list.ok && list.body && list.body.items ? list.body.items : [])
      .filter((c) => c.id !== tk.calendar && (tk.pick ? tk.pick.includes(c.id) : c.selected !== false) && !/#holiday@|#contacts@|#weeknum@/.test(c.id) && !ownFeed(c))
      .slice(0, 25);
    const reconnect = !list.ok || !/calendarlist/.test(tk.scope);
    if (!cals.length && !(tk.pick && list.ok)) cals = [{ id: "primary", summary: "Google" }]; // without the list, at least the main calendar
    const timeMin = new Date(from + "T00:00:00Z"); timeMin.setUTCDate(timeMin.getUTCDate() - 1);
    const timeMax = new Date(addDay(to, 1) + "T23:59:59Z");
    const out = [], seen = [];
    for (const c of cals) {
      const g = await gfetch(tk.access, "/calendars/" + encodeURIComponent(c.id) + "/events?" + new URLSearchParams({
        timeMin: timeMin.toISOString(), timeMax: timeMax.toISOString(), singleEvents: "true", orderBy: "startTime", maxResults: "250",
      }));
      seen.push({ name: c.summary || c.id, n: g.ok && g.body ? (g.body.items || []).length : 0, err: g.ok ? "" : String(g.status) });
      if (!g.ok || !g.body) continue;
      for (const e of g.body.items || []) {
        if (e.status === "cancelled" || !e.start) continue;
        const me = (e.attendees || []).find((a) => a.self);
        if (me && me.responseStatus === "declined") continue;
        if (e.extendedProperties && e.extendedProperties.private && e.extendedProperties.private.myday) continue;
        // the site's own client meetings (its feed subscribed in Google, or events it wrote): the page has them already (G4)
        if (ownEvent(e)) continue;
        out.push({
          id: e.id, title: e.summary || "(no title)", start: e.start.dateTime || e.start.date, end: (e.end && (e.end.dateTime || e.end.date)) || null,
          allDay: !e.start.dateTime, link: e.hangoutLink || (/^https?:\/\//.test(e.location || "") ? e.location : null) || (e.conferenceData && e.conferenceData.entryPoints && e.conferenceData.entryPoints[0] && e.conferenceData.entryPoints[0].uri) || null,
          accepted: !me || me.responseStatus === "accepted", calendar: c.summary || "",
        });
      }
    }
    return json(res, 200, { events: out, calendars: cals.map((c) => c.summary || c.id), seen, list: list.ok ? "ok" : String(list.status), scope: /calendarlist/.test(tk.scope), reconnect });
  }

  return json(res, 400, { error: "Unknown gcal action" });
}

let _tablesDone = false;
async function tablesOnce(sql) { if (!_tablesDone) { await tables(sql); _tablesDone = true; } }

/* Every client meeting from yesterday on, kept in step in "My day" (owner, 2026-12-02), now also called by the
   server itself after every change to a meeting (audit 2026-12-21, G1): never awaited by the request that made the
   change, and never able to fail it. One sync at a time per instance; a change made while one runs asks for one more. */
let _gRun = null, _gAgain = false;
export function kickGoogle(sql) {
  if (!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET)) return null;
  if (_gRun) { _gAgain = true; return _gRun; }
  const run = async () => {
    do {
      _gAgain = false;
      try {
        const r = await syncMeetingsToGoogle(sql);
        if (r && r.error && r.status !== 409) console.error("google sync:", r.error);
      } catch (e) { console.error("google sync", e && e.message); }
    } while (_gAgain);
  };
  _gRun = run().finally(() => { _gRun = null; });
  // on Vercel the function stays alive until this is done (what @vercel/functions' waitUntil does)
  try {
    const ctx = globalThis[Symbol.for("@vercel/request-context")]?.get?.();
    if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(_gRun);
  } catch { /* not on Vercel */ }
  return _gRun;
}

export async function syncMeetingsToGoogle(sql, tzIn, tkIn) {
  if (!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET)) return { status: 409, error: "Google Calendar is not set up yet (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET)" };
  await tablesOnce(sql);
  const tk = tkIn || await token(sql);
  if (!tk) return { status: 409, error: "Not connected to Google Calendar" };
    const tz = zoneOk(tzIn) ? String(tzIn) : "Asia/Dubai";
    let cal;
    try { cal = await ensureCalendar(sql, tk.access, tk.calendar, tz); }
    catch (e) { if (e instanceof GcalError) return { status: 502, error: e.message }; throw e; }
    const path = "/calendars/" + encodeURIComponent(cal) + "/events";
    const rows = await sql`SELECT m.id, m.starts_at, m.duration_min, m.timezone, m.link, m.topic, c.name AS client_name
      FROM meetings m JOIN clients c ON c.id = m.client_id
      WHERE m.starts_at + (m.duration_min * interval '1 minute') > now() - interval '1 day'
        AND m.starts_at < now() + interval '400 days'
      ORDER BY m.starts_at LIMIT 400`;
    const have = await sql`SELECT meeting_id, event_id, hash FROM gcal_meet`;
    const byId = Object.fromEntries(have.map((h) => [h.meeting_id, h]));
    const keep = new Set();
    let made = 0, changed = 0, removed = 0, failed = 0, meet = 0;
    // owner, 2026-12-02: "instead of Zoom, auto-create a Google Meet link" — a meeting with no link gets one
    // made by Google on its event, and that link is written back onto the meeting so the client sees it
    const meetOf = (ev) => (ev && (ev.hangoutLink || ((ev.conferenceData || {}).entryPoints || []).find((e) => e.entryPointType === "video")?.uri)) || "";
    // owner, 2026-12-09: "selected Google Meet, no URL made". Google often answers the request as
    // "pending" and fills the link in a moment later, so the event is read again a few times before giving up.
    let meetFailed = 0, meetWhy = "";
    const t0 = Date.now();
    const settle = async (ev) => {
      for (let i = 0; i < 4 && ev && !meetOf(ev) && Date.now() - t0 < 7000; i++) {   // one sync waits 7 s at most in all
        const st = ev.conferenceData && ev.conferenceData.createRequest && ev.conferenceData.createRequest.status && ev.conferenceData.createRequest.status.statusCode;
        if (st === "failure") { meetFailed++; meetWhy = "Google could not make a Meet link on this calendar"; return ev; }
        await new Promise((r) => setTimeout(r, 1500));
        const g = await gfetch(tk.access, path + "/" + encodeURIComponent(ev.id) + "?conferenceDataVersion=1");
        if (!g.ok) break;
        ev = g.body;
      }
      if (ev && !meetOf(ev)) { meetFailed++; meetWhy = meetWhy || "Google has not made the Meet link yet: sync again in a minute"; }
      return ev;
    };
    const keepMeet = async (m, ev) => {
      ev = await settle(ev);
      const link = meetOf(ev);
      if (!link || !/^https:\/\/meet\.google\.com\//.test(link)) return;
      const up = await sql`UPDATE meetings SET link = ${link} WHERE id = ${m.id} AND (link IS NULL OR link = '') RETURNING id`;
      if (up.length) { meet++; m.link = link; }
    };
    for (const m of rows) {
      keep.add(Number(m.id));
      const start = new Date(m.starts_at), end = new Date(start.getTime() + Number(m.duration_min) * 60000);
      const body = {
        summary: `👥 ${m.client_name}${m.topic ? " — " + m.topic : ""}`.slice(0, 200),
        description: [m.link ? "Join: " + m.link : "", "Their time zone: " + (m.timezone || "—"), "From ahmedtarek.tech/admin"].filter(Boolean).join("\n"),
        location: m.link || undefined,
        start: { dateTime: start.toISOString() }, end: { dateTime: end.toISOString() },
        reminders: { useDefault: false, overrides: [{ method: "popup", minutes: 15 }] },
        extendedProperties: { private: { meeting: String(m.id) } },
      };
      const wantMeet = !m.link;
      const conf = wantMeet ? { conferenceData: { createRequest: { requestId: "m" + m.id + "-" + crypto.randomBytes(4).toString("hex"), conferenceSolutionKey: { type: "hangoutsMeet" } } } } : {};
      let hash = crypto.createHash("sha1").update(JSON.stringify(body)).digest("hex");
      const old = byId[m.id];
      if (old && old.hash === hash && !wantMeet) continue;
      if (old && wantMeet) {
        const g = await gfetch(tk.access, path + "/" + encodeURIComponent(old.event_id) + "?conferenceDataVersion=1");
        if (g.ok && meetOf(g.body) && g.body.status !== "cancelled") { await keepMeet(m, g.body); if (m.link) continue; }
      }
      if (old) {
        const p = await gfetch(tk.access, path + "/" + encodeURIComponent(old.event_id) + "?conferenceDataVersion=1", { method: "PATCH", body: JSON.stringify({ ...body, ...conf }) });
        if (p.ok) {
          if (wantMeet) await keepMeet(m, p.body);
          if (old.hash !== hash) changed++;
          await sql`UPDATE gcal_meet SET hash = ${hash} WHERE meeting_id = ${m.id}`; continue;
        }
        // only a 404/410 means it was deleted in Google; any other failure keeps the record for next time
        if (!isGone(p.status)) { failed++; continue; }
        await sql`DELETE FROM gcal_meet WHERE meeting_id = ${m.id}`;
      }
      const c = await putEvent(tk.access, path, eventId(cal, "meeting", m.id), { ...body, ...conf }, "?conferenceDataVersion=1");
      if (c.ok) {
        made++;
        if (wantMeet) await keepMeet(m, c.body);
        await sql`INSERT INTO gcal_meet (meeting_id, event_id, hash) VALUES (${m.id}, ${c.body.id}, ${hash})
          ON CONFLICT (meeting_id) DO UPDATE SET event_id = EXCLUDED.event_id, hash = EXCLUDED.hash`;
      } else failed++;
    }
    // gone from the diary (deleted, cancelled, or long past): out of Google too, unless it is just old
    const alive = new Set((await sql`SELECT id FROM meetings WHERE id = ANY(${have.map((h) => h.meeting_id)}::int[])`).map((r) => Number(r.id)));
    for (const h of have) {
      if (keep.has(Number(h.meeting_id))) continue;
      if (!alive.has(Number(h.meeting_id))) {
        await gfetch(tk.access, path + "/" + encodeURIComponent(h.event_id), { method: "DELETE" });
        removed++;
      }
      await sql`DELETE FROM gcal_meet WHERE meeting_id = ${h.meeting_id}`;
    }
    return { ok: true, total: rows.length, made, changed, removed, failed, meet, meetFailed, meetWhy };
}

