/* 🧾 Invoices for Ziina payments (owner, 2026-12-02: "an invoice like the 3D printer in GoBachaloria").
   Invoice.open(inv, { ar }) — a little printer prints the invoice out of its slot, then Print / Save as PDF
   opens a clean A4 page. inv comes from /api/share?…&do=invoice or the admin's resource=portal&do=invoice. */
window.Invoice = (function () {
  "use strict";
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function money(n, cur) { return Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " " + esc(cur || "AED"); }
  function day(iso, ar) { return iso ? new Date(iso).toLocaleDateString(ar ? "ar-EG-u-nu-latn" : "en-GB", { day: "numeric", month: "long", year: "numeric" }) : "—"; }

  function paper(inv, ar) {
    var T = function (en, a) { return ar ? a : en; };
    var tax = inv.vat > 0;
    return '<div class="inv" dir="' + (ar ? "rtl" : "ltr") + '">' +
      '<div class="inv__top"><div class="inv__brand"><img class="inv__mark" src="https://ahmedtarek.tech/assets/ahmed-logo-192.png" alt="" /><div><b>' + esc(inv.seller.name) + "</b><small>" + esc(inv.seller.address) + "<br>" + esc(inv.seller.web) + (inv.seller.trn ? "<br>TRN " + esc(inv.seller.trn) : "") + "</small></div></div>" +
      '<div class="inv__title"><h2>' + (tax && inv.seller.trn ? T("Tax invoice", "فاتورة ضريبية") : T("Invoice", "فاتورة")) + "</h2><small>#" + esc(inv.no) + "</small>" +
      '<span class="inv__paid">' + (inv.status === "completed" ? "✓ " + T("PAID", "مدفوعة") : esc(inv.status)) + "</span>" + (inv.test ? '<span class="inv__test">🧪 ' + T("TEST — no money moved", "تجربة — مفيش فلوس اتحركت") + "</span>" : "") + "</div></div>" +
      '<div class="inv__meta"><div><span>' + T("Billed to", "إلى") + "</span><b>" + esc(inv.buyer.name) + "</b><small>" + esc([inv.buyer.email, inv.buyer.phone].filter(Boolean).join(" · ")) + "</small></div>" +
      "<div><span>" + T("Date", "التاريخ") + "</span><b>" + day(inv.issued, ar) + "</b><small>" + T("Paid with ", "الدفع: ") + esc(inv.method) + (inv.ref ? " · " + esc(inv.ref.slice(0, 18)) : "") + "</small></div></div>" +
      '<table class="inv__tbl"><thead><tr><th>' + T("Item", "البند") + '</th><th class="n">' + T("Amount", "المبلغ") + "</th></tr></thead><tbody>" +
      "<tr><td><b>" + T(inv.item.hours + " hours of private lessons", inv.item.hours + " ساعة دروس خاصة") + "</b><small>" + T("Valid until ", "صالحة لحد ") + day(inv.item.expires_on, ar) + T(" · unused hours expire", " · الساعات اللي متستخدمش بتنتهي") + '</small></td><td class="n">' + money(inv.list, inv.currency) + "</td></tr>" +
      (inv.discount > 0 ? "<tr><td>" + T("Discount", "خصم") + (inv.code ? " · " + esc(inv.code) : "") + '</td><td class="n inv__off">−' + money(inv.discount, inv.currency) + "</td></tr>" : "") +
      "</tbody></table>" +
      '<div class="inv__sum"><div><span>' + T("Subtotal", "الإجمالي قبل الضريبة") + "</span><b>" + money(inv.subtotal, inv.currency) + "</b></div>" +
      "<div><span>" + T("VAT", "ضريبة القيمة المضافة") + " (" + Number(inv.vat_rate || 0) + "%)</span><b>" + money(inv.vat, inv.currency) + "</b></div>" +
      '<div class="inv__total"><span>' + T("Total paid", "الإجمالي المدفوع") + "</span><b>" + money(inv.total, inv.currency) + "</b></div></div>" +
      '<p class="inv__foot">' + T("Thank you for learning with me! 🙏", "شكراً إنك بتتعلم معايا! 🙏") + "<br><small>" + T("Hours are valid for the period above; unused hours expire and are not refunded.", "الساعات صالحة للمدة اللي فوق؛ الساعات اللي متستخدمش بتنتهي ومش بترجع.") + "</small></p></div>";
  }

  var CSS = '.inv{font:14px/1.5 Inter,system-ui,sans-serif;color:#121117;background:#fff;padding:28px 26px;}' +
    '.inv__top{display:flex;justify-content:space-between;gap:16px;align-items:flex-start;border-bottom:2px solid #121117;padding-bottom:14px}' +
    '.inv__brand{display:flex;gap:10px;align-items:center}.inv__brand small{display:block;color:#6a697c;font-size:11px;line-height:1.4}' +
    '.inv__mark{width:44px;height:44px;border-radius:12px;object-fit:cover;display:block}' +
    '.inv__title{text-align:end;display:grid;justify-items:end;gap:2px}.inv__title h2{margin:0;font-size:20px;letter-spacing:-.02em}.inv__title small{color:#6a697c}' +
    '.inv__paid{display:inline-block;margin-top:6px;font-weight:800;font-size:11px;letter-spacing:.08em;color:#12a150;border:2px solid #12a150;border-radius:6px;padding:2px 8px;transform:rotate(-4deg)}' +
    '.inv__test{display:inline-block;margin-top:4px;font-weight:800;font-size:11px;color:#b45309;background:#fff4e5;border:1px dashed #f6b96a;border-radius:6px;padding:2px 8px}.inv__meta{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin:16px 0}.inv__meta span{display:block;font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:#6a697c}.inv__meta small{display:block;color:#6a697c}' +
    '.inv__tbl{width:100%;border-collapse:collapse}.inv__tbl th{font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:#6a697c;text-align:start;border-bottom:1px solid #e7e6ee;padding:8px 0}' +
    '.inv__tbl td{padding:10px 0;border-bottom:1px dashed #e7e6ee;vertical-align:top}.inv__tbl td small{display:block;color:#6a697c;font-size:12px}.inv__tbl .n{text-align:end;white-space:nowrap}.inv__off{color:#12a150}' +
    '.inv__sum{margin:14px 0 0 auto;max-width:300px;display:grid;gap:4px}.inv__sum div{display:flex;justify-content:space-between;gap:12px}.inv__sum span{color:#4d4c5c}' +
    '.inv__total{border-top:2px solid #121117;margin-top:6px;padding-top:8px;font-size:16px}.inv__total span{color:#121117!important;font-weight:700}' +
    '.inv__foot{margin:22px 0 0;text-align:center;color:#4d4c5c}.inv__foot small{color:#8a899a;font-size:11px}';

  function print(inv, ar) {
    var w = window.open("", "_blank");
    if (!w) { alert(ar ? "اسمح بالنوافذ المنبثقة عشان تطبع" : "Allow pop-ups to print the invoice"); return; }
    w.document.write('<!doctype html><html lang="' + (ar ? "ar" : "en") + '"><head><meta charset="utf-8"><title>' + esc("Invoice " + inv.no) + '</title><link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;800&display=swap" rel="stylesheet"><style>@page{size:A4;margin:16mm}body{margin:0}' + CSS + '.inv{padding:0}</style></head><body>' + paper(inv, ar) + "</body></html>");
    w.document.close();
    // printed from here, not by a script inside the new window: the page's CSP (inherited by about:blank) blocks inline scripts
    setTimeout(function () { try { w.focus(); w.print(); } catch (e) {} }, 500);
  }

  /* 🔊 the printer: a soft motor whirr with paper ticks while it feeds, then a "ding" (made here, no sound files) */
  /* one sound context for the page, made on first use and kept: a closed one is never used again, and it is never
     closed here (closing it a second time threw "InvalidStateError: AudioContext is closed") */
  var sharedAC = null;
  function audio() {
    var A = window.AudioContext || window.webkitAudioContext; if (!A) return null;
    if (!sharedAC || sharedAC.state === "closed") sharedAC = new A();
    if (sharedAC.state === "suspended" && sharedAC.resume) sharedAC.resume().catch(function () {});
    return sharedAC;
  }
  function printerSound(ms) {
    try {
      var ac = audio(); if (!ac || ac.state === "closed") return;
      var now = ac.currentTime, dur = ms / 1000;
      var len = Math.floor(ac.sampleRate * dur), buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0);
      for (var i = 0; i < len; i++) { var tk = (i % Math.floor(ac.sampleRate / 26)) < 260 ? 1 : 0.25; d[i] = (Math.random() * 2 - 1) * 0.5 * tk; }
      var src = ac.createBufferSource(); src.buffer = buf;
      var bp = ac.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 1400; bp.Q.value = 0.9;
      var g = ac.createGain(); g.gain.setValueAtTime(0, now); g.gain.linearRampToValueAtTime(0.16, now + 0.08); g.gain.setValueAtTime(0.16, now + dur - 0.15); g.gain.linearRampToValueAtTime(0, now + dur);
      var motor = ac.createOscillator(); motor.type = "sawtooth"; motor.frequency.value = 92;
      var mg = ac.createGain(); mg.gain.setValueAtTime(0, now); mg.gain.linearRampToValueAtTime(0.035, now + 0.1); mg.gain.setValueAtTime(0.035, now + dur - 0.15); mg.gain.linearRampToValueAtTime(0, now + dur);
      src.connect(bp); bp.connect(g); g.connect(ac.destination); motor.connect(mg); mg.connect(ac.destination);
      src.start(now); src.stop(now + dur); motor.start(now); motor.stop(now + dur);
      [[1318.5, 0], [1760, 0.12]].forEach(function (n) {
        var o = ac.createOscillator(), og = ac.createGain(); o.type = "sine"; o.frequency.value = n[0];
        var t0 = now + dur + 0.05 + n[1]; og.gain.setValueAtTime(0, t0); og.gain.linearRampToValueAtTime(0.18, t0 + 0.01); og.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.6);
        o.connect(og); og.connect(ac.destination); o.start(t0); o.stop(t0 + 0.65);
      });
    } catch (e) {}
  }

  function open(inv, opts) {
    opts = opts || {};
    var ar = !!opts.ar;
    var host = document.createElement("div");
    host.className = "invp";
    host.innerHTML = '<style>' + CSS + INVP + '</style><div class="invp__stage" role="dialog" aria-modal="true" aria-label="Invoice">' +
      '<button type="button" class="invp__x" aria-label="Close">✕</button>' +
      '<div class="invp__printer"><div class="invp__top"><i class="invp__led"></i><span>' + (ar ? "بيطبع…" : "Printing…") + '</span></div><div class="invp__body"><div class="invp__slot"></div></div></div>' +
      '<div class="invp__feed"><div class="invp__paper">' + paper(inv, ar) + "</div></div>" +
      '<div class="invp__acts">' + (opts.ask ? '<p class="invp__ask">' + (ar ? "🧾 فاتورتك جاهزة — تحب تنزّلها PDF؟" : "🧾 Your invoice is ready — download it as a PDF?") + "</p>" : "") +
      '<button type="button" class="invp__btn" data-inv="print">⬇️ ' + (ar ? "نزّل PDF" : "Download PDF") + '</button><button type="button" class="invp__btn invp__btn--ghost" data-inv="close">' + (opts.ask ? (ar ? "تخطّي" : "Skip") : (ar ? "قفل" : "Close")) + "</button></div></div>";
    document.body.appendChild(host);
    requestAnimationFrame(function () { host.classList.add("is-on"); setTimeout(function () { host.classList.add("is-done"); }, 2300); });
    if (opts.sound !== false) printerSound(2200);
    var close = function () { host.classList.remove("is-on"); setTimeout(function () { host.remove(); }, 250); };
    host.addEventListener("click", function (e) {
      if (e.target === host || e.target.closest(".invp__x") || e.target.closest('[data-inv="close"]')) return close();
      if (e.target.closest('[data-inv="print"]')) print(inv, ar);
    });
  }

  /* the printer: a soft 3D box with a glowing light; the paper slides out of its slot */
  var INVP = '.invp{position:fixed;inset:0;z-index:80;background:rgba(18,17,23,.55);display:grid;place-items:center;padding:16px;opacity:0;transition:opacity .25s}' +
    '.invp.is-on{opacity:1}.invp__stage{position:relative;width:min(560px,100%);max-height:calc(100vh - 32px);display:flex;flex-direction:column;align-items:center}' +
    '.invp__x{position:absolute;top:-6px;right:-6px;z-index:3;width:36px;height:36px;border-radius:50%;border:0;background:#fff;cursor:pointer;box-shadow:0 6px 16px rgba(0,0,0,.25)}' +
    '.invp__printer{position:relative;z-index:2;width:100%;}' +
    '.invp__top{height:44px;border-radius:18px 18px 6px 6px;background:linear-gradient(180deg,#3b3a48,#22212b);display:flex;align-items:center;gap:8px;padding:0 18px;color:#c9c8d6;font:600 12px Inter,sans-serif;box-shadow:inset 0 2px 0 rgba(255,255,255,.12)}' +
    '.invp__led{width:9px;height:9px;border-radius:50%;background:var(--ac,#ff2e7e);box-shadow:0 0 10px var(--ac,#ff2e7e);animation:invp-blink .5s infinite alternate}' +
    '.invp.is-done .invp__led{background:var(--good,#12d16a);box-shadow:0 0 10px var(--good,#12d16a);animation:none}' +
    '.invp__body{height:58px;margin-top:-2px;border-radius:6px 6px 16px 16px;background:linear-gradient(180deg,#2a2934,#17161e);box-shadow:0 22px 40px -14px rgba(0,0,0,.7),inset 0 -6px 0 rgba(0,0,0,.35);display:grid;align-items:end;padding:0 26px 14px}' +
    '.invp__slot{height:9px;border-radius:9px;background:#05050a;box-shadow:inset 0 3px 4px rgba(0,0,0,.9),0 1px 0 rgba(255,255,255,.08)}' +
    '.invp__feed{position:relative;z-index:1;width:calc(100% - 64px);margin-top:-22px;overflow:hidden;max-height:0;transition:max-height 2.1s cubic-bezier(.45,.05,.3,1);border-radius:0 0 10px 10px}' +
    '.invp.is-on .invp__feed{max-height:calc(100vh - 210px)}.invp.is-done .invp__feed{overflow:auto}' +
    '.invp__paper{transform:translateY(-100%);transition:transform 2.1s cubic-bezier(.45,.05,.3,1);box-shadow:0 18px 30px -16px rgba(0,0,0,.5);background:#fff;' +
    'background-image:repeating-linear-gradient(0deg,transparent 0 3px,rgba(0,0,0,.012) 3px 4px)}' +
    '.invp.is-on .invp__paper{transform:none}' +
    '.invp__ask{flex-basis:100%;margin:0 0 4px;text-align:center;color:#fff;font:700 15px Inter,sans-serif}.invp__acts{display:flex;flex-wrap:wrap;justify-content:center;gap:10px;margin-top:14px;opacity:0;transform:translateY(8px);transition:.3s .1s}.invp.is-done .invp__acts{opacity:1;transform:none}' +
    '.invp__btn{border:0;border-radius:12px;padding:11px 18px;font:700 14px Inter,sans-serif;cursor:pointer;background:var(--ac,#ff2e7e);color:var(--on,#fff)}.invp__btn--ghost{background:#fff;color:#121117}' +
    '@keyframes invp-blink{to{opacity:.3}}@media (prefers-reduced-motion:reduce){.invp__feed,.invp__paper{transition:none}}' +
    '@media (max-width:520px){.invp__feed{width:calc(100% - 28px)}.inv{padding:18px 14px}.inv__meta{grid-template-columns:1fr}}';

  return { open: open, print: print };
})();
