// Ideas tab: a freeform, drag-to-reorder list of ideas (not tied to a day).
//   GET    /api/ideas               -> { ideas: [...] } in position order
//   POST   /api/ideas               -> { text }
//   PATCH  /api/ideas?reorder=1     -> { ids: [id, ...] }: persist new drag order
//   PATCH  /api/ideas?id=N          -> { text }
//   DELETE /api/ideas?id=N
//
// Also carries the finance planner's storage (?finance=data|fx) — see _lib/finance.js —
// and the product desk's (?desk=data|pull) — see _lib/desk.js.
import { db } from "./_lib/db.js";
import { withErrors, json, requireAuth } from "./_lib/util.js";
import { finance } from "./_lib/finance.js";
import { desk, deskCron } from "./_lib/desk.js";
import { gcal } from "./_lib/gcal.js";
import { archive } from "./_lib/archive.js";
import { suggestions } from "./_lib/suggestions.js";

// the finance AI agent (Claude Opus 5.5) can think for a while
export const maxDuration = 60;

export default withErrors(async (req, res) => {
  // The desk's weekly capture is called by Vercel Cron, which has no session:
  // it carries CRON_SECRET instead, checked inside. Everything else needs the passkey.
  if (req.query.desk === "cron") return deskCron(req, res, await db());
  if (!requireAuth(req, res)) return;
  const sql = await db();

  // The finance planner at /finance borrows this function: api/ is at the
  // 12-function limit, so it cannot have one of its own. See _lib/finance.js.
  if (req.query.finance) return finance(req, res, sql);
  // The product desk at /desk borrows it for the same reason. See _lib/desk.js.
  if (req.query.desk) return desk(req, res, sql);
  // Google Calendar for the Time page borrows it too. See _lib/gcal.js.
  if (req.query.gcal) return gcal(req, res, sql);
  // The Archive (folders and files on /now) too. See _lib/archive.js.
  if (req.query.archive) return archive(req, res, sql);
  // Suggestions waiting for a yes/no (a change one page would make in another's data). See _lib/suggestions.js.
  if (req.query.suggest) return suggestions(req, res, sql);

  if (req.method === "GET") {
    const ideas = await sql`SELECT * FROM ideas ORDER BY position, created_at`;
    return json(res, 200, { ideas });
  }

  if (req.method === "POST") {
    const b = req.body || {};
    if (!b.text || !String(b.text).trim()) return json(res, 400, { error: "text is required" });
    const [idea] = await sql`INSERT INTO ideas (text, position)
      VALUES (${String(b.text).trim()}, (SELECT COALESCE(MAX(position), -1) + 1 FROM ideas))
      RETURNING *`;
    return json(res, 201, { idea });
  }

  if (req.method === "PATCH" && req.query.reorder) {
    const b = req.body || {};
    const ids = Array.isArray(b.ids) ? b.ids.map(Number).filter((n) => n > 0) : [];
    if (!ids.length) return json(res, 400, { error: "ids is required" });
    for (let i = 0; i < ids.length; i++) {
      await sql`UPDATE ideas SET position = ${i} WHERE id = ${ids[i]}`;
    }
    return json(res, 200, { ok: true });
  }

  const id = Number(req.query.id);
  if (!id) return json(res, 400, { error: "id is required" });

  if (req.method === "PATCH") {
    const b = req.body || {};
    if (!b.text || !String(b.text).trim()) return json(res, 400, { error: "text is required" });
    const [idea] = await sql`UPDATE ideas SET text = ${String(b.text).trim()} WHERE id = ${id} RETURNING *`;
    if (!idea) return json(res, 404, { error: "Idea not found" });
    return json(res, 200, { idea });
  }

  if (req.method === "DELETE") {
    await sql`DELETE FROM ideas WHERE id = ${id}`;
    return json(res, 200, { ok: true });
  }

  return json(res, 405, { error: "Method not allowed" });
});
