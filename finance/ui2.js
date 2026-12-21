/* 🆕 The simple layout (owner, 2026-12-20): four screens, one big number, one next step, three taps to log an expense.
 * It only draws and opens things: every number comes from app.js / rules.js, and every older card and page is still
 * reachable from here (sub pages), so nothing was removed. The older layout is one switch away in Settings. */
import { pages } from './ui2-pages.js';
import { flowGraphic, playFlow } from './ui2-flow.js';
const P = { plane: '<path d="M21 12c0-1-1-1.6-2-1.6h-4.6L10 3H8l2.2 7.4H6L4.2 8H3l1 4-1 4h1.200L6 13.600h4.200L8 21h2l4.400-7.400H19c1 0 2-.6 2-1.600z"/>', tgt: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/>', ok: '<path d="M4 13l5 5L20 7"/>', bell: '<path d="M6 16v-5a6 6 0 0112 0v5l2 2H4zM10 21h4"/>', cal: '<path d="M5 6h14v14H5zM5 10h14M9 3v4M15 3v4"/>', moon: '<path d="M20 14A8 8 0 1110 4a7 7 0 0010 10z"/>', home: '<path d="M4 11l8-7 8 7v9H4z"/>', wal: '<path d="M4 7h15v12H4zM4 7l11-3v3M15 13h1"/>', plan: '<path d="M5 20V4l12 4-12 4"/>', log: '<path d="M5 6h14M5 12h14M5 18h9"/>', plus: '<path d="M12 5v14M5 12h14"/>', eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>', off: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM4 20L20 4"/>', chat: '<path d="M4 5h16v11H9l-5 4z"/>', gear: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>', ch: '<path d="M15 5l-7 7 7 7"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>', hs: '<path d="M4 11l8-7 8 7v9H4zM10 20v-5h4v5"/>', fun: '<path d="M12 4l2 5 5 .5-4 3.500 1.500 5.500L12 15.500 7.500 18.500 9 13 5 9.500l5-.5z"/>', sh: '<path d="M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z"/>', up: '<path d="M4 17l6-6 4 4 6-8"/>', hand: '<path d="M12 20S4 15 4 9a4 4 0 018-1 4 4 0 018 1c0 6-8 11-8 11z"/>', sr: '<circle cx="11" cy="11" r="6"/><path d="M16 16l4 4"/>', in: '<path d="M12 4v14M6 12l6 6 6-6"/>', out: '<path d="M12 20V6M6 12l6-6 6 6"/>', swap: '<path d="M4 9h14l-4-4M20 15H6l4 4"/>', cart: '<path d="M3 4h3l2 11h10l2-8H7"/><circle cx="9" cy="19" r="1"/><circle cx="17" cy="19" r="1"/>', card: '<path d="M3 6h18v12H3zM3 10h18"/>', pie: '<path d="M12 3v9h9A9 9 0 1112 3z"/>', bowl: '<path d="M4 11h16a8 8 0 01-16 0zM9 7c0-2 2-2 2-4M14 7c0-2 2-2 2-4"/>' };
const I = (k, c = '') => `<svg class="${c}" viewBox="0 0 24 24" aria-hidden="true">${P[k]}</svg>`;

export function ui2(h) {
  const { L, esc, MC, MCn, fmt, CUR, sfx } = h;
  const root = document.createElement('div'); root.id = 'u2';
  root.innerHTML = '<header class="u2h"></header><main id="u2m"></main><nav class="u2n"></nav>';
  const dlg = document.createElement('dialog'); dlg.id = 'u2d';
  document.body.prepend(root); document.body.append(dlg); document.body.classList.add('ui2');
  const only = document.createElement('style'); document.head.append(only);
  const $ = q => root.querySelector(q);
  let tab = 'home', sub = null, q = '', more = 60, A = null, sel = null, filt = false;
  const F = { t: 'all', type: 'all', cur: 'ALL', q: '', from: '', to: '' }; // the log's filters (same rules as logpage.js)
  const theme = () => { try { return localStorage.getItem('floosy.theme') || 'dark'; } catch { return 'dark'; } }, mq = matchMedia('(prefers-color-scheme: light)');
  const paint = () => { const lt = theme() === 'light' || (theme() === 'auto' && mq.matches); document.body.classList.toggle('lt', lt); if (lt || paint.was) import('./light.js').then(m => m.light(document.body.classList.contains('lt'))).catch(() => {}); paint.was = lt; document.querySelector('meta[name=theme-color]')?.setAttribute('content', lt ? '#f3f5fa' : '#131c31'); }; paint(); mq.addEventListener('change', paint);
  const T = { home: [() => L('النهارده', 'Today'), 'home'], money: [() => L('البنود والجيوب', 'Bills and pockets'), 'cart'], plan: [() => L('الخطة', 'Plan'), 'plan'], log: [() => L('المعاملات', 'Transactions'), 'log'], stats: [() => L('الإحصائيات', 'Statistics'), 'pie'], acc: [() => L('الحسابات', 'Accounts'), 'wal'] };
  const E = (v, c = '', d = 0) => `<span class="n ${c}">${MC(v, d)}</span>`, days = n => L(h.plural(n, 'يوم', 'يومين', 'أيام', 'يوم'), n === 1 ? '1 day' : `${n} days`);
  const row = (i, t, s, v, go) => `<button type="button" class="row" ${go}>${i.length > 12 || !P[i] ? `<i class="em">${i}</i>` : I(i)}<span class="g"><b>${t}</b>${s ? `<small>${s}</small>` : ''}</span><b>${v}</b>${I('ch', 'ch')}</button>`;
  const kv = a => `<div class="list">${a.filter(Boolean).map(([k, v]) => `<div class="row"><span class="g">${k}</span><b>${v}</b></div>`).join('')}</div>`;
  const bar = (p, c = '') => `<span class="bar"><i class="${c}" style="width:${(Math.max(0, Math.min(1, p || 0)) * 100).toFixed(1)}%"></i></span>`;

  /* everything the screens need, once per draw */
  let M = {};
  function model(c) {
    const R = c.R, S = h.S(), DP = h.dailyPlan(c), ess = c.mo.essAlloc - c.mo.essSpent;
    const t0 = h.today(), daily = new Set(S.essentials.filter(e => e.daily).map(e => e.id));
    const spent = S.tx.filter(t => t.type === 'expense' && t.date === t0 && !String(t.grp || '').startsWith('sort:') && (t.bucket === 'reward' || (t.bucket === 'essentials' && (!t.item || daily.has(t.item))))).reduce((a, t) => a + (R.rows[t.id]?.aed ?? t.amount * (t.rate || h.rate(h.cOf(t)))), 0);
    const allow = DP.total + spent / DP.daysLeft; // what the day was worth before today's spending
    const items = S.essentials.map(e => { const r = DP.items.find(x => x.id === e.id), pre = h.prepaid(e, c.ym), paid = pre || S.tx.some(t => t.epaid === c.ym && t.item === e.id); return { e, r, pre, paid, out: e.outside?.ym === c.ym }; });
    return { c, R, S, DP, ess, spent, allow, left: allow - spent, items, have: R.growthAED + R.stabilityAED + R.rewardAED + (R.goalAED || 0) + ess,
      todo: h.todos(c).filter(t => t.done || t.act === 'salary'), warn: h.todos(c).filter(t => ['🚨', '🫙', '⏳', '🤝'].includes(t.i)), debts: h.debts().map(d => ({ d, left: h.dLeft(R, d) * h.rate(h.cOf(d)), nx: h.dNext(R, d) })).filter(x => x.left > 0.5) };
  }
  const itemSt = ({ e, r, pre, out }) => { const left = r ? r.remain : 0, done = r && left < 0.5; return pre ? (e?.part && e.paidFrom === e.paidTo ? L('بيبدأ يتحسب الدورة الجاية', 'Starts counting next cycle') : L('مدفوع مقدّم', 'Paid ahead')) : out ? L('مش محسوب الدورة دي', 'Not counted this cycle') : !r ? L('مفيش الدورة دي', 'Nothing this cycle') : done ? (r.spent > r.amt + 0.5 ? L(`عدّى بـ ${E(r.spent - r.amt, 'bad')}`, `${E(r.spent - r.amt, 'bad')} over`) : L('خلص', 'Done')) : L(`فاضل ${E(left)} من <span class="n">${MCn(r.amt)}</span>`, `${E(left)} left of <span class="n">${MCn(r.amt)}</span>`); };
  const itemRow = ({ e, r, pre, paid, out }) => {
    const left = r ? r.remain : 0, done = r && left < 0.5;
    const s = pre ? L('مدفوع مقدّم', 'Paid ahead') : out ? L('مش محسوب الدورة دي', 'Not counted this cycle') : !r ? L('مفيش الدورة دي', 'Nothing this cycle') : done ? (r.spent > r.amt + 0.5 ? L(`عدّى بـ ${E(r.spent - r.amt, 'bad')}`, `${E(r.spent - r.amt, 'bad')} over`) : L('خلص', 'Done')) : L(`فاضل ${E(left)} من <span class="n">${MCn(r.amt)}</span>`, `${E(left)} left of <span class="n">${MCn(r.amt)}</span>`);
    return `<div class="row it"><button type="button" class="itb" data-u="item" data-id="${e.id}"><i class="em">${e.icon || '🧾'}</i><span class="g"><b>${esc(e.name)}</b><small>${s}</small>${e.daily && r && !pre ? bar(r.amt > 0 ? left / r.amt : 0) : ''}</span></button>${e.daily || out || !r && !paid ? '' : `<button type="button" class="pay ${paid ? 'y' : ''}" data-u="pay" data-id="${e.id}">${paid ? L('✓ مدفوع', '✓ Paid') : L('ادفع', 'Pay')}</button>`}</div>`;
  };
  const cyc = () => L(`الدورة دي، لحد ${h.dayName(M.DP.end)}`, `This cycle, until ${h.dayName(M.DP.end)}`);
  /* one item, paid in two countries (owner, 2026-12-21: "rent in Egypt stays while I'm in the UAE, plus rent there"): the parts are
     items with e.part = the main item's id, each in its own currency and counted by the days you are in each place. Shown as one line. */
  const kidsOf = id => M.items.filter(x => x.e.part === id), isKid = x => x.e.part && M.items.some(p => p.e.id === x.e.part);
  const partName = x => `${CUR[h.cOf(x.e)]?.f || ''} ${h.placeN(h.cOf(x.e))}`;
  const groupRow = p => { const ks = [p, ...kidsOf(p.e.id)]; if (ks.length === 1) return itemRow(p);
    const tot = ks.reduce((a, x) => a + (x.r && !x.pre ? x.r.amt : 0), 0), left = ks.reduce((a, x) => a + (x.r && !x.pre ? x.r.remain : 0), 0), need = ks.some(x => !x.e.daily && !x.out && x.r && !x.pre && !x.paid);
    const parts = `<span class="pps">${ks.map(x => `<span class="pp">${CUR[h.cOf(x.e)]?.f || ''} ${x.pre ? (x.e.part && x.e.paidFrom === x.e.paidTo ? L('من الدورة الجاية', 'from next cycle') : L('مدفوع', 'paid')) : `<span class="n">${E(x.r ? x.r.amt : 0)}</span>`}</span>`).join('<i>+</i>')}</span>`;
    return `<div class="row it"><button type="button" class="itb" data-u="grp" data-id="${p.e.id}"><i class="em">${p.e.icon || '🧾'}</i><span class="g"><b>${esc(p.e.name)}</b>${parts}</span><span class="gt"><b class="n">${E(tot)}</b>${tot > 0.5 ? `<small>${left < 0.5 ? L('خلص', 'Done') : L(`فاضل ${E(left)}`, `${E(left)} left`)}</small>` : ''}</span></button>${need ? `<button type="button" class="pay" data-u="grp" data-id="${p.e.id}">${L('ادفع', 'Pay')}</button>` : ''}</div>`; };
  const itemsBox = () => `<h2>${cycs()}</h2><div class="list">${[...M.items].filter(x => !isKid(x)).sort((a, b) => (b.r ? 1 : 0) - (a.r ? 1 : 0)).map(groupRow).join('') || `<div class="row"><span class="g">${L('لسه مفيش بنود', 'No items yet')}</span></div>`}</div>`;
  const TY = { income: 'in', expense: 'out', transfer: 'swap', debtpay: 'card', debtadj: 'card', invest: 'up', divest: 'up', essout: 'pie', essadj: 'pie' };
  const txTitle = t => esc(t.note || (t.item && h.S().essentials.find(e => e.id === t.item)?.name) || ({ income: L('دخل', 'Income'), expense: L('مصروف', 'Expense'), transfer: L('تحويل', 'Transfer'), debtpay: L('سداد دين', 'Debt payment'), debtadj: L('تعديل دين', 'Debt change'), essout: L('زيادة اتوزّعت', 'Extra split'), essadj: L('تصحيح رصيد', 'Balance fix') })[t.type] || t.type);
  const txRow = t => { const inc = t.type === 'income', neg = ['expense', 'debtpay', 'invest'].includes(t.type), s = CUR[h.cOf(t)]?.s || '';
    return `<button type="button" class="row tx2" ${sel === t.id ? 'aria-current="true"' : ''} data-u="tx" data-id="${t.id}">${I(TY[t.type] || 'swap')}<span class="g"><b>${txTitle(t)}</b>${t.desc ? `<small>${esc(t.desc)}</small>` : t.type === 'transfer' ? `<small><span class="n">${fmt(t.amount, 2)} ${s} ← ${fmt(t.toAmount, 2)} ${CUR[t.to]?.s || ''}</span></small>` : ''}</span><small class="w1">${PG.POCKET(t)}</small><small class="w1">${h.cOf(t) !== h.mainCur() ? E((+t.amount || 0) * (t.rate || h.rate(h.cOf(t)))) : ''}</small><b class="n ${inc ? 'good' : ''}">${inc ? '+' : neg ? '−' : ''}${fmt(t.amount, 2)} ${s}</b></button>`; };
  const last = () => M.S.tx.slice().sort(h.txOrder(M.S.tx));

  // the owner's debt cards (owner, 2026-12-20: "I like the cards style for debt"): the real #debtBar is moved here, so its swipe, taps and edits stay the same
  const deck = document.getElementById('debtBar'), shelf = deck?.parentElement;
  const DECK = () => deck && !deck.hidden ? `<h2>${M.debts.length ? L('ديونك وأهدافك', 'Your debts and goals') : L('أهدافك الجاية', 'Your next goals')}</h2><div class="deck2"></div>` : '';
  // why "today" is 0, in one line
  const zeroWhy = () => { const D = M.DP, sp = D.sp; if (sp.alloc - sp.spent < 0.5) return L('مفيش فلوس للأساسيات. سجّل دخل وهتتقسم', 'No money for essentials yet. Log an income'); if (D.offRemain > 0.5 && D.pk1 - D.offRemain < 0.5) return L(`فلوس الدورة دي رايحة للفواتير (${E(D.offRemain)})`, `This cycle's money goes to bills (${E(D.offRemain)})`); return L('صرفت نصيب الأيام دي', 'You spent the share of these days'); };
  /* essentials, cycle by cycle (owner, 2026-12-21: "after an income I want to see this cycle is done, plus the 30 days, and how much is in each") */
  const cycs = () => { const D = M.DP, sp = D.sp, dm = s => { const [, m, d] = s.split('-').map(Number); return `${d}/${m}`; }, end = `${D.end.getDate()}/${D.end.getMonth() + 1}`;
    if (!(sp.Ec > 0.5) && !D.resParts.length) return '';
    const line = (t, sub, have, need, i, gap) => { const ok = have >= need - 0.5; return `<div class="cy" style="--i:${i}"><span class="g"><b>${t}</b><small>${sub}</small></span><span class="v"><b class="${ok ? 'good' : gap ? 'bad' : ''}">${ok ? `${I('ok')} ${L('متغطية', 'Covered')}` : gap ? L(`ناقص ${E(need - have)}`, `${E(need - have)} short`) : E(have)}</b><small>${ok || gap ? E(need) : L(`من ${E(need)}`, `of ${E(need)}`)}</small></span>${bar(need > 0 ? have / need : 1, ok ? 'g' : '')}</div>`; };
    const gap = Math.max(0, sp.Ec - sp.nowHave) + D.resParts.reduce((a, x) => a + Math.max(0, x.amt - x.have), 0), debtOn = M.R.debt > 0.5;
    const foot = debtOn ? `<p class="cyf ${gap > 0.5 ? '' : 'ok'}">${gap > 0.5 ? L(`ناقص ${E(gap)} عشان الأساسيات تكمل. بعدها أي دخل بيروح للدين.`, `${E(gap)} more to fill Essentials. After that, income goes to your debt.`) : L('الأساسيات كاملة: أي دخل جاي بيروح للدين.', 'Essentials are full: any new income goes to your debt.')}</p>` : '';
    return `<button type="button" class="cys" data-u="daily"><h3>${L('أساسياتك', 'Your essentials')}</h3>${line(L('الدورة دي', 'This cycle'), L(`لحد ${end} · فاضل تصرف ${E(Math.max(0, sp.leftNow))}`, `until ${end} · ${E(Math.max(0, sp.leftNow))} left to spend`), sp.nowHave, sp.Ec, 0, 1)}
      ${D.resParts.map((x, i) => line(x.full ? (i ? h.monthName(new Date(x.start + 'T12:00:00')) : L('الدورة الجاية', 'Next cycle')) : L(`${x.days} يوم من ${i ? h.monthName(new Date(x.start + 'T12:00:00')) : 'الدورة الجاية'}`, `${x.days} days of ${i ? h.monthName(new Date(x.start + 'T12:00:00')) : 'the next cycle'}`), `${L('محجوز', 'Set aside')} · ${dm(x.start)} → ${dm(x.end)}`, x.have, x.amt, i + 1)).join('')}${foot}</button>`; };
  const funSub = () => { const g = h.funGoals(M.c).find(x => x.saved < x.cost - 0.5); return g ? `${esc(g.name)}: ${g.eta ? (g.eta <= new Date() ? L('تقدر عليه دلوقتي', 'you can afford it now') : h.monthName(g.eta)) : L('محتاج دخل أكتر', 'needs more income')}` : L('رحلة، هدية…', 'a trip, a gift…'); };
  const V = {
    home() {
      const { DP, R } = M, l = Math.max(0, M.left), over = M.left < -0.5, n = M.todo[0] || M.warn[0], extra = M.todo.length + M.warn.length - 1;
      return `<div class="grid"><div><button type="button" class="hero" data-u="daily"><span class="m">${L('تقدر تصرف النهارده', 'You can spend today')}</span><span class="big n">${MCn(l)} <i>${h.mainK().s}</i></span>${bar(M.allow > 0.5 ? l / M.allow : 0, over ? 'r' : '')}<span class="two"><small>${over ? L(`عدّيت بـ ${E(-M.left, 'bad')}`, `${E(-M.left, 'bad')} over`) : l < 0.5 && M.spent < 0.5 ? zeroWhy() : L(`صرفت النهارده ${E(M.spent)}`, `Spent today ${E(M.spent)}`)}</small><small>${L(`فاضل ${days(DP.daysLeft)} في الدورة`, `${days(DP.daysLeft)} left in the cycle`)}</small></span></button><button type="button" class="tot2" data-u="tab" data-id="acc"><span><small>${L('معاك كله', 'You have')}</small><b>${E(M.have)}</b></span>${R.debt > 0.5 ? `<span><small>${L('عليك', 'You owe')}</small><b>${E(R.debt)}</b></span><span><small>${L('الصافي', 'Net')}</small><b>${E(M.have - R.debt, M.have - R.debt < -0.5 ? 'bad' : '')}</b></span>` : ''}${I('ch', 'ch')}</button>${cycs()}
      <section class="next">${n ? `<small>${L('الخطوة الجاية', 'Next step')}</small><strong>${n.h}</strong><small>${n.s}</small>${n.done ? `<small class="hint">${L('اتخصمت من محافظك يوم ما سجّلت الدخل. حوّلها في البنك وعلّم هنا.', 'Already taken from your wallets when you logged the income. Send it in your bank, then tick it here.')}</small>` : ''}<div class="act">${n.done ? `<button type="button" class="pri" data-u="done" data-id="${n.done}">${L('حوّلتها في البنك', 'Sent it')}</button>` : n.act ? `<button type="button" class="pri" data-u="flow" data-id="${n.act}">${L('يلا', 'Go')}</button>` : ''}${extra > 0 ? `<button type="button" class="sec" data-u="card" data-id="c-cta">${L(`${extra} كمان`, `${extra} more`)}</button>` : ''}</div>`
        : `<strong>${L('مفيش حاجة مطلوبة منك دلوقتي', 'Nothing to do right now')}</strong><small>${L('لما يجيلك دخل، سجّله وهقولك يتوزّع إزاي.', 'When money comes in, log it and I will show you how to split it.')}</small>`}</section>
      <div class="quick">${[['in', L('جالي فلوس', 'Got money'), 'addin', ''], ['out', L('دفعت', 'I paid'), 'add', ''], ['card', L('ديوني', 'My debts'), 'view', 'debts'], ['plane', L('مسافر', 'Moving'), 'travel', '']].map(([i, n, a, d]) => `<button type="button" data-u="${a}" data-id="${d}">${I(i)}<span>${n}</span></button>`).join('')}</div>
      ${DECK()}<h2>${L('فلوسك', 'Your money')}</h2><div class="list">${row('wal', L('معاك', 'You have'), L('في كل الحسابات', 'in all accounts'), E(M.have), 'data-u="tab" data-id="acc"')}${R.debt > 0.5 ? row('hand', L('عليك', 'You owe'), M.debts.length === 1 ? esc(h.dNm(M.debts[0].d)) : L(`${M.debts.length} ديون`, `${M.debts.length} debts`), E(R.debt, 'bad'), 'data-u="view" data-id="debts"') + row('up', L('الصافي', 'Net'), L('اللي معاك − اللي عليك', 'what you have − what you owe'), E(M.have - R.debt, M.have - R.debt < 0 ? 'bad' : 'good'), 'data-u="have"') : ''}${row('tgt', L('أهداف الفلوس الحرّة', 'Fun money goals'), funSub(), '', 'data-u="view" data-id="fun"')}${row('cart', L('البنود والجيوب', 'Bills and pockets'), '', '', 'data-u="tab" data-id="money"')}${row('plan', L('الخطة', 'Plan'), '', '', 'data-u="tab" data-id="plan"')}</div></div>
      <div class="wide"><section>${itemsBox()}</section><section><h2>${L('آخر المعاملات', 'Latest entries')}</h2><div class="list">${last().slice(0, 4).map(txRow).join('') || `<div class="row"><span class="g">${L('لسه مفيش', 'None yet')}</span></div>`}</div></section></div></div>`;
    },
    money() {
      const { DP, R } = M;
      return `<div class="grid"><section>${itemsBox()}<div class="act"><button type="button" class="sec" data-u="newitem">${L('ضيف بند', 'Add an item')}</button><button type="button" class="sec" data-u="card" data-id="c-ess">${L('كل التفاصيل', 'All details')}</button></div></section>
      <section><h2>${L('الجيوب التانية', 'Other pockets')}</h2><div class="list">${DP.extra > 0.5 ? row('up', L('زيادة عن المطلوب', 'More than needed'), L('تقدر توزّعها', 'you can split it'), E(DP.extra), 'data-u="extra"') : ''}
        ${row('fun', L('فلوس حرّة', 'Fun money'), R.rewardAED < -0.5 ? L('سلفة من الأساسيات', 'a loan from Essentials') : L('خروج وسفر', 'outings and travel'), E(R.rewardAED, R.rewardAED < -0.5 ? 'bad' : ''), 'data-u="view" data-id="fun"')}
        ${SAFE()}${row('up', L('الاستثمار', 'Investing'), R.debt > 0.5 ? L('بيبدأ بعد الدين', 'starts after the debt') : '', E(R.growthAED), 'data-u="card" data-id="c-inv"')}${(R.goalAED || 0) > 0.5 ? row('hs', L('البيت والعربية', 'House and car'), '', E(R.goalAED), 'data-u="card" data-id="c-house"') : ''}${row('hand', L('الصدقة', 'Sadaqa'), L('مستنية تطلع', 'set aside to give'), E(Math.max(0, R.sadaqaAED)), 'data-u="card" data-id="c-sad"')}</div>
      <h2>${L('العملات', 'Currencies')}</h2><div class="list">${row('swap', L('حوّل بين العملات', 'Convert between currencies'), '', '', 'data-u="move"')}${row('wal', L('المحافظ والدهب والأسعار', 'Wallets, gold and rates'), '', E(M.have), 'data-u="view" data-id="wallets"')}${row('cal', L('مصاريف متكررة', 'Repeating expenses'), L('إيجار واشتراكات', 'rent, subscriptions'), '', 'data-u="view" data-id="bills"')}</div></section></div>`;
    },
    plan() {
      const { R, c } = M, full = R.stabilityAED >= R.lastSpare - 0.5, st = R.debt > 0.5 ? 1 : !full ? 2 : 3, goal = h.houseGoal();
      const df = h.debtFree(c), debtDone = df ? h.monthName(df.date) : '', sd = !full ? h.safeDate(c) : null, pd = R.paid + R.debt;
      const step = (i, t, body) => `<div class="step ${st === i ? 'on' : ''}"><span class="dot">${st > i ? '✓' : i}</span><div class="g"><b>${t}</b>${body}</div></div>`;
      const inc = st === 1 ? [[L('1. الأساسيات والاحتياطي', '1. Essentials and reserve'), L('الناقص بس', 'only what is missing')], [L('2. فلوس حرّة', '2. Fun money'), '2.5%'], [L('3. الدين', '3. Debt'), L('كل الباقي', 'all the rest')]] : st === 2 ? [[L('1. الأساسيات', '1. Essentials'), L('الناقص بس', 'only what is missing')], [L('2. فلوس حرّة', '2. Fun money'), L('5% من الباقي', '5% of the rest')], [L('3. استثمار', '3. Investing'), L('10% من الباقي', '10% of the rest')], [L('4. الأمان', '4. Safety'), L('كل الباقي', 'all the rest')]] : [[L('الأساسيات', 'Essentials'), '50%'], [L('البيت والعربية', 'House and car'), L('15% بيزنس · 30% مرتب', '15% business · 30% salary')], [L('استثمار', 'Investing'), L('25% بيزنس · 10% مرتب', '25% business · 10% salary')], [L('فلوس حرّة', 'Fun money'), '10%']];
      return `<p class="m lead">${L(`3 مراحل بالترتيب. إنت في ${['الأولى', 'التانية', 'التالتة'][st - 1]}.`, `3 stages in order. You are in number ${st}.`)}</p><div class="act flowb"><button type="button" class="pri" data-u="flowdemo">${L('شوف الفلوس بتتوزّع إزاي', 'See how money is split')}</button></div><div class="grid plan">
      ${step(1, L('سدّ الدين', 'Clear the debt'), st === 1 ? `${bar(pd > 0 ? R.paid / pd : 0, 'a')}<span class="two"><small>${L(`فاضل ${E(R.debt)}`, `${E(R.debt)} left`)}</small>${debtDone ? `<small>${L(`متوقع ${debtDone}`, `around ${debtDone}`)}</small>` : ''}</span><div class="act"><button type="button" class="sec" data-u="view" data-id="debts">${L('افتح الديون', 'Open debts')}</button></div>` : `<br><small>${L('مفيش ديون', 'No debt')}</small>`)}
      ${step(2, L('ابني الأمان', 'Build Safety'), `${st === 2 ? bar(R.lastSpare > 0 ? R.stabilityAED / R.lastSpare : 0, 'a') : '<br>'}<small>${L(`${E(R.stabilityAED)} من ${E(R.lastSpare)}، مصاريف ${R.safe?.months || 5} شهر`, `${E(R.stabilityAED)} of ${E(R.lastSpare)}, ${R.safe?.months || 5} months of living`)}${sd ? L(`. متوقع ${sd}`, `. Around ${sd}`) : ''}</small>`)}
      ${step(3, L('البيت والعربية', 'House and car'), `${st === 3 ? bar((R.goalAED || 0) / goal, 'a') : '<br>'}<small>${L(`${E(R.goalAED || 0)} من ${E(goal)}`, `${E(R.goalAED || 0)} of ${E(goal)}`)}</small>`)}</div>
      <div class="grid"><section>${DECK()}<h2>${L('لو جالك دخل دلوقتي', 'If money comes in now')}</h2>${kv(inc)}</section><section><h2>${L('شوف أكتر', 'See more')}</h2><div class="list">${row('card', L('الديون', 'Debts'), L('سدّد، ضيف، أو عدّل', 'pay, add or edit'), '', 'data-u="view" data-id="debts"')}${row('up', L('الرسومات والمتوقع', 'Charts and forecast'), '', '', 'data-u="view" data-id="charts"')}${row('fun', L('الأهداف الكبيرة', 'Big goals'), '', '', 'data-u="card" data-id="c-goals"')}${row('home', L('مستوى المعيشة', 'Living level'), '', '', 'data-u="card" data-id="c-life"')}${row('pie', L('شرح القاعدة', 'How the rule works'), '', '', 'data-u="page" data-id="flow"')}</div></section></div>`;
    },
    log() {
      const { c, R } = M, spent = (c.mo.essSpent || 0) + (c.mo.rewardSpent || 0);
      return `<div class="grid logg"><div class="side"><div class="sum"><span><small>${L('دخل الدورة', 'Income this cycle')}</small><b class="good">${E(c.mo.gross || c.mo.income || 0)}</b></span><span><small>${L('صرفت', 'Spent')}</small><b>${E(spent)}</b></span></div><div class="panel txp" id="u2p">${PG.txInfo(sel)}</div></div>
      <div><label class="search">${I('sr')}<input id="u2q" type="search" placeholder="${L('دوّر في السجل', 'Search the log')}" aria-label="${L('دوّر في السجل', 'Search the log')}" value="${esc(q)}"></label><div class="seg">${[['all', L('الكل', 'All')], ['expense', L('مصاريف', 'Spending')], ['income', L('دخل', 'Income')]].map(([k, n]) => `<button type="button" data-u="flt" data-id="type:${k}" aria-pressed="${F.type === k}">${n}</button>`).join('')}<button type="button" data-u="filt" aria-expanded="${filt}">${L('فلاتر', 'Filters')}${F.t !== 'all' || F.cur !== 'ALL' || !['all', 'expense', 'income'].includes(F.type) ? ' •' : ''}</button></div>${filt ? filters() : ''}<div id="u2l">${logList()}</div></div></div>`;
    } };
  const chip2 = (k, v, n) => `<button type="button" data-u="flt" data-id="${k}:${v}" aria-pressed="${F[k] === v}">${n}</button>`;
  const filters = () => `<div class="panel flt"><small>${L('الوقت', 'Time')}</small><div class="chips wrap">${[['all', L('الكل', 'All')], ['cycle', L('الدورة دي', 'This cycle')], ['30', L('30 يوم', '30 days')], ['90', L('3 شهور', '3 months')], ['year', L('السنة دي', 'This year')], ['custom', L('من / لحد', 'From / to')]].map(([v, n]) => chip2('t', v, n)).join('')}</div>
    ${F.t === 'custom' ? `<div class="form two2"><label><span>${L('من', 'From')}</span><input type="date" data-fd="from" value="${F.from}"></label><label><span>${L('لحد', 'To')}</span><input type="date" data-fd="to" value="${F.to}"></label></div>` : ''}
    <small>${L('النوع', 'Type')}</small><div class="chips wrap">${[['transfer', L('تحويلات', 'Transfers')], ['debt', L('سداد ديون', 'Debt payments')], ['invest', L('استثمار', 'Investing')]].map(([v, n]) => chip2('type', v, n)).join('')}</div>
    <small>${L('العملة', 'Currency')}</small><div class="chips wrap">${chip2('cur', 'ALL', L('الكل', 'All'))}${[...new Set(M.S.tx.map(t => h.cOf(t)))].filter(k => CUR[k]).map(k => chip2('cur', k, CUR[k].n)).join('')}</div>
    <div class="act"><button type="button" class="sec" data-u="csv">${L('نزّل النتيجة Excel', 'Download as CSV')}</button><button type="button" class="sec" data-u="fclear">${L('شيل الفلاتر', 'Clear filters')}</button></div></div>`;
  const dayTot = a => { const v = t => (t === 'in' ? a.filter(x => x.type === 'income') : a.filter(x => x.type === 'expense')).reduce((s, x) => s + (M.R.rows[x.id]?.aed || 0), 0), i = v('in'), o = v('out'); return `<span class="dt2">${i > 0.005 ? E(i, 'good') : ''}${o > 0.005 ? E(-o) : ''}</span>`; };
  function logList() {
    const s = q.trim().toLowerCase(), flt = F.type, all = h.log.filterTx(M.S.tx, { ...F, q }, h.log.LH());
    const list = all.slice(0, more), by = new Map(); for (const t of list) { if (!by.has(t.date)) by.set(t.date, []); by.get(t.date).push(t); }
    return [...by].map(([d, a]) => `<h2>${d === h.today() ? L('النهارده', 'Today') : h.dayName(new Date(d + 'T00:00:00'))}${dayTot(a)}</h2><div class="list">${a.map(txRow).join('')}</div>`).join('') + (all.length > more ? `<button type="button" class="sec full" data-u="more">${L('الأقدم', 'Older')}</button>` : '') || `<p class="m none">${s || flt !== 'all' ? L('مفيش نتيجة. جرّب كلمة أو فلتر تاني.', 'Nothing found. Try another word or filter.') : L('لسه ما سجّلتش حاجة. دوس + وابدأ.', 'Nothing logged yet. Tap + to start.')}</p>`;
  }

  const CT = () => ({ 'c-cta': L('الخطوات المطلوبة', 'Steps to do'), 'c-pay': L('الشغل ويوم القبض', 'Job and payday'), 'c-month': L('توزيع الشهر', 'This month’s split'), 'c-ess': L('الأساسيات', 'Essentials'), 'c-fun': L('فلوس حرّة', 'Fun money'), 'c-spare': L('الأمان', 'Safety'), 'c-inv': L('الاستثمار', 'Investing'), 'c-house': L('البيت والعربية', 'House and car'), 'c-sad': L('الصدقة', 'Sadaqa'), 'c-wal': L('كل تفاصيل المحافظ', 'All wallet details'), 'c-goals': L('الأهداف الكبيرة', 'Big goals'), 'c-life': L('مستوى المعيشة', 'Living level'), 'c-rules': L('القواعد', 'Rules') });
  const VT = () => ({ wallets: L('الحسابات', 'Accounts'), wallet: sub?.cu ? L(`محفظة ال${CUR[sub.cu].n}`, `${CUR[sub.cu].n} wallet`) : '', debts: L('الديون', 'Debts'), fun: L('أهدافي', 'My goals'), stats: L('الإحصائيات', 'Statistics'), accounts: L('الحسابات', 'Accounts'), gold: L('حساب الدهب', 'Gold account'), charts: L('الإحصائيات', 'Statistics'), report: L('ملخص الشهر', 'The month in short'), bills: L('مصاريف متكررة', 'Repeating expenses') });
  const PT = () => ({ stats: L('التحليل الكامل', 'Full analysis'), log: L('السجل الكامل', 'Full log'), flow: L('شرح القاعدة', 'How the rule works') });
  // the big numbers count up when a page opens (not on every redraw)
  function countUp(el) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    for (const n of el.querySelectorAll('.big.n, .tot2 b, .acc b')) { const tn = [...n.childNodes].find(x => x.nodeType === 3 && /\d/.test(x.data)); if (!tn) continue;
      const s = tn.data, m = s.match(/-?[\d,]+(\.\d+)?/); if (!m) continue; const to = +m[0].replace(/,/g, ''), dp = (m[1] || '').length - (m[1] ? 1 : 0); if (!isFinite(to) || Math.abs(to) < 2) continue;
      const t0 = performance.now(), f = v => v.toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
      const tick = t => { if (!tn.isConnected) return; const p = Math.min(1, (t - t0) / 700), e = 1 - (1 - p) ** 3; tn.data = s.replace(m[0], f(to * e)); if (p < 1) requestAnimationFrame(tick); }; requestAnimationFrame(tick); }
  }
  function draw() {
    const foc = document.activeElement?.id === 'u2q'; let bell = 0;
    if (deck) shelf.prepend(deck); // out of the way, so redrawing the screen does not delete it
    if (tab === 'acc' || sub?.view?.startsWith('wallet')) NAT = h.walletBals(); // worked out before the view swaps the base currency
    h.inView(c => { M = model(c); $('#u2m').innerHTML = (h.view() !== 'ALL' ? `<div class="only"><small>${L(`بتشوف ${CUR[h.view()].f} ${h.placeN(h.view())} بس`, `Showing ${h.placeN(h.view())} only`)}</small><button type="button" data-u="allc">${L('رجّع الكل', 'Show all')}</button></div>` : '') + (sub ? sub.view ? PG.V[sub.view](sub) : '' : tab === 'acc' ? PG.V.accounts() : tab === 'stats' ? PG.V.stats() : V[tab]()); bell = PG.alerts().length; });
    $('#u2m').classList.toggle('an', isNew); if (isNew) countUp($('#u2m')); isNew = false; const slot = $('.deck2'); if (slot) slot.append(deck);
    const locked = h.locked();
    $('.u2h').innerHTML = `${!sub && (tab === 'money' || tab === 'plan') ? `<button type="button" class="ib back phone" data-u="tab" data-id="home" aria-label="${L('رجوع', 'Back')}">${I('ch')}</button>` : ''}${sub ? `<button type="button" class="ib back" data-u="back" aria-label="${L('رجوع', 'Back')}">${I('ch')}</button>` : ''}${!sub && tab === 'home' ? `<img class="hl phone" src="logo.svg" alt="${L('فلوسي', 'Floosy')}" width="36" height="36">` : ''}<h1>${sub ? (sub.view ? VT()[sub.view] : sub.card ? CT()[sub.card] : PT()[sub.page]) : T[tab][0]()}</h1><button type="button" class="ib bell" data-u="bell" aria-label="${bell ? L(`التنبيهات: ${bell}`, `Alerts: ${bell}`) : L('التنبيهات', 'Alerts')}">${I('bell')}${bell ? `<em>${bell}</em>` : ''}</button><button type="button" class="ib" data-u="eye" aria-label="${locked ? L('اظهر الأرقام', 'Show numbers') : L('إخفاء الأرقام', 'Hide numbers')}">${I(locked ? 'off' : 'eye')}</button><button type="button" class="ib shk" data-u="shark" aria-label="${L('اسأل قرش', 'Ask Shark')}">${I('chat')}</button><button type="button" class="ib" data-u="set" aria-label="${L('الإعدادات', 'Settings')}">${I('gear')}</button>`;
    $('.u2n').setAttribute('aria-label', L('التنقل', 'Navigation'));
    $('.u2n').innerHTML = `<b class="brand"><img src="logo.svg" alt="" width="38" height="38">${L('فلوسي', 'Floosy')}</b>` + ['home', 'log', '+', 'stats', 'acc', 'money', 'plan'].map(k => k === '+' ? `<button type="button" class="add2" data-u="add" aria-label="${L('سجّل معاملة', 'Log an entry')}">${I('plus')}<span class="addl">${L('سجّل معاملة', 'Log an entry')}</span></button>` : `<button type="button" class="${k === 'money' || k === 'plan' ? 'big2' : ''}" data-u="tab" data-id="${k}" ${k === tab ? 'aria-current="page"' : ''}>${I(T[k][1])}${T[k][0]()}</button>`).join('');
    document.body.dataset.u2 = sub && !sub.view ? (sub.card ? 'card' : 'page') : 'tab'; document.body.classList.toggle('insub', !!sub);
    if (sub?.card) tuck(sub.card);
    only.textContent = sub?.card ? `body.ui2 #cards > :not(#${sub.card}){display:none!important}` : '';
    if (sub?.card) document.getElementById(sub.card)?.classList.remove('fold');
    if (foc) { const i = $('#u2q'); i?.focus(); i?.setSelectionRange(q.length, q.length); }
  }
  /* older cards: the long explanations go behind one "how is it worked out?" line */
  function tuck(id) {
    const el = document.getElementById(id); if (!el || el.querySelector(':scope .how2')) return;
    const long = [...el.querySelectorAll('p.note,p.why,.steps')].filter(p => (p.textContent.length > 110 || p.matches('.steps')) && !p.matches('.bad') && !p.querySelector('button,input') && !p.closest('details,li')); if (!long.length) return;
    const d = document.createElement('details'); d.className = 'how2'; d.innerHTML = `<summary>${L('إزاي اتحسبت؟', 'How is this worked out?')}</summary>`; long[0].parentElement.append(d); long.forEach(p => d.append(p));
  }
  let trail = [], isNew = true; // where "back" goes
  function go(t, s = null, back = false) {
    t ||= tab;
    if (!back) { if (!s) trail = []; else if (sub) trail.push(sub); }
    tab = t; sub = s; more = 60; isNew = true; dlg.open && dlg.close();
    const want = s?.page || 'home'; if (h.page() !== want) document.querySelector(`#nav [data-page="${want}"]`)?.click();
    draw(); scrollTo({ top: 0, behavior: 'instant' });
  }

  /* sheets */
  const sheet = (t, body) => { dlg.innerHTML = `<div class="dh"><h3>${t}</h3><button type="button" class="ib" data-u="x" aria-label="${L('اقفل', 'Close')}">${I('x')}</button></div>${body}`; if (!dlg.open) dlg.showModal(); const t1 = dlg.querySelector('h3'); t1.tabIndex = -1; t1.focus({ preventScroll: true }); dlg.scrollTop = 0; };
  const btns = a => `<div class="act">${a.filter(Boolean).map(([t, g, p]) => `<button type="button" class="${p ? 'pri' : 'sec'}" ${g}>${t}</button>`).join('')}</div>`;
  const SH = {
    // owner, 2026-12-20: "the essentials reserve is the same as Safety": one name, two parts inside; the split rules did not change
    safe() { const later = Math.max(0, Math.min(M.ess, M.DP.pk2)), R = M.R; sheet(L('الأمان', 'Safety'), `<p class="m">${L('فلوس متشالة، مش للصرف دلوقتي. بتتملي على مرحلتين:', 'Money put away, not for spending now. It fills in two parts:')}</p><div class="list">${row('cal', L('1. أساسيات الشهور الجاية', "1. The next months' essentials"), M.DP.resShort > 0.5 ? L(`ناقص ${E(M.DP.resShort)} ويكمل`, `${E(M.DP.resShort)} short`) : L('كامل', 'Full'), E(later), 'data-u="res"')}${row('sh', L('2. الطوارئ', '2. Emergencies'), L(`الهدف ${E(R.lastSpare)}${R.debt > 0.5 ? '، ويبدأ بعد الدين' : ''}`, `goal ${E(R.lastSpare)}${R.debt > 0.5 ? ', starts after the debt' : ''}`), E(R.stabilityAED), 'data-u="card" data-id="c-spare"')}</div>` + kv([[L('المجموع', 'Total'), E(later + R.stabilityAED)]])); },
    res() { sheet(L('أساسيات الشهور الجاية', "The next months' essentials"), kv(M.DP.resParts.filter(x => x.amt > 0.5).map(x => { const m = h.monthName(new Date(x.start ? x.start + 'T00:00:00' : x.ym + '-15T00:00:00')); return [x.full ? m : `${m} (${days(x.days)})`, `<span class="n">${MCn(x.have)} / ${MCn(x.amt)}</span>`]; })) + `<p class="m">${M.DP.resShort > 0.5 ? L('أول دخل جاي بيكمّل الناقص قبل أي حاجة تانية.', 'The next income fills the gap before anything else.') : L('فلوس الدورات الجاية، ما تصرفهاش دلوقتي.', 'Money for the next cycles, not for now.')}</p>` + btns([[L('رتّب فلوسي مع البنك', 'Match with my bank'), 'data-u="rebal"']])); },
    item(id) { const x = M.items.find(y => y.e.id === id); if (!x) return; const { e, r } = x;
      sheet(`${e.icon || ''} ${esc(e.name)}`, (r ? kv([[L('ميزانية الدورة', 'Budget this cycle'), E(r.amt)], [L('اتصرف', 'Spent'), E(r.spent)], [L('فاضل', 'Left'), E(r.remain, 'good')], e.daily ? [L('في اليوم', 'A day'), E(r.today)] : null]) : `<p class="m">${L('مش محسوب الدورة دي.', 'Not counted this cycle.')}</p>`) + btns([r && [L('سجّل مصروف عليه', 'Log spending on it'), `data-u="spendon" data-id="${id}"`, 1], [L('عدّل البند', 'Edit the item'), `data-u="edit" data-id="${id}"`]])); },
    set() {
      const s = M.S, sit = h.sit(), r = (i, t, v, go) => row(i, t, '', v, go);
      sheet(L('الإعدادات', 'Settings'), `<div class="list">${r('home', L('أنا في', 'I am in'), `${CUR[sit.me]?.f || ''} ${h.placeN(sit.me)}`, 'data-u="flow" data-id="where"')}${r('card', L('الشغل ويوم القبض', 'Job and payday'), s.job ? esc(s.job.company || '') : L('مش متسجّل', 'Not set'), 'data-u="card" data-id="c-pay"')}${r('swap', L('الأسعار: 1 درهم', 'Rates: 1 AED'), `<span class="n">${(h.rate('AED') / h.rate('EGP')).toFixed(2)} E£</span>`, 'data-u="view" data-id="wallets"')}${r('pie', L('القواعد والتصنيفات', 'Rules and categories'), '', 'data-u="card" data-id="c-rules"')}${r('hand', L('الأمانة', 'Estate'), '', 'data-u="old" data-id="[data-estate-open]"')}</div>
      <h2>${L('البرنامج', 'App')}</h2><div class="list">${r('moon', L('الشكل', 'Look'), { dark: L('غامق', 'Dark'), light: L('فاتح', 'Light'), auto: L('زي الجهاز', 'Like the device') }[theme()], 'data-u="theme"')}${PG.canPush() ? r('bell', L('تنبيهات على الجهاز', 'Device notifications'), h.S().alerts?.push ? L('شغالة', 'On') : L('مقفولة', 'Off'), `data-u="${h.S().alerts?.push ? 'pushoff' : 'pushon'}"`) : ''}${r('swap', L('يفتح من غير نت', 'Works without internet'), h.offline.on() ? L('شغالة', 'On') : L('مقفولة', 'Off'), 'data-u="off"')}${r('cal', L('مصاريف متكررة', 'Repeating expenses'), '', 'data-u="view" data-id="bills"')}${r('chat', L('الصوت والذكاء الاصطناعي', 'Sound and AI'), '', 'data-u="old" data-id="#ctl"')}${r('log', L('English', 'العربية'), '', 'data-u="old" data-id="#lang"')}${r('in', L('نزّل نسخة من بياناتك', 'Download your data'), '', 'data-u="old" data-id="#exp"')}${r('out', L('استورد بيانات', 'Import data'), '', 'data-u="old" data-id="#imp"')}${r('wal', L('ارجع للشكل القديم', 'Back to the old look'), '', 'data-u="oldui"')}${r('home', L('الأدمن', 'Admin'), '', 'data-u="admin"')}</div>`); } };

  let NAT = {};
  // the same browser subscription the admin uses, so the daily reminder reaches this device with the page closed
  async function pushSub() {
    const P = '/api/sessions?resource=portal', k = await (await fetch(`${P}&do=pushkey`)).json(); if (!k.key) return;
    const reg = await navigator.serviceWorker.register('/portal-sw.js', { scope: '/' }); for (let i = 0; i < 40 && !reg.active; i++) await new Promise(r => setTimeout(r, 250));
    const b = atob((k.key + '='.repeat((4 - k.key.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/')), key = Uint8Array.from(b, c => c.charCodeAt(0));
    const s = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    await fetch(`${P}&do=push`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sub: s.toJSON() }) });
  }
  const SAFE = () => { const later = Math.max(0, Math.min(M.ess, M.DP.pk2)); return row('sh', L('الأمان', 'Safety'), later > 0.5 ? L(`منهم ${E(later)} أساسيات الشهور الجاية`, `${E(later)} of it is the next months' essentials`) : L('للطوارئ', 'for emergencies'), E(later + M.R.stabilityAED), 'data-u="safe"'); };
  const PG = pages({ SAFE, txRow: t => txRow(t), h, esc, L, fmt, MCn, CUR, E, row, kv, bar, I, sheet, btns, days, go, dlg, M: () => M, DECK, draw: () => draw(), fresh: () => { isNew = true; }, findLog: n => { q = n; Object.assign(F, { t: 'all', type: 'all', cur: 'ALL' }); go('log'); }, natives: () => NAT, toast: h.toast, pushSub });

  /* 🌊 the income stream: before saving (agree / change), from an income entry, and from the plan page with any amount */
  let FL = null, answer = null;
  const fx = () => { const k = h.mainCur(); return { L, I, N: PG.N, esc, days, main: { k, r: h.rate(k) } }; };
  const flowSheet = (t, d, foot = '', head = '') => { FL = d; sheet(t, head + flowGraphic(d, fx()) + `<div class="act">${foot}<button type="button" class="sec" data-u="replay">${L('شغّلها تاني', 'Play again')}</button></div>`); playFlow(dlg, d, fx()); };
  const flowAsk = d => new Promise(ok => { if (!d) return ok('edit'); answer = ok; flowSheet(L('الفلوس هتروح فين؟', 'Where will it go?'), d, `<button type="button" class="pri" data-u="flok">${L('سجّله كده', 'Save it like this')}</button><button type="button" class="sec" data-u="fledit">${L('عدّل التوزيع', 'Change the split')}</button>`); });
  const reply = v => { const f = answer; answer = null; f?.(v); };
  dlg.addEventListener('close', () => { if (!dlg.open) reply(null); }); // the event comes late: another sheet may be open already
  const demo = (v, cu) => { const amts = cu === 'EGP' ? [5000, 20000, 50000, 200000] : [500, 2000, 5000, 20000]; flowSheet(L('الفلوس بتمشي إزاي؟', 'How does the money flow?'), h.flowDemo(v, cu), '', `<p class="m">${L('مثال على وضعك النهارده، ومش بيتسجّل. غيّر المبلغ وشوف.', 'An example on your situation today; nothing is saved. Change the amount and see.')}</p><div class="chips">${amts.map(x => `<button type="button" data-u="flowdemo" data-id="${x}" aria-pressed="${x === v}"><span class="n">${x.toLocaleString('en-US')} ${CUR[cu].s}</span></button>`).join('')}</div>`); };

  /* ＋ log an entry: the amount, what it was, done */
  function add(k = 'out', it, w = null) {
    const s = h.S(), d = s.essentials.find(e => e.daily) || s.essentials[0];
    A = { k, v: '', it: it || d?.id || '*fun', c: null, cat: h.incomeCats()[0] || '', days: 10, desc: '', w }; if (w) A.c = w; pad();
  }
  const curOf = () => A.c || (A.k === 'out' && M.S.essentials.find(e => e.id === A.it) ? h.cOf(M.S.essentials.find(e => e.id === A.it)) : h.mainCur());
  function pad() {
    const v = +A.v || 0, o = A.k === 'out', cu = curOf(), aed = v * h.rate(cu), chip = (k, v, n, on) => `<button type="button" data-u="${k}" data-id="${esc(v)}" aria-pressed="${on}">${n}</button>`;
    const jar = Math.max(0, h.jar()), over = o && A.it === '*fun' && aed - jar > 0.5, big = o && A.it === '*fun' && v && aed >= Math.max(100, jar * 0.4);
    const nd = h.nextDays(), keep = document.activeElement?.id === 'u2ds';
    sheet(L('سجّل معاملة', 'Log an entry'), `<div class="seg">${[['out', L('صرفت', 'Spent')], ['in', L('جالي دخل', 'Got money')]].map(([k, n]) => chip('kind', k, n, A.k === k)).join('')}</div>
    <div class="amt"><span class="n">${A.v || '0'}</span><button type="button" data-u="cur" aria-label="${L('غيّر العملة', 'Change currency')}">${CUR[cu].s}</button></div><p class="m eq2">${cu !== h.mainCur() && v ? `= <span class="n">${(aed / h.rate(h.mainCur())).toLocaleString('en-US', { maximumFractionDigits: 0 })} ${CUR[h.mainCur()].s}</span>` : ''}</p>
    ${o ? `<div class="chips">${M.S.essentials.map(e => chip('it', e.id, `${e.icon || ''} ${esc(e.name)}`, A.it === e.id)).join('')}${chip('it', '*fun', L('فلوس حرّة', 'Fun money'), A.it === '*fun')}${chip('flow', 'spend', L('حاجة تانية', 'Something else'), false)}</div>
      ${over ? `<p class="warn">${L(`الحصّالة فيها ${MC(jar)} بس. الباقي هيتسجّل سلفة من الأساسيات.`, `The jar only has ${MC(jar)}. The rest is logged as a loan from Essentials.`)}</p>` : ''}`
      : `<div class="chips">${h.incomeCats().map(n => chip('cat', n, esc(n), A.cat === n)).join('')}${M.S.job ? chip('flow', 'salary', L('المرتب', 'Salary'), false) : ''}${chip('flow', 'side', L('نوع تاني', 'Another kind'), false)}</div>
      <p class="m q rule">${I('sh')} ${M.c.xd > 0 ? L(`الدخل بيكمّل الأساسيات الأول: الدورة دي + ${M.c.xd} يوم من الجاية، وبعدها يروح للدين.`, `Income fills Essentials first: this cycle + ${M.c.xd} days of the next one, then it goes to your debt.`) : L('الدخل بيكمّل أساسيات الدورة دي الأول، والباقي يتوزّع.', 'Income fills this cycle’s Essentials first; the rest is split.')}</p>`}
    <div class="pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9, '.', 0, '⌫'].map(x => `<button type="button" data-u="num" data-id="${x}" ${x === '⌫' ? `aria-label="${L('امسح', 'Delete')}"` : ''}>${x}</button>`).join('')}</div>
    ${o ? walletPick(v, cu) : ''}${o ? `<input id="u2ds" class="desc" maxlength="140" placeholder="${L('وصف (لو حابب)', 'Description (optional)')}" aria-label="${L('وصف', 'Description')}" value="${esc(A.desc)}">` : ''}
    <button type="button" class="pri full" data-u="save" ${v ? '' : 'disabled'}>${o ? (over ? L('سجّله كسلفة', 'Log it as a loan') : L('سجّل المصروف', 'Log it')) : L('شوف التوزيع', 'See the split')}</button>${big ? `<button type="button" class="sec full" data-u="wait">${L('شراء مفاجئ؟ استنى 7 أيام', 'Impulse buy? Wait 7 days')}</button>` : ''}`);
    if (keep) document.getElementById('u2ds')?.focus();
  }
  // which wallet this spending comes out of: the typed currency when it has the money, otherwise the biggest one; tap to change
  const srcOf = (v, cu) => { const ps = h.payPockets(cu, [A.it === '*fun' ? 'reward' : 'essentials']); return { ps, p: ps.find(x => x.cu === A.w) || ps.find(x => x.cu === cu && h.inCur(v, cu, x.cu) <= x.v) || ps.slice().sort((a, b) => b.v * h.rate(b.cu) - a.v * h.rate(a.cu))[0] }; };
  const walletPick = (v, cu) => { const { ps, p } = srcOf(v, cu); if (!p) return ''; return `<div class="wpick"><small>${L('من', 'From')}</small>${ps.map(x => `<button type="button" data-u="wsel" data-id="${x.cu}" aria-pressed="${x === p}">${CUR[x.cu].f} <span class="n">${fmt(x.v, 0)} ${CUR[x.cu].s}</span>${x === p && v ? ` ${I('ch', 'ch')} <span class="n">${fmt(x.v - h.inCur(v, cu, x.cu), 0)}</span>` : ''}</button>`).join('')}</div>`; };
  // after a spending: the wallet goes down, the item (or the fun money) goes down with it, and what is left for today
  function spent(o) {
    const w = o.from || o.cur, it = h.S().essentials.find(e => e.id === o.item), sum = b => Object.values(b[w] || {}).reduce((a, v) => a + v, 0), remain = () => h.inView(c => { const m = model(c); return { l: m.left, r: it ? m.items.find(x => x.e.id === it.id)?.r?.remain : Math.max(0, h.jar()) / h.rate(h.mainCur()) }; });
    const b0 = h.walletBals(), m0 = remain(), un = h.logSpend(o), b1 = h.walletBals(), m1 = remain(), k = h.mainCur(), A0 = sum(b0), B0 = sum(b1);
    PG.done(un, L(`صرفت ${PG.N(o.amount, o.cur)}`, `Spent ${PG.N(o.amount, o.cur)}`), `<div class="row"><span class="g">${L('تقدر تصرف النهارده', 'You can still spend today')}</span><span class="ba"><small>${PG.N(Math.max(0, m0.l), k, 0)}</small>${I('ch', 'ch')}<b class="${m1.l < -0.5 ? 'bad' : ''}">${PG.N(Math.max(0, m1.l), k, 0)}</b></span></div>`,
      { from: { ic: CUR[w].f, t: L(`محفظة ال${CUR[w].n}`, `${CUR[w].n} wallet`), a: A0, b: B0, cu: w, bar: [100, A0 > 0 ? Math.max(0, B0 / A0 * 100) : 0] }, to: { ic: it ? it.icon || '🧾' : '🎉', t: it ? L(`فاضل لـ${it.name}`, `Left for ${it.name}`) : L('فاضل حرّ', 'Fun money left'), a: m0.r || 0, b: m1.r || 0, cu: k, bar: [100, m0.r > 0 ? (m1.r || 0) / m0.r * 100 : 0] } });
  }
  const num = k => { if (k === '⌫') A.v = A.v.slice(0, -1); else if (k === '.' ? !A.v.includes('.') : A.v.replace('.', '').length < 9) A.v = k === '.' && !A.v ? '0.' : (A.v === '0' && k !== '.' ? '' : A.v) + k; pad(); };
  const ACT = {
    tab: id => { sfx.tap?.(); go(id); }, back: () => go(tab, trail.pop() || null, true), view: id => go(tab, { view: id }), bell: () => PG.ACT.bell(), card: id => go(tab, { card: id }), page: id => go(tab, { page: id }), x: () => dlg.close(),
    eye: () => document.querySelector('#eye').click(), shark: () => h.shark(), set: () => SH.set(), add: () => { sfx.tap?.(); add(); }, res: () => h.inView(() => SH.res()), item: id => h.inView(() => SH.item(id)), // M holds main-currency numbers, so they print inside the same view
    daily: () => h.dailyDetails(), have: () => h.haveDetails(), debt: () => h.debtDetails(null), tx: id => { sel = id; const p = document.getElementById('u2p'); if (p?.offsetWidth) { h.inView(() => { p.innerHTML = PG.txInfo(id); }); root.querySelectorAll('.tx2').forEach(b => b.dataset.id === id ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current')); } else h.inView(() => sheet(L('المعاملة', 'Entry'), PG.txInfo(id))); }, extra: () => h.essExtra(),
    safe: () => h.inView(() => SH.safe()), spendw: cu => add('out', null, cu),
    edit: id => { dlg.close(); h.openEss(id); }, newitem: () => h.openEss(null), rebal: () => { dlg.close(); h.rebalance(); }, spendon: id => add('out', id),
    flow: id => { if (dlg.open) dlg.close(); h.flow(id); }, done: id => document.querySelector(`#cards [data-done="${CSS.escape(id)}"]`)?.click(),
    old: id => { dlg.close(); document.querySelector(id)?.click(); }, oldui: () => { localStorage.setItem('floosy.ui', 'old'); location.reload(); }, admin: () => { location.href = '/admin'; },
    allc: () => h.showAll(), flt: id => { const [k, v] = id.split(':'); F[k] = k === 'type' && F.type === v ? 'all' : v; more = 60; draw(); }, filt: () => { filt = !filt; draw(); }, fclear: () => { Object.assign(F, { t: 'all', type: 'all', cur: 'ALL' }); draw(); },
    csv: () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([h.log.csv({ ...F, q })], { type: 'text/csv' })); a.download = `floosy-${h.today()}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); },
    theme: () => { const o = ['dark', 'light', 'auto'], n = o[(o.indexOf(theme()) + 1) % 3]; try { localStorage.setItem('floosy.theme', n); } catch {} paint(); SH.set(); },
    off: () => { const on = !h.offline.on(); if (on) return sheet(L('يفتح من غير نت', 'Works without internet'), `<p>${L('الجهاز ده هيحتفظ بنسخة من بياناتك عشان يفتح ويسجّل من غير نت. شغّلها على موبايلك إنت بس، لأن أي حد يفتح المتصفح ده ممكن يوصل للنسخة.', 'This device keeps a copy of your data so it can open and log without internet. Only turn it on for your own phone: anyone who can open this browser could reach that copy.')}</p>` + btns([[L('شغّلها', 'Turn it on'), 'data-u="offon"', 1], [L('لأ', 'No'), 'data-u="x"']])); h.offline.set(false); SH.set(); },
    offon: () => { h.offline.set(true, h.S(), h.FILE); SH.set(); }, more: () => { more += 100; draw(); },
    kind: id => { A.k = id; pad(); }, it: id => { A.it = id; pad(); }, cat: id => { A.cat = id; pad(); }, days: id => { A.days = +id; pad(); }, num,
    cur: () => { const o = ['AED', 'EGP', 'USD', 'EUR', 'SAR']; A.c = o[(o.indexOf(curOf()) + 1) % o.length]; pad(); },
    save: () => { const v = +A.v, cu = curOf(); if (!(v > 0)) return; dlg.close(); A.k === 'out' ? spent({ item: A.it === '*fun' ? null : A.it, amount: v, cur: cu, desc: A.desc.trim(), from: A.it === '*fun' && v * h.rate(cu) - h.jar() > 0.5 ? null : srcOf(v, cu).p?.cu }) : h.logIncome({ amount: v, cur: cu }, { cat: A.cat, show: d => flowAsk(d) }); },
    flok: () => { const f = answer; answer = null; dlg.close(); f?.('ok'); }, fledit: () => { const f = answer; answer = null; dlg.close(); f?.('edit'); }, replay: () => playFlow(dlg, FL, fx()),
    flowdemo: id => { const cu = h.mainCur(); demo(+id || (cu === 'EGP' ? 20000 : 2000), cu); }, flowtx: id => { const d = h.flowParts(h.S().tx.find(t => t.id === id)); if (d) flowSheet(L('الدخل ده راح فين؟', 'Where did it go?'), d); },
    grp: id => h.inView(() => { const p = M.items.find(x => x.e.id === id); if (!p) return; const ks = [p, ...kidsOf(id)], sit = h.sit();
      sheet(`${p.e.icon || ''} ${esc(p.e.name)}`, `<p class="m">${L(`بند واحد في ${ks.length} أماكن. كل جزء بعملته، وبيتحسب بالأيام اللي إنت فيها في كل مكان. إنت دلوقتي في ${h.placeN(sit.me)}${sit.wife === sit.me ? ' ومراتك معاك' : ''}.`, `One item in ${ks.length} places. Each part is in its own currency and counts by the days you spend in each place. You are in ${h.placeN(sit.me)} now${sit.wife === sit.me ? ', with your wife' : ''}.`)}</p>
        ${ks.map(x => `<h4 class="ph">${partName(x)}</h4><div class="list">${row('cart', `${x.e.icon || ''} ${esc(x.e.name)}`, itemSt(x), x.r && !x.pre ? E(x.r.amt) : '', `data-u="item" data-id="${x.e.id}"`)}${!x.e.daily && !x.out && x.r && !x.pre ? row('card', x.paid ? L('✓ مدفوع', '✓ Paid') : L('ادفع الجزء ده', 'Pay this part'), '', '', `data-u="pay" data-id="${x.e.id}"`) : ''}${row('gear', L('عدّل الجزء ده', 'Edit this part'), x.e.where ? (x.e.whereMode === 'both' ? L('حسب إنت ومراتك فين', 'by you and your wife') : L('حسب إنت فين', 'by where you are')) : L('ثابت', 'fixed'), '', `data-u="edit" data-id="${x.e.id}"`)}</div>`).join('')}`); }),
    addin: () => add('in'), funspend: () => add('out', '*fun'),
    wsel: id => { A.w = id; pad(); },
    wait: () => { const v = +A.v, cu = curOf(); dlg.close(); h.wait7({ amount: v, cur: cu, name: A.desc.trim() || L('شراء', 'A purchase') }); } };
  Object.assign(ACT, Object.fromEntries(Object.entries(PG.ACT).filter(([k]) => !ACT[k])));
  const onClick = e => { if (e.target === dlg) return dlg.close(); const b = e.target.closest('[data-u]'); if (b) { e.stopPropagation(); ACT[b.dataset.u]?.(b.dataset.id); } };
  const onFile = e => { const f = e.target.closest?.('[data-rc]'); if (f?.files?.[0]) { const id = f.dataset.rc; h.receiptAdd(id, f.files[0]).then(() => { if (dlg.open) dlg.close(); }); } const d = e.target.dataset?.fd; if (d) { F[d] = e.target.value; draw(); } };
  root.addEventListener('change', onFile); dlg.addEventListener('change', onFile); root.addEventListener('pointermove', e => PG.hover(e)); root.addEventListener('pointerdown', e => PG.hover(e));
  root.addEventListener('click', onClick); dlg.addEventListener('click', onClick);
  root.addEventListener('input', e => { if (e.target.id === 'u2q') { q = e.target.value; more = 60; h.inView(c => { M = model(c); $('#u2l').innerHTML = logList(); }); } });
  dlg.addEventListener('input', e => { if (e.target.id === 'u2ds') A.desc = e.target.value; });
  document.addEventListener('keydown', e => {
    if (!dlg.open || !dlg.querySelector('.pad') || e.target.id === 'u2ds' && e.key !== 'Enter') return;
    const k = e.key === 'Backspace' ? '⌫' : e.key === '٫' || e.key === ',' ? '.' : '٠١٢٣٤٥٦٧٨٩'.includes(e.key) ? String('٠١٢٣٤٥٦٧٨٩'.indexOf(e.key)) : e.key;
    if (/^[0-9.⌫]$/.test(k)) { e.preventDefault(); num(k); }
    else if (k === 'Enter' && (e.target.id === 'u2ds' || !e.target.closest('button:not([data-u=num])')) && +A.v > 0) { e.preventDefault(); ACT.save(); }
  });
  // 📴 the shell worker (sw.js) lets the page open without internet; the numbers stay out of it
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || ['127.0.0.1', 'localhost'].includes(location.hostname))) navigator.serviceWorker.register('/finance/sw.js', { scope: '/finance' }).catch(() => {});
  setTimeout(() => { try { PG.ping(); } catch {} }, 6000); setInterval(() => { try { PG.ping(); } catch {} }, 60000);
  return { draw, go, card: id => go(tab, { card: id }) };
}
