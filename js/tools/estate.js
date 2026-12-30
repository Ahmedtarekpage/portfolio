/* 🕊 الأمانة (owner, 2026-12-03) — one panel shared by /admin and /finance (Floosy):
   trusted people (add / edit / delete), "who was absent?" for lessons that passed with no session logged,
   and a live preview of the statement the trusted people would get on day 37. Server: api/_lib/estate.js.
   Any button with [data-estate-open] opens it; [data-estate-count] gets the number of open questions. */
(function () {
  "use strict";
  var API = "/api/sessions?resource=estate";
  /* Floosy tokens (tide.css on /admin, the same names on /finance), each with Floosy's dark value as the fallback (audit #27) */
  var CSS = "\
.est-bg{position:fixed;inset:0;background:rgba(8,10,16,.62);z-index:9999;display:flex;align-items:flex-start;justify-content:center;overflow:auto;padding:24px 12px;overscroll-behavior:contain}\
.est,.est *{box-sizing:border-box}.est{text-align:start;font-family:var(--font-ui,Cairo,'Geeza Pro',system-ui,sans-serif);background:var(--surf,#1b2741);color:var(--tx,#f5f1e8);border:1px solid var(--ln,#31415f);border-radius:var(--r,18px);max-width:760px;width:100%;padding:20px 22px;box-shadow:0 20px 60px rgba(0,0,0,.5);line-height:1.6}\
.est h2{font-size:22px;margin:0 0 4px}.est h3{font-size:17px;margin:18px 0 8px;color:var(--ac-tx,#ffb62e)}\
.est small,.est .mut{color:var(--mt,#aab6cc)}.est .x{float:inline-end;min-width:44px;min-height:44px;background:none;border:0;color:var(--tx,#f5f1e8);font-size:22px;cursor:pointer;border-radius:var(--r-ctl,14px)}\
.est .card{background:var(--raise,#26355a);border-radius:var(--r-ctl,14px);padding:10px 12px;margin:6px 0}\
.est .row{display:flex;flex-wrap:wrap;gap:6px;align-items:center}\
.est button.b{min-height:44px;background:var(--surf,#1b2741);color:var(--tx,#f5f1e8);border:1px solid var(--ln,#31415f);border-radius:var(--r-ctl,14px);padding:6px 14px;font:inherit;font-size:14px;font-weight:600;cursor:pointer}\
.est button.b:hover{border-color:var(--ac-tx,#ffb62e)}.est button.p{background:var(--ac,#ffb62e);color:var(--on,#2a1a00);border-color:var(--ac,#ffb62e)}.est button.r{color:var(--bad,#ff8d7c)}\
.est button:focus-visible{outline:2px solid var(--ac,#ffb62e);outline-offset:2px}\
.est input,.est select{min-height:44px;background:var(--u,#131c31);color:var(--tx,#f5f1e8);border:1px solid var(--ln,#31415f);border-radius:var(--r-ctl,14px);padding:6px 10px;font:inherit;font-size:14px;min-width:0}\
.est .f{display:grid;grid-template-columns:1fr 1fr;gap:6px}.est .f input,.est .f select{width:100%}.est .f>*{min-width:0}.est .f span select{width:42%;flex:none}.est .f span input{min-width:0}\
.est .bar{height:8px;background:var(--u,#131c31);border-radius:9px;overflow:hidden;margin:6px 0}.est .bar i{display:block;height:100%;background:linear-gradient(90deg,var(--good,#5fd9a4),var(--warn,#ffb62e),var(--bad,#ff8d7c))}\
.est ol{padding-inline-start:20px;margin:4px 0}.est .tot{font-weight:700;color:var(--good,#5fd9a4)}.est .gold{color:var(--ac-tx,#ffb62e)}\
.est .msg{color:var(--warn-tx,#ffc861);min-height:1em;font-size:14px}.est .bad{color:var(--bad,#ff8d7c)}\
.est-note{position:fixed;top:16px;left:50%;transform:translateX(-50%);z-index:10001;font:600 15px var(--font-ui,Cairo,system-ui,sans-serif);padding:12px 18px;border-radius:var(--r-ctl,14px);max-width:92vw;box-shadow:0 8px 30px rgba(0,0,0,.4);background:var(--good,#5fd9a4);color:var(--on-good,#062a1b)}\
.est-note.is-bad{background:var(--bad,#ff8d7c);color:var(--on-bad,#2b0a05)}\
@media(max-width:560px){.est .f{grid-template-columns:1fr}.est{padding:16px 14px}}";
  // English or Arabic: the tools' T() when the page has it, else the page's own direction (Floosy)
  function tr(en, ar) {
    if (window.T) return window.T(en, ar);
    var h = document.documentElement;
    return h.dir === "ltr" || /^en/.test(h.lang || "") ? en : ar;
  }
  // on /admin the lessons nobody answered live in "Waiting for you"; this panel points there instead of asking twice (audit #7)
  var ON_ADMIN = !!document.getElementById("waitHome");

  var state = null, root = null;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function money(n) { return (Math.round(n * 100) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 }); }
  var FX = null;
  function egp(v, c) { return FX && c !== "EGP" && FX.rate[c] ? ' <small class="gold">≈ ' + money(v * FX.rate[c]) + " " + tr("EGP", "ج.م") + "</small>" : ""; }
  function refund(r) { var k = Object.keys(r || {}); return k.length ? k.map(function (c) { return money(r[c]) + " " + c + egp(r[c], c); }).join(" + ") : "—"; }
  function day(iso) { try { return new Date(iso).toLocaleDateString(tr("en-GB", "ar-EG"), { weekday: "short", day: "numeric", month: "short" }); } catch (e) { return iso; } }
  function call(url, opt) {
    opt = opt || {};
    return fetch(url, { method: opt.method || "GET", credentials: "same-origin", headers: opt.body ? { "Content-Type": "application/json" } : {}, body: opt.body ? JSON.stringify(opt.body) : undefined })
      .then(function (r) {
        // the admin session lasts an hour (owner's rule): when it has run out, say so and go sign in again
        if (r.status === 401) { signIn(); throw new Error(tr("🔒 You were signed out (it closes after an hour). Taking you to sign in again…", "🔒 الدخول خلص (بيقفل بعد ساعة). هوديك تسجّل دخول تاني وترجع هنا…")); }
        return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || ("HTTP " + r.status)); return j; });
      });
  }
  function signIn() {
    if (signIn.going) return; signIn.going = true;
    var back = location.pathname.indexOf("/admin") === 0 ? "" : encodeURIComponent(location.pathname + location.search + location.hash);
    setTimeout(function () {
      if (back) location.href = "/admin?next=" + back;
      else location.reload(); // /admin shows its own sign-in when the session is gone
    }, 2500);
  }
  function load() { return call(API).then(function (j) { state = j; badge(); if (root) draw(); return j; }); }
  function badge() {
    // on /admin the count is in "Waiting for you": one number, one place (audit #21)
    var n = !ON_ADMIN && state && state.missed ? state.missed.length : 0;
    document.querySelectorAll("[data-estate-count]").forEach(function (el) { el.textContent = n ? String(n) : ""; el.hidden = !n; });
  }
  function say(t, bad) {
    var m = root && root.querySelector(".msg"); if (m) m.textContent = t || "";
    var n = document.getElementById("est-note");
    if (!n) { n = document.createElement("div"); n.id = "est-note"; n.setAttribute("role", "status"); document.body.appendChild(n); }
    n.className = "est-note" + (bad ? " is-bad" : "");
    n.textContent = t || ""; n.hidden = !t;
    clearTimeout(say.t); say.t = setTimeout(function () { n.hidden = true; }, bad ? 9000 : 6000);
  }

  function draw() {
    var s = state, st = s.statement; FX = st.fx; var pct = Math.min(100, Math.round((s.days / s.send_days) * 100));
    var stage = s.stage && s.stage.sent_at ? "🔴 " + tr("The statement was sent", "الكشف اتبعت") : s.stage && s.stage.warned_at ? "🟠 " + tr("You were sent a warning", "اتبعتلك تحذير") : "🟢 " + tr("All normal", "عادي");
    var h = '<div class="est" role="dialog" aria-modal="true" aria-labelledby="estTitle"><button type="button" class="x" data-est="close" aria-label="' + tr("Close", "اقفل") + '">✕</button>';
    h += '<h2 id="estTitle">🕊 ' + tr("Estate", "الأمانة") + "</h2><small>" + tr("If you are away " + s.warn_days + " days: a warning to you · day " + s.send_days + ": the statement to your trusted people · day " + s.client_days + ": each client their balance",
      "لو غبت " + s.warn_days + " يوم: تحذير ليك · يوم " + s.send_days + ": الكشف للأمناء · يوم " + s.client_days + ": كل عميل رصيده") + "</small>";
    h += '<div class="card"><div class="row"><b>' + stage + '</b><span class="mut">' + tr("Last seen: ", "آخر ظهور: ") + (s.last_seen ? day(s.last_seen) : "—") + " · " + tr(s.days + " days ago", "من " + s.days + " يوم") + '</span></div><div class="bar"><i style="width:' + pct + '%"></i></div></div>';
    if (!s.mail_configured) h += '<div class="card bad">⚠️ ' + tr("Email is not set up on the server — nothing will be sent.", "الإيميل مش متظبط على السيرفر — مفيش حاجة هتتبعت.") + "</div>";

    h += "<h3>❓ " + tr("Lessons that passed with nothing recorded", "حصص عدّت ومفيش حصة متسجّلة") + " (" + s.missed.length + ")</h3>";
    if (!s.missed.length) h += '<p class="mut">' + tr("None ✅", "مفيش ✅") + "</p>";
    else if (ON_ADMIN) h += '<div class="card row"><span>' + tr("Answer them in “Waiting for you” — one tap each.", "جاوبهم في «مستنياك» — دوسة واحدة لكل واحدة.") + '</span><button type="button" class="b p" data-est="wait">' + tr("Go there", "روح هناك") + "</button></div>";
    else s.missed.forEach(function (m) {
      h += '<div class="card"><b><bdi>' + esc(m.client_name) + '</bdi></b> <span class="mut">' + day(m.starts_at) + (m.topic ? " · " + esc(m.topic) : "") + '</span><div class="mut">' + tr("Who was absent?", "مين اللي غاب؟") + '</div><div class="row">' +
        '<button type="button" class="b" data-est="who" data-who="client" data-id="' + m.meeting_id + '">🙋 ' + tr("The client · expiry stays", "العميل غاب · الانتهاء زي ما هو") + "</button>" +
        '<button type="button" class="b" data-est="who" data-who="me" data-id="' + m.meeting_id + '">🧑‍🏫 ' + tr("Me · add", "أنا غبت · زوّد") + '</button><input type="number" min="1" max="90" value="7" style="width:70px" data-days="' + m.meeting_id + '" aria-label="' + tr("Days", "أيام") + '"> <span class="mut">' + tr("days", "يوم") + "</span>" +
        '<button type="button" class="b" data-est="who" data-who="held" data-id="' + m.meeting_id + '">✅ ' + tr("It happened", "الحصة حصلت") + "</button></div></div>";
    });

    h += "<h3>👤 " + tr("Trusted people", "الأشخاص الأمناء") + " (" + s.trusted.length + ")</h3>";
    s.trusted.forEach(function (p) {
      h += '<div class="card"><div class="f" data-person="' + p.id + '">' +
        '<input name="name" value="' + esc(p.name) + '" placeholder="' + tr("Name", "الاسم") + '" aria-label="' + tr("Name", "الاسم") + '"><input name="relation" value="' + esc(p.relation) + '" placeholder="' + tr("Relation", "صلة القرابة") + '" aria-label="' + tr("Relation", "صلة القرابة") + '">' +
        '<input name="email" type="email" dir="ltr" value="' + esc(p.email) + '" placeholder="email" aria-label="Email">' + phoneBox(p.phone) + sex(p.gender) + "</div>" +
        '<div class="row" style="margin-top:6px"><button type="button" class="b" data-est="save" data-id="' + p.id + '">💾 ' + tr("Save", "احفظ") + '</button><button type="button" class="b r" data-est="del" data-id="' + p.id + '">🗑 ' + tr("Delete", "امسح") + '</button><button type="button" class="b" data-est="preview" data-id="' + p.id + '">🧪 ' + tr("Email me their message", "ابعتلي رسالته/رسالتها على إيميلي") + "</button></div></div>";
    });
    h += '<div class="card"><div class="f" data-person="new"><input name="name" placeholder="' + tr("Name", "الاسم") + '" aria-label="' + tr("Name", "الاسم") + '"><input name="relation" placeholder="' + tr("Relation (brother, wife…)", "صلة القرابة (أخ، زوجة…)") + '" aria-label="' + tr("Relation", "صلة القرابة") + '"><input name="email" type="email" dir="ltr" placeholder="email" aria-label="Email">' + phoneBox("") + sex("") + "</div>" +
      '<div class="row" style="margin-top:6px"><button type="button" class="b p" data-est="add">＋ ' + tr("Add a trusted person", "ضيف شخص أمين") + "</button></div></div>";
    if (!s.trusted.length) h += '<p class="msg">' + tr("Add at least one person, or the statement reaches no one.", "ضيف شخص واحد على الأقل، وإلا الكشف مش هيوصل لحد.") + "</p>";

    h += "<h3>📋 " + tr("The statement if it were sent today", "الكشف لو اتبعت النهارده") + "</h3>";
    h += '<div class="card"><b>' + tr("1. Funeral costs", "١. التجهيز والدفن") + "</b> · <b>" + tr("2. Debts", "٢. الديون") + "</b> · <b>" + tr("3. Will ≤ ⅓", "٣. الوصية ≤ ⅓") + "</b> · <b>" + tr("4. Inheritance", "٤. الميراث") + "</b></div>";
    h += "<div class=\"card\"><b>" + tr("Floosy debts", "ديون فلوسي") + " (" + st.debts.length + ")</b><ol>" + (st.debts.map(function (d) {
      return "<li><bdi>" + esc(d.name || d.kind) + "</bdi>" + (d.item ? " · " + esc(d.item) : "") + ' — <b dir="ltr">' + money(d.left) + " " + esc(d.cur) + "</b>" + egp(d.left, d.cur) + ' <span class="mut">' + (esc([d.phone, d.email].filter(Boolean).join(" · ")) || "⚠️ " + tr("No contact — add one in Floosy", "مفيش تواصل — ضيفه في فلوسي")) + "</span></li>";
    }).join("") || '<li class="mut">' + tr("None", "مفيش") + "</li>") + "</ol></div>";
    h += "<div class=\"card\"><b>" + tr("What clients are owed", "حق العملاء") + " (" + st.clients.length + ")</b> <small>" + tr("hours left × the hourly price they paid", "الساعات الفاضلة × سعر الساعة اللي دفعه") + "</small><ol>" + (st.clients.map(function (c) {
      return "<li><bdi>" + esc(c.name) + "</bdi> — " + tr(c.hours + " h", c.hours + " ساعة") + ' — <b dir="ltr">' + refund(c.refund) + '</b> <span class="mut">' + (esc([c.phone, c.email].filter(Boolean).join(" · ")) || "⚠️ " + tr("No contact", "مفيش تواصل")) + "</span></li>";
    }).join("") || '<li class="mut">' + tr("None", "مفيش") + "</li>") + "</ol></div>";
    h += '<div class="card tot">' + tr("Total: ", "الإجمالي: ") + '<span dir="ltr">' + refund(st.totals) + "</span>" + (st.allEgp != null ? '<div class="gold" style="font-size:20px">' + tr("All currencies ≈ " + money(st.allEgp) + " EGP", "الإجمالي بكل العملات ≈ " + money(st.allEgp) + " جنيه مصري") + "</div>" : "") +
      (st.fx ? "<small>💱 " + (st.fx.live ? tr("Market rate", "سعر السوق") : tr("Last saved rate", "آخر سعر محفوظ")) + tr(" now: ", " دلوقتي: ") + Object.keys(st.totals).filter(function (c) { return c !== "EGP" && st.fx.rate[c]; }).map(function (c) { return '<bdi dir="ltr">1 ' + c + " = " + money(st.fx.rate[c]) + " " + tr("EGP", "ج.م") + "</bdi>"; }).join(" · ") + "</small>" : "") + "</div>";
    h += '<div class="row"><button type="button" class="b" data-est="preview">🧪 ' + tr("Email me this statement (test)", "ابعتلي الكشف ده على إيميلي (تجربة)") + '</button></div><p class="msg" aria-live="polite"></p></div>';
    root.innerHTML = h;
  }

  function open() {
    if (!document.getElementById("est-css")) { var st = document.createElement("style"); st.id = "est-css"; st.textContent = CSS; document.head.appendChild(st); }
    if (root) return;
    root = document.createElement("div"); root.className = "est-bg";
    root.setAttribute("dir", tr("ltr", "rtl"));
    root.innerHTML = '<div class="est"><p>⏳ ' + tr("Loading…", "بحمّل…") + "</p></div>";
    document.body.appendChild(root);
    root.addEventListener("click", onClick);
    load().catch(function (e) { if (root) root.innerHTML = '<div class="est"><button type="button" class="x" data-est="close" aria-label="' + tr("Close", "اقفل") + '">✕</button><p>⚠️ ' + esc(e.message) + "</p></div>"; });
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
  function sex(v) {
    return '<select name="gender" aria-label="' + tr("Man or woman", "ولد ولا بنت") + '"><option value="">👤 ' + tr("Man or woman?", "ولد ولا بنت؟") + '</option><option value="f"' + (v === "f" ? " selected" : "") + ">👩 " + tr("Woman (the message speaks to her)", "بنت / ست (الرسالة تكلّمها)") + '</option><option value="m"' + (v === "m" ? " selected" : "") + ">👨 " + tr("Man (the message speaks to him)", "ولد / راجل (الرسالة تكلّمه)") + "</option></select>";
  }

  function onClick(e) {
    if (e.target === root) return close();
    var b = e.target.closest("[data-est]"); if (!b) return;
    var act = b.dataset.est, id = b.dataset.id, p;
    if (act === "close") return close();
    if (act === "wait") { close(); var w = document.querySelector(".wait:not([hidden])"); if (w) w.scrollIntoView({ block: "start" }); return; }
    b.disabled = true;
    if (act === "who") {
      var dn = root.querySelector('[data-days="' + id + '"]');
      p = call(API + "&part=missed", { method: "POST", body: { meeting_id: +id, who: b.dataset.who, days: dn ? +dn.value : 7 } })
        .then(function (r) { return load().then(function () { say(r.extended ? "✅ " + tr("Packages extended by " + r.extended + " days", "الباقات اتمدّت " + r.extended + " يوم") : "✅ " + tr("Recorded", "اتسجّل")); }); });
    } else if (act === "add") {
      p = call(API + "&part=trusted", { method: "POST", body: person(root.querySelector('[data-person="new"]')) }).then(load).then(function () { say("✅ " + tr("Added", "اتضاف")); });
    } else if (act === "save") {
      p = call(API + "&part=trusted&id=" + id, { method: "PATCH", body: person(root.querySelector('[data-person="' + id + '"]')) }).then(load).then(function () { say("✅ " + tr("Saved", "اتحفظ")); });
    } else if (act === "del") {
      if (!confirm(tr("Delete this person?", "تمسح الشخص ده؟"))) { b.disabled = false; return; }
      p = call(API + "&part=trusted&id=" + id, { method: "DELETE" }).then(load).then(function () { say("🗑 " + tr("Deleted", "اتمسح")); });
    } else if (act === "preview") {
      var label = b.textContent; b.textContent = "⏳ " + tr("Sending… a few seconds", "بيتبعت… استنى ثواني");
      say("⏳ " + tr("Building the message with your numbers and today's rates…", "بجهّز الرسالة بأرقامك وأسعار النهارده وببعتها…"));
      p = call(API + "&part=preview", { method: "POST", body: { person_id: id ? +id : 0 } }).then(function (r) { b.textContent = "✅ " + tr("Sent", "اتبعت"); say("📨 " + tr("Sent to " + r.to + " — check the email (the Excel file is attached)", "اتبعت على " + r.to + " — شوف الإيميل (وملف الـExcel معاه)")); setTimeout(function () { if (b.isConnected) b.textContent = label; }, 5000); }, function (err) { b.textContent = label; throw err; });
    }
    if (p) p.catch(function (err) { say("⚠️ " + err.message, true); }).then(function () { b.disabled = false; });
  }

  document.addEventListener("click", function (e) { if (e.target.closest("[data-estate-open]")) { e.preventDefault(); open(); } });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && root) close(); });
  // the back button or a new route closes it, not the page under it
  window.addEventListener("hashchange", function () { if (root) close(); });
  window.addEventListener("popstate", function () { if (root) close(); });
  // the count on the button, once the page has signed in (a 401 just leaves it empty)
  function quiet() { return fetch(API, { credentials: "same-origin" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) { if (j) { state = j; badge(); } }).catch(function () {}); }
  setTimeout(quiet, 1500);
  setInterval(function () { if (!root) quiet(); }, 120000);
  window.Estate = { open: open, reload: load };
})();
