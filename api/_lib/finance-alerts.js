// The daily Floosy reminder (owner, 2026-12-20): debts and repeating bills that are due soon, as one notification.
// Rides on the daily portal cron. Reads the saved document only. Silent unless data.alerts.push is on.
const day = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const ymAdd = (ym, n) => { const [y, m] = ym.split("-").map(Number), k = y * 12 + m - 1 + n; return `${Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, "0")}`; };

/** pure: the saved document + today (YYYY-MM-DD) -> the lines to send, soonest first */
export function dueAlerts(data, today) {
  const out = [];
  for (const d of Array.isArray(data?.estateDebts) ? data.estateDebts : []) {
    if (!(d.left > 0.5) || !d.next?.date) continue;
    const n = day(today, d.next.date);
    if (n <= 3) out.push({ n, text: `${d.item || d.name || "دين"}: ${d.next.amt} ${d.cur} ${n < 0 ? `متأخر ${-n} يوم` : n === 0 ? "النهارده" : n === 1 ? "بكرة" : `بعد ${n} أيام`}` });
  }
  for (const r of Array.isArray(data?.recur) ? data.recur : []) {
    if (r.auto) continue; // logged by itself, nothing to do
    let ym = r.last ? ymAdd(r.last, 1) : String(r.from || today).slice(0, 7);
    const [y, m] = ym.split("-").map(Number), date = `${ym}-${String(Math.min(r.day, new Date(Date.UTC(y, m, 0)).getUTCDate())).padStart(2, "0")}`;
    const n = day(today, date);
    if (n <= 1) out.push({ n, text: `${r.name}: ${r.amount} ${r.cur} ${n < 0 ? "مستني تسجيل" : n === 0 ? "النهارده" : "بكرة"}` });
  }
  return out.sort((a, b) => a.n - b.n).map((x) => x.text);
}

export async function financeAlerts(sql, push) {
  const [row] = await sql`SELECT data->'estateDebts' AS debts, data->'recur' AS recur, data->'alerts' AS alerts FROM finance_state WHERE id = 1`;
  if (!row?.alerts?.push) return { off: true };
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Dubai" });
  const lines = dueAlerts({ estateDebts: row.debts, recur: row.recur }, today);
  if (!lines.length) return { sent: 0 };
  return { sent: await push(sql, null, { title: lines.length === 1 ? "فلوسي: ميعاد قرّب" : `فلوسي: ${lines.length} مواعيد قرّبت`, body: lines.slice(0, 4).join("\n"), url: "/finance", tag: "floosy-due" }) };
}
