// trip-wizard.js — ✈️ the essentials of the country you're moving to, one item per screen (owner, 2026-12-15):
// "pop up for me to confirm every essential: paid or not, how much it has to be, add essentials step by step one by one, then confirm".
// Same look as ess-wizard.js (.wiz classes). Knows nothing about S: everything comes in deps.
//
// deps: { L, fmt, esc, parseNum, sfx, CUR, place (name), to (currency), from, stop (iso dates), sd (date → text),
//         items: [{ id, icon, name, cur, amt, paid }]  (amt = monthly in that country, item currency; paid = '' or paid-up-to iso day),
//         calc(rows, added) → essTrip-like result { nat, aed, days, toPay, spare, byId: { id: nat } }, guessIcon }
// Resolves { rows, added } or null (closed).

export function tripWizard(deps) {
  const { L, fmt, esc, parseNum, sfx, CUR, place, to, sd } = deps;
  const rows = deps.items.map(x => ({ ...x }));
  const added = [];
  const sy = c => CUR[c]?.s || c;
  const money = (v, c = to) => `<b dir="ltr">${fmt(v)} ${sy(c)}</b>`;
  const last = iso => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() - 1); return d.toISOString().slice(0, 10); };
  const allEnd = last(deps.stop); // "paid for the whole stay": up to the day before payday
  const res = () => deps.calc(rows, added);
  const STEPS = [
    ...rows.map((r, k) => ({
      head: () => `${r.icon || '🧾'} ${esc(r.name)}`,
      q: () => L(`${r.icon || '🧾'} ${esc(r.name)} في ${place}`, `${r.icon || '🧾'} ${esc(r.name)} in ${place}`),
      help: () => `${{ fixed: L('📌 ثابت', '📌 Fixed'), me: L('📍 حسب إنت فين', '📍 By where you are'), both: L('👫 حسب إنت ومراتك فين', '👫 By where you and your wife are') }[r.kind] || ''} · ${L(`بند ${k + 1} من ${rows.length}. كام بيتكلف في الشهر هناك، وهل مدفوع؟ اكتب 0 لو مش هتدفعه.`, `Item ${k + 1} of ${rows.length}. How much a month there, and is it paid? Type 0 if you won't pay it.`)}`,
      body: () => `<label class="wiz-amt"><small>${L('كام في الشهر؟', 'How much a month?')}</small><span class="in"><input class="wiz-in num" data-amt="${k}" inputmode="decimal" dir="ltr" value="${r.amt ?? ''}" placeholder="0"><span dir="ltr">${sy(r.cur)}</span></span></label>
        ${r.ncur && r.ncur !== to ? `<p class="wiz-help">⚠️ ${L(`البند ده متسجّل بال${CUR[r.ncur]?.n || r.ncur}: ${money(r.nv, r.ncur)} = ${money(r.nv * deps.rateOf(r.ncur) / deps.rateOf(to))}.`, `This item is kept in ${CUR[r.ncur]?.n || r.ncur}: ${money(r.nv, r.ncur)} = ${money(r.nv * deps.rateOf(r.ncur) / deps.rateOf(to))}.`)}</p>
          <div class="wiz-chips"><button type="button" class="wiz-chip" data-mean="${k}">💡 ${L(`أقصد ${fmt(r.nv)} ${sy(to)}`, `I mean ${fmt(r.nv)} ${sy(to)}`)}</button></div>` : ''}
        <p class="wiz-or">${L('💸 مدفوع؟', '💸 Paid?')}</p>
        <div class="wiz-chips">
          <button type="button" class="wiz-chip ${!r.paid ? 'on' : ''}" data-paid="${k}" data-v="">❌ ${L('مش مدفوع: يتحسب كله', 'Not paid: count it all')}</button>
          ${r.orig && r.orig !== allEnd ? `<button type="button" class="wiz-chip ${r.paid === r.orig ? 'on' : ''}" data-paid="${k}" data-v="${r.orig}">✅ ${L('مدفوع لحد', 'Paid up to')} ${sd(r.orig)}</button>` : ''}
          <button type="button" class="wiz-chip ${r.paid === allEnd ? 'on' : ''}" data-paid="${k}" data-v="${allEnd}">✅ ${L(`مدفوع لحد ${sd(allEnd)} (قبل القبض)`, `Paid up to ${sd(allEnd)} (before payday)`)}</button>
        </div>
        <label class="wiz-amt"><small>📅 ${L('أو مدفوع لحد يوم:', 'Or paid up to a day:')}</small><span class="in"><input class="wiz-in" type="date" data-pd="${k}" value="${r.paid || ''}"></span></label>`,
      ok: () => r.amt !== null && r.amt !== '' && isFinite(+r.amt) && +r.amt >= 0,
      fb: () => {
        if (!(+r.amt >= 0)) return '';
        const t = res(), v = t.byId[r.id] || 0, ps = t.pays[r.id] || [], one = r.amt * 1;
        return `${r.paid ? `✅ ${L(`مدفوع لحد ${sd(r.paid)}.`, `Paid up to ${sd(r.paid)}.`)} ${ps.length ? L(`💳 ${ps.length === 1 ? 'دفعة واحدة' : ps.length + ' دفعات'} في الفترة: ${ps.map(d => `${sd(d)} (${money(one)})`).join('، ')}`, `💳 ${ps.length} payment${ps.length > 1 ? 's' : ''} in this stretch: ${ps.map(d => `${sd(d)} (${money(one)})`).join(', ')}`) : L('💳 مفيش دفعة قبل القبض.', '💳 No payment before payday.')}<br>` : L(`❌ مش مدفوع: بيتحسب بالأيام (${t.days} يوم).`, `❌ Not paid: counted by the day (${t.days} days).`) + '<br>'}${r.paid ? L(`البند ده: ${money(v)}`, `This item: ${money(v)}`) : L(`في الـ${t.days} يوم: ${money(v)}`, `Over the ${t.days} days: ${money(v)}`)} · ${L('الإجمالي لحد دلوقتي', 'Total so far')} ${money(t.nat)}`;
      },
    })),
    { // ＋ new essentials, one by one
      head: () => L('＋ بنود جديدة', '＋ New items'),
      q: () => L(`فيه أساسيات تانية في ${place}؟`, `Any other essentials in ${place}?`),
      help: () => L('ضيف بند بند: الاسم وكام في الشهر، وبعدين ＋. لو مفيش، دوس التالي.', 'Add them one by one: the name and how much a month, then ＋. If none, tap Next.'),
      body: () => `${added.length ? `<ul class="alloc">${added.map((a, j) => `<li><span>${a.icon} ${esc(a.name)}${a.paid ? ` · ✅ ${L('مدفوع لحد', 'paid up to')} ${sd(a.paid)}` : ''}</span>${money(a.amt)} <button type="button" class="wiz-x" data-rm="${j}" aria-label="${L('شيل', 'Remove')}">✕</button></li>`).join('')}</ul>` : ''}
        <input class="wiz-in" data-nn maxlength="40" placeholder="${L('اسم البند، مثال: مواصلات', 'Item name, e.g. Transport')}" autocomplete="off">
        <label class="wiz-amt"><small>${L('كام في الشهر؟', 'How much a month?')}</small><span class="in"><input class="wiz-in num" data-na inputmode="decimal" dir="ltr" placeholder="0"><span dir="ltr">${sy(to)}</span></span></label>
        <label class="wiz-amt"><small>📅 ${L('مدفوع لحد يوم (لو مدفوع):', 'Paid up to a day (if paid):')}</small><span class="in"><input class="wiz-in" type="date" data-np></span></label>
        <button type="button" class="btn ghost" data-add>＋ ${L('ضيف البند ده', 'Add this item')}</button>`,
      ok: () => true,
      fb: () => added.length ? L(`ضفت ${added.length}. الإجمالي ${money(res().nat)}`, `${added.length} added. Total ${money(res().nat)}`) : '',
    },
    { // review
      head: () => L('✅ المراجعة', '✅ Review'),
      q: () => L(`أساسيات ${place}`, `${place} Essentials`),
      help: () => { const t = res(); return L(`📅 ${sd(deps.from)} ← ${sd(last(deps.stop))} = ${t.toPay} يوم + ${t.spare} أيام احتياطي = ${t.days} يوم`, `📅 ${sd(deps.from)} → ${sd(last(deps.stop))} = ${t.toPay} days + ${t.spare} spare days = ${t.days} days`); },
      body: () => {
        const t = res();
        const li = [...rows.map(r => [r.icon, r.name, r.paid, t.byId[r.id] || 0]), ...added.map((a, j) => [a.icon, a.name, a.paid, t.byId['new' + j] || 0])]
          .map(([i, n, p, v]) => `<li><span>${i || '🧾'} ${esc(n)}${p ? ` <small>✅ ${L('لحد', 'to')} ${sd(p)}</small>` : ''}</span>${money(v)}</li>`).join('');
        return `<div class="wiz-sum"><ul class="alloc">${li}<li><span><b>${L('الإجمالي', 'Total')}</b></span><b dir="ltr">${fmt(t.nat)} ${sy(to)}</b></li></ul></div>`;
      },
      ok: () => true, fb: () => '',
    },
  ];

  return new Promise(resolve => {
    let i = 0;
    const o = document.createElement('div');
    o.className = 'wiz'; o.setAttribute('role', 'dialog'); o.setAttribute('aria-modal', 'true');
    document.body.appendChild(o); sfx?.open?.();
    const close = v => { o.classList.add('out'); setTimeout(() => o.remove(), 220); document.removeEventListener('keydown', onKey); resolve(v); };
    const onKey = e => { if (e.key === 'Escape') close(null); else if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); if ('nn' in e.target.dataset || 'na' in e.target.dataset) addOne(); else next(); } };
    document.addEventListener('keydown', onKey);
    const refreshFb = () => { const s = STEPS[i], t = s.fb(), el = o.querySelector('.wiz-fb'); el.innerHTML = t; el.hidden = !t; o.querySelector('[data-next]').disabled = !s.ok(); };
    const draw = (dir = 1) => {
      const s = STEPS[i];
      o.innerHTML = `<div class="wiz-card glass">
        <div class="wiz-top"><b>✈️ ${L(`أساسيات ${place}`, `${place} Essentials`)}</b><button type="button" class="wiz-x" data-close aria-label="${L('اقفل', 'Close')}">✕</button></div>
        <div class="wiz-prog"><i style="width:${((i + 1) / STEPS.length * 100).toFixed(1)}%"></i></div>
        <small class="wiz-n">${L(`خطوة ${i + 1} من ${STEPS.length}`, `Step ${i + 1} of ${STEPS.length}`)}</small>
        <div class="wiz-step ${dir > 0 ? 'fwd' : 'back'}"><h3>${s.q()}</h3><p class="wiz-help">${s.help()}</p>${s.body()}</div>
        <div class="wiz-fb" aria-live="polite" hidden></div>
        <div class="wiz-nav">${i ? `<button type="button" class="btn ghost" data-back>${L('→ رجوع', '← Back')}</button>` : '<span></span>'}
          <button type="button" class="btn primary" data-next>${i === STEPS.length - 1 ? L('✅ أكّد', '✅ Confirm') : L('التالي ←', 'Next →')}</button></div></div>`;
      refreshFb();
      o.querySelector('input')?.focus();
    };
    const next = () => {
      if (!STEPS[i].ok()) { sfx?.err?.(); const c = o.querySelector('.wiz-card'); c.classList.remove('shake'); void o.offsetWidth; c.classList.add('shake'); return; }
      if (i === STEPS.length - 1) return close({ rows, added });
      if (i === rows.length) addOne(true); // typed a new item but tapped Next: keep it
      sfx?.step?.(); i++; draw(1);
    };
    const addOne = quiet => {
      const n = o.querySelector('[data-nn]'), a = o.querySelector('[data-na]'), p = o.querySelector('[data-np]'); if (!n) return;
      const name = n.value.trim(), amt = parseNum(a.value);
      if (!name || !(amt > 0)) { if (!quiet) { sfx?.err?.(); (name ? a : n).focus(); } return; }
      added.push({ name, amt, icon: deps.guessIcon(name), paid: /^\d{4}-\d{2}-\d{2}$/.test(p.value) ? p.value : '' });
      sfx?.select?.(); if (!quiet) draw(0);
    };
    o.addEventListener('input', e => {
      const t = e.target, d = t.dataset;
      if ('amt' in d) { const v = parseNum(t.value); rows[+d.amt].amt = t.value === '' || !isFinite(v) ? null : v; }
      else if ('pd' in d) { rows[+d.pd].paid = /^\d{4}-\d{2}-\d{2}$/.test(t.value) ? t.value : ''; o.querySelectorAll(`[data-paid="${d.pd}"]`).forEach(b => b.classList.toggle('on', b.dataset.v === rows[+d.pd].paid)); }
      else return;
      refreshFb();
    });
    o.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) { if (e.target === o) close(null); return; }
      const d = b.dataset;
      if ('close' in d) return close(null);
      if ('next' in d) return next();
      if ('back' in d) { i--; return draw(-1); }
      if ('add' in d) return addOne();
      if ('mean' in d) { const r = rows[+d.mean]; r.amt = r.nv; const a = o.querySelector(`[data-amt="${d.mean}"]`); if (a) a.value = r.nv; sfx?.select?.(); return refreshFb(); }
      if ('rm' in d) { added.splice(+d.rm, 1); return draw(0); }
      if ('paid' in d) { const r = rows[+d.paid]; r.paid = d.v; o.querySelectorAll(`[data-paid="${d.paid}"]`).forEach(x => x.classList.toggle('on', x === b)); const pi = o.querySelector(`[data-pd="${d.paid}"]`); if (pi) pi.value = r.paid; sfx?.select?.(); return refreshFb(); }
    });
    draw(1);
  });
}
