// Quarterly category progress engine.
//
// A quarter runs from start_date to end_date; each category has a weekly-hour
// target, so its total target for the quarter is weekly_hours * (number of
// weeks in the range). Tasks tagged with a category count toward it once
// marked done or half done, using their actual_hours (a half with none: half
// its planned hours), and only tasks dated inside the quarter count.
// categoryProgress() replays them in date order to build the cumulative-hours
// timeline used for the progress chart, plus today's expected-vs-actual pace.
// "Today" is the viewer's day (passed in), else the owner's day in Dubai —
// never the UTC day, which is still yesterday until 4 am there.

const DAY_MS = 86400000;

function toDate(d) {
  if (d instanceof Date) return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  return new Date(`${String(d).slice(0, 10)}T00:00:00Z`);
}

function iso(d) {
  return d.toISOString().slice(0, 10);
}

function daysBetween(a, b) {
  return Math.round((b - a) / DAY_MS);
}

/** The day in the owner's zone, "YYYY-MM-DD". */
export function ownerToday(now = new Date()) {
  return now.toLocaleDateString("en-CA", { timeZone: "Asia/Dubai" });
}

/** The hours a task counts for: done -> actual (else planned); half -> actual (else half the planned); else 0. */
export function countedHours(t) {
  if (!t.done && !t.half) return 0;
  if (t.actual_hours != null && t.actual_hours !== "") return Number(t.actual_hours) || 0;
  if (t.planned_hours == null) return 0;
  return Number(t.planned_hours) * (t.done ? 1 : 0.5) || 0;
}

/** tasks: rows already filtered to this category, each { task_date, done, half, actual_hours, planned_hours }.
 *  antiPerfectionist: when true, the target (and pace expectation) count only
 *  75% of the full weekly x weeks hours — "good enough" instead of 100%. */
export function categoryProgress(category, tasks, quarterStart, quarterEnd, antiPerfectionist, now = ownerToday()) {
  const start = toDate(quarterStart);
  const end = toDate(quarterEnd);
  const today = toDate(now instanceof Date ? ownerToday(now) : now);
  const factor = antiPerfectionist ? 0.75 : 1;

  const weeks = (daysBetween(start, end) + 1) / 7;
  const target = Number(category.weekly_hours) * weeks * factor;

  // only the quarter's own days count, whatever the caller handed in
  const done = tasks
    .map((t) => ({ date: toDate(t.task_date), hours: countedHours(t) }))
    .filter((t) => t.hours > 0 && t.date >= start && t.date <= end)
    .sort((a, b) => a.date - b.date);

  let running = 0;
  const timeline = done.map((t) => {
    running += t.hours;
    return { date: iso(t.date), cumulative: running };
  });
  const actual = running;

  const elapsedWeeks = Math.min(Math.max(daysBetween(start, today) + 1, 0), daysBetween(start, end) + 1) / 7;
  const expectedToDate = Number(category.weekly_hours) * Math.max(elapsedWeeks, 0) * factor;

  let pace = "on-track";
  if (today < start) pace = "not-started";
  else if (actual + 1e-9 < expectedToDate - Number(category.weekly_hours) * 0.5) pace = "behind";
  else if (actual > expectedToDate + Number(category.weekly_hours) * 0.5) pace = "ahead";

  return {
    target,
    actual,
    remaining: Math.max(target - actual, 0),
    expectedToDate,
    pace,
    timeline,
  };
}
