/* ui2-flow.js — one income drawn as a stream (owner, 2026-12-20): it runs down past each place in order, each one takes its part,
   and the stream gets thinner. Which places are open depends on the stage (debt → safety → house and investing).
   Numbers come from app.js flowParts() (the real rules); this file only draws and plays them. */
const C = { sad: '#9ad17b', ess: '#ffb62e', next: '#e8cf86', fun: '#c58bf0', debt: '#ff8d78', safe: '#58d9a3', inv: '#7ea6f2', goal: '#4fd0d8' }, STEP = 620;
let run = 0;
export function flowGraphic(d, { L, I, N, esc, main, days }) {
  const m = v => N(v / main.r, main.k, 0), on = d.parts.filter(p => p.v > 0.5 * main.r), off = d.parts.filter(p => !(p.v > 0.5 * main.r) && p.why0);
  const tot = on.reduce((a, p) => a + p.v, 0) || 1, raw = on.map(p => Math.max(2.5, p.v / tot * 40)), k = 40 / raw.reduce((a, v) => a + v, 0);
  let w = 40; const st = [L('سدّ الدين', 'Clear debt'), L('الأمان', 'Safety'), L('بيت واستثمار', 'House, investing')];
  const rows = on.map((p, i) => { const t = raw[i] * k, w0 = w, w1 = i === on.length - 1 ? 0 : Math.max(0, w - t); w = w1; const a = 4 + w1, b = 4 + w0, y = 50, hh = Math.max(3, t / 2);
    return `<li style="--i:${i};--c:${C[p.k]}"><svg viewBox="0 0 72 100" preserveAspectRatio="none" aria-hidden="true">${w1 > 0 ? `<path class="mn" d="M4,0H${a}V100H4Z"/>` : ''}<path class="br" d="M${a},0H${b}C${b},${y - hh} ${b},${y - hh} 72,${y - hh}V${y + hh}C${a},${y + hh} ${a},${y + hh} ${a},0Z"/></svg><i class="coin"></i>
      <div class="fc2"><span class="ft">${I(p.i)}<b>${esc(p.n)}</b><strong data-n="${p.v}" data-at="${i}">${m(p.v)}</strong></span><small>${p.why}</small>${p.goal > 0 ? `<span class="fb" style="--a:${Math.min(100, p.a / p.goal * 100).toFixed(1)}%;--b:${Math.min(100, p.b / p.goal * 100).toFixed(1)}%"><i></i></span><small class="fe">${p.b >= p.goal - 0.5 * main.r ? p.k === 'debt' ? L('خلص', 'Paid off') : L('كمل', 'Full') : L(`${m(p.b)} من ${m(p.goal)}`, `${m(p.b)} of ${m(p.goal)}`)}</small>` : ''}</div></li>`; }).join('');
  return `<div class="flow2" data-n="${on.length}"><ol class="fs">${st.map((s, i) => `<li class="${i + 1 === d.stage ? 'on' : i + 1 < d.stage ? 'ok' : ''}"><i>${i + 1 < d.stage ? I('ok') : i + 1}</i><span>${s}</span>${i + 1 === d.stage ? `<em>${L('إنت هنا', 'You are here')}</em>` : ''}</li>`).join('')}</ol>
    <div class="fsrc"><small>${d.demo ? L('لو جالك', 'If you get') : esc(d.note || L('دخل', 'Income'))}</small><strong>${N(d.amount, d.cur)}</strong>${d.cur !== main.k ? `<small>≈ ${m(d.aed)}</small>` : ''}<span class="frem">${L('لسه يتوزّع', 'Still to place')} <b data-rem>${m(0)}</b></span></div>
    <ul class="fl">${rows}</ul>
    ${d.impact?.length ? `<div class="fimp" style="--i:${on.length}"><h4>${L('أثره على أهدافك', 'What it does for your goals')}</h4>${d.impact.map((x, i) => `<div style="--c:${C[x.k]};--i:${on.length + i}"><span class="ft">${I(x.i)}<b>${esc(x.n)}</b><strong><small>${m(x.a)}</small> ${I('ch', 'ch')} ${m(x.b)}</strong></span><span class="fb" style="--a:${(x.down ? 100 : Math.min(100, x.a / x.goal * 100)).toFixed(1)}%;--b:${(x.down ? x.b / x.a * 100 : Math.min(100, x.b / x.goal * 100)).toFixed(1)}%"><i></i></span><small>${x.why}</small></div>`).join('')}</div>` : ''}${d.jump ? `<p class="fj">${d.jump}</p>` : ''}${off.length ? `<div class="foff"><small>${L('ما خدوش من الدخل ده', 'Got nothing this time')}</small>${off.map(p => `<p>${I(p.i)}<b>${esc(p.n)}</b><small>${p.why0}</small></p>`).join('')}</div>` : ''}</div>`;
}
/** play it: the stream is drawn place by place, numbers count up, what is left counts down. With "reduce motion" it is simply there. */
export function playFlow(el, d, { N, main }) {
  const f = el.querySelector('.flow2'); if (!f) return; const me = ++run, ns = [...f.querySelectorAll('[data-n][data-at]')].map(x => ({ x, v: +x.dataset.n, at: +x.dataset.at })), rem = f.querySelector('[data-rem]'), m = v => N(v / main.r, main.k, 0);
  f.classList.remove('go'); void f.offsetWidth; const tot = ns.reduce((a, q) => a + q.v, 0);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { f.classList.add('end'); return; }
  f.classList.add('go'); f.style.setProperty('--st', `${STEP}ms`); const t0 = performance.now(), ease = p => 1 - (1 - p) ** 3;
  const tick = t => { if (me !== run || !f.isConnected) return; let placed = 0, live = false;
    for (const q of ns) { const p = Math.max(0, Math.min(1, (t - t0 - q.at * STEP - STEP * 0.35) / (STEP * 0.9))); if (p < 1) live = true; placed += q.v * ease(p); if (q.p !== p) { q.p = p; q.x.innerHTML = m(q.v * ease(p)); } }
    rem.innerHTML = m(Math.max(0, tot - placed)); if (live) requestAnimationFrame(tick); else f.classList.add('end'); };
  for (const q of ns) q.x.innerHTML = m(0); rem.innerHTML = m(tot); requestAnimationFrame(tick);
}

/** 💸 money moving from one place to another: coins cross, the first number goes down, the other one changes with it.
    from / to = { ic, t, a, b, cu, s?, bar?: [before %, after %] }; to.ok = a tick instead of a number */
export function payScene({ from, to }, { N, esc, I }) {
  const side = (x, c) => `<div class="ps ${c}"><span class="pi">${x.ic}</span><b>${esc(x.t)}</b>${x.ok ? `<strong class="good pok">${I('ok')}</strong>` : `<strong data-a="${x.a}" data-b="${x.b}" data-c="${x.cu}">${N(x.b, x.cu)}</strong><small class="pw">${N(x.a, x.cu)}</small>`}${x.bar ? `<span class="fb" style="--c:${c === 'pt' ? C.debt : '#7ea6f2'};--a:${x.bar[0].toFixed(1)}%;--b:${x.bar[1].toFixed(1)}%"><i></i></span>` : ''}</div>`;
  return `<div class="pscene" aria-hidden="true">${side(from, 'pf')}<span class="lane">${[0, 1, 2, 3].map(i => `<i style="--i:${i}"></i>`).join('')}${I('ch', 'ch')}</span>${side(to, 'pt')}</div>`;
}
export function playScene(el, { N }) {
  const s = el.querySelector('.pscene'); if (!s || matchMedia('(prefers-reduced-motion: reduce)').matches) return; s.classList.add('go');
  const ns = [...s.querySelectorAll('[data-a]')].map(x => ({ x, a: +x.dataset.a, b: +x.dataset.b, c: x.dataset.c, d: x.closest('.pt') ? 380 : 120 })), t0 = performance.now();
  for (const q of ns) q.x.innerHTML = N(q.a, q.c);
  const tick = t => { if (!s.isConnected) return; let live = false; for (const q of ns) { const p = Math.max(0, Math.min(1, (t - t0 - q.d) / 750)), e = 1 - (1 - p) ** 3; q.x.innerHTML = N(q.a + (q.b - q.a) * e, q.c); if (p < 1) live = true; } if (live) requestAnimationFrame(tick); }; requestAnimationFrame(tick);
}
