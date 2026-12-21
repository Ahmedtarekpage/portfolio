// 💰 Client payments → Floosy (audit 2026-12-21, G7): a package someone paid for shows up as income in the money
// planner by itself, once.
//
// Floosy keeps its whole state as one JSON document (finance_state, see finance.js). This only ever touches the
// income line it made itself (its id is "pkg<package id>"): it adds it when it is not there, changes its amount, or
// takes it out — every other part of the document is left exactly as it was. Each write goes through the same
// guard the Floosy page uses (rev must still be the one that was read; one retry when another save got there first),
// and the version being replaced is kept in finance_backups under the same "at most one per 10 minutes" rule.
// No document yet (Floosy never opened) → nothing is done. Nothing here can fail the request that called it.

const BACKUP_EVERY_MS = 10 * 60 * 1000;
const BACKUPS_KEPT = 40;
const CAT = "تدريس";   // Floosy's own "teaching" income category (finance/app.js default categories)
const MAX_BYTES = 5_000_000;

/** the amount in Floosy's own terms: { cur, rate } (rate = AED for one unit, as the page keeps it), or null when unknown */
function money(data, currency) {
  const cur = String(currency || "AED").trim().toUpperCase() || "AED";
  const rates = (data && data.rates) || {};
  if (cur === "AED") return { cur, rate: Number(rates.AED) > 0 ? Number(rates.AED) : 1 };
  const r = Number(rates[cur]);
  return r > 0 ? { cur, rate: r } : null;
}

/** an income line shaped like the ones the Floosy page writes (flowIncome in finance/app.js) */
function incomeTx(data, { id, amount, cur, rate, date, note }) {
  const ess = Array.isArray(data.essentials) ? data.essentials : [];
  const dynamic = (e) => !!(e.where || e.paidTo);   // rules.js isDynamic
  const Efix = ess.filter((e) => (e.cur || "AED") === cur && !dynamic(e)).reduce((a, e) => a + (+e.amount || 0), 0);
  return {
    id, date, type: "income", kind: "side", amount, cur, rate, Efix, sad: +data.sadaqa || 0,
    cat: CAT, sub: "", note: note ? `${CAT} · ${note}` : CAT, done: {}, src: "clients",
  };
}

/** one guarded change to the document: change(data) returns true when it changed something */
async function edit(sql, change) {
  for (let attempt = 0; attempt < 2; attempt++) {
    let cur;
    try { [cur] = await sql`SELECT data, rev FROM finance_state WHERE id = 1`; }
    catch (e) { if (e && e.code === "42P01" || /does not exist/.test(String(e && e.message))) return { skipped: "no document" }; throw e; }
    if (!cur || !cur.data || typeof cur.data !== "object") return { skipped: "no document" };
    const data = typeof cur.data === "string" ? JSON.parse(cur.data) : cur.data;
    if (!Array.isArray(data.tx)) return { skipped: "no transactions list" };
    const what = change(data);
    if (!what) return { unchanged: true };
    const text = JSON.stringify(data);
    if (text.length > MAX_BYTES) return { skipped: "document too large" };
    const [last] = await sql`SELECT created_at FROM finance_backups ORDER BY id DESC LIMIT 1`;
    if (!last || Date.now() - new Date(last.created_at).getTime() > BACKUP_EVERY_MS) {
      await sql`INSERT INTO finance_backups (data) SELECT data FROM finance_state WHERE id = 1 AND rev = ${cur.rev}`;
      await sql`DELETE FROM finance_backups WHERE id NOT IN (SELECT id FROM finance_backups ORDER BY id DESC LIMIT ${BACKUPS_KEPT})`;
    }
    const [saved] = await sql`UPDATE finance_state SET data = ${text}::jsonb, rev = rev + 1, updated_at = now()
      WHERE id = 1 AND rev = ${cur.rev} RETURNING rev`;
    if (saved) return { ok: true, what, rev: Number(saved.rev) };
  }
  return { skipped: "busy (saved by another tab twice in a row)" };
}

/**
 * Adds the income line for a payment, unless a line with that id is already there.
 * { id: "pkg<package id>", amount, currency, date: "YYYY-MM-DD", note }
 */
export async function financeIncome(sql, { id, amount, currency, date, note }) {
  try {
    const amt = Math.round(Number(amount) * 100) / 100;
    if (!id || !(amt > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(String(date || ""))) return { skipped: "nothing to add" };
    return await edit(sql, (data) => {
      if (data.tx.some((t) => t && t.id === id)) return false;
      const m = money(data, currency);
      if (!m) { console.warn(`floosy: no rate for ${currency}, income ${id} not added`); return false; }
      data.tx.push(incomeTx(data, { id, amount: amt, cur: m.cur, rate: m.rate, date: String(date), note: String(note || "").slice(0, 120) }));
      return "added";
    });
  } catch (e) { console.error("floosy income", e.message); return { error: e.message }; }
}

/** A purchase edited in the admin: its income line, if it has one, follows (amount, currency, date). Removed when nothing is paid any more. */
export async function financeIncomeUpdate(sql, { id, amount, currency, date, note }) {
  try {
    const amt = Math.round(Number(amount) * 100) / 100;
    if (!(amt > 0)) return financeIncomeRemove(sql, id);
    return await edit(sql, (data) => {
      if (data.tx.some((x) => x && x.id === id && x.src !== "clients")) return false;   // not a line this file made
      const t = data.tx.find((x) => x && x.id === id);
      // only a line this file made is followed: a purchase from before (that Floosy may already have by hand) is never added here
      if (!t) return false;
      const m = money(data, currency) || { cur: t.cur, rate: t.rate };
      const day = /^\d{4}-\d{2}-\d{2}$/.test(String(date || "")) ? String(date) : t.date;
      if (t.amount === amt && t.cur === m.cur && t.date === day) return false;
      t.amount = amt; t.date = day;
      if (t.cur !== m.cur) { t.cur = m.cur; t.rate = m.rate; }
      return "updated";
    });
  } catch (e) { console.error("floosy income", e.message); return { error: e.message }; }
}

/** A purchase deleted in the admin: its income line goes too (only the one this file made). */
export async function financeIncomeRemove(sql, id) {
  try {
    return await edit(sql, (data) => {
      const i = data.tx.findIndex((x) => x && x.id === id && x.src === "clients");
      if (i < 0) return false;
      data.tx.splice(i, 1);
      return "removed";
    });
  } catch (e) { console.error("floosy income", e.message); return { error: e.message }; }
}

/** The line this file made for that id, as Floosy has it now (null when there is none, or no document). */
export async function financeIncomeLine(sql, id) {
  try {
    const [cur] = await sql`SELECT data FROM finance_state WHERE id = 1`;
    const data = cur && (typeof cur.data === "string" ? JSON.parse(cur.data) : cur.data);
    const t = data && Array.isArray(data.tx) ? data.tx.find((x) => x && x.id === id && x.src === "clients") : null;
    return t ? { amount: t.amount, cur: t.cur, date: t.date, note: t.note } : null;
  } catch { return null; }
}
