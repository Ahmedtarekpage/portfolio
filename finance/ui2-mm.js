/* ui2-mm.js — accounts and statistics (owner, 2026-12-20: "like Money Manager: transactions, statistics, accounts").
   Accounts: one per currency plus gold, the total in any of them, and moving money between any two in one sheet.
   Statistics: where it went, month against month, and what to expect. Numbers come from app.js; nothing is worked out twice. */
export function money2(u, pg) {
  const { h, esc, L, fmt, MCn, CUR, E, row, bar, I, sheet, dlg, go, days } = u, { N, wsum, WN, PK, num, V, ACT, monthNav, reps, line, short, strip, locked } = pg, M = () => u.M();
  const G = 'XAU', sy = k => k === G ? L('جم', 'g') : CUR[k].s, nm = k => k === G ? L('دهب', 'Gold') : CUR[k].n, unitOf = () => { try { const x = localStorage.getItem('floosy.unit'); return x && CUR[x] ? x : h.mainCur(); } catch { return h.mainCur(); } };
  const R0 = k => h.rate(k) / h.rate(h.mainCur()); // one unit of k in the main currency
  const U = (v, k = unitOf()) => { const x = v / R0(k); return N(x, k === G ? G : k, k === G ? 2 : Math.abs(x) < 100 && k !== h.mainCur() ? 2 : 0); };

  /* ── accounts ── */
  const golds = () => h.S().holdings.filter(x => x.cur === G && +x.amount > 0), g24 = l => l.reduce((a, x) => a + x.amount * (+x.karat || 24) / 24, 0);
  function accounts() {
    const W = u.natives(), held = cu => h.S().holdings.filter(x => x.cur === cu).reduce((a, x) => a + (+x.amount || 0), 0), l = [...new Set(['AED', 'EGP', 'USD', ...Object.keys(W), ...h.S().holdings.map(x => x.cur).filter(c => c !== G)])].filter(c => CUR[c] && c !== G);
    const a = l.map(cu => ({ cu, w: W[cu] || {}, own: held(cu), v: wsum(W[cu] || {}) + held(cu) })).filter(x => ['AED', 'EGP', 'USD'].includes(x.cu) || Math.abs(x.v) > 0.5);
    return [...a, { cu: G, w: {}, v: g24(golds()) }];
  }
  V.accounts = () => {
    const { R, DP, have, ess } = M(), un = unitOf(), l = accounts(), later = Math.max(0, Math.min(ess, DP.pk2)), pos = l.reduce((a, x) => a + Math.max(0, x.v * R0(x.cu)), 0) || 1;
    return `<div class="grid"><div><div class="hero tot"><span class="two"><span class="m">${L('إجمالي اللي معاك', 'Everything you have')}</span></span><span class="big n">${h.locked() ? '•••' : fmt(have / R0(un), un === G ? 1 : 0)} <i>${sy(un)}</i></span>
        <span class="mix" aria-hidden="true">${l.filter(x => x.v > 0).map(x => `<i class="k-${x.cu}" style="flex:${(x.v * R0(x.cu) / pos).toFixed(4)}"></i>`).join('')}</span></div>
      <div class="seg unit" role="group" aria-label="${L('شوف الإجمالي بـ', 'Show the total in')}">${['AED', 'EGP', 'USD', G].map(k => `<button type="button" data-u="unit" data-id="${k}" aria-pressed="${un === k}">${nm(k)}</button>`).join('')}</div>
      ${R.debt > 0.5 ? `<div class="sum tri"><span><small>${L('معاك', 'You have')}</small><b>${U(have)}</b></span><span><small>${L('عليك', 'You owe')}</small><b class="bad">${U(R.debt)}</b></span><span><small>${L('الصافي', 'Net')}</small><b class="${have < R.debt ? 'bad' : 'good'}">${U(have - R.debt)}</b></span></div>` : ''}
      <h2>${L('الحسابات', 'Accounts')}</h2><div class="accs">${l.map(({ cu, v }) => `<button type="button" class="acc k-${cu}" data-u="wallet" data-id="${cu}"><span class="wt"><i class="em">${cu === G ? '🥇' : CUR[cu].f}</i><b>${nm(cu)}</b></span><strong class="${v < -0.5 ? 'bad' : ''}">${N(v, cu, cu === G ? 2 : 0)}</strong><small>${cu === un ? `${Math.round(Math.max(0, v * R0(cu)) / pos * 100)}%` : `≈ ${U(v * R0(cu))}`}</small></button>`).join('')}</div>
      <div class="act"><button type="button" class="pri" data-u="move">${L('حوّل بين الحسابات', 'Move between accounts')}</button></div></div>
      <div><h2>${L('الفلوس دي لإيه؟', 'What it is for')}</h2><div class="list">
        ${row('wal', L('أساسيات الدورة دي', 'Essentials, this cycle'), '', E(ess - later, ess - later < -0.5 ? 'bad' : ''), 'data-u="tab" data-id="money"')}${u.SAFE()}
        ${row('fun', L('فلوس حرّة', 'Fun money'), '', E(R.rewardAED, R.rewardAED < -0.5 ? 'bad' : ''), 'data-u="view" data-id="fun"')}${row('up', L('الاستثمار', 'Investing'), '', E(R.growthAED), 'data-u="card" data-id="c-inv"')}
        ${(R.goalAED || 0) > 0.5 ? row('hs', L('البيت والعربية', 'House and car'), '', E(R.goalAED), 'data-u="card" data-id="c-house"') : ''}${R.debt > 0.5 ? row('hand', L('الديون', 'Debts'), L('مش من فلوسك، دي عليك', 'not yours: you owe it'), E(-R.debt, 'bad'), 'data-u="view" data-id="debts"') : ''}</div>
      ${R.sadaqaAED > 0.5 ? `<p class="m">${L(`غير ${E(R.sadaqaAED)} صدقة مستنية تطلع، ومش محسوبة هنا.`, `Plus ${E(R.sadaqaAED)} set aside for sadaqa, not counted here.`)}</p>` : ''}
      <h2>${L('الأسعار', 'Rates')}</h2>${pg.rates()}</div></div>`;
  };
  V.wallets = V.accounts; // links made before today still open it
  ACT.unit = k => { try { localStorage.setItem('floosy.unit', k); } catch {} u.draw(); };
  const gold = V.gold = () => { const l = h.S().holdings.filter(x => x.cur === G), t = g24(l);
    return `<div class="grid"><div><div class="hero"><span class="m">${L('دهب معاك (بحساب عيار 24)', 'Gold you have (as 24K)')}</span><span class="big n">${h.locked() ? '•••' : fmt(t, 2)} <i>${sy(G)}</i></span><small>≈ ${E(t * R0(G))} · ${L('الجرام', 'a gram')} ${E(R0(G))}</small></div>
      <div class="act"><button type="button" class="pri" data-u="move" data-id=">XAU">${L('اشتريت دهب', 'Bought gold')}</button>${t > 0 ? `<button type="button" class="sec" data-u="move" data-id="XAU">${L('بعت دهب', 'Sold gold')}</button>` : ''}</div></div>
      <div><h2>${L('القطع', 'Pieces')}</h2><div class="list">${l.map(x => row('🥇', esc(x.name || nm(G)), L(`عيار ${x.karat || 24} · ${x.spare ? 'للأمان' : 'استثمار'}`, `${x.karat || 24}K · ${x.spare ? 'Safety' : 'Investing'}`), N(x.amount, G), `data-u="hold" data-id="${x.id}"`)).join('')}${row('plus', L('عندي دهب من قبل كده', 'I already had gold'), L('من غير ما يخصم من فلوسك', 'takes nothing from your money'), '', 'data-u="hold"')}</div></div></div>`; };
  ACT.wallet = cu => go(null, { view: cu === G ? 'gold' : 'wallet', cu });

  /* ── move money between two accounts ── */
  let X = null;
  const pockets = cu => Object.entries(X.W[cu] || {}).filter(([, v]) => v > 0.005).sort((a, b) => b[1] * h.rate(b[0]) - a[1] * h.rate(a[0])), uf = () => X.f === G ? h.rate(G) * ((X.gs.find(g => g.id === X.gf)?.karat || 24) / 24) : h.rate(X.f), ut = () => X.t === G ? h.rate(G) * ((+X.tk || 24) / 24) : h.rate(X.t);
  const has = () => X.f === G ? +X.gs.find(g => g.id === X.gf)?.amount || 0 : X.W[X.f]?.[X.b] || 0, live = () => X.a * uf() / ut(), got = () => X.g ?? live();
  ACT.move = (id = '') => {
    const W = h.walletBals(), gs = golds().map(g => ({ ...g })), best = Object.entries(W).map(([c, w]) => [c, wsum(w) * h.rate(c)]).sort((a, b) => b[1] - a[1])[0]?.[0] || 'AED', to = id?.startsWith?.('>') ? id.slice(1) : null, f = !to && id ? id : best;
    X = { W, gs, f, t: to || ['AED', 'EGP', 'USD'].find(c => c !== f), a: 0, g: null, b: '', gf: gs[0]?.id, tk: 24, use: 'stability', th: '' }; X.b = pockets(f)[0]?.[0] || ''; moveDraw();
  };
  const all = () => ['AED', 'EGP', 'USD', ...['EUR', 'SAR'].filter(c => wsum(X.W[c] || {}) > 0.5 || X.t === c), G];
  function moveDraw() {
    const box = (side, cur, v, ph) => `<div class="mv"><small>${side === 'f' ? L('من', 'From') : L('إلى', 'To')}</small><div class="chips wrap">${all().filter(c => side === 't' ? c !== X.f : c === G ? X.gs.length : true).map(c => `<button type="button" data-u="mv${side}" data-id="${c}" aria-pressed="${cur === c}"><i class="em">${c === G ? '🥇' : CUR[c].f}</i> ${nm(c)}</button>`).join('')}</div>
      <div class="pamt"><input id="u2m${side}" inputmode="decimal" dir="ltr" autocomplete="off" aria-label="${side === 'f' ? L('المبلغ اللي هيطلع', 'Amount leaving') : L('المبلغ اللي هيوصل', 'Amount arriving')}" value="${v}" placeholder="${ph}"><span>${sy(cur)}</span></div></div>`;
    const ps = X.f === G ? X.gs.map(g => [g.id, `${esc(g.name || nm(G))} ${g.karat || 24}`, g.amount, X.gf === g.id, 'mvg']) : pockets(X.f).map(([b, v]) => [b, PK[b][1](), v, X.b === b, 'mvb']);
    const tg = X.t !== G ? '' : `<div class="chips wrap">${X.gs.map(g => `<button type="button" data-u="mvh" data-id="${g.id}" aria-pressed="${X.th === g.id}">${L('زوّد', 'Add to')} ${esc(g.name || nm(G))} ${g.karat || 24}</button>`).join('')}${[24, 21, 18].map(k => `<button type="button" data-u="mvk" data-id="${k}" aria-pressed="${!X.th && X.tk === k}">${L(`جديد عيار ${k}`, `New ${k}K`)}</button>`).join('')}</div>${X.th ? '' : `<div class="seg">${[['stability', L('للأمان', 'For Safety')], ['growth', L('استثمار', 'Investing')]].map(([k, n]) => `<button type="button" data-u="mvu" data-id="${k}" aria-pressed="${X.use === k}">${n}</button>`).join('')}</div>`}`;
    sheet(L('حوّل بين الحسابات', 'Move between accounts'), `${box('f', X.f, X.a || '', '0')}<div class="chips wrap pk">${ps.map(([k, n, v, on, act]) => `<button type="button" data-u="${act}" data-id="${k}" aria-pressed="${on}">${n} <span class="n">${fmt(v, X.f === G ? 2 : 0)}</span></button>`).join('') || `<p class="m">${L('الحساب ده فاضي.', 'This account is empty.')}</p>`}${has() > 0 && !h.locked() ? `<button type="button" data-u="mvall">${L('الكل', 'All')}</button>` : ''}</div>
      <button type="button" class="swp" data-u="mvswap" aria-label="${L('اعكس', 'Swap')}">${I('swap')}</button>${box('t', X.t, X.g ?? '', fmt(live(), 2))}${tg}<div id="u2mi" aria-live="polite"></div><button type="button" class="pri full" data-u="mvgo">${L('حوّل', 'Move')}</button>`); moveInfo();
  }
  const state = () => { const a = X.a, g = got(), lost = live() - g; return { a, g, lost, err: !(a > 0) ? L('اكتب المبلغ', 'Type the amount') : a > has() + 0.005 ? L(`معاك ${fmt(has(), 2)} بس هنا.`, `You only have ${fmt(has(), 2)} here.`) : !(g > 0) ? L('اكتب وصل كام', 'Type what arrived') : '' }; };
  const tot = c => c === G ? g24(X.gs) : wsum(X.W[c] || {});
  function moveInfo() {
    const { a, g, lost, err } = state(), el = document.getElementById('u2mi'), one = a > 0 && g > 0 ? g / a : uf() / ut(), k24 = X.f === G ? (X.gs.find(q => q.id === X.gf)?.karat || 24) / 24 : 1, t24 = X.t === G ? X.tk / 24 : 1;
    const rt = one >= 1 ? `1 ${sy(X.f)} = ${fmt(one, 2)} ${sy(X.t)}` : `1 ${sy(X.t)} = ${fmt(1 / one, 2)} ${sy(X.f)}`;
    el.innerHTML = a > 0 && err ? `<p class="ferr" role="alert">${err}</p>` : `<div class="list sumy"><div class="row"><span class="g">${X.g == null ? L('سعر السوق', 'Market rate') : L('سعرك', 'Your rate')}</span><b><span class="n">${rt}</span></b></div>${err ? '' : pg.chg(nm(X.f), tot(X.f), tot(X.f) - a * k24, X.f) + pg.chg(nm(X.t), tot(X.t), tot(X.t) + g * t24, X.t)}</div>${!err && X.g != null && Math.abs(lost) > live() * 0.001 ? `<p class="m">${lost > 0 ? L(`الفرق عن سعر السوق: ${N(lost, X.t)} راحوا عمولة.`, `${N(lost, X.t)} less than the market rate (fees).`) : L(`أحسن من السوق بـ ${N(-lost, X.t)}.`, `${N(-lost, X.t)} better than the market.`)}</p>` : `<p class="m">${L('لو وصلك رقم مختلف، اكتبه في خانة "إلى".', 'If a different amount arrived, type it in "To".')}</p>`}`;
    const inp = document.getElementById('u2mt'); if (inp) inp.placeholder = fmt(live(), 2); dlg.querySelector('[data-u=mvgo]').disabled = !!err;
  }
  const set = f => v => { f(v); moveDraw(); };
  Object.assign(ACT, {
    mvf: set(c => { X.f = c; if (X.t === c) X.t = ['AED', 'EGP', 'USD'].find(q => q !== c); X.b = c === G ? '' : pockets(c)[0]?.[0] || ''; X.a = 0; X.g = null; }), mvt: set(c => { X.t = c; X.g = null; }), mvb: set(b => { X.b = b; }), mvg: set(g => { X.gf = g; X.g = null; }), mvh: set(g => { X.th = g; X.tk = X.gs.find(q => q.id === g).karat || 24; X.g = null; }), mvk: set(k => { X.th = ''; X.tk = +k; X.g = null; }), mvu: set(k => { X.use = k; }),
    mvall: set(() => { X.a = X.f === G ? has() : Math.floor(has() * 100) / 100; X.g = null; }), mvswap: () => { const t = X.t; if (t === G && !X.gs.length) return; X.t = X.f; ACT.mvf(t); },
    mvgo: () => { const { a, g, err } = state(); if (err) return; const sg = X.gs.find(q => q.id === X.gf), tb = X.t === G ? (X.th ? (X.gs.find(q => q.id === X.th).spare ? 'stability' : 'growth') : X.use) : X.f === G ? (sg.spare ? 'stability' : 'growth') : X.b;
      const undo = h.moveNow({ from: X.f, bk: X.f === G ? tb0(sg) : X.b, to: X.t, tb, debt: null, amount: a, toAmount: +g.toFixed(X.t === G ? 3 : 2), fee: 0, mkt: live(), hold: X.f === G ? X.gf : null, toHold: X.t === G ? X.th || null : null, toKarat: X.t === G ? X.tk : null, rate: uf(), toRate: ut() });
      const b4 = X, k = { f: X.f, t: X.t }, aF = tot(k.f), aT = tot(k.t); X = { ...b4, W: h.walletBals(), gs: golds() }; ;
      pg.done(undo, L(`اتحوّل ${N(a, k.f)}`, `${N(a, k.f)} moved`), '', { from: { ic: k.f === G ? '🥇' : CUR[k.f].f, t: nm(k.f), a: aF, b: tot(k.f), cu: k.f, bar: [100, aF > 0 ? tot(k.f) / aF * 100 : 0] }, to: { ic: k.t === G ? '🥇' : CUR[k.t].f, t: nm(k.t), a: aT, b: tot(k.t), cu: k.t } }); } });
  const tb0 = g => g.spare ? 'stability' : 'growth';
  dlg.addEventListener('input', e => { if (e.target.id === 'u2mf') { X.a = num(e.target.value); if (X.g == null) document.getElementById('u2mt').value = ''; moveInfo(); } if (e.target.id === 'u2mt') { X.g = e.target.value.trim() ? num(e.target.value) : null; moveInfo(); } });
  ACT.xfrom = cu => ACT.move(cu);

  /* ── statistics ── */
  let seg = 'spend'; const PAL = ['#7ea6f2', '#ffb62e', '#58d9a3', '#ff8d78', '#c58bf0', '#4fd0d8', '#8c9abd'];
  ACT.sseg = k => { seg = k; u.fresh(); u.draw(); };
  ACT.catlog = n => u.findLog(n);
  /** ring + list: the share, the amount, tap to see its entries. Colours are only a helper: every slice is named in the list */
  function ring(cats, mid) {
    const top = cats.slice(0, 6), rest = cats.slice(6).reduce((a, x) => a + x.v, 0), l = rest > 0.5 ? [...top, { n: L('الباقي', 'The rest'), v: rest, o: 1 }] : top, sum = l.reduce((a, x) => a + x.v, 0); if (!(sum > 0)) return `<p class="m none">${L('مفيش حاجة متسجّلة في الشهر ده.', 'Nothing logged this month.')}</p>`;
    let acc = 0; return `<div class="ring"><svg viewBox="0 0 42 42" aria-hidden="true"><circle class="rb" cx="21" cy="21" r="15.9"/>${l.map((x, i) => { const p = x.v / sum * 100, s = `<circle class="rs" pathLength="100" cx="21" cy="21" r="15.9" style="stroke:${PAL[x.o ? 6 : i]};--p:${Math.max(0.6, p - (l.length > 1 ? 1 : 0)).toFixed(2)};--o:${(-acc).toFixed(2)};--i:${i}"/>`; acc += p; return s; }).join('')}</svg><span class="rm"><small>${mid}</small><b>${E(sum)}</b></span></div>
      <ul class="hb2 rl">${l.map((x, i) => `<li style="--i:${i}">${x.o ? '<div>' : `<button type="button" data-u="catlog" data-id="${esc(x.n)}">`}<span><em style="background:${PAL[x.o ? 6 : i]}"></em><b>${esc(x.n)}</b><small>${Math.round(x.v / sum * 100)}%</small></span><b>${E(x.v)}</b><i style="--w:${(x.v / l[0].v * 100).toFixed(1)}%;background:${PAL[x.o ? 6 : i]}"></i>${x.o ? '</div>' : '</button>'}</li>`).join('')}</ul>`;
  }
  V.stats = () => {
    if (h.locked()) return locked(); const { c, DP, R, items, have } = M(), tabs = `<div class="seg">${[['spend', L('المصاريف', 'Spending')], ['income', L('الدخل', 'Income')], ['next', L('المتوقع', 'Expected')]].map(([k, n]) => `<button type="button" data-u="sseg" data-id="${k}" aria-pressed="${seg === k}">${n}</button>`).join('')}</div>`;
    if (seg === 'next') {
      const D = h.stats(c), f = h.debtFree(c), evs = D.events.filter(e => !e.far).slice(0, 7), y = D.net.proj[11], st = new Date(h.cycleStart() + 'T00:00:00'), past = Math.max(1, Math.round((new Date(h.today() + 'T00:00:00') - st) / 864e5) + 1);
      const dl = items.filter(x => x.e.daily && x.r && !x.pre), sp = dl.reduce((a, x) => a + x.r.spent, 0), am = dl.reduce((a, x) => a + x.r.amt, 0), pace = sp / past, end = am - sp - pace * Math.max(0, DP.daysLeft - 1), t = (i, l, v, s, cls = '') => `<div>${I(i)}<small>${l}</small><b class="${cls}">${v}</b><small>${s}</small></div>`;
      return `${tabs}<div class="tiles nx">${am > 0.5 ? t('cart', L('مصاريف الدورة دي', "This cycle's daily money"), end >= 0 ? L(`هيفضل ${E(end)}`, `${E(end)} left over`) : L(`هتعدّي بـ ${E(-end)}`, `${E(-end)} over`), L(`بتصرف ${E(pace)} في اليوم`, `you spend ${E(pace)} a day`), end >= 0 ? 'good' : 'bad') : ''}
        ${f ? t('card', L('الديون تخلص', 'Debts are gone'), h.monthName(f.date), L(`فاضل ${E(R.debt)}`, `${E(R.debt)} left`)) : R.debt > 0.5 ? t('card', L('الديون', 'Debts'), L('محتاج دخل أكتر', 'Needs more income'), L(`فاضل ${E(R.debt)}`, `${E(R.debt)} left`)) : ''}${y ? t('up', L('صافيك بعد سنة', 'Net in a year'), E(y.v), L(`دلوقتي ${E(have - R.debt)}`, `now ${E(have - R.debt)}`), y.v >= have - R.debt ? 'good' : 'bad') : ''}</div>
        <div class="grid"><section><h2>${L('الصافي: لحد النهارده والمتوقع', 'Net: so far and expected')}</h2><div class="panel">${line(D.net)}</div></section><section>${evs.length ? `<h2>${L('المحطات الجاية', 'What comes next')}</h2><ol class="tl">${evs.map((e, i) => `<li style="--i:${i}"><b>${strip(e.h)}</b><small>${h.monthName(new Date(e.t))}</small></li>`).join('')}</ol>` : ''}<p class="m">${L('ده متوقع مش وعد: محسوب على دخلك وصرفك زي ما هم دلوقتي، وبيتغيّر مع كل معاملة.', 'An estimate, not a promise: based on your income and spending as they are now. It moves with every entry.')}</p></section></div>`;
    }
    const inc = seg === 'income', D = h.stats(c), { ks, k, r, p } = reps(), mx = Math.max(1, ...D.cycles.flatMap(x => [x.income, x.spent])), now = inc ? r.income : r.spent, was = p && (inc ? p.income : p.spent), d = was > 0.5 ? Math.round((now - was) / was * 100) : null, kk = ks.slice(-D.cycles.length);
    return `${tabs}<div class="grid"><section><div class="panel">${monthNav(k, ks)}${ring(inc ? r.inc : r.cats, inc ? L('دخل الشهر', 'Income') : L('صرفت', 'Spent'))}${d == null ? '' : `<p class="m dl">${d === 0 ? L('زي الشهر اللي قبله بالظبط.', 'Same as the month before.') : d > 0 ? L(`أكتر من الشهر اللي قبله بـ ${d}%.`, `${d}% more than the month before.`) : L(`أقل من الشهر اللي قبله بـ ${-d}%.`, `${-d}% less than the month before.`)}</p>`}</div></section>
      <section><h2>${L('شهر بشهر', 'Month by month')}</h2><div class="panel"><div class="lg2"><span class="c1">${L('دخل', 'Income')}</span><span class="c2">${L('صرف', 'Spending')}</span></div><div class="cols" dir="ltr">${D.cycles.map((x, i) => `<button type="button" data-u="rep" data-id="${kk[i]}" aria-pressed="${kk[i] === k}" aria-label="${esc(x.label)}"><span class="cb"><i class="c1" style="height:${(x.income / mx * 100).toFixed(1)}%;--i:${i}"><em>${short(x.income)}</em></i><i class="c2" style="height:${(x.spent / mx * 100).toFixed(1)}%;--i:${i}"><em>${short(x.spent)}</em></i></span><small>${esc(x.label)}</small></button>`).join('')}</div></div>
      <div class="list">${row('cal', L('ملخص الشهر', 'The month in short'), '', '', 'data-u="view" data-id="report"')}${row('pie', L('التحليل الكامل', 'Full analysis'), '', '', 'data-u="page" data-id="stats"')}</div></section></div>`;
  };
  V.charts = V.stats;
}
