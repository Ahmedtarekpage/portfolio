// Quarterly goals: a date range + per-category weekly-hour targets.
//   GET    /api/quarters          -> [{id, name, start_date, end_date}], newest first
//   GET    /api/quarters?id=N[&today=YYYY-MM-DD] -> quarter + categories (each with computed progress, its goals,
//          goal_count and task_count: what deleting it would take with it / untag). today = the viewer's day for
//          the pace; without it, the day in Dubai. Progress counts only tasks dated inside the quarter.
//   POST   /api/quarters          -> { name, start_date, end_date, anti_perfectionist?, categories: [{name, weekly_hours, track?}, ...] }
//   PATCH  /api/quarters?id=N     -> { name?, start_date?, end_date?, anti_perfectionist?, categories?: [{id?, name, weekly_hours, track?}, ...],
//                                     deleted_ids?: [id, ...] }
//          categories are added (no id) or updated (id); a category is deleted ONLY when its id is in deleted_ids
//          (and it belongs to this quarter) — one simply left out of the list is kept as it is
//          track is one of biz | brand | job | learn (the plan's four tracks) or null
//          week_cats is a list of My week category keys (product, learn, job …) whose ticked blocks are the
//          category's Logged hours, or null = guess from the name (the page does the counting; omit to keep it)
//          plan_phase is 1-4 (which phase's hours a day the quarter runs on) or null = follow the plan
//          weekend is the quarter's days off, [0-6] (0 = Sunday), or null = the plan's weekend
//   PATCH  /api/quarters?reorder_categories=1 -> { ids: [id, ...] }: persist new drag order
//   POST   /api/quarters?copy_categories=1 -> { to_quarter_id, category_ids, keep_progress?, log_date? }
//          copy categories and their goals into another quarter -> { categories_added, categories_merged, goals_added }
//   DELETE /api/quarters?id=N     -> delete quarter (cascades categories; tasks keep their row, category_id -> NULL)
import { db } from "./_lib/db.js";
import { withErrors, json, requireAuth, cleanText } from "./_lib/util.js";
import { categoryProgress, ownerToday } from "./_lib/quarter.js";

// the quarter's days off: null (follow the plan), or a list of 0-6 (0 = Sunday), sorted and unique; false = invalid
const weekendOf = v => {
  if (v === null || v === undefined || v === "") return null;
  if (!Array.isArray(v) || v.length > 7 || v.some(d => !Number.isInteger(d) || d < 0 || d > 6)) return false;
  return [...new Set(v)].sort((a, b) => a - b);
};

function isDate(s) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(s || ""));
}

const TRACKS = new Set(["biz", "brand", "job", "learn"]);
// 1-4, or null when absent/empty/0; anything else is a 400
function phaseOf(v) {
  if (v === undefined || v === null || v === "" || Number(v) === 0) return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= 4 ? n : NaN;
}
const trackOf = (c) => (TRACKS.has(c.track) ? c.track : null);
// the My week categories a quarter category counts: a short list of short keys, or null (guess from the name)
const weekCatsOf = (c) => {
  if (!Array.isArray(c.week_cats)) return null;
  const keys = [...new Set(c.week_cats.filter((k) => typeof k === "string" && /^[a-zA-Z][a-zA-Z0-9_-]{0,23}$/.test(k)))].slice(0, 12);
  return keys.length ? keys : null;
};

const NAME_MAX = 120;
// a list of category rows from the client: false when a name is not text
function readCategories(categories) {
  const list = Array.isArray(categories) ? categories : [];
  const out = [];
  for (const c of list) {
    if (!c || typeof c !== "object") continue;
    const name = cleanText(c.name, NAME_MAX);
    if (name === false) return false;
    if (!name) continue;
    out.push({ ...c, name });
  }
  return out;
}

async function saveCategories(sql, quarterId, categories, deletedIds = []) {
  // weekly_hours is optional — a category can be goals-only, with no hour target
  const gone = new Set(deletedIds);
  // Deleting takes the category's goals and their history with it, so it happens only on an explicit
  // deleted_ids, and only to this quarter's own categories. One left out of the list is not touched.
  if (gone.size) await sql`DELETE FROM quarter_categories WHERE id = ANY(${[...gone]}::int[]) AND quarter_id = ${quarterId}`;
  const wanted = categories.filter((c) => !(c.id && gone.has(Number(c.id))));
  const existing = await sql`SELECT id FROM quarter_categories WHERE quarter_id = ${quarterId}`;
  const existingIds = new Set(existing.map((r) => r.id));

  for (let i = 0; i < wanted.length; i++) {
    const c = wanted[i];
    const weeklyHours = c.weekly_hours != null && c.weekly_hours !== "" && Number(c.weekly_hours) > 0 && Number.isFinite(Number(c.weekly_hours))
      ? Number(c.weekly_hours) : null;
    if (c.id && existingIds.has(Number(c.id))) {
      await sql`UPDATE quarter_categories SET name = ${c.name}, weekly_hours = ${weeklyHours},
        position = ${i}, track = ${trackOf(c)},
        week_cats = CASE WHEN ${c.week_cats !== undefined} THEN ${weekCatsOf(c)}::text[] ELSE week_cats END
        WHERE id = ${Number(c.id)}`;
    } else {
      await sql`INSERT INTO quarter_categories (quarter_id, name, weekly_hours, position, track, week_cats)
        VALUES (${quarterId}, ${c.name}, ${weeklyHours}, ${i}, ${trackOf(c)}, ${weekCatsOf(c)}::text[])`;
    }
  }
}

// Copy categories, with their goals, into another quarter — for carrying a
// quarter's plan into the next one. A category whose name already exists there
// is merged into it rather than duplicated, and a goal whose title that
// category already has is skipped, so copying twice doesn't double anything.
// Goals start again from 0 unless keep_progress; each gets a first goal_log
// reading, as a goal added by hand does. Daily tasks aren't copied: they belong
// to the day they were done, not to the plan.
async function copyCategories(sql, toId, ids, keepProgress, logDate) {
  const sources = await sql`SELECT * FROM quarter_categories
    WHERE id = ANY(${ids}) AND quarter_id <> ${toId}
    ORDER BY position NULLS LAST, created_at`;
  const existing = await sql`SELECT id, name, position FROM quarter_categories WHERE quarter_id = ${toId}`;
  const byName = new Map(existing.map((c) => [c.name.trim().toLowerCase(), c.id]));
  let nextPos = existing.reduce((m, c) => Math.max(m, c.position ?? -1), -1) + 1;
  const out = { categories_added: 0, categories_merged: 0, goals_added: 0 };

  for (const src of sources) {
    const key = src.name.trim().toLowerCase();
    let catId = byName.get(key);
    if (catId) {
      out.categories_merged++;
    } else {
      const [row] = await sql`INSERT INTO quarter_categories (quarter_id, name, weekly_hours, position, track, week_cats)
        VALUES (${toId}, ${src.name}, ${src.weekly_hours}, ${nextPos++}, ${src.track ?? null}, ${src.week_cats ?? null}::text[]) RETURNING id`;
      catId = row.id;
      byName.set(key, catId);
      out.categories_added++;
    }
    const have = await sql`SELECT title FROM goals WHERE category_id = ${catId}`;
    const titles = new Set(have.map((g) => g.title.trim().toLowerCase()));
    const goals = await sql`SELECT * FROM goals WHERE category_id = ${src.id} ORDER BY position, created_at`;
    for (const g of goals) {
      if (titles.has(g.title.trim().toLowerCase())) continue;
      titles.add(g.title.trim().toLowerCase());
      const [goal] = await sql`INSERT INTO goals (category_id, title, target, current, unit, position)
        VALUES (${catId}, ${g.title}, ${g.target}, ${keepProgress ? g.current : 0}, ${g.unit},
          (SELECT COALESCE(MAX(position), -1) + 1 FROM goals))
        RETURNING id, current, target`;
      await sql`INSERT INTO goal_log (goal_id, day, current, target)
        VALUES (${goal.id}, COALESCE(${logDate}::date, CURRENT_DATE), ${goal.current}, ${goal.target})
        ON CONFLICT (goal_id, day) DO NOTHING`;
      out.goals_added++;
    }
  }
  return out;
}

export default withErrors(async (req, res) => {
  if (!requireAuth(req, res)) return;
  const sql = await db();

  if (req.method === "POST" && req.query.copy_categories) {
    const b = req.body || {};
    const toId = Number(b.to_quarter_id);
    const ids = Array.isArray(b.category_ids) ? b.category_ids.map(Number).filter((n) => n > 0) : [];
    if (!toId) return json(res, 400, { error: "to_quarter_id is required" });
    if (!ids.length) return json(res, 400, { error: "Pick at least one category" });
    const [target] = await sql`SELECT id FROM quarters WHERE id = ${toId}`;
    if (!target) return json(res, 404, { error: "Quarter not found" });
    return json(res, 200, await copyCategories(sql, toId, ids, !!b.keep_progress, isDate(b.log_date) ? b.log_date : null));
  }

  if (req.method === "PATCH" && req.query.reorder_categories) {
    const b = req.body || {};
    const ids = Array.isArray(b.ids) ? b.ids.map(Number).filter((n) => n > 0) : [];
    if (!ids.length) return json(res, 400, { error: "ids is required" });
    await sql`UPDATE quarter_categories c SET position = (u.ord - 1)::int
      FROM unnest(${ids}::int[]) WITH ORDINALITY AS u(id, ord) WHERE c.id = u.id`;
    return json(res, 200, { ok: true });
  }

  if (req.method === "GET" && !req.query.id) {
    const quarters = await sql`SELECT * FROM quarters ORDER BY start_date DESC`;
    return json(res, 200, { quarters });
  }

  if (req.method === "GET") {
    const id = Number(req.query.id);
    if (!id) return json(res, 400, { error: "id is required" });
    const [quarter] = await sql`SELECT * FROM quarters WHERE id = ${id}`;
    if (!quarter) return json(res, 404, { error: "Quarter not found" });

    if (req.query.today !== undefined && !isDate(req.query.today)) return json(res, 400, { error: "today must be YYYY-MM-DD" });
    const today = req.query.today ? String(req.query.today) : ownerToday();
    const categories = await sql`SELECT * FROM quarter_categories WHERE quarter_id = ${id} ORDER BY position NULLS LAST, created_at`;
    const categoryIds = categories.map((c) => c.id);
    // only the quarter's own days: a task tagged with the category but dated outside it is not its progress
    const tasks = categoryIds.length
      ? await sql`SELECT category_id, task_date::text AS task_date, done, half, actual_hours, planned_hours FROM tasks
          WHERE category_id = ANY(${categoryIds}) AND (done OR half)
            AND task_date BETWEEN (SELECT start_date FROM quarters WHERE id = ${id}) AND (SELECT end_date FROM quarters WHERE id = ${id})`
      : [];
    // every task tagged with it, any day: what deleting the category would untag
    const taskCounts = categoryIds.length
      ? await sql`SELECT category_id, COUNT(*)::int AS n FROM tasks WHERE category_id = ANY(${categoryIds}) GROUP BY category_id`
      : [];
    const taskCount = new Map(taskCounts.map((r) => [r.category_id, r.n]));
    const allGoals = categoryIds.length
      ? await sql`SELECT * FROM goals WHERE category_id = ANY(${categoryIds}) ORDER BY position, created_at`
      : [];
    const byCategory = new Map();
    for (const t of tasks) {
      if (!byCategory.has(t.category_id)) byCategory.set(t.category_id, []);
      byCategory.get(t.category_id).push(t);
    }
    const goalsByCategory = new Map();
    for (const g of allGoals) {
      if (!goalsByCategory.has(g.category_id)) goalsByCategory.set(g.category_id, []);
      goalsByCategory.get(g.category_id).push(g);
    }
    const withProgress = categories.map((c) => ({
      ...c,
      progress: categoryProgress(c, byCategory.get(c.id) || [], quarter.start_date, quarter.end_date, quarter.anti_perfectionist, today),
      goals: goalsByCategory.get(c.id) || [],
      goal_count: (goalsByCategory.get(c.id) || []).length,
      task_count: taskCount.get(c.id) || 0,
    }));
    return json(res, 200, { quarter, categories: withProgress });
  }

  if (req.method === "POST") {
    const b = req.body || {};
    const name = cleanText(b.name, NAME_MAX);
    if (!name) return json(res, 400, { error: "Name is required" });
    if (!isDate(b.start_date) || !isDate(b.end_date)) return json(res, 400, { error: "start_date/end_date must be YYYY-MM-DD" });
    const cats = readCategories(b.categories);
    if (cats === false) return json(res, 400, { error: "A category name must be text" });
    if (b.end_date < b.start_date) return json(res, 400, { error: "end_date must be on or after start_date" });

    const phase = phaseOf(b.plan_phase);
    if (Number.isNaN(phase)) return json(res, 400, { error: "plan_phase must be 1 to 4" });
    const wk = weekendOf(b.weekend);
    if (wk === false) return json(res, 400, { error: "weekend must be a list of days 0 to 6" });
    const [quarter] = await sql`INSERT INTO quarters (name, start_date, end_date, anti_perfectionist, plan_phase, weekend)
      VALUES (${name}, ${b.start_date}::date, ${b.end_date}::date, ${!!b.anti_perfectionist}, ${phase}, ${wk}::int[]) RETURNING *`;
    await saveCategories(sql, quarter.id, cats);
    return json(res, 201, { quarter });
  }

  const id = Number(req.query.id);
  if (!id) return json(res, 400, { error: "id is required" });

  if (req.method === "PATCH") {
    const b = req.body || {};
    if (b.start_date && !isDate(b.start_date)) return json(res, 400, { error: "start_date must be YYYY-MM-DD" });
    if (b.end_date && !isDate(b.end_date)) return json(res, 400, { error: "end_date must be YYYY-MM-DD" });
    let name = null;
    if (b.name !== undefined && b.name !== null) {
      name = cleanText(b.name, NAME_MAX);
      if (!name) return json(res, 400, { error: "Name must be some text" });
    }
    const cats = b.categories ? readCategories(b.categories) : null;
    if (cats === false) return json(res, 400, { error: "A category name must be text" });
    if (b.deleted_ids !== undefined && !Array.isArray(b.deleted_ids)) return json(res, 400, { error: "deleted_ids must be a list of ids" });
    const deletedIds = (b.deleted_ids || []).map(Number).filter((n) => Number.isInteger(n) && n > 0);

    // plan_phase is the one field that can be set back to null ("follow the plan")
    const setPhase = b.plan_phase !== undefined;
    const phase = setPhase ? phaseOf(b.plan_phase) : null;
    if (Number.isNaN(phase)) return json(res, 400, { error: "plan_phase must be 1 to 4" });
    const setWk = b.weekend !== undefined, wk = setWk ? weekendOf(b.weekend) : null;
    if (wk === false) return json(res, 400, { error: "weekend must be a list of days 0 to 6" });
    // the dates as they will be after this change, checked before anything is written
    const [cur] = await sql`SELECT start_date::text AS start_date, end_date::text AS end_date FROM quarters WHERE id = ${id}`;
    if (!cur) return json(res, 404, { error: "Quarter not found" });
    const newStart = b.start_date || cur.start_date, newEnd = b.end_date || cur.end_date;
    if (newEnd < newStart) return json(res, 400, { error: "end_date must be on or after start_date" });
    const ap = b.anti_perfectionist === undefined || b.anti_perfectionist === null ? null : !!b.anti_perfectionist;
    const [quarter] = await sql`UPDATE quarters SET
        name = COALESCE(${name}, name),
        start_date = ${newStart}::date,
        end_date = ${newEnd}::date,
        anti_perfectionist = COALESCE(${ap}, anti_perfectionist),
        plan_phase = CASE WHEN ${setPhase} THEN ${phase}::int ELSE plan_phase END,
        weekend = CASE WHEN ${setWk} THEN ${wk}::int[] ELSE weekend END
      WHERE id = ${id} RETURNING *`;
    if (!quarter) return json(res, 404, { error: "Quarter not found" });

    if (cats || deletedIds.length) await saveCategories(sql, id, cats || [], deletedIds);
    return json(res, 200, { quarter });
  }

  if (req.method === "DELETE") {
    await sql`DELETE FROM quarters WHERE id = ${id}`;
    return json(res, 200, { ok: true });
  }

  return json(res, 405, { error: "Method not allowed" });
});
