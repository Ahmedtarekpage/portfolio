// flow.js — 🧭 "Where every income goes": the owner's income rule as one picture (owner, 2026-12-14),
// with the stage they are in right now lit up and live numbers (debt left, Safety progress, goal saved).
// Pure HTML builder: app.js passes the numbers, this file never touches state.
import { L } from './i18n.js';

const C = { ess: '#c98a0a', debt: '#7d8597', safe: '#5b7fdb', inv: '#1fa774', goal: '#a06ee0', free: '#e05a50' };

/** one stacked bar: parts = [[key, pct, label]] */
const barH = parts => `<div class="fl-bar">${parts.map(([k, p]) => `<i style="flex:${p};background:${C[k]}">${p >= 5 ? `${p}%` : ''}</i>`).join('')}</div>
  <div class="fl-leg">${parts.map(([k, p, n]) => `<span><i style="background:${C[k]}"></i><b>${p}%</b> ${n}</span>`).join('')}</div>`;
const prog = (have, of, color) => { const p = of > 0 ? Math.max(0, Math.min(1, have / of)) : 0; return `<div class="fl-prog"><i style="width:${(p * 100).toFixed(1)}%;background:${color}"></i></div>`; };

/**
 * d = { stage: 'debt'|'safe'|'earn', how: 'business'|'job', where: 'AED'|'EGP',
 *       debt, paid, stab, cap, goalHave, goalOf, fmt }
 */
export function renderFlow(d) {
  const f = d.fmt, on = k => (d.stage === k ? 'on' : 'off');
  const here = `<em class="fl-here">📍 ${L('إنت هنا دلوقتي', 'You are here now')}</em>`;
  const ess = L('أساسيات', 'essentials'), inv = L('استثمار', 'invest'), free = L('فلوس حرّة', 'free'), goal = L('هدف 🏠🚗', 'goal 🏠🚗');
  const card = (k, sub, icon, title, side, body) => `<section class="fl-card ${d.stage === k && (!sub || d.how === sub) ? 'on' : 'off'}">
    <header><b>${icon} ${title}</b><small>${side}</small></header>${body}${d.stage === k && (!sub || d.how === sub) ? here : ''}</section>`;
  const node = (k, title, sub, extra = '') => `<div class="fl-node ${on(k)}"><b>${title}</b><small>${sub}</small>${extra}</div>`;
  const country = (cur, flag, name, line, tot) => `<div class="fl-cty ${d.where === cur ? 'on' : ''}"><b>${flag} ${name}</b><small>${line}</small><b>${tot}</b>${d.where === cur ? `<small>📍 ${L('إنت هنا', 'you live here')}</small>` : ''}</div>`;

  const debtLive = d.debt > 0.5
    ? `<p class="fl-live">💳 ${L(`فاضل <b dir="ltr">${f(d.debt)}</b> ${d.sym} · اتسدّد ${f(d.paid)}`, `<b dir="ltr">${f(d.debt)}</b> ${d.sym} left · ${f(d.paid)} paid`)}</p>${prog(d.paid, d.paid + d.debt, C.debt)}`
    : `<p class="fl-live">✅ ${L('مفيش ديون', 'No debt')}</p>`;
  const safeLive = `<p class="fl-live">🛟 ${L(`معاك <b dir="ltr">${f(d.stab)}</b> من ${f(d.cap)} ${d.sym}`, `<b dir="ltr">${f(d.stab)}</b> of ${f(d.cap)} ${d.sym}`)} (${f(d.cap ? Math.min(100, d.stab / d.cap * 100) : 0, 1)}%)</p>${prog(d.stab, d.cap, C.safe)}`;
  const goalLive = `<p class="fl-live">🏠🚗 ${L(`معاك <b dir="ltr">${f(d.goalHave)}</b> من ${f(d.goalOf)} ${d.sym}`, `<b dir="ltr">${f(d.goalHave)}</b> of ${f(d.goalOf)} ${d.sym}`)}</p>${prog(d.goalHave, d.goalOf, C.goal)}`;

  return `<div class="fl glass">
  <div class="fl-top"><div><h2>${L('كل دخل بيروح فين', 'Where every income goes')}</h2>
    <small>${L('الأساسيات دايمًا 50%. الباقي حسب وضعك، وإنت عايش فين، وبتكسب إزاي', 'Essentials always take 50%. The rest depends on your situation, where you live, and how you earn')}</small></div></div>
  <div class="fl-grid">
    <div class="fl-l">${node('in', `💰 ${L('الدخل وصل', 'Income arrives')}`, L('مرتب أو ربح بيزنس', 'salary or business profit'))}</div><div></div>
    <div class="fl-l">${node('in', `🤲 ${L('الصدقة 2.5% الأول', 'Sadaqa 2.5% first')}`, L('واقفة طول ما الدين أكتر من 100 درهم', 'paused while debt is over 100 AED'))}</div><div></div>

    <div class="fl-l">${node('debt', L('عليك دين؟', 'Any debt?'), L('كروت، قروض، فلوس لحد', 'cards, loans, money owed'))}<span class="fl-yes">${L('أيوه ←', 'Yes →')}</span></div>
    ${card('debt', null, '💳', L('سدّ الدين الأول', 'Pay the debt first'), L('مرحلة 1 · لحد ما الدين يخلص', 'Stage 1 · until the debt is gone'),
      barH([['ess', 50, `${ess} ${L('(الدورة دي + الاحتياطي)', '(this cycle + the reserve)')}`], ['free', 2.5, free], ['debt', 47.5, L('← للدين', '→ pays the debt')]]) +
      `<small class="fl-n">${L('أمان 0% · استثمار 0% · هدف 0% · الصدقة واقفة', 'Safety 0% · invest 0% · goal 0% · sadaqa paused')}</small>${debtLive}`)}
    <div class="fl-l fl-no">${L('لأ', 'No')} ↓</div><div></div>

    <div class="fl-l">${node('safe', L('الأمان كامل؟', 'Safety fund full?'), L('حسب إنت عايش فين', 'depends on where you live'),
      `<div class="fl-ctys">${country('EGP', '🇪🇬', L('مصر', 'Egypt'), L('12 شهر × 25,000 جنيه', '12 months × 25,000 EGP'), L('= 300,000 جنيه', '= 300,000 EGP'))}${country('AED', '🇦🇪', L('الإمارات', 'UAE'), L('5 شهور × 8,000 درهم', '5 months × 8,000 AED'), L('= 40,000 درهم', '= 40,000 AED'))}</div>`)}<span class="fl-yes">${L('لأ ←', 'No →')}</span></div>
    ${card('safe', null, '🛟', L('ابني الأمان', 'Build the safety fund'), L('مرحلة 2 · لحد ما يكمل', 'Stage 2 · until it\'s full'),
      barH([['ess', 50, ess], ['safe', 42.5, L('أمان', 'safety')], ['inv', 5, inv], ['free', 2.5, free]]) +
      `<small class="fl-n">${L('من اللي فاضل بعد الأساسيات: 85% أمان · 10% استثمار · 5% حرّة', "Of what's left after essentials: 85% safety · 10% invest · 5% free")}</small>${safeLive}`)}
    <div class="fl-l fl-no">${L('أيوه', 'Yes')} ↓</div><div></div>

    <div class="fl-l">${node('earn', L('بتكسب إزاي؟', 'How do you earn?'), L('مفيش دين، الأمان كامل · مرحلة 3', 'no debt, safety full · Stage 3'))}<span class="fl-yes">${L('←', '→')}</span></div>
    <div class="fl-stack">
      ${card('earn', 'business', '🚀', L('بيزنس', 'Business'), L('استثمار أكتر، البيزنس يكبر', 'more to invest, grows the business'),
        barH([['ess', 50, ess], ['inv', 25, inv], ['goal', 15, goal], ['free', 10, free]]))}
      ${card('earn', 'job', '💼', L('شغل', 'Job'), L('أكتر للهدف، مرتب ثابت', 'more to the goal, steady salary'),
        barH([['ess', 50, ess], ['inv', 10, inv], ['goal', 30, goal], ['free', 10, free]]))}
      ${goalLive}
    </div>
  </div>
  <p class="fl-foot">${L('كل شريط نصيب من الدخل بعد الصدقة. لو الأساسيات أكتر من 50%، بتتدفع كاملة الأول والباقي يتقسم بنفس النسب. المرتب بيتقسم بنسب الشغل، وأي دخل تاني بنسب البيزنس.', "Every bar is a share of the income after sadaqa. If essentials cost more than 50%, they're paid in full first and the rest is shared out the same way. A salary splits by the Job bar, any other income by the Business bar.")}<br>
  🏠🚗 ${L(`الهدف = بيت + عربية في مصر (${f(d.goalOf)} درهم)`, `Goal = house + car in Egypt (${f(d.goalOf)} AED)`)}</p>
</div>`;
}
