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

export const WARN_DAYS = 30;
export const SEND_DAYS = 37;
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
  return { asOf: day, debts, clients: owed, totals };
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
  L.push(`أحمد كان قايلّي إن ده لو حصل يبقى غالبًا **ربنا افتكره**. إنا لله وإنا إليه راجعون. 🤍`);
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
  L.push(`**٢) حق الطلبة (${st.clients.length}):** دول ناس دفعوا ساعات مقدّم وأحمد ما لحقش يدّيهالهم، فده دين عليه بالظبط زي أي دين. الحسبة: الساعات اللي فاضلة × سعر الساعة اللي كل واحد دفعه. أنا بعتّ لكل واحد فيهم رصيده.`);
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

function trustedMessage(p, st, dates) {
  return msg(p.email, {
    subject: `🕊 ${greet(p) ? greet(p) + " — " : ""}رسالة من وكيل أحمد طارق: أمانة ديونه`,
    heading: "أمانة أحمد طارق 🤍",
    kicker: "من وكيل أحمد — عقله التاني",
    preheader: `أحمد ما ظهرش من ${arDay(dates.from)} — ديونه وحق كل طالب بالترتيب الشرعي`,
    body: statementBody(st, p, dates, aliveUrl()),
    ctaLabel: "أحمد موجود ✋", ctaUrl: aliveUrl(),
    footerNote: `الرسالة دي اتبعتت أوتوماتيك من وكيل أحمد بعد ${SEND_DAYS} يوم من غير ما يفتح منصّاته، وبعد تحذير ما اتردّش عليه.`,
  }, true);
}
function clientMessage(c, dates) {
  const r = refundTxt(c.refund);
  return msg(c.email, {
    subject: `${c.name}، ساعاتك الفاضلة مع أحمد طارق — Your remaining hours`,
    heading: `أهلًا ${c.name} 🤍`,
    kicker: "من وكيل أحمد طارق",
    preheader: `فاضلك ${c.hours} ساعة — حقّك ${r}`,
    body: [
      `أنا **الوكيل بتاع أحمد طارق** — العقل التاني بتاعه.`,
      `أحمد ما ظهرش من يوم **${arDay(dates.from)}** لحد النهارده **${arDay(dates.to)}** (${dates.days} يوم)، وما ردّش على تحذير بعتّهوله. ممكن يكون حصله حاجة، ربنا يستر.`,
      `عشان كده **ساعاتك اتجمّدت** على حالها يوم ${arDay(dates.from)}، ومش هتنتهي ولا ساعة منها لأن الغياب ده مش ذنبك:`,
      `- **الساعات الفاضلة:** ${c.hours}\n- **آخر حصة:** ${c.lastSession ? arDay(c.lastSession) : "—"}\n- **حقّك يرجعلك:** ${r} (الساعات الفاضلة × سعر الساعة اللي دفعته)`,
      `لو أحمد رجع، هتكمّل ساعاتك عادي وهيتزوّد عليها الأيام اللي غابها. ولو ما رجعش، أهله معاهم الكشف ده وهيرجّعولك فلوسك، لأن ده دين عليه.`,
      `— **الوكيل بتاع أحمد طارق**`,
      `English: Ahmed has been unreachable since ${isoDay(dates.from)}. Your ${c.hours} hours are frozen and will not expire; ${Object.entries(c.refund).map(([k, v]) => money(v) + " " + k).join(" + ") || "—"} is owed back to you, and his family has this statement.`,
    ].join("\n\n"),
    footerNote: "وصلتك الرسالة دي عشان عندك ساعات مدفوعة مع أحمد طارق.",
  }, true);
}

/* ───────────── missed lessons ───────────── */

/** past meetings (last 21 days) with no session logged for that client within a day of it */
async function findMissed(sql) {
  return sql`INSERT INTO missed_meetings (meeting_id, client_id, starts_at)
    SELECT m.id, m.client_id, m.starts_at FROM meetings m
    WHERE m.starts_at < now() - interval '3 hours' AND m.starts_at > now() - interval '21 days'
      AND NOT EXISTS (SELECT 1 FROM client_sessions s WHERE s.client_id = m.client_id
        AND s.session_date BETWEEN (m.starts_at::date - 1) AND (m.starts_at::date + 1))
    ON CONFLICT (meeting_id) DO NOTHING RETURNING meeting_id`;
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
      body: `بقالك **${days} يوم** ما فتحتش منصّاتك. لو ما دوستش الزرار، يوم **${SEND_DAYS}** كشف الديون وحق العملاء هيتبعت للشخص الأمين، وكل عميل هيوصله رصيده.`,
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
    for (const c of st.clients) if (c.email && EMAIL_RE.test(c.email)) msgs.push(clientMessage(c, dates));
    const r = await sendBatch(msgs);
    out.sent = r.sent;
    stage.sent_at = new Date().toISOString();
    stage.frozen_at = last;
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

  if (req.method === "GET") {
    const last = await getKey(sql, "owner_last_seen");
    const trusted = await sql`SELECT id, name, email, phone, relation FROM trusted_people ORDER BY id`;
    const missed = await sql`SELECT mm.meeting_id, mm.client_id, mm.starts_at, c.name AS client_name, m.topic, m.duration_min
      FROM missed_meetings mm JOIN clients c ON c.id = mm.client_id LEFT JOIN meetings m ON m.id = mm.meeting_id
      WHERE mm.who IS NULL ORDER BY mm.starts_at`;
    return json(res, 200, {
      last_seen: last, days: last ? daysSince(last) : 0, warn_days: WARN_DAYS, send_days: SEND_DAYS,
      stage: await getStage(sql), trusted, missed, statement: await statement(sql, new Date()),
      mail_configured: mailConfig().configured,
    });
  }

  if (req.query.part === "trusted") {
    const row = { name: clean(b.name, 120), email: clean(b.email, 200), phone: clean(b.phone, 40), relation: clean(b.relation, 60) };
    if (req.method === "DELETE") {
      if (!id) return json(res, 400, { error: "id needed" });
      await sql`DELETE FROM trusted_people WHERE id = ${id}`;
      return json(res, 200, { ok: true });
    }
    if (!row.name) return json(res, 400, { error: "الاسم مطلوب" });
    if (row.email && !EMAIL_RE.test(row.email)) return json(res, 400, { error: "الإيميل مش مظبوط" });
    if (!row.email && !row.phone) return json(res, 400, { error: "اكتب إيميل أو رقم" });
    if (req.method === "POST") {
      const [p] = await sql`INSERT INTO trusted_people (name, email, phone, relation) VALUES (${row.name}, ${row.email}, ${row.phone}, ${row.relation}) RETURNING id, name, email, phone, relation`;
      return json(res, 200, { person: p });
    }
    if (req.method === "PATCH" && id) {
      const [p] = await sql`UPDATE trusted_people SET name = ${row.name}, email = ${row.email}, phone = ${row.phone}, relation = ${row.relation} WHERE id = ${id} RETURNING id, name, email, phone, relation`;
      return p ? json(res, 200, { person: p }) : json(res, 404, { error: "not found" });
    }
  }

  if (req.query.part === "missed" && req.method === "POST") {
    const mid = Number(b.meeting_id), who = String(b.who || "");
    if (!["client", "me", "held"].includes(who)) return json(res, 400, { error: "who = client | me | held" });
    const [mm] = await sql`SELECT * FROM missed_meetings WHERE meeting_id = ${mid}`;
    if (!mm) return json(res, 404, { error: "not found" });
    const extend = who === "me" ? Math.min(90, Math.max(1, Number(b.days) || 7)) : 0;
    if (extend) {
      // time justice: every package of theirs that was running on the day of the lesson lasts that much longer
      await sql`UPDATE hour_packages SET expires_at = expires_at + ${extend}::int
        WHERE client_id = ${mm.client_id} AND purchased_at <= ${isoDay(mm.starts_at)}::date AND expires_at >= ${isoDay(mm.starts_at)}::date`;
    }
    await sql`UPDATE missed_meetings SET who = ${who}, extend_days = ${extend}, answered_at = now() WHERE meeting_id = ${mid}`;
    return json(res, 200, { ok: true, extended: extend });
  }

  // send the trusted person's statement to the owner only, to see exactly what they would get
  if (req.query.part === "preview" && req.method === "POST") {
    if (!mailConfig().configured) return json(res, 503, { error: "الإيميل مش متظبط" });
    const [n] = await sql`SELECT value FROM app_settings WHERE key = 'notify_email'`;
    const to = (n && n.value) || mailConfig().replyTo;
    // as if it were day 37: the first trusted person's greeting, real dates from now
    const [p0] = await sql`SELECT * FROM trusted_people ORDER BY id LIMIT 1`;
    const now = Date.now(), dates = { from: new Date(now - SEND_DAYS * DAY).toISOString(), to: new Date(now).toISOString(), days: SEND_DAYS, warned: new Date(now - (SEND_DAYS - WARN_DAYS) * DAY).toISOString() };
    const st = await statement(sql, new Date());
    const m = trustedMessage({ ...(p0 || { name: "" }), email: to }, st, dates);
    m.subject = "🧪 تجربة — " + m.subject;
    const sample = st.clients.find((c) => c.email);
    const msgs = [m];
    if (sample) { const c = clientMessage({ ...sample, email: to }, dates); c.subject = "🧪 تجربة (رسالة الطالب) — " + c.subject; msgs.push(c); }
    const r = await sendBatch(msgs);
    return json(res, r.sent ? 200 : 502, { ok: !!r.sent, to, error: r.error });
  }

  return json(res, 405, { error: "Method not allowed" });
}
