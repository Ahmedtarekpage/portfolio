// 🕊 The estate switch (owner, 2026-12-03): "if I stop showing up — maybe I died — my debts have to be paid".
//
// One logic for Floosy's debts and the clients' prepaid hours:
//   • Every signed-in request stamps owner_last_seen (touch(), called from withErrors).
//   • Day 30 without the owner: a warning to the owner only (email + push) with an "I'm here" link.
//   • Day 37 and still nothing: the hours freeze as they stood on the last day he was seen, and
//       – each trusted person gets ONE statement in the Islamic order (burial → debts → bequest ≤ ⅓ → inheritance),
//         listing Floosy's debts and what every client is owed back (hours left × the price they paid per hour),
//         each line with its phone and email;
//       – every client with hours left gets their balance, last session and the refund.
//   • The owner (or anyone with the link) pressing "I'm here" resets everything; if the statement had already
//     gone out, every package that was still running when he disappeared gets the missing days added back.
//
// Missed lessons: a meeting that has passed with no session logged for that client is put to the OWNER
// (not the client): "who was absent?" — the client: nothing changes · me: their running packages get extra days.
//
// The run rides on the daily portal cron (Hobby allows two crons and both are used). Admin routes are
// /api/sessions?resource=estate; the public "I'm here" link is /api/share?alive=<signed token>.
import { json, sign, verifyToken } from "./util.js";
import { mailConfig, renderEmail, renderText, sendBatch } from "./mail.js";
import { computeClient } from "./hours.js";
import { push } from "./push.js";
import { xlsx } from "./xlsx.js";
import { liveFx } from "./finance.js";
import { getSettings, adminZone, dayIn, isZone } from "./meetings.js";
import { suggestGoalHours } from "./suggestions.js";

/** EGP for 1 unit of each currency, at the moment the message is made: live market rates (Yahoo, via Floosy),
 *  falling back to the rates Floosy last saved (AED per unit). Owner, 2026-12-03: every number with its EGP. */
async function egpRates(sql) {
  try {
    const f = await liveFx();
    if (f && f.egp && f.aed) {
      const perUsd = { USD: 1, EGP: f.egp, AED: f.aed, ...(f.sar ? { SAR: f.sar } : {}), ...(f.eurusd ? { EUR: 1 / f.eurusd } : {}) };
      const rate = {}; for (const [c, u] of Object.entries(perUsd)) rate[c] = f.egp / u;
      return { rate, at: f.time ? new Date(f.time * 1000).toISOString() : new Date().toISOString(), live: true };
    }
  } catch { /* fall through */ }
  try {
    const [row] = await sql`SELECT data->'rates' AS rates FROM finance_state WHERE id = 1`;
    const r = row && row.rates;
    if (r && r.EGP) { const rate = {}; for (const [c, v] of Object.entries(r)) if (+v > 0) rate[c] = +v / +r.EGP; rate.AED = rate.AED || 1 / +r.EGP; rate.EGP = 1; return { rate, at: new Date().toISOString(), live: false }; }
  } catch { /* none */ }
  return null;
}

export const WARN_DAYS = 30;
export const SEND_DAYS = 37;   // the trusted people's statement
export const CLIENT_DAYS = 50; // each client's own balance (owner, 2026-12-03: the family gets ~2 weeks first)
const DAY = 864e5;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SITE = () => process.env.SITE_URL || "https://ahmedtarek.tech";

let _ready = null;
async function ensure(sql) {
  if (!_ready) _ready = (async () => {
    await sql`CREATE TABLE IF NOT EXISTS trusted_people (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT,
      phone TEXT,
      relation TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`;
    // 'f' / 'm': the letter talks to her or to him (owner, 2026-12-03)
    await sql`ALTER TABLE trusted_people ADD COLUMN IF NOT EXISTS gender TEXT`;
    await sql`CREATE TABLE IF NOT EXISTS missed_meetings (
      meeting_id INTEGER PRIMARY KEY,
      client_id INTEGER NOT NULL,
      starts_at TIMESTAMPTZ NOT NULL,
      who TEXT,
      extend_days INTEGER,
      answered_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`;
  })().catch((e) => { _ready = null; throw e; });
  return _ready;
}

async function getKey(sql, key) {
  const [r] = await sql`SELECT value FROM app_settings WHERE key = ${key}`;
  return r ? r.value : null;
}
async function setKey(sql, key, value) {
  await sql`INSERT INTO app_settings (key, value) VALUES (${key}, ${value})
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
}
async function getStage(sql) {
  try { return JSON.parse((await getKey(sql, "estate_stage")) || "{}"); } catch { return {}; }
}
const isoDay = (d) => new Date(d).toISOString().slice(0, 10);
const daysSince = (t) => Math.floor((Date.now() - new Date(t).getTime()) / DAY);
const money = (n) => (Math.round(n * 100) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 });

/** The owner came back (or someone pressed "I'm here"). If the statement had already gone out, the hours
 *  were frozen on his last day: every package still running then gets the days he was away added back. */
async function comeback(sql, lastSeen, stage) {
  if (stage.sent_at && lastSeen) {
    const away = Math.max(0, daysSince(lastSeen));
    if (away > 0) {
      await sql`UPDATE hour_packages SET expires_at = expires_at + ${away}::int
        WHERE expires_at >= ${isoDay(lastSeen)}::date AND purchased_at <= ${isoDay(lastSeen)}::date`;
    }
  }
  if (stage.warned_at || stage.sent_at) await setKey(sql, "estate_stage", "{}");
}

/** Mark the owner as here. Cheap: at most one write per 5 minutes per warm function. */
let lastTouch = 0;
export async function touch(sql, force = false) {
  if (!force && Date.now() - lastTouch < 5 * 60 * 1000) return;
  lastTouch = Date.now();
  const last = await getKey(sql, "owner_last_seen");
  const stage = await getStage(sql);
  await comeback(sql, last, stage);
  await setKey(sql, "owner_last_seen", new Date().toISOString());
}

/* ───────────── the statement ───────────── */

/** Everything owed, as of a day: Floosy's debts and each client's unused hours priced at what they paid. */
export async function statement(sql, asOf = new Date()) {
  // Floosy saves a snapshot of each debt's real "left" (worked out in the page) next to the debts themselves
  let debts = [];
  try {
    const [row] = await sql`SELECT data->'estateDebts' AS snap, COALESCE(data->'debts', '[]'::jsonb) AS debts FROM finance_state WHERE id = 1`;
    const snap = row && Array.isArray(row.snap) ? row.snap : null;
    const src = snap || (row && Array.isArray(row.debts) ? row.debts.map((d) => ({ ...d, left: Number(d.balance) || 0 })) : []);
    debts = src.filter((d) => Number(d.left) > 0.5).map((d) => ({
      name: String(d.name || ""), item: d.item ? String(d.item) : "", kind: String(d.kind || "other"),
      left: Number(d.left) || 0, cur: String(d.cur || "AED"),
      phone: d.phone ? String(d.phone) : "", email: d.email ? String(d.email) : "",
    }));
  } catch { /* no Floosy yet */ }

  const day = isoDay(asOf);
  const clients = await sql`SELECT id, name, email, phone FROM clients ORDER BY name`;
  const pkgs = await sql`SELECT id, client_id, hours, amount_paid, currency, purchased_at, expires_at FROM hour_packages`;
  const sess = await sql`SELECT id, client_id, session_date, hours, topic FROM client_sessions WHERE session_date <= ${day}::date`;
  const owed = [];
  for (const c of clients) {
    const P = pkgs.filter((p) => p.client_id === c.id && isoDay(p.purchased_at) <= day), S = sess.filter((s) => s.client_id === c.id);
    if (!P.length) continue;
    const r = computeClient(P, S, new Date(day + "T12:00:00Z"));
    const refund = {};
    let hours = 0;
    for (const left of r.packages) {
      if (left.remaining <= 0.001 || left.expires < day) continue;
      const p = P.find((x) => x.id === left.id);
      hours += left.remaining;
      const paid = Number(p.amount_paid) || 0, h = Number(p.hours) || 0;
      if (paid > 0 && h > 0) {
        const cur = p.currency || "AED";
        refund[cur] = (refund[cur] || 0) + left.remaining * (paid / h);
      }
    }
    if (hours <= 0.001) continue;
    const lastS = S.map((s) => isoDay(s.session_date)).sort().pop() || null;
    owed.push({ id: c.id, name: c.name, email: c.email || "", phone: c.phone || "", hours: Math.round(hours * 100) / 100, refund, lastSession: lastS });
  }
  const totals = {};
  for (const d of debts) totals[d.cur] = (totals[d.cur] || 0) + d.left;
  for (const c of owed) for (const [cur, v] of Object.entries(c.refund)) totals[cur] = (totals[cur] || 0) + v;
  const fx = await egpRates(sql);
  const egp = (v, c) => (fx && fx.rate[c] ? v * fx.rate[c] : null);
  const allEgp = fx && Object.keys(totals).every((c) => fx.rate[c]) ? Object.entries(totals).reduce((n, [c, v]) => n + egp(v, c), 0) : null;
  return { asOf: day, debts, clients: owed, totals, fx, allEgp };
}

const KIND_AR = { card: "كارت", tabby: "تابي / تمارا", loan: "قرض", person: "سلفة من شخص", other: "دين" };
const ltr = (t) => `\u2066${t}\u2069`;
const contact = (x) => [x.phone && `📞 ${ltr(x.phone)}`, x.email && `✉️ ${ltr(x.email)}`].filter(Boolean).join(" · ") || "مفيش بيانات تواصل";
const refundTxt = (r) => Object.entries(r).map(([c, v]) => ltr(`${money(v)} ${c}`)).join(" + ") || "—";

const arDay = (iso) => { try { return new Date(String(iso).slice(0, 10) + "T12:00:00Z").toLocaleDateString("ar-EG", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }); } catch { return String(iso); } };
/** how the agent greets each trusted person, by what they are to Ahmed */
function greet(p) {
  const r = String(p.relation || "").trim(), n = String(p.name || "").trim();
  if (/^(ماما|امي|أمي|والدتي|mum|mom|mother)$/i.test(r)) return "يا ماما";
  if (/^(بابا|ابويا|أبويا|والدي|dad|father)$/i.test(r)) return "يا بابا";
  return n ? `يا ${n}` : "";
}
function relationLine(p) {
  const r = String(p.relation || "").trim();
  return r ? `أحمد كان مختارك إنتِ/إنت (**${r}**) تكون الأمين على حقوق الناس اللي عليه.` : "أحمد كان مختارك تكون الأمين على حقوق الناس اللي عليه.";
}

/** the trusted person's letter, written by Ahmed's agent — his second mind — in Egyptian Arabic */
function statementBody(st, p, dates, aliveUrl) {
  const L = [];
  L.push(`السلام عليكم ${greet(p)}،`);
  L.push(`أنا **الوكيل بتاع أحمد طارق** — العقل التاني بتاعه. أحمد عملني بإيده عشان لو في يوم غاب ومارجعش، أكون أنا اللي أبلّغ وأشيل الأمانة لحد ما توصل لأصحابها.`);
  L.push(`أحمد آخر مرة فتح منصّاته كانت يوم **${arDay(dates.from)}**، ومن ساعتها لحد النهارده **${arDay(dates.to)}** — يعني **${dates.days} يوم** — ما ظهرش خالص.${dates.warned ? ` يوم **${arDay(dates.warned)}** بعتّله تحذير على إيميله وموبايله إنه يدوس "أنا موجود"، و**ما ردّش**.` : ""}`);
  L.push(`لو ربنا اختاره، فهو دلوقتي عند أرحم الراحمين 🤍 إنا لله وإنا إليه راجعون. ما تقلقوش: كل حاجة متحضّرة ومترتّبة، والديون بتتسدّ واحدة واحدة على مهلكم، من اللي هو سابه.`);
  L.push(relationLine(p) + ` وكان دايمًا بيقول: «نفس المؤمن معلّقة بدَيْنه حتى يُقضى عنه»، فهو عايز ديونه تتسدّ **بسرعة** وقبل أي حاجة، عشان يرتاح.`);
  L.push(`**الترتيب الشرعي — فلوسه تروح فين الأول:**`);
  L.push([
    "- **١. تجهيزه ودفنه** بالمعروف من غير إسراف.",
    "- **٢. الديون** — قبل الوصية والميراث، والقايمة تحت. الأقساط (زي تابي) بتستحق كلها بالموت عند أغلب العلماء.",
    "- **٣. الوصية** — لحد التلت بس، ولغير وارث.",
    "- **٤. الميراث** — اللي يفضل يتقسم على الورثة.",
  ].join("\n"));
  L.push(`**١) ديونه اللي في «فلوسي» (${st.debts.length}):**`);
  L.push(st.debts.length ? st.debts.map((d, i) => `- ${i + 1}. **${d.name || KIND_AR[d.kind]}**${d.item ? ` (${d.item})` : ""} — ${KIND_AR[d.kind] || "دين"} — **${ltr(money(d.left) + " " + d.cur)}** — ${contact(d)}`).join("\n") : "- مفيش ديون متسجّلة ✅ الحمد لله");
  L.push(`**٢) حق الطلبة (${st.clients.length}):** دول ناس دفعوا ساعات مقدّم وأحمد ما لحقش يدّيهالهم، فده دين عليه بالظبط زي أي دين. الحسبة: الساعات اللي فاضلة × سعر الساعة اللي كل واحد دفعه. يوم ${CLIENT_DAYS} هبعت لكل واحد فيهم رصيده.`);
  L.push(st.clients.length ? st.clients.map((c, i) => `- ${i + 1}. **${c.name}** — فاضله ${c.hours} ساعة — يرجعله **${refundTxt(c.refund)}** — آخر حصة ${c.lastSession ? arDay(c.lastSession) : "—"} — ${contact(c)}`).join("\n") : "- مفيش طلبة ليهم ساعات ✅");
  L.push(`**المجموع اللي محتاج يتسدّ:** ${refundTxt(st.totals)}`);
  L.push(`**إزاي تسدّوا:**\n- الكارت والقرض: كلّموا البنك ومعاكم شهادة الوفاة واطلبوا المبلغ النهائي. أصل الفلوس لازم يتدفع، والفايدة اسألوا فيها دار الإفتاء.\n- تابي / تمارا: من غير ربا، فده دين حلال ولازم يتدفع. كلّموا خدمة العملاء ومعاكم شهادة الوفاة.\n- الطلبة: حوّلوا لكل واحد المبلغ اللي قدام اسمه، على الرقم أو الإيميل اللي جنبه.`);
  L.push(`سامحوه لو كان قصّر في حاجة، وادعوله بالرحمة. 🤲`);
  L.push(`— **الوكيل بتاع أحمد طارق** (عقله التاني)`);
  if (aliveUrl) L.push(`ولو طلع أحمد بخير والحمد لله (موبايله ضاع أو سافر مثلًا): [دوس هنا — أحمد موجود ✋](${aliveUrl}) وكل حاجة هترجع زي ما كانت.`);
  return L.join("\n\n");
}

// only the letter itself goes right-to-left; the header (logo + name) keeps its layout
const rtl = (html) => html.replace(/<html lang="en">/, '<html lang="ar">')
  .replace(/<td style="padding:36px 36px 8px 36px;/, '<td dir="rtl" style="text-align:right;padding:36px 36px 8px 36px;')
  .replace(/<td style="padding:22px 36px 30px 36px;/, '<td dir="rtl" style="text-align:right;padding:22px 36px 30px 36px;')
  .replace(/padding:0 0 0 22px/g, "padding:0 22px 0 0");
function msg(to, fields, arabic) {
  const cfg = mailConfig();
  const html = renderEmail({ ...fields, siteUrl: SITE() });
  return { from: cfg.from, to: [to], reply_to: cfg.replyTo, subject: fields.subject, html: arabic ? rtl(html) : html, text: renderText(fields) };
}
const aliveUrl = () => `${SITE()}/api/share?alive=${encodeURIComponent(sign({ t: "alive", exp: Date.now() + 60 * DAY }))}`;

/* ───────────── the designed letter (colours, labels, totals per currency) + its Excel ───────────── */
const KIND_COLOR = { card: ["#FDE2E1", "#B42318", "💳"], tabby: ["#EDE4FF", "#5B21B6", "🟣"], loan: ["#DCEBFF", "#1D4ED8", "🏦"], person: ["#FFEBD2", "#B45309", "🤝"], other: ["#E8E8EE", "#374151", "🧾"] };
const CUR_COLOR = { AED: ["#E7F6EE", "#05603A"], EGP: ["#FFF4C2", "#8A5A00"], USD: ["#E6F0FF", "#1E40AF"], EUR: ["#F1E8FF", "#6B21A8"], SAR: ["#E3F7F5", "#0F766E"] };
const he = (t) => String(t == null ? "" : t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const pill = (txt, bg, fg) => `<span style="display:inline-block;padding:3px 10px;border-radius:999px;background:${bg};color:${fg};font-size:13px;font-weight:700;white-space:nowrap;">${txt}</span>`;
const curPill = (c) => { const [bg, fg] = CUR_COLOR[c] || ["#EEF0F4", "#374151"]; return pill(he(c), bg, fg); };
let FX = null; // set by the renderer for the message being built
const egpLine = (v, c) => (FX && c !== "EGP" && FX.rate[c] ? `<br><small dir="rtl" style="color:#8A5A00;font-weight:700;white-space:nowrap;">≈ ${money(v * FX.rate[c])} جنيه</small>` : "");
const amount = (v, c) => `<span dir="ltr" style="font-size:17px;font-weight:800;color:#17181f;white-space:nowrap;">${money(v)}</span> ${curPill(c)}${egpLine(v, c)}`;
const sumBy = (rows) => { const t = {}; for (const [c, v] of rows) t[c] = (t[c] || 0) + v; return t; };
const subtotal = (t) => Object.entries(t).map(([c, v]) => amount(v, c)).join(" &nbsp; ") || "—";
const contactHtml = (x) => [x.phone && `📞 <a dir="ltr" href="https://wa.me/${String(x.phone).replace(/\D/g, "")}" style="color:#05603A;text-decoration:none;font-weight:700;">${he(x.phone)}</a> <small style="color:#9aa3b2;">(واتساب)</small>`, x.email && `✉️ <a dir="ltr" href="mailto:${he(x.email)}" style="color:#5e50b5;">${he(x.email)}</a>`].filter(Boolean).join("<br>") || `<span style="color:#B42318;">⚠️ مفيش بيانات تواصل</span>`;
const P = (t) => `<p style="margin:0 0 16px 0;font-size:16px;line-height:1.8;color:#3f4152;">${t}</p>`;
const B = (t) => `<b style="color:#17181f;">${t}</b>`;
const TH = (t) => `<th style="padding:10px 8px;background:#1F2937;color:#fff;font-size:13px;font-weight:700;text-align:right;">${t}</th>`;
const TD = (t, x = "") => `<td style="padding:10px 8px;border-bottom:1px solid #eceef4;font-size:14px;color:#3f4152;vertical-align:middle;${x}">${t}</td>`;

function trustedHtml(st, p, dates, alive) {
  FX = st.fx;
  const fem = p.gender === "f" ? true : p.gender === "m" ? false : /ماما|امي|أمي|والدتي|مراتي|زوجتي|اختي|أختي|بنتي|خالتي|عمتي|mum|mom|mother|wife|sister|daughter|aunt/i.test(String(p.relation || "") + " " + String(p.name || ""));
  const G = (f, m) => (fem ? f : m);
  const debtT = sumBy(st.debts.map((d) => [d.cur, d.left]));
  const stuT = sumBy(st.clients.flatMap((c) => Object.entries(c.refund)));
  const curs = Object.entries(st.totals);
  const steps = [["#6B7280", "١", "تجهيزه ودفنه", "بالمعروف من غير إسراف"], ["#B42318", "٢", "الديون", "قبل أي حاجة — الجدولين تحت"], ["#1D4ED8", "٣", "الوصية", "لحد التلت بس، ولغير وارث"], ["#05603A", "٤", "الميراث", "اللي يفضل للورثة"]];
  const debtRows = st.debts.map((d, i) => { const [bg, fg, ic] = KIND_COLOR[d.kind] || KIND_COLOR.other; return `<tr>${TD(`<b style="color:#9aa3b2;">${i + 1}</b>`, "text-align:center;")}${TD(`${B(he(d.name || KIND_AR[d.kind]))}${d.item ? `<br><small style="color:#6b7280;">${he(d.item)}</small>` : ""}`)}${TD(pill(`${ic} ${KIND_AR[d.kind] || "دين"}`, bg, fg))}${TD(amount(d.left, d.cur))}${TD(contactHtml(d), "font-size:13px;")}</tr>`; }).join("");
  const stuRows = st.clients.map((c, i) => `<tr>${TD(`<b style="color:#9aa3b2;">${i + 1}</b>`, "text-align:center;")}${TD(`${B(he(c.name))}<br><small style="color:#6b7280;">آخر حصة: ${c.lastSession ? arDay(c.lastSession) : "—"}</small>`)}${TD(pill(`⏱ ${c.hours} ساعة`, "#D8F5E6", "#05603A"))}${TD(Object.entries(c.refund).map(([k, v]) => amount(v, k)).join("<br>") || "—")}${TD(contactHtml(c), "font-size:13px;")}</tr>`).join("");
  const table = (head, rows, empty, sub) => rows ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;border:1px solid #eceef4;border-radius:12px;overflow:hidden;margin:0 0 6px 0;"><tr>${head.map(TH).join("")}</tr>${rows}<tr><td colspan="3" style="padding:10px 8px;background:#E7F6EE;font-weight:800;color:#05603A;font-size:14px;">المجموع</td><td colspan="2" style="padding:10px 8px;background:#E7F6EE;">${sub}</td></tr></table>` : P(empty);
  const h2 = (t, color) => `<h2 style="margin:26px 0 10px 0;font-size:19px;color:${color};">${t}</h2>`;

  const body = `
${P(`السلام عليكم ${he(greet(p))}،`)}
${P(`أنا عارف إن الرسالة دي تقيلة على قلب${G("ك", "ك")}، وأنا آسف إني أنا اللي بكتبها. ${G("خدي", "خد")} نفس براحة، و${G("ما تقلقيش", "ما تقلقش")}: ${B("كل حاجة متحضّرة ومترتّبة")}، و${G("إنتِ", "إنت")} مش لوحد${G("ك", "ك")} 🤍`)}
${P(`أنا ${B("الوكيل بتاع أحمد")}، عقله التاني. أحمد عملني بإيده عشان لو حصله حاجة، ما يسيبش عليكم حمل ولا حيرة، ويكون كل حق معروف ومكتوب.`)}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px 0;"><tr>
 <td style="padding:12px;background:#F4F4F9;border-radius:12px;text-align:center;"><small style="color:#6b7280;">آخر مرة ظهر</small><br>${B(arDay(dates.from))}</td><td width="8"></td>
 <td style="padding:12px;background:#F4F4F9;border-radius:12px;text-align:center;"><small style="color:#6b7280;">النهارده</small><br>${B(arDay(dates.to))}</td><td width="8"></td>
 <td style="padding:12px;background:#EFEDFB;border-radius:12px;text-align:center;"><small style="color:#5e50b5;">من غير ما يظهر</small><br><b style="font-size:20px;color:#5e50b5;">${dates.days} يوم</b></td>
</tr></table>
${P(`أحمد ما ظهرش من ساعتها${dates.warned ? `، وما ردّش على رسالة بعتّهاله يوم ${B(arDay(dates.warned))}` : ""}. لو ربنا اختاره، فهو دلوقتي عند أرحم الراحمين 🤍 إنا لله وإنا إليه راجعون.`)}
${P(`أحمد كان مطمّن إن${G("ك إنتِ اللي هتشيلي", "ك إنت اللي هتشيل")} الأمانة دي، عشان عارف قلب${G("ك", "ك")}. والديون دي ${B("مش هم")}: دي أرقام مكتوبة ومعروفة، بتتسدّ ${B("واحدة واحدة وعلى مهل" + G("ك", "ك"))}، و${B("من اللي هو سابه، مش من جيب" + G("ك", "ك"))}. هو بس كان نفسه حقوق الناس توصلهم، عشان يرتاح.`)}

<div style="background:#17181f;border-radius:16px;padding:18px;margin:8px 0 6px 0;text-align:center;">
 <div style="color:#c9cbe0;font-size:14px;margin-bottom:10px;">💰 ده كل اللي عليه، مكتوب ومحسوب ومفيش حاجة مخبّية (كل عملة لوحدها)</div>
 ${curs.map(([c, v]) => { const [bg, fg] = CUR_COLOR[c] || ["#EEF0F4", "#374151"]; const parts = [debtT[c] ? `💳 ديون ${money(debtT[c])}` : "", stuT[c] ? `🎓 طلبة ${money(stuT[c])}` : ""].filter(Boolean).join(" + "); return `<div style="display:inline-block;margin:4px;padding:10px 16px;border-radius:12px;background:${bg};vertical-align:top;"><span dir="ltr" style="font-size:24px;font-weight:900;color:${fg};">${money(v)}</span> <b style="color:${fg};">${he(c)}</b>${parts && (debtT[c] && stuT[c]) ? `<br><small style="color:${fg};font-weight:700;">${parts}</small>` : parts ? `<br><small style="color:${fg};opacity:.8;">${parts}</small>` : ""}</div>`; }).join("") || `<b style="color:#fff;">مفيش ✅</b>`}
 ${st.allEgp != null ? `<div style="margin:10px auto 0;max-width:420px;padding:12px;border-radius:12px;background:#FFF4C2;"><small style="color:#8A5A00;">${curs.length > 1 ? "الإجمالي بكل العملات" : "يعني بالمصري"}</small><br><span dir="ltr" style="font-size:28px;font-weight:900;color:#8A5A00;">≈ ${money(st.allEgp)}</span> <b style="color:#8A5A00;">جنيه مصري</b></div>` : ""}
 ${st.fx ? `<div style="color:#9aa3b2;font-size:12px;margin-top:8px;" dir="rtl">💱 سعر ${st.fx.live ? "السوق" : "آخر حفظ"} وقت الرسالة: ${curs.filter(([c]) => c !== "EGP" && st.fx.rate[c]).map(([c]) => `<span dir="ltr">1 ${he(c)} = ${money(st.fx.rate[c])} EGP</span>`).join(" · ")}</div>` : ""}
 <div style="color:#9aa3b2;font-size:12px;margin-top:8px;">📎 كل ده في ملف Excel مع الرسالة، ممكن ${G("تبعتيه", "تبعته")} لأي حد من العيلة يساعد${G("ك", "ك")}</div>
</div>

${h2("📿 الترتيب الشرعي، خطوة خطوة", "#17181f")}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${steps.map(([c, n, t, d]) => `<td style="padding:4px;vertical-align:top;width:25%;"><div style="border-top:5px solid ${c};background:#F7F7FB;border-radius:10px;padding:10px;"><b style="color:${c};font-size:18px;">${n}</b> ${B(t)}<br><small style="color:#6b7280;">${d}</small></div></td>`).join("")}</tr></table>

${h2(`💳 ديونه اللي في «فلوسي» (${st.debts.length})`, "#B42318")}
${table(["#", "لمين", "النوع", "المبلغ", "التواصل"], debtRows, "مفيش ديون متسجّلة ✅ الحمد لله", subtotal(debtT))}

${h2(`🎓 حق الطلبة (${st.clients.length})`, "#05603A")}
${P(`دول طلبة دفعوا ساعات مقدّم وأحمد ما لحقش يدّيهالهم، فدي ${B("حقوقهم")} زي أي دين. الحسبة: ${pill("الساعات الفاضلة × سعر الساعة اللي دفعه", "#D8F5E6", "#05603A")}. وأنا هبعت لكل واحد رصيده ${B("بنفسي")} يوم ${CLIENT_DAYS}، فـ${G("مش محتاجة تكلّمي", "مش محتاج تكلّم")} حد غير لما ${G("تكوني جاهزة", "تكون جاهز")}.`)}
${table(["#", "الطالب", "الساعات", "يرجعله", "التواصل"], stuRows, "مفيش طلبة ليهم ساعات ✅", subtotal(stuT))}

${h2(`🧭 لما ${G("تكوني جاهزة", "تكون جاهز")}: إزاي تتسدّ`, "#1D4ED8")}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
 <tr><td style="padding:8px 0;">${pill("💳 كارت / 🏦 قرض", "#FDE2E1", "#B42318")}</td><td style="padding:8px;font-size:14px;color:#3f4152;">كلّموا البنك ومعاكم شهادة الوفاة واطلبوا المبلغ النهائي. الأصل لازم يتدفع، والفايدة اسألوا فيها دار الإفتاء.</td></tr>
 <tr><td style="padding:8px 0;">${pill("🟣 تابي / تمارا", "#EDE4FF", "#5B21B6")}</td><td style="padding:8px;font-size:14px;color:#3f4152;">من غير ربا، فده دين حلال ولازم يتدفع. كلّموا خدمة العملاء ومعاكم شهادة الوفاة.</td></tr>
 <tr><td style="padding:8px 0;">${pill("🤝 سلفة", "#FFEBD2", "#B45309")}</td><td style="padding:8px;font-size:14px;color:#3f4152;">كلّموا الشخص على رقمه وسدّوا المبلغ اللي قدامه.</td></tr>
 <tr><td style="padding:8px 0;">${pill("🎓 الطلبة", "#D8F5E6", "#05603A")}</td><td style="padding:8px;font-size:14px;color:#3f4152;">حوّلوا لكل واحد المبلغ اللي قدام اسمه، على الرقم أو الإيميل اللي جنبه.</td></tr>
</table>

<div style="height:14px"></div>
${P(`${G("ادعيله", "ادعيله")} بالرحمة، و${G("سامحيه", "سامحه")} لو كان قصّر في حاجة 🤲 و${G("خلّي بالك من نفسك", "خلّي بالك من نفسك")}، ده أكتر حاجة كان عايزها.`)}
${P(`— ${B("الوكيل بتاع أحمد طارق")} (عقله التاني)`)}
<div style="background:#EFEDFB;border-radius:12px;padding:14px;margin:6px 0 4px 0;font-size:14px;color:#3f4152;">ولو طلع أحمد بخير والحمد لله (موبايله ضاع أو سافر مثلًا)، دوس الزرار ده وكل حاجة هترجع زي ما كانت:<br><br>
<a href="${he(alive)}" style="display:inline-block;padding:12px 26px;border-radius:999px;background:#7263c9;color:#fff;font-weight:700;text-decoration:none;">✋ أحمد موجود</a></div>`;

  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>أمانة أحمد طارق</title></head>
<body style="margin:0;padding:0;background:#f4f4f9;">
<div style="display:none;max-height:0;overflow:hidden;">أحمد ما ظهرش من ${he(arDay(dates.from))} — المجموع ${he(curs.map(([c, v]) => money(v) + " " + c).join(" + "))}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f9;padding:24px 10px;"><tr><td align="center">
<table role="presentation" width="640" cellpadding="0" cellspacing="0" style="width:100%;max-width:640px;background:#fff;border:1px solid #e4e5ee;border-radius:18px;overflow:hidden;font-family:Tahoma,Arial,sans-serif;" dir="rtl">
 <tr><td style="padding:22px 26px;background:linear-gradient(135deg,#2a2547,#17181f);background-color:#17181f;">
  <div style="color:#c9c3ff;font-size:12px;letter-spacing:.08em;">🕊 من وكيل أحمد طارق — عقله التاني</div>
  <div style="color:#fff;font-size:26px;font-weight:800;margin-top:4px;">أمانة أحمد طارق 🤍</div>
 </td></tr>
 <tr><td style="padding:24px 26px 10px 26px;text-align:right;">${body}</td></tr>
 <tr><td style="padding:16px 26px 22px 26px;border-top:1px solid #e4e5ee;font-size:12px;color:#6b7280;text-align:right;">الرسالة دي اتبعتت أوتوماتيك من وكيل أحمد بعد ${SEND_DAYS} يوم من غير ما يفتح منصّاته، وبعد تحذير ما اتردّش عليه.</td></tr>
</table></td></tr></table></body></html>`;
}

/** the same statement as an Excel file: a summary, the debts, the students — coloured, right-to-left */
export function statementXlsx(st, dates) {
  const H = (t) => ({ v: t, s: "head" });
  const R = st.fx ? st.fx.rate : {};
  const E = (v, c) => (R[c] ? { v: +(v * R[c]).toFixed(2), s: "money" } : "");
  const sum = [
    [{ v: "🕊 أمانة أحمد طارق — كشف الديون وحقوق الطلبة", s: "title" }],
    [{ v: `آخر ظهور: ${isoDay(dates.from)} · النهارده: ${isoDay(dates.to)} · غايب ${dates.days} يوم`, s: "note" }],
    [],
    [H("العملة"), H("ديون فلوسي"), H("حق الطلبة"), H("المجموع"), H("≈ بالجنيه"), H("سعر الجنيه")],
  ];
  const dT = {}, sT = {};
  for (const d of st.debts) dT[d.cur] = (dT[d.cur] || 0) + d.left;
  for (const c of st.clients) for (const [k, v] of Object.entries(c.refund)) sT[k] = (sT[k] || 0) + v;
  for (const c of Object.keys(st.totals)) sum.push([{ v: c, s: "cur" }, { v: +(dT[c] || 0).toFixed(2), s: "money" }, { v: +(sT[c] || 0).toFixed(2), s: "money" }, { v: +st.totals[c].toFixed(2), s: "total" }, E(st.totals[c], c), R[c] ? { v: +R[c].toFixed(4), s: "cell" } : ""]);
  if (st.allEgp != null) sum.push([{ v: "الإجمالي بكل العملات", s: "totalLbl" }, null, null, null, { v: +st.allEgp.toFixed(2), s: "total" }, { v: "جنيه مصري", s: "cur" }]);
  if (st.fx) sum.push([{ v: `السعر: ${st.fx.live ? "سعر السوق" : "آخر سعر محفوظ في فلوسي"} وقت الرسالة ${String(st.fx.at).slice(0, 16).replace("T", " ")}`, s: "note" }]);
  sum.push([], [{ v: "الترتيب الشرعي", s: "bold" }], ["١. تجهيزه ودفنه بالمعروف"], ["٢. الديون (الشيتين التانيين) — قبل الوصية والميراث"], ["٣. الوصية — لحد التلت ولغير وارث"], ["٤. الميراث — الباقي للورثة"]);
  const debts = [[H("#"), H("لمين"), H("النوع"), H("المبلغ"), H("العملة"), H("≈ بالجنيه"), H("التليفون"), H("الإيميل"), H("اتسدّ؟")]];
  st.debts.forEach((d, i) => debts.push([i + 1, { v: d.name + (d.item ? ` (${d.item})` : ""), s: "bold" }, { v: KIND_AR[d.kind] || "دين", s: KIND_COLOR[d.kind] ? d.kind : "other" }, { v: d.left, s: "money" }, { v: d.cur, s: "cur" }, E(d.left, d.cur), d.phone, d.email, "☐"]));
  for (const [c, v] of Object.entries(dT)) debts.push([null, { v: "المجموع", s: "totalLbl" }, null, { v: +v.toFixed(2), s: "total" }, { v: c, s: "cur" }, E(v, c)]);
  const stu = [[H("#"), H("الطالب"), H("الساعات الفاضلة"), H("يرجعله"), H("العملة"), H("≈ بالجنيه"), H("آخر حصة"), H("التليفون"), H("الإيميل"), H("اتحوّل؟")]];
  let n = 0;
  for (const c of st.clients) for (const [k, v] of Object.entries(c.refund).length ? Object.entries(c.refund) : [["", 0]]) stu.push([++n, { v: c.name, s: "bold" }, { v: c.hours, s: "student" }, { v: +v.toFixed(2), s: "money" }, k ? { v: k, s: "cur" } : "", k ? E(v, k) : "", c.lastSession || "", c.phone, c.email, "☐"]);
  for (const [c, v] of Object.entries(sT)) stu.push([null, { v: "المجموع", s: "totalLbl" }, null, { v: +v.toFixed(2), s: "total" }, { v: c, s: "cur" }, E(v, c)]);
  return xlsx([
    { name: "الملخص", rtl: true, widths: [22, 16, 16, 16, 18, 12], rows: sum },
    { name: "الديون", rtl: true, widths: [5, 26, 16, 14, 9, 16, 20, 26, 9], rows: debts },
    { name: "حق الطلبة", rtl: true, widths: [5, 22, 14, 14, 9, 16, 13, 20, 26, 9], rows: stu },
  ]);
}

function trustedMessage(p, st, dates) {
  const cfg = mailConfig(), alive = aliveUrl();
  const fields = {
    subject: `🕊 ${greet(p) ? greet(p) + " — " : ""}رسالة من وكيل أحمد طارق: أمانة ديونه`,
    heading: "أمانة أحمد طارق", body: statementBody(st, p, dates, alive), ctaLabel: "أحمد موجود", ctaUrl: alive,
  };
  return {
    from: cfg.from, to: [p.email], reply_to: cfg.replyTo, subject: fields.subject,
    html: trustedHtml(st, p, dates, alive), text: renderText(fields),
    attachments: [{ filename: `amanat-ahmed-tarek-${isoDay(dates.to)}.xlsx`, content: statementXlsx(st, dates).toString("base64") }],
  };
}
function clientHtml(c, dates, fx) {
  FX = fx;
  const rows = Object.entries(c.refund);
  const body = `
${P(`أنا ${B("الوكيل بتاع أحمد طارق")} — العقل التاني بتاعه.`)}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px 0;"><tr>
 <td style="padding:12px;background:#F4F4F9;border-radius:12px;text-align:center;"><small style="color:#6b7280;">آخر ظهور لأحمد</small><br>${B(arDay(dates.from))}</td><td width="8"></td>
 <td style="padding:12px;background:#F4F4F9;border-radius:12px;text-align:center;"><small style="color:#6b7280;">النهارده</small><br>${B(arDay(dates.to))}</td><td width="8"></td>
 <td style="padding:12px;background:#FDE2E1;border-radius:12px;text-align:center;"><small style="color:#B42318;">غايب بقاله</small><br><b style="font-size:20px;color:#B42318;">${dates.days} يوم</b></td>
</tr></table>
${P(`أحمد ما ظهرش من ساعتها وما ردّش على تحذير بعتّهوله. ممكن يكون حصله حاجة، ربنا يستر 🤍`)}
${P(`عشان كده ${pill("🔒 ساعاتك اتجمّدت", "#E6F0FF", "#1E40AF")} على حالها يوم ${B(arDay(dates.from))}، ومش هتنتهي ولا ساعة منها لأن الغياب ده مش ذنبك.`)}
<div style="background:#17181f;border-radius:16px;padding:18px;margin:8px 0 16px 0;text-align:center;">
 <div style="display:inline-block;margin:4px;padding:10px 16px;border-radius:12px;background:#D8F5E6;"><small style="color:#05603A;">الساعات الفاضلة</small><br><span style="font-size:26px;font-weight:900;color:#05603A;">⏱ ${c.hours}</span></div>
 ${rows.map(([k, v]) => { const [bg, fg] = CUR_COLOR[k] || ["#EEF0F4", "#374151"]; return `<div style="display:inline-block;margin:4px;padding:10px 16px;border-radius:12px;background:${bg};"><small style="color:${fg};">حقّك يرجعلك</small><br><span dir="ltr" style="font-size:26px;font-weight:900;color:${fg};">${money(v)}</span> <b style="color:${fg};">${he(k)}</b>${egpLine(v, k)}</div>`; }).join("")}
 <div style="color:#9aa3b2;font-size:12px;margin-top:8px;">الساعات الفاضلة × سعر الساعة اللي دفعته · آخر حصة: ${c.lastSession ? arDay(c.lastSession) : "—"}</div>
</div>
${P(`لو أحمد رجع، هتكمّل ساعاتك عادي وهيتزوّد عليها الأيام اللي غابها. ولو ما رجعش، أهله معاهم الكشف وهيرجّعولك فلوسك، لأن ده ${B("دين عليه")}.`)}
${P(`— ${B("الوكيل بتاع أحمد طارق")}`)}
<div dir="ltr" style="text-align:left;background:#F7F7FB;border-radius:12px;padding:12px;font-size:13px;color:#5c5e70;">English: Ahmed has been unreachable since ${isoDay(dates.from)}. Your ${c.hours} hours are frozen and will not expire; ${rows.map(([k, v]) => money(v) + " " + k).join(" + ") || "—"} is owed back to you, and his family has the statement.</div>`;
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f4f4f9;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f9;padding:24px 10px;"><tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#fff;border:1px solid #e4e5ee;border-radius:18px;overflow:hidden;font-family:Tahoma,Arial,sans-serif;" dir="rtl">
 <tr><td style="padding:22px 26px;background-color:#17181f;">
  <div style="color:#c9c3ff;font-size:12px;letter-spacing:.08em;">🕊 من وكيل أحمد طارق</div>
  <div style="color:#fff;font-size:26px;font-weight:800;margin-top:4px;">أهلًا ${he(c.name)} 🤍</div>
 </td></tr>
 <tr><td style="padding:24px 26px 10px 26px;text-align:right;">${body}</td></tr>
 <tr><td style="padding:16px 26px 22px 26px;border-top:1px solid #e4e5ee;font-size:12px;color:#6b7280;text-align:right;">وصلتك الرسالة دي عشان عندك ساعات مدفوعة مع أحمد طارق.</td></tr>
</table></td></tr></table></body></html>`;
}
function clientMessage(c, dates, fx) {
  const cfg = mailConfig(), r = refundTxt(c.refund);
  const subject = `${c.name}، ساعاتك الفاضلة مع أحمد طارق — Your remaining hours`;
  return {
    from: cfg.from, to: [c.email], reply_to: cfg.replyTo, subject, html: clientHtml(c, dates, fx),
    text: renderText({ heading: `أهلًا ${c.name}`, body: `أنا الوكيل بتاع أحمد طارق. أحمد ما ظهرش من ${arDay(dates.from)} (${dates.days} يوم). ساعاتك اتجمّدت: ${c.hours} ساعة، وحقّك ${r}.` }),
  };
}

/* ───────────── missed lessons ───────────── */

/* A meeting counts as logged when a session record points at it (meeting_id). Records made before that link
   existed (owner, 2026-12-21) still match by the same day, so old lessons are not asked about again. */
const LOGGED = (m) => `EXISTS (SELECT 1 FROM client_sessions s WHERE s.client_id = ${m}.client_id AND (s.meeting_id = ${m}.meeting_id
  OR (s.meeting_id IS NULL AND s.created_at < '2026-12-22' AND s.session_date IN ((${m}.starts_at AT TIME ZONE coalesce(${m}.tz, 'UTC'))::date, ${m}.starts_at::date))))`;

/** past meetings (last 60 days) that have ended and have no session record yet */
async function findMissed(sql) {
  return sql.query(`INSERT INTO missed_meetings (meeting_id, client_id, starts_at)
    SELECT x.meeting_id, x.client_id, x.starts_at FROM (SELECT m.id AS meeting_id, m.client_id, m.starts_at, m.timezone AS tz FROM meetings m
      WHERE m.starts_at + (m.duration_min * interval '1 minute') < now() AND m.starts_at > now() - interval '60 days') x
    WHERE NOT ${LOGGED("x")}
    ON CONFLICT (meeting_id) DO NOTHING RETURNING meeting_id`);
}

/* ───────────── the daily run ───────────── */

export async function estateCron(sql) {
  await ensure(sql);
  const out = { missed: 0, warned: false, sent: 0 };
  const fresh = await findMissed(sql);
  out.missed = fresh.length;
  if (fresh.length) await push(sql, null, { title: "❓ مين اللي غاب؟", body: `${fresh.length} حصة عدّت ومفيش حصة متسجّلة — قول مين اللي غاب`, url: "/admin", tag: "missed" }).catch(() => 0);

  const last = await getKey(sql, "owner_last_seen");
  if (!last) { await setKey(sql, "owner_last_seen", new Date().toISOString()); return out; }
  const days = daysSince(last);
  const stage = await getStage(sql);
  const cfg = mailConfig();

  if (days >= WARN_DAYS && !stage.warned_at) {
    const [n] = await sql`SELECT value FROM app_settings WHERE key = 'notify_email'`;
    const to = (n && n.value) || cfg.replyTo;
    const url = aliveUrl();
    if (cfg.configured) await sendBatch([msg(to, {
      subject: `⚠️ ${days} يوم من غير ما تفتح — إنت كويس؟`,
      heading: "إنت كويس يا أحمد؟", kicker: "تحذير",
      body: `بقالك **${days} يوم** ما فتحتش منصّاتك. لو ما دوستش الزرار، يوم **${SEND_DAYS}** كشف الديون وحق العملاء هيتبعت للشخص الأمين، ويوم **${CLIENT_DAYS}** كل عميل هيوصله رصيده.`,
      ctaLabel: "أنا موجود ✋", ctaUrl: url,
    }, true)]);
    await push(sql, null, { title: "⚠️ إنت كويس؟", body: `بقالك ${days} يوم — دوس هنا`, url, tag: "estate" }).catch(() => 0);
    stage.warned_at = new Date().toISOString();
    await setKey(sql, "estate_stage", JSON.stringify(stage));
    out.warned = true;
  }

  if (days >= SEND_DAYS && !stage.sent_at && cfg.configured) {
    const st = await statement(sql, new Date(last));
    const dates = { from: last, to: new Date().toISOString(), days, warned: stage.warned_at };
    const people = await sql`SELECT * FROM trusted_people ORDER BY id`;
    const msgs = [];
    for (const p of people) if (p.email && EMAIL_RE.test(p.email)) msgs.push(trustedMessage(p, st, dates));
    const r = await sendBatch(msgs);
    out.sent = r.sent;
    stage.sent_at = new Date().toISOString();
    stage.frozen_at = last;
    await setKey(sql, "estate_stage", JSON.stringify(stage));
  }

  // day 50: every client with hours left gets their own balance and refund (still frozen on the last day seen)
  if (days >= CLIENT_DAYS && stage.sent_at && !stage.clients_at && cfg.configured) {
    const st = await statement(sql, new Date(last));
    const dates = { from: last, to: new Date().toISOString(), days, warned: stage.warned_at };
    const msgs = st.clients.filter((c) => c.email && EMAIL_RE.test(c.email)).map((c) => clientMessage(c, dates, st.fx));
    const r = await sendBatch(msgs);
    out.clients = r.sent;
    stage.clients_at = new Date().toISOString();
    await setKey(sql, "estate_stage", JSON.stringify(stage));
  }
  return out;
}

/** GET /api/share?alive=<token> — the "I'm here" link, from the warning email or the trusted person's */
export async function alive(req, res, sql) {
  const p = verifyToken(String(req.query.alive || ""));
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  const page = (t, b) => `<!DOCTYPE html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${t}</title><body style="font-family:system-ui,sans-serif;max-width:520px;margin:15vh auto;padding:0 20px;text-align:center;line-height:1.7"><h1>${t}</h1><p>${b}</p></body></html>`;
  if (!p || p.t !== "alive") return res.status(400).send(page("الرابط ده مش صالح", "ممكن يكون قديم. افتح المنصّة نفسها وهي هتعرف إنك موجود."));
  await ensure(sql);
  await touch(sql, true);
  return res.status(200).send(page("✋ تمام، أحمد موجود", "العدّاد رجع صفر. الساعات اللي كانت متجمّدة رجعتلها الأيام اللي فاتت."));
}

/* ───────────── admin: /api/sessions?resource=estate ───────────── */

export async function handleEstate(req, res, sql) {
  await ensure(sql);
  const b = req.body || {};
  const id = Number(req.query.id) || null;
  const clean = (v, n = 200) => String(v == null ? "" : v).trim().slice(0, n);

  // owner, 2026-12-09: opening a client asks about each of their past sessions with nothing logged
  if (req.method === "GET" && req.query.part === "missed") {
    // owner, 2026-12-21: asked as soon as the admin opens, for every client (cid optional), until each one is answered
    const cid = Number(req.query.client_id) || 0;
    await findMissed(sql);
    const missed = await sql.query(`SELECT x.* FROM (SELECT mm.meeting_id, mm.client_id, mm.starts_at, m.topic, m.duration_min, m.timezone, m.timezone AS tz,
        c.name AS client_name, c.photo AS client_photo, c.gender AS client_gender, c.timezone AS client_timezone
      FROM missed_meetings mm JOIN meetings m ON m.id = mm.meeting_id JOIN clients c ON c.id = mm.client_id
      WHERE mm.who IS NULL AND ($1 = 0 OR mm.client_id = $1)) x
      WHERE NOT ${LOGGED("x")} ORDER BY x.starts_at`, [cid]);
    return json(res, 200, { missed: missed.map(({ tz, ...r }) => r) });
  }

  if (req.method === "GET") {
    const last = await getKey(sql, "owner_last_seen");
    const trusted = await sql`SELECT id, name, email, phone, relation, gender FROM trusted_people ORDER BY id`;
    const missed = await sql`SELECT mm.meeting_id, mm.client_id, mm.starts_at, c.name AS client_name, m.topic, m.duration_min
      FROM missed_meetings mm JOIN clients c ON c.id = mm.client_id LEFT JOIN meetings m ON m.id = mm.meeting_id
      WHERE mm.who IS NULL ORDER BY mm.starts_at`;
    return json(res, 200, {
      last_seen: last, days: last ? daysSince(last) : 0, warn_days: WARN_DAYS, send_days: SEND_DAYS, client_days: CLIENT_DAYS,
      stage: await getStage(sql), trusted, missed, statement: await statement(sql, new Date()),
      mail_configured: mailConfig().configured,
    });
  }

  if (req.query.part === "trusted") {
    const row = { name: clean(b.name, 120), email: clean(b.email, 200), phone: clean(b.phone, 40), relation: clean(b.relation, 60), gender: b.gender === "f" ? "f" : b.gender === "m" ? "m" : null };
    if (req.method === "DELETE") {
      if (!id) return json(res, 400, { error: "id needed" });
      await sql`DELETE FROM trusted_people WHERE id = ${id}`;
      return json(res, 200, { ok: true });
    }
    if (!row.name) return json(res, 400, { error: "الاسم مطلوب" });
    if (row.email && !EMAIL_RE.test(row.email)) return json(res, 400, { error: "الإيميل مش مظبوط" });
    if (!row.email && !row.phone) return json(res, 400, { error: "اكتب إيميل أو رقم" });
    if (req.method === "POST") {
      const [p] = await sql`INSERT INTO trusted_people (name, email, phone, relation, gender) VALUES (${row.name}, ${row.email}, ${row.phone}, ${row.relation}, ${row.gender}) RETURNING id, name, email, phone, relation, gender`;
      return json(res, 200, { person: p });
    }
    if (req.method === "PATCH" && id) {
      const [p] = await sql`UPDATE trusted_people SET name = ${row.name}, email = ${row.email}, phone = ${row.phone}, relation = ${row.relation}, gender = ${row.gender} WHERE id = ${id} RETURNING id, name, email, phone, relation, gender`;
      return p ? json(res, 200, { person: p }) : json(res, 404, { error: "not found" });
    }
  }

  if (req.query.part === "missed" && req.method === "POST") {
    const mid = Number(b.meeting_id), who = String(b.who || "");
    if (!["client", "me", "held"].includes(who)) return json(res, 400, { error: "who = client | me | held" });
    // claim the answer first, so a second tap or a second device can't log the lesson twice
    const [mm] = await sql`UPDATE missed_meetings SET answered_at = now() WHERE meeting_id = ${mid} AND who IS NULL AND answered_at IS NULL RETURNING *`;
    if (!mm) return json(res, 409, { error: "This lesson was already answered." });
    const [mt] = await sql`SELECT * FROM meetings WHERE id = ${mid}`;
    const hours = Math.round(((mt && mt.duration_min) || 60) / 15) / 4 || 1;
    // one day rule (#2): the lesson's own day, on the calendar of the zone the meeting is kept in
    const day = dayIn(mm.starts_at, mt && isZone(mt.timezone) ? mt.timezone : adminZone(await getSettings(sql)));
    // it happened → its hours are used, in the same step (owner, 2026-12-21: no form left open to forget)
    // the client missed it or cancelled without notice → it counts like a late cancellation: the hours are used
    // — unless the lesson is already recorded (#1): then nothing is added a second time
    let recorded = false;
    if (who === "held" || who === "client") {
      const topic = who === "held" ? (mt && mt.topic) || null : "Missed by the client (counts like a late cancellation)";
      let made = [];
      try {
        made = await sql`INSERT INTO client_sessions (client_id, session_date, hours, topic, meeting_id)
          SELECT ${mm.client_id}, ${day}::date, ${hours}, ${topic}, ${mid}
          WHERE NOT EXISTS (SELECT 1 FROM client_sessions WHERE meeting_id = ${mid}) RETURNING id`;
      } catch (e) { if (!/unique|duplicate/i.test(String(e.message))) throw e; }
      recorded = !made.length;
      // a lesson that happened may count toward the hours goal — asked, not set by itself (owner, 2026-12-21)
      if (made.length && who === "held") await suggestGoalHours(sql, made[0].id);
    }
    const extend = who === "me" ? Math.min(90, Math.max(1, Number(b.days) || 7)) : 0;
    if (extend) {
      // time justice: every package of theirs that was running on the day of the lesson lasts that much longer
      await sql`UPDATE hour_packages SET expires_at = expires_at + ${extend}::int
        WHERE client_id = ${mm.client_id} AND purchased_at <= ${isoDay(mm.starts_at)}::date AND expires_at >= ${isoDay(mm.starts_at)}::date`;
    }
    await sql`UPDATE missed_meetings SET who = ${who}, answered_at = now() WHERE meeting_id = ${mid}`;
    return json(res, 200, { ok: true, extended: extend, hours: who === "me" || recorded ? 0 : hours, ...(recorded ? { recorded: true } : {}) });
  }

  // send the trusted person's statement to the owner only, to see exactly what they would get
  if (req.query.part === "preview" && req.method === "POST") {
    if (!mailConfig().configured) return json(res, 503, { error: "خدمة الإيميل مش متظبطة على الموقع (BREVO_API_KEY أو RESEND_API_KEY)" });
    const [n] = await sql`SELECT value FROM app_settings WHERE key = 'notify_email'`;
    const to = (n && n.value) || mailConfig().replyTo;
    // as if it were day 37: the first trusted person's greeting, real dates from now
    const pid = Number(b.person_id) || 0;
    const [p0] = pid ? await sql`SELECT * FROM trusted_people WHERE id = ${pid}` : await sql`SELECT * FROM trusted_people ORDER BY id LIMIT 1`;
    const now = Date.now(), dates = { from: new Date(now - SEND_DAYS * DAY).toISOString(), to: new Date(now).toISOString(), days: SEND_DAYS, warned: new Date(now - (SEND_DAYS - WARN_DAYS) * DAY).toISOString() };
    const st = await statement(sql, new Date());
    const m = trustedMessage({ ...(p0 || { name: "" }), email: to }, st, dates);
    m.subject = "🧪 تجربة" + (p0 ? ` (اللي هيوصل لـ${p0.name})` : "") + " — " + m.subject;
    const sample = st.clients.find((c) => c.email);
    const msgs = [m];
    if (sample) { const c = clientMessage({ ...sample, email: to }, { ...dates, from: new Date(now - CLIENT_DAYS * DAY).toISOString(), days: CLIENT_DAYS }, st.fx); c.subject = "🧪 تجربة (رسالة الطالب) — " + c.subject; msgs.push(c); }
    const r = await sendBatch(msgs);
    if (!r.sent) console.error("estate preview send failed:", r.error);
    return json(res, r.sent ? 200 : 502, { ok: !!r.sent, to, error: r.sent ? undefined : "الإيميل ما اتبعتش: " + (r.error || "سبب مش معروف") });
  }

  return json(res, 405, { error: "Method not allowed" });
}
