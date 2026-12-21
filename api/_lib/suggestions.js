// Suggestions (owner, 2026-12-21): "nothing is written into another page's data by itself — ask me in a popup,
// I approve or decline". A change one page would make in another page's data waits here until it is decided:
//   floosy_add / floosy_update / floosy_remove  — the income line "pkg<package id>" in Floosy (finance-income.js)
//   goal_hours                                  — a lesson record ("ses<session id>") counting toward the hours goal
// There is at most one pending suggestion per (kind, ref): a newer one for the same thing replaces what it says.
// Deciding claims the row first (UPDATE … WHERE status = 'pending'), so a double tap or two devices decide it once.
//
//   GET  /api/ideas?suggest=list[&kind=floosy|hours]  -> { suggestions: [pending, oldest first] }
//   POST /api/ideas?suggest=decide      { id, ok }     -> { ok, applied, suggestion } (already decided: { ok, applied: false, already })
//   POST /api/ideas?suggest=decide_all  { kind, ok }   -> { ok, decided, applied, failed }
import { json } from "./util.js";
import { financeIncome, financeIncomeUpdate, financeIncomeRemove, financeIncomeLine } from "./finance-income.js";

const KINDS = ["floosy_add", "floosy_update", "floosy_remove", "goal_hours"];
const GROUPS = { floosy: ["floosy_add", "floosy_update", "floosy_remove"], hours: ["goal_hours"] };
const kindsOf = (k) => GROUPS[k] || (KINDS.includes(k) ? [k] : null);
const iso = (d) => (d instanceof Date ? d.toISOString() : String(d || "")).slice(0, 10);
const shape = (s) => s && { ...s, id: Number(s.id), client_id: s.client_id == null ? null : Number(s.client_id), payload: typeof s.payload === "string" ? JSON.parse(s.payload) : s.payload || {} };

/** Adds a pending suggestion, or gives the pending one for the same (kind, ref) this newer payload. */
export async function suggest(sql, { kind, ref, clientId = null, payload = {} }) {
  const [row] = await sql`INSERT INTO suggestions (kind, ref, client_id, payload)
    VALUES (${kind}, ${ref}, ${clientId}, ${JSON.stringify(payload)}::jsonb)
    ON CONFLICT (kind, ref) WHERE status = 'pending'
    DO UPDATE SET payload = EXCLUDED.payload, client_id = EXCLUDED.client_id, created_at = now()
    RETURNING *`;
  return shape(row);
}

/** Drops pending suggestions for this ref (the thing they were about is gone). */
export async function dropPending(sql, ref, kinds = KINDS) {
  await sql`DELETE FROM suggestions WHERE ref = ${ref} AND status = 'pending' AND kind = ANY(${kinds}::text[])`;
}

/** Writes what an approved suggestion says. Returns { applied, why?, retry? }. */
async function apply(sql, s) {
  const p = s.payload || {};
  let r;
  if (s.kind === "goal_hours") {
    const done = await sql`UPDATE client_sessions SET goal_ok = true WHERE id = ${Number(String(s.ref).slice(3)) || 0} RETURNING id`;
    return done.length ? { applied: true } : { applied: false, why: "That lesson record is gone." };
  }
  if (s.kind === "floosy_add") r = await financeIncome(sql, { id: s.ref, amount: p.amount, currency: p.currency, date: p.date, note: p.note });
  else if (s.kind === "floosy_update") r = await financeIncomeUpdate(sql, { id: s.ref, amount: p.amount, currency: p.currency, date: p.date, note: p.note });
  else if (s.kind === "floosy_remove") r = await financeIncomeRemove(sql, s.ref);
  else return { applied: false, why: "Unknown kind." };
  if (r && r.ok) return { applied: true };
  if (r && (r.error || /busy/.test(String(r.skipped || "")))) return { applied: false, retry: true, why: r.error ? "Floosy could not be saved." : "Floosy was being saved from another tab. Try again." };
  if (r && r.skipped) return { applied: false, why: r.skipped === "no document" ? "Floosy has no data yet (open it once first)." : r.skipped };
  return { applied: false, why: s.kind === "floosy_add" ? "Floosy already has it, or has no rate for that currency." : "Nothing to change in Floosy." };
}

/** Approves (ok) or declines one suggestion. A second decision on the same row changes nothing. */
export async function decide(sql, id, ok) {
  const [s0] = await sql`UPDATE suggestions SET status = ${ok ? "approved" : "declined"}, decided_at = now()
    WHERE id = ${id} AND status = 'pending' RETURNING *`;
  if (!s0) {
    const [was] = await sql`SELECT * FROM suggestions WHERE id = ${id}`;
    return was ? { ok: true, applied: false, already: was.status, suggestion: shape(was) } : null;
  }
  const s = shape(s0);
  if (!ok) {
    if (s.kind === "goal_hours") await sql`UPDATE client_sessions SET goal_ok = false WHERE id = ${Number(String(s.ref).slice(3)) || 0}`;
    return { ok: true, applied: false, suggestion: s };
  }
  const r = await apply(sql, s);
  if (r.retry) {
    // nothing was written: it goes back to waiting (unless a newer one for the same thing came in meanwhile)
    try { await sql`UPDATE suggestions SET status = 'pending', decided_at = NULL WHERE id = ${s.id}`; }
    catch { await sql`DELETE FROM suggestions WHERE id = ${s.id}`; }
    return { ok: false, applied: false, retry: true, error: r.why, suggestion: { ...s, status: "pending" } };
  }
  return { ok: true, applied: r.applied, ...(r.why ? { why: r.why } : {}), suggestion: s };
}

/* ---------------- what makes them ---------------- */

/** a package (or payment) → what Floosy's popup needs to say */
async function pkgPayload(sql, pkg, source, extra = {}) {
  const [c] = await sql`SELECT name FROM clients WHERE id = ${pkg.client_id}`;
  const name = c ? c.name : "Client", hours = Number(pkg.hours);
  return {
    package_id: Number(pkg.id), client_name: name, hours, amount: Math.round(Number(pkg.amount_paid ?? pkg.amount) * 100) / 100 || 0,
    currency: String(pkg.currency || "AED").toUpperCase(), date: iso(pkg.purchased_at || pkg.date), note: `${name} · ${hours}h`, source, ...extra,
  };
}

/** a new paid package: Floosy may add it as income. decided: true/false = the admin already answered (packages POST) */
export async function suggestFloosyAdd(sql, pkg, source = "admin", decided) {
  const payload = await pkgPayload(sql, pkg, source);
  if (!(payload.amount > 0)) return null;
  const s = await suggest(sql, { kind: "floosy_add", ref: "pkg" + pkg.id, clientId: Number(pkg.client_id), payload });
  if (decided === true || decided === false) {
    const d = await decide(sql, s.id, decided);
    return { id: s.id, status: d.retry ? "pending" : decided ? "approved" : "declined", applied: !!d.applied, ...(d.why || d.error ? { why: d.why || d.error } : {}) };
  }
  return { id: s.id, status: "pending", applied: false };
}

/** a package edited (amount, currency or day): the Floosy line follows only once approved */
export async function suggestFloosyUpdate(sql, pkg) {
  const ref = "pkg" + pkg.id;
  const line = await financeIncomeLine(sql, ref);
  const payload = await pkgPayload(sql, pkg, "admin");
  if (line) {
    if (line.amount === payload.amount && line.cur === payload.currency && line.date === payload.date) { await dropPending(sql, ref, ["floosy_update"]); return null; }
    const s = await suggest(sql, { kind: "floosy_update", ref, clientId: Number(pkg.client_id), payload: { ...payload, before: { amount: line.amount, currency: line.cur, date: line.date } } });
    return { id: s.id, status: "pending" };
  }
  // not in Floosy: a waiting "add" says the new amount instead (or goes, when nothing is paid any more)
  const [waiting] = await sql`SELECT id FROM suggestions WHERE kind = 'floosy_add' AND ref = ${ref} AND status = 'pending'`;
  if (waiting) {
    if (!(payload.amount > 0)) { await dropPending(sql, ref, ["floosy_add"]); return null; }
    const s = await suggest(sql, { kind: "floosy_add", ref, clientId: Number(pkg.client_id), payload });
    return { id: s.id, status: "pending" };
  }
  // never asked yet (it had no amount before) and now it has one → ask to add it; once answered, it is not asked again
  const [asked] = await sql`SELECT 1 FROM suggestions WHERE kind = 'floosy_add' AND ref = ${ref} LIMIT 1`;
  if (!asked && payload.amount > 0) return suggestFloosyAdd(sql, pkg, "admin");
  return null;
}

/** a package deleted: a waiting add/update just goes; a line already in Floosy gets a "remove it?" */
export async function suggestFloosyRemove(sql, pkg) {
  const ref = "pkg" + pkg.id;
  await dropPending(sql, ref, ["floosy_add", "floosy_update"]);
  const line = await financeIncomeLine(sql, ref);
  if (!line) return null;
  const [c] = await sql`SELECT name FROM clients WHERE id = ${pkg.client_id}`;
  const s = await suggest(sql, { kind: "floosy_remove", ref, clientId: Number(pkg.client_id), payload: {
    package_id: Number(pkg.id), client_name: c ? c.name : "Client", hours: Number(pkg.hours), amount: line.amount, currency: line.cur, date: line.date, note: line.note, source: "admin",
  } });
  return { id: s.id, status: "pending" };
}

/** a lesson record made by hand or by the "it happened" answer: may it count toward the hours goal? */
export async function suggestGoalHours(sql, sessionId) {
  try {
    const [s] = await sql`SELECT s.id, s.client_id, s.session_date, s.hours, s.meeting_id, s.topic, c.name FROM client_sessions s JOIN clients c ON c.id = s.client_id WHERE s.id = ${sessionId}`;
    if (!s) return null;
    const row = await suggest(sql, { kind: "goal_hours", ref: "ses" + s.id, clientId: Number(s.client_id), payload: {
      session_id: Number(s.id), client_name: s.name, date: iso(s.session_date), hours: Number(s.hours), meeting_id: s.meeting_id == null ? null : Number(s.meeting_id), topic: s.topic || null,
    } });
    return { id: row.id, status: "pending" };
  } catch (e) { console.error("goal suggestion", e.message); return null; }
}

/* ---------------- the endpoints (admin only, through api/ideas.js) ---------------- */

export async function suggestions(req, res, sql) {
  const act = String(req.query.suggest || "");
  if (act === "list" && req.method === "GET") {
    const k = req.query.kind ? kindsOf(String(req.query.kind)) : KINDS;
    if (!k) return json(res, 400, { error: "kind = floosy | hours" });
    const rows = await sql`SELECT * FROM suggestions WHERE status = 'pending' AND kind = ANY(${k}::text[]) ORDER BY created_at ASC, id ASC LIMIT 500`;
    return json(res, 200, { suggestions: rows.map(shape) });
  }
  if (req.method !== "POST") return json(res, 405, { error: "Method not allowed" });
  const b = req.body || {};
  if (typeof b.ok !== "boolean") return json(res, 400, { error: "ok must be true or false" });
  if (act === "decide") {
    const id = Number(b.id);
    if (!(id > 0)) return json(res, 400, { error: "id is required" });
    const r = await decide(sql, id, b.ok);
    if (!r) return json(res, 404, { error: "Suggestion not found" });
    return json(res, r.retry ? 409 : 200, r);
  }
  if (act === "decide_all") {
    const k = kindsOf(String(b.kind || ""));
    if (!k) return json(res, 400, { error: "kind = floosy | hours" });
    const rows = await sql`SELECT id FROM suggestions WHERE status = 'pending' AND kind = ANY(${k}::text[]) ORDER BY created_at ASC, id ASC LIMIT 500`;
    let decided = 0, applied = 0, failed = 0;
    for (const { id } of rows) {
      const r = await decide(sql, Number(id), b.ok);
      if (!r || r.already) continue;
      if (r.retry) failed++; else { decided++; if (r.applied) applied++; }
    }
    return json(res, 200, { ok: true, decided, applied, failed });
  }
  return json(res, 400, { error: "suggest = list | decide | decide_all" });
}
