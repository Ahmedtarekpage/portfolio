// Scheduled meetings: the time-zone arithmetic, the admin's settings, the CRUD
// behind /api/sessions?resource=meetings, and the reminder emails.
//
// A meeting is stored as an instant (starts_at) plus the zone it was arranged
// in. Every screen converts the instant to whoever is looking: the admin sees
// their own zone, the client's share page uses the browser's, and the client's
// emails — where there is no browser to ask — use the zone it was arranged in.
import crypto from "node:crypto";
import { json } from "./util.js";
import { mailConfig, renderEmail, renderText, sendBatch } from "./mail.js";
import { computeClient } from "./hours.js";
import { checkUpload, attachMeetingUpload, dropUpload } from "./files.js";
import { kickGoogle } from "./gcal.js";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/* Reminder emails are built but switched off. They go out only when
   MEETING_REMINDERS=on is set in the project's environment — until then no
   meeting sends anything to anyone, and the admin says nothing about email. */
export function remindersOn() {
  return String(process.env.MEETING_REMINDERS || "").toLowerCase() === "on";
}
const DAY_MS = 86400000;

/* ---------------- time zones ---------------- */

export function isZone(tz) {
  if (!tz || typeof tz !== "string" || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function parts(date, tz) {
  const f = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  });
  const p = {};
  for (const x of f.formatToParts(date)) p[x.type] = Number(x.value);
  return p;
}

/** How far ahead of UTC the zone is at that instant, in ms. */
function offsetMs(date, tz) {
  const p = parts(date, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/**
 * "2026-10-01T18:00" on the wall in `tz` -> the instant that is. The offset is
 * looked up twice because the first guess can land on the far side of a
 * daylight-saving change from the answer.
 */
export function zonedToUtc(local, tz) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(String(local || ""));
  if (!m) return null;
  const wall = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  if (Number.isNaN(wall)) return null;
  let utc = wall - offsetMs(new Date(wall), tz);
  utc = wall - offsetMs(new Date(utc), tz);
  return new Date(utc);
}

/** Whole calendar days from `now` to `date`, as the zone's own calendar counts them. */
export function dayDiff(date, now, tz) {
  const a = parts(date, tz);
  const b = parts(now, tz);
  return Math.round((Date.UTC(a.year, a.month - 1, a.day) - Date.UTC(b.year, b.month - 1, b.day)) / DAY_MS);
}

const fmt = (date, tz, opts) => new Intl.DateTimeFormat("en-GB", { timeZone: tz, ...opts }).format(date);

function zoneName(tz, date) {
  const city = tz.split("/").pop().replace(/_/g, " ");
  const off = new Intl.DateTimeFormat("en-GB", { timeZone: tz, timeZoneName: "shortOffset" })
    .formatToParts(date).find((x) => x.type === "timeZoneName");
  return `${city} time (${off ? off.value : "UTC"})`;
}

/** "Thursday 1 October 2026 · 6:00 PM – 7:00 PM" and the zone it is said in. */
function when(meeting, tz) {
  const start = new Date(meeting.starts_at);
  const end = new Date(start.getTime() + meeting.duration_min * 60000);
  const day = fmt(start, tz, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const t = (d) => new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit", hour12: true }).format(d);
  return { line: `${day} · ${t(start)} – ${t(end)}`, time: t(start), zone: zoneName(tz, start) };
}

export function platform(link) {
  const l = String(link || "").toLowerCase();
  if (/(^|\/\/|\.)zoom\.(us|com)\b/.test(l)) return "Zoom";
  if (/\/\/meet\.google\.com\b/.test(l)) return "Google Meet";
  if (/teams\.(microsoft|live)\.com\b/.test(l)) return "Microsoft Teams";
  return null;
}

/* ---------------- settings ---------------- */

const SETTING_KEYS = ["timezone", "detected_timezone", "default_link", "notify_email"];

/** Today's date (YYYY-MM-DD) on the calendar of a zone. */
export function todayIn(tz) {
  const p = parts(new Date(), tz);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

/** the calendar day an instant falls on, on that zone's clock */
export function dayIn(instant, tz) {
  const p = parts(new Date(instant), isZone(tz) ? tz : "UTC");
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

/** One day rule (audit 2026-12-21, #2): a lesson is dated on the calendar of the zone the meeting is kept in,
 *  everywhere — the session record it turns into, a late cancel, a late move, the credit check. */
export const lessonDay = (m, fallbackTz = "UTC") => dayIn(m.starts_at, isZone(m.timezone) ? m.timezone : fallbackTz);

/** The zone a client's own "today" is counted in: theirs when known, else the admin's. */
export async function clientToday(sql, tz) {
  return todayIn(isZone(tz) ? tz : adminZone(await getSettings(sql)));
}

/**
 * The lessons that hold a client's hours (#4/#10): nothing logged for them yet, and either still to come (or running),
 * or ended in the last 60 days (the "who was absent?" window) without the admin answering "I was absent".
 * A lesson with a session record never holds hours — the record has taken them. Records saved before sessions were
 * linked to meetings (2026-12-22) still count by their date, like the missed-lesson queue does.
 */
export async function heldMeetings(sql, clientIds, skip = []) {
  const ids = clientIds.map(Number).filter(Boolean);
  if (!ids.length) return [];
  return sql`SELECT m.id, m.client_id, m.starts_at, m.duration_min, m.timezone,
      (m.starts_at + (m.duration_min * interval '1 minute') > now()) AS ahead
    FROM meetings m
    WHERE m.client_id = ANY(${ids}::int[]) AND NOT (m.id = ANY(${skip.map(Number)}::int[]))
      AND NOT EXISTS (SELECT 1 FROM client_sessions s WHERE s.client_id = m.client_id AND (s.meeting_id = m.id
        OR (s.meeting_id IS NULL AND s.created_at < '2026-12-22' AND m.starts_at + (m.duration_min * interval '1 minute') <= now()
          AND s.session_date IN ((m.starts_at AT TIME ZONE coalesce(m.timezone, 'UTC'))::date, m.starts_at::date))))
      AND (m.starts_at + (m.duration_min * interval '1 minute') > now()
        OR (m.starts_at > now() - interval '60 days'
          AND NOT EXISTS (SELECT 1 FROM missed_meetings mm WHERE mm.meeting_id = m.id AND mm.who = 'me')))`;
}

export async function getSettings(sql) {
  const rows = await sql`SELECT key, value FROM app_settings`;
  const s = { timezone: "auto", detected_timezone: null, default_link: "", notify_email: "" };
  for (const r of rows) if (SETTING_KEYS.includes(r.key)) s[r.key] = r.value;
  const mail = mailConfig();
  const cal = rows.find((r) => r.key === "calendar_token");
  return {
    ...s,
    // the private calendar feed (/cal/<token>.ics) — admin only, never on the share page
    calendar_token: cal ? cal.value : null,
    // the address reminders about your own meetings go to
    notify_email_effective: s.notify_email || mail.replyTo,
    mail_configured: mail.configured,
    reminders_enabled: remindersOn(),
  };
}

/** The zone the admin's own emails are written in. */
export function adminZone(settings) {
  if (settings.timezone !== "auto" && isZone(settings.timezone)) return settings.timezone;
  if (isZone(settings.detected_timezone)) return settings.detected_timezone;
  return "Asia/Dubai";
}

function cleanLink(v) {
  const s = String(v || "").trim();
  if (!s) return "";
  if (s.length > 600 || !/^https?:\/\/[^\s<>"']+$/i.test(s)) return null;
  return s;
}

export async function handleSettings(req, res, sql) {
  if (req.method === "GET") return json(res, 200, { settings: await getSettings(sql) });

  if (req.method === "PUT" || req.method === "PATCH" || req.method === "POST") {
    const b = req.body || {};
    const next = {};
    if (b.timezone !== undefined) {
      if (b.timezone !== "auto" && !isZone(b.timezone)) return json(res, 400, { error: "That time zone is not one I know." });
      next.timezone = b.timezone;
    }
    if (b.detected_timezone !== undefined) {
      if (!isZone(b.detected_timezone)) return json(res, 400, { error: "That time zone is not one I know." });
      next.detected_timezone = b.detected_timezone;
    }
    if (b.default_link !== undefined) {
      const link = cleanLink(b.default_link);
      if (link === null) return json(res, 400, { error: "The meeting link has to start with https://" });
      next.default_link = link;
    }
    if (b.notify_email !== undefined) {
      const email = String(b.notify_email || "").trim().toLowerCase();
      if (email && !EMAIL_RE.test(email)) return json(res, 400, { error: "That does not look like an email address." });
      next.notify_email = email;
    }
    // the calendar feed's secret: make one, swap it for a new one (the old
    // link stops working), or switch the feed off
    if (b.calendar === "create" || b.calendar === "rotate") {
      const [had] = await sql`SELECT value FROM app_settings WHERE key = 'calendar_token'`;
      if (!had || b.calendar === "rotate") next.calendar_token = crypto.randomBytes(24).toString("base64url");
    } else if (b.calendar === "off") {
      await sql`DELETE FROM app_settings WHERE key = 'calendar_token'`;
    }
    for (const [key, value] of Object.entries(next)) {
      await sql`INSERT INTO app_settings (key, value) VALUES (${key}, ${value})
        ON CONFLICT (key) DO UPDATE SET value = ${value}`;
    }
    return json(res, 200, { settings: await getSettings(sql) });
  }

  return json(res, 405, { error: "Method not allowed" });
}

/* ---------------- meetings ---------------- */

/** One shape everywhere, whether the driver handed back a Date or a string. */
const iso = (v) => (v ? new Date(v).toISOString() : null);

export function shape(m, { admin = false } = {}) {
  const out = {
    id: m.id,
    client_id: m.client_id,
    starts_at: iso(m.starts_at),
    duration_min: Number(m.duration_min),
    timezone: m.timezone,
    link: m.link || null,
    platform: platform(m.link),
    topic: m.topic || null,
    series_id: m.series_id || null,
    lecture: m.lecture_name ? { name: m.lecture_name, type: m.lecture_type || "application/pdf", size: Number(m.lecture_size) || 0 } : null,
  };
  if (admin) {
    out.remind_day_at = iso(m.remind_day_at);
    out.remind_2h_at = iso(m.remind_2h_at);
    if (m.client_name !== undefined) {
      out.client_name = m.client_name;
      out.client_photo = m.client_photo || null;
      out.client_gender = m.client_gender || null;
    }
  }
  return out;
}

export async function clientMeetings(sql, clientId, opts) {
  const rows = await sql`SELECT * FROM meetings WHERE client_id = ${clientId} ORDER BY starts_at DESC`;
  return rows.map((m) => shape(m, opts));
}

/** Everything still to come (and anything running now), soonest first, across all clients.
 *  from (YYYY-MM-DD, at most 100 days back, G5, so a whole quarter counts): the lessons that ended since that day come too, each with
 *  logged: true/false (a session record points at it), so the Time page can count the hours taught. */
export async function upcomingMeetings(sql, from = null) {
  const ahead = await upcomingOnly(sql);
  if (!from) return ahead;
  const tz = adminZone(await getSettings(sql));
  const start = zonedToUtc(`${from}T00:00`, tz);
  if (!start) return ahead;
  const past = await sql`SELECT m.*, c.name AS client_name, c.photo AS client_photo, c.gender AS client_gender,
      EXISTS (SELECT 1 FROM client_sessions s WHERE s.meeting_id = m.id) AS logged,
      EXISTS (SELECT 1 FROM client_sessions s WHERE s.meeting_id = m.id AND s.goal_ok IS TRUE) AS counted
    FROM meetings m JOIN clients c ON c.id = m.client_id
    WHERE m.starts_at >= ${start.toISOString()}::timestamptz AND m.starts_at + (m.duration_min * interval '1 minute') <= now()
    ORDER BY m.starts_at ASC LIMIT 500`;
  return [
    ...past.map((m) => ({ ...shape(m, { admin: true }), logged: !!m.logged, counted: !!m.counted, past: true })),
    ...ahead.map((m) => ({ ...m, logged: false, counted: false })),
  ];
}
async function upcomingOnly(sql) {
  // the first 200 overall (enough for a month's filter), plus every client's next one — a long series alone
  // would otherwise fill the 50 and leave other clients' cards with no meeting
  const rows = await sql`SELECT * FROM (
      SELECT m.*, c.name AS client_name, c.photo AS client_photo, c.gender AS client_gender,
        row_number() OVER (ORDER BY m.starts_at) AS n,
        row_number() OVER (PARTITION BY m.client_id ORDER BY m.starts_at) AS per_client
      FROM meetings m JOIN clients c ON c.id = m.client_id
      WHERE m.starts_at + (m.duration_min * interval '1 minute') > now()
    ) x WHERE n <= 200 OR per_client = 1
    ORDER BY starts_at ASC`;
  return rows.map((m) => shape(m, { admin: true }));
}

/** Reads and checks a create/update body. Returns { error } or the clean fields. */
function readMeeting(b) {
  const tz = String(b.timezone || "");
  if (!isZone(tz)) return { error: "Pick a time zone for the meeting." };
  const start = zonedToUtc(b.local, tz);
  if (!start) return { error: "Pick a date and a time for the meeting." };
  const duration = Math.round(Number(b.duration_min) || 60);
  if (duration < 5 || duration > 12 * 60) return { error: "Duration has to be between 5 minutes and 12 hours." };
  const link = cleanLink(b.link);
  if (link === null) return { error: "The meeting link has to start with https://" };
  return {
    startsAt: start.toISOString(),
    tz,
    duration,
    link: link || null,
    topic: String(b.topic || "").trim().slice(0, 300) || null,
  };
}

/* ---------------- overlaps with the admin's own day ----------------
   owner, 2026-12-01: "connect to my schedule that's already in Time; if something is
   booked then, tell me there's an overlap and let me confirm". A new meeting is checked
   against every other client meeting, the timed tasks on the Time page, and the
   repeating routines (sleep, prayer, gym…) — all read in the admin's own time zone. */

const hm = (d, tz) => { const p = parts(d, tz); return `${String(p.hour % 24).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`; };
const ymd = (d, tz) => { const p = parts(d, tz); return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`; };
const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

/** A wall-clock span on a day in tz → [startMs, endMs]; an end at or before the start runs past midnight. */
function span(date, from, to, tz, fallbackMin = 30) {
  const s = zonedToUtc(`${date}T${from}`, tz); if (!s) return null;
  let e = to ? zonedToUtc(`${date}T${to}`, tz) : new Date(s.getTime() + fallbackMin * 60000);
  if (!e) return null;
  if (e <= s) e = new Date(e.getTime() + DAY_MS);
  return [s.getTime(), e.getTime()];
}

/**
 * For each candidate [{ starts_at }], everything already in the diary that it overlaps.
 * skip: meeting ids that are this one (an edit does not clash with itself).
 * Returns an array (same order) of [{ kind, title, date, from, to }] in the admin's zone.
 */
/** everything on the admin's diary between two instants: lessons (with who), Time-page tasks and routines */
export async function busyBetween(sql, lo, hi, skip = []) {
  const tz = adminZone(await getSettings(sql));
  const d1 = addDays(ymd(new Date(lo), tz), -1), d2 = ymd(new Date(hi), tz);
  const busy = [];

  const ms = await sql`SELECT m.id, m.starts_at, m.duration_min, m.topic, c.id AS cid, c.name AS client_name, c.photo, c.gender
    FROM meetings m JOIN clients c ON c.id = m.client_id
    WHERE m.starts_at < ${new Date(hi).toISOString()}::timestamptz
      AND m.starts_at + (m.duration_min * interval '1 minute') > ${new Date(lo).toISOString()}::timestamptz`;
  for (const m of ms) {
    if (skip.includes(Number(m.id))) continue;
    const s = new Date(m.starts_at).getTime();
    busy.push({ kind: "meeting", title: `${m.client_name}${m.topic ? " — " + m.topic : ""}`, who: { id: Number(m.cid), name: m.client_name, photo: m.photo || null, gender: m.gender || null }, win: [s, s + Number(m.duration_min) * 60000] });
  }

  try {
    const tasks = await sql`SELECT task_date::text AS date, title, time_from, time_to, auto_key FROM tasks
      WHERE task_date BETWEEN ${d1}::date AND ${d2}::date AND time_from IS NOT NULL`;
    for (const t of tasks) {
      const ak = String(t.auto_key || "").replace(/:hand$/, "");
      if (ak.startsWith("meeting:")) continue; // the meeting itself, counted above
      if (ak.startsWith("prep:") && skip.includes(Number(ak.slice(5)))) continue; // the prep of the lesson being moved (owner, 2026-12-02)
      const w = span(t.date, t.time_from, t.time_to, tz);
      if (w) busy.push({ kind: "task", title: t.title, win: w });
    }
    const routines = await sql`SELECT id, title, time_from, time_to, days, start_date::text AS start_date, end_date::text AS end_date
      FROM routines WHERE active AND time_from IS NOT NULL`;
    const skips = new Set((await sql`SELECT task_date::text AS date, auto_key FROM task_skips
      WHERE task_date BETWEEN ${d1}::date AND ${d2}::date`).map((x) => `${x.date}|${x.auto_key}`));
    for (let d = d1; d <= d2; d = addDays(d, 1)) {
      const dow = new Date(`${d}T00:00:00Z`).getUTCDay();
      for (const r of routines) {
        if (!(r.days || []).map(Number).includes(dow) || d < r.start_date || (r.end_date && d > r.end_date)) continue;
        if (skips.has(`${d}|routine:${r.id}`)) continue;
        const w = span(d, r.time_from, r.time_to, tz);
        if (w) busy.push({ kind: "routine", title: r.title, win: w });
      }
    }
  } catch { /* no Time page tables yet: only meetings are checked */ }
  return { busy, tz };
}

export async function clashesFor(sql, candidates, durationMin, skip = []) {
  if (!candidates.length) return [];
  const wins = candidates.map((c) => { const s = new Date(c.starts_at).getTime(); return [s, s + durationMin * 60000]; });
  const lo = Math.min(...wins.map((w) => w[0])), hi = Math.max(...wins.map((w) => w[1]));
  const { busy, tz } = await busyBetween(sql, lo, hi, skip);

  return wins.map(([a, b]) => {
    const seen = new Set(), out = [];
    for (const x of busy) {
      if (!(x.win[0] < b && a < x.win[1])) continue;
      const from = hm(new Date(x.win[0]), tz), to = hm(new Date(x.win[1]), tz), key = `${x.title}|${from}|${to}`;
      if (seen.has(key)) continue; seen.add(key); // a routine and the task it made
      out.push({ kind: x.kind, title: x.title, who: x.who, date: ymd(new Date(x.win[0]), tz), from, to, from_at: new Date(x.win[0]).toISOString(), to_at: new Date(x.win[1]).toISOString() });
    }
    return out;
  });
}

const clashWords = (list) => list.slice(0, 3).map((c) => `${c.title} (${c.from}–${c.to})`).join(", ") + (list.length > 3 ? ` +${list.length - 3}` : "");

/* ---------------- lectures ----------------
   owner, 2026-12-01: when scheduling, add the lectures — lecture 1, 2, 3… each a title and a
   PDF — and they go onto the sessions in order, so the client sees what each session covers.
   lectures: [{ title?, file_upload_id?, file_name? }] — index i goes with session i. */
async function readLectures(sql, list) {
  const out = [];
  for (const l of Array.isArray(list) ? list.slice(0, MAX_SERIES) : []) {
    const title = String(l?.title || "").trim().slice(0, 300) || null;
    let file = null;
    if (l?.file_upload_id) {
      file = await checkUpload(sql, l.file_upload_id, l.file_name);
      if (typeof file === "string") { await dropUpload(sql, l.file_upload_id); return { error: `${title || l.file_name || "A lecture"}: ${file}` }; }
      file = { upload: l.file_upload_id, file };
    }
    out.push({ title, file });
  }
  return { lectures: out };
}
async function putLecture(sql, meetingId, lec) {
  if (!lec) return;
  if (lec.file) await attachMeetingUpload(sql, meetingId, lec.file.upload, lec.file.file);
}

/* ---------------- repeating meetings ----------------
   "Every Tuesday until the credit runs out." A series is worked out once, when
   it is made, and stored as ordinary meetings that share a series_id — so each
   one can still be moved or cancelled on its own afterwards. */

const MAX_SERIES = 60;
const HORIZON_DAYS = 730;

/** Returns null (does not repeat), { error }, or the clean repeat rule. */
function readRepeat(b) {
  const r = b.repeat;
  if (!r || typeof r !== "object") return null;
  const interval = Number(r.interval) === 2 ? 2 : 1;
  const days = [...new Set((Array.isArray(r.days) ? r.days : [])
    .map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))];
  const until = ["credit", "count", "date"].includes(r.until) ? r.until : "credit";
  let count = null;
  let untilDate = null;
  if (until === "count") {
    count = Math.round(Number(r.count));
    if (!(count >= 1 && count <= MAX_SERIES)) return { error: `The number of sessions has to be between 1 and ${MAX_SERIES}.` };
  }
  if (until === "date") {
    untilDate = String(r.until_date || "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(untilDate)) return { error: "Pick the date the series ends on." };
  }
  // owner, 2026-12-01: the weekdays can be the admin's ("my time") or the client's — tz is the zone they're counted in
  const tz = isZone(r.tz) ? String(r.tz) : null;
  return { interval, days, until, count, untilDate, tz };
}

/**
 * The dates a rule lands on, from the first date forward. The time on the wall
 * stays the same each week in the meeting's own zone, so a 6 PM session is
 * still at 6 PM after the clocks change. Weeks are counted in sevens from the
 * first date, which is what "every 2 weeks" means to whoever picked that date.
 */
function seriesDates(local, tz, rule) {
  const [d0, time] = String(local).split("T");
  const first = new Date(`${d0}T00:00:00Z`);
  const days = rule.days.length ? rule.days : [first.getUTCDay()];
  const limit = rule.until === "count" ? rule.count : MAX_SERIES;
  const out = [];
  for (let i = 0; i <= HORIZON_DAYS && out.length < limit; i++) {
    const day = new Date(first.getTime() + i * DAY_MS);
    const date = day.toISOString().slice(0, 10);
    if (rule.until === "date" && date > rule.untilDate) break;
    if (Math.floor(i / 7) % rule.interval !== 0) continue;
    if (!days.includes(day.getUTCDay())) continue;
    const start = zonedToUtc(`${date}T${time}`, tz);
    if (start) out.push({ date, starts_at: start.toISOString() });
  }
  return out;
}

const shortDay = (date) => new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC", weekday: "short", day: "numeric", month: "short",
}).format(new Date(`${date}T00:00:00Z`));

const hoursWord = (h) => `${Number.isInteger(h) ? h : h.toFixed(2).replace(/0$/, "")}h`;

/**
 * Which of these dates the client's credit would actually cover. It is the
 * same replay the balance graph uses — real sessions, then the meetings
 * already booked, each taking from the package that expires soonest — run
 * once per new date. A new date is covered only if adding it leaves nothing
 * else short: a series must not take hours that a meeting already in the
 * diary was counting on, even when the new date comes first.
 */
export async function creditFor(sql, clientId, candidates, hours, skip = []) {
  const [cl] = await sql`SELECT timezone FROM clients WHERE id = ${clientId}`;
  const today = await clientToday(sql, cl && cl.timezone);
  const packages = await sql`SELECT id, hours, purchased_at, expires_at FROM hour_packages WHERE client_id = ${clientId}`;
  const sessions = await sql`SELECT id, session_date, hours FROM client_sessions WHERE client_id = ${clientId}`;
  // the same lessons the balance counts as booked (heldMeetings), so the two never disagree
  const booked = await heldMeetings(sql, [clientId], skip);
  const taken = [
    ...sessions.map((s) => ({ id: `s${s.id}`, session_date: s.session_date, hours: s.hours })),
    ...booked.map((m) => ({ id: `m${m.id}`, session_date: lessonDay(m), hours: m.duration_min / 60 })),
  ];
  const replay = (list) => {
    const { timeline } = computeClient(packages, list, today);
    return {
      short: timeline.reduce((sum, e) => sum + (e.kind === "session" ? e.uncovered || 0 : 0), 0),
      expiries: timeline.filter((e) => e.kind === "expiry").map((e) => ({ date: e.date, hours: -e.delta })),
    };
  };

  let before = replay(taken);
  const covered = [];
  let expiries = before.expiries;
  for (let i = 0; i < candidates.length; i++) {
    taken.push({ id: `c${i}`, session_date: candidates[i].date, hours });
    const after = replay(taken);
    const ok = after.short <= before.short + 1e-9;
    // the hours lost to expiry by the time the first uncovered date comes round
    if (!ok && covered.every(Boolean)) expiries = after.expiries;
    covered.push(ok);
    before = after;
  }
  return { covered, expiries };
}

/** Works a rule out into meetings. Returns { error } or { occurrences, note, stopped }. */
export async function planSeries(sql, clientId, b, m, rule) {
  const hours = m.duration / 60;
  // days in another zone (the admin's): the same first instant, read on that zone's clock
  let dates;
  if (rule.tz && rule.tz !== m.tz) {
    // the other zone (the admin's) only picks the weekdays (#7): each lesson is then built from the meeting's own
    // local date and time, so "6 PM" stays 6 PM in the meeting's zone when either side's clocks change
    const p = parts(new Date(m.startsAt), rule.tz);
    const two = (n) => String(n).padStart(2, "0");
    const local = `${p.year}-${two(p.month)}-${two(p.day)}T${two(p.hour % 24)}:${two(p.minute)}`;
    const picked = seriesDates(local, rule.tz, rule);
    const mp = parts(new Date(m.startsAt), m.tz);
    const mDate = `${mp.year}-${two(mp.month)}-${two(mp.day)}`, mTime = `${two(mp.hour % 24)}:${two(mp.minute)}`;
    const d0 = picked.length ? picked[0].date : null;
    dates = [];
    for (const d of picked) {
      const off = Math.round((Date.parse(d.date + "T00:00:00Z") - Date.parse(d0 + "T00:00:00Z")) / DAY_MS);
      const date = addDays(mDate, off);
      const start = zonedToUtc(`${date}T${mTime}`, m.tz);
      if (start) dates.push({ date, starts_at: start.toISOString() });
    }
  } else dates = seriesDates(b.local, m.tz, rule);
  if (!dates.length) {
    return { error: rule.until === "date" ? "The end date is before the first session." : "That rule does not land on any date." };
  }
  const credit = await creditFor(sql, clientId, dates, hours);
  let stopped = rule.until;
  let note;

  if (rule.until === "credit") {
    const firstShort = credit.covered.indexOf(false);
    if (firstShort === 0) {
      return {
        error: `There is no credit for a ${hoursWord(hours)} session on ${shortDay(dates[0].date)}. ` +
               "Add hours first, or end the series after a number of sessions instead.",
      };
    }
    if (firstShort === -1) {
      stopped = "limit";
      note = `Credit covers all ${dates.length} of these — a series stops at ${MAX_SERIES} sessions.`;
    } else {
      const kept = dates.slice(0, firstShort);
      const next = dates[firstShort];
      const lost = credit.expiries.filter((e) => e.date >= kept[kept.length - 1].date && e.date < next.date);
      const why = lost.length
        ? `${hoursWord(lost.reduce((s, e) => s + e.hours, 0))} would expire on ${shortDay(lost[0].date)}, before it`
        : "the hours are used up";
      note = `Credit covers ${kept.length} session${kept.length === 1 ? "" : "s"}. ` +
             `The one after, on ${shortDay(next.date)}, is not covered: ${why}.`;
      dates = kept;
    }
    return { occurrences: dates.map((d) => ({ ...d, covered: true })), note, stopped };
  }

  const short = credit.covered.filter((ok) => !ok).length;
  if (dates.length === MAX_SERIES && rule.until === "date") stopped = "limit";
  note = short
    ? `${short} of these ${dates.length} ${short === 1 ? "is" : "are"} beyond the current credit.`
    : `Credit covers all ${dates.length}.`;
  if (stopped === "limit") note += ` A series stops at ${MAX_SERIES} sessions.`;
  return { occurrences: dates.map((d, i) => ({ ...d, covered: credit.covered[i] })), note, stopped };
}

/* ---------------- 📝 exam plan ----------------
   owner, 2026-12-02: "the client has an exam on day X, is free on these days, at this time
   (their time), has this many hours — spread it out in half hours, 1 h …". The hours are cut
   into slots of one size, spread as evenly as the days allow up to the day before the exam,
   and each slot is put at the first time in their window that is free in the admin's diary. */
const toMin = (t) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || "")); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
const toHM = (n) => `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;

function readExam(b, tz) {
  const e = b.exam || {};
  const date = String(e.date || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: "Pick the exam day." };
  const days = [...new Set((Array.isArray(e.days) ? e.days : []).map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))];
  if (!days.length) return { error: "Pick the days they can study." };
  const s0 = Array.isArray(e.slots) && e.slots[0] ? e.slots[0] : e;
  const from = toMin(s0.from), to = toMin(s0.to);
  if (from == null || to == null) return { error: "Pick the hours they are free." };
  if (to <= from) return { error: "The free time has to end after it starts." };
  const chunk = [30, 45, 60, 90, 120].includes(Number(e.chunk)) ? Number(e.chunk) : 60;
  // free time = one or more windows a day (owner, 2026-12-02: "two slots, one time and another"):
  // e.slots for every day, and optionally e.wins[weekday] = its own list ({from,to} or [{from,to}, …])
  const readList = (v) => {
    const list = (Array.isArray(v) ? v : v ? [v] : []).slice(0, 6).map((w) => [toMin(w && w.from), toMin(w && w.to)]);
    if (list.some(([a, z]) => a == null || z == null || z <= a)) return { error: "Each free time has to end after it starts." };
    list.sort((p, q) => p[0] - q[0]);
    const out = []; for (const w of list) { const l = out[out.length - 1]; if (l && w[0] <= l[1]) l[1] = Math.max(l[1], w[1]); else out.push([w[0], w[1]]); }
    return { list: out };
  };
  const base = readList(Array.isArray(e.slots) && e.slots.length ? e.slots : [{ from: e.from, to: e.to }]);
  if (base.error) return base;
  const wins = {};
  const raw = e.wins && typeof e.wins === "object" ? e.wins : {};
  for (const d of days) {
    const w = raw[d] || raw[String(d)];
    if (!w) continue;
    const r = readList(w); if (r.error) return r;
    if (r.list.length) wins[d] = r.list;
  }
  const roomOf = (list) => list.reduce((s, [a, z]) => s + Math.floor((z - a) / chunk), 0);
  if (days.every((d) => !roomOf(wins[d] || base.list))) return { error: `Their free time is shorter than one ${chunk}-minute session.` };
  const hours = Math.round(Number(e.hours) * 4) / 4;
  if (!(hours > 0 && hours <= 200)) return { error: "How many hours should the plan cover?" };
  const today = todayIn(tz);
  let start = String(e.start || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || start < today) start = today;
  if (start >= date) return { error: "The exam is too close: there is no day left before it." };
  const winOf = (d) => wins[d] || base.list;
  return { date, days, from, to, chunk, hours, start, wins, winOf, slots: base.list };
}

async function planExam(sql, clientId, tz, x, skip = []) {
  const dates = [];
  for (let d = x.start; d < x.date && dates.length < 400; d = addDays(d, 1)) {
    if (x.days.includes(new Date(`${d}T00:00:00Z`).getUTCDay())) dates.push(d);
  }
  if (!dates.length) return { error: "None of those days comes before the exam." };
  const n = Math.ceil((x.hours * 60) / x.chunk);
  const dow = (d) => new Date(`${d}T00:00:00Z`).getUTCDay();
  const caps = dates.map((d) => x.winOf(dow(d)).reduce((s, [a, z]) => s + Math.floor((z - a) / x.chunk), 0));
  const total = caps.reduce((s, c) => s + c, 0);
  if (n > total) {
    return { error: `Not enough time: ${dates.length} day${dates.length === 1 ? "" : "s"} fit ${hoursWord((total * x.chunk) / 60)} at most before the exam.` };
  }
  if (n > MAX_SERIES) return { error: `That is ${n} sessions — a plan stops at ${MAX_SERIES}. Pick longer sessions.` };

  // how many slots each day gets: as even as it goes, the extra ones spread out, not bunched —
  // then a day with less room hands its extra to the days that have some
  const per = dates.map((_, i) => Math.min(caps[i], Math.floor(((i + 1) * n) / dates.length) - Math.floor((i * n) / dates.length)));
  let left = n - per.reduce((s, c) => s + c, 0);
  for (let round = 0; left > 0 && round < 20; round++) for (let i = 0; i < dates.length && left > 0; i++) if (per[i] < caps[i]) { per[i]++; left--; }
  const now = Date.now();
  // every start time in the window, every half hour, read on the client's clock
  const cands = [];
  dates.forEach((d, i) => {
    if (!per[i]) return;
    for (const [wa, wz] of x.winOf(dow(d))) {
      for (let t = wa; t + x.chunk <= wz; t += 30) {
        const s = zonedToUtc(`${d}T${toHM(t)}`, tz);
        if (s && s.getTime() > now) cands.push({ day: i, date: d, t, starts_at: s.toISOString() });
      }
    }
  });
  const clashes = await clashesFor(sql, cands, x.chunk, skip);
  cands.forEach((c, i) => { c.clashes = clashes[i]; });

  const out = [];
  let lost = 0;
  dates.forEach((d, i) => {
    const mine = cands.filter((c) => c.day === i), took = [];
    const fits = (c) => took.every((o) => c.t + x.chunk <= o.t || o.t + x.chunk <= c.t);
    for (const c of mine) if (took.length < per[i] && !c.clashes.length && fits(c)) took.push(c);
    for (const c of mine) if (took.length < per[i] && fits(c)) took.push(c); // no free time left: flagged
    lost += per[i] - took.length; // today's window already gone
    out.push(...took.sort((a, b) => a.t - b.t));
  });
  if (!out.length) return { error: "Every free slot before the exam has already passed." };
  const credit = await creditFor(sql, clientId, out, x.chunk / 60, skip);
  const occurrences = out.map((o, i) => ({ date: o.date, starts_at: o.starts_at, clashes: o.clashes, covered: credit.covered[i] }));
  const short = credit.covered.filter((ok) => !ok).length;
  const nClash = occurrences.filter((o) => o.clashes.length).length;
  const used = new Set(out.map((o) => o.date)).size;
  let note = `${occurrences.length} × ${hoursWord(x.chunk / 60)} = ${hoursWord((occurrences.length * x.chunk) / 60)} over ${used} day${used === 1 ? "" : "s"}, the last on ${shortDay(out[out.length - 1].date)} — the exam is ${shortDay(x.date)}.`;
  if (lost) note += ` ${lost} slot${lost === 1 ? "" : "s"} did not fit (today's time has passed).`;
  if (short) note += ` ${short} ${short === 1 ? "is" : "are"} beyond the current credit.`;
  return { occurrences, series: { count: occurrences.length, note, clashes: nClash, short, days: dates.length, used } };
}

/** the zone a new or edited meeting is kept in (G3): the client's own when known; the times are absolute either way */
const keepZone = (client, m) => (client && isZone(client.timezone) ? client.timezone : m.tz);

export async function handleMeetings(req, res, sql) {
  await meetingsInner(req, res, sql);
  // every change reaches Google Calendar too (G1), in the background: never waited for, never failing the request
  if (req.method !== "GET" && !(req.body || {}).preview && res.statusCode >= 200 && res.statusCode < 300) {
    try { kickGoogle(sql); } catch (e) { console.error("google kick", e.message); }
  }
}

/** POST with client_key (36): the same key within 10 minutes answers with the first result instead of booking again */
async function postOnce(req, res, sql) {
  const b = req.body || {};
  const key = typeof b.client_key === "string" && b.client_key.trim() && b.client_key.length <= 64 ? b.client_key.trim() : null;
  if (!key || b.preview) return postMeeting(req, res, sql);
  await sql`DELETE FROM meeting_keys WHERE created_at < now() - interval '10 minutes'`;
  const [claim] = await sql`INSERT INTO meeting_keys (key) VALUES (${key}) ON CONFLICT (key) DO NOTHING RETURNING key`;
  if (!claim) {
    const [row] = await sql`SELECT status, body FROM meeting_keys WHERE key = ${key}`;
    if (row && row.body) return json(res, Number(row.status) || 201, { ...row.body, replayed: true });
    return json(res, 409, { pending: true, error: "This booking is still being saved — wait a moment." });
  }
  const cap = { status: 200, body: null };
  const fake = { status(c) { cap.status = c; return fake; }, json(o) { cap.body = o; return fake; }, setHeader() { return fake; } };
  try { await postMeeting(req, fake, sql); }
  catch (e) { await sql`DELETE FROM meeting_keys WHERE key = ${key}`.catch(() => {}); throw e; }
  if (cap.status === 201) await sql`UPDATE meeting_keys SET status = ${cap.status}, body = ${JSON.stringify(cap.body)}::jsonb WHERE key = ${key}`;
  else await sql`DELETE FROM meeting_keys WHERE key = ${key}`;
  return json(res, cap.status, cap.body);
}

async function meetingsInner(req, res, sql) {
  if (req.method === "GET") {
    const clientId = Number(req.query.client_id);
    if (clientId) return json(res, 200, { meetings: await clientMeetings(sql, clientId, { admin: true }) });
    // from=YYYY-MM-DD (G5): the past lessons since then too, at most 100 days back (a whole quarter)
    let from = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.from || "")) ? String(req.query.from) : null;
    if (from) {
      const floor = addDays(todayIn(adminZone(await getSettings(sql))), -100);
      if (from < floor) from = floor;
    }
    return json(res, 200, { meetings: await upcomingMeetings(sql, from), ...(from ? { from } : {}) });
  }

  if (req.method === "POST") return postOnce(req, res, sql);
  return meetingsChange(req, res, sql);
}

async function postMeeting(req, res, sql) {
  {
    const b = req.body || {};
    const clientId = Number(b.client_id);
    if (!clientId) return json(res, 400, { error: "client_id is required" });
    const m = readMeeting(b);
    if (m.error) return json(res, 400, { error: m.error });
    const [client] = await sql`SELECT id, archived_at, timezone FROM clients WHERE id = ${clientId}`;
    if (!client) return json(res, 404, { error: "Client not found" });
    // an archived client's page is closed: nothing new is booked for them (G3)
    if (client.archived_at) return json(res, 409, { archived: true, error: "This client is archived. Bring them back first to book a lesson." });
    const zone = keepZone(client, m);

    if (b.exam) {
      const fail = (error) => (b.preview ? json(res, 200, { preview: true, error }) : json(res, 400, { error }));
      const x = readExam(b, m.tz);
      if (x.error) return fail(x.error);
      // editing a plan: its own sessions still to come are replaced, so they neither clash nor take credit
      const [cur] = await sql`SELECT exam FROM clients WHERE id = ${clientId}`;
      const oldSeries = b.exam.replace && cur && cur.exam && cur.exam.series_id ? cur.exam.series_id : null;
      const skip = oldSeries ? (await sql`SELECT id FROM meetings WHERE series_id = ${oldSeries} AND starts_at > now()`).map((r) => Number(r.id)) : [];
      const plan = await planExam(sql, clientId, m.tz, x, skip);
      if (plan.error) return fail(plan.error);
      const asHM = (list) => list.map(([a, z]) => ({ from: toHM(a), to: toHM(z) }));
      const savedWins = {}; for (const d of Object.keys(x.wins)) savedWins[d] = asHM(x.wins[d]);
      const saved = { date: x.date, days: x.days, from: toHM(x.slots[0][0]), to: toHM(x.slots[0][1]), slots: asHM(x.slots), chunk: x.chunk, hours: x.hours, tz: m.tz, start: x.start, wins: Object.keys(savedWins).length ? savedWins : undefined };
      if (b.preview) return json(res, 200, { preview: true, ...plan });
      if (plan.series.clashes && !b.allow_overlap) return json(res, 409, { error: `${plan.series.clashes} of these sessions overlap your schedule. Confirm to book anyway.`, overlap: true, occurrences: plan.occurrences });
      if (skip.length) {
        await tombstone(sql, skip.map((id) => ({ id })));
        await sql`DELETE FROM meeting_files WHERE meeting_id = ANY(${skip}::int[])`;
        await sql`DELETE FROM meetings WHERE id = ANY(${skip}::int[])`;
      }
      const seriesId = crypto.randomBytes(9).toString("base64url");
      const n = plan.occurrences.length;
      const topics = plan.occurrences.map((_, i) => `📝 ${m.topic || "Exam prep"} · ${i + 1}/${n}`);
      await sql`INSERT INTO meetings (client_id, starts_at, duration_min, timezone, link, topic, series_id)
        SELECT ${clientId}, t.s::timestamptz, ${x.chunk}, ${zone}, ${m.link}, t.topic, ${seriesId}
        FROM unnest(${plan.occurrences.map((o) => o.starts_at)}::text[], ${topics}::text[]) AS t(s, topic)`;
      await sql`UPDATE clients SET timezone = ${m.tz}, exam = ${JSON.stringify({ ...saved, series_id: seriesId })}::jsonb WHERE id = ${clientId}`;
      const fresh = await sql`SELECT * FROM meetings WHERE series_id = ${seriesId} ORDER BY starts_at`;
      return json(res, 201, { meetings: fresh.map((r) => shape(r, { admin: true })), series: plan.series, exam: saved, removed: skip });
    }

    const rule = readRepeat(b);
    // A preview that cannot be made is an answer, not a failure: the form asks
    // on every keystroke, and "there is no credit for that" is what it shows.
    const refuse = (error) => (b.preview ? json(res, 200, { preview: true, error }) : json(res, 400, { error }));
    if (rule && rule.error) return refuse(rule.error);
    if (rule) {
      const plan = await planSeries(sql, clientId, b, m, rule);
      if (plan.error) return refuse(plan.error);
      const clashes = await clashesFor(sql, plan.occurrences, m.duration);
      plan.occurrences.forEach((o, i) => { o.clashes = clashes[i]; });
      const nClash = clashes.filter((c) => c.length).length;
      const series = { count: plan.occurrences.length, note: plan.note, stopped: plan.stopped, clashes: nClash };
      // a dry run: what the rule would make, without making it
      if (b.preview) return json(res, 200, { preview: true, occurrences: plan.occurrences, series });
      if (nClash && !b.allow_overlap) return json(res, 409, { error: `${nClash} of these sessions overlap your schedule. Confirm to book anyway.`, overlap: true, occurrences: plan.occurrences });
      const L = await readLectures(sql, b.lectures);
      if (L.error) return json(res, 400, { error: L.error });
      const seriesId = crypto.randomBytes(9).toString("base64url");
      const topics = plan.occurrences.map((_, i) => L.lectures[i]?.title || m.topic);
      const rows = await sql`INSERT INTO meetings (client_id, starts_at, duration_min, timezone, link, topic, series_id)
        SELECT ${clientId}, t.s::timestamptz, ${m.duration}, ${zone}, ${m.link}, t.topic, ${seriesId}
        FROM unnest(${plan.occurrences.map((o) => o.starts_at)}::text[], ${topics}::text[]) AS t(s, topic)
        RETURNING *`;
      rows.sort((x, y) => new Date(x.starts_at) - new Date(y.starts_at));
      for (let i = 0; i < rows.length; i++) await putLecture(sql, rows[i].id, L.lectures[i]);
      // lectures beyond the sessions booked: their pieces are not kept
      for (const l of L.lectures.slice(rows.length)) if (l.file) await dropUpload(sql, l.file.upload);
      // the client's own zone stays theirs (owner, 2026-12-21); the form only fills it in when unknown
      await sql`UPDATE clients SET timezone = coalesce(timezone, ${m.tz}) WHERE id = ${clientId}`;
      const fresh = await sql`SELECT * FROM meetings WHERE series_id = ${seriesId} ORDER BY starts_at`;
      if (fresh.length) await tell(sql, clientId, (z) => `📅 I booked ${fresh.length} lessons for you, starting ${whenFor(fresh[0].starts_at, z)} (your time). See them on your page.`, "New lessons booked 📅");
      return json(res, 201, { meetings: fresh.map((r) => shape(r, { admin: true })), series });
    }

    const [clash] = await clashesFor(sql, [{ starts_at: m.startsAt }], m.duration);
    // owner, 2026-12-21: a single meeting checks the client's hours too, like a series does
    const { covered: [covered] } = await creditFor(sql, clientId, [{ date: dayIn(m.startsAt, zone) }], m.duration / 60);
    if (b.preview) return json(res, 200, { preview: true, occurrences: [{ starts_at: m.startsAt, covered, clashes: clash }], series: { count: 1, clashes: clash.length ? 1 : 0, uncovered: covered ? 0 : 1 } });
    if (clash.length && !b.allow_overlap) return json(res, 409, { error: `This overlaps ${clashWords(clash)}. Confirm to book anyway.`, overlap: true });
    if (!covered && !b.beyond_credit) return json(res, 409, { beyond: true, error: "The client's hours don't cover this session. Book it anyway (it will show as unpaid)?" });
    const L = await readLectures(sql, b.lecture ? [b.lecture] : []);
    if (L.error) return json(res, 400, { error: L.error });
    const [row] = await sql`INSERT INTO meetings (client_id, starts_at, duration_min, timezone, link, topic)
      VALUES (${clientId}, ${m.startsAt}::timestamptz, ${m.duration}, ${zone}, ${m.link}, ${L.lectures[0]?.title || m.topic})
      RETURNING *`;
    await putLecture(sql, row.id, L.lectures[0]);
    await sql`UPDATE clients SET timezone = coalesce(timezone, ${m.tz}) WHERE id = ${clientId}`;
    await tell(sql, clientId, (z) => `📅 I booked a lesson for you: ${whenFor(row.starts_at, z)} (your time).`, "New lesson booked 📅");
    const [fresh] = await sql`SELECT * FROM meetings WHERE id = ${row.id}`;
    return json(res, 201, { meeting: shape(fresh, { admin: true }) });
  }
}

async function meetingsChange(req, res, sql) {
  // One new link for everything still to come (owner, 2026-10-18: "change url
  // of meeting for all meeting for one client"). Past meetings keep theirs;
  // the time does not move, so the reminders are not re-armed.
  if (req.method === "PATCH" && req.query.scope === "upcoming") {
    const clientId = Number(req.query.client_id);
    if (!clientId) return json(res, 400, { error: "client_id is required" });
    const link = cleanLink((req.body || {}).link);
    if (link === null) return json(res, 400, { error: "The meeting link has to start with https://" });
    const changed = await sql`UPDATE meetings SET link = ${link || null}
      WHERE client_id = ${clientId} AND starts_at + (duration_min * interval '1 minute') > now()
      RETURNING id`;
    return json(res, 200, { changed: changed.length, meetings: await clientMeetings(sql, clientId, { admin: true }) });
  }

  // owner, 2026-12-02: reset an exam plan — its sessions still to come go, the plan is forgotten
  if (req.method === "DELETE" && req.query.exam) {
    const clientId = Number(req.query.client_id);
    if (!clientId) return json(res, 400, { error: "client_id is required" });
    const [c] = await sql`SELECT exam FROM clients WHERE id = ${clientId}`;
    const sid = c && c.exam && c.exam.series_id;
    // keep=<id>: keep that one session, cancel the rest still to come (owner, 2026-12-02); the plan itself stays
    const keep = Number(req.query.keep) || 0;
    const ids = sid ? (await sql`SELECT id FROM meetings WHERE series_id = ${sid} AND starts_at > now()`).map((r) => Number(r.id)).filter((id) => id !== keep) : [];
    if (keep && sid && !(await sql`SELECT 1 FROM meetings WHERE id = ${keep} AND series_id = ${sid}`).length) return json(res, 404, { error: "That session is not part of this plan." });
    if (ids.length) {
      await tombstone(sql, ids.map((id) => ({ id })));
      await sql`DELETE FROM meeting_files WHERE meeting_id = ANY(${ids}::int[])`;
      await sql`DELETE FROM meetings WHERE id = ANY(${ids}::int[])`;
    }
    if (!keep) await sql`UPDATE clients SET exam = NULL WHERE id = ${clientId}`;
    return json(res, 200, { removed: ids, kept: keep || null });
  }

  const id = Number(req.query.id);
  if (!id) return json(res, 400, { error: "id is required" });

  if (req.method === "PATCH") {
    const b = req.body || {};
    const m = readMeeting(b);
    if (m.error) return json(res, 400, { error: m.error });
    const [before] = await sql`SELECT m.starts_at, m.duration_min, m.client_id, c.timezone AS client_tz FROM meetings m JOIN clients c ON c.id = m.client_id WHERE m.id = ${id}`;
    if (!before) return json(res, 404, { error: "Meeting not found" });
    const zone = keepZone({ timezone: before.client_tz }, m);
    const [clash] = await clashesFor(sql, [{ starts_at: m.startsAt }], m.duration, [id]);
    // a new day or a new length is checked against their hours again (#5), the lesson itself left out
    const moved = new Date(before.starts_at).getTime() !== new Date(m.startsAt).getTime();
    const resized = Number(before.duration_min) !== m.duration;
    let covered = true;
    if (moved || resized) ({ covered: [covered] } = await creditFor(sql, before.client_id, [{ date: dayIn(m.startsAt, zone) }], m.duration / 60, [id]));
    if (b.preview) return json(res, 200, { preview: true, occurrences: [{ starts_at: m.startsAt, covered, clashes: clash }], series: { count: 1, clashes: clash.length ? 1 : 0, uncovered: covered ? 0 : 1 } });
    if (clash.length && !b.allow_overlap) return json(res, 409, { error: `This overlaps ${clashWords(clash)}. Confirm to book anyway.`, overlap: true });
    if (!covered && b.beyond_credit !== true) return json(res, 409, { beyond: true, error: "The client's hours don't cover this lesson at the new time or length. Save it anyway (it will show as unpaid)?" });
    const L = await readLectures(sql, b.lecture ? [b.lecture] : []);
    if (L.error) return json(res, 400, { error: L.error });
    // A meeting moved to a new time is owed its reminders again; one that only
    // had its link or topic changed is not.
    const [row] = await sql`UPDATE meetings SET
        remind_day_at = CASE WHEN starts_at = ${m.startsAt}::timestamptz THEN remind_day_at ELSE NULL END,
        remind_2h_at = CASE WHEN starts_at = ${m.startsAt}::timestamptz THEN remind_2h_at ELSE NULL END,
        starts_at = ${m.startsAt}::timestamptz,
        duration_min = ${m.duration},
        timezone = ${zone},
        link = ${m.link},
        topic = ${m.topic}
      WHERE id = ${id} RETURNING *`;
    if (!row) return json(res, 404, { error: "Meeting not found" });
    if (L.lectures[0]?.file) await putLecture(sql, id, L.lectures[0]);
    else if (b.remove_lecture) {
      await sql`DELETE FROM meeting_files WHERE meeting_id = ${id}`;
      await sql`UPDATE meetings SET lecture_name = NULL, lecture_type = NULL, lecture_size = NULL WHERE id = ${id}`;
    }
    await sql`UPDATE clients SET timezone = coalesce(timezone, ${m.tz}) WHERE id = ${row.client_id}`;
    if (moved && new Date(row.starts_at) > new Date())
      await tell(sql, row.client_id, (z) => `🔁 I moved your lesson: ${whenFor(before.starts_at, z)} → ${whenFor(row.starts_at, z)} (your time).${resized ? ` It is ${row.duration_min} min now.` : ""}`, "Your lesson moved 🔁");
    // only the length changed: they hear of it the same way (#5)
    else if (resized && new Date(row.starts_at) > new Date())
      await tell(sql, row.client_id, (z) => `⏱ I changed the length of your lesson on ${whenFor(row.starts_at, z)} (your time): ${before.duration_min} → ${row.duration_min} min.`, "Your lesson changed ⏱");
    const [fresh] = await sql`SELECT * FROM meetings WHERE id = ${id}`;
    return json(res, 200, { meeting: shape(fresh, { admin: true }) });
  }

  if (req.method === "DELETE") {
    // scope=following: this one and every later one in the same series
    if (req.query.scope === "following") {
      const [m] = await sql`SELECT client_id, series_id, starts_at FROM meetings WHERE id = ${id}`;
      if (m && m.series_id) {
        const ids = (await sql`SELECT id FROM meetings WHERE series_id = ${m.series_id} AND starts_at >= ${new Date(m.starts_at).toISOString()}::timestamptz`).map((r) => Number(r.id));
        await tombstone(sql, ids.map((x) => ({ id: x })));
        await dropMeetings(sql, ids);
        if (new Date(m.starts_at) > new Date()) await tell(sql, m.client_id, (z) => `❌ I cancelled ${ids.length === 1 ? "your lesson on" : ids.length + " lessons, from"} ${whenFor(m.starts_at, z)} (your time). Sorry for the change!`, "Lessons cancelled");
        return json(res, 200, { ok: true, deleted: ids });
      }
    }
    const [one] = await sql`SELECT client_id, starts_at FROM meetings WHERE id = ${id}`;
    await tombstone(sql, [{ id }]);
    await dropMeetings(sql, [id]);
    if (one && new Date(one.starts_at) > new Date()) await tell(sql, one.client_id, (z) => `❌ I cancelled your lesson on ${whenFor(one.starts_at, z)} (your time). Sorry for the change!`, "Lesson cancelled");
    return json(res, 200, { ok: true, deleted: [id] });
  }

  return json(res, 405, { error: "Method not allowed" });
}

/* owner, 2026-12-21: a deleted lesson takes its lecture files with it, and any open request to move it is withdrawn */
async function dropMeetings(sql, ids) {
  if (!ids.length) return;
  await sql`DELETE FROM meeting_files WHERE meeting_id = ANY(${ids}::int[])`;
  await sql`UPDATE portal_requests SET status = 'withdrawn', decided_at = now() WHERE meeting_id = ANY(${ids}::int[]) AND status IN ('pending', 'countered')`;
  await sql`DELETE FROM meetings WHERE id = ANY(${ids}::int[])`;
}
const whenFor = (iso, tz) => new Intl.DateTimeFormat("en-GB", { timeZone: isZone(tz) ? tz : "UTC", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(iso));
/** the client hears of what Ahmed changed, in their own zone (portal.js is loaded late: it imports this file) */
async function tell(sql, clientId, text, subject) {
  try {
    const [c] = await sql`SELECT timezone, share_token FROM clients WHERE id = ${clientId}`;
    if (!c || !c.share_token) return;   // no page, nowhere to tell them
    const { tellClient } = await import("./portal.js");
    await tellClient(sql, clientId, text(c.timezone), subject);
  } catch (e) { console.error("tell client", e.message); }
}

/* Remember a meeting that is about to be deleted, so the calendar feed can
   tell a subscriber to drop it (owner, 2026-10-17: a cancelled meeting was
   still showing in Google Calendar). `ids` is a list of rows with an `id`, or
   a query that returns them. Anything already gone is simply skipped. */
export async function tombstone(sql, ids) {
  const rows = await ids;
  const list = (rows || []).map((r) => Number(r.id)).filter(Boolean);
  if (!list.length) return;
  await sql`INSERT INTO cancelled_meetings (meeting_id, client_name, topic, starts_at, duration_min, client_id)
    SELECT m.id, c.name, m.topic, m.starts_at, m.duration_min, m.client_id
      FROM meetings m JOIN clients c ON c.id = m.client_id
      WHERE m.id = ANY(${list})
    ON CONFLICT (meeting_id) DO UPDATE SET cancelled_at = now(), client_id = EXCLUDED.client_id`;
}

/* ---------------- reminders ---------------- */

function firstName(name) {
  return String(name || "").trim().split(/\s+/)[0] || "there";
}

/** "today" / "tomorrow" / "on Thursday", as the reader's own calendar has it. */
function dayWord(start, now, tz) {
  const d = dayDiff(start, now, tz);
  if (d === 0) return "today";
  if (d === 1) return "tomorrow";
  return "on " + fmt(start, tz, { weekday: "long" });
}

function soonWord(start, now) {
  const mins = Math.max(1, Math.round((start - now) / 60000));
  if (mins >= 105) return "in 2 hours";
  if (mins >= 75) return "in an hour and a half";
  if (mins >= 50) return "in an hour";
  return `in ${mins} minutes`;
}

function buildEmails(m, kind, settings, base, now) {
  const cfg = mailConfig();
  const start = new Date(m.starts_at);
  const app = platform(m.link);
  const joinLabel = app ? `Join on ${app}` : "Join the meeting";
  const shareUrl = m.share_token ? `${base}/c/${m.share_token}` : null;
  const out = [];

  const message = (to, fields) => ({
    from: cfg.from,
    to: [to],
    reply_to: cfg.replyTo,
    subject: fields.subject,
    html: renderEmail({ ...fields, siteUrl: base, kicker: "Session reminder" }),
    text: renderText(fields),
  });

  if (m.client_email && EMAIL_RE.test(m.client_email)) {
    const tz = isZone(m.timezone) ? m.timezone : "UTC";
    const w = when(m, tz);
    const rel = kind === "2h" ? soonWord(start, now) : dayWord(start, now, tz);
    const heading = kind === "2h" ? `Your session starts ${rel}` : `Your session is ${rel}`;
    const body = [
      `Hi ${firstName(m.client_name)},`,
      `This is a reminder of your session with Ahmed Tarek.`,
      `**${w.line}**\n${w.zone}`,
      m.topic ? `**Topic:** ${m.topic}` : null,
      m.link
        ? `We will meet on ${app || "the link below"}. The button below opens the meeting.`
        : `The meeting link will be sent to you separately.`,
      shareUrl ? `Your hours and upcoming sessions: [open your page](${shareUrl})` : null,
    ].filter(Boolean).join("\n\n");
    out.push({
      who: "client",
      message: message(m.client_email, {
        subject: `${heading} — ${w.time}, ${w.zone}`,
        heading,
        body,
        preheader: `${w.line}, ${w.zone}`,
        ctaLabel: m.link ? joinLabel : (shareUrl ? "Open your page" : null),
        ctaUrl: m.link || shareUrl,
        footerNote: "You are getting this because a session with Ahmed Tarek is booked for you. Reply to this email to reschedule.",
      }),
    });
  }

  const adminTo = settings.notify_email_effective;
  if (adminTo && EMAIL_RE.test(adminTo)) {
    const tz = adminZone(settings);
    const w = when(m, tz);
    const theirs = isZone(m.timezone) && m.timezone !== tz ? when(m, m.timezone) : null;
    const rel = kind === "2h" ? soonWord(start, now) : dayWord(start, now, tz);
    const heading = `Session with ${m.client_name} ${rel}`;
    const body = [
      `**${w.line}**\n${w.zone}`,
      theirs ? `For ${firstName(m.client_name)} that is ${theirs.line}, ${theirs.zone}.` : null,
      m.topic ? `**Topic:** ${m.topic}` : null,
      m.client_email
        ? `${firstName(m.client_name)} has been sent the same reminder at ${m.client_email}.`
        : `${firstName(m.client_name)} has no email address on file, so only you got this reminder.`,
      !m.link ? `There is no meeting link on this one yet.` : null,
    ].filter(Boolean).join("\n\n");
    out.push({
      who: "admin",
      message: message(adminTo, {
        subject: `${heading} — ${w.time}`,
        heading,
        body,
        preheader: `${w.line}, ${w.zone}`,
        ctaLabel: m.link ? joinLabel : "Open the client",
        ctaUrl: m.link || `${base}/admin`,
        footerNote: "Sent by your own admin at ahmedtarek.tech, for a meeting you scheduled.",
      }),
    });
  }
  return out;
}

/**
 * Sends whatever reminders have come due. Safe to call as often as anyone
 * likes: a reminder is claimed in the database before it is sent, so it goes
 * out once however many times this runs. A claim is handed back if the send
 * fails, which leaves it for the next run to try again.
 */
export async function runReminders(sql, base) {
  if (!remindersOn()) return { sent: 0, configured: false };
  if (!mailConfig().configured) return { sent: 0, configured: false };
  const settings = await getSettings(sql);
  const now = new Date();
  let sent = 0;
  let failed = 0;

  // Inside two hours the day-ahead reminder is claimed along with it — a
  // meeting booked for this afternoon should not also say it is "today".
  const soon = await sql`UPDATE meetings SET remind_2h_at = now(), remind_day_at = COALESCE(remind_day_at, now())
    WHERE remind_2h_at IS NULL AND starts_at > now() AND starts_at <= now() + interval '2 hours'
    RETURNING id`;
  const ahead = await sql`UPDATE meetings SET remind_day_at = now()
    WHERE remind_day_at IS NULL AND starts_at > now() + interval '2 hours' AND starts_at <= now() + interval '24 hours'
    RETURNING id`;

  const claimed = [...soon.map((r) => ({ id: r.id, kind: "2h" })), ...ahead.map((r) => ({ id: r.id, kind: "day" }))];
  for (const c of claimed) {
    const [m] = await sql`SELECT m.*, c.name AS client_name, c.email AS client_email, c.share_token
      FROM meetings m JOIN clients c ON c.id = m.client_id WHERE m.id = ${c.id}`;
    if (!m) continue;
    const emails = buildEmails(m, c.kind, settings, base, now);
    let ok = emails.length > 0;
    for (const e of emails) {
      const r = await sendBatch([e.message]);
      if (r.sent) sent += 1;
      else {
        failed += 1;
        console.error(`meeting ${m.id} ${c.kind} reminder to ${e.who} failed: ${r.error}`);
        // the client's copy is the one that matters; the admin's is a courtesy
        if (e.who === "client" || emails.length === 1) ok = false;
      }
    }
    if (!ok && emails.length) {
      if (c.kind === "2h") await sql`UPDATE meetings SET remind_2h_at = NULL WHERE id = ${m.id}`;
      else await sql`UPDATE meetings SET remind_day_at = NULL WHERE id = ${m.id}`;
    }
  }
  return { sent, failed, configured: true };
}

/* ---------------- the calendar feed ----------------
   Every meeting from the last 30 days on, as an iCalendar file that Google
   Calendar or the iPhone subscribes to by URL (owner, 2026-10-16: "realtime
   url to add to google calendar"). A calendar app re-reads the whole file on
   its own clock — Google every few hours, Apple as often as asked — so a
   reschedule or a cancel shows up there on its next read: a moved meeting
   keeps its UID and changes time.

   A cancelled one cannot simply vanish from the file. Google keeps an event
   it has already taken in, so the feed has to say out loud that it is off:
   the same UID, STATUS:CANCELLED and a higher SEQUENCE. Those headstones are
   carried for 60 days and then dropped. */

const icsText = (s) => String(s || "").replace(/\\/g, "\\\\").replace(/;/g, "\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const icsTime = (d) => new Date(d).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

/* Lines longer than 75 octets are folded: CRLF, then a space. */
function fold(line) {
  const bytes = Buffer.from(line, "utf8");
  if (bytes.length <= 75) return line;
  const out = [];
  let cur = "";
  for (const ch of line) {
    if (Buffer.byteLength(cur + ch, "utf8") > (out.length ? 74 : 75)) { out.push(cur); cur = ""; }
    cur += ch;
  }
  out.push(cur);
  return out.join("\r\n ");
}

export async function calendarFeed(sql, siteUrl) {
  const rows = await sql`SELECT m.id, m.client_id, m.starts_at, m.duration_min, m.link, m.topic, m.timezone, m.series_id, c.name AS client_name
    FROM meetings m JOIN clients c ON c.id = m.client_id
    WHERE m.starts_at > now() - interval '30 days'
    ORDER BY m.starts_at ASC LIMIT 1000`;
  // meetings that were cancelled recently, so a subscriber drops them
  await sql`DELETE FROM cancelled_meetings WHERE cancelled_at < now() - interval '60 days'`;
  const off = await sql`SELECT meeting_id, client_name, topic, starts_at, duration_min
    FROM cancelled_meetings ORDER BY starts_at ASC LIMIT 500`;
  const stamp = icsTime(new Date());
  const host = new URL(siteUrl).hostname;
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//ahmedtarek.tech//Client meetings//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "X-WR-CALNAME:Client meetings", "X-WR-CALDESC:Your client meetings from ahmedtarek.tech/admin",
    "REFRESH-INTERVAL;VALUE=DURATION:PT15M", "X-PUBLISHED-TTL:PT15M",
  ];
  for (const m of rows) {
    const start = new Date(m.starts_at);
    const end = new Date(start.getTime() + Number(m.duration_min) * 60000);
    const link = safeLinkOrNull(m.link);
    const title = (m.topic ? m.topic + " · " : "Meeting · ") + m.client_name;
    const desc = [
      "With " + m.client_name + ".",
      link ? "Join: " + link : "No meeting link yet.",
      "Their time zone: " + m.timezone + ".",
      "Open in admin: " + siteUrl + "/admin#client/" + m.client_id,
    ].join("\n");
    lines.push(
      "BEGIN:VEVENT",
      "UID:meeting-" + m.id + "@" + host,
      "DTSTAMP:" + stamp,
      "DTSTART:" + icsTime(start),
      "DTEND:" + icsTime(end),
      "SUMMARY:" + icsText(title),
      "DESCRIPTION:" + icsText(desc),
      ...(link ? ["LOCATION:" + icsText(link), "URL:" + icsText(link)] : []),
      "SEQUENCE:0",
      "STATUS:CONFIRMED",
      "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:" + icsText(title), "TRIGGER:-PT15M", "END:VALARM",
      "END:VEVENT",
    );
  }
  for (const m of off) {
    const start = new Date(m.starts_at);
    const end = new Date(start.getTime() + Number(m.duration_min) * 60000);
    lines.push(
      "BEGIN:VEVENT",
      "UID:meeting-" + m.meeting_id + "@" + host,
      "DTSTAMP:" + stamp,
      "DTSTART:" + icsTime(start),
      "DTEND:" + icsTime(end),
      "SUMMARY:" + icsText("Cancelled · " + ((m.topic ? m.topic + " · " : "") + m.client_name)),
      "SEQUENCE:9",
      "STATUS:CANCELLED",
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

function safeLinkOrNull(v) {
  const s = String(v || "").trim();
  return /^https?:\/\/[^\s<>"']+$/i.test(s) ? s : null;
}
