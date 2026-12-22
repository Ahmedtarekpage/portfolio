// Client booking from free time (docs/time-booking-logic.md, section 3; owner, 2026-12-22).
//
// /time publishes Ahmed's essentials (sleep, prayers, food, fitness, free time, day off) into the shared
// document: desk_state.data.timePlan.ess = { v: 1, tz, from, days: { "YYYY-MM-DD": [[fromMin, toMin, kind], …] } },
// minutes local to tz, split at midnight. This file only READS it (never writes desk_state).
//
// A start is free when [start, start + dur] touches no essential, no meeting of any client and no lesson still
// waiting for an answer; it is on the half hour (Ahmed's clock), at least 12 h ahead, and inside the published days.
import { zonedToUtc, isZone } from "./meetings.js";

export const NOTICE_H = 12;
const DAY_MS = 86400000;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const KINDS = new Set(["sleep", "pray", "food", "fitness", "free", "off"]);
const nextDay = (d) => new Date(Date.parse(`${d}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10);
const hm = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const wall = (ms, tz) => new Intl.DateTimeFormat("sv-SE", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
  .format(new Date(ms)).replace(" ", "T");

/** the published essentials, checked; null when there are none (or they are not readable) */
export async function readEssentials(sql) {
  let ess = null;
  try {
    const [row] = await sql`SELECT data->'timePlan'->'ess' AS ess FROM desk_state WHERE id = 1`;
    ess = row ? row.ess : null;
    if (typeof ess === "string") ess = JSON.parse(ess);
  } catch { return null; }   // no desk_state table yet
  return cleanEssentials(ess);
}

export function cleanEssentials(ess) {
  if (!ess || typeof ess !== "object" || Number(ess.v) !== 1 || !isZone(ess.tz) || !ess.days || typeof ess.days !== "object") return null;
  const days = {};
  for (const d of Object.keys(ess.days).filter((k) => DAY_RE.test(k)).sort().slice(0, 62)) {
    const list = Array.isArray(ess.days[d]) ? ess.days[d] : null;
    if (!list) continue;
    days[d] = list.slice(0, 64).filter((w) => Array.isArray(w) && Number.isFinite(Number(w[0])) && Number.isFinite(Number(w[1])))
      .map((w) => [Math.max(0, Math.min(1440, Math.round(Number(w[0])))), Math.max(0, Math.min(1440, Math.round(Number(w[1])))), KINDS.has(w[2]) ? w[2] : "off"])
      .filter((w) => w[1] > w[0]);
  }
  if (!Object.keys(days).length) return null;
  return { tz: ess.tz, days };
}

/** [fromMs, toMs] of every essential, plus each published day's own [startMs, endMs] */
function windowsOf(ess) {
  const wins = [], spans = new Map();
  for (const d of Object.keys(ess.days)) {
    const start = zonedToUtc(`${d}T00:00`, ess.tz).getTime(), end = zonedToUtc(`${nextDay(d)}T00:00`, ess.tz).getTime();
    spans.set(d, [start, end]);
    const at = (m) => (m >= 1440 ? end : zonedToUtc(`${d}T${hm(m)}`, ess.tz).getTime());
    for (const [a, b] of ess.days[d]) wins.push([at(a), at(b)]);
  }
  return { wins, spans };
}

/** the lessons and the held times (requests still waiting) between two instants, as [fromMs, toMs] */
export async function takenBetween(sql, lo, hi) {
  const out = [];
  const ms = await sql`SELECT starts_at, duration_min FROM meetings
    WHERE starts_at < ${new Date(hi).toISOString()}::timestamptz
      AND starts_at + (duration_min * interval '1 minute') > ${new Date(lo).toISOString()}::timestamptz`;
  for (const m of ms) { const s = new Date(m.starts_at).getTime(); out.push([s, s + Number(m.duration_min) * 60000]); }
  // a lesson waiting for an answer holds its time: every time a pending request offers, or the time Ahmed offered back
  const rq = await sql`SELECT status, slots, counter, duration_min FROM portal_requests
    WHERE status IN ('pending', 'approving', 'countered', 'answering')`;
  for (const r of rq) {
    const counter = (r.status === "countered" || r.status === "answering") && r.counter && r.counter.starts_at;
    const dur = Number(counter && r.counter.duration_min) || Number(r.duration_min) || 60;
    const times = counter ? [r.counter.starts_at] : (Array.isArray(r.slots) ? r.slots : []).map((s) => s && s.starts_at);
    for (const t of times) {
      const s = new Date(t).getTime();
      if (Number.isFinite(s) && s < hi && s + dur * 60000 > lo) out.push([s, s + dur * 60000]);
    }
  }
  return out;
}

/**
 * The free starts for a lesson of dur minutes: { free: [ISO], until } or { free: [], unpublished: true }.
 * now: for tests.
 */
export async function freeStarts(sql, dur, now = Date.now()) {
  const ess = await readEssentials(sql);
  if (!ess) return { free: [], unpublished: true };
  const { wins, spans } = windowsOf(ess);
  const notice = now + NOTICE_H * 3600000;
  const lastDay = [...spans.keys()].pop();
  const until = spans.get(lastDay)[1];
  if (until <= notice) return { free: [], until: new Date(until).toISOString() };
  const busy = wins.concat(await takenBetween(sql, notice, until + DAY_MS));
  const free = [], seen = new Set();
  for (const [d, [, dayEnd]] of spans) {
    // the lesson must stay inside the published days: past midnight only if the next day is published too
    const limit = spans.has(nextDay(d)) ? spans.get(nextDay(d))[1] : dayEnd;
    for (let m = 0; m < 1440; m += 30) {
      const local = `${d}T${hm(m)}`;
      const s = zonedToUtc(local, ess.tz).getTime();
      if (wall(s, ess.tz) !== local) continue;   // a time that doesn't exist (the hour skipped by daylight saving)
      const e = s + dur * 60000;
      if (s < notice || e > limit || seen.has(s)) continue;
      if (busy.some(([a, b]) => a < e && s < b)) continue;
      seen.add(s); free.push(s);
    }
  }
  free.sort((a, b) => a - b);
  return { free: free.map((s) => new Date(s).toISOString()), until: new Date(until).toISOString() };
}

/** after a meeting is saved: another lesson already there with a lower id, overlapping it? (the race guard) */
export async function lostRace(sql, m) {
  const s = new Date(m.starts_at).toISOString();
  const [x] = await sql`SELECT id FROM meetings WHERE id < ${m.id}
    AND starts_at < ${s}::timestamptz + (${Number(m.duration_min)} * interval '1 minute')
    AND starts_at + (duration_min * interval '1 minute') > ${s}::timestamptz LIMIT 1`;
  return !!x;
}
