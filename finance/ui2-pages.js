import { money2 } from './ui2-mm.js';
import { life } from './ui2-life.js';
import { payScene, playScene } from './ui2-flow.js';
/* ui2-pages.js — the inner screens of the simple layout (owner, 2026-12-20): wallets, debts, charts, the month in short,
   repeating expenses, alerts, one entry's details. They only draw and open forms; every number and every save is in app.js. */
export function pages(u) {
  const { h, esc, L, fmt, MCn, CUR, E, row, kv, bar, I, sheet, btns, days, go, dlg } = u, M = () => u.M();
  const N = (v, cu, d = 2) => `<span class="n">${fmt(v, Math.abs(v) >= 1000 ? 0 : d)} ${cu === 'XAU' ? L('جم', 'g') : CUR[cu]?.s || cu}</span>`;
  const num = s => parseFloat(String(s ?? '').replace(/[٠-٩]/g, x => '٠١٢٣٤٥٦٧٨٩'.indexOf(x)).replace(/٫/g, '.').replace(/[^\d.]/g, '')) || 0;
  const CURS = ['AED', 'EGP', 'USD', 'EUR', 'SAR'];
  const month = k => new Date(+k.slice(0, 4), +k.slice(5, 7) - 1, 1);
  const V = {}, ACT = {};
  let repK = null;

  /* a small form: fields = [{ id, l, v, t: text|num|date|sel|chk, o: [[value, label]] }] */
  let onForm = null;
  const form = (title, fields, go1, label, extra = '') => {
    onForm = go1;
    sheet(title, `<div class="form">${fields.filter(Boolean).map(f => f.t === 'chk' ? `<label class="chk2"><input type="checkbox" data-f="${f.id}" ${f.v ? 'checked' : ''}><span><b>${f.l}</b>${f.s ? `<small>${f.s}</small>` : ''}</span></label>`
      : `<label><span>${f.l}</span>${f.t === 'sel' ? `<select data-f="${f.id}">${f.o.map(([v, n]) => `<option value="${esc(v)}" ${String(v) === String(f.v) ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>` : `<input data-f="${f.id}" type="${f.t === 'date' ? 'date' : 'text'}" ${f.t === 'num' ? 'inputmode="decimal" dir="ltr"' : ''} value="${esc(f.v ?? '')}" placeholder="${esc(f.p || '')}" maxlength="${f.max || 60}" ${f.ltr ? 'dir="ltr"' : ''}>`}</label>`).join('')}</div>
      <p class="ferr" role="alert"></p><button type="button" class="pri full" data-u="form">${label}</button>${extra}`);
  };
  const val = id => { const x = dlg.querySelector(`[data-f="${id}"]`); return x?.type === 'checkbox' ? x.checked : x?.value ?? ''; };
  const bad = t => { const p = dlg.querySelector('.ferr'); if (p) p.textContent = t; return false; };
  ACT.form = () => { if (onForm?.() !== false && dlg.open && !dlg.dataset.keep) dlg.close(); };

  /* ── wallets: one card per currency, each opens on its own ── */
  const PK = { essentials: ['wal', () => L('الأساسيات', 'Essentials')], reward: ['fun', () => L('فلوس حرّة', 'Fun money')], stability: ['sh', () => L('الطوارئ', 'Emergency')], growth: ['up', () => L('الاستثمار', 'Investing')], goal: ['hs', () => L('البيت والعربية', 'House and car')] };
  const wsum = w => Object.values(w).reduce((a, v) => a + v, 0), WN = cu => L(`محفظة ال${CUR[cu].n}`, `${CUR[cu].n} wallet`);
  const rates = () => `<div class="list">${['USD', 'EUR', 'SAR', 'EGP'].filter(k => k !== h.mainCur()).concat(h.mainCur() !== 'AED' ? ['AED'] : []).map(k => row(CUR[k].f, `1 ${CUR[k].n}`, h.S().manual[k] ? L('كاتبه بإيدك', 'typed by you') : '', `<span class="n">${px(k)}</span>`, `data-u="rate" data-id="${k === 'AED' ? 'EGP' : k}"`)).join('')}${row('🥇', L('جرام دهب 24', 'Gold, 24K gram'), '', `<span class="n">${px('XAU')}</span>`, 'data-u="rate" data-id="XAU"')}</div>`;
  V.wallet = ({ cu }) => {
    const w = u.natives()[cu] || {}, v = wsum(w), txs = M().S.tx.filter(t => h.cOf(t) === cu || t.to === cu).sort(h.txOrder(M().S.tx)), val = x => cu === h.mainCur() ? '' : `≈ ${E(x * h.rate(cu))}`;
    return `<div class="grid"><div><div class="hero"><span class="m">${L('في المحفظة دي', 'In this wallet')}</span><span class="big n ${v < -0.5 ? 'bad' : ''}">${fmt(v, 0)} <i>${CUR[cu].s}</i></span><small>${val(v)}</small></div>
      <div class="act"><button type="button" class="pri" data-u="spendw" data-id="${cu}">${L('صرفت منها', 'Spend from it')}</button><button type="button" class="sec" data-u="move" data-id="${cu}">${L('حوّل منها', 'Move from it')}</button></div>
      ${spotsBox(cu, v)}
      <h2>${L('متقسّمة على', 'Split into')}</h2><div class="list">${Object.entries(w).filter(([b, x]) => Math.abs(x) > 0.005 || b === 'essentials').map(([b, x]) => `<div class="row">${I(PK[b][0])}<span class="g"><b>${PK[b][1]()}</b><small>${val(x)}</small></span><b class="${x < 0 ? 'bad' : ''}">${N(x, cu)}</b></div>`).join('')}</div></div>
      <div><h2>${L('حركة المحفظة', 'Wallet entries')}</h2><div class="list">${txs.slice(0, 20).map(u.txRow).join('') || `<div class="row"><span class="g">${L('لسه مفيش حركة بالعملة دي', 'No entries in this currency yet')}</span></div>`}</div></div></div>`;
  };
  /* 📍 where the money is (owner, 2027-01-01): a list of places, a count, a move. Nothing here changes Essentials or any number. */
  const SPOT_IDEAS = () => [L('👛 الجيب', '👛 Pocket'), L('📱 فودافون كاش', '📱 Vodafone Cash'), L('🏦 البنك', '🏦 Bank'), L('💳 إنستاباي', '💳 InstaPay'), L('🏠 البيت', '🏠 Home')];
  const spotsBox = (cu, total) => {
    const b = h.spotBals(cu, total);
    if (!b) return `<h2>${L('فلوسك فين؟', 'Where is it?')}</h2><div class="list">${row('wal', L('قسّمها على أماكن', 'Split it by place'), L('الجيب، فودافون كاش، البنك…', 'Pocket, Vodafone Cash, bank…'), '', `data-u="spots" data-id="${cu}"`)}</div>`;
    return `<h2>${L('فلوسك فين؟', 'Where is it?')}</h2><div class="list">${b.map(p => `<div class="row"><span class="g"><b>${esc(p.n)}</b>${p.main ? `<small>${L('أي حاجة من غير مكان بتتحسب هنا', 'Anything logged without a place counts here')}</small>` : ''}</span><b class="${p.bal < -0.5 ? 'bad' : ''}">${N(p.bal, cu)}</b></div>`).join('')}</div>
      <div class="act">${b.length > 1 ? `<button type="button" class="sec" data-u="spmv" data-id="${cu}">${L('نقلت فلوس', 'Moved money')}</button>` : ''}<button type="button" class="sec" data-u="spots" data-id="${cu}">${L('عدّها تاني', 'Count again')}</button></div>`;
  };
  let SP = null;
  ACT.spots = cu => { const total = wsum(u.natives()[cu] || {}), b = h.spotBals(cu, total);
    SP = { cu, total, rows: b ? b.map(p => ({ id: p.id, n: p.n, v: +Math.max(0, p.bal).toFixed(2) })) : [{ n: L('👛 الجيب', '👛 Pocket'), v: +Math.max(0, total).toFixed(2) }] }; spDraw(); };
  function spDraw() {
    const { cu, total, rows } = SP, sum = rows.reduce((a, r) => a + (+r.v || 0), 0), diff = sum - total, have = new Set(rows.map(r => r.n));
    sheet(L('فلوسك فين؟', 'Where is your money?'), `<p class="m">${L('اكتب اللي موجود فعلاً في كل مكان. أول واحد هو الأساسي: أي حاجة تتسجّل من غير مكان بتتحسب عليه.', 'Type what is really in each place. The first is the main one: anything logged without a place counts there.')}</p>
      <div class="form sprows">${rows.map((r, i) => `<div class="sprow"><input data-sp="n" data-i="${i}" value="${esc(r.n)}" maxlength="40" aria-label="${L('اسم المكان', 'Place name')}"><input data-sp="v" data-i="${i}" inputmode="decimal" dir="ltr" value="${r.v || ''}" placeholder="0" aria-label="${L('المبلغ', 'Amount')}">${rows.length > 1 ? `<button type="button" class="ib" data-u="sprm" data-id="${i}" aria-label="${L('شيل', 'Remove')}">${I('x')}</button>` : ''}</div>`).join('')}</div>
      <div class="chips">${SPOT_IDEAS().filter(n => !have.has(n)).map(n => `<button type="button" data-u="spadd" data-id="${esc(n)}">+ ${esc(n)}</button>`).join('')}<button type="button" data-u="spadd" data-id="">+ ${L('مكان تاني', 'Another place')}</button></div>
      <div id="spsum">${spSum(sum, diff, cu)}</div>
      <button type="button" class="pri full" data-u="spsave">${L('احفظ', 'Save')}</button>${h.spotsOf(cu) ? `<button type="button" class="sec full" data-u="spoff">${L('ما تقسّمش محفظة ال' + CUR[cu].n, 'Stop splitting this wallet')}</button>` : ''}`);
  }
  const spSum = (sum, diff, cu) => `<div class="list sumy"><div class="row"><span class="g">${L('المجموع', 'Total')}</span><b>${N(sum, cu)}</b></div></div>${Math.abs(diff) > 0.5 ? `<p class="m">${L(`فلوسي حاسب إن معاك ${N(SP.total, cu)}. ${diff > 0 ? `عدّيت ${N(diff, cu)} زيادة` : `ناقص ${N(-diff, cu)}`}، وده هيتحط على أول مكان. لو الفرق ده حقيقي، صلّحه من "رتّب فلوسي مع البنك".`, `Floosy counts ${N(SP.total, cu)}. You counted ${N(Math.abs(diff), cu)} ${diff > 0 ? 'more' : 'less'}; it goes on the first place. If it is real, fix it with “Match with my bank”.`)}</p>` : ''}`;
  const spRead = () => dlg.querySelectorAll('[data-sp]').forEach(x => { const r = SP.rows[+x.dataset.i]; if (r) r[x.dataset.sp] = x.dataset.sp === 'v' ? num(x.value) : x.value.trim(); });
  dlg.addEventListener('input', e => { if (!SP || !e.target.dataset?.sp) return; spRead(); const sum = SP.rows.reduce((a, r) => a + (+r.v || 0), 0), el = document.getElementById('spsum'); if (el) el.innerHTML = spSum(sum, sum - SP.total, SP.cu); });
  ACT.spadd = n => { spRead(); SP.rows.push({ n: n || '', v: 0 }); spDraw(); dlg.querySelectorAll('[data-sp="' + (n ? 'v' : 'n') + '"]')[SP.rows.length - 1]?.focus(); };
  ACT.sprm = i => { spRead(); SP.rows.splice(+i, 1); spDraw(); };
  ACT.spsave = () => { spRead(); const rows = SP.rows.filter(r => r.n); if (!rows.length) return; dlg.close(); h.spotsSave(SP.cu, rows); };
  ACT.spoff = () => { dlg.close(); h.spotsSave(SP.cu, []); };
  /* 👛 My wallet settings: which item is his pocket money, and how much of it is clothes */
  const PCTS = [[1 / 3, L('1/3 للهدف · 2/3 للأسابيع', '1/3 goal · 2/3 weeks')], [1 / 2, L('النص للهدف · النص للأسابيع', 'Half and half')], [2 / 3, L('2/3 للهدف · 1/3 للأسابيع', '2/3 goal · 1/3 weeks')], [3 / 4, L('3/4 للهدف · 1/4 للأسابيع', '3/4 goal · 1/4 weeks')]];
  const WNm = k => k === 'walF' ? L('الترفيه', 'Entertainment') : L('جيبي', 'My pocket'), WTo = k => (k === 'walF' ? 'للترفيه' : 'لجيبي');
  ACT.walset = () => { const K = u.wk(), s = h.S(), w = s[K], goal = K === 'walF', other = h.WKEYS.filter(k => k !== K).map(k => s[k]?.item), its = s.essentials.filter(e => !e.part && !other.includes(e.id)),
      def = w?.item || (its.find(e => goal ? /entertain|ترفيه|fun/i.test(e.name) : /pocket|جيب|مصروف/i.test(e.name)) || its[0])?.id, sel = { id: 'it', l: goal ? L('أنهي بند هو فلوس الترفيه؟', 'Which item is your entertainment money?') : L('أنهي بند هو مصروفك؟', 'Which item is your pocket money?'), t: 'sel', v: def, o: its.map(e => [e.id, `${e.icon || ''} ${e.name} · ${fmt(+e.amount || 0)} ${CUR[h.cOf(e)]?.s || ''}`]) };
    const off = w ? `<button type="button" class="sec full" data-u="waloff">${L(`وقّف ${WNm(K)}`, `Turn off ${WNm(K)}`)}</button>` : '';
    if (goal) return form(WNm(K), [sel, { id: 'gn', l: L('الهدف إيه؟', 'What is the goal?'), v: w?.goal?.n || '', p: L('مثال: سفرية، بلايستيشن', 'e.g. a trip, a PlayStation'), max: 60 },
      { id: 'gt', l: L('محتاج كام للهدف؟', 'How much does the goal need?'), t: 'num', v: w?.goal?.target || '' }, { id: 'gd', l: L('عايز توصله إمتى؟ (اختياري)', 'By when? (optional)'), t: 'date', v: w?.goal?.date || '' },
      { id: 'pc', l: L('قد إيه من كل تحويل يروح للهدف؟ (الباقي للأسابيع)', 'How much of each move goes to the goal? (the rest is for the weeks)'), t: 'sel', v: String(PCTS.reduce((a, x) => Math.abs(x[0] - (w?.pct ?? 2 / 3)) < Math.abs(a - (w?.pct ?? 2 / 3)) ? x[0] : a, 2 / 3)), o: PCTS.map(([v, n]) => [String(v), n]) }],
      () => { const it = val('it'), pc = +val('pc'); if (!s.essentials.some(x => x.id === it)) return bad(L('اختار بند.', 'Pick an item.')); if (!val('gn').trim()) return bad(L('اكتب الهدف.', 'Type the goal.')); h.walSet({ item: it, gn: val('gn'), gt: num(val('gt')), gd: val('gd'), pct: pc }, K); }, L('احفظ', 'Save'), off);
    form(WNm(K), [sel, { id: 'c', l: L('كام منه للهدوم؟ (الباقي بيتقسم على الأيام)', 'How much of it is for clothes? (the rest is spread over the days)'), t: 'num', v: w ? w.clothes : 1000 }],
      () => { const it = val('it'), c = num(val('c')), e = s.essentials.find(x => x.id === it); if (!e) return bad(L('اختار بند.', 'Pick an item.')); if (c > (+e.amount || 0)) return bad(L('الهدوم أكتر من البند كله.', 'Clothes are more than the whole item.')); h.walSet({ item: it, clothes: c }, K); }, L('احفظ', 'Save'), off); };
  ACT.waloff = () => { dlg.close(); h.walSet(null, u.wk()); };
  /* 🛒 the buy list form: name, who it is for, price, link. Only for deciding: nothing here takes money. */
  const FOR = [['me', L('👤 جيبي', '👤 Me')], ['home', L('🏠 البيت', '🏠 Home')], ['fun', L('🎮 ترفيه', '🎮 Fun')], ['other', L('📦 تاني', '📦 Other')]];
  ACT.buyadd = id => { const B = h.buyInfo(), b = id && B.list.find(x => x.id === id), cu = b?.cur || h.walInfo('wal')?.cu || h.mainCur();
    form(b ? L('عدّل', 'Edit') : L('عايز أشتري', 'I want to buy'), [{ id: 'n', l: L('إيه هي؟', 'What is it?'), v: b?.n, p: L('مثال: سماعة', 'e.g. headphones'), max: 80 },
      { id: 'f', l: L('لمين؟', 'For?'), t: 'sel', v: b?.for || 'me', o: FOR },
      { id: 'p', l: L(`بكام؟ (${CUR[cu].s})`, `How much? (${CUR[cu].s})`), t: 'num', v: b?.price || '' },
      { id: 'u', l: L('اللينك لو لقيته (اختياري)', 'The link if you found it (optional)'), v: b?.url, p: 'https://…', max: 500, ltr: 1 }],
      () => { const n = val('n').trim(); if (!n) return bad(L('اكتب اسمها.', 'Type its name.')); h.buySave({ id: b?.id, n, for: val('f'), price: num(val('p')), url: val('u'), cur: cu }); },
      b ? L('احفظ', 'Save') : L('ضيفها', 'Add it'), b ? '' : `<p class="m">${L(`بعد ${B.days} أيام هسألك: لسه محتاجها ولا كان ماركتنج بس؟ القايمة دي للقرار بس، مش بتخصم فلوس.`, `After ${B.days} days I will ask: still need it, or was it only marketing? This list is only for deciding; it takes no money.`)}</p>`); };
  ACT.buybuy = id => { const b = h.buyInfo().list.find(x => x.id === id); if (!b) return;
    form(L(`اشتريت ${esc(b.n)}`, `Bought ${esc(b.n)}`), [{ id: 'p', l: L(`دفعت كام؟ (${CUR[b.cur]?.s || ''})`, `How much did you pay? (${CUR[b.cur]?.s || ''})`), t: 'num', v: b.price || '' }],
      () => { h.buySet(id, 'bought', { paid: num(val('p')) }); }, L('✓ اشتريتها', '✓ Bought'), `<p class="m">${L('ده للتحليل بس. لو عايز تسجّله مصروف، سجّله من + زي العادي.', 'This is only for the analytics. To log it as spending, use + as usual.')}</p>`); };
  /* 👛 "I moved money to my wallet" (owner, 2027-01-01): an amount, from where to where. Pocket: clothes fill first, then the weeks.
     Entertainment: each move is split, the goal's % and the rest to the weeks. */
  let WF = null;
  const wfSplit = (w, v) => { const c = w.goal ? v * w.goal.pct : Math.max(0, Math.min(w.C - w.clothesIn, v)); return [c, v - c]; };
  ACT.walfund = k => { if (k && h.WKEYS.includes(k)) u.setWk(k); const K = u.wk(), w = h.walInfo(K); if (!w) return ACT.walset(); const sp = h.spotsOf(w.cu), main = sp?.list[0]?.id;
    WF = { K, w, sp, v: +Math.max(0, w.missing).toFixed(0) || '', from: sp ? (sp.list.find(p => /cib|bank|بنك/i.test(p.n)) || sp.list[sp.list.length - 1]).id : null, to: main }; wfDraw(); };
  function wfDraw() {
    const { w, sp, K } = WF, cu = w.cu, D = M().DP.sp, short = D && D.nowHave < D.Ec - 0.5, pick = (k, on) => `<div class="chips">${sp.list.map(p => `<button type="button" data-u="${k}" data-id="${p.id}" aria-pressed="${p.id === on}">${esc(p.n)}</button>`).join('')}</div>`;
    const v = num(WF.v), [c, rest] = wfSplit(w, v), nm = WNm(K);
    sheet(L(`حوّلت ${WTo(WF.K)}`, `Moved to ${nm}`), `<p class="m">${L(`ده مش مصروف: اللي بيتخصم هو اللي بتصرفه بس. حوّلت الدورة دي ${N(w.F, cu)} من ${N(w.A, cu)}.`, `It is not spending: only what you spend is. Moved this cycle: ${N(w.F, cu)} of ${N(w.A, cu)}.`)}</p>
      <div class="pamt"><input id="u2wf" inputmode="decimal" dir="ltr" autocomplete="off" value="${WF.v}" placeholder="0" aria-label="${L('المبلغ', 'Amount')}"><span>${CUR[cu].s}</span></div>
      ${sp && sp.list.length > 1 ? `<h4>${L('من', 'From')}</h4>${pick('wff', WF.from)}<h4>${L('لـ', 'To')}</h4>${pick('wft', WF.to)}` : ''}
      <div id="u2wfs">${wfSum(w, v, c, rest, cu, short)}</div>
      <p class="ferr" role="alert"></p><button type="button" class="pri full" data-u="wfgo">${L('سجّل التحويل', 'Save the move')}</button>`);
  }
  const wfSum = (w, v, c, rest, cu, short) => v > 0 ? `<div class="list sumy">${c > 0.5 ? `<div class="row"><span class="g">${w.goal ? L(`🎯 للهدف (${Math.round(w.goal.pct * 100)}%)`, `🎯 To the goal (${Math.round(w.goal.pct * 100)}%)`) : L('للهدوم (الأول)', 'To clothes (first)')}</span><b>${N(c, cu, 0)}</b></div>` : ''}${rest > 0.5 ? `<div class="row"><span class="g">${L('للأسابيع بالترتيب', 'To the weeks, in order')}</span><b>${N(rest, cu, 0)}</b></div>` : ''}</div>${short ? `<p class="warn">${L('الأساسيات ناقصة الدورة دي، فالتحويل ده بياكل من فلوس الفواتير.', 'Essentials are short this cycle, so this eats into the bills.')}</p>` : ''}` : '';
  dlg.addEventListener('input', e => { if (e.target.id !== 'u2wf' || !WF) return; WF.v = e.target.value; const w = WF.w, v = num(WF.v), [c, rest] = wfSplit(w, v), D = M().DP.sp; document.getElementById('u2wfs').innerHTML = wfSum(w, v, c, rest, w.cu, D && D.nowHave < D.Ec - 0.5); });
  ACT.wff = id => { WF.v = document.getElementById('u2wf')?.value ?? WF.v; WF.from = id; if (WF.to === id) WF.to = WF.sp.list.find(p => p.id !== id)?.id; wfDraw(); };
  ACT.wft = id => { WF.v = document.getElementById('u2wf')?.value ?? WF.v; WF.to = id; if (WF.from === id) WF.from = WF.sp.list.find(p => p.id !== id)?.id; wfDraw(); };
  ACT.wfgo = () => { const v = num(document.getElementById('u2wf')?.value); if (!(v > 0)) return bad(L('اكتب المبلغ', 'Type the amount')); dlg.close(); const nm = WNm(WF.K), un = h.walFund({ amount: v, from: WF.sp ? WF.from : null, to: WF.sp ? WF.to : null, key: WF.K }); if (un) h.toast(L(`حوّلت ${fmt(v, 0)} ${CUR[WF.w.cu].s} ${WTo(WF.K)}`, `Moved ${fmt(v, 0)} ${CUR[WF.w.cu].s} to ${nm}`), un); };
  ACT.walfdel = id => { const K = h.WKEYS.find(k => (h.S()[k]?.fund || []).some(x => x.id === id)), f = K && h.S()[K].fund.find(x => x.id === id); if (!f) return; const cu = h.walInfo(K)?.cu || 'EGP'; sheet(L('التحويل ده', 'This move'), `<p>${L(`حوّلت ${N(f.amount, cu)} يوم ${h.dayName(new Date(f.date + 'T00:00:00'))}.`, `Moved ${N(f.amount, cu)} on ${h.dayName(new Date(f.date + 'T00:00:00'))}.`)}</p>${btns([[L('سيبه', 'Keep it'), 'data-u="x"', 1], [L('امسح التحويل ده', 'Delete this move'), `data-u="walfdel2" data-id="${id}"`]])}`); };
  ACT.walfdel2 = id => { dlg.close(); h.walFundDel(id); };
  let MV = null;
  ACT.spmv = cu => { const b = h.spotBals(cu, wsum(u.natives()[cu] || {})); MV = { cu, b, from: b[0].id, to: b[1].id, v: 0 }; mvDraw(); };
  function mvDraw() {
    const { cu, b, from, to } = MV, pick = (k, on) => `<div class="chips">${b.map(p => `<button type="button" data-u="${k}" data-id="${p.id}" aria-pressed="${p.id === on}">${esc(p.n)}</button>`).join('')}</div>`;
    sheet(L('نقلت فلوس', 'Moved money'), `<p class="m">${L('زي ما تسحب من فودافون كاش للجيب. ده بيغيّر مكان الفلوس بس، مش أي رقم تاني.', 'Like cashing out Vodafone Cash to your pocket. It only changes where the money is, nothing else.')}</p>
      <h4>${L('من', 'From')}</h4>${pick('spf', from)}<h4>${L('لـ', 'To')}</h4>${pick('spt', to)}
      <div class="pamt"><input id="u2spm" inputmode="decimal" dir="ltr" autocomplete="off" value="${MV.v || ''}" placeholder="0" aria-label="${L('المبلغ', 'Amount')}"><span>${CUR[cu].s}</span></div>
      <p class="ferr" role="alert">${from === to ? L('اختار مكانين مختلفين', 'Pick two different places') : ''}</p><button type="button" class="pri full" data-u="spgo">${L('انقل', 'Move')}</button>`);
  }
  ACT.spf = id => { MV.v = num(document.getElementById('u2spm')?.value); MV.from = id; if (MV.to === id) MV.to = MV.b.find(p => p.id !== id)?.id; mvDraw(); };
  ACT.spt = id => { MV.v = num(document.getElementById('u2spm')?.value); MV.to = id; if (MV.from === id) MV.from = MV.b.find(p => p.id !== id)?.id; mvDraw(); };
  ACT.spgo = () => { const v = num(document.getElementById('u2spm')?.value); if (!(v > 0) || MV.from === MV.to) return; dlg.close(); h.spotMove(MV.cu, MV.from, MV.to, v); };
  const px = k => { const v = h.rate(k) / h.rate(h.mainCur()); return `${v.toLocaleString('en-US', { maximumFractionDigits: v < 1 ? 4 : 2 })} ${CUR[h.mainCur()].s}`; };
  ACT.rate = k => {
    const inv = k === 'EGP', v = inv ? h.rate('AED') / h.rate('EGP') : h.rate(k) / h.rate('AED');
    form(k === 'XAU' ? L('سعر جرام الدهب', 'Gold price per gram') : inv ? L('1 درهم بكام جنيه', '1 AED in EGP') : L(`1 ${CUR[k].n} بكام درهم`, `1 ${CUR[k].n} in AED`), [{ id: 'v', l: L('السعر', 'Rate'), t: 'num', v: +v.toFixed(4) }],
      () => { const x = num(val('v')); if (!(x > 0)) return bad(L('اكتب سعر أكبر من صفر.', 'Type a rate above zero.')); h.setRate(k, inv ? 1 / x : x); }, L('احفظ السعر ده', 'Save this rate'),
      h.S().manual[k] ? `<button type="button" class="sec full" data-u="ratelive" data-id="${k}">${L('رجّع السعر اللايف', 'Use the live rate')}</button>` : '');
  };
  ACT.ratelive = k => { dlg.close(); h.setRate(k, 0); };
  ACT.hold = id => {
    const x = h.S().holdings.find(q => q.id === id) || {};
    form(id ? L('عدّل الأصل', 'Edit the asset') : L('أصل جديد', 'New asset'), [{ id: 'name', l: L('الاسم', 'Name'), v: x.name, p: L('مثال: سبيكة', 'e.g. gold bar') }, { id: 'cur', l: L('النوع', 'Type'), t: 'sel', v: x.cur || 'XAU', o: [['XAU', L('دهب (بالجرام)', 'Gold (grams)')], ...CURS.map(c => [c, CUR[c].n])] }, { id: 'amount', l: L('الكمية', 'Amount'), t: 'num', v: x.amount }, { id: 'karat', l: L('العيار (للدهب)', 'Karat (gold only)'), t: 'sel', v: x.karat || 24, o: [24, 22, 21, 18].map(k => [k, String(k)]) }, { id: 'spare', l: L('بيتحسب في', 'Counts in'), t: 'sel', v: x.spare ? 1 : 0, o: [[1, L('الأمان', 'Safety')], [0, L('الاستثمار', 'Investing')]] }],
      () => { const a = num(val('amount')); if (!(a > 0)) return bad(L('اكتب الكمية.', 'Type the amount.')); h.holdingSave(id, { name: val('name').trim() || L('أصل', 'Asset'), cur: val('cur'), amount: a, karat: +val('karat'), spare: val('spare') === '1' }); }, L('احفظ', 'Save'),
      id ? `<button type="button" class="sec full del2" data-u="holddel" data-id="${id}">${L('شيل الأصل', 'Remove the asset')}</button>` : '');
  };
  ACT.holddel = id => { dlg.close(); h.holdingSave(id, null); };

  /* ── debts ── */
  V.debts = () => {
    const { R, c } = M(), all = h.debts().map(d => ({ d, left: h.dLeft(R, d), paid: h.dPaid(R, d) + (+d.plan?.pre || 0), nx: h.dNext(R, d) })), open = all.filter(x => x.left > 0.5), done = all.filter(x => x.left <= 0.5 && x.paid > 0.5);
    const f = h.debtFree(c), ends = pg0.debtEnds(c, open.map(x => x.left * h.rate(h.cOf(x.d)))), pd = open.reduce((a, x) => a + x.paid * h.rate(h.cOf(x.d)), 0);
    const card = ({ d, left, paid, nx }, i) => `<article class="debt"><div class="dt">${h.dAvatar(d, 44)}<span class="g"><b>${esc(d.item || h.dNm(d))}</b><small>${d.item ? esc(d.name) + ' · ' : ''}${i === 0 && open.length > 1 ? L('أول واحد بيتسدّ من دخلك', 'First to be paid from your income') : h.DKIND_N[d.kind] || ''}</small></span><b>${N(left, h.cOf(d))}</b></div>
      ${bar(paid / (paid + left), 'a')}<span class="two"><small>${L(`اتسدّد ${N(paid, h.cOf(d))}`, `Paid ${N(paid, h.cOf(d))}`)}</small><small class="${nx && nx.days <= 3 ? 'bad' : ''}">${nx ? `${nx.n ? h.dInst(nx) + ': ' : ''}${N(nx.amt, h.cOf(d))} ${h.dWhen(nx)}` : L('من غير ميعاد', 'No due date')}</small></span>
      ${ends[i] ? `<small class="fin">${L(`متوقع يخلص ${h.monthName(ends[i])}`, `Expected to end in ${h.monthName(ends[i])}`)}</small>` : ''}<div class="act"><button type="button" class="pri" data-u="payd" data-id="${d.id}">${L('سدّد', 'Pay')}</button><button type="button" class="sec" data-u="dhist" data-id="${d.id}">${L('الحركات', 'History')}</button><button type="button" class="sec" data-u="dmore" data-id="${d.id}">${L('تعديل', 'Edit')}</button></div></article>`;
    return `<div class="grid"><div><div class="hero"><span class="m">${open.length ? L('عليك', 'You owe') : L('مفيش عليك ديون', 'You have no debt')}</span><span class="big n">${MCn(R.debt)} <i>${h.mainK().s}</i></span>${open.length ? bar(pd / (pd + R.debt), 'a') : ''}<span class="two"><small>${open.length ? L(`اتسدّد ${E(pd)}`, `Paid ${E(pd)}`) : ''}</small>${f ? `<small>${L(`تخلص تقريبًا ${h.monthName(f.date)}`, `Done around ${h.monthName(f.date)}`)}</small>` : ''}</span></div>${open.length ? pg0.finish(c) : ''}${u.DECK()}</div>
      <div><h2>${L('ديونك', 'Your debts')}</h2>${open.map(card).join('') || `<p class="m">${L('كله متسدّد.', 'All paid.')}</p>`}<button type="button" class="sec full" data-u="dnew">${L('ضيف دين', 'Add a debt')}</button>
      ${done.length ? `<details class="how2"><summary>${L(`خلصوا (${done.length})`, `Paid off (${done.length})`)}</summary><div class="list">${done.map(({ d, paid }) => row('card', esc(d.item || h.dNm(d)), L('خلص', 'Paid off'), N(paid, h.cOf(d)), `data-u="dhist" data-id="${d.id}"`)).join('')}</div></details>` : ''}</div></div>`;
  };
  /* ── one payment sheet for debts and bills: how much, from which wallet, and what changes before you press ── */
  let Y = null;
  const FLOORS = ['growth', 'goal', 'reward', 'stability', 'essentials']; // which money to offer first: the food money last
  function paySheet(o) {
    const ps = h.payPockets(o.cu, o.only), enough = p => h.inCur(o.amt, o.cu, p.cu) <= p.v + 0.01, by = (o.only ? ['essentials'] : FLOORS).flatMap(b => ps.filter(p => p.b === b));
    Y = { ...o, st: null, ps, from: (by.find(enough) || by.slice().sort((a, b) => b.v * h.rate(b.cu) - a.v * h.rate(a.cu))[0])?.k || 'out', val: h.locked() ? 0 : +o.amt.toFixed(2) };
    const gs = [...new Set(ps.map(p => p.cu))];
    sheet(o.title, `<p class="m psub">${o.sub}</p><div class="pamt"><input id="u2pa" inputmode="decimal" dir="ltr" autocomplete="off" aria-label="${L('المبلغ', 'Amount')}" value="${Y.val || ''}" placeholder="0"><span>${CUR[o.cu].s}</span></div>
      ${o.quick?.length > 1 && !h.locked() ? `<div class="chips pq">${o.quick.map(([n, v]) => `<button type="button" data-u="pq" data-id="${v}">${n} <span class="n">${fmt(v, 2)}</span></button>`).join('')}</div>` : ''}
      <h4>${L('من أنهي محفظة؟', 'From which wallet?')}</h4><div role="radiogroup" aria-label="${L('المحفظة', 'Wallet')}">${gs.map(cu => `<p class="pg">${CUR[cu].f} ${WN(cu)}</p><div class="list">${ps.filter(p => p.cu === cu).map(p => opt(p.k, PK[p.b][1](), N(p.v, p.cu))).join('')}</div>`).join('')}<div class="list po">${opt('out', o.outT || L('مش من محافظي', 'Not from my wallets'), '', o.outS)}</div></div>
      <div id="u2ps" aria-live="polite"></div><button type="button" class="pri full" data-u="paygo"></button>`);
    payDraw();
  }
  const opt = (k, n, v, s = '') => `<button type="button" role="radio" class="row rd" data-u="payfrom" data-id="${k}"><i class="dotr"></i><span class="g"><b>${n}</b>${s ? `<small>${s}</small>` : ''}</span><b>${v}</b></button>`;
  const chg = (n, a, b, cu) => `<div class="row"><span class="g">${n}</span><span class="ba"><small>${N(a, cu)}</small>${I('ch', 'ch')}<b>${N(b, cu)}</b></span></div>`;
  function payState() {
    const a = Y.val, p = Y.ps.find(x => x.k === Y.from), w = p ? h.inCur(a, Y.cu, p.cu) : 0, need = (Y.needAED || 0);
    const err = !(a > 0) ? L('اكتب المبلغ', 'Type the amount') : Y.max && a > Y.max + 0.01 ? L(`أكتر من اللي عليك (${fmt(Y.max, 2)} ${CUR[Y.cu].s})`, `More than you owe (${fmt(Y.max, 2)} ${CUR[Y.cu].s})`) : p && w > p.v + 0.01 ? L('المحفظة دي مش مكفية. اختار غيرها أو قلّل المبلغ.', 'Not enough here. Pick another or lower the amount.') : '';
    const essLeft = Y.ps.filter(x => x.b === 'essentials').reduce((s, x) => s + x.v * h.rate(x.cu), 0) - w * (p ? h.rate(p.cu) : 0);
    const eat = p?.b === 'essentials' && !Y.only && essLeft < need - 1 ? need - essLeft : 0;
    return { a, p, w, err, eat };
  }
  /* a bill paid in part (owner, 2027-01-01: "write the part, then say it completed it or part is still remaining") */
  const isPart = () => Y.due > 0 && Y.from !== 'out' && Y.val > 0 && Y.val < Y.due - 0.005;
  ACT.pst = v => { Y.st = +v; payDraw(); };
  ACT.pspot = id => { Y.spot = id; payDraw(); };
  const paySpots = p => { const sp = p && Y.due > 0 && h.spotsOf(p.cu); if (!sp || sp.list.length < 2) return ''; const on = sp.list.some(x => x.id === Y.spot) ? Y.spot : h.spotLast(p.cu);
    return `<h4>${L('دفعت منين؟', 'Paid from where?')}</h4><div class="chips">${sp.list.map(x => `<button type="button" data-u="pspot" data-id="${x.id}" aria-pressed="${x.id === on}">${esc(x.n)}</button>`).join('')}</div>`; };
  function payDraw() {
    const { a, p, w, err, eat } = payState(), part = isPart();
    dlg.querySelectorAll('.rd').forEach(b => { const x = Y.ps.find(q => q.k === b.dataset.id), no = x && h.inCur(a, Y.cu, x.cu) > x.v + 0.01; b.setAttribute('aria-checked', b.dataset.id === Y.from); b.classList.toggle('no', !!no); });
    dlg.querySelectorAll('.pq button').forEach(b => b.setAttribute('aria-pressed', Math.abs(+b.dataset.id - a) < 0.005));
    document.getElementById('u2ps').innerHTML = err ? `<p class="ferr" role="alert">${a > 0 ? err : ''}</p>` : `<div class="list sumy">${p ? chg(`${CUR[p.cu].f} ${WN(p.cu)}`, wsum(Y.wal[p.cu]), wsum(Y.wal[p.cu]) - w, p.cu) : `<div class="row"><span class="g">${Y.noW || L('محافظك مش هتتغيّر', 'Your wallets stay the same')}</span></div>`}${Y.max ? chg(L('الباقي من الدين', 'Left of the debt'), Y.max, Math.max(0, Y.max - a), Y.cu) : ''}</div>${p && p.cu !== Y.cu ? `<p class="m">${L(`هيتخصم ${N(w, p.cu)} بسعر النهارده.`, `${N(w, p.cu)} will be taken, at today's rate.`)}</p>` : ''}${eat ? `<p class="warn">${L(`هتاكل ${N(eat / h.rate(h.mainCur()), h.mainCur(), 0)} من مصاريف الدورة دي.`, `This eats ${N(eat / h.rate(h.mainCur()), h.mainCur(), 0)} of this cycle's bills and food.`)}</p>` : ''}`;
    if (!err) document.getElementById('u2ps').insertAdjacentHTML('afterbegin', paySpots(p));
    if (part && !err) document.getElementById('u2ps').insertAdjacentHTML('afterbegin', `<h4>${L(`دفعت جزء من ${N(Y.due, Y.cu)}. كده خلص؟`, `You paid part of ${N(Y.due, Y.cu)}. Is it done?`)}</h4><div class="list" role="radiogroup">${[[1, L('✓ خلص بكده', '✓ Done at this'), L(`الـ${N(Y.due - a, Y.cu)} الباقيين مش هيتحسبوا عليك الدورة دي`, `The ${N(Y.due - a, Y.cu)} left stops counting this cycle`)], [0, L('لسه فاضل منه', 'More is still to pay'), L(`هيفضل عليك ${N(Y.due - a, Y.cu)} وتدفعهم بعدين`, `${N(Y.due - a, Y.cu)} stays due, pay it later`)]].map(([k, t, s]) => `<button type="button" role="radio" class="row rd" data-u="pst" data-id="${k}" aria-checked="${Y.st === k}"><i class="dotr"></i><span class="g"><b>${t}</b><small>${s}</small></span></button>`).join('')}</div>`);
    const g = dlg.querySelector('[data-u=paygo]'); g.disabled = !!err || (part && Y.st == null); g.innerHTML = a > 0 ? `${Y.verb} <span class="n">${fmt(a, 2)} ${CUR[Y.cu].s}</span>` : Y.verb;
  }
  ACT.payfrom = k => { Y.from = k; payDraw(); };
  ACT.pq = v => { Y.val = +v; document.getElementById('u2pa').value = v; payDraw(); };
  dlg.addEventListener('input', e => { if (e.target.id === 'u2pa') { Y.val = num(e.target.value); payDraw(); } });
  dlg.addEventListener('keydown', e => { if (e.target.id === 'u2pa' && e.key === 'Enter') { e.preventDefault(); ACT.paygo(); } });
  const done = (undo, said, rows, sc) => { Y = { ...(Y || {}), undo }; sheet(L('تم', 'Done'), `${sc ? `<p class="said">${said}</p>${payScene(sc, { N, esc, I })}` : `<div class="okb">${I('ok')}<strong>${said}</strong></div>`}${rows ? `<div class="list sumy">${rows}</div>` : ''}${btns([[L('تمام', 'OK'), 'data-u="x"', 1], [L('تراجع', 'Undo'), 'data-u="payundo"']])}`); if (sc) playScene(dlg, { N }); };
  ACT.paygo = () => {
    const { p, err } = payState(); if (err) return; if (isPart() && Y.st == null) return; const b4 = h.walletBals(), part = isPart(), sp0 = p && Y.due > 0 && h.spotsOf(p.cu), undo = Y.go({ amount: Y.val, from: Y.from, ...(sp0 && sp0.list.length > 1 ? { spot: sp0.list.some(x => x.id === Y.spot) ? Y.spot : h.spotLast(p.cu) } : {}), ...(part ? { settle: Y.st === 1, open: Y.st === 0 } : {}) }); if (!undo) return dlg.close();
    const af = h.walletBals();
const A = p && wsum(b4[p.cu]), B = p && wsum(af[p.cu]), to = Y.to?.(Y.val);
    done(undo, Y.said(Y.val), p && to ? `<div class="row"><span class="g">${PK[p.b][1]()} (${WN(p.cu)})</span><span class="ba"><small>${N(b4[p.cu][p.b], p.cu)}</small>${I('ch', 'ch')}<b>${N(af[p.cu][p.b], p.cu)}</b></span></div>` : `${p ? chg(`${CUR[p.cu].f} ${WN(p.cu)}`, A, B, p.cu) : `<div class="row"><span class="g">${L('محافظك زي ما هي', 'Your wallets are unchanged')}</span></div>`}${Y.after ? Y.after() : ''}`, p && to ? { from: { ic: CUR[p.cu].f, t: WN(p.cu), a: A, b: B, cu: p.cu, bar: [100, A > 0 ? B / A * 100 : 0] }, to } : null);
  };
  ACT.payundo = () => { h.undoTo(Y.undo); dlg.close(); u.toast(L('رجّعت كل حاجة زي ما كانت', 'Everything is back as it was')); };
  ACT.payd = id => {
    const d = h.debts().find(x => x.id === id), R = h.replayNow(), left = h.dLeft(R, d), nx = h.dNext(R, d), cu = h.cOf(d), nm = esc(d.item || h.dNm(d));
    paySheet({ title: L(`سدّد ${nm}`, `Pay ${nm}`), sub: L(`فاضل عليه ${N(left, cu)}`, `${N(left, cu)} left`), cu, amt: nx ? nx.amt : left, max: left, wal: h.walletBals(), needAED: needNow(), verb: L('سدّد', 'Pay'),
      quick: [...(nx?.n ? [[L('القسط', 'Instalment'), +nx.amt.toFixed(2)]] : [[L('النص', 'Half'), +(left / 2).toFixed(2)]]), [L('كله', 'All'), +left.toFixed(2)]], outS: L('حد دفعها عنك، أو فلوس مش متسجّلة هنا', 'someone else paid, or money not logged here'),
      go: x => h.payDebtNow({ id, ...x }), said: a => L(`اتسدّد ${N(a, cu)} من ${nm}`, `${N(a, cu)} of ${nm} paid`), after: () => chg(L('الباقي من الدين', 'Left of the debt'), left, Math.max(0, h.dLeft(h.replayNow(), d) - (h.dLeft(h.replayNow(), d) < 0.5 ? 1 : 0)), cu), to: () => { const b0 = h.dLeft(h.replayNow(), d), b = b0 < 0.5 ? 0 : b0; return { ic: h.dAvatar(d, 40), t: d.item || h.dNm(d), a: left, b, cu, bar: [100, b / left * 100] }; } });
  };
  const needNow = () => M().items.reduce((a, x) => a + (x.r && !x.paid ? Math.max(0, x.r.remain) : 0), 0) * h.rate(h.mainCur()); // model numbers are in the main currency
  ACT.pay = id => {
    const x = h.itemDue(id); if (!x) return; const { e, cu, amt, paid } = x, nm = esc(e.name);
    const mr = M().items.find(y => y.e.id === id)?.r, canSettle = mr && !mr.settled && mr.remain > 0.5;
    if (paid) { const t = x.mine[0]; return sheet(`${e.icon || ''} ${nm}`, `<p>${t ? L(`اتدفع ${N(t.amount, h.cOf(t))} يوم ${h.dayName(new Date(t.date + 'T00:00:00'))}.`, `${N(t.amount, h.cOf(t))} paid on ${h.dayName(new Date(t.date + 'T00:00:00'))}.`) : L(`مدفوع لحد آخر ${h.monthName(month(e.paidTo))}، ومش محسوب على محافظك.`, `Paid until the end of ${h.monthName(month(e.paidTo))}, not counted on your wallets.`)}</p><p class="m">${t ? L('لو لغيته، الفلوس بترجع للمحفظة والبند بيتحسب عليك تاني.', 'If you cancel it, the money goes back to the wallet and the item counts again.') : L('لو لغيته، البند بيتحسب عليك تاني الدورة دي.', 'If you cancel it, the item counts again this cycle.')}</p>${canSettle ? `<p class="m">${L(`لسه متحسب عليك ${N(x.amt, cu)} منه. لو اللي دفعته كفّى، دوس "خلص بكده".`, `${N(x.amt, cu)} of it still counts. If what you paid was enough, tap “Done at this”.`)}</p>` : ''}${btns([canSettle ? [L('✓ خلص بكده', '✓ Done at this'), `data-u="settle" data-id="${id}"`, 1] : [L('سيبه مدفوع', 'Keep it paid'), 'data-u="x"', 1], canSettle && [L('لسه فاضل منه', 'More is still to pay'), `data-u="x"`], mr?.settled && [L('رجّعه لمبلغه كامل', 'Back to its full amount'), `data-u="unsettle" data-id="${id}"`], [L('الغي الدفع', 'Cancel the payment'), `data-u="unpay" data-id="${id}"`]])}`); }
    paySheet({ title: L(`ادفع ${nm}`, `Pay ${nm}`), sub: L('دفعته كله؟ دوس ادفع. دفعت جزء؟ اكتب اللي دفعته.', 'Paid it all? Tap Pay. Paid part? Type what you paid.'), cu, amt, due: amt, only: ['essentials'], wal: h.walletBals(), verb: L('ادفع', 'Pay'),
      outT: L('اتدفعت من برّه', 'Paid from elsewhere'), outS: L('أو اتدفعت قبل كده', 'or it was paid before'), noW: L('محافظك مش هتتغيّر، والبند هيبقى مدفوع', 'Your wallets stay the same and the item is marked paid'), go: y => h.payItemNow({ id, ...y }), to: () => ({ ic: e.icon || '🧾', t: e.name, ok: 1 }), said: a => L(`${nm}: اتدفع ${N(a, cu)}`, `${nm}: ${N(a, cu)} paid`) });
  };
  ACT.unpay = id => { dlg.close(); h.paidToggle(id); };
  ACT.dhist = id => h.debtDetails(id);
  ACT.dmore = id => { const i = h.debts().findIndex(x => x.id === id), d = h.debts()[i];
    sheet(esc(h.dNm(d)), `<div class="list">${row('log', L('عدّل الاسم والميعاد', 'Edit the name and date'), '', '', `data-u="dedit" data-id="${id}"`)}${i > 0 ? row('up', L('خلّيه أول واحد بيتسدّ', 'Pay this one first'), '', '', `data-u="dfirst" data-id="${id}"`) : ''}${row('swap', L('صحّح الباقي عليه', 'Correct what is left'), '', '', `data-u="dleft" data-id="${id}"`)}${row('hand', L('رقم وإيميل صاحب الدين', 'Phone and email of the lender'), '', '', 'data-u="card" data-id="c-wal"')}${row('x', L('امسح الدين', 'Delete the debt'), L('بالرقم السري', 'needs your PIN'), '', `data-u="old" data-id="#cards [data-del='debts:${id}']"`)}</div>`); };
  ACT.dedit = id => { dlg.close(); h.debtEdit(id); };
  ACT.dfirst = id => { dlg.close(); h.debtFirst(id); };
  ACT.dleft = id => { const d = h.debts().find(x => x.id === id), left = h.dLeft(h.replayNow(), d); form(L('صحّح الباقي', 'Correct what is left'), [{ id: 'v', l: L(`الباقي بال${CUR[h.cOf(d)].n}`, `Left, in ${CUR[h.cOf(d)].n}`), t: 'num', v: h.locked() ? '' : +left.toFixed(2) }], () => { h.setLeft(id, num(val('v'))); }, L('احفظ', 'Save')); };
  ACT.dnew = () => form(L('دين جديد', 'New debt'), [{ id: 'kind', l: L('النوع', 'Type'), t: 'sel', v: 'person', o: ['person', 'tabby', 'card', 'loan', 'other'].map(k => [k, h.DKIND_N[k]]) }, { id: 'name', l: L('لمين؟', 'Who to?'), v: '', p: L('مثال: Dad أو Tabby', 'e.g. Dad or Tabby') }, { id: 'item', l: L('على إيه؟ (لو حابب)', 'For what? (optional)'), v: '' }, { id: 'amt', l: L('المبلغ الباقي', 'Amount left'), t: 'num', v: '' }, { id: 'cur', l: L('العملة', 'Currency'), t: 'sel', v: h.mainCur(), o: CURS.map(c => [c, CUR[c].n]) }, { id: 'n', l: L('كام قسط شهري؟ (1 = مرة واحدة)', 'Monthly payments (1 = all at once)'), t: 'num', v: 1 }, { id: 'date', l: L('ميعاد أول سداد (لو فيه)', 'First due date (if any)'), t: 'date', v: '' }],
    () => { const a = num(val('amt')), n = Math.min(120, Math.max(1, Math.round(num(val('n')) || 1))), dt = val('date'), nm = val('name').trim(); if (!nm) return bad(L('اكتب لمين الدين.', 'Type who you owe.')); if (!(a > 0)) return bad(L('اكتب المبلغ.', 'Type the amount.')); if (n > 1 && !dt) return bad(L('اختار ميعاد أول قسط.', 'Pick the first payment date.'));
      h.debtNew({ kind: val('kind'), name: nm.slice(0, 40), ...(val('item').trim() ? { item: val('item').trim().slice(0, 40) } : {}), balance: a, cur: val('cur'), ...(n > 1 ? { plan: { amt: +(a / n).toFixed(2), n, first: dt } } : dt ? { due: dt } : {}) }); }, L('ضيف الدين', 'Add the debt'));

  /* ── charts: three, all in the main currency ── */
  const short = v => Math.abs(v) >= 1e6 ? (v / 1e6).toFixed(1) + 'M' : Math.abs(v) >= 1e4 ? Math.round(v / 1e3) + 'K' : Math.abs(v) >= 1e3 ? (v / 1e3).toFixed(1) + 'K' : String(Math.round(v));
  const hb = (cats, n = 6) => { const top = cats.slice(0, n), rest = cats.slice(n).reduce((a, x) => a + x.v, 0), l = rest > 0.5 ? [...top, { n: L('الباقي', 'The rest'), v: rest }] : top, mx = Math.max(...l.map(x => x.v), 1), sum = l.reduce((a, x) => a + x.v, 0);
    return l.length ? `<ul class="hb2">${l.map(x => `<li><span><b>${esc(x.n)}</b><small>${Math.round(x.v / sum * 100)}%</small></span><i style="--w:${(x.v / mx * 100).toFixed(1)}%"></i><b>${E(x.v)}</b></li>`).join('')}</ul>` : `<p class="m">${L('لسه مفيش مصاريف في الدورة دي.', 'No spending in this cycle yet.')}</p>`; };
  const monthNav = (k, ks) => { const i = ks.indexOf(k); return `<div class="mnav"><button type="button" class="ib" data-u="rep" data-id="${ks[i - 1] || ''}" ${i > 0 ? '' : 'disabled'} aria-label="${L('اللي قبله', 'Previous')}">${I('ch', 'ch pv')}</button><b>${h.monthName(month(k))}</b><button type="button" class="ib" data-u="rep" data-id="${ks[i + 1] || ''}" ${i < ks.length - 1 ? '' : 'disabled'} aria-label="${L('اللي بعده', 'Next')}">${I('ch', 'ch')}</button></div>`; };
  ACT.rep = k => { repK = k; u.fresh(); u.draw(); };
  const locked = () => `<p class="m none">${L('الأرقام مستخبية. دوس على العين فوق عشان تشوف الرسومات.', 'Numbers are hidden. Tap the eye above to see the charts.')}</p>`;
  const reps = () => { const { c } = M(), ks = h.months(c); if (!ks.includes(c.ym)) ks.push(c.ym); const k = ks.includes(repK) ? repK : c.ym; return { ks, k, r: h.report(c, k), p: ks[ks.indexOf(k) - 1] ? h.report(c, ks[ks.indexOf(k) - 1]) : null }; };
  const strip = t => t.replace(/\p{Extended_Pictographic}\uFE0F?/gu, '').trim();
  let LINE = null;
  function line({ actual: a, proj }) {
    const p = proj.slice(0, 12), all = [...a, ...p]; if (all.length < 2) return `<p class="m">${L('محتاج معاملات أكتر عشان الخط يبان.', 'Log a few more entries to see the line.')}</p>`;
    const W = 600, H = 220, t0 = all[0].t, t1 = all.at(-1).t, lo = Math.min(0, ...all.map(d => d.v)), hi = Math.max(1, ...all.map(d => d.v)), x = t => 8 + (t - t0) / (t1 - t0 || 1) * (W - 16), y = v => 14 + (1 - (v - lo) / (hi - lo || 1)) * (H - 28), P = l => l.map((d, i) => `${i ? 'L' : 'M'}${x(d.t).toFixed(1)},${y(d.v).toFixed(1)}`).join(''), now = a.at(-1);
    LINE = { pts: all.map((d, i) => ({ ...d, X: x(d.t), Y: y(d.v), e: i >= a.length })), W, H };
    const say = (d, e) => `<b>${E(d.v)}</b> <small>${new Date(d.t).toLocaleDateString(L('ar-EG', 'en-GB'), { day: 'numeric', month: 'short', year: 'numeric' })}${e ? L(' (متوقع)', ' (expected)') : ''}</small>`; LINE.say = say;
    return `<p class="tip2" aria-live="polite">${say(now)}</p><svg class="ln2" viewBox="0 0 ${W} ${H}" dir="ltr" role="img" aria-label="${L('الصافي: الفعلي والمتوقع', 'Net worth: actual and expected')}"><line class="z" x1="0" x2="${W}" y1="${y(0)}" y2="${y(0)}"/><path class="a" d="${P(a)}"/><path class="p" d="${P([now, ...p])}"/><line class="x" y1="0" y2="${H}" x1="${x(now.t)}" x2="${x(now.t)}"/><circle r="6" cx="${x(now.t)}" cy="${y(now.v)}"/></svg><div class="two" dir="ltr"><small>${new Date(t0).toLocaleDateString(L('ar-EG', 'en-GB'), { month: 'short', year: 'numeric' })}</small><small>${new Date(t1).toLocaleDateString(L('ar-EG', 'en-GB'), { month: 'short', year: 'numeric' })}</small></div><p class="m">${L('الخط المتقطّع متوقع لو دخلك وصرفك فضلوا زي دلوقتي.', 'The dashed line is expected, if your income and spending stay as they are.')}</p>`;
  }
  const hover = e => { const s = e.target.closest?.('.ln2'); if (!s || !LINE) return; const b = s.getBoundingClientRect(), X = (e.clientX - b.left) / b.width * LINE.W, d = LINE.pts.reduce((m, q) => Math.abs(q.X - X) < Math.abs(m.X - X) ? q : m);
    const l = s.querySelector('.x'), c = s.querySelector('circle'); l.setAttribute('x1', d.X); l.setAttribute('x2', d.X); c.setAttribute('cx', d.X); c.setAttribute('cy', d.Y); h.inView(() => { s.parentElement.querySelector('.tip2').innerHTML = LINE.say(d, d.e); }); };

  /* ── the month in short ── */
  V.report = () => {
    if (h.locked()) return locked();
    const { c } = M(), { ks, k, r, p } = reps(), cur = k === c.ym, d = (a, b) => b > 0.5 ? Math.round((a - b) / b * 100) : null, sp = p && d(r.spent, p.spent);
    const up = p ? r.cats.map(x => ({ n: x.n, d: x.v - (p.cats.find(q => q.n === x.n)?.v || 0) })).sort((a, b) => b.d - a.d)[0] : null, kept = r.income - r.spent;
    const t = (l, v, cls = '') => `<div><small>${l}</small><b>${E(v, cls)}</b></div>`;
    return `${monthNav(k, ks)}<div class="grid"><section><div class="tiles">${t(L('دخل', 'Income'), r.income, 'good')}${t(L('صرفت', 'Spent'), r.spent)}${t(L('سدّدت ديون', 'Debt paid'), r.debt)}${t(L('حوّشت', 'Saved'), r.saved)}</div>
      <div class="panel sayr"><b>${!r.n && !r.income ? L('مفيش حاجة متسجّلة في الشهر ده.', 'Nothing logged this month.') : sp == null ? L(`${cur ? 'لحد دلوقتي ' : ''}صرفت ${r.n} مرة.`, `${cur ? 'So far, ' : ''}you spent ${r.n} times.`) : sp <= 0 ? L(`صرفت أقل من اللي قبله بـ ${-sp}%.`, `You spent ${-sp}% less than the month before.`) : L(`صرفت أكتر من اللي قبله بـ ${sp}%.`, `You spent ${sp}% more than the month before.`)}</b>
        ${up && up.d > 0.5 ? `<p class="m">${L(`أكتر حاجة زادت: ${esc(up.n)}، ${E(up.d)} زيادة.`, `Biggest rise: ${esc(up.n)}, up ${E(up.d)}.`)}</p>` : ''}${r.top ? `<p class="m">${L(`أكبر مصروف: ${esc(r.top.n)}، ${E(r.top.v)}.`, `Largest expense: ${esc(r.top.n)}, ${E(r.top.v)}.`)}</p>` : ''}${r.income > 0.5 ? `<p class="m">${kept >= 0 ? L(`من كل 100 دخلوا، صرفت ${Math.round(r.spent / r.income * 100)}.`, `Of every 100 that came in, you spent ${Math.round(r.spent / r.income * 100)}.`) : L('صرفت أكتر من اللي دخل.', 'You spent more than came in.')}</p>` : ''}</div></section>
      <section><h2>${L('راحت على إيه', 'Where it went')}</h2><div class="panel">${hb(r.cats, 8)}</div></section></div>`;
  };

  /* ── repeating expenses ── */
  const nextOf = r => { const due = h.recurDue(r)[0]; if (due) return { date: due.date, due: true }; const t = h.today(), n = new Date(), mk = m => { const x = new Date(n.getFullYear(), n.getMonth() + m, 1), dd = Math.min(r.day, new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate()); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(dd).padStart(2, '0')}`; }; const a = mk(0); return { date: a > t && r.last !== a.slice(0, 7) ? a : mk(1) }; };
  V.bills = () => { const l = h.recurs().map(r => ({ r, x: nextOf(r) })).sort((a, b) => a.x.date < b.x.date ? -1 : 1);
    return `<p class="m lead">${L('إيجار، موبايل، اشتراكات. اكتبها مرة، وتتسجّل لوحدها كل شهر أو تفكّرك.', 'Rent, phone, subscriptions. Set them once and they are logged every month, or you get a reminder.')}</p><div class="list narrow">${l.map(({ r, x }) => row('swap', esc(r.name), `${x.due ? L('مستني تسجّله', 'Waiting for you') : h.dayName(new Date(x.date + 'T00:00:00'))} · ${r.auto ? L('لوحده', 'by itself') : L('يفكّرني', 'reminds me')}`, N(r.amount, r.cur), `data-u="bill" data-id="${r.id}"`)).join('') || `<div class="row"><span class="g">${L('لسه مفيش مصاريف متكررة', 'No repeating expenses yet')}</span></div>`}</div><div class="act"><button type="button" class="pri" data-u="bill">${L('ضيف مصروف متكرر', 'Add a repeating expense')}</button></div>`; };
  ACT.bill = id => { const r = h.recurs().find(q => q.id === id) || {}, S = h.S();
    form(id ? esc(r.name) : L('مصروف متكرر', 'Repeating expense'), [{ id: 'name', l: L('الاسم', 'Name'), v: r.name, p: L('مثال: Netflix', 'e.g. Netflix') }, { id: 'amt', l: L('المبلغ', 'Amount'), t: 'num', v: r.amount }, { id: 'cur', l: L('العملة', 'Currency'), t: 'sel', v: r.cur || h.mainCur(), o: CURS.map(c => [c, CUR[c].n]) }, { id: 'day', l: L('يوم كام في الشهر؟', 'Which day of the month?'), t: 'sel', v: r.day || new Date().getDate(), o: Array.from({ length: 31 }, (_, i) => [i + 1, String(i + 1)]) },
      { id: 'item', l: L('بيتخصم من', 'Comes out of'), t: 'sel', v: r.item || '', o: [['', L('فلوس حرّة', 'Fun money')], ...S.essentials.map(e => [e.id, L(`الأساسيات: ${e.name}`, `Essentials: ${e.name}`)])] }, { id: 'auto', t: 'chk', v: r.auto !== false, l: L('سجّله لوحده', 'Log it by itself'), s: L('لو قفلتها، هيظهرلك في التنبيهات وتأكده بنفسك.', 'When off, it shows in your alerts and you confirm it.') }],
      () => { const a = num(val('amt')), nm = val('name').trim(), item = val('item') || null; if (!(a > 0)) return bad(L('اكتب المبلغ.', 'Type the amount.')); if (!nm && !item) return bad(L('اكتب الاسم.', 'Type the name.'));
        h.recurAct(id, 'save', { name: nm || S.essentials.find(e => e.id === item).name, amount: a, cur: val('cur'), day: +val('day'), item, auto: val('auto') }); }, L('احفظ', 'Save'), id ? `<button type="button" class="sec full del2" data-u="billdel" data-id="${id}">${L('وقّف التكرار', 'Stop repeating')}</button>` : ''); };
  ACT.billdel = id => { dlg.close(); h.recurAct(id, 'del'); };
  ACT.billlog = id => { h.recurAct(id, 'log'); ACT.bell(); }; ACT.billskip = id => { h.recurAct(id, 'skip'); ACT.bell(); };

  /* ── alerts ── */
  function alerts() { const m = M(), out = [], { DP, S } = m;
    if (h.offline.dirty() && h.FILE.net === false) out.push({ k: 'net', i: 'swap', t: L('مفيش نت', 'No internet'), s: L('اللي بتسجّله محفوظ هنا وهيتبعت لوحده', 'What you log is kept here and goes up by itself') });
    for (const { d, nx } of m.debts) if (nx && nx.days <= 3) out.push({ k: 'd' + d.id + nx.date, push: 1, bad: nx.days < 0, i: 'card', t: L(`${esc(d.item || h.dNm(d))}: ${N(nx.amt, h.cOf(d))}`, `${esc(d.item || h.dNm(d))}: ${N(nx.amt, h.cOf(d))}`), s: h.dWhen(nx), b: [[L('سدّد', 'Pay'), `data-u="payd" data-id="${d.id}"`]] });
    for (const r of h.recurs()) if (!r.auto && h.recurDue(r).length) out.push({ k: 'r' + r.id + h.recurDue(r)[0].ym, push: 1, i: 'swap', t: `${esc(r.name)}: ${N(r.amount, r.cur)}`, s: L('ميعاده جه. سجّلته ولا لسه؟', 'It is due. Log it?'), b: [[L('سجّله', 'Log it'), `data-u="billlog" data-id="${r.id}"`], [L('مش الشهر ده', 'Not this month'), `data-u="billskip" data-id="${r.id}"`]] });
    if (m.left < -0.5) out.push({ k: 'over' + h.today(), push: 1, bad: 1, i: 'fun', t: L(`عدّيت صرف النهارده بـ ${E(-m.left)}`, `You passed today by ${E(-m.left)}`), s: L('بكرة الرقم هيتظبط لوحده على الباقي', 'Tomorrow adjusts to what is left') });
    for (const { e, r, pre, out: off } of m.items) if (r && !pre && !off && e.daily && r.amt > 0.5 && r.spent / r.amt >= 0.8) out.push({ k: 'b' + e.id + m.c.ym + (r.spent >= r.amt ? 'x' : ''), push: 1, bad: r.spent >= r.amt, i: 'cart', t: L(`${esc(e.name)}: صرفت ${Math.round(r.spent / r.amt * 100)}% من ميزانيته`, `${esc(e.name)}: ${Math.round(r.spent / r.amt * 100)}% of its budget used`), s: L(`فاضل ${E(Math.max(0, r.remain))} لآخر الدورة`, `${E(Math.max(0, r.remain))} left for the cycle`) });
    if (m.R.rewardAED < -0.5) out.push({ k: 'fun', i: 'fun', bad: 1, t: L('الفلوس الحرّة بالسالب', 'Fun money is below zero'), s: L(`${E(-m.R.rewardAED)} سلفة من الأساسيات`, `${E(-m.R.rewardAED)} borrowed from Essentials`) });
    return out; }
  ACT.bell = () => h.inView(() => { const a = alerts(); sheet(L('التنبيهات', 'Alerts'), (a.length ? `<div class="list">${a.map(x => `<div class="row al"><span class="${x.bad ? 'bad' : ''}">${I(x.i)}</span><span class="g"><b>${x.t}</b><small>${x.s}</small>${x.b ? `<span class="act">${x.b.map(([t, g], i) => `<button type="button" class="${i ? 'sec' : 'pri'}" ${g}>${t}</button>`).join('')}</span>` : ''}</span></div>`).join('')}</div>` : `<p class="m none">${L('مفيش حاجة مستعجلة دلوقتي.', 'Nothing urgent right now.')}</p>`) + (canPush() && !h.S().alerts?.push ? `<button type="button" class="sec full" data-u="pushon">${L('نبّهني على الموبايل كمان', 'Notify me on this device too')}</button>` : '')); });
  const canPush = () => 'Notification' in window && 'serviceWorker' in navigator;
  ACT.pushon = async () => { const p = await Notification.requestPermission().catch(() => 'denied'); if (p !== 'granted') return u.toast(L('التنبيهات مقفولة في المتصفح. افتحها من إعداداته', 'Notifications are blocked in the browser. Allow them in its settings'));
    const s = h.S(); s.alerts = { ...(s.alerts || {}), push: true }; h.save(); u.pushSub().catch(() => {}); dlg.close(); u.draw(); u.toast(L('التنبيهات اشتغلت', 'Notifications are on')); };
  ACT.pushoff = () => { const s = h.S(); s.alerts = { ...(s.alerts || {}), push: false }; h.save(); dlg.close(); u.toast(L('التنبيهات وقفت', 'Notifications are off')); };
  /** once per alert: a phone notification, while the app is open */
  function ping() { if (!h.S().alerts?.push || !canPush() || Notification.permission !== 'granted' || h.locked() && !h.S().tx.length) return;
    let seen; try { seen = JSON.parse(localStorage.getItem('floosy.pinged') || '[]'); } catch { seen = []; }
    const txt = t => { const d = document.createElement('div'); d.innerHTML = t; return d.textContent; }, l = h.inView(() => alerts().filter(a => a.push && !seen.includes(a.k)));
    if (!l.length) return; try { localStorage.setItem('floosy.pinged', JSON.stringify([...seen, ...l.map(a => a.k)].slice(-200))); } catch {}
    navigator.serviceWorker.ready.then(r => l.slice(0, 3).forEach(a => r.showNotification(txt(a.t), { body: txt(a.s), icon: '/finance/logo-192.png', tag: a.k, lang: 'ar', dir: 'auto' }))).catch(() => {}); }

  /* ── one entry ── */
  const POCKET = t => t.type === 'transfer' ? L('تحويل', 'Transfer') : t.bucket && h.BX[t.bucket] ? h.BX[t.bucket].n : t.type === 'income' ? L('دخل', 'Income') : '';
  function txInfo(id) { const { S, R } = M(), t = S.tx.find(x => x.id === id); if (!t) return `<p class="m none">${L('اختار معاملة تشوف تفاصيلها.', 'Pick an entry to see its details.')}</p>`;
    const r = R.rows[id] || {}, cu = h.cOf(t), inc = t.type === 'income', v = (+t.amount || 0) * (t.rate || h.rate(cu)), parts = inc ? [[L('الصدقة', 'Sadaqa'), r.sadaqa], [L('الأساسيات', 'Essentials'), r.d?.essentials], [L('الدين', 'Debt'), r.debtPay], [L('الأمان', 'Safety'), r.d?.stability], [L('الاستثمار', 'Investing'), r.invest], [L('البيت والعربية', 'House and car'), r.d?.goal], [L('فلوس حرّة', 'Fun money'), r.d?.reward]].filter(([, x]) => x > 0.5) : [];
    return `<div class="txh"><small>${h.dayName(new Date(t.date + 'T00:00:00'))}${t.at && new Date(t.at).toLocaleDateString('en-CA') === t.date ? ` · ${new Date(t.at).toLocaleTimeString(L('ar-EG', 'en-GB'), { hour: 'numeric', minute: '2-digit' })}` : ''}</small><strong class="n ${inc ? 'good' : ''}">${inc ? '+' : t.type === 'transfer' ? '' : '−'}${fmt(t.amount, 2)} ${CUR[cu]?.s || ''}</strong>${cu !== h.mainCur() ? `<small>= ${E(v)}</small>` : ''}</div>
      ${kv([[L('من', 'From'), POCKET(t)], t.desc ? [L('وصف', 'Description'), esc(t.desc)] : null, t.to ? [L('وصل', 'Arrived'), N(t.toAmount, t.to)] : null, ...parts.map(([n, x]) => [L(`راح لـ ${n}`, `To ${n}`), E(x)])])}
      ${inc && r.d ? `<button type="button" class="rc" data-u="flowtx" data-id="${id}">${L('شوف راح فين بالرسم', 'See where it went')}</button>` : ''}
      ${t.rcpt ? `<button type="button" class="rc" data-u="rcpt" data-id="${id}">${L('شوف الإيصال', 'See the receipt')}</button>` : ''}
      <div class="act"><button type="button" class="pri" data-u="txedit" data-id="${id}">${L('عدّل أو امسح', 'Edit or delete')}</button>${t.type === 'expense' ? `<label class="sec up2">${t.rcpt ? L('غيّر الإيصال', 'Change receipt') : L('صوّر الإيصال', 'Add a receipt')}<input type="file" accept="image/*" data-rc="${id}" hidden></label>` : ''}</div>`; }
  ACT.txedit = id => { dlg.open && dlg.close(); h.editTx(id); };
  ACT.rcpt = async id => { const im = await h.receiptGet(id); sheet(L('الإيصال', 'Receipt'), im ? `<img class="rcimg" src="${esc(im)}" alt="${L('صورة الإيصال', 'Receipt picture')}">` : `<p class="m none">${L('مش قادر أجيب الصورة. اتأكد من النت وجرّب تاني.', 'Could not load the picture. Check your connection and try again.')}</p>`); };

  const pg0 = life(u, { N, wsum, WN, PK, num, V, ACT, strip, locked, chg, done, form, val, bad, short, paySheet: o => paySheet(o) });
  money2(u, { N, wsum, WN, PK, num, V, ACT, monthNav, reps, line, short, strip, locked, chg, done, rates });
  return { V, ACT, done, alerts, ping, txInfo, hover, canPush, N, POCKET };
}
