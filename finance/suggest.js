/* suggest.js — "ask me in a popup, I approve or decline" (owner, 2026-12-21).
 * A client paid for hours (or a package changed / was deleted) in the admin: the server keeps a waiting suggestion
 * (api/_lib/suggestions.js) and nothing goes into Floosy until it is approved here. Approving makes the SERVER write
 * the income line ("pkg<id>", src "clients") and bump the document's rev, so the page then reloads the document
 * instead of saving its own (older) copy over it.
 * Shown only once the PIN was entered in this tab, never over the PIN box or another open window. Numbers follow the
 * eye: hidden → ••• (deciding still works). Also: the gentle "already added?" warning for an income typed by hand. */

const LIST = '/api/ideas?suggest=list&kind=floosy', DECIDE = '/api/ideas?suggest=decide', ALL = '/api/ideas?suggest=decide_all';
/** a tap on the dimmed backdrop (outside the sheet), not on the sheet's own padding */
const outside = (d, e) => { if (e.target !== d) return false; const r = d.getBoundingClientRect(); return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom; };
const post = (u, b) => fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });

export function suggestions(h) {
  const { L, esc, CUR } = h;
  let last = 0, busy = false, wait = null, items = [], changed = 0, kinds = new Set(), back = null;

  const dlg = document.createElement('dialog'); dlg.id = 'fpop'; dlg.setAttribute('aria-labelledby', 'fpopT');
  document.body.append(dlg);

  const money = (v, c) => { const cu = String(c || 'AED').toUpperCase(); return `<bdi class="n">${h.fmt(+v || 0, 2)} ${esc(CUR[cu]?.n || cu)}</bdi>`; };
  const hrs = n => L(n === 1 ? 'ساعة' : n === 2 ? 'ساعتين' : n > 2 && n <= 10 && Number.isInteger(n) ? `${n} ساعات` : `${n} ساعة`, `${n}h`);
  const who = p => esc(p.client_name || L('عميل', 'A client'));
  const day = d => { try { return new Date(d + 'T12:00:00').toLocaleDateString(L('ar-EG-u-nu-latn', 'en-GB'), { day: 'numeric', month: 'short' }); } catch { return d; } };

  /** the sentence and the two buttons for one suggestion */
  function say(s) {
    const p = s.payload || {}, online = p.source === 'ziina';
    if (s.kind === 'floosy_update') {
      const b = p.before || {}, sameMoney = +b.amount === +p.amount && String(b.currency || '').toUpperCase() === String(p.currency || '').toUpperCase();
      const from = sameMoney ? `<bdi>${esc(day(b.date))}</bdi>` : money(b.amount, b.currency), to = sameMoney ? `<bdi>${esc(day(p.date))}</bdi>` : money(p.amount, p.currency);
      return { t: L(`باقة ${who(p)} اتغيّرت: ${from} ← ${to} — أعدّل دخلك؟`, `${who(p)}'s package changed: ${from} → ${to} — update your income?`),
        yes: L('عدّله', 'Update'), no: L('لأ', 'No') };
    }
    if (s.kind === 'floosy_remove')
      return { t: L(`باقة ${who(p)} اتمسحت — أشيل دخلها ${money(p.amount, p.currency)}؟`, `${who(p)}'s package was deleted — remove its ${money(p.amount, p.currency)} income?`),
        yes: L('شيله', 'Remove'), no: L('سيبه', 'Keep') };
    return { t: online ? L(`وصل من ${who(p)} ${money(p.amount, p.currency)} أونلاين مقابل ${hrs(p.hours)} — أضيفه لدخلك؟`, `${who(p)} paid ${money(p.amount, p.currency)} online for ${hrs(p.hours)} — add it to your income?`)
      : L(`وصل من ${who(p)} ${money(p.amount, p.currency)} مقابل ${hrs(p.hours)} — أضيفه لدخلك؟`, `${who(p)} paid ${money(p.amount, p.currency)} for ${hrs(p.hours)} — add it to your income?`),
      yes: L('ضيفه', 'Add'), no: L('لأ', 'No') };
  }

  const icon = k => k === 'floosy_remove' ? '−' : k === 'floosy_update' ? '↻' : '+';
  function draw() {
    const many = items.length > 1, allAdd = items.every(s => s.kind === 'floosy_add');
    dlg.innerHTML = `<form method="dialog" class="fp" novalidate>
      <h3 id="fpopT" tabindex="-1">${L('فلوس من العملاء', 'Client payments')}</h3>
      <p class="fp-sub">${many ? L(`${items.length} حاجات مستنية رأيك. مفيش حاجة بتدخل فلوسي من غير موافقتك.`, `${items.length} things are waiting for you. Nothing goes into Floosy without your OK.`)
        : L('مفيش حاجة بتدخل فلوسي من غير موافقتك.', 'Nothing goes into Floosy without your OK.')}</p>
      <ul class="fp-list">${items.map(s => { const x = say(s); return `<li class="fp-it" data-id="${s.id}"><span class="fp-ic fp-${s.kind.slice(7)}" aria-hidden="true">${icon(s.kind)}</span>
        <div class="fp-b"><p class="fp-t">${x.t}</p><small class="fp-why" role="status"></small>
        <div class="fp-btns"><button type="button" class="fp-yes" data-ok="1">${x.yes}</button><button type="button" class="fp-no" data-ok="0">${x.no}</button></div></div></li>`; }).join('')}</ul>
      <div class="fp-foot">${many ? `<button type="button" class="fp-yes fp-all" data-all>${allAdd ? L('ضيف الكل', 'Add all') : L('وافق على الكل', 'Approve all')}</button>` : ''}
        <button type="button" class="fp-later" data-later>${L('مش دلوقتي', 'Not now')}</button></div></form>`;
  }

  dlg.addEventListener('keydown', e => {
    if (e.key !== 'Tab') return;
    const f = [...dlg.querySelectorAll('button:not([disabled])')].filter(el => el.offsetParent !== null); if (!f.length) return;
    const i = f.indexOf(document.activeElement);
    if (e.shiftKey && (i <= 0)) { e.preventDefault(); f[f.length - 1].focus(); }
    else if (!e.shiftKey && (i === f.length - 1 || i < 0)) { e.preventDefault(); f[0].focus(); }
  });
  dlg.addEventListener('cancel', e => { e.preventDefault(); close(); }); // Esc = Not now
  dlg.addEventListener('click', async e => {
    if (outside(dlg, e)) return close(); // tap outside = Not now
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    if (b.hasAttribute('data-later')) return close();
    if (b.hasAttribute('data-all')) return decideAll();
    const li = b.closest('.fp-it'); if (li) decideOne(li, b.dataset.ok === '1');
  });

  async function decide(id, ok) {
    for (let i = 0; i < 2; i++) {
      let r, j = {};
      try { r = await post(DECIDE, { id, ok }); j = await r.json().catch(() => ({})); } catch { return { err: L('مفيش نت. جرّب تاني.', 'No connection. Try again.') }; }
      if (r.status === 401) return { err: L('اتقفلت جلستك. ادخل تاني.', 'You were signed out. Sign in again.') };
      if (r.status === 409 && j.retry && i === 0) { await h.reload(); continue; } // Floosy was being saved: take the latest, then once more
      if (r.status === 409) return { err: j.error || L('فلوسي مشغول دلوقتي. جرّب كمان شوية.', 'Floosy is busy right now. Try again in a moment.') };
      if (!r.ok) return { err: j.error || L('حصلت مشكلة. جرّب تاني.', 'Something went wrong. Try again.') };
      return j;
    }
  }
  async function decideOne(li, ok) {
    const id = +li.dataset.id, s = items.find(x => x.id === id); if (!s) return;
    li.querySelectorAll('button').forEach(b => b.disabled = true); li.setAttribute('aria-busy', 'true');
    const j = await decide(id, ok), why = li.querySelector('.fp-why');
    li.removeAttribute('aria-busy');
    if (j.err) { why.textContent = j.err; why.className = 'fp-why bad'; li.querySelectorAll('button').forEach(b => b.disabled = false); li.querySelector('.fp-yes')?.focus(); return; }
    if (j.applied) { changed++; kinds.add(s.kind); await h.reload(); }
    why.textContent = j.applied ? ({ floosy_add: L('اتضاف لدخلك ✓', 'Added to income ✓'), floosy_update: L('اتعدّل ✓', 'Updated ✓'), floosy_remove: L('اتشال ✓', 'Removed ✓') }[s.kind])
      : j.already ? L('اتقرر قبل كده', 'Already decided') : ok ? (j.why || L('مفيش حاجة اتغيّرت', 'Nothing changed')) : L('تمام، مش هيتضاف', 'OK, left out');
    why.className = 'fp-why ' + (j.applied || !ok || j.already ? 'good' : 'bad');
    li.classList.add('done'); h.sfx?.[j.applied ? 'ok' : 'select']?.();
    items = items.filter(x => x.id !== id);
    li.querySelector('.fp-btns')?.remove();
    if (!items.length) setTimeout(close, j.applied || !ok ? 700 : 1600);
    else { dlg.querySelector('.fp-all')?.toggleAttribute('hidden', items.length < 2); (dlg.querySelector('.fp-it:not(.done) .fp-yes') || dlg.querySelector('[data-later]'))?.focus(); }
  }
  async function decideAll() {
    const btns = [...dlg.querySelectorAll('button')]; btns.forEach(b => b.disabled = true); dlg.querySelector('.fp').setAttribute('aria-busy', 'true');
    const had = items.map(s => s.kind);
    let j = {}, r;
    try { r = await post(ALL, { kind: 'floosy', ok: true }); j = await r.json().catch(() => ({})); } catch { j = { err: true }; }
    dlg.querySelector('.fp').removeAttribute('aria-busy');
    if (!r?.ok || j.err) { btns.forEach(b => b.disabled = false); const w = dlg.querySelector('.fp-sub'); w.textContent = L('مفيش نت أو حصلت مشكلة. جرّب تاني.', 'No connection or something went wrong. Try again.'); w.classList.add('bad'); return; }
    if (j.applied) { changed += j.applied; had.forEach(k => kinds.add(k)); }
    await h.reload();
    if (j.failed) { // some could not be written now (Floosy busy): they stay waiting; show what is left
      items = []; await load(); if (items.length) { draw(); dlg.querySelector('.fp-sub').textContent = L('شوية منهم ما اتحفظوش (فلوسي كان مشغول). جرّب تاني.', 'A few could not be saved (Floosy was busy). Try again.'); dlg.querySelector('h3').focus(); return; }
    }
    items = []; close();
  }

  function close() {
    if (dlg.open) dlg.close();
    const n = changed, k = [...kinds]; changed = 0; kinds = new Set();
    if (n) h.toast(n === 1 && k[0] === 'floosy_add' ? L('اتضاف لدخلك ✓', 'Added to income ✓') : n === 1 && k[0] === 'floosy_remove' ? L('اتشال من دخلك ✓', 'Removed from income ✓')
      : n === 1 ? L('دخلك اتعدّل ✓', 'Income updated ✓') : k.length === 1 && k[0] === 'floosy_add' ? L(`اتضاف ${n} لدخلك ✓`, `${n} added to income ✓`) : L(`${n} حاجات اتحدّثت في دخلك ✓`, `${n} income changes saved ✓`));
    try { back?.focus?.(); } catch {}
    back = null; last = Date.now();
  }

  async function load() {
    const r = await fetch(LIST, { cache: 'no-store' });
    if (!r.ok) return false;
    const j = await r.json().catch(() => null);
    items = Array.isArray(j?.suggestions) ? j.suggestions.filter(s => /^floosy_(add|update|remove)$/.test(s.kind)) : [];
    return true;
  }

  /** something else is on screen (PIN box, a step-by-step window, another dialog): wait for it */
  const blocked = () => !h.pinOk() || document.hidden || h.busy() || !!document.querySelector('dialog[open]:not(#fpop), .wiz, .pin:not([hidden]), .dfree, #first');

  /** why: 'unlock' (PIN just entered), 'show' (back to the app), 'boot' */
  async function check(why = 'show') {
    if (dlg.open || busy) return;
    const gap = why === 'show' ? 60000 : 0; // back to the app: at most once a minute; the PIN just entered: always
    if (Date.now() - last < gap) return;
    if (blocked()) { // try again shortly (only for the PIN unlock and the first open; coming back to the app retries by itself)
      if (why !== 'show' && !wait) { let n = 0; wait = setInterval(() => { if (++n > 40) { clearInterval(wait); wait = null; return; } if (!blocked()) { clearInterval(wait); wait = null; last = 0; check(why); } }, 3000); }
      return;
    }
    busy = true; last = Date.now();
    try {
      if (!(await load()) || !items.length || blocked()) return;
      back = document.activeElement; draw(); dlg.showModal(); dlg.querySelector('h3').focus();
    } catch { /* no connection: next time */ } finally { busy = false; }
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check('show'); });

  /** an income typed by hand that looks like a client payment already in Floosy: ask before adding it twice */
  function dupOf(amount, cur, date) {
    const t0 = new Date((date || '') + 'T12:00:00').getTime();
    return h.S().tx.find(t => t && t.type === 'income' && t.src === 'clients' && String(t.cur) === String(cur) && Math.abs((+t.amount || 0) - (+amount || 0)) < 0.005
      && Math.abs(new Date(t.date + 'T12:00:00').getTime() - t0) <= 2 * 864e5 + 1);
  }
  function dupAsk(t) {
    const name = String(t.note || '').split(' · ')[1] || L('عميل', 'a client');
    return new Promise(res => {
      const d = document.createElement('dialog'); d.id = 'fpop2'; d.className = 'fpop'; d.setAttribute('aria-labelledby', 'fpop2T'); d.setAttribute('aria-describedby', 'fpop2D');
      d.innerHTML = `<form method="dialog" class="fp"><h3 id="fpop2T" tabindex="-1">${L('اتضاف قبل كده؟', 'Already added?')}</h3>
        <p class="fp-t" id="fpop2D">${L(`ده شكله باقة ${esc(name)} اللي اتضافت (${money(t.amount, t.cur)}، ${esc(day(t.date))}). تضيفه برضه؟`, `This looks like ${esc(name)}'s package already added (${money(t.amount, t.cur)}, ${esc(day(t.date))}). Add anyway?`)}</p>
        <div class="fp-btns"><button type="button" class="fp-yes" data-ok="1">${L('ضيفه برضه', 'Add anyway')}</button><button type="button" class="fp-no" data-ok="0">${L('لأ، إلغاء', 'No, cancel')}</button></div></form>`;
      const was = document.activeElement, done = v => { if (d.open) d.close(); d.remove(); try { was?.focus?.(); } catch {} res(v); };
      d.addEventListener('cancel', e => { e.preventDefault(); done(false); });
      d.addEventListener('click', e => { if (outside(d, e)) return done(false); const b = e.target.closest('button'); if (b) done(b.dataset.ok === '1'); });
      d.addEventListener('keydown', e => { if (e.key !== 'Tab') return; const f = [...d.querySelectorAll('button')], i = f.indexOf(document.activeElement);
        if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && (i === f.length - 1 || i < 0)) { e.preventDefault(); f[0].focus(); } });
      document.body.append(d); d.showModal(); d.querySelector('.fp-no').focus();
    });
  }
  /** true = go on and add it */
  async function dupOk(amount, cur, date) { const t = dupOf(amount, cur, date); return t ? dupAsk(t) : true; }

  return { check, dupOk, isOpen: () => dlg.open };
}
