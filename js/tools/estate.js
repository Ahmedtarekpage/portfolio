/* 🕊 الأمانة (owner, 2026-12-03) — one panel shared by /admin and /finance (Floosy):
   trusted people (add / edit / delete), "who was absent?" for lessons that passed with no session logged,
   and a live preview of the statement the trusted people would get on day 37. Server: api/_lib/estate.js.
   Any button with [data-estate-open] opens it; [data-estate-count] gets the number of open questions. */
(function () {
  "use strict";
  var API = "/api/sessions?resource=estate";
  var CSS = "\
.est-bg{position:fixed;inset:0;background:rgba(8,10,16,.62);z-index:9999;display:flex;align-items:flex-start;justify-content:center;overflow:auto;padding:24px 12px}\
.est,.est *{box-sizing:border-box}.est{direction:rtl;text-align:right;font-family:Cairo,'Geeza Pro',system-ui,sans-serif;background:#161922;color:#eef0f4;border-radius:18px;max-width:760px;width:100%;padding:20px 22px;box-shadow:0 20px 60px rgba(0,0,0,.5);line-height:1.6}\
.est h2{font-size:22px;margin:0 0 4px}.est h3{font-size:17px;margin:18px 0 8px;color:#ffd36b}\
.est small,.est .mut{color:#9aa3b2}.est .x{float:left;background:none;border:0;color:#eef0f4;font-size:22px;cursor:pointer}\
.est .card{background:#20242f;border-radius:12px;padding:10px 12px;margin:6px 0}\
.est .row{display:flex;flex-wrap:wrap;gap:6px;align-items:center}\
.est button.b{background:#2c3242;color:#eef0f4;border:1px solid #3a4154;border-radius:999px;padding:5px 12px;font:inherit;font-size:14px;cursor:pointer}\
.est button.b:hover{background:#384057}.est button.p{background:#3ecf8e;color:#0b1a12;border-color:#3ecf8e}.est button.r{color:#ff8a7d}\
.est input,.est select{background:#0f1218;color:#eef0f4;border:1px solid #3a4154;border-radius:8px;padding:6px 8px;font:inherit;font-size:14px;min-width:0}\
.est .f{display:grid;grid-template-columns:1fr 1fr;gap:6px}.est .f input,.est .f select{width:100%}.est .f>*{min-width:0}.est .f span select{width:42%;flex:none}.est .f span input{min-width:0}\
.est .bar{height:8px;background:#2c3242;border-radius:9px;overflow:hidden;margin:6px 0}.est .bar i{display:block;height:100%;background:linear-gradient(90deg,#3ecf8e,#ffb44d,#ff6b5b)}\
.est ol{padding-right:20px;margin:4px 0}.est .tot{font-weight:700;color:#3ecf8e}\
.est .msg{color:#ffb44d;min-height:1em;font-size:14px}\
@media(max-width:560px){.est .f{grid-template-columns:1fr}}";

  var state = null, root = null;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function money(n) { return (Math.round(n * 100) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 }); }
  var FX = null;
  function egp(v, c) { return FX && c !== "EGP" && FX.rate[c] ? ' <small style="color:#ffd36b">≈ ' + money(v * FX.rate[c]) + ' ج.م</small>' : ""; }
  function refund(r) { var k = Object.keys(r || {}); return k.length ? k.map(function (c) { return money(r[c]) + " " + c + egp(r[c], c); }).join(" + ") : "—"; }
  function day(iso) { try { return new Date(iso).toLocaleDateString("ar-EG", { weekday: "short", day: "numeric", month: "short" }); } catch (e) { return iso; } }
  function call(url, opt) {
    opt = opt || {};
    return fetch(url, { method: opt.method || "GET", credentials: "same-origin", headers: opt.body ? { "Content-Type": "application/json" } : {}, body: opt.body ? JSON.stringify(opt.body) : undefined })
      .then(function (r) {
        // the admin session lasts an hour (owner's rule): when it has run out, say so and go sign in again
        if (r.status === 401) { signIn(); throw new Error("🔒 الدخول خلص (بيقفل بعد ساعة). هوديك تسجّل دخول تاني وترجع هنا…"); }
        return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || ("HTTP " + r.status)); return j; });
      });
  }
  function signIn() {
    if (signIn.going) return; signIn.going = true;
    var back = location.pathname.indexOf("/finance") === 0 ? "finance" : "";
    setTimeout(function () {
      if (back) location.href = "/admin?next=" + back;
      else location.reload(); // /admin shows its own sign-in when the session is gone
    }, 2500);
  }
  function load() { return call(API).then(function (j) { state = j; badge(); if (root) draw(); return j; }); }
  function badge() {
    var n = state && state.missed ? state.missed.length : 0;
    document.querySelectorAll("[data-estate-count]").forEach(function (el) { el.textContent = n ? String(n) : ""; el.hidden = !n; });
  }
  function say(t, bad) {
    var m = root && root.querySelector(".msg"); if (m) m.textContent = t || "";
    var n = document.getElementById("est-note");
    if (!n) { n = document.createElement("div"); n.id = "est-note"; document.body.appendChild(n); }
    n.setAttribute("style", "position:fixed;top:16px;left:50%;transform:translateX(-50%);z-index:10001;direction:rtl;font:600 15px Cairo,system-ui,sans-serif;padding:12px 18px;border-radius:12px;max-width:92vw;box-shadow:0 8px 30px rgba(0,0,0,.4);" + (bad ? "background:#ff6b5b;color:#fff" : "background:#3ecf8e;color:#0b1a12"));
    n.textContent = t || ""; n.hidden = !t;
    clearTimeout(say.t); say.t = setTimeout(function () { n.hidden = true; }, bad ? 9000 : 6000);
  }

  function draw() {
    var s = state, st = s.statement; FX = st.fx; var pct = Math.min(100, Math.round((s.days / s.send_days) * 100));
    var stage = s.stage && s.stage.sent_at ? "🔴 الكشف اتبعت" : s.stage && s.stage.warned_at ? "🟠 اتبعتلك تحذير" : "🟢 عادي";
    var h = '<div class="est" role="dialog" aria-modal="true" aria-label="الأمانة"><button class="x" data-est="close" aria-label="اقفل">✕</button>';
    h += '<h2>🕊 الأمانة</h2><small>لو غبت ' + s.warn_days + ' يوم: تحذير ليك · يوم ' + s.send_days + ': الكشف للأمناء · يوم ' + s.client_days + ': كل عميل رصيده</small>';
    h += '<div class="card"><div class="row"><b>' + stage + '</b><span class="mut">آخر ظهور: ' + (s.last_seen ? day(s.last_seen) : "—") + ' · من ' + s.days + ' يوم</span></div><div class="bar"><i style="width:' + pct + '%"></i></div></div>';
    if (!s.mail_configured) h += '<div class="card" style="color:#ff8a7d">⚠️ الإيميل مش متظبط على السيرفر — مفيش حاجة هتتبعت.</div>';

    h += '<h3>❓ حصص عدّت ومفيش حصة متسجّلة (' + s.missed.length + ')</h3>';
    if (!s.missed.length) h += '<p class="mut">مفيش ✅</p>';
    s.missed.forEach(function (m) {
      h += '<div class="card"><b>' + esc(m.client_name) + '</b> <span class="mut">' + day(m.starts_at) + (m.topic ? " · " + esc(m.topic) : "") + '</span><div class="mut">مين اللي غاب؟</div><div class="row">' +
        '<button class="b" data-est="who" data-who="client" data-id="' + m.meeting_id + '">🙋 العميل غاب · الانتهاء زي ما هو</button>' +
        '<button class="b" data-est="who" data-who="me" data-id="' + m.meeting_id + '">🧑‍🏫 أنا غبت · زوّد</button><input type="number" min="1" max="90" value="7" style="width:60px" data-days="' + m.meeting_id + '"> <span class="mut">يوم</span>' +
        '<button class="b" data-est="who" data-who="held" data-id="' + m.meeting_id + '">✅ الحصة حصلت</button></div></div>';
    });

    h += '<h3>👤 الأشخاص الأمناء (' + s.trusted.length + ')</h3>';
    s.trusted.forEach(function (p) {
      h += '<div class="card"><div class="f" data-person="' + p.id + '">' +
        '<input name="name" value="' + esc(p.name) + '" placeholder="الاسم"><input name="relation" value="' + esc(p.relation) + '" placeholder="صلة القرابة">' +
        '<input name="email" type="email" dir="ltr" value="' + esc(p.email) + '" placeholder="email">' + phoneBox(p.phone) + '' + sex(p.gender) + '</div>' +
        '<div class="row" style="margin-top:6px"><button class="b" data-est="save" data-id="' + p.id + '">💾 احفظ</button><button class="b r" data-est="del" data-id="' + p.id + '">🗑 امسح</button><button class="b" data-est="preview" data-id="' + p.id + '">🧪 ابعتلي رسالته/رسالتها على إيميلي</button></div></div>';
    });
    h += '<div class="card"><div class="f" data-person="new"><input name="name" placeholder="الاسم"><input name="relation" placeholder="صلة القرابة (أخ، زوجة…)"><input name="email" type="email" dir="ltr" placeholder="email">' + phoneBox("") + '' + sex("") + '</div>' +
      '<div class="row" style="margin-top:6px"><button class="b p" data-est="add">＋ ضيف شخص أمين</button></div></div>';
    if (!s.trusted.length) h += '<p class="msg">ضيف شخص واحد على الأقل، وإلا الكشف مش هيوصل لحد.</p>';

    h += '<h3>📋 الكشف لو اتبعت النهارده</h3>';
    h += '<div class="card"><b>١. التجهيز والدفن</b> · <b>٢. الديون</b> · <b>٣. الوصية ≤ ⅓</b> · <b>٤. الميراث</b></div>';
    h += '<div class="card"><b>ديون فلوسي (' + st.debts.length + ')</b><ol>' + (st.debts.map(function (d) {
      return '<li>' + esc(d.name || d.kind) + (d.item ? " · " + esc(d.item) : "") + ' — <b dir="ltr">' + money(d.left) + " " + esc(d.cur) + '</b>' + egp(d.left, d.cur) + ' <span class="mut">' + (esc([d.phone, d.email].filter(Boolean).join(" · ")) || "⚠️ مفيش تواصل — ضيفه في فلوسي") + '</span></li>';
    }).join("") || '<li class="mut">مفيش</li>') + '</ol></div>';
    h += '<div class="card"><b>حق العملاء (' + st.clients.length + ')</b> <small>الساعات الفاضلة × سعر الساعة اللي دفعه</small><ol>' + (st.clients.map(function (c) {
      return '<li>' + esc(c.name) + ' — ' + c.hours + ' ساعة — <b dir="ltr">' + refund(c.refund) + '</b> <span class="mut">' + (esc([c.phone, c.email].filter(Boolean).join(" · ")) || "⚠️ مفيش تواصل") + '</span></li>';
    }).join("") || '<li class="mut">مفيش</li>') + '</ol></div>';
    h += '<div class="card tot">الإجمالي: <span dir="ltr">' + refund(st.totals) + '</span>' + (st.allEgp != null ? '<div style="font-size:20px;color:#ffd36b">الإجمالي بكل العملات ≈ ' + money(st.allEgp) + ' جنيه مصري</div>' : "") + (st.fx ? '<small>💱 ' + (st.fx.live ? "سعر السوق" : "آخر سعر محفوظ") + ' دلوقتي: ' + Object.keys(st.totals).filter(function (c) { return c !== "EGP" && st.fx.rate[c]; }).map(function (c) { return "1 " + c + " = " + money(st.fx.rate[c]) + " ج.م"; }).join(" · ") + '</small>' : "") + '</div>';
    h += '<div class="row"><button class="b" data-est="preview">🧪 ابعتلي الكشف ده على إيميلي (تجربة)</button></div><p class="msg"></p></div>';
    root.innerHTML = h;
  }

  function open() {
    if (!document.getElementById("est-css")) { var st = document.createElement("style"); st.id = "est-css"; st.textContent = CSS; document.head.appendChild(st); }
    root = document.createElement("div"); root.className = "est-bg";
    root.innerHTML = '<div class="est"><p>⏳ بحمّل…</p></div>';
    document.body.appendChild(root);
    root.addEventListener("click", onClick);
    load().catch(function (e) { root.innerHTML = '<div class="est"><button class="x" data-est="close">✕</button><p>⚠️ ' + esc(e.message) + '</p></div>'; });
  }
  function close() { if (root) root.remove(); root = null; }
  function person(box) {
    var o = {}; box.querySelectorAll("input,select").forEach(function (i) { o[i.name] = i.value; });
    if (window.PhoneCC && "cc" in o) { o.phone = window.PhoneCC.join(o.cc, o.phone); delete o.cc; }
    return o;
  }
  // 📞 the country code from a drop-down, then the number (js/tools/phone-cc.js)
  function phoneBox(v) {
    var P = window.PhoneCC; if (!P) return '<input name="phone" dir="ltr" inputmode="tel" value="' + esc(v) + '" placeholder="+20 100…">';
    var ph = P.split(v, "+20");
    return '<span style="display:flex;gap:4px">' + P.select('name="cc"', ph.cc) + '<input name="phone" dir="ltr" inputmode="tel" value="' + esc(ph.num) + '" placeholder="10 1234 5678" style="flex:1"></span>';
  }
  function sex(v) { return '<select name="gender" aria-label="ولد ولا بنت"><option value="">👤 ولد ولا بنت؟</option><option value="f"' + (v === "f" ? " selected" : "") + '>👩 بنت / ست (الرسالة تكلّمها)</option><option value="m"' + (v === "m" ? " selected" : "") + '>👨 ولد / راجل (الرسالة تكلّمه)</option></select>'; }

  function onClick(e) {
    if (e.target === root) return close();
    var b = e.target.closest("[data-est]"); if (!b) return;
    var act = b.dataset.est, id = b.dataset.id, p;
    if (act === "close") return close();
    b.disabled = true;
    if (act === "who") {
      var dn = root.querySelector('[data-days="' + id + '"]');
      p = call(API + "&part=missed", { method: "POST", body: { meeting_id: +id, who: b.dataset.who, days: dn ? +dn.value : 7 } })
        .then(function (r) { return load().then(function () { say(r.extended ? "✅ الباقات اتمدّت " + r.extended + " يوم" : "✅ اتسجّل"); }); });
    } else if (act === "add") {
      p = call(API + "&part=trusted", { method: "POST", body: person(root.querySelector('[data-person="new"]')) }).then(load).then(function () { say("✅ اتضاف"); });
    } else if (act === "save") {
      p = call(API + "&part=trusted&id=" + id, { method: "PATCH", body: person(root.querySelector('[data-person="' + id + '"]')) }).then(load).then(function () { say("✅ اتحفظ"); });
    } else if (act === "del") {
      if (!confirm("تمسح الشخص ده؟")) { b.disabled = false; return; }
      p = call(API + "&part=trusted&id=" + id, { method: "DELETE" }).then(load).then(function () { say("🗑 اتمسح"); });
    } else if (act === "preview") {
      var label = b.textContent; b.textContent = "⏳ بيتبعت… استنى ثواني";
      say("⏳ بجهّز الرسالة بأرقامك وأسعار النهارده وببعتها…");
      p = call(API + "&part=preview", { method: "POST", body: { person_id: id ? +id : 0 } }).then(function (r) { b.textContent = "✅ اتبعت"; say("📨 اتبعت على " + r.to + " — شوف الإيميل (وملف الـExcel معاه)"); setTimeout(function () { if (b.isConnected) b.textContent = label; }, 5000); }, function (err) { b.textContent = label; throw err; });
    }
    if (p) p.catch(function (err) { say("⚠️ " + err.message, true); }).then(function () { b.disabled = false; });
  }

  document.addEventListener("click", function (e) { if (e.target.closest("[data-estate-open]")) { e.preventDefault(); open(); } });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && root) close(); });
  // the count on the button, once the page has signed in (a 401 just leaves it empty)
  function quiet() { return fetch(API, { credentials: "same-origin" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) { if (j) { state = j; badge(); } }).catch(function () {}); }
  setTimeout(quiet, 1500);
  setInterval(function () { if (!root) quiet(); }, 120000);
  window.Estate = { open: open, reload: load };
})();
