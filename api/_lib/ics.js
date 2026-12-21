// Calendars by their private iCal address (owner, 2026-11-26: "anything I add to my calendar, like a
// Preply lesson, has to show on the site"). Google's OAuth keys were never set up, so instead each
// calendar's "Secret address in iCal format" is saved once and read here. Nothing is written back.
//
//   GET    ?gcal=feeds              -> { feeds: [{ id, name, host }] }   (the address itself never comes back)
//   POST   ?gcal=feeds { name, url } -> adds one
//   DELETE ?gcal=feeds&id=N
//   GET    ?gcal=ics&from&to        -> { events: [{ id, title, start, end, allDay, link, calendar }], seen }

const HOSTS = /^(calendar\.google\.com|outlook\.office365\.com|outlook\.live\.com|p\d+-caldav\.icloud\.com)$/;

export async function feedTables(sql) {
  await sql`CREATE TABLE IF NOT EXISTS cal_feeds (
    id SERIAL PRIMARY KEY, name TEXT NOT NULL, url TEXT NOT NULL, added_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;
}

/** Read a feed: only from an allowed address (checked again now, not only when it was added), every
 *  redirect checked the same way, 8 seconds at most, and no more than 2 MB. Throws a short reason. */
const MAX_FEED = 2 * 1024 * 1024;
export async function fetchFeed(address) {
  let u = okUrl(address);
  if (!u) throw new Error("address not allowed");
  for (let hop = 0; hop < 4; hop++) {
    const r = await fetch(u, { redirect: "manual", signal: AbortSignal.timeout(8000) });
    if (r.status >= 300 && r.status < 400) {
      const loc = r.headers.get("location");
      const next = loc ? okUrl(new URL(loc, u).toString()) : null;
      if (r.body) await r.body.cancel().catch(() => {});
      if (!next) throw new Error("redirect not allowed");
      u = next;
      continue;
    }
    if (!r.ok) { if (r.body) await r.body.cancel().catch(() => {}); throw new Error(String(r.status)); }
    if (Number(r.headers.get("content-length")) > MAX_FEED) { if (r.body) await r.body.cancel().catch(() => {}); throw new Error("too big"); }
    if (!r.body) return "";
    const reader = r.body.getReader(), parts = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_FEED) { await reader.cancel().catch(() => {}); throw new Error("too big"); }
      parts.push(value);
    }
    return Buffer.concat(parts.map((p) => Buffer.from(p))).toString("utf8");
  }
  throw new Error("too many redirects");
}

export function okUrl(u) {
  try {
    const x = new URL(String(u || "").trim().replace(/^webcal:/i, "https:"));
    return x.protocol === "https:" && HOSTS.test(x.hostname) ? x.toString() : null;
  } catch { return null; }
}

// "2026-11-28T21:00" in a zone -> the real instant
function zoned(y, mo, d, h, mi, s, tz) {
  const guess = Date.UTC(y, mo - 1, d, h, mi, s);
  if (!tz) return new Date(guess);
  const off = (t) => {
    try {
      const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
        .formatToParts(new Date(t)).filter((x) => x.type !== "literal").map((x) => [x.type, +x.value]));
      return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - t;
    } catch { return 0; }
  };
  let t = guess - off(guess); t = guess - off(t);
  return new Date(t);
}

// A DTSTART / RECURRENCE-ID / EXDATE value. Besides the instant (t) it keeps the wall-clock parts and the zone,
// so a repeat can step on the calendar the event lives in (10:00 London stays 10:00 across the clock change).
function when(prop) {
  if (!prop) return null;
  const v = prop.value, tz = prop.params.TZID;
  let m = /^(\d{4})(\d{2})(\d{2})$/.exec(v);
  if (m) return { date: `${m[1]}-${m[2]}-${m[3]}`, allDay: true, t: Date.UTC(+m[1], m[2] - 1, +m[3]), y: +m[1], mo: +m[2], d: +m[3], h: 0, mi: 0, s: 0, tz: null };
  m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/.exec(v);
  if (!m) return null;
  const utc = !!m[7];
  const d = utc ? new Date(Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6])) : zoned(+m[1], +m[2], +m[3], +m[4], +m[5], +m[6], tz);
  return { allDay: false, t: d.getTime(), y: +m[1], mo: +m[2], d: +m[3], h: +m[4], mi: +m[5], s: +m[6], tz: utc ? null : tz || null };
}

function unescape(s) { return String(s || "").replace(/\\n/gi, "\n").replace(/\\([,;\\])/g, "$1"); }

export function parseIcs(text) {
  const lines = String(text).replace(/\r\n[ \t]/g, "").replace(/\n[ \t]/g, "").split(/\r?\n/);
  const out = []; let ev = null;
  for (const line of lines) {
    if (line === "BEGIN:VEVENT") { ev = { ex: [] }; continue; }
    if (line === "END:VEVENT") { if (ev) out.push(ev); ev = null; continue; }
    if (!ev) continue;
    const i = line.indexOf(":"); if (i < 0) continue;
    const head = line.slice(0, i).split(";"), name = head[0].toUpperCase(), value = line.slice(i + 1);
    const params = {}; head.slice(1).forEach((p) => { const k = p.indexOf("="); if (k > 0) params[p.slice(0, k).toUpperCase()] = p.slice(k + 1).replace(/^"|"$/g, ""); });
    if (name === "EXDATE") value.split(",").forEach((v) => { const w = when({ value: v.trim(), params }); if (w) ev.ex.push(w.t); });
    else ev[name] = { value, params };
  }
  return out;
}

const DAYS = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
const DAY_MS = 864e5;

// a wall-clock day (y, m, d) moved by n days / months, as plain calendar arithmetic
function plusDays(y, mo, d, n) { const x = new Date(Date.UTC(y, mo - 1, d + n)); return [x.getUTCFullYear(), x.getUTCMonth() + 1, x.getUTCDate()]; }

// every start of one event between t0 and t1 (DAILY / WEEKLY / MONTHLY repeats; others: first only).
// The repeat is stepped on the event's own wall clock (its TZID), each start then turned into the real
// instant with zoned(), so the hour holds across daylight saving and BYDAY means the weekday there.
function starts(ev, s, t0, t1) {
  const rr = ev.RRULE && Object.fromEntries(ev.RRULE.value.split(";").map((p) => p.split("=")));
  if (!rr) return s.t < t1 ? [s.t] : [];
  if (!["DAILY", "WEEKLY", "MONTHLY"].includes(rr.FREQ)) return s.t < t1 ? [s.t] : [];
  const step = Math.max(1, +rr.INTERVAL || 1), count = +rr.COUNT || 0;
  let until = Infinity;
  if (rr.UNTIL) {
    const u = when({ value: rr.UNTIL, params: {} });
    if (u) until = u.allDay ? (s.allDay ? u.t : zoned(u.y, u.mo, u.d, 23, 59, 59, s.tz).getTime()) // a date: all of that day
      : /Z$/.test(rr.UNTIL) ? u.t : zoned(u.y, u.mo, u.d, u.h, u.mi, u.s, s.tz).getTime();
  }
  const byday = rr.BYDAY ? rr.BYDAY.split(",").map((d) => DAYS[d.slice(-2)]).filter((d) => d != null) : null;
  const at = (y, mo, d) => (s.allDay ? Date.UTC(y, mo - 1, d) : s.tz ? zoned(y, mo, d, s.h, s.mi, s.s, s.tz).getTime() : Date.UTC(y, mo - 1, d, s.h, s.mi, s.s));
  const startDow = new Date(Date.UTC(s.y, s.mo - 1, s.d)).getUTCDay();
  // without COUNT the series can start far back: jump to just before the window instead of walking there
  let k0 = 0;
  if (!count) {
    const period = rr.FREQ === "DAILY" ? step * DAY_MS : rr.FREQ === "WEEKLY" ? step * 7 * DAY_MS : step * 28 * DAY_MS;
    k0 = Math.max(0, Math.floor((t0 - s.t) / period) - 2);
  }
  const out = []; let n = 0;
  for (let k = k0; k < k0 + 2000; k++) {
    const cands = [];
    if (rr.FREQ === "DAILY") cands.push(plusDays(s.y, s.mo, s.d, k * step));
    else if (rr.FREQ === "WEEKLY") {
      const wk = plusDays(s.y, s.mo, s.d, k * 7 * step - startDow); // that week's Sunday
      for (const dw of (byday || [startDow]).slice().sort((a, b) => a - b)) cands.push(plusDays(wk[0], wk[1], wk[2], dw));
    } else {
      const total = s.y * 12 + (s.mo - 1) + k * step, y = Math.floor(total / 12), mo = (total % 12) + 1;
      // a month without that day (the 31st in April) has no start that month
      if (new Date(Date.UTC(y, mo, 0)).getUTCDate() >= s.d) cands.push([y, mo, s.d]);
    }
    for (const [y, mo, d] of cands) {
      const t = at(y, mo, d);
      if (t < s.t) continue;
      if (t > until || (count && n >= count) || t >= t1) return out;
      n++;
      if (!ev.ex.includes(t)) out.push(t);
    }
  }
  return out;
}

export function expand(events, from, to, calendar) {
  const t0 = Date.parse(from + "T00:00:00Z") - DAY_MS, t1 = Date.parse(to + "T23:59:59Z") + DAY_MS, out = [];
  // single copies of a repeat that were moved or cancelled (RECURRENCE-ID = the start they replace):
  // the series leaves that start out, and the copy shows on its own unless it was cancelled
  const replaced = new Map();
  for (const ev of events) {
    if (!ev["RECURRENCE-ID"] || !ev.UID) continue;
    const r = when(ev["RECURRENCE-ID"]);
    if (!r) continue;
    if (!replaced.has(ev.UID.value)) replaced.set(ev.UID.value, new Set());
    replaced.get(ev.UID.value).add(r.t);
  }
  for (const ev of events) {
    if (ev.STATUS && /CANCELLED/i.test(ev.STATUS.value)) continue;
    const s = when(ev.DTSTART); if (!s) continue;
    const e = when(ev.DTEND), dur = e ? Math.max(0, e.t - s.t) : (s.allDay ? DAY_MS : 3600e3);
    const title = unescape(ev.SUMMARY && ev.SUMMARY.value) || "(no title)";
    const loc = unescape(ev.LOCATION && ev.LOCATION.value), desc = unescape(ev.DESCRIPTION && ev.DESCRIPTION.value);
    const link = /^https:\/\//.test(loc) ? loc : ((desc.match(/https:\/\/\S+/) || [])[0] || null);
    const isCopy = !!ev["RECURRENCE-ID"];
    const gone = !isCopy && ev.UID ? replaced.get(ev.UID.value) : null;
    const list = isCopy ? (s.t < t1 ? [s.t] : []) : starts(ev, s, t0, t1);
    for (const t of list) {
      if (t + dur < t0) continue;
      if (gone && gone.has(t)) continue;
      out.push({
        id: (ev.UID ? ev.UID.value : title) + "@" + t, title,
        start: s.allDay ? new Date(t).toISOString().slice(0, 10) : new Date(t).toISOString(),
        end: s.allDay ? new Date(t + dur).toISOString().slice(0, 10) : new Date(t + dur).toISOString(),
        allDay: s.allDay, link, calendar,
      });
    }
  }
  return out;
}
