// rules.js — قواعد 25 / 15 / 50 / 10 (حسابات بس، من غير واجهة)
export const OZ = 31.1034768;

/** كل بند/دين/معاملة ليه عملة (cur)؛ القديم من غير عملة يبقى درهم. */
export const curOf = x => (x && x.cur) || 'AED';
/** الأساسيات بالدرهم (أو بأي عملة أساس لو rate متغيّرة)، كل بند بعملته. */
export const essentialsTotal = (s, rate = () => 1) => s.essentials.reduce((a, e) => a + (+e.amount || 0) * rate(curOf(e)), 0);
/** أساسيات عملة واحدة، بعملتها نفسها */
export const essOf = (s, c) => s.essentials.filter(e => curOf(e) === c).reduce((a, e) => a + (+e.amount || 0), 0);
/*
 * أنا فين (2026-11-19): s.stays = [{ from: 'YYYY-MM-DD', where: 'AED' | 'EGP' … }] بالترتيب.
 * بند أساسيات ممكن يبقى ليه مبلغ حسب مكانك: e.where = { AED: 4000, EGP: 8000 } (بعملة البند).
 * أساسيات الدورة = الثابت + متوسط البنود المتغيرة على أيام الدورة (لو اتنقلت في نص الشهر، الأيام بتتقسم).
 */
/** إنت ومراتك فين يوم d. كل "stay" فيه where (إنت) و wife (لو اتسجّل؛ غير كده زي اللي قبله). */
export function sitOn(s, d) {
  let me = s.home || 'AED', wife = s.wifeHome || 'EGP'; // صاحب الحساب في الإمارات ومراته في مصر لحد ما يتسجل غير كده
  for (const st of s.stays || []) if (st.from <= d) { me = st.where || me; if (st.wife) wife = st.wife; }
  return { me, wife };
}
export const whereOn = (s, d) => sitOn(s, d).me;
/** من الدورة دي الأساسيات بتتحسب حسب المكان (قبلها: زي ما اتسجلت وقتها) */
export const LOCATION_FROM = '2026-11-19';
/** مبلغ البند في موقف معيّن: 👫 (حسب إنت ومراتك "AED+EGP") ← 📍 (حسب إنت بس) ← الثابت */
export function amtAt(e, sit) {
  const fixed = +e.amount || 0;
  if (!e.where) return fixed;
  const both = e.whereMode === 'both' ? e.where[`${sit.me}+${sit.wife}`] : undefined;
  return +(both ?? e.where[sit.me] ?? fixed);
}
/** البند ده مدفوع مقدّم لحد دورة paidTo ('YYYY-MM')؟ ساعتها بيتحسب 0 في الدورات دي. */
// paidFrom (2026-12-20): the first cycle the payment covers, so marking an item paid today does not rewrite the cycles before it
export const prepaid = (e, ym) => !!e.paidTo && ym <= e.paidTo && (!e.paidFrom || ym >= e.paidFrom);
/** بند بيتحسب كل دورة لوحده (حسب المكان، أو ليه دفع مقدّم) — مش جزء من الثابت اللي بيتسجّل مع الدخل */
export const isDynamic = e => !!(e.where || e.paidTo);
/** أساسيات دورة ym بعملة الأساس: { fixed, dyn, total } (رخيصة: من غير كاش عشان التعديلات تبان على طول) */
export function essFor(s, rate, ym) {
  let fixed = 0, dyn = 0;
  const loc = [];
  for (const e of s.essentials) {
    if (prepaid(e, ym)) continue; // مدفوع مقدّم: الدورة دي مش عليه حاجة
    if (e.where) loc.push(e); else if (e.paidTo) dyn += (+e.amount || 0) * rate(curOf(e)); else fixed += (+e.amount || 0) * rate(curOf(e));
  }
  if (loc.length) {
    const { start, days } = cycleBounds(s, ym), off = locOff(s, ym, days);
    // متوسط البنود اللي حسب المكان بس (طلب صاحب الحساب، 2026-12-02): كانت القسمة على الأيام بتشمل البنود اللي ليها
    // "مدفوع لحد" من غير مكان (Bills، Internet)، فكانت بتتحسب ~3 درهم بدل مبلغها الكامل
    let locSum = 0;
    for (let i = off; i < days; i++) {
      const sit = sitOn(s, isoDay(new Date(start.getFullYear(), start.getMonth(), start.getDate() + i)));
      for (const e of loc) locSum += amtAt(e, sit) * rate(curOf(e));
    }
    dyn += locSum / (days - off);
  }
  return { fixed, dyn, total: fixed + dyn };
}
/** أساسيات دورة ym بعد حساب أول دورة بالأيام: كل بند بالأيام اللي فاضلة، إلا البنود اللي
 *  اتعلّم عليها full1 (بتتدفع كاملة حتى لو بدأت في نص الدورة، زي إيجار مدفوع للشهر كله) — طلب صاحب الحساب، 2026-11-20 */
export function essCycle(s, rate, ym) {
  const f = cycleInfo(s, ym).f, all = essFor(s, rate, ym).total, b = cycleBounds(s, ym), k = b.k;
  // أيام اتدفعت مقدّم جوه الدورة (الإيجار مدفوع لحد 4/12 والدورة بدأت 2/12): البند ده ما بيتحسبش فيها
  const paid = s.essentials.reduce((a, e) => a + (prepaid(e, ym) ? 0 : itemFor(s, e, ym) * rate(curOf(e)) * paidDays(s, e, ym) / b.normal), 0);
  const cut = settledCut(s, rate, ym) - WKEYS.reduce((a, k) => a + walCarry(s, rate, ym, k), 0); // the clothes money kept from past cycles stays held
  if (f >= 1) return Math.max(0, all * k - paid - cut);
  const full = essFor({ ...s, essentials: s.essentials.filter(e => e.full1) }, rate, ym).total;
  return Math.max(0, (full + (all - full) * f) * k - paid - cut);
}
/** ✓ "done at what I paid" (owner, 2027-01-01: "I put the worst case, 1500 for bills, but 1000 was enough, so I want to mark it
 *  done"): e.settled = { ym } closes the item for that one cycle at what was spent on it; the rest stops being needed, so the
 *  cycle's total and what is missing go down. The next cycle counts the full amount again. */
export const isSettled = (e, ym) => !!e && e.settled?.ym === ym;
/** what the item needs in cycle ym (AED), the same way the day plan counts it */
export function itemCycleAmt(s, rate, e, ym) {
  if (prepaid(e, ym)) return 0;
  const ci = cycleInfo(s, ym), b = cycleBounds(s, ym), part = ci.since && ci.f < 1;
  return itemFor(s, e, ym) * rate(curOf(e)) * Math.max(0, (part && !e.full1 ? ci.f : 1) * b.k - paidDays(s, e, ym) / b.normal) + walExtra(s, rate, e, ym);
}
/** 👛 "My wallet" (owner, 2027-01-01): one essentials item is his own pocket money, s.wal = { item, clothes, from }. The clothes part
 *  is not spread over days and what is left of it carries to the next cycles (owner's choice); the daily part's leftover goes back
 *  to Essentials when the cycle ends. walCarry = the clothes money kept from the cycles before ym, in AED. */
/* 🎮 the same engine for more than one wallet (owner, 2027-01-01): s.wal = My pocket (clothes envelope, filled first),
   s.walF = Entertainment (kind 'goal': each move is split, pct to the goal and the rest to the weeks; a week's leftover at the
   cycle end goes to the goal too). The envelope (clothes or goal) is kept from cycle to cycle. */
export const WKEYS = ['wal', 'walF'];
export const walKey = (s, e) => (e ? WKEYS.find(k => s[k] && s[k].item === e.id) || null : null);
export const walPct = w => (w?.kind === 'goal' ? Math.min(0.95, Math.max(0, w.pct ?? 2 / 3)) : 0);
/** what goes to the envelope out of F moved in a cycle with item amount A */
export const walEnvIn = (w, A, F) => (w.kind === 'goal' ? F * walPct(w) : Math.min(+w.clothes || 0, A, F));
export function walCarry(s, rate, ym, key = 'wal') {
  const w = s[key], e = w && (s.essentials || []).find(x => x.id === w.item); if (!e || !w.from || ym <= w.from) return 0;
  const cu = curOf(e), pd = paydayOf(s), inCu = t => (curOf(t) === cu ? +t.amount : t.amount * (t.rate || rate(curOf(t))) / rate(cu)); let k = w.from, bal = 0;
  for (let i = 0; i < 120 && k < ym; i++, k = nextPeriod(k)) {
    const mine = s.tx.filter(t => t.type === 'expense' && t.item === e.id && periodOf(t.date, pd) === k), sp = mine.filter(t => t.wk === 'c').reduce((a, t) => a + inCu(t), 0); // same currency: as paid
    const F = walFunded(s, k, key), eIn = walEnvIn(w, itemFor(s, e, k), F);
    const back = w.kind === 'goal' ? F - eIn - mine.filter(t => t.wk !== 'c').reduce((a, t) => a + inCu(t), 0) : 0; // the weeks' leftover joins the goal; spending over the weeks came out of it
    bal = Math.max(0, bal + eIn + back - sp); // clothes are filled first from what he moved; the goal takes its share of each move
  }
  return bal * rate(cu);
}
/** what he moved to that wallet in cycle ym, in the item's currency (a reservation, not an expense: only his spending is) */
export function walFunded(s, ym, key = 'wal') { const w = s[key]; return w ? (w.fund || []).filter(f => f.ym === ym).reduce((a, f) => a + (+f.amount || 0), 0) : 0; }
export const walExtra = (s, rate, e, ym) => { const k = walKey(s, e); return k ? walCarry(s, rate, ym, k) : 0; };
/** what was spent on the item in cycle ym (AED); for My wallet, at least what was moved to it (closing it keeps that for him) */
export function itemSpent(s, rate, e, ym) {
  const pd = paydayOf(s), sp = s.tx.filter(t => t.type === 'expense' && t.item === e.id && periodOf(t.date, pd) === ym).reduce((a, t) => a + t.amount * (t.rate || rate(curOf(t))), 0);
  const k = walKey(s, e); return k ? Math.max(sp, walFunded(s, ym, k) * rate(curOf(e))) : sp;
}
/** how much the closed items of cycle ym no longer need (AED) */
export function settledCut(s, rate, ym) {
  let cut = 0;
  for (const e of s.essentials || []) if (isSettled(e, ym)) cut += Math.max(0, itemCycleAmt(s, rate, e, ym) - itemSpent(s, rate, e, ym));
  return cut;
}
/** كام يوم من دورة ym البند ده مدفوع فيه مقدّم (طلب صاحب الحساب، 2026-12-02: "دافع الإيجار لحد 4/12، يبقى محتاجه من 5"):
 *  paidTo = آخر دورة اتدفعت، يعني لحد اليوم اللي قبل يوم القبض اللي بعدها (4/12). لو الدورة بدأت قبل كده (المرتب جه بدري)،
 *  الأيام اللي في الأول دي مش عليه. */
export function paidDays(s, e, ym) {
  if ((!e.paidTo && !e.paidUntil) || prepaid(e, ym)) return 0;
  const pd = paydayOf(s);
  // e.paidUntil = يوم بالظبط اختاره صاحب الحساب للبند ده (2026-12-02: "تاريخ لكل بند")؛ غير كده آخر يوم في شهر paidTo
  const free = e.paidUntil ? new Date(new Date(e.paidUntil + 'T00:00:00').getTime() + 864e5) : (([y, m]) => new Date(y, m, pd))(e.paidTo.split('-').map(Number)); // أول يوم مش مدفوع
  // بس الأيام اللي بتتحسب فعلًا: أول دورة بتبدأ من يوم ما بدأت تسجّل (since)
  const b = cycleBounds(s, ym), ci = cycleInfo(s, ym), from = ci.since ? new Date(ci.since + 'T00:00:00') : b.start;
  return Math.max(0, Math.min(ci.since ? ci.left : b.days, Math.round((free - from) / 864e5)));
}
/** مبلغ بند واحد في دورة ym (بعملته)، بعد حساب أيام كل مكان */
export function itemFor(s, e, ym) {
  if (prepaid(e, ym)) return 0;
  if (!e.where) return +e.amount || 0;
  const { start, days } = cycleBounds(s, ym), off = locOff(s, ym, days);
  let t = 0;
  for (let i = off; i < days; i++) t += amtAt(e, sitOn(s, isoDay(new Date(start.getFullYear(), start.getMonth(), start.getDate() + i))));
  return t / (days - off);
}
/** First cycle (owner, 2026-12-16: "GYM is 750 a month, it showed 387 then 200"): a by-location item is averaged only over the
 *  days that are counted (from since), so the month figure is the real monthly amount there, and the days are cut once (by f). */
function locOff(s, ym, days) {
  const ci = cycleInfo(s, ym);
  return ci.since ? Math.max(0, Math.min(days - 1, days - ci.left)) : 0;
}

/** الدهب بيتبع دولة (home)، والباقي بيتبع عملته */
export const homeOf = h => (h.cur === 'XAU' ? h.home || 'AED' : h.cur);

/** توزيع دخل الشهر I على أساسيات E. كله بالدرهم. */
export function allocate(I, E) {
  if (I <= E) return { essentials: I, growth: 0, stability: 0, reward: 0, mode: 'A', deficit: E - I };
  const left = I - E;
  if (E / I > 0.5) {
    return { essentials: E, growth: left * 0.5, stability: left * 0.3, reward: left * 0.2, mode: 'B', deficit: 0 };
  }
  return { essentials: E, stability: I * 0.15, reward: I * 0.10, growth: I * 0.25 + (I * 0.5 - E), mode: 'C', deficit: 0 };
}

/*
 * قواعد صاحب الحساب (2026-11-20):
 *  💳 لو عليك دين: الصدقة واقفة (لو الدين > 100 درهم)، الأساسيات تغطي الدورة دي + 10 أيام من الجاية، الفلوس الحرّة 2.5% من الدخل
 *     (من اللي فاضل بعد الأساسيات بس)، الأمان صفر، وكل الباقي للدين.
 *  ✅ من غير دين: الأساسيات الدورة دي بس، ومن الباقي فلوس حرّة 5% واستثمار 10% والباقي للأمان لحد 5 شهور × أغلى وضع (2026-12-04)،
 *     وبعدها نسب الفيديو ونصيب الأمان للاستثمار.
 */
export const SAD_DEBT = 100;   // الصدقة بتقف بس لو الدين أكبر من كده (درهم)
export const FUN_DEBT = 0.025; // نصيب الفلوس الحرّة من الدخل وقت الدين (طلب صاحب الحساب، 2026-11-20: 2.5%)
export const SAFE_MONTHS = 5;
export const FUN_SAFE = 0.05;              // وقت "الأمان الأول" (2026-12-04): نصيب الفلوس الحرّة من اللي فاضل بعد الأساسيات
export const INV_SAFE = 0.10;              // ونصيب الاستثمار، والباقي للأمان
export const SAFE_FIRST_FROM = '2026-12-04'; // الدخل اللي قبل كده يفضل متقسم زي ما كان
export const NEXT_DAYS = 10;
/* owner, 2026-12-21: a fixed rule, no choosing. While there is debt, Essentials hold this cycle + 30 days after it (owner, same day: 30, not 20),
   or + 10 days once there is Safety money to fall back on. Without debt: this cycle only. From this date on. */
export const RES_FROM = '2026-12-20';
export const resDays = stab => stab > 0.5 ? 10 : 30;
/*
 * 🏠🚗 القاعدة الجديدة (طلب صاحب الحساب، 2026-12-14، صورة "Where every income goes"):
 *  هدف الأمان حسب إنت عايش فين: 🇪🇬 مصر 12 شهر × 25,000 جنيه = 300,000 جنيه · 🇦🇪 الإمارات 5 شهور × 8,000 درهم = 40,000 درهم.
 *  بعد ما الأمان يكمل (مرحلة 3) التوزيع حسب نوع الدخل، من الدخل بعد الصدقة:
 *    🚀 بيزنس (أي دخل غير المرتب): 50% أساسيات · 25% استثمار · 15% هدف 🏠🚗 · 10% فلوس حرّة
 *    💼 شغل (المرتب):              50% أساسيات · 10% استثمار · 30% هدف 🏠🚗 · 10% فلوس حرّة
 *  لو الأساسيات أكتر من 50%: بتتدفع كاملة والباقي يتقسم بنفس النسب.
 */
export const SAFE_BY = { AED: { months: 5, monthly: 8000 }, EGP: { months: 12, monthly: 25000 } };
export const GOAL_FROM = '2026-12-14'; // الدخل اللي قبل كده يفضل متقسم زي ما كان
export const STAGE3 = { business: { growth: 0.25, goal: 0.15, reward: 0.10 }, job: { growth: 0.10, goal: 0.30, reward: 0.10 } };
export const howOf = t => (t && t.kind === 'salary' ? 'job' : 'business');
/** هدف الأمان بالدرهم حسب مكانك النهارده (لو مكان مش في الجدول: 5 شهور × أغلى وضع) */
export function safeTarget(s, rate, worstAmt) {
  const me = whereOn(s, isoDay(new Date())), q = SAFE_BY[me];
  if (!q) return { cur: 'AED', months: SAFE_MONTHS, monthly: worstAmt, amount: SAFE_MONTHS * worstAmt, aed: SAFE_MONTHS * worstAmt, where: me };
  const amount = q.months * q.monthly;
  return { cur: me, months: q.months, monthly: q.monthly, amount, aed: amount * rate(me), where: me };
}
/** مرحلة 3: توزيع دخل I على أساسيات E بنسب البيزنس أو الشغل */
export function allocate3(I, E, how = 'business') {
  const p = STAGE3[how] || STAGE3.business, z = { essentials: I, growth: 0, goal: 0, reward: 0 };
  if (I <= E) return z;
  const left = I - E;
  if (E / I > 0.5) { const t = p.growth + p.goal + p.reward; return { essentials: E, growth: left * p.growth / t, goal: left * p.goal / t, reward: left * p.reward / t }; }
  return { essentials: E, goal: I * p.goal, reward: I * p.reward, growth: I * p.growth + (I * 0.5 - E) };
}   // وقت الدين: الأساسيات بتغطي كام يوم من الدورة الجاية
/** أساسيات أول NEXT_DAYS يوم من الدورة اللي بعد ym (بالدرهم) */
export const essNextParts = (s, rate, ym, days = NEXT_DAYS) => {
  // more days than one cycle (owner, 2026-12-16: "I wrote 60 days, it has to be 2 cycles"): walk the cycles after ym, each with its own items.
  // One part per cycle: the days it covers, its dates and its money (so the sheet can show "next cycle 1, cycle 2, + 10 days")
  let p = nextPeriod(ym), left = days; const out = [];
  for (let g = 0; left > 0.005 && g < 24; g++) {
    const b = cycleBounds(s, p), n = b.normal || 30, use = Math.min(left, n), full = use >= n - 0.005;
    const paid = s.essentials.reduce((a, e) => { const d = Math.min(use, paidDays(s, e, p)); return d > 0 ? a + itemFor(s, e, p) * rate(curOf(e)) * d / n : a; }, 0); // paid up to a day inside that cycle
    const end = full ? new Date(b.end.getTime() - 864e5) : new Date(b.start.getFullYear(), b.start.getMonth(), b.start.getDate() + Math.round(use) - 1);
    out.push({ ym: p, days: Math.round(use), n, full, start: isoDay(b.start), end: isoDay(end), amt: Math.max(0, essFor(s, rate, p).total * Math.min(1, use / n) - paid) });
    left -= n; p = nextPeriod(p);
  }
  return out;
};
export const essNextDays = (s, rate, ym, days = NEXT_DAYS) => essNextParts(s, rate, ym, days).reduce((a, x) => a + x.amt, 0); // نصيب اليوم في شهر عادي × 10  // هدف الأمان من غير دين: كام شهر من أغلى وضع
/** الدورة اللي بعد ym */
export const nextPeriod = ym => { let [y, m] = ym.split('-').map(Number); m++; if (m > 12) { m = 1; y++; } return `${y}-${String(m).padStart(2, '0')}`; };
/** أغلى شهر أساسيات (بالدرهم) من كل أوضاع إنت ومراتك الممكنة، بالقيمة الكاملة (حتى المدفوع مقدّم) */
export function worstMonth(s, rate) {
  const no = new Set(s.noSit || []), sits = ['AED+AED', 'AED+EGP', 'EGP+EGP'].filter(k => !no.has(k));
  let best = { amount: 0, sit: sits[0] || 'AED+AED' };
  for (const k of sits) {
    const [me, wife] = k.split('+'), amount = s.essentials.reduce((a, e) => a + amtAt(e, { me, wife }) * rate(curOf(e)), 0);
    if (amount > best.amount) best = { amount, sit: k };
  }
  return best;
}
/**
 * تقسيم دخل واحد (كله بالدرهم): need = الناقص في الأساسيات، inc = دخل الدورة قبله، E = أساسيات الدورة،
 * debtOn = عليك دين، stab = اللي في الأمان، starter = شهر أساسيات (هدف الأمان وقت الدين)، cap = هدف الأمان من غير دين.
 */
export function splitIncome({ net, need, inc = 0, E, debtOn, stab = 0, starter = 0, cap = 0, date = '', debt = null, how = 'business' }) {
  const essentials = Math.min(net, Math.max(0, need)), rest = net - essentials;
  const at = Math.max(inc, E), b = allocate(at, E), a = allocate(at + rest, E);
  let growth = a.growth - b.growth, stability = a.stability - b.stability, reward = a.reward - b.reward, goal = 0, capped = false;
  const video = { growth, stability, reward, mode: allocate(at + rest, E).mode }; // نصيب كل بند بنسب الفيديو (قبل قواعد الدين)
  if (debtOn) {
    reward = Math.min(rest, net * FUN_DEBT);
    stability = 0; // وقت الدين الأمان صفر ونصيبه للدين: الأساسيات ماسكة الدورة دي + 10 أيام (طلب صاحب الحساب، 2026-11-20)
    growth = rest - reward - stability;
    // القبض اللي بيخلّص الدين: اللي يفضل بعد آخر سداد بيمشي على "الأمان الأول" (استثمار 10% والباقي للأمان لحد الهدف)
    if (debt != null && growth > debt + 0.5 && cap > 0 && stab < cap - 0.5 && (!date || date >= SAFE_FIRST_FROM)) {
      const extra = growth - debt, toSafe = Math.min(extra * (1 - INV_SAFE), cap - stab);
      stability = toSafe; growth = rest - reward - stability;
    }
  } else if (cap > 0 && stab < cap - 0.5 && rest > 0 && (!date || date >= SAFE_FIRST_FROM)) {
    // 🛟 الأمان الأول (طلب صاحب الحساب، 2026-12-04): من غير دين ولسه الأمان ما وصلش الـ5 شهور،
    // من اللي فاضل بعد الأساسيات (والصدقة): فلوس حرّة 5%، استثمار 10%، والباقي (85%) للأمان لحد الهدف،
    // واللي يفيض عنه للاستثمار. بعد ما الأمان يكمل: نسب الفيديو.
    reward = rest * FUN_SAFE;
    stability = Math.min(rest * (1 - FUN_SAFE - INV_SAFE), cap - stab);
    growth = rest - reward - stability; // الاستثمار 10% + أي فايض عن هدف الأمان
  } else if (cap > 0 && stab >= cap - 0.5 && rest > 0 && (!date || date >= GOAL_FROM)) {
    // 🏠🚗 مرحلة 3 (2026-12-14): الأمان كامل، فالتوزيع بنسب البيزنس أو الشغل وفيه نصيب للهدف
    const b3 = allocate3(at, E, how), a3 = allocate3(at + rest, E, how);
    growth = a3.growth - b3.growth; goal = a3.goal - b3.goal; reward = a3.reward - b3.reward; stability = 0; capped = true;
  } else if (cap > 0 && stab >= cap - 0.5 && stability > 0) { growth += stability; stability = 0; capped = true; }
  return { essentials, growth, stability, reward, goal, capped, video, rest, how };
}

export const spareAmount = (t, E) => (t.link ? E : (+t.monthly || 0)) * 12 + (+t.extra || 0);
export const lifeMonthly = (t, E) => (t.link ? E : (+t.monthly || 0));

export const holdingValue = (h, rate) =>
  (+h.amount || 0) * rate(h.cur) * (h.cur === 'XAU' ? (+h.karat || 24) / 24 : 1);

export const ymOf = d => d.slice(0, 7);

/** مفتاح دورة القبض: الدورة بتبدأ يوم القبض. تاريخ قبل يوم القبض يتبع دورة الشهر اللي فات. */
function rawPeriod(d, payday = 1) {
  let y = +d.slice(0, 4), m = +d.slice(5, 7);
  if (+d.slice(8, 10) < payday) { m--; if (m < 1) { m = 12; y--; } }
  return `${y}-${String(m).padStart(2, '0')}`;
}
/* 📅 المرتب جه بدري (طلب صاحب الحساب، 2026-12-02: "يوم القبض 5 بس قبضت يوم 1"): مرتب اتسجّل في آخر
   EARLY_DAYS أيام قبل يوم القبض بيفتح الدورة الجديدة من يومها، فالمرتب وكل اللي بعده يتحسبوا على الشهر
   الجديد، مش سلفة أو دخل زيادة في الشهر اللي خلص. tx.opens = false يلغي ده (مرتب متأخر من الشهر اللي فات). */
export const EARLY_DAYS = 10;
let EARLY = {}, earlyTx = null, earlyLen = -1, earlyPd = -1, earlySig = '';
export function earlyStarts(s, pd) {
  const out = {};
  for (const t of (s.full || s).tx || []) {
    if (t.type !== 'income' || t.kind !== 'salary' || t.opens === false || !t.date) continue;
    const nx = nextPeriod(rawPeriod(t.date, pd)), [y, m] = nx.split('-').map(Number);
    const gap = Math.round((new Date(y, m - 1, pd) - new Date(t.date + 'T00:00:00')) / 864e5);
    if (gap > 0 && (gap <= EARLY_DAYS || t.opens === true) && (!out[nx] || t.date < out[nx])) out[nx] = t.date;
  }
  return out;
}
function syncEarly(s, pd) {
  const tx = (s.full || s).tx; if (!Array.isArray(tx)) return;
  // cheap check first; the salary dates themselves catch an edited date
  if (tx === earlyTx && tx.length === earlyLen && pd === earlyPd) return;
  const sig = pd + '|' + tx.filter(t => t.kind === 'salary').map(t => t.date + (t.opens === false ? '!' : t.opens ? '+' : '')).join(',');
  earlyTx = tx; earlyLen = tx.length; earlyPd = pd;
  if (sig !== earlySig) { earlySig = sig; EARLY = earlyStarts(s, pd); }
}
export function periodOf(d, payday = 1) {
  const p = rawPeriod(d, payday), nx = nextPeriod(p);
  return EARLY[nx] && d >= EARLY[nx] && earlyPd === payday ? nx : p;
}
export const paydayOf = s => { const pd = Math.min(28, Math.max(1, Math.round(+s.payday) || 1)); if (s && s.tx) syncEarly(s, pd); return pd; };
/** أول وآخر يوم في دورة ym (end = أول يوم في الدورة اللي بعدها)، بعد حساب المرتب اللي جه بدري */
export function cycleBounds(s, ym) {
  const pd = paydayOf(s), [y, m] = ym.split('-').map(Number), nx = nextPeriod(ym);
  const start = EARLY[ym] ? new Date(EARLY[ym] + 'T00:00:00') : new Date(y, m - 1, pd);
  const end = EARLY[nx] ? new Date(EARLY[nx] + 'T00:00:00') : new Date(y, m, pd);
  const days = Math.max(1, Math.round((end - start) / 864e5)), normal = Math.round((new Date(y, m, pd) - new Date(y, m - 1, pd)) / 864e5);
  // k = أيام الدورة الفعلية ÷ أيام شهر عادي (طلب صاحب الحساب، 2026-12-02: "الحساب بعدد الأيام، الشهر + 3 أيام"):
  // دورة بدأت بدري بالمرتب بقت أطول، فأساسياتها = نصيب اليوم × أيامها؛ والدورة اللي قبلها قصرت بنفس الأيام
  return { start, end, days, normal, k: days / normal, early: EARLY[ym] || null };
}

const isoDay = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** يوم ما بدأت تمشي على النظام: s.since لو متحدد، وإلا أول معاملة، وإلا النهارده. */
export const sinceOf = s => s.since || s.tx.reduce((a, t) => (!a || t.date < a ? t.date : a), '') || isoDay(new Date());
/** أول دورة بتتحسب بالأيام: لو بدأت في نص الدورة، أساسياتها = نصيب اليوم × الأيام اللي فاضلة فيها. */
export function cycleInfo(s, period) {
  const pd = paydayOf(s), { start, end, days } = cycleBounds(s, period);
  const since = sinceOf(s);
  if (periodOf(since, pd) !== period) return { days, left: days, f: 1, since: null };
  const left = Math.min(days, Math.max(1, Math.round((end - new Date(since + 'T00:00:00')) / 864e5)));
  return { days, left, f: left / days, since: left < days ? since : null };
}

/** الديون كقايمة (كارت، قرض، سلفة…). البيانات القديمة كان فيها دين واحد في s.debt. */
export function debtList(s) {
  if (Array.isArray(s.debts)) return s.debts;
  return s.debt && +s.debt.balance > 0 ? [{ id: 'd0', name: s.debt.name || 'الدين', kind: 'card', balance: +s.debt.balance }] : [];
}

/*
 * إنت شخص واحد (طلب صاحب الحساب، 2026-11-19، بدل "كل دولة لوحدها"): دخل كل العملات بيتجمع
 * قصاد أساسيات البلدين مع بعض، ولو فيه دين نصيب النمو كله بيروح للدين الأول، أيًا كانت عملة الدخل.
 * الفلوس نفسها بتفضل في محفظة عملتها (الجنيه في محفظة الجنيه) لحد ما تحوّلها بمعاملة "transfer".
 */
/** الدول اللي ليها أي حاجة في البيانات */
export function countries(s) {
  const set = new Set();
  s.essentials.forEach(e => set.add(curOf(e))); debtList(s).forEach(d => set.add(curOf(d)));
  s.holdings.forEach(h => set.add(homeOf(h)));
  s.tx.forEach(t => { set.add(curOf(t)); if (t.to) set.add(t.to); });
  set.delete('XAU');
  return set.size ? [...set] : ['AED'];
}
/** نسخة من البيانات فيها دولة واحدة بس (نفس العناصر، مش نسخ منها) — للعرض بس: replay بيحسب على
 *  الكل (full) وبعدين بيطلّع نصيب الدولة دي بس (project) */
export function slice(s, c) {
  return {
    ...s, only: c, full: s,
    since: sinceOf(s),
    essentials: s.essentials.filter(e => curOf(e) === c),
    debts: debtList(s).filter(d => curOf(d) === c),
    holdings: s.holdings.filter(h => homeOf(h) === c),
    tx: s.tx.filter(t => curOf(t) === c || t.to === c),
  };
}

/*
 * 🔒 A recorded split stays as it was (owner, 2026-12-20: "a written page is closed"). Without this, a new exchange rate, an item
 * edited later or moving country re-split old incomes and moved the debts. tx.snap keeps what the engine gave when it was saved
 * (AED, and each debt in its own currency). It counts only while the transaction itself is unchanged (sig): editing it splits it again.
 */
export const txSig = t => JSON.stringify([t.type, t.date, t.amount, t.cur, t.rate, t.kind, t.sad, t.extraDays, t.ov, t.debtPlan, t.bucket, t.toBucket, t.to, t.toAmount, t.toRate, t.debt, t.dir].map(x => x ?? null));
export const needsSnap = t => t.type === 'income' || t.type === 'essout' || t.type === 'debtpay' || t.type === 'debtadj' || (t.type === 'transfer' && (t.toBucket || t.bucket) === 'essentials');
export const snapOk = t => !!t.snap && (t.snap.ok === true || t.snap.sig === txSig(t));
export function snapOf(t, row) {
  const z = { sig: txSig(t), r: row.r };
  if (t.type === 'income') return { ...z, d: { ...row.d }, sad: row.sadaqa, sp: row.sadPaused, on: row.debtOn, E: row.E, En: row.Enext, debtPay: row.debtPay, pay: row.payN, moved: row.moved };
  if (t.type === 'debtpay' || t.type === 'debtadj') return { ...z, pay: row.payN || {}, n: row.nat };
  return { ...z, spread: row.spread || null };
}
/** the same snapshot with its AED numbers in another base currency (k = 1 / its rate), for the country / main-currency views */
export function snapIn(z, k) {
  const m = o => o && Object.fromEntries(Object.entries(o).map(([a, v]) => [a, typeof v === 'number' ? v * k : v]));
  const pay = o => o && Object.fromEntries(Object.entries(o).map(([id, v]) => [id, { a: v.a * k, n: v.n }]));
  const out = { ...z, ok: true, r: z.r * k };
  for (const f of ['sad', 'E', 'En', 'debtPay', 'moved']) if (z[f] != null) out[f] = z[f] * k;
  if (z.d) out.d = m(z.d); if (z.pay) out.pay = pay(z.pay);
  if (z.spread) out.spread = { ...m(z.spread), paidTo: m(z.spread.paidTo), payN: pay(z.spread.payN) };
  return out;
}
/** From this cycle on, a new cycle starts with what is really left (put in − spent). The cycles before keep the old sum
 *  (put in − budget), because the balances of December 2026 were already matched to the bank by hand. */
export const CARRY_FROM = '2027-01';

/** يعيد تشغيل كل المعاملات بالترتيب ويطلع الأرصدة والتوزيعات. rate(cur) = كام درهم للوحدة.
 *  الحساب على كل البيانات مرة واحدة (إنت شخص واحد)؛ s.only لنسخة دولة واحدة لو حد طلبها. */
export function replay(s, rate) {
  if (s.full && s.only) return project(replayOne(s.full, rate, null), s, rate);
  return replayOne(s, rate, null);
}

/** نصيب دولة واحدة (v = slice) من الحساب المجمّع R: محفظتها، أساسياتها، ديونها، ودخلها هي بس */
function project(R, v, rate) {
  const c = v.only, pd = paydayOf(v);
  const w = R.bal[c] || { growth: 0, stability: 0, reward: 0, sadaqa: 0, goal: 0 };
  const spareHold = v.holdings.filter(h => h.spare).reduce((a, h) => a + holdingValue(h, rate), 0);
  const holdGrowth = v.holdings.filter(h => !h.spare).reduce((a, h) => a + holdingValue(h, rate), 0);
  const ids = new Set(v.debts.map(d => d.id));
  const debts = Object.fromEntries(Object.entries(R.debts).filter(([id]) => ids.has(id)));
  const debt = Object.values(debts).reduce((a, d) => a + (d.on ? d.left : 0), 0);
  const months = {};
  for (const [ym, m] of Object.entries(R.months)) months[ym] = {
    income: 0, gross: 0, sadaqa: 0, sadGiven: 0, essAlloc: 0, essSpent: 0, rewardSpent: 0, items: {}, mode: m.mode,
    essNat: 0, // فلوس الأساسيات اللي معاك بعملة الدولة نفسها (من غير فرق سعر من يوم الدخل)
    E: essCycle(v, rate, ym), f: m.f, empty: m.empty, ahead: m.ahead, aheadDays: m.aheadDays, alloc: { growth: 0, stability: 0, reward: 0, debt: 0, goal: 0 },
  };
  for (const t of v.tx) {
    const r = R.rows[t.id], mo = months[periodOf(t.date, pd)];
    if (!r || !mo) continue;
    if (t.type === 'transfer') { // تحويل من/لأساسيات الدولة دي
      if (curOf(t) === c && t.bucket === 'essentials') { mo.essAlloc -= r.aed; mo.essNat -= +t.amount || 0; }
      if (t.to === c && (t.toBucket || t.bucket) === 'essentials') { mo.essAlloc += r.inAED; mo.essNat += +t.toAmount || 0; }
      continue;
    }
    if (curOf(t) !== c) continue;
    if (t.type === 'income') {
      mo.income += r.net; mo.gross += r.aed; mo.sadaqa += r.sadaqa; mo.essAlloc += r.d.essentials; mo.essNat += r.d.essentials / r.r;
      mo.alloc.growth += r.invest; mo.alloc.debt += r.debtPay; mo.alloc.stability += r.d.stability; mo.alloc.reward += r.d.reward; mo.alloc.goal += r.d.goal || 0;
    } else if (t.type === 'debtpay' && t.bucket === 'essentials') { // سداد دين من الأساسيات: بيطلع من فلوسها زي التحويل
      mo.essAlloc -= r.aed; mo.essNat -= +t.amount || 0;
    } else if (t.type === 'essadj') { // 🧮 تصحيح رصيد الأساسيات مع البنك
      const d = t.dir === -1 ? -1 : 1; mo.essAlloc += d * r.aed; mo.essNat += d * (+t.amount || 0);
    } else if (!['transfer', 'debtpay', 'debtadj', 'invest', 'divest', 'essout', 'essadj'].includes(t.type)) {
      if (t.bucket === 'essentials') { mo.essSpent += r.aed; mo.essNat -= +t.amount || 0; if (t.item) mo.items[t.item] = (mo.items[t.item] || 0) + r.aed; }
      else if (t.bucket === 'reward') mo.rewardSpent += r.aed;
      else if (t.bucket === 'sadaqa') mo.sadGiven += r.aed;
    }
  }
  // الترحيل بعملة الدولة: اللي فاضل فوق أساسيات الدورة بيكمّل في اللي بعدها
  let prev = null, prevYm = '';
  const movedNat = k => (R.moves || []).reduce((a, mv) => a + (mv.cur === c && mv.ym === k ? mv.nat : 0), 0);
  for (const ym of Object.keys(months).sort()) {
    const m = months[ym];
    // essNat already has the spending taken out, so from CARRY_FROM the budget is not taken a second time (only for a cycle with nothing logged)
    if (prev) { const cn = ym >= CARRY_FROM ? Math.max(0, prev.essNat - movedNat(prevYm) - (prev.empty ? prev.E / rate(c) : 0)) : Math.max(0, prev.essNat - prev.E / rate(c)); m.essNat += cn; m.essAlloc += cn * rate(c); m.carry = cn * rate(c); }
    prev = m; prevYm = ym;
  }
  for (const mv of R.moves || []) if (mv.cur === c && months[mv.ym]) {
    const m = months[mv.ym]; m.essNat -= mv.nat; m.essAlloc -= mv.aed;
    if (mv.kind === 'spread') { m.alloc.debt += mv.debtPay; m.alloc.growth += mv.invest; m.alloc.stability += mv.stability; m.alloc.reward += mv.reward; m.alloc.goal += mv.goal || 0; m.spread = (m.spread || 0) + mv.aed; }
    else { m.alloc.stability += mv.aed; m.toSafety = (m.toSafety || 0) + mv.aed; }
  }
  return {
    E: essFor(v, rate, periodOf(isoDay(new Date()), pd)).total, bal: { [c]: w }, months, rows: R.rows, debt, debts,
    paid: Object.values(debts).reduce((a, d) => a + d.paid, 0), lastSpare: R.lastSpare, safe: R.safe, starter: R.starter, worst: R.worst, spareHold, holdGrowth, all: R,
    sadaqaAED: w.sadaqa * rate(c), growthAED: w.growth * rate(c) + holdGrowth, stabilityAED: w.stability * rate(c) + spareHold, rewardAED: w.reward * rate(c), goalAED: (w.goal || 0) * rate(c),
  };
}

function replayOne(s, rate, home) {
  const nowYm = periodOf(isoDay(new Date()), paydayOf(s));
  const E = essFor(s, rate, nowYm).total; // أساسيات الدورة الحالية (حسب مكانك)
  const bal = {};
  const wallet = c => (bal[c] ??= { growth: 0, stability: 0, reward: 0, sadaqa: 0, goal: 0 });
  wallet('AED'); // كل محفظة بتفضل ظاهرة حتى لو مفيش دخل فيها (عندها أساسيات أو ديون أو أصول)
  if (home) wallet(home); else countries(s).forEach(wallet);
  const months = {};
  // اللي فاضل في الأساسيات آخر الدورة (اتحط للدورة الجاية وقت الدين) بيترحّل لبداية الدورة الجديدة
  // essCur: فلوس الأساسيات بعملتها (الجنيه جنيه والدرهم درهم)، عشان لما زيادة تتنقل للأمان تتنقل من العملة الصح
  let lastMo = null;
  const essCur = {}, moves = [];
  const essAED = () => Object.entries(essCur).reduce((a, [c, v]) => a + v * rate(c), 0);
  // من غير دين: أي فلوس في الأساسيات فوق أساسيات الدورة دي بتتنقل للأمان (طلب صاحب الحساب، 2026-11-20)
  const toSafety = (mo, ym, amt, date) => {
    if (!(amt > 0.5)) return 0;
    let left = amt;
    for (const c of Object.keys(essCur).sort((a, b) => essCur[b] * rate(b) - essCur[a] * rate(a))) {
      if (left <= 0.005) break;
      const x = Math.min(left, Math.max(0, essCur[c] * rate(c)));
      if (x <= 0.005) continue;
      essCur[c] -= x / rate(c); wallet(c).stability += x / rate(c); left -= x;
      moves.push({ ym, date, cur: c, aed: x, nat: x / rate(c) });
    }
    const done = amt - left; mo.essAlloc -= done; mo.toSafety = (mo.toSafety || 0) + done; mo.alloc.stability += done;
    return done;
  };
  let lastYm = '';
  const month = (ym, date) => {
    if (months[ym]) return months[ym];
    // cycles with nothing logged in them are opened too, one by one, so their budget is taken out
    if (lastMo && ym > lastYm) for (let p = nextPeriod(lastYm); p < ym; p = nextPeriod(p)) if (p >= CARRY_FROM) month(p, date);
    // what the last cycle leaves: from CARRY_FROM the real money (put in − spent); a cycle with nothing logged at all = its budget was spent
    const real = ym >= CARRY_FROM && lastMo && !lastMo.empty;
    const carry = lastMo ? Math.max(0, lastMo.essAlloc - (real ? lastMo.essSpent : lastMo.Ec ?? lastMo.E)) : 0, ahead = Math.min(carry, lastMo?.ahead || 0);
    const prevDays = lastMo?.aheadDays;
    // فلوس الأساسيات اللي معاك بتقل بأساسيات الدورة اللي خلصت (اتصرفت)، بنفس نسبة كل عملة
    const tot = essAED(), keep = tot > 0.005 ? Math.min(1, carry / tot) : 0;
    for (const c of Object.keys(essCur)) essCur[c] *= keep;
    lastMo = months[ym] = {
      income: 0, gross: 0, sadaqa: 0, sadGiven: 0, essAlloc: carry, carry, empty: true, essSpent: 0, rewardSpent: 0, items: {}, mode: 'A', E: essCycle(s, rate, ym), f: cycleInfo(s, ym).f,
      alloc: { growth: 0, stability: 0, reward: 0, debt: 0, goal: 0 },
    };
    // the extra days an income asked to keep (tx.extraDays) stay for the new cycle; only the rest goes to Safety (owner, 2026-12-16)
    lastYm = ym; lastMo.aheadDays = Math.max(0, (prevDays || 0) - cycleBounds(s, ym).normal);
    if (ahead > lastMo.E + 0.005) lastMo.ahead = ahead - lastMo.E; // held for more than this cycle: the rest stays for the one after
    if (debt <= 0.5) toSafety(lastMo, ym, carry - ahead, date); // من غير دين: اللي اترحّل كله زيادة، يروح للأمان
    return lastMo;
  };
  const spareHold = s.holdings.filter(h => h.spare).reduce((a, h) => a + holdingValue(h, rate), 0);
  // أهداف الأمان أوتوماتيك: شهر أساسيات البلدين (وقت الدين)، و5 شهور × أغلى وضع (من غير دين). بتتحدث مع أي تغيير في البنود
  const worst = worstMonth(s, rate), starter = E, safe = safeTarget(s, rate, worst.amount), lastSpare = safe.aed;
  const stabAED = () => Object.entries(bal).reduce((a, [c, w]) => a + w.stability * rate(c), 0) + spareHold;
  // 🔀 فلوس طالعة من الأساسيات بتتوزّع بنفس قاعدة الدخل بالظبط (طلب صاحب الحساب، 2026-11-25):
  // الأساسيات بس ليها سقف (الدورة دي + 10 أيام وقت الدين)، فأي حاجة فوقه بتتقسم كأنها دخل والأساسيات متغطية:
  // نصيب النمو للدين الأول ثم الاستثمار، والأمان والفلوس الحرّة بنسبهم. المحافظ التانية ما لهاش سقف.
  const spread = (mo, ym, cur, amt, date, fz) => {
    const x = fz ? fz.aed : Math.min(Math.max(0, amt), Math.max(0, (essCur[cur] || 0) * rate(cur)));
    if (!(x > 0.5)) return null;
    const r = rate(cur), debtOn = debt > 0.5;
    const sp = fz ? { growth: fz.debtPay + fz.invest, stability: fz.stability, reward: fz.reward, goal: fz.goal || 0 } : splitIncome({ net: x, need: 0, inc: mo.income, E: mo.E || essCycle(s, rate, ym), debtOn, stab: stabAED(), starter, cap: lastSpare, date, debt });
    const paidTo = {}, payN = {}, debtPay = payDebts(fz ? fz.debtPay : Math.min(sp.growth, debt), paidTo, payN, null, fz?.payN);
    debt = debtLeft();
    const invest = sp.growth - debtPay, w = wallet(cur);
    w.growth += invest / r; w.stability += sp.stability / r; w.reward += sp.reward / r; w.goal += sp.goal / r;
    essCur[cur] -= x / r; mo.essAlloc -= x; mo.spread = (mo.spread || 0) + x;
    mo.alloc.debt += debtPay; mo.alloc.growth += invest; mo.alloc.stability += sp.stability; mo.alloc.reward += sp.reward; mo.alloc.goal += sp.goal;
    moves.push({ ym, date, cur, aed: x, nat: x / r, kind: 'spread', debtPay, invest, stability: sp.stability, reward: sp.reward, goal: sp.goal });
    return { aed: x, debtPay, invest, stability: sp.stability, reward: sp.reward, goal: sp.goal, paidTo, payN };
  };
  const essCap = ym => essCycle(s, rate, ym) + Math.max(debt > 0.5 ? essNextDays(s, rate, ym) : 0, months[ym]?.ahead || 0); // سقف الأساسيات (the held days already include the 10)

  // كل دين بيتحسب من يوم ما اتضاف (since)، عشان الدخل اللي قبله ما يتحسبش إنه سدّده.
  // والسداد من نصيب النمو بيروح للديون بترتيب القايمة: الأول يخلص الأول.
  // what is left is kept in the debt's own currency (nat), so a new exchange rate never changes how much of it was paid (2026-12-20)
  const dl = debtList(s).map(d => { const q = rate(curOf(d)) || 1; return { id: d.id, cur: curOf(d), q, bal: (+d.balance || 0) * q, since: d.since || '', nat: 0, on: false, get left() { return this.nat * q; }, set left(v) { this.nat = v / q; } }; });
  // pay `amt` (base money) off the debts: frozen = what each one got when it was recorded; plan = the debts picked for this income; then the list order
  const payDebts = (amt, paidTo, payN, plan, frozen) => {
    let pay = amt, used = 0;
    const put = (x, a, n) => { x.nat = Math.max(0, x.nat - n); if (x.nat * x.q < 0.005) x.nat = 0; pay -= a; used += a; paidTo[x.id] = (paidTo[x.id] || 0) + a; const z = payN[x.id] ??= { a: 0, n: 0 }; z.a += a; z.n += n; };
    if (frozen) for (const [id, z] of Object.entries(frozen)) { const x = dl.find(y => y.on && y.id === id); if (!x || !(z.n > 0) || !(x.nat > 0)) continue; const n = Math.min(x.nat, z.n); put(x, z.a * n / z.n, n); }
    if (frozen && pay < 0.01) return used;
    for (const q of Array.isArray(plan) ? plan : []) { const x = dl.find(z => z.on && z.id === q.id); if (!x || pay <= 0) continue; const y = Math.min(pay, x.left, +q.amt > 0 ? +q.amt : Infinity); if (y > 0) put(x, y, y / x.q); }
    for (const x of dl) if (x.on && pay > 0) { const y = Math.min(pay, x.left); if (y > 0) put(x, y, y / x.q); }
    return used;
  };
  const owe = date => { for (const d of dl) if (!d.on && (!d.since || d.since <= date)) { d.on = true; d.left = d.bal; } };
  const debtLeft = () => dl.reduce((a, d) => a + d.left, 0);
  owe('');
  let debt = debtLeft();
  const rows = {};
  const sorted = s.tx.map((t, i) => [t, i]).sort((a, b) => a[0].date.localeCompare(b[0].date) || a[1] - b[1]);

  // 👛 wal = the wallets as they really are, entry by entry (2026-12-20): what was spent in a currency that had no money came out of the
  // biggest wallet of the same pocket ON THAT DAY, so a later transfer arrives whole and is not eaten by old spending. Totals are the same as bal/essCur.
  const wal = {}, was = {}, WB = ['essentials', 'growth', 'stability', 'reward', 'goal'];
  const syncWal = () => {
    for (const c of new Set([...Object.keys(bal), ...Object.keys(essCur)])) { const w = wal[c] ??= { essentials: 0, growth: 0, stability: 0, reward: 0, goal: 0 }, o = was[c] ??= { ...w, essentials: 0, growth: 0, stability: 0, reward: 0, goal: 0 };
      for (const b of WB) { const v = (b === 'essentials' ? essCur[c] : bal[c]?.[b]) || 0; w[b] += v - o[b]; o[b] = v; } }
    const cs = Object.keys(wal);
    for (const b of WB) for (const c of cs) while (wal[c][b] < -0.005) {
      const r = cs.filter(x => x !== c && wal[x][b] > 0.005).sort((x, y) => wal[y][b] * rate(y) - wal[x][b] * rate(x))[0]; if (!r) break;
      const v = Math.min(-wal[c][b] * rate(c), wal[r][b] * rate(r)); wal[c][b] += v / rate(c); wal[r][b] -= v / rate(r); if (Math.abs(wal[c][b]) < 0.005) wal[c][b] = 0; if (Math.abs(wal[r][b]) < 0.005) wal[r][b] = 0;
    }
  };
  for (const [tx] of sorted) {
    syncWal(); owe(tx.date); debt = debtLeft();
    const mo = month(periodOf(tx.date, paydayOf(s)), tx.date);
    mo.empty = false;
    const fz = snapOk(tx) ? tx.snap : null, r = fz?.r || tx.rate || rate(curOf(tx)); // 🔒 fz = the split as it was recorded
    const aed = tx.amount * r;
    if (tx.type === 'transfer') { // من بند في عملة لبند (نفسه أو غيره) في عملة تانية
      // الأساسيات مش محفظة: فلوسها هي "اللي اتخصص للأساسيات الشهر ده" (essAlloc)، فالتحويل منها/ليها بيعدّله
      // الدهب (XAU) مش محفظة: الجرامات بتتشال/بتتضاف على الحتة نفسها في s.holdings وقت التحويل
      const tb = tx.toBucket || tx.bucket, inAED = (+tx.toAmount || 0) * (tx.toRate || rate(tx.to));
      if (curOf(tx) === 'XAU') { /* بيع دهب: الحتة نفسها اتنقصت */ } else if (tx.bucket === 'essentials') { mo.essAlloc -= aed; essCur[curOf(tx)] = (essCur[curOf(tx)] || 0) - (+tx.amount || 0); } else wallet(curOf(tx))[tx.bucket] -= tx.amount;
      if (tx.to === 'XAU') { /* شراء دهب: الحتة اتزوّدت */ } else if (tb === 'essentials') { mo.essAlloc += inAED; essCur[tx.to] = (essCur[tx.to] || 0) + (+tx.toAmount || 0); } else wallet(tx.to)[tb] += +tx.toAmount || 0;
      let sprd = null;
      if (fz && tb === 'essentials') { if (fz.spread) sprd = spread(mo, periodOf(tx.date, paydayOf(s)), tx.to, 0, tx.date, fz.spread); }
      else if (tb === 'essentials' && tx.to !== 'XAU' && tx.date >= SPREAD_FROM) { const ym = periodOf(tx.date, paydayOf(s)); sprd = spread(mo, ym, tx.to, Math.min(inAED, mo.essAlloc - essCap(ym)), tx.date); }
      rows[tx.id] = { aed, r, transfer: true, inAED, spread: sprd };
      continue;
    }
    // استثمار مش مصروف: الفلوس بتخرج من محفظة البند (النمو) وبتدخل أصل في s.holdings (اللي بيتحسب
    // في نفس البند بقيمته)، فالإجمالي ما بيقلّش. والبيع (divest) العكس: الفلوس بترجع للمحفظة.
    // سداد دين من محفظة (غالبًا بعد تحويل من عملة تانية): الفلوس بتخرج من البند وبتنزّل الدين نفسه
    // ➕➖ تعديل على دين: فوايد، غرامة، أو تصحيح (طلب صاحب الحساب، 2026-11-25): بيتسجل في السجل ويتمسح زي أي معاملة
    if (tx.type === 'debtadj') {
      owe(tx.date);
      const x = dl.find(y => y.id === tx.debt) || dl[0];
      const nat = fz?.n ?? (x ? (curOf(tx) === x.cur ? +tx.amount || 0 : aed / x.q) : 0); // in the debt's own currency
      if (x) { if (!x.on) { x.on = true; x.left = x.bal; } const was = x.nat; x.nat = Math.max(0, x.nat + (tx.dir === -1 ? -1 : 1) * nat); x.add = (x.add || 0) + (x.nat - was) * x.q; }
      debt = debtLeft();
      rows[tx.id] = { aed, r, nat, debtadj: true, dir: tx.dir === -1 ? -1 : 1 };
      continue;
    }
    if (tx.type === 'essadj') { // 🧮 الأساسيات اتصحّحت على رقم البنك الحقيقي (رتّب فلوسي): بتزوّد أو بتقلّل فلوسها من غير ما تتوزّع
      const d = tx.dir === -1 ? -1 : 1; mo.essAlloc += d * aed; essCur[curOf(tx)] = (essCur[curOf(tx)] || 0) + d * (+tx.amount || 0);
      rows[tx.id] = { aed, r, essadj: true, dir: d };
      continue;
    }
    if (tx.type === 'essout') { // 🔀 وزّعت زيادة الأساسيات بالقاعدة العادية
      const sprd = fz && !fz.spread ? null : spread(mo, periodOf(tx.date, paydayOf(s)), curOf(tx), aed, tx.date, fz?.spread);
      rows[tx.id] = { aed, r, essout: true, spread: sprd };
      continue;
    }
    if (tx.type === 'debtpay') {
      if (tx.bucket === 'essentials') { mo.essAlloc -= aed; essCur[curOf(tx)] = (essCur[curOf(tx)] || 0) - (+tx.amount || 0); } // سداد من الأساسيات: بيطلع من فلوسها
      else wallet(curOf(tx))[tx.bucket || 'growth'] -= tx.amount;
      let pay = aed; const paidTo = {}, payN = {};
      for (const x of dl) if (x.on && pay > 0.0001 && (!tx.debt || x.id === tx.debt)) {
        const z = fz?.pay?.[x.id], k = z && z.n > 0 ? z.a / z.n : curOf(tx) === x.cur ? r : x.q; // paid in the debt's own currency: 1,200 paid is 1,200 off
        const n = Math.min(x.nat, pay / k), y = n * k; if (!(n > 0)) continue;
        x.nat -= n; if (x.nat * x.q < 0.005) x.nat = 0; pay -= y; paidTo[x.id] = y; payN[x.id] = { a: y, n };
      }
      debt = debtLeft();
      rows[tx.id] = { aed, r, debtpay: true, paidTo, payN };
      continue;
    }
    if (tx.type === 'invest' || tx.type === 'divest') {
      wallet(curOf(tx))[tx.bucket || 'growth'] += (tx.type === 'invest' ? -1 : 1) * tx.amount;
      rows[tx.id] = { aed, r, invest: true };
      continue;
    }
    if (tx.type === 'income') {
      // أساسيات الدولة دي وقت الدخل: Ecur (بعملتها) في المعاملات الجديدة؛ القديمة كان فيها E بالدرهم للكل
      // من دورة نوفمبر 2026 (يوم ما بدأ حساب المكان) الأساسيات بتتحسب حسب إنت ومراتك فين يوم بيوم،
      // فأي تغيير في المكان بيأثر على الشهر ده على طول. Efix = البنود الثابتة وقت الدخل.
      // الدورات اللي قبل كده فضلت على الصورة اللي اتسجلت وقتها (Ecur/E) عشان التاريخ ما يتغيّرش.
      const ym = periodOf(tx.date, paydayOf(s)), live = ym >= periodOf(LOCATION_FROM, paydayOf(s));
      // (Efix القديم كان أساسيات عملة الدخل بس، فمش بيتحسب في الدورات دي: الأساسيات كلها مع بعض)
      const Elive = live ? essCycle(s, rate, ym) : (tx.Efix != null ? tx.Efix * rate(curOf(tx)) + essFor(s, rate, ym).dyn
          : tx.Ecur != null ? tx.Ecur * rate(curOf(tx)) : curOf(tx) === 'AED' && tx.E != null ? tx.E * rate('AED') : E) * mo.f;
      // الصدقة بتطلع الأول من أي دخل، والتوزيع بيتم على الباقي — إلا لو عليك دين:
      // سداد الدين أولى من صدقة التطوّع (طلب صاحب الحساب، 2026-11-19)، فبتقف لحد ما الدين يخلص
      const Etx = fz ? fz.E : Elive;
      const sadPaused = fz ? !!fz.sp : debt > SAD_DEBT * rate('AED') && +tx.sad > 0, debtOn = fz ? !!fz.on : debt > 0.5;
      const sad = fz ? fz.sad : sadPaused ? 0 : aed * Math.min(100, Math.max(0, +tx.sad || 0)) / 100, net = aed - sad;
      // الأساسيات بتاخد الناقص بس: الهدف ناقص اللي اتخصص لها فعلًا الدورة دي (من دخل أو تحويل ليها، ناقص اللي اتحوّل منها)،
      // مش ناقص الدخل بس (طلب صاحب الحساب، 2026-11-20: كانت بتاخد تاني وهي مليانة من تحويل).
      // الباقي بيتقسم بنفس نسب الفيديو بالظبط، كأن الأساسيات اتملت.
      // وقت الدين: الأساسيات تغطي الدورة دي + 10 أيام من الجاية عشان ما ترجعش تستلف (طلب صاحب الحساب، 2026-11-20). من غير دين: الدورة دي بس.
      // owner, 2026-12-16: each income can choose how many days of the next cycle to hold (10, a whole month, any number, or none): tx.extraDays
      const xd = tx.date >= RES_FROM ? (debtOn ? resDays(stabAED()) : 0) : tx.extraDays != null ? Math.max(0, +tx.extraDays || 0) : debtOn ? NEXT_DAYS : 0;
      const Enext = fz ? fz.En : xd > 0 ? essNextDays(s, rate, ym, xd) : 0, target = Etx + Enext, held = mo.essAlloc, stabBefore = stabAED(), debtBefore = debt;
      const nY = nextPeriod(ym), ci = cycleInfo(s, ym), why = { held, stabBefore, debtBefore, Enext, xd, nextParts: xd > 0 ? essNextParts(s, rate, ym, xd) : [], nextFull: essFor(s, rate, nY).total, nextDays: cycleBounds(s, nY).normal, monthDays: cycleBounds(s, ym).normal, Efull: essFor(s, rate, ym).total, Efull1: essFor({ ...s, essentials: s.essentials.filter(e => e.full1) }, rate, ym).total, cycDays: ci.days, cycLeft: ci.left, f: mo.f };
      const sp = splitIncome({ net, need: target - mo.essAlloc, inc: mo.income, E: Etx, debtOn, stab: stabAED(), starter, cap: lastSpare, date: tx.date, debt, how: howOf(tx) });
      const toEss = fz ? fz.d.essentials : sp.essentials, capped = sp.capped;
      const shown = allocate(mo.income + net, Etx); // الوضع (A/B/C) بالدخل الحقيقي، للشرح
      const d = { essentials: toEss, growth: sp.growth, stability: sp.stability, reward: sp.reward, goal: sp.goal };
      // أرقام عدّلها صاحب الحساب في شاشة التوزيع قبل التسجيل (بالدرهم). الباقي كله بيروح للنمو (الدين ثم الاستثمار)
      if (fz) Object.assign(d, fz.d); else if (tx.ov) {
        for (const k of ['essentials', 'reward', 'stability', 'goal']) if (tx.ov[k] != null) d[k] = Math.max(0, +tx.ov[k] || 0);
        let over = d.essentials + d.reward + d.stability + d.goal - net;
        if (over > 0) { const cut = Math.min(over, d.stability); d.stability -= cut; over -= cut; const cg = Math.min(over, d.goal); d.goal -= cg; over -= cg; d.reward -= Math.min(over, d.reward); }
        d.growth = Math.max(0, net - d.essentials - d.reward - d.stability - d.goal);
      }
      // owner, 2026-11-28: the income can name which debts it pays and how much (tx.debtPlan: [{ id, amt }] in AED), the rest in list order
      const paidTo = {}, payN = {}, debtPay = payDebts(fz ? fz.debtPay : Math.min(d.growth, debt), paidTo, payN, tx.debtPlan, fz?.pay); // كل دين خد كام من الدخل ده
      debt = debtLeft();
      const invest = d.growth - debtPay;
      const w = wallet(curOf(tx));
      w.growth += invest / r; w.stability += d.stability / r; w.reward += d.reward / r; w.goal += d.goal / r; w.sadaqa += sad / r;
      mo.income += net; mo.gross += aed; mo.sadaqa += sad; mo.essAlloc += d.essentials; mo.mode = shown.mode; mo.E = Elive; mo.Ec = Etx;
      essCur[curOf(tx)] = (essCur[curOf(tx)] || 0) + d.essentials / r;
      if (xd > 0) { mo.ahead = Math.max(mo.ahead || 0, Math.min(Enext, mo.essAlloc - Etx)); mo.aheadDays = Math.max(mo.aheadDays || 0, xd); }
      // the days an earlier income holds are not "extra", even when this income asked for fewer days (2026-12-20)
      const moved = fz ? toSafety(mo, ym, fz.moved || 0, tx.date) : debtOn ? 0 : toSafety(mo, ym, mo.essAlloc - Etx - Math.max(Enext, mo.ahead || 0), tx.date); // من غير دين: الزيادة في الأساسيات للأمان
      mo.alloc.growth += invest; mo.alloc.debt += debtPay; mo.alloc.stability += d.stability; mo.alloc.reward += d.reward; mo.alloc.goal += d.goal;
      rows[tx.id] = {
        aed, net, sadaqa: sad, sadPaused, r, d, debtPay, paidTo, payN, invest, capped, mode: shown.mode, modeBefore: allocate(mo.income - net, Etx).mode, essCovered: toEss < Math.min(net, Math.max(0, target - (mo.income - net))) - 0.5, debtOn, target, starter, moved, // الأساسيات كانت متغطية (من تحويل) فخدت أقل من العادي
        incomeAfter: mo.income, E: Etx, debtAfter: debt, deficit: Math.max(0, Etx - mo.essAlloc), ...why, video: sp.video, rest: sp.rest, ov: !!tx.ov, how: sp.how,
      };
    } else {
      if (tx.bucket === 'essentials') {
        mo.essSpent += aed; essCur[curOf(tx)] = (essCur[curOf(tx)] || 0) - (+tx.amount || 0);
        if (tx.item) mo.items[tx.item] = (mo.items[tx.item] || 0) + aed;
      } else {
        wallet(curOf(tx))[tx.bucket] -= tx.amount;
        if (tx.bucket === 'reward') mo.rewardSpent += aed;
        if (tx.bucket === 'sadaqa') mo.sadGiven += aed;
      }
      rows[tx.id] = { aed, r };
    }
  }

  // a new cycle starts by itself, even before anything is logged in it
  if (lastMo && nowYm > lastYm && nowYm >= CARRY_FROM) month(nowYm, isoDay(new Date()));
  syncWal(); owe(isoDay(new Date())); debt = debtLeft();
  const debts = Object.fromEntries(dl.map(d => [d.id, { left: d.left, paid: d.on ? d.bal + (d.add || 0) - d.left : 0, added: d.add || 0, on: d.on }]));
  const sum = k => Object.entries(bal).reduce((a, [c, w]) => a + w[k] * rate(c), 0);
  const holdGrowth = s.holdings.filter(h => !h.spare).reduce((a, h) => a + holdingValue(h, rate), 0);
  return {
    E, bal, wal, months, rows, debt, debts, paid: dl.filter(d => d.on).reduce((a, d) => a + d.bal + (d.add || 0), 0) - debt, lastSpare, safe, starter, worst, moves, spareHold, holdGrowth,
    sadaqaAED: sum('sadaqa'),
    growthAED: sum('growth') + holdGrowth, stabilityAED: sum('stability') + spareHold, rewardAED: sum('reward'), goalAED: sum('goal'),
  };
}

/** الدخل الشهري المتوقع: متوسط آخر 3 شهور كاملة، ولو مفيش يبقى المرتب أو دخل الشهر الحالي. */
/** المتوسط (والدخل الجانبي) بيتحسب بس لما يبقى فيه 4 دورات خلصت فيها دخل؛ قبلها المرتب بس (طلب صاحب الحساب، 2026-11-20) */
/** من اليوم ده: التحويل للأساسيات فوق سقفها بيتوزّع لوحده بقاعدة الدخل (اللي قبله بيتوزّع بإيدك من زرار الزيادة) */
export const SPREAD_FROM = '2026-11-25';
export const AVG_MIN = 4;
export const pastIncomeMonths = (R, ym) => Object.keys(R.months).filter(k => k < ym && R.months[k].income > 0).sort();
export function expectedIncome(s, R, ym) {
  const past = pastIncomeMonths(R, ym);
  if (past.length >= AVG_MIN) return past.slice(-AVG_MIN).reduce((a, k) => a + R.months[k].income, 0) / AVG_MIN;
  return +s.salary > 0 ? +s.salary : (R.months[ym]?.income || 0);
}
/** متوسط الدخل الجانبي في الدورة: صفر لحد ما يبقى فيه 4 دورات بيانات */
export function sideAverage(s, R, ym, rate) {
  const past = pastIncomeMonths(R, ym);
  if (past.length < AVG_MIN) return 0;
  const keep = new Set(past.slice(-AVG_MIN)), pd = paydayOf(s);
  return s.tx.filter(x => x.type === 'income' && x.kind !== 'salary' && keep.has(periodOf(x.date, pd))).reduce((a, x) => a + x.amount * (x.rate || rate(curOf(x))), 0) / AVG_MIN;
}

/** (owner, 2026-12-04) نص متوسط الدخل الجانبي في آخر 3 دورات خلصت (أو اللي موجود منهم)، عشان التوقعات تبقى منطقية من غير ما تعتمد عليه كله */
export const SIDE_SHARE = 0.5;
export function sideHalf(s, R, ym, rate) {
  const past = pastIncomeMonths(R, ym).slice(-3); if (!past.length) return { avg: 0, half: 0, n: 0 };
  const keep = new Set(past), pd = paydayOf(s);
  const avg = s.tx.filter(x => x.type === 'income' && x.kind !== 'salary' && keep.has(periodOf(x.date, pd))).reduce((a, x) => a + x.amount * (x.rate || rate(curOf(x))), 0) / past.length;
  return { avg, half: avg * SIDE_SHARE, n: past.length };
}

/** عدد الشهور اللي الدخل فيها ورا بعض >= المطلوب (قاعدة "ثابت = 3 شهور"). */
export function stableStreak(R, ym, need) {
  let n = 0;
  for (const k of Object.keys(R.months).filter(k => k <= ym).sort().reverse()) {
    if (R.months[k].empty) continue; // nothing logged yet
    if (R.months[k].income >= need) n++; else break;
  }
  return n;
}

export function addMonths(date, n) {
  const d = new Date(date.getFullYear(), date.getMonth() + n, 1);
  return d;
}

/* 📱 "You can spend today" for /now (js/tools/now-extra.js), the same number as the top of Floosy (2026-12-21).
 * A faithful copy of what app.js works it out with: ctx() (only the parts dailyPlan reads), essSplit(), funHeld(),
 * pocketsOf(), planStale(), dailyPlan() and the hero of ui2.js model() (spent today, allow, left). app.js keeps its
 * own (they read its live S and draw); this one takes the saved document, works on a copy and changes nothing.
 * Change one, change the other: the test (scratchpad nfix/money-test.mjs) runs both on the same states.
 * now: a Date (the device's clock), for tests. */
export function dayBudget(saved, now = new Date()) {
  const S = JSON.parse(JSON.stringify(saved || {}));
  // app.js loads the document as { ...seed(), ...saved }: the lists a saved document may lack
  for (const k of ['essentials', 'holdings', 'tx', 'fun']) if (!Array.isArray(S[k])) S[k] = [];
  if (!S.rates || typeof S.rates !== 'object') S.rates = {};
  if (S.payday == null) S.payday = 1;
  if (S.sadaqa == null) S.sadaqa = 2.5;
  if (S.debt === undefined) S.debt = { name: 'الدين', balance: 0 };
  const rate = c => S.rates[c] ?? 1, cOf = curOf, today = isoDay(now);
  /* ctx() */
  if (+S.salaryNat > 0 && S.job?.cur && S.job.cur !== 'AED') S.salary = +S.salaryNat * rate(S.job.cur);
  if (!Array.isArray(S.debts)) S.debts = debtList(S).map(d => ({ ...d }));
  const R = replay(S, rate);
  const ym = periodOf(today, paydayOf(S));
  const cyc = cycleInfo(S, ym), Ec = essCycle(S, rate, ym);
  const mo = R.months[ym] || { E: Ec, f: cyc.f, income: 0, gross: 0, sadaqa: 0, sadGiven: 0, essAlloc: 0, essSpent: 0, rewardSpent: 0, items: {}, mode: 'A', alloc: { growth: 0, stability: 0, reward: 0, debt: 0 } };
  const xds = S.tx.filter(t => t.type === 'income' && t.extraDays != null && periodOf(t.date, paydayOf(S)) === ym).map(t => Math.max(0, +t.extraDays || 0));
  const ahd = mo.aheadDays || 0;
  const fixed = ym >= RES_FROM.slice(0, 7) ? (R.debt > 0.5 ? resDays(R.stabilityAED) : 0) : null;
  const xdSet = fixed != null || xds.length > 0 || ahd > 0, xd = fixed != null ? fixed : xdSet ? Math.max(...xds, ahd) : NEXT_DAYS, nParts = xd > 0 ? essNextParts(S, rate, ym, xd) : [];
  const En0 = nParts.reduce((a, x) => a + x.amt, 0);
  const c = { R, ym, mo, cyc, Ec, En: En0, xd, xdSet, nParts };
  /* essSplit(c) */
  const sp = (() => {
    const debtOn = c.R.debt > 0.5, Ec = c.Ec, En = debtOn || c.xdSet ? c.En : 0, alloc = Math.max(0, c.mo.essAlloc || 0), spent = Math.max(0, c.mo.essSpent || 0);
    const nowHave = Math.min(alloc, Ec), nextHave = Math.max(0, Math.min(En, alloc - Ec)), extra = Math.max(0, alloc - Ec - En);
    const spExtra = Math.min(extra, Math.max(0, spent - nowHave)), spNext = Math.min(nextHave, Math.max(0, spent - nowHave - extra)), spNow = spent - spExtra - spNext;
    return { debtOn: debtOn || (c.xdSet && En > 0.005), Ec, En, need: Ec + En, alloc, spent, nowHave, nextHave, extra, spNow, spExtra, spNext,
      leftNow: nowHave - spNow, leftNext: nextHave - spNext, leftExtra: extra - spExtra, left: alloc - spent, avail: nowHave + extra - spent, short: Math.max(0, Ec + En - alloc) };
  })();
  const funCu = g => g.cu || 'AED';
  const funHeld = R => Math.min(Math.max(0, R.rewardAED), (S.fun || []).reduce((a, g) => a + (+g.saved || 0) * rate(funCu(g)), 0));
  const isCore = e => e.core ?? /أكل|اكل|food|grocer|بقالة|سوبر|إيجار|ايجار|rent|سكن|housing|accommodation|شقة/i.test(e.name || '');
  const pocketsOf = (T, needM, En, floorM) => { const pk1 = Math.min(needM, Math.max(0, T)), pk2 = Math.min(En, Math.max(0, T - pk1)); return { pk1, pk2, extra: Math.max(0, T - needM - En), shortM: Math.max(0, floorM - pk1), resShort: Math.max(0, En - pk2) }; };
  const planStale = (plan, ym) => {
    const pd = paydayOf(S); let at = typeof plan.at === 'number' ? plan.at - 1 : -1;
    if (at < 0 && plan.grp) for (let j = S.tx.length - 1; j >= 0; j--) if (S.tx[j].grp === plan.grp) { at = j; break; }
    if (at < 0) return false;
    return S.tx.slice(at + 1).some(t => periodOf(t.date, pd) === ym && (t.type === 'income' || (t.type === 'transfer' && (t.toBucket || t.bucket) === 'essentials')));
  };
  /* dailyPlan(c) */
  const [y, m] = c.ym.split('-').map(Number), pd = paydayOf(S), end = new Date(y, m, pd), t0 = new Date(now); t0.setHours(0, 0, 0, 0);
  const daysLeft = Math.max(1, Math.round((end - t0) / 864e5)), part = cyc?.since && cyc.f < 1, span = part ? cyc.left : cyc.days;
  if (!S.dailyInit) { S.dailyInit = true; for (const e of S.essentials) if (/أكل|اكل|food|grocer|مواصلات|transport|معيشة|living|خروج|entertain|بقالة|سوبر/i.test(e.name)) e.daily = true; }
  const kc = cycleBounds(S, c.ym).k;
  const all = S.essentials.filter(e => !prepaid(e, c.ym) && e.outside?.ym !== c.ym).map(e => {
    const amt0 = itemFor(S, e, c.ym) * rate(cOf(e)) * Math.max(0, (part && !e.full1 ? cyc.f : 1) * kc - paidDays(S, e, c.ym) / cycleBounds(S, c.ym).normal) + walExtra(S, rate, e, c.ym), spent = c.mo.items?.[e.id] || 0,
      settled = e.settled?.ym === c.ym, held = walKey(S, e) ? Math.max(spent, walFunded(S, c.ym, walKey(S, e)) * rate(cOf(e))) : spent, amt = settled ? Math.min(amt0, held) : amt0, saved = amt0 - amt, remain = Math.max(0, amt - spent); // ✓ closed at what was paid
    return { id: e.id, amt, spent, remain, normal: amt / Math.max(1, span), today: remain / daysLeft, daily: !!e.daily, settled, saved };
  }).filter(r => r.amt > 0.005 || r.settled);
  const rows = all.filter(r => r.daily), off = all.filter(r => !r.daily);
  if (S.dailyFun !== false) { const remain = Math.max(0, c.R.rewardAED) - funHeld(c.R); rows.push({ id: 'fun', amt: remain, spent: 0, remain, normal: null, today: remain / daysLeft, fun: true }); }
  const offRemain = off.reduce((a, r) => a + r.remain, 0), funNeg = Math.min(0, c.R.rewardAED || 0);
  const funRow = rows.find(r => r.fun), funDaily = funRow ? funRow.today : 0;
  const realHave = sp.left + funNeg;
  const floorM = all.filter(r => isCore(S.essentials.find(e => e.id === r.id) || {})).reduce((a, r) => a + r.remain, 0);
  const pl0 = S.monthPlan?.ym === c.ym && !planStale(S.monthPlan, c.ym) && (!S.only || (S.monthPlan.cu || 'AED') === S.only) ? S.monthPlan : null, plK = pl0 ? rate(pl0.cu || 'AED') : 1;
  const plan = pl0 && { ...pl0, m: pl0.m * plK, n: pl0.n * plK, spent0: pl0.spent0 * plK };
  const noItem = Math.max(0, (c.mo.essSpent || 0) - Object.values(c.mo.items || {}).reduce((a, v) => a + (+v || 0), 0));
  const needM = plan ? Math.max(0, plan.m - Math.max(0, (c.mo.essSpent || 0) - plan.spent0)) : Math.max(0, all.reduce((a, r) => a + r.remain, 0) - noItem);
  const En = plan ? Math.min(sp.debtOn ? sp.En : 0, plan.n) : (sp.debtOn ? sp.En : 0);
  const PK = pocketsOf(realHave, needM, En, floorM);
  const pool2 = PK.pk1 - offRemain, essDaily = Math.max(0, pool2) / daysLeft, total = essDaily + funDaily;
  /* ui2.js model(): what was spent today from the day's money, and what is left of it */
  const daily = new Set(S.essentials.filter(e => e.daily).map(e => e.id));
  const spent = S.tx.filter(t => t.type === 'expense' && t.date === today && !String(t.grp || '').startsWith('sort:') && (t.bucket === 'reward' || (t.bucket === 'essentials' && (!t.item || daily.has(t.item)))))
    .reduce((a, t) => a + (R.rows[t.id]?.aed ?? t.amount * (t.rate || rate(cOf(t)))), 0);
  const allow = total + spent / daysLeft;
  return { left: allow - spent, allow, spent, total, essDaily, funDaily, daysLeft, end: new Date(y, m, pd - 1), over: Math.max(0, -pool2),
    // if nothing more is spent today, tomorrow's number (the same money over one day less)
    tomorrow: daysLeft > 1 ? total * daysLeft / (daysLeft - 1) : 0 };
}
