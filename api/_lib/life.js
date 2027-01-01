// The year plan behind /goals (owner, 2026-12-30): categories of a year → big year goals → quarter goals (the
// quarters of /time) → habits ticked each day. Served by api/goals.js?life=… (no function of its own: the site is
// at Vercel's 12-function limit). Tables in db.js (life_cats, year_goals, year_measures, habits, habit_log).
//   GET    ?life=year&year=2027         -> { year, cats, year_goals, habits, logs, measures, quarter_goals, quarters, quarter_cats }
//   POST   ?life=cat|ygoal|habit         -> create (body = the fields)          -> { row }
//   PATCH  ?life=cat|ygoal|habit&id=N    -> change the fields sent               -> { row }
//   DELETE ?life=cat|ygoal|habit&id=N
//   POST   ?life=tick    { habit_id, day, count?, value? } -> sets that day's count/value; the change in what it adds
//          goes into its goal (and that goal's history)  -> { log, goal_id, delta }
//   POST   ?life=measure { year_goal_id, day, value }  (value null = remove the reading)
//   PATCH  ?life=link    { goal_id, year_goal_id|null } -> put a quarter goal under a year goal (or take it out)
//   POST   ?life=seed    { year, cats: [{name, icon, color, shape, goals:[…], habits:[…]}] } -> adds what is missing
//          (by name / title), never changes or removes what is there -> { added: {cats, goals, habits} }
//   POST   ?life=cycles  { quarters: [{name, start_date, end_date, cats: [{name, weekly_hours, track, goals: [{title,
//          target, unit, year_goal_id}]}]}] } -> makes Time's quarters from the cycles (two of 3 weeks per 6-week
//          cycle); a quarter whose dates touch one already there is skipped -> { added, skipped }
import { cleanText, cleanNumber } from "./util.js";

const PRAYERS = new Set(["fajr", "dhuhr", "asr", "maghrib", "isha"]);
const SHAPES = new Set(["orb", "cube", "gem", "capsule", "jar", "star"]);
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ""));
const isHM = (s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(s || ""));
const COLOR = /^#[0-9a-f]{6}$/i;
const oneOf = (v, set, dflt) => (set.has(v) ? v : dflt);

class Bad extends Error {}
const bad = (m) => { throw new Bad(m); };

function text(v, max, name, required) {
  const t = cleanText(v, max);
  if (t === false) bad(name + " must be text");
  if (required && !t) bad(name + " is required");
  return t;
}
function num(v, name, min = -1e12, max = 1e12) {
  const n = cleanNumber(v, min, max);
  if (Number.isNaN(n)) bad(name + " must be a number");
  return n;
}
function int(v, name, min, max) {
  const n = num(v, name, min, max);
  if (n !== null && !Number.isInteger(n)) bad(name + " must be a whole number");
  return n;
}
function date(v, name) {
  if (v === undefined || v === null || v === "") return null;
  if (!isDate(v)) bad(name + " must be YYYY-MM-DD");
  return v;
}

// the fields of each kind, cleaned; only keys present in the body are returned (so a PATCH changes only those)
function catFields(b) {
  const o = {};
  if ("name" in b) o.name = text(b.name, 80, "name", true);
  if ("icon" in b) o.icon = text(b.icon, 16, "icon");
  if ("color" in b) o.color = COLOR.test(String(b.color || "")) ? b.color : null;
  if ("shape" in b) o.shape = SHAPES.has(b.shape) ? b.shape : null;
  return o;
}
function ygoalFields(b) {
  const o = {};
  if ("title" in b) o.title = text(b.title, 200, "title", true);
  if ("kind" in b) o.kind = b.kind === "measure" ? "measure" : "sum";
  if ("start_value" in b) o.start_value = num(b.start_value, "start_value");
  if ("target" in b) o.target = num(b.target, "target");
  if ("unit" in b) o.unit = text(b.unit, 40, "unit");
  if ("deadline" in b) o.deadline = date(b.deadline, "deadline");
  if ("predict" in b) o.predict = oneOf(b.predict, new Set(["trend", "rate", "formula"]), "trend");
  if ("rate" in b) o.rate = num(b.rate, "rate");
  if ("formula" in b) o.formula = text(b.formula, 200, "formula");
  if ("vars" in b) {
    const v = b.vars && typeof b.vars === "object" && !Array.isArray(b.vars) ? b.vars : {};
    const out = {};
    for (const [k, x] of Object.entries(v).slice(0, 12)) {
      if (!/^[a-zA-Z_][a-zA-Z0-9_]{0,23}$/.test(k)) bad("a variable name must be letters, digits or _");
      const n = num(x, "variable " + k);
      if (n !== null) out[k] = n;
    }
    o.vars = out;
  }
  if ("icon" in b) o.icon = text(b.icon, 16, "icon");
  return o;
}
function habitFields(b) {
  const o = {};
  if ("name" in b) o.name = text(b.name, 120, "name", true);
  if ("icon" in b) o.icon = text(b.icon, 16, "icon");
  if ("year_goal_id" in b) o.year_goal_id = int(b.year_goal_id, "year_goal_id", 1, 2e9);
  if ("goal_id" in b) o.goal_id = int(b.goal_id, "goal_id", 1, 2e9);
  if ("timing" in b) o.timing = oneOf(b.timing, new Set(["prayer", "fixed", "each_prayer", "any"]), "any");
  if ("prayer" in b) o.prayer = PRAYERS.has(b.prayer) ? b.prayer : null;
  if ("rel" in b) o.rel = b.rel === "before" ? "before" : "after";
  if ("offset_min" in b) o.offset_min = int(b.offset_min, "offset_min", 0, 600);
  if ("duration_min" in b) o.duration_min = int(b.duration_min, "duration_min", 0, 720);
  if ("at_time" in b) { if (b.at_time && !isHM(b.at_time)) bad("at_time must be HH:MM"); o.at_time = b.at_time || null; }
  if ("freq" in b) o.freq = oneOf(b.freq, new Set(["daily", "days", "per_week"]), "daily");
  if ("days" in b) {
    const d = Array.isArray(b.days) ? [...new Set(b.days.map(Number))].filter((x) => Number.isInteger(x) && x >= 0 && x <= 6).sort() : [];
    o.days = d.length ? d : null;
  }
  if ("per_week" in b) o.per_week = int(b.per_week, "per_week", 1, 50);
  if ("per_day" in b) o.per_day = int(b.per_day, "per_day", 1, 50) || 1;
  if ("input" in b) o.input = b.input === "value" ? "value" : "tick";
  if ("value_unit" in b) o.value_unit = text(b.value_unit, 40, "value_unit");
  if ("value_target" in b) o.value_target = num(b.value_target, "value_target", 0);
  if ("until_goal_id" in b) o.until_goal_id = int(b.until_goal_id, "until_goal_id", 1, 2e9);
  if ("follow_habit_id" in b) o.follow_habit_id = int(b.follow_habit_id, "follow_habit_id", 1, 2e9);
  if ("follow_days" in b) o.follow_days = int(b.follow_days, "follow_days", 1, 60);
  if ("target_from" in b) o.target_from = b.target_from === "quarter_hours" ? "quarter_hours" : null;
  if ("counts" in b) o.counts = b.counts === "day" ? "day" : "each";
  if ("amount" in b) { const a = num(b.amount, "amount", 0); o.amount = a === null ? 1 : a; }
  if ("active_from" in b) o.active_from = date(b.active_from, "active_from");
  if ("active_to" in b) o.active_to = date(b.active_to, "active_to");
  if ("rest_pause" in b) o.rest_pause = !!b.rest_pause;
  return o;
}
const FIELDS = { cat: catFields, ygoal: ygoalFields, habit: habitFields };
const TABLE = { cat: "life_cats", ygoal: "year_goals", habit: "habits" };

// What one day of a habit adds to its goal. A tick habit adds amount per tick ('each') or amount once the day's
// ticks reach per_day ('day'); a number habit adds value × amount ('each') or amount once value reaches its target.
export function contribution(h, count, value) {
  const amount = Number(h.amount ?? 1);
  if (h.input === "value") {
    const v = Number(value) || 0;
    if (h.counts === "day") return h.value_target != null && v >= Number(h.value_target) ? amount : 0;
    return v * amount;
  }
  const c = Number(count) || 0;
  if (h.counts === "day") return c >= Number(h.per_day || 1) ? amount : 0;
  return c * amount;
}

// what one logged day really added: kept with the tick (added) since 2027-01-01; older rows from the habit as it is
const addedOf = (h, l) => (l.added != null ? Number(l.added) : contribution(h, l.count, l.value));

// Before a habit changes or goes, its older ticks (from before `added` was kept) get what they added written down,
// and where a direct tick went, so the change can't rewrite the past (2027-01-01 audit).
async function freezeLogs(sql, h) {
  const rows = await sql`SELECT day::text AS day, count, value, goal_id FROM habit_log WHERE habit_id = ${h.id} AND (added IS NULL OR (goal_id IS NULL AND ygoal_id IS NULL))`;
  if (!rows.length) return;
  const days = rows.map((r) => r.day.slice(0, 10)), adds = rows.map((r) => contribution(h, r.count, r.value));
  await sql.query(`UPDATE habit_log l SET added = COALESCE(l.added, u.a), ygoal_id = CASE WHEN l.goal_id IS NULL THEN COALESCE(l.ygoal_id, $4::int) ELSE l.ygoal_id END
    FROM unnest($2::date[], $3::numeric[]) AS u(d, a) WHERE l.habit_id = $1 AND l.day = u.d`, [h.id, days, adds, h.year_goal_id || null]);
}

// insert or update with only the given columns, through the tagged template (values are always parameters)
async function upsertRow(sql, table, id, fields, extra) {
  const all = { ...fields, ...extra };
  const keys = Object.keys(all);
  if (!keys.length && id) return (await sql.query(`SELECT * FROM ${table} WHERE id = $1`, [id]))[0];
  const vals = keys.map((k) => (k === "vars" ? JSON.stringify(all[k]) : all[k]));
  if (id) {
    const set = keys.map((k, i) => `${k} = $${i + 1}${k === "vars" ? "::jsonb" : k === "days" ? "::int[]" : ""}`).join(", ");
    return (await sql.query(`UPDATE ${table} SET ${set} WHERE id = $${keys.length + 1} RETURNING *`, [...vals, id]))[0];
  }
  const ph = keys.map((k, i) => `$${i + 1}${k === "vars" ? "::jsonb" : k === "days" ? "::int[]" : ""}`).join(", ");
  return (await sql.query(`INSERT INTO ${table} (${keys.join(", ")}) VALUES (${ph}) RETURNING *`, vals))[0];
}

async function logGoal(sql, goalId, day) {
  await sql`INSERT INTO goal_log (goal_id, day, current, target)
    SELECT id, ${day}::date, current, target FROM goals WHERE id = ${goalId}
    ON CONFLICT (goal_id, day) DO UPDATE SET current = EXCLUDED.current, target = EXCLUDED.target`;
}

// the quarter goal a habit's day goes into: its own goal, else the first goal under its year goal whose quarter
// holds that day, else none (the year goal counts it itself)
async function goalFor(sql, h, day) {
  // (2027-01-01 audit) its own quarter goal only for a day inside that quarter; after it, like any other day
  if (h.goal_id) {
    const [own] = await sql`SELECT g.id FROM goals g JOIN quarter_categories c ON c.id = g.category_id JOIN quarters q ON q.id = c.quarter_id
      WHERE g.id = ${h.goal_id} AND ${day}::date BETWEEN q.start_date AND q.end_date`;
    if (own) return own.id;
  }
  if (!h.year_goal_id) return null;
  const [g] = await sql`SELECT g.id FROM goals g JOIN quarter_categories c ON c.id = g.category_id JOIN quarters q ON q.id = c.quarter_id
    WHERE g.year_goal_id = ${h.year_goal_id} AND ${day}::date BETWEEN q.start_date AND q.end_date
    ORDER BY g.position, g.id LIMIT 1`;
  return g ? g.id : null;
}

async function getYear(sql, year) {
  const from = `${year}-01-01`, to = `${year}-12-31`;
  const cats = await sql`SELECT * FROM life_cats WHERE year = ${year} ORDER BY position, id`;
  const catIds = cats.map((c) => c.id);
  const ygoals = catIds.length ? await sql`SELECT * FROM year_goals WHERE cat_id = ANY(${catIds}) ORDER BY position, id` : [];
  const habits = catIds.length ? await sql`SELECT * FROM habits WHERE cat_id = ANY(${catIds}) ORDER BY position, id` : [];
  const hIds = habits.map((h) => h.id), yIds = ygoals.map((g) => g.id);
  const logs = hIds.length
    ? await sql`SELECT habit_id, day::text AS day, count, value, goal_id, added, ygoal_id FROM habit_log WHERE habit_id = ANY(${hIds}) AND day BETWEEN ${from}::date AND ${to}::date ORDER BY day`
    : [];
  const measures = yIds.length
    ? await sql`SELECT year_goal_id, day::text AS day, value FROM year_measures WHERE year_goal_id = ANY(${yIds}) ORDER BY day`
    : [];
  // every quarter goal of a quarter that touches the year: what can be put under a year goal
  const quarterGoals = await sql`SELECT g.id, g.title, g.current, g.target, g.unit, g.year_goal_id, c.name AS category, q.id AS quarter_id,
      q.name AS quarter, q.start_date::text AS start_date, q.end_date::text AS end_date
    FROM goals g JOIN quarter_categories c ON c.id = g.category_id JOIN quarters q ON q.id = c.quarter_id
    WHERE q.end_date >= ${from}::date AND q.start_date <= ${to}::date ORDER BY q.start_date, c.position NULLS LAST, g.position, g.id`;
  // a sum goal: its quarter goals' values + what habits added straight to it
  const byH = new Map(habits.map((h) => [h.id, h]));
  const direct = new Map();
  for (const l of logs) {
    if (l.goal_id) continue;
    const h = byH.get(l.habit_id), yg = l.ygoal_id || (h && h.year_goal_id);
    if (!h || !yg) continue;
    direct.set(yg, (direct.get(yg) || 0) + addedOf(h, l));
  }
  const year_goals = ygoals.map((g) => {
    const linked = quarterGoals.filter((q) => q.year_goal_id === g.id);
    let current;
    if (g.kind === "measure") {
      const m = measures.filter((x) => x.year_goal_id === g.id);
      current = m.length ? Number(m[m.length - 1].value) : g.start_value == null ? null : Number(g.start_value);
    } else {
      current = linked.reduce((s, q) => s + Number(q.current || 0), 0) + (direct.get(g.id) || 0) + Number(g.kept || 0);
    }
    return { ...g, current, linked_ids: linked.map((q) => q.id) };
  });
  const quarters = await sql`SELECT id, name, start_date::text AS start_date, end_date::text AS end_date FROM quarters
    WHERE end_date >= ${from}::date AND start_date <= ${to}::date ORDER BY start_date`;
  const qIds = quarters.map((q) => q.id);
  const quarterCats = qIds.length ? await sql`SELECT id, quarter_id, name, weekly_hours, track FROM quarter_categories WHERE quarter_id = ANY(${qIds})` : [];
  return { year, cats, year_goals, habits, logs, measures, quarter_goals: quarterGoals, quarters, quarter_cats: quarterCats };
}

async function tick(sql, b) {
  const hid = int(b.habit_id, "habit_id", 1, 2e9);
  if (!hid) bad("habit_id is required");
  const day = date(b.day, "day");
  if (!day) bad("day is required");
  const [h] = await sql`SELECT * FROM habits WHERE id = ${hid}`;
  if (!h) bad("That habit does not exist");
  const count = int(b.count ?? 0, "count", 0, 500) ?? 0;
  // a tick habit with every prayer keeps which dots are on (a bit each) in value, so any one can be ticked alone
  const value = h.input === "value" ? num(b.value, "value", 0) : h.timing === "each_prayer" && b.value != null ? int(b.value, "value", 0, 2 ** 30) : null;
  const [old] = await sql`SELECT count, value, goal_id, added, ygoal_id FROM habit_log WHERE habit_id = ${hid} AND day = ${day}::date`;
  const goalId = old ? old.goal_id : await goalFor(sql, h, day);
  // (2027-01-01 audit) the change is measured against what this day really added before, not the habit's settings today
  const added = contribution(h, count, value);
  const delta = added - (old ? addedOf(h, old) : 0);
  const ygoal = goalId ? null : old && old.ygoal_id ? old.ygoal_id : h.year_goal_id || null;
  const [log] = await sql`INSERT INTO habit_log (habit_id, day, count, value, goal_id, added, ygoal_id) VALUES (${hid}, ${day}::date, ${count}, ${value}, ${goalId}, ${added}, ${ygoal})
    ON CONFLICT (habit_id, day) DO UPDATE SET count = EXCLUDED.count, value = EXCLUDED.value, added = EXCLUDED.added, ygoal_id = EXCLUDED.ygoal_id
    RETURNING habit_id, day::text AS day, count, value, goal_id, added, ygoal_id`;
  if (goalId && delta) {
    await sql`UPDATE goals SET current = current + ${delta} WHERE id = ${goalId}`;
    await logGoal(sql, goalId, day);
  }
  return { log, goal_id: goalId, delta };
}

// Adds a starting plan: a category, goal or habit whose name is already there is left as it is.
async function seed(sql, b) {
  const year = int(b.year, "year", 2000, 2100);
  if (!year) bad("year is required");
  const list = Array.isArray(b.cats) ? b.cats.slice(0, 30) : [];
  const added = { cats: 0, goals: 0, habits: 0 };
  const key = (s) => String(s || "").replace(/[^\p{L}\p{N}]+/gu, " ").trim().toLowerCase();
  const have = await sql`SELECT * FROM life_cats WHERE year = ${year}`;
  let pos = have.reduce((m, c) => Math.max(m, c.position), -1) + 1;
  const qGoals = await sql`SELECT g.id, g.title, g.year_goal_id FROM goals g JOIN quarter_categories c ON c.id = g.category_id JOIN quarters q ON q.id = c.quarter_id
    WHERE q.end_date >= ${year + "-01-01"}::date AND q.start_date <= ${year + "-12-31"}::date`;
  for (const c of list) {
    const cf = catFields(c);
    let cat = have.find((x) => key(x.name) === key(cf.name));
    if (!cat) { cat = await upsertRow(sql, "life_cats", null, cf, { year, position: pos++ }); added.cats++; }
    const goals = await sql`SELECT * FROM year_goals WHERE cat_id = ${cat.id}`;
    const ids = {};
    for (const [i, g] of (Array.isArray(c.goals) ? c.goals.slice(0, 20) : []).entries()) {
      const gf = ygoalFields(g);
      let row = goals.find((x) => key(x.title) === key(gf.title));
      if (!row) { row = await upsertRow(sql, "year_goals", null, gf, { cat_id: cat.id, position: i }); added.goals++; }
      ids[g.ref || i] = row.id;
      // the quarter goals named for it (by title) go under it, when they are not under another one yet
      for (const t of Array.isArray(g.quarter_titles) ? g.quarter_titles : []) {
        for (const q of qGoals) if (!q.year_goal_id && key(q.title) === key(t)) {
          await sql`UPDATE goals SET year_goal_id = ${row.id} WHERE id = ${q.id} AND year_goal_id IS NULL`;
          q.year_goal_id = row.id;
        }
      }
    }
    const habits = await sql`SELECT id, name FROM habits WHERE cat_id = ${cat.id}`;
    const hIds = new Map(habits.map((x) => [key(x.name), x.id]));
    for (const [i, h] of (Array.isArray(c.habits) ? c.habits.slice(0, 30) : []).entries()) {
      const hf = habitFields({ ...h, year_goal_id: undefined, until_goal_id: undefined, follow_habit_id: undefined });
      delete hf.year_goal_id; delete hf.until_goal_id; delete hf.follow_habit_id;
      if (hIds.has(key(hf.name))) continue;
      const yg = h.goal_ref != null ? ids[h.goal_ref] ?? null : null;
      const until = h.until_ref != null ? ids[h.until_ref] ?? null : null;
      const follow = h.follow_ref != null ? hIds.get(key(h.follow_ref)) ?? null : null;
      const row = await upsertRow(sql, "habits", null, hf, { cat_id: cat.id, year_goal_id: yg, until_goal_id: until, follow_habit_id: follow, position: i });
      hIds.set(key(hf.name), row.id);
      added.habits++;
    }
  }
  return { added };
}

// Time's quarters from the plan's cycles. Only adds: a quarter that overlaps one already there is left out.
async function cycles(sql, b) {
  const list = Array.isArray(b.quarters) ? b.quarters.slice(0, 24) : [];
  const have = await sql`SELECT start_date::text AS s, end_date::text AS e FROM quarters`;
  const ygs = new Set((await sql`SELECT id FROM year_goals`).map((r) => r.id));
  let added = 0, skipped = 0;
  for (const q of list) {
    const name = text(q.name, 120, "name", true), a = date(q.start_date, "start_date"), e = date(q.end_date, "end_date");
    if (!a || !e || e < a) bad("A quarter needs a start and an end");
    if (have.some((h) => h.s.slice(0, 10) <= e && h.e.slice(0, 10) >= a)) { skipped++; continue; }
    const [row] = await sql`INSERT INTO quarters (name, start_date, end_date) VALUES (${name}, ${a}::date, ${e}::date) RETURNING id`;
    have.push({ s: a, e });
    let gpos = 0;
    for (const [i, c] of (Array.isArray(q.cats) ? q.cats.slice(0, 15) : []).entries()) {
      const cn = text(c.name, 120, "category", true);
      const wk = num(c.weekly_hours, "weekly_hours", 0, 168);
      const track = ["biz", "brand", "job", "learn"].includes(c.track) ? c.track : null;
      const [cat] = await sql`INSERT INTO quarter_categories (quarter_id, name, weekly_hours, position, track)
        VALUES (${row.id}, ${cn}, ${wk || null}, ${i}, ${track}) RETURNING id`;
      for (const g of Array.isArray(c.goals) ? c.goals.slice(0, 30) : []) {
        const t = text(g.title, 300, "title", true), target = num(g.target, "target", 0) || 1;
        const yg = int(g.year_goal_id, "year_goal_id", 1, 2e9);
        await sql`INSERT INTO goals (category_id, title, target, unit, position, year_goal_id)
          VALUES (${cat.id}, ${t}, ${target}, ${text(g.unit, 40, "unit")}, ${gpos++}, ${yg && ygs.has(yg) ? yg : null})`;
      }
    }
    added++;
  }
  return { added, skipped };
}

export async function handleLife(sql, req) {
  const kind = String(req.query.life || "");
  const b = req.body || {};
  try {
    if (req.method === "GET" && kind === "year") {
      const year = int(req.query.year, "year", 2000, 2100);
      if (!year) bad("year is required");
      return [200, await getYear(sql, year)];
    }
    if (req.method === "POST" && kind === "tick") return [200, await tick(sql, b)];
    if (req.method === "POST" && kind === "seed") return [200, await seed(sql, b)];
    if (req.method === "POST" && kind === "cycles") return [200, await cycles(sql, b)];
    if (req.method === "POST" && kind === "measure") {
      const gid = int(b.year_goal_id, "year_goal_id", 1, 2e9);
      const day = date(b.day, "day");
      if (!gid || !day) bad("year_goal_id and day are required");
      const [g] = await sql`SELECT id FROM year_goals WHERE id = ${gid}`;
      if (!g) bad("That goal does not exist");
      const value = num(b.value, "value");
      if (value === null) await sql`DELETE FROM year_measures WHERE year_goal_id = ${gid} AND day = ${day}::date`;
      else await sql`INSERT INTO year_measures (year_goal_id, day, value) VALUES (${gid}, ${day}::date, ${value})
        ON CONFLICT (year_goal_id, day) DO UPDATE SET value = EXCLUDED.value`;
      return [200, { ok: true }];
    }
    if (req.method === "PATCH" && kind === "link") {
      const gid = int(b.goal_id, "goal_id", 1, 2e9);
      if (!gid) bad("goal_id is required");
      const yg = int(b.year_goal_id, "year_goal_id", 1, 2e9);
      if (yg) { const [x] = await sql`SELECT id FROM year_goals WHERE id = ${yg}`; if (!x) bad("That year goal does not exist"); }
      const [row] = await sql`UPDATE goals SET year_goal_id = ${yg} WHERE id = ${gid} RETURNING id, year_goal_id`;
      if (!row) return [404, { error: "Goal not found" }];
      return [200, { goal: row }];
    }
    if (req.method === "PATCH" && kind === "order") {
      const table = TABLE[b.of];
      const ids = Array.isArray(b.ids) ? b.ids.map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 200) : [];
      if (!table || !ids.length) bad("of and ids are required");
      await sql.query(`UPDATE ${table} t SET position = (u.ord - 1)::int FROM unnest($1::int[]) WITH ORDINALITY AS u(id, ord) WHERE t.id = u.id`, [ids]);
      return [200, { ok: true }];
    }
    const table = TABLE[kind];
    if (!table) bad("Unknown request");
    const id = req.query.id ? int(req.query.id, "id", 1, 2e9) : null;
    if (req.method === "DELETE") {
      if (!id) bad("id is required");
      if (kind === "habit") {
        // (2027-01-01 audit) what it added straight to a year goal stays there (quarter goals already keep theirs)
        const [h] = await sql`SELECT * FROM habits WHERE id = ${id}`;
        if (h) {
          await freezeLogs(sql, h);
          await sql`UPDATE year_goals g SET kept = g.kept + s.a FROM (SELECT ygoal_id, SUM(added) AS a FROM habit_log
            WHERE habit_id = ${id} AND goal_id IS NULL AND ygoal_id IS NOT NULL GROUP BY ygoal_id) s WHERE g.id = s.ygoal_id`;
        }
      }
      await sql.query(`DELETE FROM ${table} WHERE id = $1`, [id]);
      return [200, { ok: true }];
    }
    const f = FIELDS[kind](b);
    // the row a new one belongs to must exist
    const extra = {};
    if (req.method === "POST") {
      if (kind === "cat") {
        const year = int(b.year, "year", 2000, 2100);
        if (!year || !f.name) bad("year and name are required");
        extra.year = year;
        extra.position = (await sql`SELECT COALESCE(MAX(position), -1) + 1 AS p FROM life_cats WHERE year = ${year}`)[0].p;
      } else {
        const cid = int(b.cat_id, "cat_id", 1, 2e9);
        const [c] = cid ? await sql`SELECT id FROM life_cats WHERE id = ${cid}` : [];
        if (!c) bad("That category does not exist");
        if (kind === "ygoal" && !f.title) bad("title is required");
        if (kind === "habit" && !f.name) bad("name is required");
        extra.cat_id = cid;
        extra.position = (await sql.query(`SELECT COALESCE(MAX(position), -1) + 1 AS p FROM ${table} WHERE cat_id = $1`, [cid]))[0].p;
      }
    } else if (req.method === "PATCH") {
      if (!id) bad("id is required");
      if (kind !== "cat" && b.cat_id !== undefined) {
        const cid = int(b.cat_id, "cat_id", 1, 2e9);
        const [c] = cid ? await sql`SELECT id FROM life_cats WHERE id = ${cid}` : [];
        if (!c) bad("That category does not exist");
        extra.cat_id = cid;
      }
    } else return [405, { error: "Method not allowed" }];
    if (kind === "habit") {
      if (f.year_goal_id) { const [x] = await sql`SELECT id FROM year_goals WHERE id = ${f.year_goal_id}`; if (!x) bad("That year goal does not exist"); }
      if (f.goal_id) { const [x] = await sql`SELECT id FROM goals WHERE id = ${f.goal_id}`; if (!x) bad("That quarter goal does not exist"); }
      if (f.until_goal_id) { const [x] = await sql`SELECT id FROM year_goals WHERE id = ${f.until_goal_id}`; if (!x) bad("That year goal does not exist"); }
      if (f.follow_habit_id) { const [x] = await sql`SELECT id FROM habits WHERE id = ${f.follow_habit_id}`; if (!x || x.id === id) bad("Pick another habit to follow"); }
    }
    if (kind === "habit" && req.method === "PATCH") { const [h0] = await sql`SELECT * FROM habits WHERE id = ${id}`; if (h0) await freezeLogs(sql, h0); }
    const row = await upsertRow(sql, table, id, f, extra);
    if (!row) return [404, { error: "Not found" }];
    return [req.method === "POST" ? 201 : 200, { row }];
  } catch (e) {
    if (e instanceof Bad) return [400, { error: e.message }];
    throw e;
  }
}
