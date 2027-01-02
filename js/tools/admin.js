/* Admin panel logic: passkey auth, clients, hour packages, sessions, balance chart. */
(function () {
  "use strict";

  var $ = function (sel) { return document.querySelector(sel); };
  var state = {
    clientId: null, detail: null, editingSessionId: null, chartFrom: null, chartTo: null,
    clients: [], agenda: [], settings: null, editingMeetingId: null,
    daysTouched: false, seriesPlan: null, seriesSeq: 0, lectures: [], removeLecture: false,
    route: "home", loaded: false,
    // every visit opens on Today (owner, 2026-10-16); another filter lasts for the visit
    agendaRange: "today",
    agendaAll: false,
  };
  var Meet = window.Meet;

  function readFileB64(file) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () { resolve(String(fr.result).split(",")[1]); };
      fr.onerror = reject;
      fr.readAsDataURL(file);
    });
  }

  /* ---------------- helpers ---------------- */

  function api(path, opts) {
    opts = opts || {};
    var init = {
      method: opts.method || "GET",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
    };
    if (opts.body !== undefined) init.body = JSON.stringify(opts.body);
    // a change sent while the page is closing (an undo window that ran out) still has to arrive
    if (opts.keepalive) init.keepalive = true;
    return fetch(path, init).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (data) {
        if (!r.ok) {
          if (r.status === 401 && path.indexOf("action=me") === -1) { show("view-login"); }
          var err = new Error(data.error || T("Request failed (" + r.status + ")", "الطلب فشل (" + r.status + ")"));
          err.data = data; err.status = r.status;
          throw err;
        }
        return data;
      });
    });
  }

  function show(id) {
    ["view-loading", "view-login", "view-setup", "view-home", "view-list", "view-client"].forEach(function (v) {
      var el = document.getElementById(v);
      if (el) el.hidden = v !== id;
    });
    placeLangSwitch(id === "view-home" || id === "view-list" || id === "view-client");
    closeMenu(false);
  }

  /* i18n.js adds its language switch as a floating pill on every tools page. Once the app is up it moves out of
     sight into #topActions and the ⋯ menu presses it (audit #10, the same as /time); on the sign-in screens it floats. */
  function placeLangSwitch(inMenu) {
    var sw = document.getElementById("langSwitch"), bar = document.getElementById("topActions");
    if (!sw || !bar) return;
    if (inMenu && sw.parentNode !== bar) { sw.dataset.float = sw.style.cssText; sw.style.cssText = ""; bar.appendChild(sw); }
    else if (!inMenu && sw.parentNode === bar) { sw.style.cssText = sw.dataset.float || ""; document.body.appendChild(sw); }
  }
  document.addEventListener("DOMContentLoaded", function () {
    var v = ["view-home", "view-list", "view-client"].some(function (id) { return !document.getElementById(id).hidden; });
    placeLangSwitch(v);
  });

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function fmtDate(iso) {
    if (!iso) return "—";
    var d = new Date(String(iso).slice(0, 10) + "T00:00:00Z");
    return d.toLocaleDateString(I18N.loc("en-GB"), { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  }

  function fmtH(n) {
    n = Number(n) || 0;
    return (Number.isInteger(n) ? n : n.toFixed(1)) + T("h", " س");
  }

  // today on your own calendar (the zone in settings), the same day the server counts balances by
  function todayISO() {
    try { if (state.settings) return Meet.localFields(new Date(), myZone()).date; } catch (e) {}
    var d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }

  /* toast(msg, isError) · toast(msg, false, { action: "Undo", onAction, onExpire, ms }): one at a time. A newer toast
     that takes the place of one still offering Undo lets the older change go through first. */
  var toastTimer, toastAct = null;
  function toast(msg, isError, o) {
    o = o || {};
    var t = $("#toast");
    if (toastAct) { var prev = toastAct; toastAct = null; if (prev.onExpire) prev.onExpire(); }
    t.innerHTML = '<span class="toast__msg"></span>' + (o.action ? '<button type="button" class="toast__act">' + esc(o.action) + "</button>" : "");
    t.querySelector(".toast__msg").textContent = msg;
    t.className = "toast" + (isError ? " toast--error" : "") + (o.action ? " toast--act" : "");
    t.hidden = false;
    toastAct = o.action ? o : null;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      t.hidden = true;
      var a = toastAct; toastAct = null;
      if (a && a.onExpire) a.onExpire();
    }, o.ms || (o.action ? 6000 : 3500));
  }
  $("#toast").addEventListener("click", function (ev) {
    if (!ev.target.closest(".toast__act") || !toastAct) return;
    var a = toastAct; toastAct = null;
    clearTimeout(toastTimer); $("#toast").hidden = true;
    if (a.onAction) a.onAction();
  });

  /* ↩ Undo (audit #25): the change shows at once and is sent when the toast runs out, unless Undo is pressed.
     o: { msg, apply(), revert(), commit() → Promise, done(result), ms }. Closing or hiding the page sends it right away. */
  var held = [];
  function later(o) {
    var job = { sent: false };
    var drop = function () { job.sent = true; held = held.filter(function (j) { return j !== job; }); };
    job.send = function () {
      if (job.sent) return;
      drop();
      Promise.resolve().then(o.commit).then(function (r) { if (o.done) o.done(r || {}); }).catch(function (e) {
        // "already recorded" (#1) is not a failure: it is what was wanted
        if (e && e.status === 409 && e.data && e.data.recorded) { if (o.done) o.done(e.data); return; }
        if (o.revert) o.revert();
        toast(e.message, true);
      });
    };
    held.push(job);
    if (o.apply) o.apply();
    toast(o.msg, false, {
      action: T("Undo", "تراجع"), ms: o.ms || 5500,
      onAction: function () { if (job.sent) return; drop(); if (o.revert) o.revert(); toast(T("Undone ↩", "اتلغى ↩")); },
      onExpire: job.send,
    });
  }
  function flushHeld() { held.slice().forEach(function (j) { j.send(); }); }
  window.addEventListener("pagehide", flushHeld);
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") flushHeld(); });

  // a key for one booking attempt (#13/#36): the server answers a repeat of the same key with the first result
  function newKey() {
    try { if (crypto.randomUUID) return crypto.randomUUID(); } catch (e) {}
    var a = new Uint8Array(16); crypto.getRandomValues(a);
    return Array.prototype.map.call(a, function (x) { return (x + 256).toString(16).slice(1); }).join("");
  }

  function busy(btn, on) {
    if (btn) { btn.disabled = on; }
  }

  function formData(form) {
    var out = {};
    new FormData(form).forEach(function (v, k) { if (typeof v === "string") out[k] = v.trim(); });
    return out;
  }

  // centre-crop to a square and JPEG-compress client-side, so what reaches the
  // API is a few tens of KB however large the original was
  function squarePhoto(file, size, quality) {
    return new Promise(function (resolve, reject) {
      if (!/^image\//.test(file.type)) { reject(new Error(T("That file is not an image", "الملف ده مش صورة"))); return; }
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        var side = Math.min(img.width, img.height);
        var out = Math.min(size, side);
        var canvas = document.createElement("canvas");
        canvas.width = out; canvas.height = out;
        var ctx = canvas.getContext("2d");
        ctx.fillStyle = "#fff"; // JPEG has no alpha — a transparent PNG would otherwise turn black
        ctx.fillRect(0, 0, out, out);
        ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, out, out);
        URL.revokeObjectURL(url);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error(T("Could not read that image", "مش قادر أقرأ الصورة دي"))); };
      img.src = url;
    });
  }

  /* tap a client's photo: see it full size */
  document.addEventListener("click", function (ev) {
    var img = ev.target.closest && ev.target.closest(".avatar img, .achat__pic img, .ib-pic img");
    if (!img || /\/assets\/avatar-/.test(img.getAttribute("src") || "")) return;
    ev.preventDefault(); ev.stopPropagation();
    var box = document.createElement("div");
    box.className = "photo-lb";
    box.innerHTML = '<img src="' + img.getAttribute("src").replace(/"/g, "&quot;") + '" alt="" /><button type="button" class="photo-lb__x" aria-label="Close">✕</button>';
    var close = function () { box.classList.remove("is-on"); setTimeout(function () { box.remove(); }, 200); document.removeEventListener("keydown", esc2); };
    var esc2 = function (e) { if (e.key === "Escape") close(); };
    box.addEventListener("click", close); document.addEventListener("keydown", esc2);
    document.body.appendChild(box); requestAnimationFrame(function () { box.classList.add("is-on"); });
  }, true);

  function avatarHtml(client, extraClass) {
    var cls = "avatar " + (extraClass || "");
    if (client.photo) {
      return '<span class="' + cls + '"><img src="' + esc(client.photo) + '" alt="" /></span>';
    }
    if (client.gender === "male" || client.gender === "female") {
      return '<span class="' + cls + '"><img src="/assets/avatar-' + client.gender + '.svg?v=2" alt="" /></span>';
    }
    var initial = String(client.name || "?").trim().charAt(0).toUpperCase();
    return '<span class="' + cls + ' avatar--initial">' + esc(initial) + "</span>";
  }

  /* ---------------- auth ---------------- */

  // after sign-in, go back to the page that sent you here (allow-list only, so it can't be used as an open redirect)
  var NEXT = (function (n) {
    n = n || "";
    var old = { finance: "/finance", now: "/now", goals: "/goals" }[n];
    if (old) return old;
    // one sign-in for every page: /time, /desk, /dashboard… send you here and get you back, hash and all
    return /^\/(time2?|desk|dashboard|finance|now|goals|estate)(?:[/?#]|$)/.test(n) && !/[\\]|\/\//.test(n) ? n : "";
  })(new URLSearchParams(location.search).get("next"));

  function boot() {
    api("/api/auth?action=me").then(function (me) {
      if (me.authed && NEXT) return location.replace(NEXT);
      if (me.authed) return nav(routeFromHash(), false);
      // one-device policy: setup is only offered while NO passkey exists yet
      show(me.hasCredentials ? "view-login" : "view-setup");
    }).catch(function (e) {
      show("view-login");
      showErr("#loginError", e.message);
    });
  }

  function showErr(sel, msg) {
    var el = $(sel);
    el.textContent = msg;
    el.hidden = !msg;
  }

  $("#btnLogin").addEventListener("click", function () {
    var btn = this;
    showErr("#loginError", "");
    busy(btn, true);
    api("/api/auth?action=login-options", { method: "POST", body: {} })
      .then(function (options) {
        return SimpleWebAuthnBrowser.startAuthentication({ optionsJSON: options });
      })
      .then(function (response) {
        return api("/api/auth?action=login-verify", { method: "POST", body: { response: response } });
      })
      .then(function () { if (NEXT) return location.replace(NEXT); loadClients(); })
      .catch(function (e) {
        if (e.name !== "NotAllowedError") showErr("#loginError", e.message || T("Sign-in failed", "الدخول فشل"));
      })
      .finally(function () { busy(btn, false); });
  });

  $("#btnSetup").addEventListener("click", function () {
    var btn = this;
    showErr("#setupError", "");
    busy(btn, true);
    api("/api/auth?action=register-options", { method: "POST", body: {} })
      .then(function (options) {
        return SimpleWebAuthnBrowser.startRegistration({ optionsJSON: options });
      })
      .then(function (response) {
        return api("/api/auth?action=register-verify", {
          method: "POST",
          body: { response: response, label: "admin device" },
        });
      })
      .then(function () { toast(T("Passkey registered ✓ — this device is now the only key", "مفتاح الدخول اتسجل ✓ — الجهاز ده بقى المفتاح الوحيد")); loadClients(); })
      .catch(function (e) {
        if (e.name === "InvalidStateError") showErr("#setupError", T("This device already holds the passkey — reload and sign in.", "الجهاز ده عليه مفتاح الدخول بالفعل — حدّث الصفحة وادخل."));
        else if (e.name !== "NotAllowedError") showErr("#setupError", e.message || T("Setup failed", "الإعداد فشل"));
      })
      .finally(function () { busy(btn, false); });
  });

  // signing out also forgets this device's copies of personal data: the prayer place and times, the plan page,
  // the own adhan file, the /now board view and world clocks, and the local copy of the week (2026-12-21)
  function forgetDevice() { ["time-prayer-loc", "time-prayer-times", "khatet", "week.alert.file", "now.clock", "now.board", "desk.v1"].forEach(function (k) { try { localStorage.removeItem(k); } catch (e) {} }); }
  function logout() {
    forgetDevice();
    api("/api/auth?action=logout", { method: "POST", body: {} }).then(function () { show("view-login"); });
  }
  $("#btnLogout").addEventListener("click", logout);

  /* ---------------- routes: home → clients → one client ----------------
     /admin opens on a home screen that asks where to go: Clients or Time
     (owner, 2026-10-16). #clients and #client/N keep the back button and a
     reload where they were. */

  // the joke buddy (audit #10): quiet on the admin, except one line on Home per visit — never over a client's page
  if (window.Quips) Quips.init({ who: "admin", bottom: 84, idle: false });
  function quipHome() {
    if (!window.Quips) return;
    try { if (sessionStorage.getItem("admin.quip")) return; sessionStorage.setItem("admin.quip", "1"); } catch (e) { return; }
    Quips.say("admin-home");
  }

  function routeFromHash() {
    var m = /^#client\/(\d+)$/.exec(location.hash);
    if (m) return { name: "client", id: Number(m[1]) };
    return { name: location.hash === "#clients" ? "clients" : "home" };
  }

  function hashFor(r) {
    return r.name === "client" ? "#client/" + r.id : r.name === "clients" ? "#clients" : "";
  }

  function nav(r, push, fresh) {
    if (push) {
      var url = location.pathname + hashFor(r);
      if (url !== location.pathname + location.hash) history.pushState(null, "", url);
    }
    state.route = r.name;
    if (window.Quips) { if (r.name === "home") quipHome(); else Quips.hide(); }
    if (r.name === "client") return openClient(r.id);
    state.clientId = null;
    if (!state.loaded || fresh) return loadClients();
    if (r.name === "home") renderHome();
    show(r.name === "home" ? "view-home" : "view-list");
    renderWait();
    window.scrollTo(0, 0);
  }

  window.addEventListener("popstate", function () {
    if (!$("#view-login").hidden || !$("#view-setup").hidden) return;
    nav(routeFromHash(), false, true);
  });

  $("#btnHome").addEventListener("click", function () { nav({ name: "home" }, true); });
  $("#goClients").addEventListener("click", function () { nav({ name: "clients" }, true); });

  function renderHome() {
    var now = new Date();
    var hour = Number(Meet.fmt(now, myZone(), { hour: "numeric", hourCycle: "h23" }));
    $("#homeHello").textContent = T((hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening") + ", Ahmed",
      (hour < 12 ? "صباح الخير" : hour < 18 ? "نهارك سعيد" : "مساء الخير") + " يا أحمد");
    $("#homeDate").textContent = Meet.fmt(now, myZone(), { weekday: "long", day: "numeric", month: "long" });
    var facts = ['<span class="go-home__fact">' + I18N.N(state.clients.length, "client", "clients", ["عميل واحد", "عميلين", "عملاء", "عميل"]) + "</span>"];
    var left = state.clients.reduce(function (sum, c) { return sum + Math.max(0, Number(c.totals && c.totals.available) || 0); }, 0);
    if (left > 0) facts.push('<span class="go-home__fact">' + T(esc(fmtH(left)) + " left in all", "فاضل " + esc(fmtH(left)) + " في الإجمالي") + "</span>");
    var next = state.agenda.filter(function (m) { return Meet.status(m, now) !== "past"; })[0];
    if (next) {
      facts.push('<span class="go-home__fact go-home__fact--blue">' + T("Next: ", "الجاي: ") + esc(firstName(next.client_name) || T("a meeting", "اجتماع")) + " · " +
        esc(Meet.dayLabel(new Date(next.starts_at), now, myZone()) + " " + Meet.fmtTime(new Date(next.starts_at), myZone())) + "</span>");
    }
    $("#homeClientFacts").innerHTML = facts.join("");
  }

  /* ---------------- client list ---------------- */

  /* The zone every time on this screen is printed in: the one chosen in
     settings, or wherever this device says it is. */
  function myZone() {
    var s = state.settings;
    if (s && s.timezone && s.timezone !== "auto" && Meet.isZone(s.timezone)) return s.timezone;
    return Meet.deviceZone();
  }

  function useSettings(settings) {
    state.settings = settings;
    $("#zoneNow").textContent = Meet.zoneLabel(myZone());
    // "Automatic" only means something to the reminder emails if the server
    // knows where this device is, so tell it when that changes.
    var here = Meet.deviceZone();
    if (settings && settings.detected_timezone !== here) {
      settings.detected_timezone = here;
      api("/api/sessions?resource=settings", { method: "PUT", body: { detected_timezone: here } }).catch(function () {});
    }
  }

  function firstName(name) {
    return String(name || "").trim().split(/\s+/)[0] || "";
  }

  function nextMeetingFor(clientId) {
    return state.agenda.filter(function (m) { return m.client_id === clientId; })[0] || null;
  }

  function clientCardHtml(c) {
    var t = c.totals || {};
    var chips = "";
    var next = nextMeetingFor(c.id);
    if (next) {
      var now = new Date();
      var live = Meet.status(next, now) === "live";
      var d = Meet.dayDiff(new Date(next.starts_at), now, myZone());
      var tone = live ? "live" : d === 0 ? "today" : d === 1 ? "tomorrow" : "later";
      chips += '<span class="pill pill--' + tone + '">' + (live ? '<i class="pill__dot"></i>' + T("Now", "دلوقتي") :
        esc(Meet.dayLabel(new Date(next.starts_at), now, myZone())) + ' <bdi dir="ltr">' + esc(Meet.fmtTime(new Date(next.starts_at), myZone())) + "</bdi>") + "</span>";
    }
    if (t.nextExpiry && t.nextExpiry.hours > 0) {
      var days = Math.round((new Date(t.nextExpiry.date) - new Date(todayISO())) / 86400000);
      if (days <= 7) chips += '<span class="badge badge--warn">' + T(fmtH(t.nextExpiry.hours) + " expire in " + days + "d", fmtH(t.nextExpiry.hours) + " تنتهي خلال " + days + " يوم") + "</span>";
    }
    if (t.overdraft > 0) chips += '<span class="badge badge--danger">' + T("unpaid " + fmtH(t.overdraft), "مش مدفوع " + fmtH(t.overdraft)) + "</span>";
    var where = Country.of(c);

    return '<button type="button" class="client-card" data-id="' + Number(c.id) + '">' +
      '<span class="client-card__head"><span class="client-card__pic">' + avatarHtml(c, "avatar--md") +
        (where ? '<span class="flag-sticker" title="' + esc(where.name) + '" aria-hidden="true">' + where.flag + "</span>" : "") + "</span>" +
        '<span class="client-card__id"><strong dir="auto">' + esc(c.name) + "</strong>" +
        '<span class="muted">' + ((c.phone || c.email) ? '<bdi dir="ltr">' + esc(c.phone || c.email) + "</bdi>" : esc(c.nationality || T("No contact details", "مفيش بيانات تواصل"))) + "</span></span>" +
        '<span class="client-card__hours' + (Number(t.available) > 0 ? "" : " client-card__hours--none") + '"><b>' + fmtH(t.available) + "</b><span>" + T("left", "فاضل") + "</span></span>" +
      "</span>" +
      '<span class="client-card__foot">' +
        (chips || '<span class="muted">' + (t.nextExpiry ? T("Expires " + fmtDate(t.nextExpiry.date), "ينتهي " + fmtDate(t.nextExpiry.date)) : T("No meeting scheduled", "مفيش اجتماع محدد")) + "</span>") +
        '<span class="client-card__end">' +
          (where ? '<span class="country-chip"><span aria-hidden="true">' + where.flag + "</span>" + esc(where.name) + "</span>" : "") +
          (c.transaction_type ? '<span class="client-card__type">' + esc(c.transaction_type) + "</span>" : "") +
        "</span>" +
      "</span></button>";
  }

  // `animate` is for the first drawing of a list only; see .stagger in app.css
  function renderClientGrid(animate) {
    var q = $("#clientSearch").value.trim().toLowerCase();
    $("#clientGrid").classList.toggle("stagger", animate === true);
    // archived clients (owner, 2026-12-21) only show when asked for
    // quick filters (owner, 2026-12-21): who needs something from me first
    var flagOf = function (c) { return (window.__inboxRows || []).filter(function (x) { return x.id === c.id; })[0] || {}; };
    var TESTS = {
      all: function (c) { return !c.archived_at; },
      act: function (c) { var f = flagOf(c); return !c.archived_at && (f.pending > 0 || f.unread > 0); },
      low: function (c) { var t = c.totals || {}; if (c.archived_at || !(t.purchased > 0)) return false; var e = t.nextExpiry && t.nextExpiry.hours > 0 ? (new Date(t.nextExpiry.date) - new Date(todayISO())) / 864e5 : 99; return t.available < 2 || e <= 7; },
      owe: function (c) { return !c.archived_at && (c.totals || {}).overdraft > 0; },
      arch: function (c) { return !!c.archived_at; },
    };
    var LABEL = { all: T("All", "الكل"), act: T("🔔 Waiting for you", "🔔 مستنيين ردك"), low: T("⏳ Hours running out", "⏳ ساعاتهم قربت تخلص"), owe: T("💸 Unpaid hours", "💸 عليهم ساعات"), arch: T("📦 Archived", "📦 المؤرشفين") };
    var lf = state.listFilter || "all";
    var counts = {}; Object.keys(TESTS).forEach(function (k) { counts[k] = state.clients.filter(TESTS[k]).length; });
    if (lf !== "all" && !counts[lf]) lf = state.listFilter = "all";
    $("#listFilter").innerHTML = state.clients.length < 2 && !counts.arch ? "" : Object.keys(TESTS).filter(function (k) { return k === "all" || counts[k]; }).map(function (k) {
      return '<button type="button" class="chip' + (k === "act" ? " chip--hot" : "") + '" data-lf="' + k + '" aria-pressed="' + (k === lf) + '">' + esc(LABEL[k]) + ' <span class="chip__n">' + counts[k] + "</span></button>";
    }).join("");
    var rank = function (c) { var f = flagOf(c); return (f.pending || f.unread ? 0 : (c.totals || {}).overdraft > 0 ? 1 : 2); };
    var shown = state.clients.filter(TESTS[lf]).filter(function (c) {
      if (!q) return true;
      var where = Country.of(c);
      return [c.name, c.phone, c.email, c.nationality, where ? where.name : ""].join(" ").toLowerCase().indexOf(q) !== -1;
    });
    shown = shown.slice().sort(function (a, b) { return rank(a) - rank(b); });
    $("#clientGrid").innerHTML = shown.map(clientCardHtml).join("");
    var nArch = counts.arch;
    var nAct = state.clients.length - nArch;
    $("#clientCount").textContent = nAct ? String(nAct) : "";
    $("#clientsEmpty").hidden = state.clients.length > 0;
    $("#clientsNoMatch").hidden = !(state.clients.length > 0 && shown.length === 0);
    $("#clientSearch").hidden = state.clients.length < 2;
    if (window.__paintFlags) window.__paintFlags();
  }

  /* Upcoming meetings, by when (owner, 2026-10-16: "today, this week etc
     filter"). Weeks run Monday to Sunday on your own calendar. */
  var AGENDA_LIMIT = 12;
  var AGENDA_EMPTY = {
    today: T("Nothing left today 🎉 Enjoy the free time.", "مفيش حاجة تانية النهارده 🎉 استمتع بوقتك."),
    tomorrow: T("Nothing tomorrow yet.", "مفيش حاجة بكرة لسه."),
    week: T("Nothing more this week.", "مفيش حاجة تانية الأسبوع ده."),
    next: T("Nothing booked for next week yet.", "مفيش حاجة محجوزة الأسبوع الجاي لسه."),
    month: T("Nothing more this month.", "مفيش حاجة تانية الشهر ده."),
    all: T("Nothing scheduled.", "مفيش مواعيد."),
  };

  function agendaTest(range, now) {
    var tz = myZone();
    var today = Meet.localFields(now, tz).date;
    var dow = (new Date(today + "T00:00:00Z").getUTCDay() + 6) % 7; // Monday is 0
    return function (m) {
      var d = Meet.dayDiff(new Date(m.starts_at), now, tz);
      if (range === "today") return d <= 0;
      if (range === "tomorrow") return d === 1;
      if (range === "week") return d <= 6 - dow;
      if (range === "next") return d > 6 - dow && d <= 13 - dow;
      if (range === "month") return Meet.localFields(new Date(m.starts_at), tz).date.slice(0, 7) === today.slice(0, 7);
      return true;
    };
  }

  function meetingTitle(m, name) {
    return (m.topic ? m.topic + " · " : T("Meeting · ", "اجتماع · ")) + name;
  }

  function googleButton(m, name) {
    return '<a class="btn btn--ghost btn--sm" data-sound="open" target="_blank" rel="noopener" title="' + T("Add this one meeting to Google Calendar", "ضيف الاجتماع ده بس لتقويم Google") + '" href="' +
      esc(Meet.googleUrl(m, meetingTitle(m, name), T("With " + name + ".", "مع " + name + "."))) + '">📅 Google</a>';
  }

  function renderAgenda(animate) {
    var now = new Date();
    var byId = {};
    $("#agendaList").classList.toggle("stagger", animate === true);
    state.clients.forEach(function (c) { byId[c.id] = c; });
    $("#agendaFilter").querySelectorAll(".chip").forEach(function (b) {
      var r = b.getAttribute("data-range");
      var n = state.agenda.filter(agendaTest(r, now)).length;
      b.querySelector(".chip__n").textContent = n ? String(n) : "";
      b.setAttribute("aria-pressed", String(r === state.agendaRange));
    });
    var all = state.agenda.filter(agendaTest(state.agendaRange, now));
    var list = state.agendaAll ? all : all.slice(0, AGENDA_LIMIT);
    $("#agenda").hidden = state.agenda.length === 0;
    $("#agendaEmpty").hidden = all.length > 0;
    $("#agendaEmpty").textContent = AGENDA_EMPTY[state.agendaRange] || "";
    $("#agendaMore").hidden = all.length <= list.length;
    $("#agendaMore").textContent = T("Show all " + all.length, "اعرض الكل (" + all.length + ")");
    $("#agendaZone").textContent = T("Times in ", "المواعيد بتوقيت ") + Meet.zoneLabel(myZone());
    $("#agendaList").innerHTML = list.map(function (m) {
      var c = byId[m.client_id] || { name: m.client_name, photo: m.client_photo, gender: m.client_gender };
      return Meet.cardHtml(m, now, {
        tz: myZone(),
        otherTz: m.timezone,
        otherName: firstName(c.name),
        who: { name: c.name, avatarHtml: avatarHtml(c, "avatar--sm") },
        lectureBase: "/api/pdf?meeting=",
        noLinkText: T("No link yet", "مفيش لينك لسه"),
        actions: function (mm, st) {
          if (st === "past") return "";
          return googleButton(mm, c.name) +
            '<button type="button" class="btn btn--ghost btn--sm" data-act="reschedule">' + T("↻ Reschedule", "↻ تغيير الميعاد") + '</button>' +
            '<button type="button" class="btn btn--danger btn--sm" data-act="cancel">' + T("✕ Cancel", "✕ إلغاء") + '</button>';
        },
      });
    }).join("");
  }

  $("#agendaFilter").addEventListener("click", function (ev) {
    var b = ev.target.closest(".chip");
    if (!b) return;
    state.agendaRange = b.getAttribute("data-range");
    state.agendaAll = false;
    renderAgenda(true);
  });
  $("#agendaMore").addEventListener("click", function () { state.agendaAll = true; renderAgenda(); });

  $("#agendaList").addEventListener("click", function (ev) {
    var btn = ev.target.closest("[data-act]");
    if (!btn) return;
    var id = Number(btn.closest(".meet").getAttribute("data-id"));
    var m = state.agenda.filter(function (x) { return x.id === id; })[0];
    if (!m) return;
    var act = btn.getAttribute("data-act");
    if (act === "open") return openClient(m.client_id);
    if (act === "reschedule") {
      // the meeting form lives on the client's page: go there, open it on "when"
      return openClient(m.client_id).then(function () {
        var mm = meetingById(m.id);
        if (mm) openMeetingForm(mm, true);
      });
    }
    if (act === "cancel") {
      cancelMeeting(m, state.agenda, function (gone) {
        state.agenda = state.agenda.filter(function (x) { return gone.indexOf(x.id) === -1; });
        renderAgenda();
        renderClientGrid();
        renderHome();
      });
    }
  });

  /* Cancelling: one meeting, or it and the rest of its series. `pool` is the
     list the meeting came from, to count what follows it. */
  function cancelMeeting(m, pool, done) {
    var rest = m.series_id ? pool.filter(function (x) {
      return x.series_id === m.series_id && new Date(x.starts_at) > new Date(m.starts_at);
    }) : [];
    var when = Meet.dayLabel(new Date(m.starts_at), new Date(), myZone()) + " " + Meet.fmtTime(new Date(m.starts_at), myZone());
    var choice = rest.length
      ? ask(T("Cancel " + when + "?", "تلغي " + when + "؟"), T("It is part of a repeating series. The client will no longer see what you cancel, and it leaves your calendar on its next refresh.", "ده جزء من سلسلة متكررة. العميل مش هيشوف اللي تلغيه، وهيتشال من التقويم بتاعك في التحديث الجاي."), [
          { value: "one", label: T("Only this one", "ده بس"), cls: "btn--danger" },
          { value: "following", label: T("This and the " + rest.length + " after it", "ده والـ " + rest.length + " اللي بعده"), cls: "btn--danger" },
          { value: "cancel", label: T("Keep them", "سيبهم") },
        ])
      : ask(T("Cancel " + when + "?", "تلغي " + when + "؟"), T("The client will no longer see it, and it leaves your calendar on its next refresh.", "العميل مش هيشوفه تاني، وهيتشال من التقويم بتاعك في التحديث الجاي."), [
          { value: "one", label: T("Yes, cancel it", "أيوه، الغيه"), cls: "btn--danger" },
          { value: "cancel", label: T("Keep it", "سيبه") },
        ]);
    return choice.then(function (scope) {
      if (!scope) return;
      return api("/api/sessions?resource=meetings&id=" + m.id + (scope === "following" ? "&scope=following" : ""), { method: "DELETE" })
        .then(function (r) {
          var gone = r.deleted || [m.id];
          done(gone);
          toast(gone.length > 1 ? T(gone.length + " meetings cancelled", "اتلغى " + gone.length + " اجتماعات") : T("Meeting cancelled", "الاجتماع اتلغى"));
        });
    }).catch(function (e) { toast(e.message, true); });
  }

  $("#clientGrid").addEventListener("click", function (ev) {
    var card = ev.target.closest(".client-card");
    if (card) openClient(Number(card.getAttribute("data-id")));
  });

  $("#clientSearch").addEventListener("input", function () { renderClientGrid(); });

  function loadClients(quiet) {
    if (!quiet) show("view-loading");
    return api("/api/clients").then(function (data) {
      state.clients = data.clients;
      state.agenda = data.meetings || [];
      useSettings(data.settings);
      state.loaded = true;
      renderAgenda(true);
      renderClientGrid(true);
      renderHome();
      show(state.route === "home" ? "view-home" : "view-list");
      if (state.route === "home") quipHome();
      aportal.inbox(); aportal.packs(); aportal.reqHome();
      wait.load();
    }).catch(function (e) { toast(e.message, true); show(state.route === "home" ? "view-home" : "view-list"); });
  }

  /* ---------------- settings: my time zone, usual link, reminder address ---------------- */

  function openSettings(open) {
    var card = $("#settingsCard");
    if (!open) { if (card.open) card.close(); return; }
    if (!card.open) card.showModal();
    var s = state.settings || {};
    var form = $("#settingsForm");
    var here = Meet.deviceZone();
    Meet.fillZoneSelect(form.elements.timezone, s.timezone || "auto", [here], {
      value: "auto",
      label: T("Automatic, from this device's location (" + Meet.city(here) + ", " + Meet.offsetLabel(here) + ")",
        "تلقائي، من مكان الجهاز ده (" + Meet.city(here) + "، " + Meet.offsetLabel(here) + ")"),
    });
    form.elements.default_link.value = s.default_link || "";
    form.elements.notify_email.value = s.notify_email || "";
    form.elements.notify_email.placeholder = s.notify_email_effective || "";
    // nothing about email is shown while reminder emails are switched off
    $("#notifyField").hidden = !s.reminders_enabled;
    var note = $("#mailStatus");
    note.hidden = !s.reminders_enabled;
    note.className = "span2 form__note " + (s.mail_configured ? "form__note--ok" : "form__note--warn");
    note.textContent = s.mail_configured
      ? T("Reminder emails are on: you and the client each get one a day before and one 2 hours before.", "إيميلات التذكير شغالة: إنت والعميل كل واحد بيوصله إيميل قبلها بيوم وإيميل قبلها بساعتين.")
      : T("Reminder emails are not being sent yet. No email service key is set on the server (BREVO_API_KEY or RESEND_API_KEY in Vercel). Meetings still show on the client's page.", "إيميلات التذكير لسه مش بتتبعت. مفيش مفتاح خدمة إيميل على السيرفر (BREVO_API_KEY أو RESEND_API_KEY في Vercel). الاجتماعات لسه بتظهر في صفحة العميل.");
  }

  $("#btnCloseSettings").addEventListener("click", function () { openSettings(false); });
  $("#settingsCard").addEventListener("click", function (ev) { if (ev.target === this) openSettings(false); });

  $("#settingsForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var form = this;
    var btn = form.querySelector("button[type=submit]");
    busy(btn, true);
    api("/api/sessions?resource=settings", {
      method: "PUT",
      body: {
        timezone: form.elements.timezone.value,
        default_link: form.elements.default_link.value.trim(),
        notify_email: form.elements.notify_email.value.trim(),
        detected_timezone: Meet.deviceZone(),
      },
    })
      .then(function (r) {
        useSettings(r.settings);
        renderAgenda();
        renderClientGrid();
        openSettings(false);
        toast(T("Settings saved ✓", "الإعدادات اتحفظت ✓"));
      })
      .catch(function (e) { toast(e.message, true); })
      .finally(function () { busy(btn, false); });
  });

  $("#addClientForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var form = this;
    var btn = form.querySelector("button[type=submit]");
    var b = formData(form);
    var file = form.elements.photo.files[0];
    busy(btn, true);
    (file ? squarePhoto(file, 320, 0.82) : Promise.resolve(null))
      .then(function (photo) {
        if (photo) b.photo = photo;
        return api("/api/clients", { method: "POST", body: b });
      })
      .then(function () { form.reset(); addClientCard(false); toast(T("Client added ✓", "العميل اتضاف ✓")); state.route = "clients"; return loadClients(); })
      .catch(function (e) { toast(e.message, true); })
      .finally(function () { busy(btn, false); });
  });

  /* ---------------- client detail ---------------- */

  $("#btnBack").addEventListener("click", function () { nav({ name: "clients" }, true, true); });

  // ＋ Client (audit #8): a small button by the search opens the add-client wizard, from its first question every time
  function addClientCard(open) {
    var card = $("#addClientCard");
    card.hidden = !open;
    $("#btnAddClient").setAttribute("aria-expanded", String(open));
    if (!open) return;
    Go.wizard.restart($("#addClientForm")); Go.play("open");
    card.scrollIntoView({ behavior: reduced() ? "auto" : "smooth", block: "start" });
    var i = card.querySelector("input[name=name]"); if (i) setTimeout(function () { try { i.focus({ preventScroll: true }); } catch (e) {} }, 80);
  }
  $("#btnAddClient").addEventListener("click", function () { addClientCard($("#addClientCard").hidden); });
  $("#btnCloseAddClient").addEventListener("click", function () { addClientCard(false); });
  function reduced() { return !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches); }

  function openClient(id) {
    // Reading the same client again after a save is a refresh, not a new page:
    // the loading screen stays away and the page keeps its place, so saving a
    // photo on a phone no longer throws you back to the top (owner, 2026-10-16).
    var refresh = state.clientId === id && state.detail && !$("#view-client").hidden;
    // hold on to the card nearest the top of the screen, and where on the screen
    // it sits: cards change height as forms reopen, so a raw offset is not enough
    var anchor = refresh ? keepPlace() : null;
    if (state.clientId !== id) {
      state.chartFrom = null;
      state.chartTo = null;
      chartRangeCtl.reset();
    }
    state.clientId = id;
    state.route = "client";
    var url = location.pathname + "#client/" + id;
    if (location.pathname + location.hash !== url) history.pushState(null, "", url);
    if (!refresh) show("view-loading");
    if (window.Quips) Quips.hide();
    loadLogged();
    return api("/api/clients?id=" + id).then(function (data) {
      state.detail = data;
      if (data.settings) useSettings(data.settings);
      renderClient(data);
      renderMeetings(!refresh);
      show("view-client");
      renderChart(data.timeline);
      renderWait();
      if (anchor) anchor();
    }).catch(function (e) { toast(e.message, true); nav({ name: "clients" }, true, true); });
  }

  /* ✓ which past lessons already have a record (audit #1): the server marks them "logged" for the last 31 days */
  function loadLogged() {
    var d = new Date(Date.now() - 31 * 864e5);
    var from = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    return api("/api/sessions?resource=meetings&from=" + from).then(function (r) {
      var map = {};
      (r.meetings || []).forEach(function (m) { if (m.past) map[m.id] = !!m.logged; });
      state.logged = map; state.loggedFrom = from;
      if (state.route === "client" && state.detail) renderMeetings();
    }).catch(function () {});
  }

  /* Returns a function that puts the page back where it was, measured against
     the card nearest the top of the screen rather than the page's own offset. */
  function keepPlace() {
    var top = null, best = Infinity;
    // only the cards: the tiles are built again on every render, so they are gone
    // by the time we measure, and a vanished anchor tells us nothing
    document.querySelectorAll("#view-client .card").forEach(function (el) {
      var r = el.getBoundingClientRect();
      var d = Math.abs(r.top);
      if (r.height && d < best) { best = d; top = el; }
    });
    if (!top) return null;
    var was = top.getBoundingClientRect().top;
    var scroll = window.scrollY;
    return function () {
      var put = function () {
        // after the new layout, move by however far that card has shifted
        var move = top.isConnected ? top.getBoundingClientRect().top - was : 0;
        var to = Math.max(0, (top.isConnected ? window.scrollY : scroll) + move);
        if (Math.abs(to - window.scrollY) > 1) window.scrollTo(0, to);
      };
      put();
      // a phone scrolls the file input back into view once its picker closes,
      // and the new picture lands a frame later: hold the place through both
      requestAnimationFrame(put);
      setTimeout(put, 120);
      setTimeout(put, 400);
    };
  }

  /* ✎ edit a purchase (owner, 2026-12-02): hours, what was paid, the day it was bought, the day it expires */
  function editPackage(p) {
    var dlg = document.getElementById("pkgDialog");
    if (!dlg) { dlg = document.createElement("dialog"); dlg.id = "pkgDialog"; dlg.className = "dialog pkgdlg"; document.body.appendChild(dlg); }
    var d10 = function (v) { return String(v || "").slice(0, 10); };
    var addM = function (iso, n) { var d = new Date(iso + "T12:00:00"); d.setMonth(d.getMonth() + n); return d.toISOString().slice(0, 10); };
    dlg.innerHTML =
      '<form method="dialog" class="form pkgdlg__f"><h2>✎ ' + esc(T("Edit purchase", "عدّل الشراء")) + "</h2>" +
      '<div class="pkgdlg__grid">' +
      '<label><span>' + esc(T("Hours", "الساعات")) + '</span><input name="hours" type="number" min="0.25" step="0.25" required value="' + esc(Number(p.hours)) + '" /></label>' +
      '<label><span>' + esc(T("Paid", "المدفوع")) + '</span><input name="amount_paid" type="number" min="0" step="any" value="' + esc(p.amount_paid == null ? "" : Number(p.amount_paid)) + '" /></label>' +
      '<label><span>' + esc(T("Currency", "العملة")) + '</span><input name="currency" maxlength="8" value="' + esc(p.currency || "") + '" /></label>' +
      '<label><span>' + esc(T("Bought", "اتشترى")) + '</span><input name="purchased_at" type="date" required value="' + esc(d10(p.purchased_at)) + '" /></label>' +
      '<label><span>' + esc(T("Expires", "ينتهي")) + '</span><input name="expires_at" type="date" required value="' + esc(d10(p.expires_at)) + '" /></label>' +
      '<label class="span2"><span>' + esc(T("Note", "ملاحظة")) + '</span><input name="note" maxlength="500" value="' + esc(p.note || "") + '" /></label></div>' +
      '<div class="pkgdlg__quick"><span class="muted">' + esc(T("Expires after:", "ينتهي بعد:")) + "</span>" + [1, 2, 3, 6].map(function (n) {
        return '<button type="button" class="chip" data-pkm="' + n + '">' + esc(T(n + " month" + (n > 1 ? "s" : ""), n === 1 ? "شهر" : n === 2 ? "شهرين" : n + " شهور")) + "</button>"; }).join("") + "</div>" +
      '<div class="dialog__actions"><button type="button" class="btn btn--ghost" value="cancel">' + esc(T("Cancel", "إلغاء")) + '</button><button type="submit" class="btn btn--primary" value="save">' + esc(T("Save ✓", "احفظ ✓")) + "</button></div></form>";
    var f = dlg.querySelector("form");
    dlg.onclick = function (ev) {
      var q = ev.target.closest("[data-pkm]");
      if (q) f.elements.expires_at.value = addM(f.elements.purchased_at.value, Number(q.getAttribute("data-pkm")));
      if (ev.target.closest('[value="cancel"]') || ev.target === dlg) dlg.close();
    };
    f.onsubmit = function (ev) {
      ev.preventDefault();
      var btn = f.querySelector('[type="submit"]'), e = f.elements;
      busy(btn, true);
      api("/api/packages?id=" + p.id, { method: "PATCH", body: { hours: e.hours.value, amount_paid: e.amount_paid.value, currency: e.currency.value, purchased_at: e.purchased_at.value, expires_at: e.expires_at.value, note: e.note.value } })
        .then(function (r) { dlg.close(); toast(T("Purchase updated ✓", "الشراء اتعدّل ✓")); askFloosy(r && r.floosy); return openClient(state.clientId, true); })
        .catch(function (err) { toast(err.message, true); busy(btn, false); });
    };
    dlg.showModal();
  }

  /* ✕ a purchase: if lessons lose their cover, say how many hours first (audit #35); then a moment for Undo (#25) */
  function deletePackage(p, tr) {
    var data = state.detail, gap = unpaidIfGone(p, data && data.totals);
    var go = function () {
      later({
        msg: T(fmtH(p.hours) + " purchase deleted", "شراء " + fmtH(p.hours) + " اتمسح") + (gap ? " · " + T(fmtH(gap) + " of lessons now unpaid", fmtH(gap) + " حصص بقت مش مدفوعة") : ""),
        apply: function () { tr.hidden = true; },
        revert: function () { tr.hidden = false; },
        commit: function () { return api("/api/packages?id=" + p.id, { method: "DELETE", keepalive: true }); },
        done: function (r) {
          if (state.route === "client" && state.clientId === p.client_id) openClient(state.clientId);
          askFloosy(r && r.floosy);
        },
      });
    };
    if (!gap) return go();
    askYes(T("Delete this " + fmtH(p.hours) + " purchase?", "تمسح شراء الـ" + fmtH(p.hours) + "؟"),
      T("About " + fmtH(gap) + " of lessons will become unpaid — they show as owed until they buy again.", "حوالي " + fmtH(gap) + " حصص هتبقى مش مدفوعة — هتظهر عليه لحد ما يشتري تاني."),
      T("Delete it", "امسحه"), T("Keep it", "سيبه"), true).then(function (yes) { if (yes) go(); });
  }

  /* 💰 nothing goes into Floosy by itself (owner, 2026-12-21): after a purchase is added, changed or deleted, ask.
     s = the { id, status } the packages API answers with; no answer leaves it in "Waiting for you". */
  function askFloosy(s) {
    if (!s || s.status !== "pending" || !s.id) { if (s && s.status === "approved") toast(T("Added to Floosy ✓", "اتضاف لفلوسي ✓")); return; }
    api("/api/ideas?suggest=list&kind=floosy").then(function (r) {
      var x = (r.suggestions || []).filter(function (y) { return y.id === s.id; })[0];
      if (!x) return;
      var q = suggestText(x);
      ask(q.title, q.text, [{ value: "yes", label: q.yes, cls: x.kind === "floosy_remove" ? "btn--danger" : "btn--primary" }, { value: "no", label: q.no }]).then(function (v) {
        if (v === "yes" || v === "no") decideSuggestion(x, v === "yes");
      });
    }).catch(function () {});
  }

  /* money in, per currency: "1,500 AED + 200 GBP" */
  function paidByCurrency(packages) {
    var tot = {};
    (packages || []).forEach(function (p) {
      if (p.amount_paid == null || !(Number(p.amount_paid) > 0)) return;
      var cur = String(p.currency || "").trim().toUpperCase() || "AED";
      tot[cur] = (tot[cur] || 0) + Number(p.amount_paid);
    });
    return Object.keys(tot).sort(function (a, b) { return tot[b] - tot[a]; }).map(function (c) { return { cur: c, n: tot[c] }; });
  }
  function money(n, cur) { return Number(n).toLocaleString("en-US", { maximumFractionDigits: 2 }) + " " + cur; }

  /* the one-line balance (audit #19), in the words and numbers the client sees on their page:
     "5.5h free · 2h booked ahead · expires 11 Feb · 1,500 AED paid" */
  function balanceLine(data) {
    var t = data.totals || {}, parts = [];
    var free = t.free_h != null ? Number(t.free_h) : Math.max(0, Number(t.available) || 0);
    parts.push('<b class="bl__free' + (free > 0 ? "" : " is-none") + '">' + esc(T(fmtH(free) + " free", fmtH(free) + " فاضيين")) + "</b>");
    if (Number(t.booked_ahead_h) > 0) parts.push("<span>" + esc(T(fmtH(t.booked_ahead_h) + " booked ahead", fmtH(t.booked_ahead_h) + " محجوزين قدام")) + "</span>");
    if (Number(t.waiting_h) > 0) parts.push("<span>" + esc(T(fmtH(t.waiting_h) + " asked for", fmtH(t.waiting_h) + " طلبها")) + "</span>");
    if (Number(t.overdraft) > 0) parts.push('<span class="bl__bad">' + esc(T(fmtH(t.overdraft) + " unpaid", fmtH(t.overdraft) + " مش مدفوعين")) + "</span>");
    if (t.nextExpiry && t.nextExpiry.hours > 0) parts.push("<span>" + esc(T("expires ", "تنتهي ") + fmtDate(t.nextExpiry.date).replace(/ \d{4}$/, "")) + "</span>");
    var paid = paidByCurrency(data.packages);
    if (paid.length) parts.push('<span class="bl__paid"><bdi>' + esc(paid.map(function (x) { return money(x.n, x.cur); }).join(" + ")) + "</bdi> " + esc(T("paid", "مدفوعين")) + "</span>");
    return parts.join('<i class="bl__dot" aria-hidden="true">·</i>');
  }

  /* about how many lesson hours lose their cover if this purchase goes (audit #35) */
  function unpaidIfGone(p, t) {
    t = t || {};
    var expired = String(p.expires_at).slice(0, 10) < todayISO();
    var lost = expired ? Number(p.hours) - Math.max(0, Number(t.expired) || 0) : Number(p.hours) - Math.max(0, Number(t.available) || 0);
    return Math.max(0, Math.round(lost * 4) / 4);
  }

  function renderClient(data) {
    var c = data.client, t = data.totals;
    $("#btnRevokeShare").hidden = !c.share_token;
    $("#btnShare").hidden = !!c.archived_at;
    $("#btnPreviewClient").hidden = !c.share_token;
    $("#btnArchiveClient").querySelector(".more__txt").textContent = c.archived_at ? T("Bring back", "رجّعه") : T("Archive", "أرشفة");
    $("#btnArchiveClient").firstElementChild.textContent = c.archived_at ? "↩" : "📦";
    $("#cAvatar").outerHTML = avatarHtml(c, "avatar--lg").replace('class="', 'id="cAvatar" class="');
    $("#btnPhoto").title = c.photo ? T("Change photo", "غيّر الصورة") : T("Upload a photo", "ارفع صورة");
    $("#btnPhoto").setAttribute("aria-label", $("#btnPhoto").title);
    $("#btnRemovePhoto").hidden = !c.photo;
    $("#cName").innerHTML = "<bdi>" + esc(c.name) + "</bdi>";   // an Arabic name in an English header keeps its own order, aligned with the page
    $("#cBalance").innerHTML = balanceLine(data);
    // the country from the phone's code leads; a nationality saying something else still shows
    var where = Country.of(c);
    var said = Country.fromName(c.nationality);
    var chips = [[where ? where.flag : "", where ? where.name : "", 0], ["📞", c.phone, 1], ["✉️", c.email, 1],
      [said ? said.flag : "🌍", c.nationality && (!where || !said || said.iso !== where.iso) ? c.nationality : "", 0],
      ["💳", c.transaction_type, 0], ["📝", c.notes, 0]]
      .filter(function (x) { return x[1]; })
      .map(function (x, i) { return '<span class="client-chip' + (i === 0 && where ? " client-chip--country" : "") + '"><span aria-hidden="true">' + x[0] + "</span>" + (x[2] ? '<bdi dir="ltr">' + esc(x[1]) + "</bdi>" : esc(x[1])) + "</span>"; });
    $("#cMeta").innerHTML = chips.join("") || '<span class="client-chip client-chip--empty">' + T("No contact details yet", "مفيش بيانات تواصل لسه") + '</span>';
    $("#editClientForm").hidden = true;
    // a new client opens on what needs me: their messages if something waits, else their lessons
    if (state.tabFor !== c.id) {
      state.tabFor = c.id;
      $("#clientInfo").open = false;
      var fq = window.__paintQuick ? window.__paintQuick() || {} : {};
      clientTab(fq.pending ? "portal" : "lessons");
      foldForms();
    } else if (window.__paintQuick) window.__paintQuick();
    state.editingMeetingId = null;
    $("#meetingForm").hidden = true;
    $("#linkAllForm").hidden = true;

    // the four numbers, in the Hours tab (audit #19): the line on top already says what matters
    var tiles = [
      { label: T("Free to book", "فاضي للحجز"), value: fmtH(t.free_h != null ? t.free_h : t.available), cls: "tile--accent", sub: t.nextExpiry ? T(fmtH(t.nextExpiry.hours) + " expire " + fmtDate(t.nextExpiry.date), fmtH(t.nextExpiry.hours) + " تنتهي " + fmtDate(t.nextExpiry.date)) : "" },
      { label: T("Bought", "اتشترى"), value: fmtH(t.purchased), sub: "" },
      { label: T("Used", "اتستخدم"), value: fmtH(t.used), sub: I18N.N(data.sessions.length, "lesson", "lessons", ["حصة واحدة", "حصتين", "حصص", "حصة"]) },
      { label: T("Expired", "انتهى"), value: fmtH(t.expired), cls: t.expired > 0 ? "tile--warn" : "", sub: "" },
    ];
    if (t.overdraft > 0) tiles.push({ label: T("Unpaid hours", "ساعات مش مدفوعة"), value: fmtH(t.overdraft), cls: "tile--danger", sub: T("lessons beyond what they paid", "حصص فوق اللي دفعه") });
    // total paid, grouped by currency (admin-only — never sent to the share page)
    var paid = paidByCurrency(data.packages);
    if (paid.length) {
      tiles.push({ label: T("Total paid", "إجمالي المدفوع"), value: money(paid[0].n, paid[0].cur), cls: "tile--good",
        sub: paid.slice(1).map(function (x) { return "+ " + money(x.n, x.cur); }).join("  ·  ") });
    }
    $("#tiles").innerHTML = tiles.map(function (x) {
      return '<div class="tile ' + (x.cls || "") + '"><div class="tile__label">' + esc(x.label) +
        '</div><div class="tile__value">' + esc(x.value) + "</div>" +
        (x.sub ? '<div class="tile__sub">' + esc(x.sub) + "</div>" : "") + "</div>";
    }).join("");
    if (window.Motion && state.countedFor !== c.id) { state.countedFor = c.id; document.querySelectorAll("#tiles .tile__value").forEach(function (v) { Motion.countUp(v, 800); }); }

    // purchases
    var pt = $("#packagesTable tbody");
    pt.innerHTML = "";
    data.packages.forEach(function (p) {
      var expired = String(p.expires_at).slice(0, 10) < todayISO();
      var paidTxt = p.amount_paid != null ? '<bdi dir="ltr">' + esc(Number(p.amount_paid).toLocaleString("en-US") + " " + (p.currency || "")) + "</bdi>" : "—";
      if (p.has_proof) paidTxt += ' <a href="/api/pdf?proof=' + p.id + '" target="_blank" rel="noopener" title="' + T("Payment proof", "إثبات الدفع") + '">📷</a>';
      var tr = document.createElement("tr");
      tr.setAttribute("data-pkg", p.id);
      tr.innerHTML =
        '<td data-label="' + T("Bought", "اتشترى") + '">' + fmtDate(p.purchased_at) + (p.note ? '<div class="muted row-note">' + esc(p.note) + "</div>" : "") + "</td>" +
        '<td class="num" data-label="' + T("Hours", "الساعات") + '"><strong>' + fmtH(p.hours) + "</strong></td>" +
        '<td class="num muted" data-label="' + T("Paid", "المدفوع") + '">' + paidTxt + "</td>" +
        '<td class="muted" data-label="' + T("Expires", "ينتهي") + '">' + fmtDate(p.expires_at) + (expired ? ' <span class="badge badge--warn">' + T("expired", "منتهي") + '</span>' : "") + "</td>" +
        '<td class="row-act"><button type="button" class="iconbtn iconbtn--edit" title="' + T("Edit purchase", "عدّل الشراء") + '" aria-label="' + T("Edit purchase", "عدّل الشراء") + '">✎</button>' +
        '<button type="button" class="iconbtn iconbtn--del" title="' + T("Delete purchase", "مسح الشراء") + '" aria-label="' + T("Delete purchase", "مسح الشراء") + '">✕</button></td>';
      tr.querySelector(".iconbtn--edit").addEventListener("click", function () { editPackage(p); });
      tr.querySelector(".iconbtn--del").addEventListener("click", function () { deletePackage(p, tr); });
      pt.appendChild(tr);
    });
    $("#packagesTable").hidden = !data.packages.length;

    // lessons recorded
    var st = $("#sessionsTable tbody");
    st.innerHTML = "";
    data.sessions.forEach(function (s) {
      var tr = document.createElement("tr");
      tr.innerHTML =
        '<td data-label="' + T("Date", "التاريخ") + '">' + fmtDate(s.session_date) + "</td>" +
        '<td class="num" data-label="' + T("Hours", "الساعات") + '"><strong>' + fmtH(s.hours) + "</strong></td>" +
        '<td class="row-wide" data-label="' + T("Topic", "الموضوع") + '">' + esc(s.topic || "—") + "</td>" +
        '<td class="row-file">' + (s.has_pdf ? fileChip(s) : "") + "</td>" +
        '<td class="num row-act">' +
          '<button type="button" class="iconbtn iconbtn--edit" title="' + T("Edit lesson", "عدّل الحصة") + '" aria-label="' + T("Edit lesson", "عدّل الحصة") + '">✎</button>' +
          '<button type="button" class="iconbtn iconbtn--del" title="' + T("Delete lesson", "امسح الحصة") + '" aria-label="' + T("Delete lesson", "امسح الحصة") + '">✕</button></td>';
      tr.querySelector(".iconbtn--edit").addEventListener("click", function () { startEditSession(s); });
      var chip = tr.querySelector("[data-file]");
      if (chip) chip.addEventListener("click", function () {
        chip.classList.add("is-busy");
        Files.open("/api/pdf?id=" + s.id, { size: s.file_size, name: s.pdf_name, type: s.file_type })
          .catch(function (e) { toast(e.message, true); })
          .then(function () { chip.classList.remove("is-busy"); });
      });
      // ↩ deleting a record waits a moment for Undo (audit #25)
      tr.querySelector(".iconbtn--del").addEventListener("click", function () {
        later({
          msg: T("Lesson record deleted · " + fmtDate(s.session_date), "سجل الحصة اتمسح · " + fmtDate(s.session_date)),
          apply: function () { tr.hidden = true; },
          revert: function () { tr.hidden = false; },
          commit: function () { return api("/api/sessions?id=" + s.id, { method: "DELETE", keepalive: true }); },
          done: function () { if (state.clientId === data.client.id && state.route === "client") openClient(state.clientId); },
        });
      });
      st.appendChild(tr);
    });
    $("#sessionsTable").hidden = !data.sessions.length;

    // default form dates + leave edit mode
    stopEditSession();
    if ($("#addPackageForm").hidden) addHoursDefaults(data);
    $("#addSessionForm").elements.session_date.value = todayISO();
    Go.wizard.restart($("#addSessionForm"));
    exam.load(data);
    aportal.load(data);
  }

  // a session's minutes or slides: an icon for the kind, its name and size
  function fileChip(s) {
    var k = Files.kind(s.pdf_name);
    return '<button type="button" class="file-chip file-chip--' + k.tone + '" data-file="' + Number(s.id) + '" title="' + esc(T("Open " + (s.pdf_name || "the file"), "افتح " + (s.pdf_name || "الملف"))) + '">' +
      '<span class="file-chip__icon" aria-hidden="true">' + k.glyph + "</span>" +
      '<span class="file-chip__text"><b>' + esc(s.pdf_name || T("File", "ملف")) + "</b><small>" + esc(k.label + (s.file_size ? " · " + Files.size(s.file_size) : "")) + "</small></span></button>";
  }

  function startEditSession(s) {
    state.editingSessionId = s.id;
    var form = $("#addSessionForm");
    form.elements.session_date.value = String(s.session_date).slice(0, 10);
    form.elements.hours.value = Number(s.hours);
    form.elements.topic.value = s.topic || "";
    form.elements.pdf.value = "";
    // the drop box says which file is there now; a new one replaces it
    form.elements.pdf.setAttribute("data-current", s.has_pdf ? (s.pdf_name || T("a file", "ملف")) : "");
    Go.sync(form);
    $("#btnSessionSubmit").textContent = T("Update session", "حدّث الجلسة");
    Go.wizard.review(form);
    clientTab("lessons"); unfold("addSessionForm");
  }

  function stopEditSession() {
    state.editingSessionId = null;
    state.recordMeetingId = null;
    var form = $("#addSessionForm");
    form.reset();
    form.elements.session_date.value = todayISO();
    form.elements.pdf.setAttribute("data-current", "");
    $("#btnSessionSubmit").textContent = T("Record session", "سجّل الجلسة");
  }

  $("#btnCancelEdit").addEventListener("click", function () { stopEditSession(); foldForms(); });

  /* ➕ add hours, one screen (audit #23): the hours and the currency start from their last purchase */
  function addHoursDefaults(data) {
    var f = $("#addPackageForm"), last = ((data || state.detail || {}).packages || [])[0];
    f.reset();
    f.elements.purchased_at.value = todayISO();
    f.elements.hours.value = last && Number(last.hours) > 0 ? Number(last.hours) : "";
    var cur = String((last && last.currency) || "AED").trim().toUpperCase() || "AED", sel = f.elements.currency;
    if (!Array.prototype.some.call(sel.options, function (o) { return o.value === cur; })) sel.insertAdjacentHTML("beforeend", "<option>" + esc(cur) + "</option>");
    sel.value = cur;
    f.querySelector(".addh__more").open = false;
    if (window.Go && Go.sync) Go.sync(f);
  }

  /* ---------------- meetings: what is scheduled, as opposed to what happened ---------------- */

  /* 📅 every client meeting in Google Calendar (owner, 2026-12-02). They go into the "My day" calendar the
     Time page made; after any change here the whole list is put in step (only what changed is sent). */
  var gsync = (function () {
    var btn = $("#btnGsync"), st = null, timer = null, running = false, retries = 0;
    function label(txt, cls) { btn.hidden = false; btn.textContent = txt; btn.className = "btn btn--ghost btn--sm gsync" + (cls ? " gsync--" + cls : ""); }
    function check() {
      return fetch("/api/ideas?gcal=status", { credentials: "same-origin" }).then(function (r) { return r.json(); }).then(function (d) {
        st = d;
        if (!d.configured) { btn.hidden = true; return; }
        if (!d.connected) label("📅 " + T("Connect Google Calendar", "اربط Google Calendar"), "off");
        else label("📅 " + T("Google: on", "Google: شغّال"), "on");
      }).catch(function () { btn.hidden = true; });
    }
    function run(loud) {
      if (!st || !st.connected || running) return Promise.resolve();
      running = true; label("📅 " + T("Syncing…", "بيزامن…"), "busy");
      return fetch("/api/ideas?gcal=meetings", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tz: myZone() }) })
        .then(function (r) { return r.json().then(function (d) { if (!r.ok) throw new Error(d.error || "Sync failed"); return d; }); })
        .then(function (d) {
          label("📅 " + T("Google ✓ " + d.total, "Google ✓ " + d.total), "on");
          btn.title = T(d.total + " meetings in Google Calendar · " + d.made + " added, " + d.changed + " changed, " + d.removed + " removed", d.total + " اجتماع في Google Calendar · " + d.made + " اتضاف، " + d.changed + " اتعدّل، " + d.removed + " اتشال");
          if (d.meetFailed && retries < 3) { retries++; setTimeout(function () { run(false); }, 20000); }
          else if (!d.meetFailed) retries = 0;
          if (d.meetFailed && !d.meet && (loud || retries === 1)) toast("🎥 " + T(d.meetWhy || "Google has not made the Meet link yet", "جوجل لسه ما عملش لينك Google Meet، هحاول تاني بعد شوية"), !!/could not/.test(d.meetWhy || ""));
          if (d.meet) {
            toast("🎥 " + T(d.meet + " Google Meet link" + (d.meet === 1 ? "" : "s") + " made ✓", "اتعمل " + d.meet + " لينك Google Meet ✓"));
            if (state.route === "client" && state.clientId) openClient(state.clientId); else loadClients();
          }
          if (loud) toast(T("Google Calendar synced ✓ " + d.made + " added · " + d.changed + " changed · " + d.removed + " removed", "اتزامن مع Google ✓ " + d.made + " اتضاف · " + d.changed + " اتعدّل · " + d.removed + " اتشال"));
        })
        .catch(function (e) { label("📅 " + T("Google: retry", "Google: حاول تاني"), "off"); if (loud) toast(e.message, true); })
        .finally(function () { running = false; });
    }
    btn.addEventListener("click", function () {
      if (st && st.connected) return run(true);
      location.href = "/api/ideas?gcal=connect&tz=" + encodeURIComponent(myZone());
    });
    return {
      soon: function () { clearTimeout(timer); timer = setTimeout(function () { (st ? Promise.resolve() : check()).then(function () { run(false); }); }, 1500); },
      check: check,
    };
  })();

  function renderMeetings(animate) {
    var data = state.detail;
    if (!data) return;
    gsync.soon();
    $("#meetingsUpcoming").classList.toggle("stagger", animate === true);
    var now = new Date();
    var all = data.meetings || [];
    var ahead = all.filter(function (m) { return Meet.status(m, now) !== "past"; })
      .sort(function (a, b) { return new Date(a.starts_at) - new Date(b.starts_at); });
    var past = all.filter(function (m) { return Meet.status(m, now) === "past"; })
      .sort(function (a, b) { return new Date(b.starts_at) - new Date(a.starts_at); });
    // where each meeting stands in its repeating series: "2 of 5"
    var seriesPos = {};
    var bySeries = {};
    all.forEach(function (m) { if (m.series_id) (bySeries[m.series_id] = bySeries[m.series_id] || []).push(m); });
    Object.keys(bySeries).forEach(function (k) {
      var list = bySeries[k].sort(function (a, b) { return new Date(a.starts_at) - new Date(b.starts_at); });
      if (list.length < 2) return;
      list.forEach(function (m, i) { seriesPos[m.id] = { n: i + 1, total: list.length }; });
    });
    var opts = {
      tz: myZone(),
      otherName: firstName(data.client.name),
      seriesOf: function (m) { return seriesPos[m.id] || null; },
      lectureBase: "/api/pdf?meeting=",
      copy: true,
      reminders: !!(state.settings && state.settings.reminders_enabled),
      noLinkText: T("No link yet", "لسه مفيش لينك"),
      actions: function (m, st) {
        if (st === "past") {
          // ✓ recorded (#1) · ✓ Done / Missed in one tap (#24) · older lessons keep "Record as session"
          var lg = pastState(m);
          return (lg === "done" ? '<span class="meet__rec">✓ ' + T("recorded", "اتسجّلت") + "</span>"
            : lg === "open" ? '<button type="button" class="btn btn--primary btn--sm" data-act="done">✓ ' + T("Done", "اتعملت") + '</button><button type="button" class="btn btn--ghost btn--sm" data-act="missed">' + T("Missed", "ما اتعملتش") + "</button>"
            : '<button type="button" class="btn btn--ghost btn--sm" data-act="record">' + T("Record as session", "سجّله كجلسة") + "</button>") +
            '<button type="button" class="iconbtn iconbtn--edit" data-act="edit" title="' + T("Edit meeting", "تعديل الاجتماع") + '" aria-label="' + T("Edit meeting", "تعديل الاجتماع") + '">✎</button>' +
            '<button type="button" class="iconbtn iconbtn--del" data-act="delete" title="' + T("Delete meeting", "مسح الاجتماع") + '" aria-label="' + T("Delete meeting", "مسح الاجتماع") + '">✕</button>';
        }
        return googleButton(m, data.client.name) +
          '<button type="button" class="btn btn--ghost btn--sm" data-act="reschedule">' + T("↻ Reschedule", "↻ غيّر الميعاد") + '</button>' +
          '<button type="button" class="iconbtn iconbtn--edit" data-act="edit" title="' + T("Edit link, topic or length", "عدّل اللينك أو الموضوع أو المدة") + '" aria-label="' + T("Edit meeting", "تعديل الاجتماع") + '">✎</button>' +
          '<button type="button" class="btn btn--danger btn--sm" data-act="delete">' + T("✕ Cancel", "✕ إلغاء") + '</button>';
      },
    };
    var card = function (m) { opts.otherTz = m.timezone; return Meet.cardHtml(m, now, opts); };
    $("#meetingsUpcoming").innerHTML = ahead.map(card).join("");
    $("#meetingsPast").innerHTML = past.map(card).join("");
    $("#btnLinkAll").hidden = ahead.length === 0 || !$("#linkAllForm").hidden;
    $("#meetingsEmpty").hidden = ahead.length > 0 || !$("#meetingForm").hidden || !$("#linkAllForm").hidden;
    $("#meetingsPastBox").hidden = past.length === 0;
    $("#meetingsPastSummary").textContent = T("Earlier lessons (" + past.length + ")", "حصص فاتت (" + past.length + ")");
    var open = past.filter(function (m) { return pastState(m) === "open"; }).length;
    if (open) $("#meetingsPastBox").open = true;
  }
  /* "done": a record points at it · "open": ended, nothing logged yet · "old": past the window the server reports on */
  function pastState(m) {
    if (state.recorded && state.recorded[m.id]) return "done";
    if (wait.data.missed.some(function (x) { return x.meeting_id === m.id; })) return "open";
    var lg = state.logged ? state.logged[m.id] : undefined;
    return lg === true ? "done" : lg === false ? "open" : "old";
  }

  // the record form filled from a lesson (or empty for a new one): the lesson's day on its own calendar, its length, its topic
  function recordDefaults(m) {
    var form = $("#addSessionForm");
    form.reset();
    state.recordMeetingId = m ? m.id : null;
    form.elements.session_date.value = m ? Meet.localFields(new Date(m.starts_at), m.timezone || myZone()).date : todayISO();
    form.elements.hours.value = m ? Math.max(0.25, Math.round(m.duration_min / 15) / 4) : 1;
    form.elements.topic.value = m ? m.topic || "" : "";
    if (window.Go) Go.sync(form);
  }
  /* ✓ Done (#24): one tap records the lesson — its length, on its day — with Undo for a few seconds */
  function doneOne(m) {
    var cid = state.clientId, h = Math.max(0.25, Math.round(m.duration_min / 15) / 4);
    var mark = function (on) { state.recorded = state.recorded || {}; if (on) state.recorded[m.id] = true; else delete state.recorded[m.id]; if (state.clientId === cid) renderMeetings(); };
    later({
      msg: T("✓ Recorded: " + fmtH(h), "✓ اتسجّلت: " + fmtH(h)),
      apply: function () { mark(true); wait.drop("m" + m.id); },
      revert: function () { mark(false); wait.back("m" + m.id); },
      commit: function () {
        return api("/api/sessions", { method: "POST", keepalive: true, body: { client_id: cid, session_date: Meet.localFields(new Date(m.starts_at), m.timezone || myZone()).date, hours: h, topic: m.topic || "", meeting_id: m.id } });
      },
      done: function () { wait.load(); if (state.clientId === cid && state.route === "client") openClient(cid); },
    });
  }

  function meetingById(id) {
    return ((state.detail && state.detail.meetings) || []).filter(function (m) { return m.id === id; })[0];
  }

  function showMeetingPreview() {
    var form = $("#meetingForm");
    var box = $("#meetingPreview");
    var tz = form.elements.timezone.value;
    var start = Meet.zonedToUtc(form.elements.date.value + "T" + form.elements.time.value, tz);
    if (!start) { box.hidden = true; return; }
    var now = new Date();
    var mine = myZone();
    var line = function (zone) {
      var label = Meet.dayLabel(start, now, zone);
      // further out the label is already the date; nearer, "Tomorrow" wants one beside it
      var day = /\d/.test(label) ? label : label + ", " + Meet.fmt(start, zone, { day: "numeric", month: "short" });
      return day + T(" at ", " الساعة ") + Meet.fmtTime(start, zone) + " (" + Meet.zoneLabel(zone, start) + ")";
    };
    var html = "<b>" + T("For you:", "عندك:") + "</b> " + esc(line(mine));
    if (tz !== mine) html += "<br /><b>" + T("For " + esc(firstName(state.detail.client.name) || "the client") + ":", "عند " + esc(firstName(state.detail.client.name) || "العميل") + ":") + "</b> " + esc(line(tz));
    if (start < now) html += '<br /><span class="meet-preview__warn">' + T("That time has already passed.", "الميعاد ده فات خلاص.") + '</span>';
    box.innerHTML = html;
    box.hidden = false;
  }

  function openMeetingForm(m, reschedule) {
    var form = $("#meetingForm");
    var client = state.detail.client;
    var s = state.settings || {};
    state.editingMeetingId = m ? m.id : null;
    state.bookKey = m ? null : newKey();   // one key per booking attempt (#13/#36): a double tap or a retry books once
    form.reset();
    var tz = m ? m.timezone : (client.timezone || myZone());
    Meet.fillZoneSelect(form.elements.timezone, tz, [client.timezone, myZone(), Meet.deviceZone()]);
    if (m) {
      var f = Meet.localFields(new Date(m.starts_at), m.timezone);
      form.elements.date.value = f.date;
      form.elements.time.value = f.time;
      form.elements.duration_min.value = String(m.duration_min);
      if (form.elements.duration_min.value !== String(m.duration_min)) {
        form.elements.duration_min.insertAdjacentHTML("beforeend", '<option value="' + Number(m.duration_min) + '">' + Number(m.duration_min) + T(" minutes", " دقيقة") + "</option>");
        form.elements.duration_min.value = String(m.duration_min);
      }
      form.elements.link.value = m.link || "";
      form.elements.topic.value = m.topic || "";
    } else {
      form.elements.date.value = Meet.localFields(new Date(), tz).date;
      form.elements.link.value = s.default_link || "";
    }
    // a repeat rule makes new meetings; editing changes the one that was clicked
    form.querySelectorAll(".repeat-only").forEach(function (el) { el.classList.toggle("is-off", !!m); });
    state.daysTouched = false;
    state.seriesPlan = null;
    state.removeLecture = false;
    state.editingLecture = m && m.lecture ? m.lecture : null;
    state.lectures = m ? [{ title: "", file: null }] : [];
    renderLectures();
    syncRepeatFields();
    clock.refresh();
    $("#btnMeetingSubmit").textContent = reschedule ? T("Save the new time ✓", "احفظ الميعاد الجديد ✓") : m ? T("Update meeting", "حدّث الاجتماع") : T("Schedule meeting", "احجز الاجتماع");
    form.hidden = false;
    $("#meetingsEmpty").hidden = true;
    showMeetingPreview();
    if (m && !reschedule) Go.wizard.review(form); else Go.wizard.restart(form);
    Go.play("open");
    if (m) form.scrollIntoView({ behavior: "smooth", block: "center" });
    if (!m || reschedule) form.elements.time.focus({ preventScroll: !!m });
  }

  function closeMeetingForm() {
    state.editingMeetingId = null;
    $("#meetingForm").hidden = true;
    renderMeetings();
  }

  /* ---------------- one new link for everything still to come ----------------
     Owner, 2026-10-18: "change url of meeting for all meeting for one client".
     A new Zoom room or Meet code should not mean editing twelve cards. */

  function upcomingMeetings() {
    var now = new Date();
    return ((state.detail && state.detail.meetings) || [])
      .filter(function (m) { return Meet.status(m, now) !== "past"; })
      .sort(function (a, b) { return new Date(a.starts_at) - new Date(b.starts_at); });
  }

  function showLinkAllApp() {
    var form = $("#linkAllForm");
    var box = $("#linkAllApp");
    var link = form.elements.link.value.trim();
    if (!link) { box.hidden = true; return; }
    var app = Meet.platform(link);
    var ok = /^https?:\/\/\S+$/i.test(link);
    box.innerHTML = !ok ? '<span class="meet-preview__warn">' + T("A link starts with https://", "اللينك لازم يبدأ بـ https://") + '</span>'
      : app ? T("That is a <b>" + esc(app) + "</b> link.", "ده لينك <b>" + esc(app) + "</b>.") : T("The join button will say <b>Join meeting</b>.", "زرار الدخول هيبقى مكتوب عليه <b>ادخل الاجتماع</b>.");
    box.hidden = false;
  }

  function openLinkAll() {
    var form = $("#linkAllForm");
    var list = upcomingMeetings();
    if (!list.length) return;
    // start from the link they share, if they share one; else the usual one
    var links = {};
    list.forEach(function (m) { if (m.link) links[m.link] = (links[m.link] || 0) + 1; });
    var common = Object.keys(links).sort(function (a, b) { return links[b] - links[a]; })[0] || "";
    form.reset();
    form.elements.link.value = common || ((state.settings && state.settings.default_link) || "");
    $("#linkAllTitle").textContent = T("New link for " + (list.length === 1 ? "the upcoming meeting" : "all " + list.length + " upcoming meetings"),
      list.length === 1 ? "لينك جديد للاجتماع الجاي" : "لينك جديد لكل الاجتماعات الجاية (" + list.length + ")");
    $("#btnLinkAllSubmit").textContent = T("Change the link on " + list.length + " meeting" + (list.length === 1 ? "" : "s") + " ✓",
      "غيّر اللينك في " + I18N.N(list.length, "meeting", "meetings", ["اجتماع واحد", "اجتماعين", "اجتماعات", "اجتماع"]) + " ✓");
    showLinkAllApp();
    form.hidden = false;
    $("#btnLinkAll").hidden = true;
    Go.play("open");
    form.elements.link.focus();
    form.elements.link.select();
  }

  function closeLinkAll() {
    $("#linkAllForm").hidden = true;
    renderMeetings();
  }

  /* owner, 2026-12-09: change every session to Zoom (paste its link) or to Google Meet (each gets its own, made by Google) */
  function linkAllKind() {
    var f = $("#linkAllForm"), meet = !f.elements.link.value.trim();
    $("#btnLinkAllMeet").setAttribute("aria-pressed", String(meet));
    $("#btnLinkAllZoom").setAttribute("aria-pressed", String(!meet && /zoom\./i.test(f.elements.link.value)));
    $("#linkAllMeetNote").hidden = !meet;
    var n = upcomingMeetings().length;
    $("#btnLinkAllSubmit").textContent = meet
      ? T("Use Google Meet on " + n + " meeting" + (n === 1 ? "" : "s") + " ✓", "استخدم Google Meet في " + I18N.N(n, "meeting", "meetings", ["اجتماع واحد", "اجتماعين", "اجتماعات", "اجتماع"]) + " ✓")
      : T("Change the link on " + n + " meeting" + (n === 1 ? "" : "s") + " ✓", "غيّر اللينك في " + I18N.N(n, "meeting", "meetings", ["اجتماع واحد", "اجتماعين", "اجتماعات", "اجتماع"]) + " ✓");
  }
  $("#btnLinkAllMeet").addEventListener("click", function () { var f = $("#linkAllForm"); f.elements.link.value = ""; showLinkAllApp(); linkAllKind(); });
  $("#btnLinkAllZoom").addEventListener("click", function () { var f = $("#linkAllForm"); if (!/zoom\./i.test(f.elements.link.value)) f.elements.link.value = ""; f.elements.link.placeholder = "https://zoom.us/j/…"; f.elements.link.focus(); linkAllKind(); $("#btnLinkAllZoom").setAttribute("aria-pressed", "true"); $("#linkAllMeetNote").hidden = true; });
  $("#linkAllForm").elements.link.addEventListener("input", linkAllKind);
  $("#btnLinkAll").addEventListener("click", function () { setTimeout(linkAllKind, 0); });
  $("#btnLinkAll").addEventListener("click", openLinkAll);
  $("#btnLinkAllCancel").addEventListener("click", closeLinkAll);
  $("#linkAllForm").elements.link.addEventListener("input", showLinkAllApp);

  $("#linkAllForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var form = this;
    var btn = $("#btnLinkAllSubmit");
    var link = form.elements.link.value.trim();
    var saveDefault = form.elements.save_default.checked;
    busy(btn, true);
    api("/api/sessions?resource=meetings&client_id=" + state.clientId + "&scope=upcoming", { method: "PATCH", body: { link: link } })
      .then(function (r) {
        state.detail.meetings = r.meetings;
        // the list page's agenda carries the same meetings; keep it honest
        var byId = {};
        r.meetings.forEach(function (m) { byId[m.id] = m; });
        state.agenda = state.agenda.map(function (m) { return byId[m.id] ? Object.assign({}, m, { link: byId[m.id].link, platform: byId[m.id].platform }) : m; });
        var next = saveDefault
          ? api("/api/sessions?resource=settings", { method: "PUT", body: { default_link: link } }).then(function (s) { useSettings(s.settings); })
          : Promise.resolve();
        return next.then(function () {
          toast(link
            ? T("Link changed on " + r.changed + " meeting" + (r.changed === 1 ? "" : "s") + (saveDefault ? ", and saved as your usual one ✓" : " ✓"),
              "اللينك اتغيّر في " + I18N.N(r.changed, "meeting", "meetings", ["اجتماع واحد", "اجتماعين", "اجتماعات", "اجتماع"]) + (saveDefault ? "، واتحفظ كلينكك المعتاد ✓" : " ✓"))
            : T("🎥 Google Meet on " + r.changed + " meeting" + (r.changed === 1 ? "" : "s") + ": the links are being made now",
              "🎥 Google Meet في " + I18N.N(r.changed, "meeting", "meetings", ["اجتماع واحد", "اجتماعين", "اجتماعات", "اجتماع"]) + ": اللينكات بتتعمل دلوقتي"));
          if (!link) gsync.soon();
          Go.play("success");
          closeLinkAll();
        });
      })
      .catch(function (e) { toast(e.message, true); Go.play("error"); })
      .finally(function () { busy(btn, false); });
  });

  $("#btnCancelMeeting").addEventListener("click", closeMeetingForm);
  ["date", "time", "timezone"].forEach(function (k) {
    $("#meetingForm").elements[k].addEventListener("input", showMeetingPreview);
    $("#meetingForm").elements[k].addEventListener("change", showMeetingPreview);
  });

  /* ---------------- repeating: every Tuesday until the credit runs out ---------------- */

  var DAY_NAMES = [T("Sunday", "الأحد"), T("Monday", "الاتنين"), T("Tuesday", "التلات"), T("Wednesday", "الأربع"), T("Thursday", "الخميس"), T("Friday", "الجمعة"), T("Saturday", "السبت")];

  function chosenDays() {
    return Array.prototype.filter.call($("#dayChips").children, function (c) {
      return c.getAttribute("aria-pressed") === "true";
    }).map(function (c) { return Number(c.getAttribute("data-day")); });
  }

  function setDays(days) {
    Array.prototype.forEach.call($("#dayChips").children, function (c) {
      var on = days.indexOf(Number(c.getAttribute("data-day"))) !== -1;
      c.setAttribute("aria-pressed", on ? "true" : "false");
      c.classList.toggle("chip--on", on);
    });
  }

  /* null when the meeting does not repeat, else the rule as the API takes it */
  function repeatRule() {
    var f = $("#meetingForm").elements;
    if (state.editingMeetingId || f.repeat.value === "none") return null;
    var rule = { interval: Number(f.repeat.value), days: chosenDays(), until: f.until.value, tz: daysZone() };
    if (rule.until === "count") rule.count = Number(f.count.value);
    if (rule.until === "date") rule.until_date = f.until_date.value;
    return rule;
  }

  function meetingBody() {
    var f = $("#meetingForm").elements;
    return {
      client_id: state.clientId,
      local: f.date.value + "T" + f.time.value,
      timezone: f.timezone.value,
      duration_min: Number(f.duration_min.value),
      link: f.link.value.trim(),
      topic: f.topic.value.trim(),
    };
  }

  /* 🏠 my time / 🧑 client's time (owner, 2026-12-01): which clock the chosen weekdays are on.
     Remembered between bookings. */
  var dz = (function () { try { return localStorage.getItem("meet.daysZone") || "mine"; } catch (e) { return "mine"; } })();
  function daysZone() { var f = $("#meetingForm").elements; return dz === "mine" ? myZone() : f.timezone.value; }
  function startIn(zone) {
    var f = $("#meetingForm").elements, st = Meet.zonedToUtc(f.date.value + "T" + (f.time.value || "12:00"), f.timezone.value);
    return st ? Meet.localFields(st, zone) : null;
  }
  function syncDayZone() {
    var f = $("#meetingForm").elements, theirs = f.timezone.value, mine = myZone(), same = theirs === mine;
    var who = firstName(((state.detail || {}).client || {}).name) || T("Client", "العميل");
    $("#dzMine").textContent = T("My time", "توقيتي") + " · " + Meet.zoneLabel(mine);
    $("#dzClient").textContent = T(who + "'s time", "وقت " + who) + " · " + Meet.zoneLabel(theirs);
    $("#dayZone").hidden = same;
    $("#dayZone").querySelectorAll("[data-dz]").forEach(function (b) { var on = b.getAttribute("data-dz") === dz; b.setAttribute("aria-pressed", on ? "true" : "false"); b.classList.toggle("on", on); });
    $("#daysLabel").textContent = same ? T("On these days", "في الأيام دي") : T("On these days (" + Meet.zoneLabel(daysZone()) + ")", "في الأيام دي (" + Meet.zoneLabel(daysZone()) + ")");
  }
  $("#dayZone").addEventListener("click", function (ev) {
    var b = ev.target.closest("[data-dz]"); if (!b) return;
    dz = b.getAttribute("data-dz"); try { localStorage.setItem("meet.daysZone", dz); } catch (e) {}
    state.daysTouched = false; // the day follows the start date again, now on this clock
    syncRepeatFields();
  });

  function syncRepeatFields() {
    var f = $("#meetingForm").elements;
    syncDayZone();
    var repeating = !state.editingMeetingId && f.repeat.value !== "none";
    $("#untilField").hidden = !repeating;
    $("#daysField").hidden = !repeating;
    $("#countField").hidden = !(repeating && f.until.value === "count");
    $("#untilDateField").hidden = !(repeating && f.until.value === "date");
    // until someone picks days by hand, the day follows the date
    if (repeating && !state.daysTouched && f.date.value) {
      var sd = startIn(daysZone());
      setDays([new Date((sd ? sd.date : f.date.value) + "T00:00:00Z").getUTCDay()]);
    }
    if (!repeating) {
      state.seriesPlan = null;
      $("#seriesPreview").hidden = true;
      $("#btnMeetingSubmit").textContent = state.editingMeetingId ? T("Update meeting", "حدّث الاجتماع") : T("Schedule meeting", "احجز الاجتماع");
      $("#btnMeetingSubmit").disabled = false;
    }
    renderLectures();
    planSeries();
  }

  /* ---------------- overlaps with your own day (owner, 2026-12-01) ---------------- */
  var CLASH_ICON = { meeting: "👥", task: "✅", routine: "🔁" };
  function clashHtml(list) {
    if (!list || !list.length) return "";
    return '<span class="clash">⚠️ ' + T("Overlaps ", "متداخل مع ") + list.map(function (c) {
      return (CLASH_ICON[c.kind] || "•") + " " + esc(c.title) + ' <span dir="ltr">' + esc(c.from + "–" + c.to) + "</span>";
    }).join(" · ") + "</span>";
  }
  function clashSummary(plan) {
    var n = (plan.occurrences || []).filter(function (o) { return o.clashes && o.clashes.length; }).length;
    return n ? '<p class="clash-sum">⚠️ ' + T(n + " session" + (n === 1 ? "" : "s") + " overlap your schedule on the Time page. You'll be asked to confirm.",
      I18N.N(n, "session", "sessions", ["جلسة واحدة", "جلستين", "جلسات", "جلسة"]) + " متداخلة مع جدولك في صفحة الوقت. هتتسألك تأكد قبل الحجز.") + "</p>"
      : '<p class="clash-ok">✅ ' + T("Free in your schedule.", "فاضي في جدولك.") + "</p>";
  }
  function renderSingle(plan, error) {
    var box = $("#seriesPreview");
    if (error) { box.hidden = false; box.className = "span2 series series--error"; box.textContent = error; return; }
    var o = plan.occurrences[0];
    box.hidden = false;
    box.className = "span2 series";
    box.innerHTML = (o.clashes && o.clashes.length ? '<p class="clash-sum">' + clashHtml(o.clashes) + "</p>" : "") + clashSummary(plan);
  }

  /* ---------------- lectures: lecture 1 → session 1, lecture 2 → session 2 … ---------------- */
  function repeatingNow() { var f = $("#meetingForm").elements; return !state.editingMeetingId && f.repeat.value !== "none"; }
  function lectureFor(i) {
    var l = state.lectures[i]; if (!l) return "";
    return [l.title, l.file ? "📄 " + l.file.name : ""].filter(Boolean).join(" · ") || T("Lecture " + (i + 1), "محاضرة " + (i + 1));
  }
  function renderLectures() {
    var box = $("#lectureList"); if (!box) return;
    var many = repeatingNow();
    if (!many && state.lectures.length > 1) state.lectures = state.lectures.slice(0, 1);
    box.innerHTML = state.lectures.map(function (l, i) {
      return '<div class="lec" data-i="' + i + '"><b class="lec__n">' + (many ? T("Lecture " + (i + 1), "محاضرة " + (i + 1)) : T("Lecture", "المحاضرة")) + "</b>" +
        '<input class="lec__title" maxlength="300" placeholder="' + T("Title (shown as the session topic)", "العنوان (بيظهر موضوع للجلسة)") + '" value="' + esc(l.title || "") + '" />' +
        '<label class="btn btn--ghost btn--sm lec__pick">' + (l.file ? "📄 " + esc(l.file.name) : T("📎 Attach PDF", "📎 ضيف PDF")) +
        '<input type="file" class="lec__file" accept="' + esc(Files.accept) + '" hidden /></label>' +
        '<button type="button" class="iconbtn iconbtn--del lec__del" aria-label="' + T("Remove lecture", "شيل المحاضرة") + '">✕</button></div>';
    }).join("") +
      (state.editingLecture && !state.removeLecture ? '<p class="muted lec__cur">' + T("Current file: ", "الملف الحالي: ") + "📄 " + esc(state.editingLecture.name) +
        ' <button type="button" class="btn btn--ghost btn--sm" id="btnDropLecture">' + T("Remove it", "شيله") + "</button></p>" : "");
    $("#btnAddLecture").hidden = !many && state.lectures.length >= 1;
    var plan = $("#lecturePlan");
    var named = state.lectures.filter(function (l) { return l.title || l.file; }).length;
    plan.hidden = !named;
    plan.textContent = named ? T(named + " lecture" + (named === 1 ? "" : "s") + (many ? ", one per session in order" : ""),
      I18N.N(named, "lecture", "lectures", ["محاضرة واحدة", "محاضرتين", "محاضرات", "محاضرة"]) + (many ? "، واحدة لكل جلسة بالترتيب" : "")) : "";
  }
  $("#btnAddLecture").addEventListener("click", function () {
    state.lectures.push({ title: "", file: null }); renderLectures();
    var all = $("#lectureList").querySelectorAll(".lec__title"); if (all.length) all[all.length - 1].focus();
  });
  $("#lectureList").addEventListener("input", function (ev) {
    var row = ev.target.closest(".lec"); if (!row || !ev.target.classList.contains("lec__title")) return;
    state.lectures[Number(row.getAttribute("data-i"))].title = ev.target.value;
    if (state.seriesPlan) renderSeries(state.seriesPlan);
  });
  $("#lectureList").addEventListener("change", function (ev) {
    var row = ev.target.closest(".lec"); if (!row || !ev.target.classList.contains("lec__file")) return;
    var file = ev.target.files[0]; if (!file) return;
    var problem = Files.check(file); if (problem) { toast(problem, true); return; }
    var l = state.lectures[Number(row.getAttribute("data-i"))];
    l.file = file;
    if (!l.title) l.title = file.name.replace(/\.[a-z0-9]+$/i, "");
    renderLectures(); if (state.seriesPlan) renderSeries(state.seriesPlan);
  });
  $("#lectureList").addEventListener("click", function (ev) {
    if (ev.target.id === "btnDropLecture") { state.removeLecture = true; return renderLectures(); }
    var del = ev.target.closest(".lec__del"); if (!del) return;
    state.lectures.splice(Number(del.closest(".lec").getAttribute("data-i")), 1);
    renderLectures(); if (state.seriesPlan) renderSeries(state.seriesPlan);
  });

  function renderSeries(plan, error) {
    var box = $("#seriesPreview");
    var btn = $("#btnMeetingSubmit");
    box.hidden = false;
    if (error) {
      box.className = "span2 series series--error";
      box.textContent = error;
      btn.textContent = T("Schedule meetings", "احجز الاجتماعات");
      btn.disabled = true;
      return;
    }
    var tz = myZone();
    var rule = repeatRule() || { days: [], interval: 1 };
    var days = rule.days.slice().sort(function (a, b) { return ((a + 6) % 7) - ((b + 6) % 7); })
      .map(function (d) { return DAY_NAMES[d]; });
    var every = T((rule.interval === 2 ? "every 2 weeks on " : "every ") + days.join(" and "),
      (rule.interval === 2 ? "كل أسبوعين يوم " : "كل يوم ") + days.join(" و"));
    var list = plan.occurrences;
    var first = new Date(list[0].starts_at), last = new Date(list[list.length - 1].starts_at);
    var span = list.length > 1
      ? Meet.fmt(first, tz, { day: "numeric", month: "short" }) + T(" to ", " لحد ") + Meet.fmt(last, tz, { day: "numeric", month: "short", year: "numeric" })
      : Meet.fmt(first, tz, { day: "numeric", month: "short", year: "numeric" });
    box.className = "span2 series";
    box.innerHTML =
      '<div class="series__head"><b>' + T(list.length + " session" + (list.length === 1 ? "" : "s"), I18N.N(list.length, "session", "sessions", ["جلسة واحدة", "جلستين", "جلسات", "جلسة"])) + "</b>" +
      '<span class="muted">' + esc(every + " · " + span) + "</span></div>" +
      '<ol class="series__list">' + list.map(function (o, i) {
        var d = new Date(o.starts_at), lec = lectureFor(i);
        var their = $("#meetingForm").elements.timezone.value, who = firstName(state.detail.client.name) || T("Client", "العميل");
        return "<li>" + esc(Meet.fmt(d, tz, { weekday: "short", day: "numeric", month: "short" })) +
          '<span class="muted">' + esc(Meet.fmtTime(d, tz)) + "</span>" +
          (their !== tz ? '<span class="series__their">' + esc(who + ": " + Meet.fmt(d, their, { weekday: "short", day: "numeric" }) + " " + Meet.fmtTime(d, their)) + "</span>" : "") +
          (o.covered ? "" : '<span class="badge badge--warn">' + T("no credit", "مفيش رصيد") + '</span>') +
          (lec ? '<span class="series__lec">📚 ' + esc(lec) + "</span>" : "") +
          clashHtml(o.clashes) + "</li>";
      }).join("") + "</ol>" +
      '<p class="series__note">' + esc(plan.series.note || "") + "</p>" + clashSummary(plan);
    btn.textContent = T("Schedule " + list.length + " meeting" + (list.length === 1 ? "" : "s"), "احجز " + I18N.N(list.length, "meeting", "meetings", ["اجتماع واحد", "اجتماعين", "اجتماعات", "اجتماع"]));
    btn.disabled = false;
  }

  /* Asks the server what the rule would make — it owns the credit arithmetic,
     so the list shown is exactly the list that will be saved. */
  var seriesTimer;
  function planSeries() {
    var rule = repeatRule();
    var f = $("#meetingForm").elements;
    clearTimeout(seriesTimer);
    if (!rule) {
      // one meeting: only ask whether it overlaps your day
      var sq = ++state.seriesSeq;
      if (!f.date.value || !f.time.value) return;
      seriesTimer = setTimeout(function () {
        var body = meetingBody(); body.preview = true;
        var id = state.editingMeetingId;
        api(id ? "/api/sessions?resource=meetings&id=" + id : "/api/sessions?resource=meetings", { method: id ? "PATCH" : "POST", body: body })
          .then(function (plan) { if (sq !== state.seriesSeq) return; state.singlePlan = plan.error ? null : plan; renderSingle(plan, plan.error); })
          .catch(function (e) { if (sq === state.seriesSeq) renderSingle(null, e.message); });
      }, 250);
      return;
    }
    var seq = ++state.seriesSeq;
    if (!f.date.value || !f.time.value) {
      state.seriesPlan = null;
      $("#seriesPreview").hidden = true;
      return;
    }
    if (!rule.days.length) return renderSeries(null, T("Pick at least one day of the week.", "اختار يوم واحد على الأقل من الأسبوع."));
    if (rule.until === "date" && !rule.until_date) return renderSeries(null, T("Pick the last date of the series.", "اختار آخر تاريخ في السلسلة."));
    seriesTimer = setTimeout(function () {
      var body = meetingBody();
      body.repeat = rule;
      body.preview = true;
      api("/api/sessions?resource=meetings", { method: "POST", body: body })
        .then(function (plan) {
          if (seq !== state.seriesSeq) return; // an older answer, overtaken
          state.seriesPlan = plan.error ? null : plan;
          renderSeries(plan, plan.error);
        })
        .catch(function (e) {
          if (seq !== state.seriesSeq) return;
          state.seriesPlan = null;
          renderSeries(null, e.message);
        });
    }, 250);
  }

  $("#dayChips").addEventListener("click", function (ev) {
    var chip = ev.target.closest(".chip");
    if (!chip) return;
    var on = chip.getAttribute("aria-pressed") !== "true";
    chip.setAttribute("aria-pressed", on ? "true" : "false");
    chip.classList.toggle("chip--on", on);
    state.daysTouched = true;
    planSeries();
  });

  ["repeat", "until", "date", "time", "timezone"].forEach(function (k) {
    $("#meetingForm").elements[k].addEventListener("change", syncRepeatFields);
  });
  ["time", "timezone", "duration_min", "count", "until_date"].forEach(function (k) {
    $("#meetingForm").elements[k].addEventListener("input", planSeries);
    $("#meetingForm").elements[k].addEventListener("change", planSeries);
  });

  /* ❓ Did the lesson happen? (owner, 2026-12-21: "a popup I can't close, as soon as I open, with the client's name and
     photo, without going into the client; ask if it happened or not, and who cancelled it").
     Every lesson that has ended with nothing logged is asked here, one after another, and the popup stays until each is answered:
     it happened → its hours are used · the client missed or cancelled late → its hours are used too · I cancelled → no hours, +7 days. */
  function whenBoth(d, ctz) {
    var z = myZone(), city = function (x) { return String(x).split("/").pop().replace(/_/g, " "); };
    var mine = Meet.fmt(d, z, { weekday: "long", day: "numeric", month: "short" }) + " · " + Meet.fmtTime(d, z) + " (" + T("your time", "وقتك") + " · " + city(z) + ")";
    if (!ctz || ctz === z || !Meet.isZone(ctz)) return mine;
    var sameDay = Meet.fmt(d, ctz, { day: "numeric" }) === Meet.fmt(d, z, { day: "numeric" });
    return mine + "\n" + (sameDay ? "" : Meet.fmt(d, ctz, { weekday: "short", day: "numeric", month: "short" }) + " · ") + Meet.fmtTime(d, ctz) + " (" + T("their time", "وقته") + " · " + city(ctz) + ")";
  }

  /* A question with more than two answers, which confirm() cannot ask.
     Resolves to the chosen button's value, or null if it was dismissed. */
  function ask(title, text, buttons) {
    return new Promise(function (resolve) {
      var dlg = $("#askDialog");
      $("#askTitle").textContent = title;
      $("#askText").textContent = text;
      $("#askActions").innerHTML = buttons.map(function (b) {
        return '<button type="button" class="btn ' + (b.cls || "btn--ghost") + '" value="' + esc(b.value) + '">' + esc(b.label) + "</button>";
      }).join("");
      var done = function (v) {
        dlg.removeEventListener("click", onClick);
        dlg.removeEventListener("close", onClose);
        if (dlg.open) dlg.close();
        resolve(v);
      };
      var onClick = function (ev) {
        var b = ev.target.closest("button[value]");
        if (b) done(b.value === "cancel" ? null : b.value);
        else if (ev.target === dlg) done(null); // a click on the backdrop
      };
      var onClose = function () { done(null); };
      dlg.addEventListener("click", onClick);
      dlg.addEventListener("close", onClose);
      dlg.showModal();
    });
  }

  /* A plain yes / no popup (#20, #35): resolves true only when the first button is pressed. */
  function askYes(title, text, yes, no, danger) {
    return ask(title, text, [{ value: "yes", label: yes, cls: danger ? "btn--danger" : "btn--primary" }, { value: "cancel", label: no || T("Cancel", "إلغاء") }])
      .then(function (v) { return v === "yes"; });
  }

  /* ---------------- 💡 suggestions: a change in another page's data, only after a yes (owner, 2026-12-21) ----------------
     Floosy income for a package sold, changed or deleted; a lesson counting toward the hours goal. */
  function suggestText(x) {
    var p = x.payload || {}, who = p.client_name ? "\u2068" + p.client_name + "\u2069" : T("a client", "عميل"), amt = p.amount != null ? money(p.amount, p.currency || "") : "";
    if (x.kind === "floosy_add") return { title: T("Add it to Floosy?", "تضيفها لفلوسي؟"), text: T("Add " + (amt || fmtH(p.hours)) + " from " + who + " to Floosy as income?", "أضيف " + (amt || fmtH(p.hours)) + " من " + who + " لفلوسي كدخل؟"), yes: T("Add", "ضيف"), no: T("No", "لأ"), icon: "🪙" };
    if (x.kind === "floosy_update") return { title: T("Update Floosy?", "أحدّث فلوسي؟"), text: T(who + "'s package changed — change its Floosy income to " + amt + "?", "باقة " + who + " اتغيرت — أغيّر دخلها في فلوسي لـ " + amt + "؟"), yes: T("Update", "حدّث"), no: T("No", "لأ"), icon: "🪙" };
    if (x.kind === "floosy_remove") return { title: T("Remove from Floosy?", "أشيلها من فلوسي؟"), text: T("The package is gone — remove " + (amt || "its income") + " from " + who + " in Floosy too?", "الباقة اتمسحت — أشيل " + (amt || "دخلها") + " بتاع " + who + " من فلوسي كمان؟"), yes: T("Remove", "شيل"), no: T("Keep", "سيبها"), icon: "🪙" };
    return { title: T("Count it toward your hours goal?", "تتحسب في هدف الساعات؟"), text: T("Count " + who + "'s " + fmtH(p.hours) + " lesson (" + fmtDate(p.date) + ") toward your hours goal?", "أحسب حصة " + who + " (" + fmtH(p.hours) + " · " + fmtDate(p.date) + ") في هدف الساعات؟"), yes: T("Count", "احسبها"), no: T("No", "لأ"), icon: "🎯" };
  }
  function decideSuggestion(x, ok, tries) {
    return api("/api/ideas?suggest=decide", { method: "POST", body: { id: x.id, ok: ok } }).then(function (r) {
      wait.drop("s" + x.id);
      if (ok) toast(r.applied || r.already ? (x.kind === "goal_hours" ? T("Counted ✓", "اتحسبت ✓") : T("Floosy updated ✓", "فلوسي اتحدّثت ✓")) : T("Noted ✓", "تمام ✓"));
      return r;
    }).catch(function (e) {
      // 409: Floosy was busy; one quiet retry, then it waits in the strip
      if (e.status === 409 && !tries) return new Promise(function (res) { setTimeout(res, 900); }).then(function () { return decideSuggestion(x, ok, 1); });
      toast(e.message, true); wait.load();
    });
  }

  /* ---------------- ⏳ Waiting for you (audit #7/#8): one strip on Home, Clients and a client's page ----------------
     Booking requests, lessons nobody answered yet (held / missed / later), unread messages, suggestions to approve,
     and new clients who still have no page link. Nothing here blocks the page. */
  var wait = (function () {
    var d = { missed: [], sugg: [], loaded: false }, reqBox = document.createElement("div");
    reqBox.className = "wait__reqs";
    var later2 = function () { try { return JSON.parse(sessionStorage.getItem("admin.later") || "[]"); } catch (e) { return []; } };
    var skipLinks = function () { try { return JSON.parse(localStorage.getItem("admin.linkSkip") || "[]"); } catch (e) { return []; } };
    var gone = {};
    function load() {
      return Promise.all([
        api("/api/sessions?resource=estate&part=missed").then(function (r) { d.missed = (r && r.missed) || []; }, function () {}),
        api("/api/ideas?suggest=list").then(function (r) { d.sugg = (r && r.suggestions) || []; }, function () {}),
      ]).then(function () { d.loaded = true; renderWait(); });   // rows waiting on an Undo stay hidden (gone) until sent or undone
    }
    function drop(k) { gone[k] = true; renderWait(); }
    function back(k) { delete gone[k]; renderWait(); }
    function row(k, icon, html, acts, extra) {
      return '<div class="wait__row' + (extra || "") + '" data-w="' + esc(k) + '"><span class="wait__ic" aria-hidden="true">' + icon + '</span><div class="wait__txt">' + html + '</div><div class="wait__acts">' + acts + "</div></div>";
    }
    function btn(act, label, cls, k) { return '<button type="button" class="btn btn--sm ' + (cls || "btn--ghost") + '" data-wa="' + act + '"' + (k ? ' data-k="' + esc(k) + '"' : "") + ">" + label + "</button>"; }
    function render() {
      var route = state.route, box = route === "client" ? $("#waitClient") : route === "clients" ? $("#waitList") : $("#waitHome");
      ["#waitHome", "#waitList", "#waitClient"].forEach(function (s) { if ($(s) !== box) { $(s).hidden = true; $(s).innerHTML = ""; } });
      if (!box || !state.loaded) return;
      var cid = route === "client" ? state.clientId : null, mine = function (x) { return !cid || x.client_id === cid; };
      var rows = [], n = 0, skip = later2();
      // 1 · lessons that ended with nothing logged
      d.missed.filter(function (m) { return mine(m) && !gone["m" + m.meeting_id] && skip.indexOf(m.meeting_id) === -1; }).forEach(function (m) {
        var dd = new Date(m.starts_at), h = Math.max(0.25, Math.round((m.duration_min || 60) / 15) / 4);
        rows.push(row("m" + m.meeting_id, avatarHtml({ name: m.client_name, photo: m.client_photo, gender: m.client_gender }, "avatar--sm"),
          "<b><bdi>" + esc(m.client_name) + "</bdi></b> · " + esc(T("did this lesson happen?", "الحصة دي اتعملت؟")) +
          '<small class="muted"><bdi dir="ltr">' + esc(Meet.fmt(dd, myZone(), { weekday: "short", day: "numeric", month: "short" }) + " · " + Meet.fmtTime(dd, myZone())) + "</bdi> · " + esc(fmtH(h) + (m.topic ? " · " + m.topic : "")) + "</small>",
          btn("held", "✓ " + T("Held", "اتعملت"), "btn--primary", m.meeting_id) + btn("missed", T("Missed", "ما اتعملتش"), "", m.meeting_id) + btn("later", T("Later", "بعدين"), "btn--link", m.meeting_id)));
        n++;
      });
      // 2 · booking requests and password resets (cards from the portal code), on Home and Clients
      if (route !== "client" && reqBox.childElementCount) { rows.push(reqBox); n += reqBox.querySelectorAll(".rh, .pw-ask").length; }
      if (route === "client" && window.__inboxRows) {
        var me = window.__inboxRows.filter(function (x) { return x.id === cid; })[0];
        if (me && me.pending) { rows.push(row("rq", "📅", "<b>" + esc(T(me.pending + " booking request" + (me.pending > 1 ? "s" : ""), I18N.N(me.pending, "request", "requests", ["طلب حجز", "طلبين حجز", "طلبات حجز", "طلب حجز"]))) + "</b>", btn("portal", T("See", "شوف"), "btn--primary"))); n += me.pending; }
      }
      // 3 · unread messages
      (window.__inboxRows || []).filter(function (x) { return x.unread && (!cid || x.id === cid); }).slice(0, 5).forEach(function (x) {
        var l = x.last || {};
        rows.push(row("u" + x.id, avatarHtml(x, "avatar--sm"), "<b><bdi>" + esc(x.name) + "</bdi></b> · " + esc(T(x.unread + " new", x.unread + " جديد")) + '<small class="muted"><bdi>' + esc((l.body || (l.file_name ? "📎 " + l.file_name : "")).slice(0, 80)) + "</bdi></small>",
          btn("reply", "💬 " + T("Reply", "رد"), "btn--primary", x.id)));
        n++;
      });
      // 4 · suggestions (Floosy, the hours goal), with "Yes to all" per group
      var sg = d.sugg.filter(function (x) { return mine(x) && !gone["s" + x.id]; });
      ["floosy", "hours"].forEach(function (g) {
        var list = sg.filter(function (x) { return (g === "hours") === (x.kind === "goal_hours"); });
        if (!list.length) return;
        list.slice(0, 4).forEach(function (x) {
          var q = suggestText(x);
          rows.push(row("s" + x.id, q.icon, esc(q.text), btn("sok", q.yes, x.kind === "floosy_remove" ? "btn--danger" : "btn--primary", x.id) + btn("sno", q.no, "", x.id)));
        });
        if (list.length > 1) rows.push(row("all" + g, "✨", esc(T(list.length + (g === "hours" ? " lessons for the hours goal" : " Floosy changes") + " waiting", list.length + (g === "hours" ? " حصص لهدف الساعات" : " تغييرات لفلوسي") + " مستنية")) + (list.length > 4 ? ' <small class="muted">' + esc(T("(4 shown)", "(ظاهر 4)")) + "</small>" : ""),
          btn("all", T("Yes to all", "موافق على الكل"), "btn--primary", g) + btn("none", T("No to all", "لأ للكل"), "", g), " wait__row--all"));
        n += list.length;
      });
      // 5 · new clients with no page link yet
      var sk = skipLinks(), weekAgo = Date.now() - 21 * 864e5;
      state.clients.filter(function (c) { return !c.share_token && !c.archived_at && (!cid || c.id === cid) && sk.indexOf(c.id) === -1 && (cid || !c.created_at || new Date(c.created_at).getTime() > weekAgo) && !gone["l" + c.id]; }).slice(0, 3).forEach(function (c) {
        rows.push(row("l" + c.id, "🔗", "<b><bdi>" + esc(c.name) + "</bdi></b> · " + esc(T("has no page link yet — send it so they can book and pay", "لسه ملوش لينك صفحة — ابعتهوله عشان يحجز ويدفع")), btn("link", T("Send link", "ابعت اللينك"), "btn--primary", c.id) + btn("nolink", T("Not now", "مش دلوقتي"), "", c.id)));
        n++;
      });
      box.hidden = !rows.length;
      if (!rows.length) { box.innerHTML = ""; return; }
      // a long list shows its first few; the rest one tap away
      if (rows.length > 5 && !d.all) rows = rows.slice(0, 4).concat([row("more", "⋯", esc(T((rows.length - 4) + " more waiting", "كمان " + (rows.length - 4) + " مستنيين")), btn("more", T("Show all", "اعرض الكل")))]);
      box.innerHTML = '<h2 class="wait__h"><span aria-hidden="true">⏳</span> ' + esc(T("Waiting for you", "مستنياك")) + ' <span class="count">' + n + '</span></h2><div class="wait__list"></div>';
      var list2 = box.querySelector(".wait__list");
      rows.forEach(function (r) { if (typeof r === "string") list2.insertAdjacentHTML("beforeend", r); else list2.appendChild(r); });
    }
    /* the answer to "did it happen?", from the strip or from the lesson's own card; Undo for a few seconds */
    function answer(m, a) {
        var id = m.meeting_id, h = Math.max(0.25, Math.round((m.duration_min || 60) / 15) / 4), first = firstName(m.client_name) || m.client_name;
        var go = function (who) {
          later({
            msg: who === "held" ? T("✓ Logged: " + fmtH(h) + " used", "✓ اتسجّلت: اتخصم " + fmtH(h)) : who === "client" ? T(fmtH(h) + " used — " + first + " missed it", "اتخصم " + fmtH(h) + " — " + first + " غاب") : T("No hours used · +7 days on their package", "مفيش خصم · +7 أيام على باقته"),
            apply: function () { drop("m" + id); }, revert: function () { back("m" + id); },
            commit: function () { return api("/api/sessions?resource=estate&part=missed", { method: "POST", body: { meeting_id: id, who: who, days: 7 }, keepalive: true }); },
            done: function () { d.missed = d.missed.filter(function (x) { return x.meeting_id !== id; }); load(); if (state.route === "client" && state.clientId === m.client_id) openClient(m.client_id); else if (state.route !== "client") loadClients(true); },
          });
        };
        if (a === "held") return go("held");
        return ask(T("Who cancelled it?", "مين اللي لغاها؟"), whenBoth(new Date(m.starts_at), m.client_timezone || m.timezone), [
          { value: "client", label: "🙋 " + T(first + " missed it or cancelled late (" + fmtH(h) + " used)", first + " غاب أو لغى متأخر (" + fmtH(h) + " بتتخصم)"), cls: "btn--primary" },
          { value: "me", label: "🧑‍🏫 " + T("I cancelled (no hours, +7 days)", "أنا اللي لغيت (مفيش خصم، +7 أيام)") },
          { value: "cancel", label: T("Back", "رجوع"), cls: "btn--link" },
        ]).then(function (v) { if (v) go(v); });
    }
    function onClick(ev) {
      var b = ev.target.closest("[data-wa]"); if (!b) return;
      var a = b.getAttribute("data-wa"), k = b.getAttribute("data-k"), id = Number(k);
      if (a === "held" || a === "missed") {
        var m = d.missed.filter(function (x) { return x.meeting_id === id; })[0]; if (m) answer(m, a);
        return;
      }
      if (a === "more") { d.all = true; return renderWait(); }
      if (a === "later") { var s = later2(); s.push(id); try { sessionStorage.setItem("admin.later", JSON.stringify(s)); } catch (e) {} renderWait(); return toast(T("OK — it waits until your next visit.", "تمام — هتستنى لحد زيارتك الجاية.")); }
      if (a === "reply") { var x = (window.__inboxRows || []).filter(function (i) { return i.id === id; })[0]; if (x && aportal.chat) aportal.chat(x); return; }
      if (a === "portal") { clientTab("portal"); return $("#portalCard").scrollIntoView({ behavior: reduced() ? "auto" : "smooth", block: "start" }); }
      if (a === "sok" || a === "sno") { var sx = d.sugg.filter(function (y) { return y.id === id; })[0]; if (!sx) return; b.disabled = true; return decideSuggestion(sx, a === "sok"); }
      if (a === "all" || a === "none") {
        b.disabled = true;
        return api("/api/ideas?suggest=decide_all", { method: "POST", body: { kind: k, ok: a === "all" } }).then(function (r) {
          toast(a === "all" ? T("✓ " + r.decided + " approved" + (r.failed ? " · " + r.failed + " try again" : ""), "✓ اتوافق على " + r.decided + (r.failed ? " · " + r.failed + " جرّب تاني" : "")) : T("✓ All declined", "✓ اترفضوا كلهم"));
          load();
        }).catch(function (e) { toast(e.message, true); b.disabled = false; });
      }
      if (a === "link") return shareLink(state.clients.filter(function (c) { return c.id === id; })[0] || (state.detail && state.detail.client));
      if (a === "nolink") { var sk = skipLinks(); sk.push(id); try { localStorage.setItem("admin.linkSkip", JSON.stringify(sk)); } catch (e) {} return renderWait(); }
    }
    ["#waitHome", "#waitList", "#waitClient"].forEach(function (s) { $(s).addEventListener("click", onClick); });
    return { load: load, render: render, drop: drop, back: back, reqBox: reqBox, data: d, answer: answer };
  })();
  function renderWait() { wait.render(); }
  document.addEventListener("pointerdown", function (ev) {
    document.querySelectorAll("details.pkc__more[open]").forEach(function (d) { if (!d.contains(ev.target)) d.open = false; });
  });

  /* ---------------- 🔗 their page link: the phone's share sheet, or copy (#43) ---------------- */
  function shareLink(c) {
    if (!c) return;
    var ready = c.share_token ? Promise.resolve(c.share_token)
      : api("/api/clients?id=" + c.id + "&share=create", { method: "POST", body: {} }).then(function (r) { c.share_token = r.token; if (state.detail && state.detail.client.id === c.id) state.detail.client.share_token = r.token; return r.token; });
    return ready.then(function (token) {
      var url = location.origin + "/c/" + token, first = firstName(c.name) || "";
      var text = T("Hi " + first + "! Here is your page — book lessons, see your hours and pay:", "أهلاً " + first + "! دي صفحتك — احجز حصصك وشوف ساعاتك وادفع:");
      renderWait();
      if (state.detail && state.detail.client.id === c.id) { $("#btnRevokeShare").hidden = false; $("#btnPreviewClient").hidden = false; }
      if (navigator.share) return navigator.share({ title: T("Your page", "صفحتك"), text: text, url: url }).catch(function (e) { if (e && e.name !== "AbortError") copyLink(url); });
      return copyLink(url);
    }).catch(function (e) { toast(e.message, true); });
  }
  function copyLink(url) {
    return (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(
      function () { toast(T("Their page link is copied ✓ — paste it in WhatsApp.", "لينك صفحته اتنسخ ✓ — الزقه في واتساب.")); },
      function () { prompt(T("Copy their page link:", "انسخ لينك صفحته:"), url); });
  }

  /* ---------------- ⋯ one menu on every view (#9, the same as /time) ---------------- */
  var moreMenu = $("#moreMenu"), moreBtn = null;
  function menuItems() { return Array.prototype.filter.call(moreMenu.querySelectorAll(".more__item"), function (x) { return !x.hidden && !x.closest("[hidden]"); }); }
  function syncMenu() {
    moreMenu.querySelector(".more__lang").textContent = I18N.ar ? "English" : "عربي";
    var snd = document.querySelector("#topActions .go-sound"), si = moreMenu.querySelector('[data-more="sound"]');
    si.hidden = !snd;
    if (snd) {
      var on = snd.textContent.indexOf("🔇") === -1;
      si.querySelector(".more__ico").textContent = on ? "🔊" : "🔇";
      si.querySelector(".more__txt").textContent = on ? T("Sound: on", "الصوت: شغال") : T("Sound: off", "الصوت: مقفول");
    }
    var light = document.documentElement.getAttribute("data-theme") === "light", ti = moreMenu.querySelector('[data-more="theme"]');
    ti.querySelector(".more__ico").textContent = light ? "☀️" : "🌙";
    ti.querySelector(".more__txt").textContent = light ? T("Theme: light", "الثيم: فاتح") : T("Theme: dark", "الثيم: غامق");
    moreMenu.querySelector('[data-only="client"]').hidden = state.route !== "client" || !state.detail;
  }
  function openMenu(btn) {
    moreBtn = btn;
    btn.parentNode.appendChild(moreMenu);
    syncMenu();
    moreMenu.hidden = false;
    btn.setAttribute("aria-expanded", "true");
    var first = menuItems()[0];
    if (first) first.focus({ preventScroll: true });
  }
  function closeMenu(refocus) {
    if (!moreMenu || moreMenu.hidden) return;
    moreMenu.hidden = true;
    if (moreBtn) { moreBtn.setAttribute("aria-expanded", "false"); if (refocus) moreBtn.focus({ preventScroll: true }); }
  }
  document.querySelectorAll("[data-more-btn]").forEach(function (b) {
    b.addEventListener("click", function () { if (moreMenu.hidden || moreBtn !== b) openMenu(b); else closeMenu(false); });
  });
  document.addEventListener("pointerdown", function (ev) { if (!moreMenu.hidden && !ev.target.closest(".more")) closeMenu(false); });
  moreMenu.addEventListener("keydown", function (ev) {
    var items = menuItems(), i = items.indexOf(document.activeElement);
    if (ev.key === "ArrowDown") { ev.preventDefault(); items[(i + 1) % items.length].focus(); }
    else if (ev.key === "ArrowUp") { ev.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
    else if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); closeMenu(true); }
    else if (ev.key === "Tab") closeMenu(false);
  });
  moreMenu.addEventListener("click", function (ev) {
    var it = ev.target.closest(".more__item"); if (!it) return;
    var what = it.getAttribute("data-more");
    if (what === "lang") { var sw = $("#langSwitch"); if (sw) sw.click(); else I18N.set(I18N.ar ? "en" : "ar"); return; }
    if (what === "sound") { var snd = document.querySelector("#topActions .go-sound"); if (snd) snd.click(); syncMenu(); return; }
    if (what === "theme") { $("#btnTheme").click(); syncMenu(); return; }
    closeMenu(false);
    if (what === "settings") return openSettings(true);
    if (what === "calendar") return openCalendar();
    if (what === "keys") return openKeys();
    if (what === "logout") return logout();
  });
  // the phone's bar takes the page colour (#131c31 dark, the light page colour in light)
  if (window.Theme && Theme.onChange) {
    var paintBar = function (t) { var m = document.querySelector('meta[name="theme-color"]'); if (m) m.setAttribute("content", t === "light" ? "#f3f5fa" : "#131c31"); };
    Theme.onChange(paintBar); paintBar(Theme.current());
  }

  /* ---------------- ⌨️ keys (#25): / search · b book · r record · h add hours · Esc close ---------------- */
  var keysDlg = document.createElement("dialog");
  keysDlg.className = "dialog keysdlg"; keysDlg.setAttribute("aria-labelledby", "keysTitle");
  document.body.appendChild(keysDlg);
  function openKeys() {
    var k = function (key, en, ar) { return "<li><kbd>" + key + "</kbd><span>" + esc(T(en, ar)) + "</span></li>"; };
    keysDlg.innerHTML = '<h2 id="keysTitle">⌨️ ' + esc(T("Keys", "الاختصارات")) + '</h2><ul class="keys">' +
      k("/", "Search clients", "دوّر في العملاء") + k("B", "Book a lesson (on a client)", "احجز حصة (جوه عميل)") + k("R", "Record a lesson (on a client)", "سجّل حصة (جوه عميل)") +
      k("H", "Add hours (on a client)", "ضيف ساعات (جوه عميل)") + k("Esc", "Close what is open", "اقفل اللي مفتوح") + "</ul>" +
      '<div class="dialog__actions"><button type="button" class="btn btn--primary" value="ok">' + esc(T("Got it", "تمام")) + "</button></div>";
    keysDlg.showModal();
  }
  keysDlg.addEventListener("click", function (ev) { if (ev.target === keysDlg || ev.target.closest("button[value]")) keysDlg.close(); });
  function typing(t) { return !!(t && t.closest && (t.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]') || t.isContentEditable)); }
  document.addEventListener("keydown", function (ev) {
    if (ev.metaKey || ev.ctrlKey || ev.altKey || ev.defaultPrevented) return;
    if (ev.key === "Escape") {
      if (!moreMenu.hidden) return closeMenu(true);
      if (document.querySelector("dialog[open]")) return;   // the dialog closes itself
      if (!$("#addClientCard").hidden) return addClientCard(false);
      if (state.route === "client") { if (!$("#meetingForm").hidden) return closeMeetingForm(); if (!$("#addPackageForm").hidden || !$("#addSessionForm").hidden) return foldForms(); }
      return;
    }
    if (typing(ev.target) || document.querySelector("dialog[open]") || !$("#view-login").hidden) return;
    var k = ev.key.toLowerCase();
    if (k === "/") {
      ev.preventDefault();
      if (state.route !== "clients") nav({ name: "clients" }, true);
      setTimeout(function () { listTab("clients"); $("#clientSearch").focus(); }, 30);
      return;
    }
    if (state.route !== "client" || !state.detail) return;
    var act = { b: "book", r: "record", h: "hours" }[k];
    if (act) { ev.preventDefault(); quick(act); }
  });

  /* ---------------- 🕐 clock-face time picker (owner, 2026-12-01: "time clock design to choose from") ----------------
     The real <input type=time> stays (the wizard checks it); this dial writes into it. */
  var clock = (function () {
    var input = $("#meetingForm").elements.time, btn = $("#clockBtn"), dlg = $("#clockDialog");
    var h = 9, m = 0, pm = false, mode = "h";
    var two = function (n) { return (n < 10 ? "0" : "") + n; };
    var label = function (v) {
      if (!/^\d{2}:\d{2}$/.test(v || "")) return T("Pick a time", "اختار الوقت");
      var H = Number(v.slice(0, 2)), M = v.slice(3);
      return ((H % 12) || 12) + ":" + M + " " + (H < 12 ? T("AM", "ص") : T("PM", "م"));
    };
    function refresh() { $("#clockBtnText").textContent = label(input.value); btn.classList.toggle("is-set", !!input.value); }
    function draw() {
      var R = 108, C = 130, val = mode === "h" ? h : m;
      var items = mode === "h" ? [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] : [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];
      var ang = mode === "h" ? (h % 12) * 30 : m * 6;
      var hx = C + 82 * Math.sin(ang * Math.PI / 180), hy = C - 82 * Math.cos(ang * Math.PI / 180);
      dlg.innerHTML =
        '<div class="clk__top"><button type="button" class="clk__seg' + (mode === "h" ? " on" : "") + '" data-clk="mode-h">' + two((h % 12) || 12) + '</button><span class="clk__colon">:</span>' +
        '<button type="button" class="clk__seg' + (mode === "m" ? " on" : "") + '" data-clk="mode-m">' + two(m) + '</button>' +
        '<span class="clk__ampm"><button type="button" class="' + (!pm ? "on" : "") + '" data-clk="am">' + T("AM", "ص") + '</button><button type="button" class="' + (pm ? "on" : "") + '" data-clk="pm">' + T("PM", "م") + "</button></span></div>" +
        '<p class="clk__hint muted">' + (mode === "h" ? T("Tap the hour", "دوس على الساعة") : T("Now the minutes", "دلوقتي الدقايق")) + "</p>" +
        '<svg class="clk__face" viewBox="0 0 260 260" data-clk="face"><circle cx="130" cy="130" r="126" class="clk__bg"/>' +
        '<line x1="130" y1="130" x2="' + hx.toFixed(1) + '" y2="' + hy.toFixed(1) + '" class="clk__hand"/><circle cx="130" cy="130" r="5" class="clk__pin"/>' +
        '<circle cx="' + hx.toFixed(1) + '" cy="' + hy.toFixed(1) + '" r="19" class="clk__knob"/>' +
        items.map(function (n, i) {
          var a = i * 30 * Math.PI / 180, x = C + R * Math.sin(a) - 0, y = C - R * Math.cos(a);
          x = C + 82 * Math.sin(a); y = C - 82 * Math.cos(a);
          var on = mode === "h" ? ((h % 12) || 12) === n : m === n;
          return '<text x="' + x.toFixed(1) + '" y="' + (y + 5).toFixed(1) + '" class="clk__num' + (on ? " on" : "") + '">' + (mode === "m" ? two(n) : n) + "</text>";
        }).join("") + "</svg>" +
        '<div class="clk__quick">' + ["09:00", "12:00", "15:00", "18:00", "19:00", "20:00", "21:00"].map(function (q) { return '<button type="button" class="chip" data-clk-q="' + q + '">' + label(q) + "</button>"; }).join("") + "</div>" +
        '<div class="dialog__actions"><button type="button" class="btn btn--ghost" data-clk="cancel">' + T("Cancel", "إلغاء") + '</button><button type="button" class="btn btn--primary" data-clk="ok">' + T("Set time", "تمام") + "</button></div>";
    }
    function pick(ev) {
      var svg = dlg.querySelector(".clk__face"); if (!svg) return;
      var r = svg.getBoundingClientRect(), x = ev.clientX - (r.left + r.width / 2), y = ev.clientY - (r.top + r.height / 2);
      var deg = (Math.atan2(x, -y) * 180 / Math.PI + 360) % 360;
      if (mode === "h") h = (Math.round(deg / 30) % 12) || 12; else m = (Math.round(deg / 6) % 60);
      if (mode === "m") m = Math.round(m / 5) * 5 % 60;
      draw();
    }
    var dragging = false;
    dlg.addEventListener("pointerdown", function (ev) { if (ev.target.closest(".clk__face")) { dragging = true; pick(ev); ev.preventDefault(); } });
    dlg.addEventListener("pointermove", function (ev) { if (dragging) pick(ev); });
    dlg.addEventListener("pointerup", function () { if (dragging) { dragging = false; if (mode === "h") { mode = "m"; draw(); } } });
    dlg.addEventListener("click", function (ev) {
      var q = ev.target.closest("[data-clk-q]");
      if (q) { var v = q.getAttribute("data-clk-q"); h = (Number(v.slice(0, 2)) % 12) || 12; m = Number(v.slice(3)); pm = Number(v.slice(0, 2)) >= 12; return draw(); }
      var b = ev.target.closest("[data-clk]"); if (!b) { if (ev.target === dlg) dlg.close(); return; }
      var a = b.getAttribute("data-clk");
      if (a === "mode-h") mode = "h"; else if (a === "mode-m") mode = "m";
      else if (a === "am") pm = false; else if (a === "pm") pm = true;
      else if (a === "cancel") return dlg.close();
      else if (a === "ok") {
        input.value = two((h % 12) + (pm ? 12 : 0)) + ":" + two(m);
        input.dispatchEvent(new Event("input", { bubbles: true })); input.dispatchEvent(new Event("change", { bubbles: true }));
        refresh(); dlg.close(); return;
      }
      draw();
    });
    btn.addEventListener("click", function () {
      var v = input.value;
      if (/^\d{2}:\d{2}$/.test(v)) { var H = Number(v.slice(0, 2)); h = (H % 12) || 12; m = Number(v.slice(3)); pm = H >= 12; }
      else { h = 7; m = 0; pm = true; }
      mode = "h"; draw(); dlg.showModal();
    });
    input.addEventListener("change", refresh); input.addEventListener("input", refresh);
    $("#meetingForm").addEventListener("reset", function () { setTimeout(refresh, 0); });
    refresh();
    return { refresh: refresh };
  })();

  /* several lecture files at once: one lecture each, ordered by name (lecture-1, lecture-2 …) */
  $("#lectureFiles").setAttribute("accept", Files.accept);
  $("#lectureFiles").addEventListener("change", function () {
    var files = Array.prototype.slice.call(this.files || []).sort(function (a, b) { return a.name.localeCompare(b.name, undefined, { numeric: true }); });
    var bad = files.map(Files.check).filter(Boolean)[0];
    if (bad) { toast(bad, true); this.value = ""; return; }
    files.forEach(function (f) {
      var empty = state.lectures.filter(function (l) { return !l.file; })[0];
      var t = f.name.replace(/\.[a-z0-9]+$/i, "");
      if (empty) { empty.file = f; if (!empty.title) empty.title = t; } else state.lectures.push({ title: t, file: f });
    });
    this.value = "";
    renderLectures(); if (state.seriesPlan) renderSeries(state.seriesPlan);
  });

  /* 🎥 Google Meet instead of Zoom (owner, 2026-12-02): an empty link becomes a Meet link when the meeting syncs */
  (function () {
    var f = $("#meetingForm"), note = $("#meetAutoNote"), btn = $("#btnMeetAuto");
    var sync = function () { var empty = !f.elements.link.value.trim(); note.hidden = !empty; btn.setAttribute("aria-pressed", String(empty)); };
    btn.addEventListener("click", function () { f.elements.link.value = ""; f.elements.link.dispatchEvent(new Event("input", { bubbles: true })); sync(); });
    f.elements.link.addEventListener("input", sync);
    f.addEventListener("reset", function () { setTimeout(sync, 0); });
    new MutationObserver(sync).observe(f, { attributes: true, attributeFilter: ["hidden"] });
  })();

  /* 🧾 the review before every booking (owner, 2026-12-01: "a pop up every time I schedule, showing
     what it conflicts with"): each session, for you and for them, its lecture, its credit, and
     what in your Time page it overlaps. Resolves true to book. */
  function reviewBooking(plan, body) {
    return new Promise(function (resolve) {
      var dlg = $("#bookDialog"), tz = myZone(), theirs = body.timezone, name = firstName(state.detail.client.name) || T("Client", "العميل");
      var list = (plan && plan.occurrences) || [{ starts_at: (Meet.zonedToUtc(body.local, theirs) || new Date()).toISOString(), covered: true, clashes: null }];
      var hit = list.filter(function (o) { return o.clashes && o.clashes.length; }).length;
      var t = function (d, z) { return Meet.fmt(d, z, { weekday: "short", day: "numeric", month: "short" }) + " · " + Meet.fmtTime(d, z); };
      dlg.innerHTML =
        '<h2 id="bookTitle">🧾 ' + T("Review before booking", "راجع قبل الحجز") + "</h2>" +
        '<p class="book__sum ' + (hit ? "bad" : "ok") + '">' + (hit
          ? "⚠️ " + T(hit + " of " + list.length + " session" + (list.length === 1 ? "" : "s") + " overlap your schedule", hit + " من " + list.length + " متداخلين مع جدولك")
          : plan ? "✅ " + T("No overlaps with your schedule", "مفيش تداخل مع جدولك") : "ℹ️ " + T("Couldn't check your schedule — the server will check when you book", "مقدرتش أشيّك على جدولك — السيرفر هيشيّك وقت الحجز")) + "</p>" +
        '<ol class="book__list">' + list.map(function (o, i) {
          var d = new Date(o.starts_at), lec = body.repeat ? lectureFor(i) : lectureFor(0);
          return '<li class="' + (o.clashes && o.clashes.length ? "is-bad" : "") + '"><div class="book__when"><b>' + esc(t(d, tz)) + "</b>" +
            (theirs !== tz ? '<small class="muted">' + esc(name) + ": " + esc(t(d, theirs)) + "</small>" : "") + "</div>" +
            (lec ? '<div class="book__lec">📚 ' + esc(lec) + "</div>" : "") +
            (o.covered === false ? '<span class="badge badge--warn">' + T("no credit", "مفيش رصيد") + "</span>" : "") +
            (o.clashes && o.clashes.length ? '<ul class="book__clash">' + o.clashes.map(function (c) {
              return "<li>" + (CLASH_ICON[c.kind] || "•") + " " + T("Overlaps ", "متداخل مع ") + "<b>" + esc(c.title) + '</b> <span dir="ltr">' + esc(c.from + "–" + c.to) + "</span></li>";
            }).join("") + "</ul>" : "") + "</li>";
        }).join("") + "</ol>" +
        '<div class="dialog__actions"><button type="button" class="btn btn--ghost" value="back">' + T("← Change", "← غيّر") + "</button>" +
        '<button type="button" class="btn btn--primary" value="go">' + (hit ? T("Book anyway", "احجز برضه") : T("Book " + (list.length > 1 ? list.length + " sessions" : "it"), list.length > 1 ? "احجز " + list.length + " جلسات" : "احجزه")) + "</button></div>";
      var done = function (v) { dlg.removeEventListener("click", onClick); dlg.removeEventListener("close", onClose); if (dlg.open) dlg.close(); resolve(v); };
      var onClick = function (ev) { var b = ev.target.closest("button[value]"); if (b) done(b.value === "go"); else if (ev.target === dlg) done(false); };
      var onClose = function () { done(false); };
      dlg.addEventListener("click", onClick); dlg.addEventListener("close", onClose);
      dlg.showModal();
    });
  }

  /* Each lecture with a file goes up in pieces first; returns the list the API takes. */
  function uploadLectures(btn) {
    var out = [], i = 0, list = state.lectures;
    var next = function () {
      if (i >= list.length) return Promise.resolve(out);
      var l = list[i], k = i++;
      var item = { title: (l.title || "").trim() };
      out.push(item);
      if (!l.file) return next();
      return Files.upload(l.file, function (p) { btn.textContent = T("Uploading lecture " + (k + 1) + ": " + p + "%…", "بيرفع محاضرة " + (k + 1) + ": " + p + "%…"); })
        .then(function (id) { item.file_upload_id = id; item.file_name = l.file.name; return next(); });
    };
    return next();
  }

  $("#meetingForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var form = this;
    var btn = $("#btnMeetingSubmit");
    var editingId = state.editingMeetingId;
    var body = meetingBody();
    var rule = repeatRule();
    if (rule) body.repeat = rule;
    var label = btn.textContent;
    var seen = rule ? state.seriesPlan : state.singlePlan;
    if (btn.disabled) return;
    reviewBooking(seen, body).then(function (go) {
    if (!go) return;
    // only what you were shown and confirmed is let through; with no preview the server still checks
    if (seen) body.allow_overlap = true;
    if (!editingId && state.bookKey) body.client_key = state.bookKey;
    busy(btn, true);
    var send = function () {
      return editingId
        ? api("/api/sessions?resource=meetings&id=" + editingId, { method: "PATCH", body: body })
        : api("/api/sessions?resource=meetings", { method: "POST", body: body });
    };
    // 409s that need a yes from you: an overlap, or more than their hours cover (#12)
    var retry = function (e) {
      var d2 = e.data || {};
      if (e.status === 409 && d2.beyond) {
        return askYes(T("More than their hours", "أكتر من ساعاته"), T("This goes beyond their hours — book anyway (unpaid)? It shows as unpaid until they buy more.", "ده أكتر من الساعات اللي معاه — تحجز برضه (من غير دفع)؟ هيظهر «مش مدفوع» لحد ما يشتري."),
          T("Book anyway", "احجز برضه")).then(function (yes) { if (!yes) throw null; body.beyond_credit = true; return send().catch(retry); });
      }
      if (e.status === 409 && d2.overlap && !body.allow_overlap) {
        return askYes(T("It overlaps", "فيه تداخل"), e.message, T("Book anyway", "احجز برضه")).then(function (yes) { if (!yes) throw null; body.allow_overlap = true; return send().catch(retry); });
      }
      if (e.status === 409 && d2.pending) return new Promise(function (res) { setTimeout(res, 1200); }).then(function () { return send().catch(retry); });
      throw e;
    };
    uploadLectures(btn).then(function (lectures) {
      btn.textContent = T("Saving…", "بيتحفظ…");
      if (rule) body.lectures = lectures;
      else if (lectures[0]) {
        body.lecture = lectures[0];
        if (lectures[0].title) body.topic = lectures[0].title;
      }
      if (editingId && state.removeLecture) body.remove_lecture = true;
      return send().catch(retry);
    })
      .then(function (r) {
        var made = r.meetings || [r.meeting];
        var ids = made.map(function (m) { return m.id; });
        state.bookKey = null;
        state.detail.meetings = state.detail.meetings
          .filter(function (m) { return ids.indexOf(m.id) === -1; })
          .concat(made);
        state.detail.client.timezone = made[0].timezone;
        toast(editingId ? T("Lesson updated ✓", "الحصة اتحدّثت ✓")
          : made.length > 1 ? T(made.length + " lessons booked ✓", I18N.N(made.length, "lesson", "lessons", ["حصة واحدة", "حصتين", "حصص", "حصة"]) + " اتحجزت ✓") : T("Lesson booked ✓", "الحصة اتحجزت ✓"));
        closeMeetingForm();
        if (state.clientId) openClient(state.clientId);   // the balance line counts the new lesson
      })
      .catch(function (e) { if (e) toast(e.message, true); })
      .finally(function () { busy(btn, false); btn.textContent = label; });
    });
  });

  $("#meetingsCard").addEventListener("click", function (ev) {
    var btn = ev.target.closest("[data-act]");
    if (!btn) return;
    var m = meetingById(Number(btn.closest(".meet").getAttribute("data-id")));
    if (!m) return;
    var act = btn.getAttribute("data-act");
    if (act === "edit") return openMeetingForm(m);
    if (act === "reschedule") return openMeetingForm(m, true);
    if (act === "copy") {
      return navigator.clipboard.writeText(m.link).then(
        function () { toast(T("Meeting link copied ✓", "لينك الاجتماع اتنسخ ✓")); },
        function () { prompt(T("Copy the meeting link:", "انسخ لينك الاجتماع:"), m.link); }
      );
    }
    if (act === "record") {
      // a meeting that happened becomes a session record, which is what uses hours
      stopEditSession();
      recordDefaults(m);
      Go.wizard.review($("#addSessionForm"));
      unfold("addSessionForm");
      return;
    }
    if (act === "done") return doneOne(m);
    if (act === "missed") {
      var c = state.detail.client;
      return wait.answer({ meeting_id: m.id, client_id: c.id, client_name: c.name, starts_at: m.starts_at, duration_min: m.duration_min, timezone: m.timezone, client_timezone: c.timezone }, "missed");
    }
    if (act === "delete") {
      cancelMeeting(m, state.detail.meetings, function (gone) {
        state.detail.meetings = state.detail.meetings.filter(function (x) { return gone.indexOf(x.id) === -1; });
        state.agenda = state.agenda.filter(function (x) { return gone.indexOf(x.id) === -1; });
        if (gone.indexOf(state.editingMeetingId) !== -1) closeMeetingForm();
        else renderMeetings();
      });
    }
  });

  // "in 2h 15m" goes stale; so does "today" at midnight
  setInterval(function () {
    if (document.hidden) return;
    if (!$("#view-client").hidden && $("#meetingForm").hidden) renderMeetings();
    if (!$("#view-list").hidden) { renderAgenda(); }
  }, 60000);

  // 👁 see their page the way they see it (owner, 2026-12-21)
  $("#btnPreviewClient").addEventListener("click", function () {
    var c = state.detail && state.detail.client;
    if (c && c.share_token) window.open("/share.html?token=" + encodeURIComponent(c.share_token) + "&preview=1", "_blank", "noopener");
  });
  $("#btnShare").addEventListener("click", function () { shareLink(state.detail && state.detail.client); });

  $("#btnRevokeShare").addEventListener("click", function () {
    if (!confirm(T("Close the client's page link?\n\nThey can't open their page any more, and a new link will be different: their calendar subscription, the installed app and the links in old emails stop working.",
      "تقفل لينك صفحة العميل؟\n\nمش هيقدر يفتح صفحته تاني، ولو عملت لينك جديد هيبقى مختلف: التقويم اللي مشترك فيه، والتطبيق اللي نزّله، واللينكات اللي في الإيميلات القديمة هيبطلوا يشتغلوا."))) return;
    var btn = this;
    busy(btn, true);
    api("/api/clients?id=" + state.clientId + "&share=revoke", { method: "POST", body: {} })
      .then(function () {
        state.detail.client.share_token = null;
        $("#btnRevokeShare").hidden = true;
        toast(T("Client page link closed", "لينك صفحة العميل اتقفل"));
      })
      .catch(function (e) { toast(e.message, true); })
      .finally(function () { busy(btn, false); });
  });

  $("#btnPhoto").addEventListener("click", function () { $("#photoInput").click(); });

  $("#photoInput").addEventListener("change", function () {
    var input = this;
    var file = input.files[0];
    if (!file) return;
    var btn = $("#btnPhoto");
    // the picker leaves the hidden input focused, and a phone then scrolls to it
    input.blur();
    var hold = keepPlace();
    Go.play("coin"); // the picture was chosen: the same sound the drop box makes
    busy(btn, true);
    squarePhoto(file, 320, 0.82)
      .then(function (photo) {
        return api("/api/clients?id=" + state.clientId, { method: "PATCH", body: { photo: photo } });
      })
      .then(function () {
        toast(T("Photo saved ✓", "الصورة اتحفظت ✓"));
        // the new picture arrives with a little party around it
        var r = btn.getBoundingClientRect();
        Go.burst(r.left + r.width / 2, r.top + r.height / 2, 18, ["📸", "✨"]);
        return openClient(state.clientId);
      })
      .catch(function (e) { toast(e.message, true); })
      .finally(function () { busy(btn, false); input.value = ""; if (hold) hold(); });
  });

  $("#btnRemovePhoto").addEventListener("click", function () {
    if (!confirm(T("Remove this client's photo?", "تشيل صورة العميل ده؟"))) return;
    var btn = this;
    busy(btn, true);
    api("/api/clients?id=" + state.clientId, { method: "PATCH", body: { photo: "" } })
      .then(function () { toast(T("Photo removed", "الصورة اتشالت")); return openClient(state.clientId); })
      .catch(function (e) { toast(e.message, true); })
      .finally(function () { busy(btn, false); });
  });

  $("#btnEditClient").addEventListener("click", function () {
    var form = $("#editClientForm");
    var c = state.detail.client;
    form.hidden = !form.hidden;
    if (!form.hidden) {
      ["name", "phone", "email", "gender", "nationality", "transaction_type", "notes"].forEach(function (k) {
        if (form.elements[k]) form.elements[k].value = c[k] || "";
      });
      // their clock is set here, on purpose (owner, 2026-12-21) — the lesson form no longer changes it
      Meet.fillZoneSelect(form.elements.client_tz, c.timezone || myZone(), [c.timezone || myZone(), myZone()]);
      Go.wizard.review(form);
      Go.play("open");
    }
  });
  $("#btnCancelEditClient").addEventListener("click", function () { $("#editClientForm").hidden = true; });

  $("#editClientForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var btn = this.querySelector("button[type=submit]");
    busy(btn, true);
    var fd = formData(this); fd.timezone = fd.client_tz; delete fd.client_tz;
    api("/api/clients?id=" + state.clientId, { method: "PATCH", body: fd })
      .then(function () { toast(T("Saved ✓", "اتحفظ ✓")); return openClient(state.clientId); })
      .catch(function (e) { toast(e.message, true); })
      .finally(function () { busy(btn, false); });
  });

  $("#btnDeleteClient").addEventListener("click", function () {
    var c = state.detail.client;
    if (!confirm(T('Delete "' + c.name + '" and ALL their purchases, sessions and scheduled meetings? This cannot be undone.', 'تمسح "' + c.name + '" وكل مشترياته وجلساته واجتماعاته المحجوزة؟ مفيش رجوع في ده.'))) return;
    api("/api/clients?id=" + state.clientId, { method: "DELETE" })
      .then(function () { toast(T("Client deleted", "العميل اتمسح")); return nav({ name: "clients" }, true, true); })
      .catch(function (e) {
        // someone who paid can't be deleted: offer the archive instead
        if (/Archive them instead/.test(e.message || "")) { if (confirm(T(e.message, "العميل ده عنده مدفوعات متسجّلة، فمينفعش يتمسح. تأرشفه بدل كده؟ صفحته هتتقفل ومدفوعاته وفواتيره هتفضل محفوظة."))) archiveClient(true); return; }
        toast(e.message, true);
      });
  });

  // 📦 archive (owner, 2026-12-21): out of the lists, page link closed, lessons still to come cancelled; records stay
  function archiveClient(sure) {
    var c = state.detail.client, back = !!c.archived_at;
    if (!sure && !confirm(back ? T('Bring "' + c.name + '" back to your active clients?', 'ترجّع "' + c.name + '" للعملاء الحاليين؟')
      : T('Archive "' + c.name + '"?\n\nTheir page link closes, the lessons still to come are cancelled and their open requests are withdrawn. Payments, invoices and history stay.',
        'تأرشف "' + c.name + '"؟\n\nلينك صفحته هيتقفل، والحصص الجاية هتتلغي، وطلباته المفتوحة هتتسحب. مدفوعاته وفواتيره وتاريخه هيفضلوا محفوظين.'))) return;
    api("/api/clients?id=" + state.clientId + "&archive=" + (back ? "0" : "1"), { method: "POST", body: {} })
      .then(function (r) {
        toast(back ? T("Back with your active clients ✓", "رجع للعملاء الحاليين ✓") : T("Archived ✓", "اتأرشف ✓") + (r.cancelled ? " · " + T(r.cancelled + " lessons cancelled", "اتلغى " + r.cancelled + " حصة") : ""));
        state.listFilter = "all";
        return nav({ name: "clients" }, true, true);
      })
      .catch(function (e) { toast(e.message, true); });
  }
  $("#btnArchiveClient").addEventListener("click", function () { archiveClient(false); });
  $("#listFilter").addEventListener("click", function (ev) {
    var b = ev.target.closest("[data-lf]"); if (!b) return;
    state.listFilter = b.getAttribute("data-lf"); renderClientGrid(true);
    if (window.Motion) Motion.enter(document.querySelectorAll("#clientGrid > .client-card"));
  });
  // 👥 clients / 💰 packages & prices
  function listTab(k) {
    $("#view-list").setAttribute("data-ltab", k);
    document.querySelectorAll("#listTabs [data-ltab]").forEach(function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-ltab") === k)); });
    if (window.Motion) { Motion.pill($("#listTabs")); Motion.enter(document.querySelectorAll(k === "sell" ? "#packsCard" : "#view-list > .agenda, #view-list > .card:not(#packsCard):not([hidden]), #clientGrid > .client-card")); }
  }
  $("#listTabs").addEventListener("click", function (ev) { var b = ev.target.closest("[data-ltab]"); if (!b) return; listTab(b.getAttribute("data-ltab")); if (b.getAttribute("data-ltab") === "stats") loadStats(); });

  /* 📊 my numbers as a teacher (owner, 2026-12-21): hours taught, money in, who's active — the last 12 months */
  /* AED for an amount in any currency, or null when there is no rate: the Gulf pegs always, the rest from live rates */
  function toAED() {
    var fx = state.fx || {}, aedUsd = fx.aed || 3.6725;
    var perUsd = { USD: 1, AED: aedUsd, SAR: fx.sar || 3.75, QAR: 3.64, OMR: 0.3845, BHD: 0.376, JOD: 0.709 };
    if (fx.egp) perUsd.EGP = fx.egp;
    if (fx.eurusd) perUsd.EUR = 1 / fx.eurusd;
    return function (n, cur) { var r = perUsd[String(cur || "").toUpperCase()]; return r ? (n / r) * aedUsd : null; };
  }
  function loadStats() {
    var box = $("#statsCard");
    if (!state.stats) box.innerHTML = '<div class="card"><p class="muted center">' + esc(T("Loading…", "بيحمّل…")) + "</p></div>";
    // rates to put every currency in AED (audit #28); without them the pegged ones still convert
    if (!state.fx) api("/api/ideas?finance=fx").then(function (r) { state.fx = r; if (state.stats) renderStats(); }).catch(function () { state.fx = {}; });
    return api("/api/clients?stats=1").then(function (d) { state.stats = d; renderStats(); }).catch(function (e) { box.innerHTML = '<div class="card"><p class="muted">' + esc(e.message) + "</p></div>"; });
  }
  function renderStats() {
    var d = state.stats; if (!d) return;
    var box = $("#statsCard"), loc = T("en-GB", "ar-EG");
    var months = [], t = todayISO().slice(0, 7), y = +t.slice(0, 4), m = +t.slice(5, 7);
    for (var i = 11; i >= 0; i--) { var mm = m - i, yy = y; while (mm < 1) { mm += 12; yy--; } months.push(yy + "-" + String(mm).padStart(2, "0")); }
    var name = function (k, long) { return new Date(k + "-15T12:00:00Z").toLocaleDateString(loc, long ? { month: "long", year: "numeric" } : { month: "short" }); };
    var at = function (rows, k, f) { var r = rows.filter(function (x) { return x.m === k; })[0]; return r ? Number(r[f]) || 0 : 0; };
    var taught = months.map(function (k) { return at(d.lessons, k, "taught"); });
    var lost = months.map(function (k) { return at(d.lessons, k, "lost"); });
    var active = months.map(function (k) { return at(d.lessons, k, "active"); });
    var joined = months.map(function (k) { return at(d.joined, k, "n"); });
    // money in AED (audit #28): every currency that can be converted is; any that cannot is named on its own — never "0 SAR"
    var aed = toAED(), conv = false;
    var inAed = function (x) { var v = aed(Number(x.amount), x.cur); if (v != null && x.cur !== "AED") conv = true; return v; };
    var curTot = {}; d.money.forEach(function (x) { if (aed(1, x.cur) == null) curTot[x.cur] = (curTot[x.cur] || 0) + Number(x.amount); });
    var curs = Object.keys(curTot).sort(function (a, b) { return curTot[b] - curTot[a]; }), main = "AED";
    var income = months.map(function (k) { return d.money.filter(function (x) { return x.m === k; }).reduce(function (s2, x) { var v = inAed(x); return s2 + (v || 0); }, 0); });
    var soldH = d.money.filter(function (x) { return aed(1, x.cur) != null; }).reduce(function (s2, x) { return s2 + Number(x.hours); }, 0);
    curTot[main] = d.money.reduce(function (s2, x) { var v = aed(Number(x.amount), x.cur); return s2 + (v || 0); }, 0);
    var unused = state.clients.filter(function (c) { return !c.archived_at; }).reduce(function (s2, c) { return s2 + Math.max(0, Number((c.totals || {}).available) || 0); }, 0);
    var now = 11, prev = 10;
    var delta = function (a, b) { if (!b) return a ? "↑" : ""; var p2 = Math.round(((a - b) / b) * 100); return p2 === 0 ? "=" : (p2 > 0 ? "↑ " : "↓ ") + Math.abs(p2) + "%"; };
    var money = function (n) { return (conv && n ? "≈ " : "") + Math.round(n).toLocaleString("en-US") + " " + main; };
    var tiles = [
      { k: T("Taught this month", "درّست الشهر ده"), v: fmtH(taught[now]), sub: delta(taught[now], taught[prev]) + T(" vs last month", " عن الشهر اللي فات"), cls: "tile--accent" },
      income[now] ? { k: T("Money in this month", "دخل الشهر ده"), v: money(income[now]), sub: delta(income[now], income[prev]) + T(" vs last month", " عن الشهر اللي فات"), cls: "tile--good" }
        : { k: T("Money in this month", "دخل الشهر ده"), v: "—", sub: T("nothing sold yet this month", "لسه مفيش بيع الشهر ده") },
      { k: T("Active clients", "عملاء نشطين"), v: String(active[now]), sub: T("had a lesson this month", "خدوا حصة الشهر ده") },
      { k: T("Booked ahead", "محجوز قدام"), v: fmtH(d.ahead.hours), sub: I18N.N(d.ahead.lessons, "lesson", "lessons", ["حصة", "حصتين", "حصص", "حصة"]) },
      { k: T("Sold, not taught yet", "اتباع ولسه ما اتدرّسش"), v: fmtH(unused), sub: T("hours your clients still have", "ساعات لسه مع عملائك") },
      { k: T("Lost this month", "راح الشهر ده"), v: fmtH(lost[now]), sub: T("late cancels & no-shows", "إلغاء متأخر وغياب"), cls: lost[now] > 0 ? "tile--warn" : "" },
    ];
    var best = taught.indexOf(Math.max.apply(null, taught)), totT = taught.reduce(function (a, b) { return a + b; }, 0), totI = income.reduce(function (a, b) { return a + b; }, 0);
    var facts = [];
    if (totT) facts.push("🏆 " + T("Best month: ", "أحسن شهر: ") + name(months[best], true) + " · " + fmtH(taught[best]));
    if (soldH) facts.push("💵 " + T("Average price: ", "متوسط سعر الساعة: ") + (Math.round((curTot[main] / soldH) * 10) / 10) + " " + main + T(" / hour", " / ساعة"));
    if (totT) facts.push("⏱ " + T("12 months: ", "آخر 12 شهر: ") + fmtH(totT) + T(" taught · ", " درّستهم · ") + money(totI));
    var lostAll = lost.reduce(function (a, b) { return a + b; }, 0);
    if (lostAll) facts.push("💔 " + T("Lost to late cancels: ", "راح في إلغاء متأخر: ") + fmtH(lostAll) + " (" + Math.round((lostAll / (lostAll + totT)) * 100) + "%)");
    if (conv) facts.push("💱 " + T("All money shown in AED (converted at today's rate)", "كل الفلوس بالدرهم (محوّلة بسعر النهارده)"));
    if (curs.length) facts.push("🌍 " + T("Also in ", "كمان بـ ") + curs.map(function (c) { return Math.round(curTot[c]).toLocaleString("en-US") + " " + c; }).join(" · "));
    var x = months.map(function (k) { return name(k); });
    box.innerHTML =
      '<div class="tiles stats__tiles">' + tiles.map(function (o) { return '<div class="tile ' + (o.cls || "") + '"><div class="tile__label">' + esc(o.k) + '</div><div class="tile__value">' + esc(o.v) + '</div><div class="tile__sub">' + esc(o.sub) + "</div></div>"; }).join("") + "</div>" +
      (facts.length ? '<div class="stats__facts">' + facts.map(function (f) { return "<span>" + esc(f) + "</span>"; }).join("") + "</div>" : "") +
      '<div class="stats__grid">' +
      barChart(T("Hours taught", "الساعات اللي درّستها"), x, [{ label: T("Taught", "اتدرّست"), cls: "s1", v: taught }, { label: T("Lost (late cancel / no-show)", "راحت (إلغاء متأخر / غياب)"), cls: "s2", v: lost }], fmtH) +
      barChart(T("Money in", "الفلوس اللي دخلت") + " · " + main, x, [{ label: main, cls: "s3", v: income }], function (n) { return Math.round(n).toLocaleString("en-US"); }) +
      barChart(T("Active clients", "العملاء النشطين"), x, [{ label: T("Had a lesson", "خدوا حصة"), cls: "s4", v: active }], String) +
      barChart(T("New clients", "عملاء جداد"), x, [{ label: T("Added", "اتضافوا"), cls: "s5", v: joined }], String) +
      "</div>";
    if (window.Motion) { box.querySelectorAll(".tile__value").forEach(function (v) { Motion.countUp(v, 900); }); Motion.enter(box.querySelectorAll(".tile, .sbar")); }
  }
  /* one bar chart in plain HTML: stacked when there are two series, a 2px gap between pieces,
     the latest month labelled, every month explained on hover or tap */
  function barChart(title, x, series, fmt) {
    var tot = x.map(function (_, i) { return series.reduce(function (s2, se) { return s2 + se.v[i]; }, 0); });
    var max = Math.max.apply(null, tot), top = niceTop(max);
    var cols = x.map(function (lab, i) {
      var tip = lab + " — " + series.map(function (se) { return se.label + ": " + fmt(se.v[i]); }).join(" · ");
      var segs = series.map(function (se) { return se.v[i] > 0 ? '<i class="sbar__seg ' + se.cls + '" style="height:' + (se.v[i] / top) * 100 + '%"></i>' : ""; }).join("");
      return '<div class="sbar__col' + (i === x.length - 1 ? " is-now" : "") + '" style="--i:' + i + '" tabindex="0" data-tip="' + esc(tip) + '"><div class="sbar__stack">' + segs + "</div>" +
        (i === x.length - 1 && tot[i] > 0 ? '<b class="sbar__val" style="bottom:' + Math.min(92, (tot[i] / top) * 100) + '%">' + esc(fmt(tot[i])) + "</b>" : "") + '<span class="sbar__x">' + esc(lab) + "</span></div>";
    }).join("");
    var grid = [1, 0.5, 0].map(function (f) { return '<span class="sbar__g" style="bottom:' + f * 100 + '%"><em>' + esc(fmt(top * f)) + "</em></span>"; }).join("");
    var legend = series.length > 1 ? '<div class="sbar__legend">' + series.map(function (se) { return '<span><i class="' + se.cls + '"></i>' + esc(se.label) + "</span>"; }).join("") + "</div>" : "";
    return '<div class="card sbar"><div class="card__head"><h2>' + esc(title) + "</h2>" + legend + "</div>" +
      (max > 0 ? '<div class="sbar__plot">' + grid + '<div class="sbar__cols">' + cols + "</div></div>" : '<p class="muted center">' + esc(T("Nothing yet.", "لسه مفيش.")) + "</p>") +
      '<div class="sbar__tip" hidden></div></div>';
  }
  function niceTop(n) { if (n <= 0) return 1; var p = Math.pow(10, Math.floor(Math.log10(n))), f = n / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p; }
  // the hover / tap explanation of a month
  $("#statsCard").addEventListener("pointerover", function (ev) { statTip(ev.target.closest(".sbar__col")); });
  $("#statsCard").addEventListener("focusin", function (ev) { statTip(ev.target.closest(".sbar__col")); });
  $("#statsCard").addEventListener("pointerleave", function () { $$x(".sbar__tip").forEach(function (t2) { t2.hidden = true; }); }, true);
  function $$x(q) { return Array.prototype.slice.call(document.querySelectorAll("#statsCard " + q)); }
  function statTip(col) {
    if (!col) return;
    var card = col.closest(".sbar"), tip = card.querySelector(".sbar__tip");
    $$x(".sbar__tip").forEach(function (t2) { if (t2 !== tip) t2.hidden = true; });
    tip.textContent = col.getAttribute("data-tip"); tip.hidden = false;
    var cr = card.getBoundingClientRect(), r = col.getBoundingClientRect();
    tip.style.left = Math.max(8, Math.min(cr.width - tip.offsetWidth - 8, r.left - cr.left + r.width / 2 - tip.offsetWidth / 2)) + "px";
    tip.style.top = Math.max(8, r.top - cr.top - 4) + "px";
  }
  listTab("clients");
  // the pills follow their tab when the page resizes or a view is shown
  window.addEventListener("resize", function () { if (window.Motion) { Motion.pill($("#listTabs")); Motion.pill($("#clientTabs")); } });
  new MutationObserver(function () { if (window.Motion) { Motion.pill($("#listTabs")); Motion.pill($("#clientTabs")); } })
    .observe(document.getElementById("view-client"), { attributes: true, attributeFilter: ["hidden"] });
  new MutationObserver(function () { if (window.Motion) Motion.pill($("#listTabs")); })
    .observe(document.getElementById("view-list"), { attributes: true, attributeFilter: ["hidden"] });

  // the client page in three tabs (owner, 2026-12-21)
  function clientTab(k) {
    state.clientTab = k;
    $("#view-client").setAttribute("data-ctab", k);
    document.querySelectorAll("#clientTabs [data-ctab]").forEach(function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-ctab") === k)); });
    if (window.Motion) { Motion.pill($("#clientTabs")); Motion.enter(document.querySelectorAll('#view-client [data-in-tab="' + k + '"]')); }
    if (k === "hours" && window.dispatchEvent) setTimeout(function () { window.dispatchEvent(new Event("resize")); }, 30);   // the chart measures itself
  }
  $("#clientTabs").addEventListener("click", function (ev) { var b = ev.target.closest("[data-ctab]"); if (b) clientTab(b.getAttribute("data-ctab")); });
  function unfold(id) {
    var f = document.getElementById(id); if (!f) return;
    f.hidden = false;
    setTimeout(function () { f.scrollIntoView({ behavior: reduced() ? "auto" : "smooth", block: "center" }); var i = f.querySelector("input:not([type=hidden]):not([type=file])"); if (i) try { i.focus({ preventScroll: true }); } catch (e) {} }, 60);
  }
  function foldForms() {
    ["addPackageForm", "addSessionForm"].forEach(function (id) { document.getElementById(id).hidden = true; });
    if (state.detail) addHoursDefaults(state.detail);
  }
  document.querySelectorAll("[data-fold]").forEach(function (b) { b.addEventListener("click", function () { foldForms(); }); });
  // ⚡ the four things done most: one place for each (audit #21)
  function quick(a) {
    if (a === "book") { clientTab("lessons"); openMeetingForm(null); return; }
    if (a === "record") { clientTab("lessons"); stopEditSession(); recordDefaults(null); unfold("addSessionForm"); return; }
    if (a === "hours") { clientTab("hours"); addHoursDefaults(state.detail); unfold("addPackageForm"); return; }
    if (a === "chat" && state.detail && aportal.chat) aportal.chat(state.detail.client);
  }
  $("#quickBar").addEventListener("click", function (ev) { var b = ev.target.closest("[data-quick-act]"); if (b) quick(b.getAttribute("data-quick-act")); });
  // one source for the counts (audit #21): unread on Message, booking requests on the Messages tab
  window.__paintQuick = function () {
    if (!state.detail) return;
    var f = (window.__inboxRows || []).filter(function (x) { return x.id === state.detail.client.id; })[0] || {};
    var n1 = $("#quickChatN"), n2 = $("#tabPortalN");
    n1.hidden = !f.unread; n1.textContent = f.unread || "";
    n2.hidden = !f.pending; n2.textContent = f.pending || "";
    return f;
  };

  $("#addPackageForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var form = this;
    var btn = form.querySelector("button[type=submit]");
    var b = formData(form);
    b.client_id = state.clientId;
    delete b.proof;
    var file = form.elements.proof.files[0];

    var ready = Promise.resolve();
    if (file) {
      if (file.size > 3 * 1024 * 1024) { toast(T("Attachment is too large (max 3 MB)", "المرفق كبير أوي (الحد الأقصى 3 ميجا)"), true); return; }
      ready = readFileB64(file).then(function (b64) {
        b.proof_base64 = b64;
        b.proof_name = file.name;
        b.proof_type = file.type;
      });
    }
    if (btn.disabled) return;
    if (!b.purchased_at) b.purchased_at = todayISO();
    if (!b.months) b.months = 1;
    busy(btn, true);
    ready
      .then(function () { return api("/api/packages", { method: "POST", body: b }); })
      .then(function (r) {
        if (window.Motion) Motion.burst(btn, 30);
        foldForms();
        toast(T("Hours added ✓", "الساعات اتضافت ✓"));
        // 🪙 Floosy only after a yes (owner, 2026-12-21)
        askFloosy(r && r.floosy);
        return openClient(state.clientId);
      })
      .catch(function (e) { toast(e.message, true); })
      .finally(function () { busy(btn, false); });
  });

  $("#addSessionForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var form = this;
    var btn = $("#btnSessionSubmit");
    var editingId = state.editingSessionId;
    var b = formData(form);
    b.client_id = state.clientId;
    delete b.pdf;
    if (state.recordMeetingId && !editingId) b.meeting_id = state.recordMeetingId;
    var file = form.elements.pdf.files[0];

    var ready = Promise.resolve();
    var label = btn.textContent;
    if (file) {
      var problem = Files.check(file);
      if (problem) { toast(problem, true); return; }
      // sent ahead in pieces, so slides bigger than one request still go
      ready = Files.upload(file, function (p) { btn.textContent = T("Uploading " + p + "%…", "بيترفع " + p + "%…"); }).then(function (id) {
        b.file_upload_id = id;
        b.file_name = file.name;
        btn.textContent = T("Saving…", "بيتحفظ…");
      });
    }
    busy(btn, true);
    ready
      .then(function () {
        return editingId
          ? api("/api/sessions?id=" + editingId, { method: "PATCH", body: b })
          : api("/api/sessions", { method: "POST", body: b });
      })
      .then(function (r) {
        if (window.Motion) Motion.burst(btn);
        foldForms();
        if (b.meeting_id) { state.recorded = state.recorded || {}; state.recorded[b.meeting_id] = true; }
        state.recordMeetingId = null;
        var made = !editingId && r && r.session;
        // ↩ a new record can be taken back for a few seconds (#25)
        if (made) toast(T("Lesson recorded ✓", "الحصة اتسجّلت ✓"), false, { action: T("Undo", "تراجع"), onAction: function () {
          api("/api/sessions?id=" + made.id, { method: "DELETE" }).then(function () {
            if (b.meeting_id && state.recorded) delete state.recorded[b.meeting_id];
            toast(T("Undone ↩", "اتلغى ↩")); wait.load(); openClient(state.clientId);
          }).catch(function (e) { toast(e.message, true); });
        } });
        else toast(T("Lesson updated ✓", "الحصة اتحدّثت ✓"));
        wait.load();
        return openClient(state.clientId);
      })
      .catch(function (e) {
        // #1: someone (or another device) already recorded this lesson
        if (e.status === 409 && e.data && e.data.recorded) {
          state.recorded = state.recorded || {}; if (b.meeting_id) state.recorded[b.meeting_id] = true;
          state.recordMeetingId = null; foldForms(); toast(T("✓ Already recorded", "✓ متسجّلة قبل كده")); return openClient(state.clientId);
        }
        toast(e.message, true);
      })
      .finally(function () { busy(btn, false); if (/Uploading|Saving|بيترفع|بيتحفظ/.test(btn.textContent)) btn.textContent = label; });
  });

  /* ---------------- balance chart (shared renderer in chart.js) ---------------- */

  function renderChart(timeline) {
    hidePointDetail();
    window.renderBalanceChart($("#chart"), $("#chartTip"), timeline, {
      from: state.chartFrom,
      to: state.chartTo,
      onPointClick: showPointDetail,
    });
  }

  var chartRangeCtl = window.chartRangeControls($("#chartFilter"), function (from, to) {
    state.chartFrom = from;
    state.chartTo = to;
    if (state.detail) renderChart(state.detail.timeline);
  });

  function hidePointDetail() {
    $("#chartDetail").hidden = true;
  }

  function detailRow(label, valueHtml) {
    return '<div class="muted">' + label + "</div><div>" + valueHtml + "</div>";
  }

  function showPointDetail(p) {
    var rows = [
      detailRow(T("Date", "التاريخ"), fmtDate(p.date) + (p.future ? ' <span class="badge badge--warn">' + T("upcoming", "جاي") + '</span>' : "")),
      detailRow(T("Event", "الحدث"), esc(p.label)),
      detailRow(T("Change", "التغيير"), (p.delta > 0 ? "+" : "−") + fmtH(Math.abs(p.delta))),
      detailRow(T("Balance after", "الرصيد بعدها"), "<strong>" + fmtH(p.balance) + "</strong>"),
    ];
    if (p.uncovered > 0) rows.push(detailRow(T("Not covered", "من غير رصيد"), '<span style="color:#ff9aa7">' + fmtH(p.uncovered) + "</span>"));

    if (p.kind === "purchase" || p.kind === "expiry") {
      var pkg = (state.detail.packages || []).filter(function (x) { return x.id === p.packageId; })[0];
      if (pkg) {
        if (p.kind === "purchase") {
          var paid = pkg.amount_paid != null ? Number(pkg.amount_paid).toLocaleString(I18N.ar ? I18N.loc() : undefined) + " " + esc(pkg.currency || "") : "—";
          if (pkg.has_proof) paid += ' <a href="/api/pdf?proof=' + pkg.id + '" target="_blank" rel="noopener">' + T("📷 proof", "📷 الإثبات") + '</a>';
          rows.push(detailRow(T("Amount paid", "المبلغ المدفوع"), paid));
        }
        rows.push(detailRow(T("Package", "الباقة"), T(fmtH(pkg.hours) + " bought " + fmtDate(pkg.purchased_at) + ", expires " + fmtDate(pkg.expires_at),
          fmtH(pkg.hours) + " اتشترت " + fmtDate(pkg.purchased_at) + "، تنتهي " + fmtDate(pkg.expires_at))));
        if (pkg.note) rows.push(detailRow(T("Note", "ملاحظة"), esc(pkg.note)));
      }
    }
    if (p.kind === "session") {
      var s = (state.detail.sessions || []).filter(function (x) { return x.id === p.sessionId; })[0];
      if (s) {
        if (s.topic) rows.push(detailRow(T("Topic", "الموضوع"), esc(s.topic)));
        if (s.has_pdf) rows.push(detailRow(T("Minutes", "المحضر"), '<a href="/api/pdf?id=' + s.id + '" target="_blank" rel="noopener">📄 PDF</a>'));
      }
    }

    var box = $("#chartDetail");
    box.innerHTML = '<button type="button" class="chart-detail__close" aria-label="' + T("Close", "قفل") + '">✕</button>' +
      '<div class="chart-detail__grid">' + rows.join("") + "</div>";
    box.querySelector(".chart-detail__close").addEventListener("click", hidePointDetail);
    box.hidden = false;
  }

  var resizeTimer;
  window.addEventListener("resize", function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      if (state.detail && !$("#view-client").hidden) renderChart(state.detail.timeline);
    }, 150);
  });

  /* ---------------- the calendar feed: subscribe once, stays in step ---------------- */

  function calendarUrl() {
    var t = state.settings && state.settings.calendar_token;
    return t ? location.origin + "/cal/" + t + ".ics" : "";
  }

  function renderCalendar() {
    var url = calendarUrl();
    $("#calOff").hidden = !!url;
    $("#calOn").hidden = !url;
    if (!url) return;
    $("#calUrl").value = url;
    $("#calGoogle").href = "https://calendar.google.com/calendar/r?cid=" + encodeURIComponent(url.replace(/^https?:/, "webcal:"));
    $("#calApple").href = url.replace(/^https?:/, "webcal:");
  }

  function calendarSetting(what) {
    return api("/api/sessions?resource=settings", { method: "PUT", body: { calendar: what } })
      .then(function (r) { useSettings(r.settings); renderCalendar(); });
  }

  function openCalendar() { renderCalendar(); $("#calDialog").showModal(); }
  $("#btnCalendar").addEventListener("click", openCalendar);
  $("#calClose").addEventListener("click", function () { $("#calDialog").close(); });
  $("#calDialog").addEventListener("click", function (ev) { if (ev.target === this) this.close(); });
  $("#calMake").addEventListener("click", function () {
    var btn = this;
    busy(btn, true);
    calendarSetting("create").then(function () { Go.play("coin"); }).catch(function (e) { toast(e.message, true); }).finally(function () { busy(btn, false); });
  });
  $("#calRotate").addEventListener("click", function () {
    if (!confirm(T("Make a new calendar link? The old one stops working, and calendars subscribed to it stop updating.", "تعمل لينك تقويم جديد؟ القديم هيقف، والتقويمات المشتركة فيه مش هتتحدّث تاني."))) return;
    calendarSetting("rotate").then(function () { toast(T("New calendar link ✓ Subscribe again with it.", "لينك تقويم جديد ✓ اشترك بيه من تاني.")); }).catch(function (e) { toast(e.message, true); });
  });
  $("#calCopy").addEventListener("click", function () {
    var url = $("#calUrl").value;
    navigator.clipboard.writeText(url).then(function () { toast(T("Calendar link copied ✓", "لينك التقويم اتنسخ ✓")); }, function () { $("#calUrl").select(); });
  });

  /* ---------------- 📝 exam plan (owner, 2026-12-02) ----------------
     "Exam on day X, free on these days, at this time (their time), this many hours —
     spread it in half hours, 1 h …". The server works out the slots, checks every one
     against your Time page and their credit, and books them as one series. */

  /* 📅🕐 our own calendar and clock (owner, 2026-12-02: "the calendar — do it better, and the clock"):
     a popover under the field; the calendar marks today, the exam day and the study days, the clock turns its hand
     and says the time on your clock too. Pick.date(anchor, opts) · Pick.time(anchor, opts) */
  var Pick = (function () {
    var pop = null, anchorEl = null;
    function onDoc(e) { if (pop && !pop.contains(e.target) && !(anchorEl && anchorEl.contains(e.target))) close(); }
    function onKey(e) { if (e.key === "Escape") close(); }
    function close() {
      if (!pop) return; var p = pop; pop = null; anchorEl = null;
      p.classList.remove("is-on"); setTimeout(function () { p.remove(); }, 180);
      document.removeEventListener("mousedown", onDoc, true); document.removeEventListener("keydown", onKey, true);
    }
    function place() {
      if (!pop || !anchorEl) return;
      var r = anchorEl.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
      var left = Math.min(Math.max(8, r.left), window.innerWidth - w - 8), top = r.bottom + 8;
      if (top + h > window.innerHeight - 8 && r.top - h - 8 > 0) top = r.top - h - 8;
      pop.style.left = left + "px"; pop.style.top = Math.max(8, top) + "px";
    }
    function open(anchor, cls) {
      close(); anchorEl = anchor;
      pop = document.createElement("div"); pop.className = "pk " + cls; pop.setAttribute("role", "dialog");
      document.body.appendChild(pop);
      setTimeout(function () { document.addEventListener("mousedown", onDoc, true); document.addEventListener("keydown", onKey, true); }, 0);
      requestAnimationFrame(function () { if (pop) pop.classList.add("is-on"); });
      return pop;
    }
    var iso = function (d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
    var todayIso = function () { return iso(new Date()); };

    /* o: { title, value, min, max, marks: { "YYYY-MM-DD": "exam" | "start" }, study: [weekday…], quick: [[label, iso]], onPick(iso) } */
    function date(anchor, o) {
      var p = open(anchor, "pk--date"), view = (o.value || o.min || todayIso()).slice(0, 7), dir = 0;
      var WK = [T("Sa", "سب"), T("Su", "حد"), T("Mo", "تن"), T("Tu", "تل"), T("We", "أر"), T("Th", "خم"), T("Fr", "جم")];
      function draw() {
        var y = Number(view.slice(0, 4)), m = Number(view.slice(5, 7)), first = new Date(y, m - 1, 1), lead = (first.getDay() + 1) % 7, dim = new Date(y, m, 0).getDate();
        var cells = ""; for (var k = 0; k < lead; k++) cells += "<span></span>";
        for (var d = 1; d <= dim; d++) {
          var s = view + "-" + String(d).padStart(2, "0"), wd = new Date(s + "T12:00:00").getDay();
          var off = (o.min && s < o.min) || (o.max && s > o.max), mk = o.marks && o.marks[s];
          var cls = "pk__d" + (off ? " off" : "") + (s === o.value ? " is-on" : "") + (s === todayIso() ? " today" : "") + (mk ? " mk-" + mk : "") + (!off && o.study && o.study.indexOf(wd) >= 0 ? " study" : "") + (o.range && s > o.range[0] && s < o.range[1] ? " in" : "");
          cells += '<button type="button" class="' + cls + '" data-pk-d="' + s + '"' + (off ? " disabled" : "") + ">" + d + (mk === "exam" ? "<i>🎯</i>" : "") + "</button>";
        }
        var name = first.toLocaleDateString(T("en-GB", "ar-EG"), { month: "long", year: "numeric" });
        var minV = o.min ? o.min.slice(0, 7) : "", maxV = o.max ? o.max.slice(0, 7) : "";
        p.innerHTML = (o.title ? '<div class="pk__title">' + esc(o.title) + "</div>" : "") +
          '<div class="pk__mh"><button type="button" data-pk-m="-1"' + (minV && view <= minV ? " disabled" : "") + ' aria-label="' + esc(T("Previous month", "الشهر اللي فات")) + '">‹</button><b>' + esc(name) + '</b><button type="button" data-pk-m="1"' + (maxV && view >= maxV ? " disabled" : "") + ' aria-label="' + esc(T("Next month", "الشهر الجاي")) + '">›</button></div>' +
          '<div class="pk__wk">' + WK.map(function (w) { return "<span>" + w + "</span>"; }).join("") + '</div><div class="pk__grid' + (dir ? (dir > 0 ? " fwd" : " bwd") : "") + '">' + cells + "</div>" +
          ((o.study && o.study.length) || o.marks ? '<div class="pk__legend"><span><i class="today"></i>' + esc(T("today", "النهارده")) + "</span>" + (o.study && o.study.length ? '<span><i class="study"></i>' + esc(T("study days", "أيام المذاكرة")) + "</span>" : "") + (o.marks && Object.keys(o.marks).some(function (k) { return o.marks[k] === "exam"; }) ? "<span>🎯 " + esc(T("exam", "الامتحان")) + "</span>" : "") + "</div>" : "") +
          (o.quick && o.quick.length ? '<div class="pk__quick">' + o.quick.map(function (q) { return '<button type="button" data-pk-d="' + q[1] + '"' + (q[1] === o.value ? ' class="is-on"' : "") + ">" + esc(q[0]) + "</button>"; }).join("") + "</div>" : "");
        place(); dir = 0;
      }
      p.addEventListener("click", function (e) {
        var b = e.target.closest("button"); if (!b || b.disabled) return; var v;
        if ((v = b.getAttribute("data-pk-m"))) { var y = Number(view.slice(0, 4)), m = Number(view.slice(5, 7)) - 1 + Number(v); var d = new Date(y, m, 1); view = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"); dir = Number(v); return draw(); }
        if ((v = b.getAttribute("data-pk-d"))) { b.classList.add("is-on"); setTimeout(function () { close(); o.onPick(v); }, 140); }
      });
      draw();
    }

    /* o: { title, value: "HH:MM", say(hm) → a line under the time (your clock), onPick(hm) } */
    function time(anchor, o) {
      var p = open(anchor, "pk--time"), H = Number((o.value || "16:00").slice(0, 2)), M = Number((o.value || "16:00").slice(3, 5));
      M = [0, 15, 30, 45].indexOf(M) >= 0 ? M : 0;
      var hm = function () { return String(H).padStart(2, "0") + ":" + String(M).padStart(2, "0"); };
      function draw() {
        var h12 = (H % 12) || 12, pm = H >= 12, ang = (H % 12) * 30 + M / 2, mAng = M * 6, nums = "";
        for (var k = 1; k <= 12; k++) {
          var a = k * 30 * Math.PI / 180, x = 50 + Math.sin(a) * 38, yy = 50 - Math.cos(a) * 38;
          nums += '<button type="button" class="pk__h' + (k === h12 ? " is-on" : "") + '" data-pk-h="' + k + '" style="left:' + x + "%;top:" + yy + '%">' + k + "</button>";
        }
        p.innerHTML = (o.title ? '<div class="pk__title">' + esc(o.title) + "</div>" : "") +
          '<div class="pk__read"><b>' + h12 + ":" + String(M).padStart(2, "0") + " <small>" + (pm ? T("PM", "م") : T("AM", "ص")) + "</small></b>" + (o.say ? "<span>" + esc(o.say(hm())) + "</span>" : "") + "</div>" +
          '<div class="pk__face"><span class="pk__hand pk__hand--h" style="transform:rotate(' + ang + 'deg)"></span><span class="pk__hand pk__hand--m" style="transform:rotate(' + mAng + 'deg)"></span><span class="pk__dot"></span>' + nums +
          '<span class="pk__sky">' + (H >= 6 && H < 17 ? "☀️" : H >= 17 && H < 20 ? "🌇" : "🌙") + "</span></div>" +
          '<div class="pk__row"><div class="pk__seg"><button type="button" data-pk-ap="am" aria-pressed="' + !pm + '">' + esc(T("AM", "ص")) + '</button><button type="button" data-pk-ap="pm" aria-pressed="' + pm + '">' + esc(T("PM", "م")) + "</button></div>" +
          '<div class="pk__seg">' + [0, 15, 30, 45].map(function (mm) { return '<button type="button" data-pk-mm="' + mm + '" aria-pressed="' + (M === mm) + '">:' + String(mm).padStart(2, "0") + "</button>"; }).join("") + "</div></div>" +
          '<div class="pk__acts"><button type="button" class="btn btn--ghost btn--sm" data-pk-x>' + esc(T("Cancel", "إلغاء")) + '</button><button type="button" class="btn btn--primary btn--sm" data-pk-ok>' + esc(T("Set ", "اختار ") + h12 + ":" + String(M).padStart(2, "0") + " " + (pm ? T("PM", "م") : T("AM", "ص"))) + "</button></div>";
        place();
      }
      p.addEventListener("click", function (e) {
        var b = e.target.closest("button"); if (!b) return; var v;
        if ((v = b.getAttribute("data-pk-h"))) { var k = Number(v) % 12; H = (H >= 12 ? 12 : 0) + k; return draw(); }
        if ((v = b.getAttribute("data-pk-ap"))) { if (v === "pm" && H < 12) H += 12; if (v === "am" && H >= 12) H -= 12; return draw(); }
        if ((v = b.getAttribute("data-pk-mm")) != null) { M = Number(v); return draw(); }
        if (b.hasAttribute("data-pk-x")) return close();
        if (b.hasAttribute("data-pk-ok")) { close(); o.onPick(hm()); }
      });
      draw();
    }
    window.addEventListener("resize", place); window.addEventListener("scroll", place, true);
    return { date: date, time: time, close: close };
  })();

  var exam = (function () {
    var card = $("#examCard"), st = null, open = false, plan = null, timer = null, ask = 0;
    var DAYS = [[6, "Sat", "السبت"], [0, "Sun", "الحد"], [1, "Mon", "الاتنين"], [2, "Tue", "التلات"], [3, "Wed", "الأربع"], [4, "Thu", "الخميس"], [5, "Fri", "الجمعة"]];
    var CHUNKS = [[30, "30 min", "نص ساعة"], [45, "45 min", "45 دقيقة"], [60, "1 h", "ساعة"], [90, "1.5 h", "ساعة ونص"], [120, "2 h", "ساعتين"]];
    var ymd = function (d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
    var dayDate = function (iso) { return new Date(iso + "T12:00:00"); };
    var nice = function (iso) { return dayDate(iso).toLocaleDateString(T("en-GB", "ar-EG"), { weekday: "short", day: "numeric", month: "short" }); };
    var ampm = function (v) { var H = Number(v.slice(0, 2)); return ((H % 12) || 12) + ":" + v.slice(3) + " " + (H < 12 ? T("AM", "ص") : T("PM", "م")); };
    var toM = function (v) { return Number(String(v).slice(0, 2)) * 60 + Number(String(v).slice(3, 5)); };
    /* free time is a list of windows: the same list every day, or a list per weekday */
    function normWins(w) { var o = {}; if (w) Object.keys(w).forEach(function (k) { var v = w[k]; o[k] = (Array.isArray(v) ? v : [v]).map(function (x) { return { from: x.from, to: x.to }; }); }); return o; }
    function slotsFor(dow) { var w = st.per && st.wins[dow]; return w && w.length ? w : st.slots; }
    function winFor(dow) { return slotsFor(dow)[0]; }
    function roomFor(dow) { return slotsFor(dow).reduce(function (s2, w) { return s2 + Math.max(0, Math.floor((toM(w.to) - toM(w.from)) / st.chunk)) * st.chunk; }, 0) / 60; }
    function syncFirst() { st.from = st.slots[0].from; st.to = st.slots[0].to; }
    function slotWords(list) { return list.map(function (w) { return ampm(w.from) + "–" + ampm(w.to); }).join(" & "); }
    /* their clock → your clock, on the first study day (owner, 2026-12-02: "pick in the student's time and see what it is in the UAE") */
    function mine2(hm) {
      var day = studyDays()[0] || st.start || ymd(new Date()), me = myZone();
      var d = Meet.zonedToUtc(day + "T" + hm, st.tz), lf = Meet.localFields(d, me);
      return Meet.fmtTime(d, me) + (lf.date > day ? T(" (+1 day)", " (اليوم اللي بعده)") : lf.date < day ? T(" (−1 day)", " (اليوم اللي قبله)") : "");
    }
    function daysLeft(iso) { var t = new Date(); t.setHours(12, 0, 0, 0); return Math.round((dayDate(iso) - t) / 864e5); }

    /* 🗓 slots (owner, 2026-12-02: "two slots, each slot is days with times"): a slot is some weekdays and the
       free times on those days. A weekday belongs to one slot only. Everything else (the planner, the bars, the
       hours) reads the per-day lists these make. */
    var SLOT_COLORS = ["#ff6b8f", "#60a5fa", "#a78bfa", "#f59e0b"];
    function groupsFrom(e) {
      if (!e) return [{ days: [], times: [{ from: "16:00", to: "20:00" }] }];
      var base = e.slots && e.slots.length ? e.slots : [{ from: e.from, to: e.to }], w = normWins(e.wins), by = {}, order = [];
      (e.days || []).forEach(function (d) {
        var t = w[d] && w[d].length ? w[d] : base, k = JSON.stringify(t);
        if (!by[k]) { by[k] = { days: [], times: t.map(function (x) { return { from: x.from, to: x.to }; }) }; order.push(k); }
        by[k].days.push(d);
      });
      return order.length ? order.map(function (k) { return by[k]; }) : [{ days: [], times: base.map(function (x) { return { from: x.from, to: x.to }; }) }];
    }
    function syncGroups() {
      var all = [], wins = {};
      st.groups.forEach(function (g) { g.days.forEach(function (d) { if (all.indexOf(d) < 0) { all.push(d); wins[d] = g.times.map(function (x) { return { from: x.from, to: x.to }; }); } }); });
      st.days = DAYS.map(function (d) { return d[0]; }).filter(function (d) { return all.indexOf(d) >= 0; });
      st.wins = wins; st.per = true;
      st.slots = (st.groups[0] && st.groups[0].times.length ? st.groups[0].times : [{ from: "16:00", to: "20:00" }]).map(function (x) { return { from: x.from, to: x.to }; });
      syncFirst();
    }
    function slotOf(dow) { for (var i = 0; i < st.groups.length; i++) if (st.groups[i].days.indexOf(dow) >= 0) return i; return -1; }
    var hmOf = function (n) { n = Math.max(0, Math.min(23 * 60 + 45, n)); return String(Math.floor(n / 60)).padStart(2, "0") + ":" + String(n % 60).padStart(2, "0"); };
    function groupsEditor(name) {
      var same = st.tz === myZone();
      return '<div class="gp">' + st.groups.map(function (g, gi) {
        var week = g.days.length * g.times.reduce(function (s2, w) { return s2 + Math.max(0, toM(w.to) - toM(w.from)); }, 0) / 60;
        var dayChips = DAYS.map(function (d) {
          var o = slotOf(d[0]), mine = o === gi, other = o >= 0 && !mine;
          return '<button type="button" class="chip gp__day' + (other ? " is-other" : "") + '" data-g-day="' + gi + "|" + d[0] + '" aria-pressed="' + mine + '"' + (other ? ' disabled title="' + esc(T("In slot " + (o + 1), "في الفترة " + (o + 1))) + '" style="--oc:' + SLOT_COLORS[o % 4] + '"' : "") + ">" + esc(T(d[1], d[2])) + (other ? "<sup>" + (o + 1) + "</sup>" : "") + "</button>";
        }).join("");
        var times = g.times.map(function (w, ti) {
          var bad = toM(w.to) <= toM(w.from);
          return '<div class="gp__t' + (bad ? " is-bad" : "") + '"><button type="button" class="tp-f" data-pk-time="' + gi + "|" + ti + '|from">🕐 ' + esc(ampm(w.from)) + '</button><span class="sl__ar">→</span><button type="button" class="tp-f" data-pk-time="' + gi + "|" + ti + '|to">' + esc(ampm(w.to)) + "</button>" +
            (same ? "" : '<span class="sl__me">🏠 ' + esc(mine2(w.from) + " – " + mine2(w.to)) + "</span>") +
            '<small class="sl__h">' + esc(bad ? T("ends before it starts", "بيخلص قبل ما يبدأ") : fmtH((toM(w.to) - toM(w.from)) / 60)) + "</small>" +
            (g.times.length > 1 ? '<button type="button" class="sl__x" data-g-tdel="' + gi + "|" + ti + '" aria-label="' + esc(T("Remove", "شيل")) + '">✕</button>' : "") + "</div>";
        }).join("");
        return '<div class="gp__card" style="--gc:' + SLOT_COLORS[gi % 4] + '"><div class="gp__head"><span class="gp__tag">' + esc(T("Slot " + (gi + 1), "فترة " + (gi + 1))) + "</span><small>" +
          esc(g.days.length ? DAYS.filter(function (d) { return g.days.indexOf(d[0]) >= 0; }).map(function (d) { return T(d[1], d[2]); }).join(", ") + " · " + T(fmtH(week) + " a week", fmtH(week) + " في الأسبوع") : T("pick its days", "اختار أيامها")) + "</small>" +
          (st.groups.length > 1 ? '<button type="button" class="gp__del" data-g-del="' + gi + '" aria-label="' + esc(T("Remove slot", "شيل الفترة")) + '">🗑</button>' : "") + "</div>" +
          '<span class="gp__lbl">' + esc(T("Days", "الأيام")) + '</span><div class="daychips">' + dayChips + '<button type="button" class="chip chip--soft" data-g-all="' + gi + '">' + esc(T("All free days", "كل الأيام الفاضية")) + "</button></div>" +
          '<span class="gp__lbl">' + esc(T("Free times — " + name + "'s clock", "الأوقات الفاضية — بتوقيت " + name)) + "</span>" + times +
          '<div class="gp__more"><button type="button" class="sl__add" data-g-tadd="' + gi + '">＋ ' + esc(T("Another time these days", "وقت تاني في الأيام دي")) + "</button>" +
          [["09:00", "12:00", "☀️ " + T("Morning", "الصبح")], ["13:00", "17:00", "🌤 " + T("Afternoon", "الضهر")], ["17:00", "21:00", "🌙 " + T("Evening", "بالليل")]].map(function (q) { return '<button type="button" class="chip chip--xs" data-g-q="' + gi + "|" + q[0] + "-" + q[1] + '" title="' + esc(ampm(q[0]) + "–" + ampm(q[1])) + '">' + esc(q[2]) + "</button>"; }).join("") + "</div></div>";
      }).join("") +
        (st.groups.length < 4 && slotOf(-1) === -1 && st.groups.reduce(function (n, g) { return n + g.days.length; }, 0) < 7 ? '<button type="button" class="gp__add" data-g-add>＋ ' + esc(T("Add a slot — other days, other times", "ضيف فترة — أيام تانية ومواعيد تانية")) + "</button>" : "") + "</div>";
    }

    function load(data) {
      var c = data.client, e = c.exam || null, avail = Math.max(0, Number(data.totals && data.totals.available) || 0);
      st = {
        date: e && e.date && daysLeft(e.date) > 0 ? e.date : "",
        days: e ? e.days.slice() : [], from: e ? e.from : "16:00", to: e ? e.to : "20:00",
        hours: e ? e.hours : (avail || 10), chunk: e ? e.chunk : 60, tz: (e && e.tz) || c.timezone || myZone(),
        topic: "", saved: e, avail: avail, start: "", replace: false, link: "meet",
        wins: normWins(e && e.wins), per: !!(e && e.wins && Object.keys(e.wins).length),
        slots: e && e.slots && e.slots.length ? e.slots.map(function (w) { return { from: w.from, to: w.to }; }) : [{ from: e ? e.from : "16:00", to: e ? e.to : "20:00" }],
      };
      st.groups = groupsFrom(e); syncGroups();
      st.step = 0; open = false; plan = null; render();
    }

    function head() {
      var e = st.saved, left = e && e.date ? daysLeft(e.date) : null;
      var badge = left == null ? "" : left > 0
        ? '<span class="exam__badge">🎯 ' + esc(nice(e.date)) + " · " + esc(T("in " + left + " day" + (left === 1 ? "" : "s"), "بعد " + left + " يوم")) + "</span>"
        : left === 0 ? '<span class="exam__badge exam__badge--hot">🔥 ' + esc(T("Exam today — good luck!", "الامتحان النهارده — بالتوفيق!")) + "</span>"
        : '<span class="exam__badge exam__badge--done">✅ ' + esc(T("Exam was " + nice(e.date), "الامتحان كان " + nice(e.date))) + "</span>";
      return '<div class="card__head"><h2>📝 ' + esc(T("Exam plan", "خطة الامتحان")) + "</h2>" + badge +
        '<div class="card__tools">' +
        (e && !open ? (aheadList().length > 1 ? '<button type="button" class="btn btn--ghost btn--sm" data-ex="keep">☝️ ' + esc(T("Keep only one", "سيب جلسة واحدة")) + "</button>" : "") +
          '<button type="button" class="btn btn--ghost btn--sm" data-ex="reset">↺ ' + esc(T("Reset plan", "امسح الخطة")) + "</button>" +
          '<button type="button" class="btn btn--ghost btn--sm" data-ex="edit">✏️ ' + esc(T("Edit plan", "عدّل الخطة")) + "</button>" : "") +
        '<button type="button" class="btn ' + (open ? "btn--ghost" : "btn--primary") + ' btn--sm" data-ex="toggle">' +
        esc(open ? T("Close", "اقفل") : e ? T("📝 New exam plan", "📝 خطة امتحان جديدة") : T("📝 Plan for an exam", "📝 خطّط لامتحان")) + "</button></div></div>" +
        (e && !open ? '<p class="muted exam__lead">' + esc(T(e.days.length + " days a week · " + ampm(e.from) + "–" + ampm(e.to) + " their time · " + fmtH(e.hours) + " in " + fmtH(e.chunk / 60) + " sessions" + (e.start ? " · from " + nice(e.start) : ""),
          e.days.length + " أيام في الأسبوع · " + ampm(e.from) + "–" + ampm(e.to) + " بتوقيته · " + fmtH(e.hours) + " جلسات " + fmtH(e.chunk / 60) + (e.start ? " · من " + nice(e.start) : ""))) + "</p>" : "");
    }

    function render() {
      if (!st) return;
      if (!open) { card.innerHTML = head() + (st.saved ? "" : '<p class="muted exam__lead">' + esc(T("Got an exam coming? Tell me the day, when they're free and how many hours — I'll spread the sessions and check your schedule.", "عنده امتحان؟ قولّي اليوم، وفاضي إمتى، وكام ساعة — وأنا هوزّع الجلسات وأشيّك على جدولك.")) + "</p>"); return; }
      var name = firstName(state.detail.client.name) || T("the client", "العميل");
      var quickD = [7, 14, 21, 30].map(function (n) { var d = new Date(); d.setDate(d.getDate() + n); return '<button type="button" class="chip" data-ex-date="' + ymd(d) + '" aria-pressed="' + (st.date === ymd(d)) + '">' + esc(T("in " + n + " days", "بعد " + n + " يوم")) + "</button>"; }).join("");
      var hq = [st.avail, 5, 10, 20].filter(function (v, i, a) { return v > 0 && a.indexOf(v) === i; });
      card.innerHTML = head() +
        (st.replace ? '<p class="exam__replace">✏️ ' + esc(T("Editing the plan: the sessions still to come will be replaced by the new ones. Done sessions stay.", "بتعدّل الخطة: الجلسات الجاية هتتبدّل بالجديدة. اللي اتعمل خلاص هيفضل.")) + "</p>" : "") +
        (function () {
          var fit = studyDays().reduce(function (s2, d) { return s2 + roomFor(dayDate(d).getDay()); }, 0);
          var need = Number(st.hours) || 0, max = Math.max(need, st.avail, fit, 1);
          var cell = function (v, lbl, cls) { return '<div class="xh__c ' + cls + '"><b>' + esc(fmtH(v)) + "</b><small>" + esc(lbl) + '</small><i style="width:' + Math.round(v / max * 100) + '%"></i></div>'; };
          return '<div class="xh">' + cell(st.avail, T("their balance", "رصيده"), "bal") + cell(need, T("this plan", "الخطة دي"), need > st.avail ? "plan over" : "plan") + cell(fit, T("fits before the exam", "يكفي قبل الامتحان"), fit < need ? "fit short" : "fit") +
            '<p class="xh__say">' + esc(!st.date || !st.days.length ? T("Pick the exam day and days to see if it fits.", "اختار يوم الامتحان والأيام عشان تشوف هيكفّي ولا لأ.")
              : fit < need ? T("Needs " + fmtH(need - fit) + " more room — add days, widen the time, or plan fewer hours.", "محتاج " + fmtH(need - fit) + " كمان — زوّد أيام أو وسّع الوقت أو قلّل الساعات.")
              : need > st.avail ? T("Fits — but it's " + fmtH(need - st.avail) + " more than their balance.", "هيكفّي — بس أكتر من رصيده بـ" + fmtH(need - st.avail) + ".")
              : T("Fits, and their balance covers it ✓", "هيكفّي، ورصيده مغطّيه ✓")) + "</p></div>";
        })() +
        '<div class="exam__wrap"><div class="exam__form">' +
        '<div class="exam__row"><span class="exam__n">1</span><div class="exam__f"><b>🎯 ' + esc(T("Exam day", "يوم الامتحان")) + '</b><div class="exam__line"><button type="button" class="dp-f' + (st.date ? "" : " is-empty") + '" data-pk-date="date">📅 <b>' + esc(st.date ? nice(st.date) + " " + st.date.slice(0, 4) : T("Pick the exam day", "اختار يوم الامتحان")) + "</b></button>" + quickD + "</div></div></div>" +
        '<div class="exam__row"><span class="exam__n">↳</span><div class="exam__f"><b>🚀 ' + esc(T("Start studying from", "يبدأ المذاكرة من")) + '</b><div class="exam__line"><button type="button" class="dp-f" data-pk-date="start">🚀 <b>' + esc(st.start ? nice(st.start) : T("Today", "النهارده")) + "</b></button>" +
          [[0, T("Today", "النهارده")], [1, T("Tomorrow", "بكرة")], [2, T("After tomorrow", "بعد بكرة")]].map(function (q) { var d = new Date(); d.setDate(d.getDate() + q[0]); var v = q[0] ? ymd(d) : ""; return '<button type="button" class="chip" data-ex-start="' + (v || "now") + '" aria-pressed="' + (st.start === v) + '">' + esc(q[1]) + "</button>"; }).join("") +
          '<button type="button" class="chip" data-ex-start="pick" aria-pressed="false">📅 ' + esc(T("Other day…", "يوم تاني…")) + "</button></div></div></div>" +
        '<div class="exam__row"><span class="exam__n">2</span><div class="exam__f"><b>🗓 ' + esc(T("When " + name + " can study", "إمتى " + name + " يقدر يذاكر")) + "</b>" +
          '<p class="muted gp__lead">' + esc(T("Each slot is some days and the times " + name + " is free on them. Different days, different times? Add a slot.", "كل فترة = أيام + الأوقات اللي " + name + " فاضي فيها. أيام مختلفة بمواعيد مختلفة؟ ضيف فترة.")) + "</p>" +
          '<div class="exam__line"><label class="exam__t exam__tz"><span>' + esc(T("Their time zone", "منطقته الزمنية")) + '</span><select data-ex-in="tz"></select></label>' +
          (st.tz !== myZone() ? '<span class="sl__tzsay">🏠 ' + esc(T("Your time (" + Meet.zoneLabel(myZone()) + ") shows beside each time", "توقيتك (" + Meet.zoneLabel(myZone()) + ") ظاهر جنب كل وقت")) + "</span>" : "") + "</div>" +
          groupsEditor(name) + "</div></div>" +
        '<div class="exam__row"><span class="exam__n">3</span><div class="exam__f"><b>⏳ ' + esc(T("Hours to cover", "عدد الساعات")) + '</b><div class="exam__line"><input type="number" min="0.5" max="200" step="0.5" data-ex-in="hours" value="' + esc(st.hours) + '" class="exam__num" />' +
          hq.map(function (v) { return '<button type="button" class="chip" data-ex-hours="' + v + '" aria-pressed="' + (Number(st.hours) === v) + '">' + esc(v === st.avail ? T("Their balance: " + fmtH(v), "رصيده: " + fmtH(v)) : fmtH(v)) + "</button>"; }).join("") + "</div></div></div>" +
        '<div class="exam__row"><span class="exam__n">↳</span><div class="exam__f"><b>✂️ ' + esc(T("Split into sessions of", "قسّمها جلسات كل واحدة")) + '</b><div class="daychips">' +
          CHUNKS.map(function (c) { return '<button type="button" class="chip" data-ex-chunk="' + c[0] + '" aria-pressed="' + (st.chunk === c[0]) + '">' + esc(T(c[1], c[2])) + "</button>"; }).join("") + "</div></div></div>" +
        '<div class="exam__row"><span class="exam__n">4</span><div class="exam__f"><b>' + esc(T("Where they meet", "هيتقابلوا فين")) + '</b><div class="daychips">' +
          '<button type="button" class="chip" data-ex-link="meet" aria-pressed="' + (st.link === "meet") + '">🎥 ' + esc(T("Google Meet — a new link for each session", "Google Meet — لينك لكل جلسة لوحده")) + "</button>" +
          ((state.settings || {}).default_link ? '<button type="button" class="chip" data-ex-link="default" aria-pressed="' + (st.link === "default") + '">🔗 ' + esc(T("My usual link", "اللينك بتاعي المعتاد")) + ' <small dir="ltr">' + esc(String(state.settings.default_link).replace(/^https:\/\//, "").slice(0, 28)) + "</small></button>" : "") + "</div></div></div>" +
        '<div class="exam__row"><span class="exam__n">↳</span><div class="exam__f"><b>📚 ' + esc(T("Subject (optional)", "المادة (اختياري)")) + '</b><input data-ex-in="topic" maxlength="120" placeholder="' + esc(T("e.g. Math final", "مثلاً: فاينل رياضة")) + '" value="' + esc(st.topic) + '" /></div></div>' +
        '</div><aside class="exam__side"><div class="xb" id="examBusy"></div><div class="exam__plan" id="examPlan" aria-live="polite"></div></aside></div>';
      Meet.fillZoneSelect(card.querySelector('[data-ex-in="tz"]'), st.tz, [state.detail.client.timezone, myZone(), Meet.deviceZone()]);
      stepify(); drawPlan(); later(0); loadBusy();
    }

    /* 🪜 one step at a time (owner, 2026-12-02: "step by step with feedback"): the current step is open, done ones
       fold into a ✓ line you can tap to change, the next ones wait. Next checks the step and says what was saved. */
    var GROUPS = [[0, 1], [2], [3, 4], [5, 6]];
    var STEP_NAMES = [T("Exam day", "يوم الامتحان"), T("When free", "إمتى فاضي"), T("Hours", "الساعات"), T("Where", "فين"), T("Review & book", "راجع واحجز")];
    function stepSay(k) {
      var name = firstName(state.detail.client.name) || T("they", "هو");
      if (k === 0) return "🎯 " + (st.date ? nice(st.date) + " · " + T("in " + daysLeft(st.date) + " days", "بعد " + daysLeft(st.date) + " يوم") : "—") + " · " + T("start ", "البداية ") + (st.start ? nice(st.start) : T("today", "النهارده"));
      if (k === 1) return st.groups.map(function (g, gi) { return (st.groups.length > 1 ? T("Slot " + (gi + 1) + ": ", "فترة " + (gi + 1) + ": ") : "🗓 ") + DAYS.filter(function (d) { return g.days.indexOf(d[0]) >= 0; }).map(function (d) { return T(d[1], d[2]); }).join(", ") + " " + slotWords(g.times); }).join(" · ") + " · " + T(studyDays().length + " study days", studyDays().length + " يوم مذاكرة");
      if (k === 2) return "⏳ " + fmtH(Number(st.hours) || 0) + " · " + T(fmtH(st.chunk / 60) + " sessions", "جلسات " + fmtH(st.chunk / 60));
      if (k === 3) return "🔗 " + (st.link === "meet" ? "Google Meet" : T("your usual link", "لينكك المعتاد")) + (st.topic ? " · " + st.topic : "");
      return "";
    }
    function stepWhy(k) {
      if (k === 0 && !st.date) return T("Pick the exam day first.", "اختار يوم الامتحان الأول.");
      if (k === 1) {
        var empty = -1; st.groups.forEach(function (g, gi) { if (!g.days.length && empty < 0) empty = gi; });
        if (!st.days.length) return T("Pick the days they can study.", "اختار الأيام اللي يقدر يذاكر فيها.");
        if (empty >= 0) return T("Slot " + (empty + 1) + " has no days — pick some or remove it.", "فترة " + (empty + 1) + " مفيهاش أيام — اختار أيام أو شيلها.");
        var bad = st.groups.some(function (g) { return g.times.some(function (w) { return toM(w.to) <= toM(w.from); }); });
        if (bad) return T("A free time ends before it starts.", "في وقت فاضي بيخلص قبل ما يبدأ.");
        var short = st.groups.some(function (g) { return g.times.every(function (w) { return toM(w.to) - toM(w.from) < 30; }); });
        if (short) return T("A slot's times are too short for a session.", "مواعيد فترة أقصر من جلسة.");
        if (!studyDays().length) return T("None of those days comes before the exam.", "ولا يوم من دول قبل الامتحان.");
      }
      if (k === 2 && !(Number(st.hours) > 0)) return T("How many hours?", "كام ساعة؟");
      return "";
    }
    function stepify() {
      if (st.step == null) st.step = 0;
      var rows = card.querySelectorAll(".exam__form > .exam__row"), last = GROUPS.length;
      card.classList.toggle("exam--review", st.step >= last);
      GROUPS.forEach(function (g, k) {
        g.forEach(function (ri, j) {
          var r = rows[ri]; if (!r) return;
          r.classList.toggle("is-cur", k === st.step); r.classList.toggle("is-todo", k > st.step); r.classList.toggle("is-done", k < st.step);
          if (k < st.step && j === 0) {
            var sum = document.createElement("button"); sum.type = "button"; sum.className = "exam__done" + (k === st.just ? " is-new" : ""); sum.setAttribute("data-ex-goto", k);
            sum.innerHTML = '<i>✓</i><span><small>' + esc(STEP_NAMES[k]) + "</small><b>" + esc(stepSay(k)) + '</b></span><em>' + esc(T("change", "غيّر")) + "</em>";
            r.parentNode.insertBefore(sum, r);
          }
        });
        if (k === st.step) {
          var lastRow = rows[g[g.length - 1]];
          var nav = document.createElement("div"); nav.className = "exam__nav";
          nav.innerHTML = (k > 0 ? '<button type="button" class="btn btn--ghost btn--sm" data-ex-step="back">‹ ' + esc(T("Back", "رجوع")) + "</button>" : "<span></span>") +
            '<span class="exam__pos">' + esc(T("Step " + (k + 1) + " of " + (last + 1), "خطوة " + (k + 1) + " من " + (last + 1))) + "</span>" +
            '<button type="button" class="btn btn--primary btn--sm" data-ex-step="next">' + esc(k === last - 1 ? T("See the plan →", "شوف الخطة ←") : T("Next →", "التالي ←")) + "</button>";
          lastRow.parentNode.insertBefore(nav, lastRow.nextSibling);
        }
      });
      // the progress line on top
      var form = card.querySelector(".exam__form"), bar = document.createElement("div"); bar.className = "exam__prog";
      bar.innerHTML = STEP_NAMES.map(function (n, k) { return '<span class="' + (k < st.step ? "done" : k === st.step ? "on" : "") + '"' + (k < st.step ? ' data-ex-goto="' + k + '"' : "") + "><i>" + (k < st.step ? "✓" : k + 1) + "</i><b>" + esc(n) + "</b></span>"; }).join("");
      form.parentNode.parentNode.insertBefore(bar, form.parentNode);
      if (st.step >= last) {
        var rv = document.createElement("div"); rv.className = "exam__ready";
        rv.innerHTML = "🎉 " + esc(T("All set — check the plan and your schedule, then book.", "كله جاهز — راجع الخطة وجدولك، وبعدين احجز."));
        form.appendChild(rv);
      }
      st.just = null;
      var cur = card.querySelector(".exam__row.is-cur input, .exam__row.is-cur button.chip");
      if (cur && st.focus) { cur.focus({ preventScroll: true }); st.focus = false; }
    }
    function goStep(k, say) {
      if (k > st.step) {
        var why = stepWhy(st.step);
        if (why) { toast(why, true); var r = card.querySelector(".exam__row.is-cur"); if (r) { r.classList.remove("is-shake"); void r.offsetWidth; r.classList.add("is-shake"); } return; }
        if (say) toast("✓ " + stepSay(st.step));
        st.just = st.step;
      }
      st.step = k; st.focus = true; render();
      var bar = card.querySelector(".exam__prog"); if (bar) bar.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }


    /* 👀 your diary inside their free window, day by day (owner, 2026-12-02: "while planning I must see what I have
       at that time — Abdallah's lesson, a routine"): each study day is a bar of their free time, with your lessons
       (their photo), routines and tasks laid on it, the free gaps in green, and the planned sessions outlined. */
    var busyData = null, busyKey = "", busyAsk = 0;
    function studyDays() {
      if (!st.date || !st.days.length) return [];
      var out = [], d = st.start ? dayDate(st.start) : (function () { var x = new Date(); x.setHours(12, 0, 0, 0); x.setDate(x.getDate() + 1); return x; })();
      var end = dayDate(st.date);
      while (d < end && out.length < 21) { if (st.days.indexOf(d.getDay()) >= 0) out.push(ymd(d)); d.setDate(d.getDate() + 1); }
      return out;
    }
    function winsOf(day) {
      return slotsFor(dayDate(day).getDay()).map(function (w) {
        var a = Meet.zonedToUtc(day + "T" + w.from, st.tz).getTime(), z = Meet.zonedToUtc(day + "T" + w.to, st.tz).getTime();
        if (z <= a) z += 864e5; return [a, z];
      }).filter(function (w) { return w[1] > w[0]; });
    }
    function winOf(day) { var ws = winsOf(day); if (!ws.length) return [Date.now(), Date.now() + 1]; return [Math.min.apply(null, ws.map(function (w) { return w[0]; })), Math.max.apply(null, ws.map(function (w) { return w[1]; }))]; }
    function loadBusy() {
      var days = studyDays(); if (!days.length) { busyData = null; return drawBusy(); }
      var w0 = winOf(days[0]), w1 = winOf(days[days.length - 1]), PAD = 90 * 60000;
      var key = days.join(",") + "|" + st.tz + JSON.stringify(st.wins);
      if (key === busyKey && busyData) return drawBusy();
      busyKey = key; var n = ++busyAsk;
      api("/api/sessions?resource=portal&do=busy&from=" + new Date(w0[0] - PAD).toISOString() + "&to=" + new Date(w1[1] + PAD).toISOString() + "&skip=" + (st.replace ? (state.detail.meetings || []).filter(function (m) { return m.exam; }).map(function (m) { return m.id; }).join(",") : ""))
        .then(function (r) { if (n === busyAsk) { busyData = r.busy || []; drawBusy(); } })
        .catch(function () { if (n === busyAsk) { busyData = []; drawBusy(); } });
    }
    function drawBusy() {
      var box = card.querySelector("#examBusy"); if (!box) return;
      var days = studyDays(), me = myZone(), name = firstName(state.detail.client.name) || T("Client", "العميل");
      if (!days.length) { box.innerHTML = '<div class="xb__empty">📅 ' + esc(T("Pick the exam day and study days — your schedule for those times shows here.", "اختار يوم الامتحان وأيام المذاكرة — جدولك في الأوقات دي هيظهر هنا.")) + "</div>"; return; }
      if (!busyData) { box.innerHTML = '<div class="xb__empty">⏳ ' + esc(T("Checking your schedule…", "بشيّك على جدولك…")) + "</div>"; return; }
      var PAD = 60 * 60000, planned = (plan && plan.occurrences) || [], tm = function (ms, z) { return Meet.fmtTime(new Date(ms), z); };
      var freeMin = 0, busyCount = 0;
      var rows = days.map(function (d) {
        var w = winOf(d), ws = winsOf(d), lo = w[0] - PAD, hi = w[1] + PAD, span = hi - lo, pct = function (x) { return Math.max(0, Math.min(100, (x - lo) / span * 100)); };
        var mine = busyData.filter(function (b) { var a = Date.parse(b.from_at), z = Date.parse(b.to_at); return a < hi && lo < z; });
        // free minutes inside their window
        var free = 0, any = false;
        ws.forEach(function (ww) {
          var cuts = mine.map(function (b) { return [Math.max(ww[0], Date.parse(b.from_at)), Math.min(ww[1], Date.parse(b.to_at))]; }).filter(function (c) { return c[1] > c[0]; }).sort(function (a, b) { return a[0] - b[0]; });
          var used = 0, at = ww[0]; cuts.forEach(function (c) { if (c[1] > at) { used += c[1] - Math.max(c[0], at); at = Math.max(at, c[1]); } });
          free += Math.max(0, (ww[1] - ww[0] - used) / 60000); if (cuts.length) any = true;
        });
        freeMin += free; if (any) busyCount++;
        var blocks = mine.map(function (b) {
          var a = Date.parse(b.from_at), z = Date.parse(b.to_at), L = pct(a), W = Math.max(2.5, pct(z) - L);
          var ic = b.who ? avatarHtml(b.who, "avatar--xs") : '<span class="xb__ic">' + (b.kind === "routine" ? "🔁" : "📌") + "</span>";
          return '<div class="xb__blk xb__blk--' + b.kind + '" style="left:' + L + "%;width:" + W + '%" title="' + esc((b.who ? b.who.name : b.title) + " · " + tm(a, me) + "–" + tm(z, me)) + '">' + ic + '<span class="xb__bt"><b>' + esc(b.who ? b.who.name.split(" ")[0] : b.title) + "</b><small>" + esc(tm(a, me) + "–" + tm(z, me)) + "</small></span></div>";
        }).join("");
        var plans = planned.filter(function (o) { return o.date === d || Meet.localFields(new Date(o.starts_at), st.tz).date === d; }).map(function (o) {
          var a = Date.parse(o.starts_at), z = a + st.chunk * 60000, L = pct(a), W = Math.max(2.5, pct(z) - L), bad = o.clashes && o.clashes.length;
          return '<div class="xb__plan' + (bad ? " is-bad" : "") + '" style="left:' + L + "%;width:" + W + '%"><span>' + (bad ? "⚠️" : "📝") + " " + esc(tm(a, me)) + "</span></div>";
        }).join("");
        var winHtml = ws.map(function (x) { var L = pct(x[0]), W = pct(x[1]) - L; return '<div class="xb__win" style="left:' + L + "%;width:" + W + '%"><span>' + esc(tm(x[0], me) + "–" + tm(x[1], me)) + "</span></div>"; }).join("");
        return '<div class="xb__row"><div class="xb__day"><b>' + esc(nice(d)) + "</b><small>" + (free >= st.chunk ? '<span class="ok">' + esc(T(fmtH(free / 60) + " free", fmtH(free / 60) + " فاضي")) + "</span>" : '<span class="no">' + esc(free ? T("only " + Math.round(free) + " min free", Math.round(free) + " دقيقة بس") : T("fully busy", "مشغول كله")) + "</span>") + "</small></div>" +
          '<div class="xb__bar">' + winHtml + blocks + plans + "</div></div>";
      }).join("");
      box.innerHTML = '<div class="xb__head"><b>👀 ' + esc(T("Your schedule in " + name + "'s free time", "جدولك في وقت " + name + " الفاضي")) + "</b><small>" + esc(T("your time · " + Meet.zoneLabel(me), "بتوقيتك · " + Meet.zoneLabel(me))) + "</small></div>" +
        '<div class="xb__legend"><span><i class="win"></i>' + esc(T(name + " is free", name + " فاضي")) + '</span><span><i class="meeting"></i>' + esc(T("your lessons", "دروسك")) + '</span><span><i class="routine"></i>' + esc(T("routines", "روتين")) + '</span><span><i class="task"></i>' + esc(T("tasks", "مهام")) + '</span><span><i class="plan"></i>' + esc(T("this plan", "الخطة دي")) + "</span></div>" +
        '<div class="xb__sum">' + (busyCount ? "⚠️ " + esc(T("You have something on " + busyCount + " of " + days.length + " days in this window.", "عندك حاجة في " + busyCount + " من " + days.length + " أيام في الوقت ده.")) : "✅ " + esc(T("You're free in this window on all " + days.length + " days.", "إنت فاضي في الوقت ده كل الـ" + days.length + " أيام."))) + " · " + esc(T(fmtH(freeMin / 60) + " free in total", fmtH(freeMin / 60) + " فاضي إجمالي")) + "</div>" +
        '<div class="xb__rows">' + rows + "</div>";
    }

    /* "not enough time" → ways to fix it, one tap each */
    function fixes() {
      var g0 = st.groups[0], days = studyDays().length, a = toM(g0.times[g0.times.length - 1].from), z = toM(g0.times[g0.times.length - 1].to);
      var fit = studyDays().reduce(function (s2, d) { return s2 + roomFor(dayDate(d).getDay()); }, 0), need = Number(st.hours) || 0, out = [];
      if (fit > 0 && fit < need) out.push(["hours", String(fit), T("Plan " + fmtH(fit) + " instead", "خليها " + fmtH(fit))]);
      if (days && need > fit && st.groups.length === 1) { var mins = Math.ceil((need - fit) / days * 60 / st.chunk) * st.chunk, nz = Math.min(z + mins, 23 * 60 + 30); var hm = String(Math.floor(nz / 60)).padStart(2, "0") + ":" + String(nz % 60).padStart(2, "0"); if (nz > z) out.push(["to", hm, T("Free until " + ampm(hm), "فاضي لحد " + ampm(hm))]); }
      if (st.days.length < 7) out.push(["all", "", T("Study every day", "مذاكرة كل يوم")]);
      if (st.date) { var later2 = new Date(dayDate(st.date)); out.push(["early", "", T("Start today", "ابدأ النهارده")]); }
      return out;
    }


    function body(preview) {
      var s = state.settings || {};
      return { client_id: state.clientId, timezone: st.tz, local: (st.start || st.date || ymd(new Date())) + "T" + st.from, duration_min: st.chunk,
        link: st.link === "meet" ? "" : (s.default_link || ""), topic: st.topic, preview: !!preview,
        exam: { date: st.date, days: st.days, from: st.from, to: st.to, hours: Number(st.hours), chunk: st.chunk, start: st.start || "", replace: st.replace,
          slots: st.slots, wins: st.per ? st.days.reduce(function (o, d) { o[d] = slotsFor(d); return o; }, {}) : null } };
    }
    function missing() {
      if (!st.date) return T("Pick the exam day.", "اختار يوم الامتحان.");
      if (!st.days.length) return T("Pick the days they can study.", "اختار الأيام اللي فاضي فيها.");
      if (!(Number(st.hours) > 0)) return T("How many hours?", "كام ساعة؟");
      return "";
    }
    function later(ms) {
      clearTimeout(timer); var why = missing();
      if (why) { plan = { error: why, soft: true }; return drawPlan(); }
      plan = { loading: true }; drawPlan();
      timer = setTimeout(function () {
        var n = ++ask;
        api("/api/sessions?resource=meetings", { method: "POST", body: body(true) })
          .then(function (r) { if (n === ask) { plan = r; drawPlan(); drawBusy(); } })
          .catch(function (e) { if (n === ask) { plan = { error: e.message }; drawPlan(); drawBusy(); } });
      }, ms == null ? 350 : ms);
    }

    function drawPlan() {
      var box = card.querySelector("#examPlan"); if (!box) return;
      if (!plan || plan.loading) { box.innerHTML = '<p class="muted">⏳ ' + esc(T("Working out the plan and checking your schedule…", "بحسب الخطة وبشيّك على جدولك…")) + "</p>"; return; }
      if (plan.error) {
        var fx = plan.soft ? [] : fixes();
        box.innerHTML = '<div class="' + (plan.soft ? "exam__soft" : "exam__err") + '"><p>' + (plan.soft ? "👉 " : "⚠️ ") + esc(plan.error) + "</p>" +
          (fx.length ? '<div class="exam__fixes"><small>' + esc(T("Fix it:", "الحل:")) + "</small>" + fx.map(function (f) { return '<button type="button" class="chip" data-ex-fix="' + f[0] + '" data-v="' + esc(f[1]) + '">' + esc(f[2]) + "</button>"; }).join("") + "</div>" : "") + "</div>";
        return;
      }
      var occ = plan.occurrences || [], s = plan.series || {}, me = myZone(), name = firstName(state.detail.client.name) || T("Client", "العميل");
      var byDay = {}, order = [];
      occ.forEach(function (o, i) { o.i = i; if (!byDay[o.date]) { byDay[o.date] = []; order.push(o.date); } byDay[o.date].push(o); });
      var tm = function (iso, z) { return Meet.fmtTime(new Date(iso), z); };
      box.innerHTML =
        '<div class="exam__sum"><div><b>' + occ.length + "</b><small>" + esc(T("sessions", "جلسة")) + "</small></div>" +
        "<div><b>" + esc(fmtH(occ.length * st.chunk / 60)) + "</b><small>" + esc(T("total", "إجمالي")) + "</small></div>" +
        "<div><b>" + order.length + "</b><small>" + esc(T("study days", "يوم مذاكرة")) + "</small></div>" +
        '<div class="' + (s.clashes ? "bad" : "ok") + '"><b>' + (s.clashes || "✓") + "</b><small>" + esc(s.clashes ? T("overlap you", "متداخلين معاك") : T("no overlaps", "مفيش تداخل")) + "</small></div></div>" +
        '<p class="exam__note muted">' + esc(s.note || "") + "</p>" +
        '<ol class="exam__days">' + order.map(function (d) {
          return '<li><div class="exam__day"><b>' + esc(nice(d)) + "</b><small>" + esc(T(daysLeft(st.date) - daysLeft(d) + " days before", "قبلها بـ" + (daysLeft(st.date) - daysLeft(d)) + " يوم")) + "</small></div><div class=\"exam__slots\">" +
            byDay[d].map(function (o) {
              var bad = o.clashes && o.clashes.length;
              return '<div class="exam__slot' + (bad ? " is-bad" : "") + '"><span dir="ltr">🧑 ' + esc(tm(o.starts_at, st.tz)) + "</span>" +
                (st.tz !== me ? '<span class="muted" dir="ltr">🏠 ' + esc(tm(o.starts_at, me)) + "</span>" : "") +
                (o.covered === false ? '<span class="badge badge--warn">' + esc(T("no credit", "مفيش رصيد")) + "</span>" : "") +
                (bad ? '<small class="exam__clash">⚠️ ' + o.clashes.map(function (c) { return esc((CLASH_ICON[c.kind] || "") + " " + c.title + " " + c.from + "–" + c.to); }).join(" · ") + "</small>" : "") + "</div>";
            }).join("") + "</div></li>";
        }).join("") + '<li class="exam__goal"><div class="exam__day"><b>🎯 ' + esc(nice(st.date)) + "</b><small>" + esc(T("Exam day", "يوم الامتحان")) + "</small></div></li></ol>" +
        '<div class="form__actions"><button type="button" class="btn btn--primary" data-ex="book">' +
        esc((st.replace ? "✏️ " : "") + (s.clashes ? T("Book " + occ.length + " anyway (" + s.clashes + " overlap)", "احجز الـ" + occ.length + " برضه (" + s.clashes + " متداخلين)") : T("Book " + occ.length + " sessions ✓", "احجز " + occ.length + " جلسة ✓"))) +
        '</button><small class="muted">' + esc(T("For you: times in " + Meet.zoneLabel(me) + " · for " + name + ": " + Meet.zoneLabel(st.tz), "عندك: " + Meet.zoneLabel(me) + " · عند " + name + ": " + Meet.zoneLabel(st.tz))) + "</small></div>";
    }

    function book(btn) {
      var s = plan.series || {};
      if (s.clashes && !confirm(T(s.clashes + " of these sessions overlap your schedule. Book anyway?", s.clashes + " من الجلسات متداخلين مع جدولك. تحجز برضه؟"))) return;
      var b = body(false); b.allow_overlap = true;
      busy(btn, true);
      api("/api/sessions?resource=meetings", { method: "POST", body: b }).then(function (r) {
        var gone = r.removed || [];
        state.detail.meetings = (state.detail.meetings || []).filter(function (m) { return gone.indexOf(m.id) === -1; }).concat(r.meetings || []);
        state.detail.client.exam = r.exam; state.detail.client.timezone = st.tz;
        st.saved = r.exam; st.replace = false; open = false; plan = null;
        toast(T((r.meetings || []).length + " exam sessions booked ✓", "اتحجز " + (r.meetings || []).length + " جلسة للامتحان ✓"));
        if (window.Go && Go.play) Go.play("coin");
        render(); renderMeetings(true);
      }).catch(function (e) { toast(e.message, true); busy(btn, false); });
    }

    function aheadList() { return (state.detail.meetings || []).filter(function (m) { return st.saved && st.saved.series_id && m.series_id === st.saved.series_id && new Date(m.starts_at) > new Date(); }).sort(function (a, b) { return new Date(a.starts_at) - new Date(b.starts_at); }); }
    /* ☝️ keep one session of the plan, cancel the rest still to come (owner, 2026-12-02: "Fatma asked to delete all, just one session") */
    function keepOne() {
      var list = aheadList(), me = myZone(), pick = list[0] && list[0].id;
      var box = document.createElement("div"); box.className = "pw-dlg";
      var draw = function () {
        box.innerHTML = '<div class="pw-dlg__card ko"><div class="pw-dlg__ic">☝️</div><h3>' + esc(T("Which session stays?", "أنهي جلسة تفضل؟")) + '</h3><p class="muted">' + esc(T("The other " + (list.length - 1) + " still to come will be cancelled. Done sessions stay.", "الـ" + (list.length - 1) + " التانيين الجايين هيتلغوا. اللي اتعمل خلاص هيفضل.")) + "</p>" +
          '<div class="ko__list">' + list.map(function (m) { var d = new Date(m.starts_at);
            return '<button type="button" class="ko__o' + (m.id === pick ? " is-on" : "") + '" data-ko="' + m.id + '"><i>' + (m.id === pick ? "✓" : "") + "</i><b>" + esc(d.toLocaleDateString(T("en-GB", "ar-EG"), { weekday: "short", day: "numeric", month: "short", timeZone: me })) + "</b><span>" + esc(Meet.fmtTime(d, me)) + "</span><small>" + esc(fmtH(m.duration_min / 60)) + "</small></button>"; }).join("") + "</div>" +
          '<div class="pw-dlg__acts"><button type="button" class="btn btn--ghost btn--sm" data-ko-x>' + esc(T("Cancel", "إلغاء")) + '</button><button type="button" class="btn btn--primary btn--sm" data-ko-go>' + esc(T("Keep this one · cancel " + (list.length - 1), "سيب دي · الغي " + (list.length - 1))) + "</button></div></div>";
      };
      draw(); document.body.appendChild(box); requestAnimationFrame(function () { box.classList.add("is-on"); });
      var close = function () { box.classList.remove("is-on"); setTimeout(function () { box.remove(); }, 200); };
      box.addEventListener("click", function (ev) {
        if (ev.target === box) return close();
        var b = ev.target.closest("button"); if (!b) return;
        if (b.hasAttribute("data-ko")) { pick = Number(b.getAttribute("data-ko")); return draw(); }
        if (b.hasAttribute("data-ko-x")) return close();
        if (b.hasAttribute("data-ko-go")) {
          b.disabled = true; b.textContent = T("Cancelling…", "بيتلغي…");
          api("/api/sessions?resource=meetings&client_id=" + state.clientId + "&exam=1&keep=" + pick, { method: "DELETE" }).then(function (r) {
            var gone = r.removed || [];
            state.detail.meetings = (state.detail.meetings || []).filter(function (m) { return gone.indexOf(m.id) === -1; });
            close(); toast("✓ " + T("Kept 1 session · cancelled " + gone.length, "فضلت جلسة واحدة · اتلغى " + gone.length));
            if (Go.play) Go.play("coin");
            render(); renderMeetings();
          }).catch(function (e) { toast(e.message, true); b.disabled = false; });
        }
      });
    }
    function reset(btn) {
      var ahead = (state.detail.meetings || []).filter(function (m) { return st.saved && m.series_id === st.saved.series_id && new Date(m.starts_at) > new Date(); }).length;
      if (!confirm(T("Reset the exam plan? " + ahead + " session(s) still to come will be cancelled. Sessions already done stay.", "تمسح خطة الامتحان؟ " + ahead + " جلسة جاية هتتلغي. اللي اتعمل خلاص هيفضل."))) return;
      busy(btn, true);
      api("/api/sessions?resource=meetings&client_id=" + state.clientId + "&exam=1", { method: "DELETE" }).then(function (r) {
        var gone = r.removed || [];
        state.detail.meetings = (state.detail.meetings || []).filter(function (m) { return gone.indexOf(m.id) === -1; });
        state.detail.client.exam = null; st.saved = null; open = false; plan = null;
        toast(T("Exam plan reset ✓", "خطة الامتحان اتمسحت ✓"));
        render(); renderMeetings();
      }).catch(function (e) { toast(e.message, true); busy(btn, false); });
    }

    card.addEventListener("click", function (ev) { var gp = ev.target.closest && ev.target.closest(".exam__prog [data-ex-goto]"); if (gp) return goStep(Number(gp.getAttribute("data-ex-goto"))); });
    card.addEventListener("click", function (ev) {
      var b = ev.target.closest("button"); if (!b || !st) return;
      var v;
      if (b.getAttribute("data-ex") === "toggle") { open = !open; st.replace = false; st.step = 0; if (open && st.saved && daysLeft(st.saved.date) <= 0) st.date = ""; return render(); }
      if (b.getAttribute("data-ex") === "book") return book(b);
      if (b.getAttribute("data-ex") === "edit") {
        var e = st.saved; st.date = e.date; st.days = e.days.slice(); st.from = e.from; st.to = e.to; st.hours = e.hours; st.chunk = e.chunk; st.tz = e.tz || st.tz; st.groups = groupsFrom(e); syncGroups();
        st.start = ""; st.replace = true; open = true; st.step = GROUPS.length; return render();
      }
      if (b.getAttribute("data-ex") === "reset") return reset(b);
      if (b.getAttribute("data-ex") === "keep") return keepOne();
      if ((v = b.getAttribute("data-pk-date"))) {
        var today = ymd(new Date()), plus = function (n) { var d = new Date(); d.setDate(d.getDate() + n); return ymd(d); };
        if (v === "date") return Pick.date(b, { title: T("Exam day", "يوم الامتحان"), value: st.date, min: plus(1), marks: st.start ? (function () { var m = {}; m[st.start] = "start"; return m; })() : null, study: st.days,
          quick: [[T("in 7 days", "بعد 7 أيام"), plus(7)], [T("in 14 days", "بعد 14 يوم"), plus(14)], [T("in 21 days", "بعد 21 يوم"), plus(21)], [T("in 30 days", "بعد 30 يوم"), plus(30)]],
          onPick: function (d) { st.date = d; if (st.start && st.start >= d) st.start = ""; toast("🎯 " + T("Exam on ", "الامتحان يوم ") + nice(d) + " · " + T("in " + daysLeft(d) + " days", "بعد " + daysLeft(d) + " يوم")); render(); } });
        var mk = {}; if (st.date) mk[st.date] = "exam";
        return Pick.date(b, { title: T("Start studying from", "يبدأ المذاكرة من"), value: st.start || today, min: today, max: st.date ? (function () { var d = dayDate(st.date); d.setDate(d.getDate() - 1); return ymd(d); })() : null, marks: mk, study: st.days, range: st.date ? [st.start || today, st.date] : null,
          quick: [[T("Today", "النهارده"), today], [T("Tomorrow", "بكرة"), plus(1)], [T("After tomorrow", "بعد بكرة"), plus(2)]],
          onPick: function (d) { st.start = d === today ? "" : d; toast("🚀 " + T("Starts ", "البداية ") + (d === today ? T("today", "النهارده") : nice(d))); render(); } });
      }
      if ((v = b.getAttribute("data-pk-time"))) {
        var pt = v.split("|"), gT = st.groups[Number(pt[0])], wT = gT && gT.times[Number(pt[1])]; if (!wT) return;
        return Pick.time(b, { title: (pt[2] === "from" ? T("Free from", "فاضي من") : T("Free until", "فاضي لحد")) + " · " + T(firstName(state.detail.client.name) + "'s clock", "بتوقيت " + firstName(state.detail.client.name)), value: wT[pt[2]],
          say: st.tz !== myZone() ? function (h) { return "🏠 " + mine2(h) + " " + T("your time", "بتوقيتك"); } : null,
          onPick: function (h) {
            wT[pt[2]] = h;
            if (pt[2] === "from" && toM(wT.to) <= toM(h)) wT.to = hmOf(toM(h) + 90);   // keep the window the right way round
            syncGroups(); render();
          } });
      }
      if ((v = b.getAttribute("data-g-day"))) {
        var pd = v.split("|"), g1 = st.groups[Number(pd[0])], dw = Number(pd[1]), ix = g1.days.indexOf(dw);
        if (slotOf(dw) >= 0 && slotOf(dw) !== Number(pd[0])) return toast(T("That day is in slot " + (slotOf(dw) + 1) + " already.", "اليوم ده في فترة " + (slotOf(dw) + 1) + " أصلاً."), true);
        if (ix >= 0) g1.days.splice(ix, 1); else g1.days.push(dw);
        syncGroups(); return render();
      }
      if ((v = b.getAttribute("data-g-all")) != null) { var ga = st.groups[Number(v)]; DAYS.forEach(function (d) { if (slotOf(d[0]) < 0) ga.days.push(d[0]); }); syncGroups(); return render(); }
      if (b.hasAttribute("data-g-add")) {
        var lastG = st.groups[st.groups.length - 1], lt = lastG.times[0];
        st.groups.push({ days: [], times: [{ from: toM(lt.from) < 15 * 60 ? "17:00" : "10:00", to: toM(lt.from) < 15 * 60 ? "20:00" : "13:00" }] });
        syncGroups(); toast("＋ " + T("Slot " + st.groups.length + " added — pick its days and times", "اتضافت فترة " + st.groups.length + " — اختار أيامها ومواعيدها")); render();
        var cards = card.querySelectorAll(".gp__card"); if (cards.length) { var lc = cards[cards.length - 1]; lc.classList.add("is-new"); lc.scrollIntoView({ behavior: "smooth", block: "nearest" }); }
        return;
      }
      if ((v = b.getAttribute("data-g-del")) != null) { var gd = st.groups[Number(v)]; if (gd.days.length && !confirm(T("Remove slot " + (Number(v) + 1) + "?", "تشيل فترة " + (Number(v) + 1) + "؟"))) return; st.groups.splice(Number(v), 1); syncGroups(); return render(); }
      if ((v = b.getAttribute("data-g-tadd")) != null) {
        var gt = st.groups[Number(v)], lw = gt.times[gt.times.length - 1], nf = Math.min(toM(lw.to) + 60, 22 * 60);
        gt.times.push({ from: hmOf(nf), to: hmOf(Math.min(nf + 120, 23 * 60 + 30)) }); syncGroups(); return render();
      }
      if ((v = b.getAttribute("data-g-tdel"))) { var pq = v.split("|"), gq = st.groups[Number(pq[0])]; if (gq.times.length > 1) gq.times.splice(Number(pq[1]), 1); syncGroups(); return render(); }
      if ((v = b.getAttribute("data-g-q"))) { var pw = v.split("|"), gw = st.groups[Number(pw[0])]; gw.times[gw.times.length - 1] = { from: pw[1].slice(0, 5), to: pw[1].slice(6) }; syncGroups(); return render(); }
      if ((v = b.getAttribute("data-ex-step"))) return goStep(v === "next" ? st.step + 1 : Math.max(0, st.step - 1), v === "next");
      if ((v = b.getAttribute("data-ex-goto")) != null) return goStep(Number(v));
      if ((v = b.getAttribute("data-ex-fix"))) {
        if (v === "hours") st.hours = Number(b.getAttribute("data-v"));
        else if (v === "to") { var g0 = st.groups[0]; g0.times[g0.times.length - 1].to = b.getAttribute("data-v"); syncGroups(); }
        else if (v === "all") { DAYS.forEach(function (d) { if (slotOf(d[0]) < 0) st.groups[0].days.push(d[0]); }); syncGroups(); }
        else if (v === "early") st.start = ymd(new Date());
        toast("✓ " + b.textContent); return render();
      }
      if ((v = b.getAttribute("data-ex-start"))) {
        if (v === "pick") { var sf = card.querySelector('[data-pk-date="start"]'); if (sf) sf.click(); return; }
        st.start = v === "now" ? "" : v; return render();
      }
      if ((v = b.getAttribute("data-ex-per")) != null) { st.per = v === "1"; if (st.per) st.days.forEach(function (d) { if (!st.wins[d] || !st.wins[d].length) st.wins[d] = st.slots.map(function (w) { return { from: w.from, to: w.to }; }); }); return render(); }
      if ((v = b.getAttribute("data-ex-wq"))) { var p = v.split("|"), L2 = st.wins[p[0]] = (st.wins[p[0]] || st.slots.map(function (w) { return { from: w.from, to: w.to }; })); L2[L2.length - 1] = { from: p[1].slice(0, 5), to: p[1].slice(6) }; return render(); }
      if ((v = b.getAttribute("data-sl-add"))) {
        var LA = v === "all" ? st.slots : (st.wins[v] = st.wins[v] || st.slots.map(function (w) { return { from: w.from, to: w.to }; }));
        var lastW = LA[LA.length - 1], nf = Math.min(toM(lastW.to) + 60, 22 * 60), hm2 = function (n) { return String(Math.floor(n / 60)).padStart(2, "0") + ":" + String(n % 60).padStart(2, "0"); };
        LA.push({ from: hm2(nf), to: hm2(Math.min(nf + 120, 23 * 60 + 30)) }); syncFirst();
        toast("＋ " + T("Another free time added — set its hours", "اتضاف وقت فاضي تاني — حدد ساعاته")); return render();
      }
      if ((v = b.getAttribute("data-sl-del"))) { var q2 = v.split("|"), LD = q2[0] === "all" ? st.slots : st.wins[q2[0]]; if (LD && LD.length > 1) { LD.splice(Number(q2[1]), 1); syncFirst(); } return render(); }
      if ((v = b.getAttribute("data-ex-date"))) st.date = v;
      else if ((v = b.getAttribute("data-ex-day")) != null) { v = Number(v); var i = st.days.indexOf(v); if (i >= 0) st.days.splice(i, 1); else st.days.push(v); }
      else if (b.hasAttribute("data-ex-all")) st.days = st.days.length === 7 ? [] : [0, 1, 2, 3, 4, 5, 6];
      else if ((v = b.getAttribute("data-ex-win"))) { st.slots[st.slots.length - 1] = { from: v.slice(0, 5), to: v.slice(6) }; syncFirst(); }
      else if ((v = b.getAttribute("data-ex-hours"))) st.hours = Number(v);
      else if ((v = b.getAttribute("data-ex-chunk"))) st.chunk = Number(v);
      else if ((v = b.getAttribute("data-ex-link"))) st.link = v;
      else return;
      render();
    });
    card.addEventListener("change", function (ev) {
      var sl = ev.target.getAttribute && ev.target.getAttribute("data-sl");
      if (sl) { var q3 = sl.split("|"), LS = q3[0] === "all" ? st.slots : (st.wins[q3[0]] = st.wins[q3[0]] || st.slots.map(function (w) { return { from: w.from, to: w.to }; })); if (LS[Number(q3[1])]) LS[Number(q3[1])][q3[2]] = ev.target.value; syncFirst(); return render(); }
      var wd = ev.target.getAttribute && ev.target.getAttribute("data-ex-wd");
      if (wd != null) { var cur2 = winFor(Number(wd)); st.wins[wd] = { from: cur2.from, to: cur2.to }; st.wins[wd][ev.target.getAttribute("data-k")] = ev.target.value; return render(); }
      var k = ev.target.getAttribute && ev.target.getAttribute("data-ex-in"); if (!k) return;
      st[k] = ev.target.value;
      if (k === "topic") return later();
      render();
    });
    card.addEventListener("input", function (ev) {
      var k = ev.target.getAttribute && ev.target.getAttribute("data-ex-in");
      if (k === "topic" || k === "hours") { st[k] = ev.target.value; later(600); }
    });
    return { load: load };
  })();

  /* ================= 💬 the client portal, admin side (owner, 2026-12-02) =================
     Inbox of messages and requests across clients; on a client's page: WhatsApp-like chat, their
     booking requests (confirm one of their times, decline, or offer another), and their activity
     with "drifting away" signals and ready offers; packages for sale with Ziina. */
  var aportal = (function () {
    var P = "/api/sessions?resource=portal";
    var card = $("#portalCard"), packsEl = $("#packsCard");
    var cur = null, view = "req", msgs = [], lastId = 0, seenId = 0, timer = null, ov = null, lastUnread = -1, sending = false;
    /* the chat lives in a floating bubble at the bottom corner (owner, 2026-12-02: "chat overlay, an icon down below") */
    var fab = document.createElement("button"), pop = document.createElement("div"), popOpen = false;
    fab.type = "button"; fab.className = "achat-fab"; fab.hidden = true; fab.setAttribute("aria-label", T("Chat", "الشات"));
    fab.innerHTML = '<span class="achat-fab__ic">💬</span><i class="achat-fab__n" hidden></i>';
    pop.className = "achat-pop"; pop.hidden = true; pop.setAttribute("role", "dialog");
    document.body.appendChild(fab); document.body.appendChild(pop);
    var chat = null, popMode = "list", inboxData = null;
    function fabCount(n) { var b = fab.querySelector(".achat-fab__n"); b.hidden = !n; b.textContent = n > 9 ? "9+" : n; fab.classList.toggle("has-new", !!n); }
    function showPop() { popOpen = true; pop.hidden = false; fab.classList.add("is-open"); requestAnimationFrame(function () { pop.classList.add("is-on"); }); }
    function openPop(client) {
      // on a client's page the bubble opens their chat; anywhere else, the list of conversations
      if (client) return openChat(client);
      if (state.route === "client" && cur && !popOpen) return openChat(cur);
      popMode = "list"; showPop(); drawList(); inbox();
    }
    function openChat(client) {
      if (!chat || chat.id !== client.id) { msgs = []; lastId = 0; seenId = 0; }
      chat = { id: client.id, name: client.name, photo: client.photo, gender: client.gender, last_seen_at: client.last_seen_at };
      popMode = "chat"; showPop();
      pop.innerHTML = '<div class="achat-pop__head"><button type="button" class="achat-pop__back" data-pop-list aria-label="' + esc(T("All chats", "كل المحادثات")) + '">‹</button><span class="achat-pop__pic">' + avatarHtml(chat, "avatar--sm") + '</span><div><b>' + esc(chat.name) + '</b><small data-pop-seen></small></div>' +
        (state.route === "client" && cur && cur.id === chat.id ? "" : '<button type="button" class="achat-pop__page" data-pop-page="' + chat.id + '" title="' + esc(T("Open their page", "افتح صفحته")) + '">↗</button>') +
        '<button type="button" class="achat-pop__x" data-pop-x aria-label="' + esc(T("Close", "قفل")) + '">✕</button></div>' +
        '<div class="achat"><div class="achat__body"></div><form class="achat__bar" data-ap-send><label class="achat__ico" title="' + esc(T("Send a file", "ابعت ملف")) + '"><input type="file" data-ap-file hidden />📎</label><textarea rows="1" data-ap-text placeholder="' + esc(T("Write a message", "اكتب رسالة")) + '"></textarea><button type="submit" class="achat__send">➤</button></form></div>';
      drawChat(true); fetchChat(true);
      var t2 = pop.querySelector("[data-ap-text]"); if (t2 && window.innerWidth > 700) setTimeout(function () { t2.focus(); }, 60);
    }
    function drawList() {
      if (!popOpen || popMode !== "list") return;
      var d = inboxData || { inbox: [] }, total = d.unread || 0;
      pop.innerHTML = '<div class="achat-pop__head"><span class="achat-pop__ic">💬</span><div><b>' + esc(T("Chats", "المحادثات")) + "</b><small>" + esc(total ? T(total + " new", total + " جديد") : T("all caught up", "مفيش جديد")) + '</small></div><button type="button" class="achat-pop__x" data-pop-x aria-label="' + esc(T("Close", "قفل")) + '">✕</button></div>' +
        ("PushManager" in window && !pushed ? '<button type="button" class="achat-pop__notif" data-ib-notif>🔔 ' + esc(T("Notify me on this device", "نبّهني على الجهاز ده")) + "</button>" : "") +
        '<div class="achat-list">' + ((d.inbox || []).map(function (x) {
          var l = x.last || {}, at = l.created_at ? new Date(l.created_at) : null;
          return '<button type="button" class="achat-li' + (x.unread ? " is-new" : "") + '" data-chat="' + x.id + '"><span class="ib-pic">' + avatarHtml(x, "avatar--sm") + '</span><span class="achat-li__t"><b>' + esc(x.name) + "</b><small>" + esc((l.sender === "admin" ? T("You: ", "إنت: ") : "") + (l.body || (l.file_name ? "📎 " + l.file_name : "")).slice(0, 70)) + "</small></span>" +
            '<span class="achat-li__end">' + (at ? "<small>" + esc(at.toDateString() === new Date().toDateString() ? tm(at.toISOString()) : at.toLocaleDateString(T("en-GB", "ar-EG"), { day: "numeric", month: "short" })) + "</small>" : "") +
            (x.unread ? '<span class="ib-badge">' + x.unread + "</span>" : "") + "</span></button>";
        }).join("") || '<p class="muted achat-list__empty">' + esc(T("No conversations yet. When a client writes or asks for a lesson, it shows here.", "مفيش محادثات لسه. لما عميل يكتب أو يطلب درس، هيظهر هنا.")) + "</p>") + "</div>";
    }
    function closePop() { if (!popOpen) return; popOpen = false; pop.classList.remove("is-on"); fab.classList.remove("is-open"); setTimeout(function () { if (!popOpen) pop.hidden = true; }, 200); }
    fab.addEventListener("click", function () { popOpen ? closePop() : openPop(); });
    pop.addEventListener("click", function (ev) {
      if (ev.target.closest("[data-pop-x]")) return closePop();
      if (ev.target.closest("[data-pop-list]")) { popMode = "list"; drawList(); return inbox(); }
      var pg = ev.target.closest("[data-pop-page]"); if (pg) { closePop(); return openClient(Number(pg.getAttribute("data-pop-page"))); }
      if (ev.target.closest("[data-ib-notif]")) return pushOn().then(function () { toast("🔔 " + T("Notifications on — even with the admin closed.", "التنبيهات اشتغلت — حتى والأدمن مقفول.")); drawList(); }).catch(function (e) { toast(e.message, true); });
      var li = ev.target.closest("[data-chat]");
      if (li) { var x = ((inboxData && inboxData.inbox) || []).filter(function (i) { return i.id === Number(li.getAttribute("data-chat")); })[0]; if (x) openChat(x); }
    });
    document.addEventListener("keydown", function (ev) { if (ev.key === "Escape" && popOpen) closePop(); });
    var tm = function (iso) { return new Date(iso).toLocaleTimeString(T("en-GB", "ar-EG"), { hour: "numeric", minute: "2-digit" }); };
    var when = function (iso, z) { return Meet.fmt(new Date(iso), z, { weekday: "short", day: "numeric", month: "short" }) + " · " + Meet.fmtTime(new Date(iso), z); };
    function linkify(x) { return esc(x).replace(/https?:\/\/[^\s<]+/g, function (u) { return '<a href="' + u + '" target="_blank" rel="noopener">' + u + "</a>"; }).replace(/\n/g, "<br>"); }

    /* ---------- client page card ---------- */
    function load(data) {
      var same = cur && cur.id === data.client.id;
      cur = data.client; ov = null;
      if (view === "chat") view = "req";
      draw(); fetchOverview(); if (popOpen) fetchChat(false);
      clearInterval(timer);
      timer = setInterval(function () { if (!document.hidden && popOpen && popMode === "chat") fetchChat(false); }, 4000);
    }
    function head() {
      var nReq = ov ? ov.requests.filter(function (r) { return r.status === "pending"; }).length : 0, nSig = ov ? ov.signals.length : 0;
      var seen = ov && ov.last_seen_at ? T("Last on their page " + rel(ov.last_seen_at), "آخر مرة فتح صفحته " + rel(ov.last_seen_at)) : T("Hasn't opened their page yet", "لسه مفتحش صفحته");
      var tb = ov && ov.profile && ov.profile.test_buyer, ps = ov && ov.pass;
      var passBtn = ps ? '<button type="button" class="ap-passbtn' + (ps.reset_asked_at ? " is-ask" : "") + '" data-ap-resetpass>' + esc(ps.reset_asked_at ? T("🔑 Forgot password — reset", "🔑 نسي الباسورد — اعمل جديد") : !ps.set ? T("🔑 No password yet", "🔑 لسه معملش باسورد") : ps.temp ? T("🔑 Temporary password sent", "🔑 اتبعتله باسورد مؤقت") : T("🔑 Reset password", "🔑 باسورد جديد")) + "</button>" : "";
      return '<div class="card__head"><h2>💬 ' + esc(T("Client portal", "بوابة العميل")) + '</h2><span class="muted ap-seen">' + esc(seen) + "</span>" +
        (ov ? '<button type="button" class="ap-testbtn' + (tb ? " is-on" : "") + '" data-ap-testtoggle title="' + esc(T("Shows a “Test buy (no money)” button on their page — Ziina test mode", "بيظهر زرار «شراء تجريبي (من غير فلوس)» في صفحته — Ziina وضع التجربة")) + '">🧪 ' + esc(tb ? T("Test buy: ON", "الشراء التجريبي: شغّال") : T("Test buy: off", "الشراء التجريبي: مقفول")) + "</button>" : "") + passBtn + "</div>" +
        // chips, not tabs inside a tab (audit #21); "See their page" lives once, in ⋯
        '<div class="ap-chips" role="group">' +
        '<button type="button" class="chip" data-pop-open>💬 ' + esc(T("Chat", "الشات")) + "</button>" +
        tabBtn("req", "📅 " + T("Requests", "الطلبات") + (nReq ? ' <i class="ap-n">' + nReq + "</i>" : "")) +
        tabBtn("act", "📊 " + T("Activity & offers", "النشاط والعروض") + (nSig ? ' <i class="ap-n ap-n--warm">' + nSig + "</i>" : "")) + "</div>";
    }
    function tabBtn(k, label) { return '<button type="button" class="chip" aria-pressed="' + (view === k) + '" data-ap-tab="' + k + '">' + label + "</button>"; }
    function rel(iso) { var m = Math.round((Date.now() - new Date(iso)) / 60000); return m < 2 ? T("just now", "دلوقتي") : m < 60 ? T(m + " min ago", "من " + m + " دقيقة") : m < 1440 ? T(Math.round(m / 60) + "h ago", "من " + Math.round(m / 60) + " ساعة") : T(Math.round(m / 1440) + " days ago", "من " + Math.round(m / 1440) + " يوم"); }
    function draw() {
      if (!cur) return;
      var body = view === "req" ? reqHtml() : actHtml();
      card.innerHTML = head() + '<div class="ap-body">' + body + "</div>";
      if (!cur.share_token) card.querySelector(".ap-body").insertAdjacentHTML("afterbegin", '<p class="ap-warn">🔗 ' + esc(T("Send their page link first (⋯ → Send their page link) — the portal lives on it.", "اعمل لينك صفحته الأول (⋯ ← ابعت لينك صفحته) — البوابة شغالة عليه.")) + "</p>");
    }

    /* chat */
    function drawChat(scroll) {
      var body = pop.querySelector(".achat__body"); if (!body) return;
      var near = body.scrollHeight - body.scrollTop - body.clientHeight < 120;
      body.innerHTML = listHtml();
      if (scroll || near) body.scrollTop = body.scrollHeight;
      var sn = pop.querySelector("[data-pop-seen]");
      var seenAt = chat && chat.last_seen_at ? chat.last_seen_at : ov && cur && chat && cur.id === chat.id ? ov.last_seen_at : null;
      if (sn) sn.textContent = seenAt ? T("On their page " + rel(seenAt), "فتح صفحته " + rel(seenAt)) : "";
    }
    function listHtml() {
      var last = "", prevSender = "";
      var list = msgs.map(function (m, i) {
        var d = new Date(m.at).toDateString(), sep = d !== last ? '<div class="achat__day"><span>' + esc(new Date(m.at).toLocaleDateString(T("en-GB", "ar-EG"), { weekday: "short", day: "numeric", month: "short" })) + "</span></div>" : ""; last = d;
        if (m.kind === "system") return sep + '<div class="achat__sys">' + linkify(m.body || "") + "<small>" + tm(m.at) + "</small></div>";
        var mine = m.sender === "admin";
        var firstOfRun = !mine && (prevSender !== "client" || sep); prevSender = m.sender;
        if (!mine) return sep + '<div class="achat__row' + (firstOfRun ? " is-first" : "") + '">' + (firstOfRun ? '<span class="achat__pic">' + avatarHtml(chat || cur, "avatar--xs") + "</span>" : '<span class="achat__pic"></span>') +
          '<div class="achat__msg is-them">' + fileHtml(m) + (m.body ? '<div class="achat__txt" dir="auto">' + linkify(m.body) + "</div>" : "") + '<span class="achat__meta">' + tm(m.at) + "</span></div></div>";
        return sep + '<div class="achat__msg ' + (mine ? "is-me" : "is-them") + '">' + fileHtml(m) + (m.body ? '<div class="achat__txt" dir="auto">' + linkify(m.body) + "</div>" : "") +
          '<span class="achat__meta">' + tm(m.at) + (mine ? ' <i class="' + (m.id <= seenId ? "is-read" : "") + '">✓✓</i>' : "") + "</span></div>";
      }).join("");
      return list || '<p class="muted achat__empty">' + esc(T("No messages yet. Say hi — they see it on their page, by notification and by email.", "مفيش رسايل لسه. قول أهلاً — هيشوفها على صفحته وفي التنبيهات والإيميل.")) + "</p>";
    }
    function fileHtml(m) {
      var f = m.file; if (!f) return "";
      var url = P + "&do=file&id=" + m.id;
      if (f.gone) return '<div class="achat__file is-gone">🗑️ ' + esc(f.name) + " · " + esc(T("deleted after 30 days", "اتمسح بعد 30 يوم")) + "</div>";
      if (/^image\//.test(f.type)) return '<a href="' + url + '" target="_blank" rel="noopener"><img class="achat__img" src="' + url + '" alt="" loading="lazy" /></a>';
      if (/^audio\//.test(f.type)) return '<audio controls preload="none" src="' + url + '"></audio>';
      return '<a class="achat__file" href="' + url + '" target="_blank" rel="noopener">📄 <b>' + esc(f.name) + "</b> <small>" + (f.size ? Files.size(f.size) : "") + "</small></a>";
    }
    function fetchChat(first) {
      if (!chat) return;
      var id = chat.id;
      return api(P + "&do=chat&client_id=" + id + "&after=" + lastId).then(function (d) {
        if (!chat || chat.id !== id) return;
        if (d.last_seen_at) chat.last_seen_at = d.last_seen_at;
        var fresh = (d.messages || []).filter(function (m) { return m.id > lastId; });
        var changed = fresh.length || d.seen !== seenId;
        if (fresh.length) { msgs = msgs.concat(fresh); lastId = fresh[fresh.length - 1].id; }
        seenId = d.seen;
        if (changed && popOpen && popMode === "chat") drawChat(fresh.length > 0 || first);
        if (fresh.some(function (m) { return m.sender === "client"; })) inbox();
      }).catch(function () {});
    }
    function send(text, file) {
      if (sending) return; sending = true;
      var to = chat ? chat.id : cur.id;
      var go = function (extra) { return api(P + "&do=chat", { method: "POST", body: Object.assign({ client_id: to, text: text || "" }, extra || {}) }); };
      var p;
      if (file) {
        toast(T("Uploading " + file.name + "…", "بيرفع " + file.name + "…"));
        p = (ov && ov.settings && ov.settings.r2
          ? api(P + "&do=r2", { method: "POST", body: { client_id: to, name: file.name, size: file.size } }).then(function (r) {
              return fetch(r.url, { method: "PUT", body: file }).then(function (x) { if (!x.ok) throw new Error(T("Upload failed", "الرفع فشل")); return go({ r2_key: r.key, file_name: file.name, file_size: file.size }); });
            })
          : Files.upload(file).then(function (uid) { return go({ upload_id: uid, file_name: file.name }); }));
      } else p = go();
      return p.then(function () { return fetchChat(false); }).catch(function (e) { toast(e.message, true); }).then(function () { sending = false; });
    }

    /* requests */
    function reqHtml() {
      if (!ov) return '<p class="muted">' + esc(T("Loading…", "بيحمّل…")) + "</p>";
      var mine = myZone();
      if (!ov.requests.length) return '<p class="muted">' + esc(T("No requests yet. When they ask for a lesson from their page, their free times show up here.", "مفيش طلبات لسه. لما يطلب درس من صفحته، الأوقات اللي فاضي فيها هتظهر هنا.")) + "</p>";
      return ov.requests.map(function (r) {
        var rp = r.repeat, rpTxt = rp ? (rp.interval === 2 ? T("every 2 weeks", "كل أسبوعين") : T("every week", "كل أسبوع")) + " · " + (rp.until === "count" ? T(rp.count + " lessons", rp.count + " دروس") : rp.until === "date" ? T("until ", "لحد ") + rp.until_date : T("until the credit runs out", "لحد ما الرصيد يخلص")) : "";
        var head = '<div class="areq__top"><b>' + (r.kind === "book" ? (rp ? "🔁 " + T("Repeating lessons", "دروس متكررة") : "📅 " + T("New lesson", "درس جديد")) : "🔁 " + T("Move a lesson", "تغيير ميعاد درس")) + "</b> · " + r.duration_min + T(" min", " دقيقة") + (rp ? ' · <span class="areq__rep">' + esc(rpTxt) + "</span>" : "") +
          ' · <span class="muted">' + esc(T("their zone ", "منطقته ") + Meet.zoneLabel(r.tz)) + '</span><span class="areq__st areq__st--' + r.status + '">' + esc(r.status) + "</span></div>" + (r.note ? '<p class="areq__note" dir="auto">💬 ' + esc(r.note) + "</p>" : "");
        if (r.status === "pending") return rhCard(Object.assign({}, r, { client: cur }), cur, false);
        if (r.status !== "pending") {
          var res = r.status === "approved" && r.chosen ? "✅ " + when(r.chosen, mine) : r.status === "countered" && r.counter ? "🕐 " + T("You offered ", "عرضت ") + when(r.counter.starts_at, mine) : "";
          return '<div class="areq areq--done">' + head + (res ? '<p class="muted">' + esc(res) + "</p>" : "") + "</div>";
        }
        var ba = r.kind === "reschedule" && r.current ? '<div class="areq__ba"><span class="areq__was">' + esc(T("Now", "دلوقتي")) + " <b>" + esc(when(r.current.starts_at, mine)) + '</b></span><span class="areq__arrow">→</span><span>' + esc(T("wants one of these:", "عايز واحد من دول:")) + "</span></div>" : "";
        return '<div class="areq">' + head + ba + '<div class="areq__slots">' + r.slots.map(function (x) {
          var bad = x.clashes && x.clashes.length;
          return '<div class="areq__slot' + (bad ? " is-bad" : "") + (x.past ? " is-past" : "") + '"><div><b>🏠 ' + esc(when(x.starts_at, mine)) + '</b><small>🧑 ' + esc(when(x.starts_at, r.tz)) + "</small>" +
            (bad ? '<small class="areq__clash">⚠️ ' + x.clashes.map(function (c) { return esc((CLASH_ICON[c.kind] || "") + " " + c.title + " " + c.from + "–" + c.to); }).join(" · ") + "</small>" : '<small class="areq__free">✓ ' + esc(T("you're free", "إنت فاضي")) + "</small>") + "</div>" +
            (x.past ? '<span class="muted">' + esc(T("passed", "فات")) + "</span>" : '<button type="button" class="btn btn--primary btn--sm" data-ap-ok="' + r.id + '" data-at="' + esc(x.starts_at) + '"' + (bad ? ' data-bad="1"' : "") + ">✅ " + esc(T("Confirm", "أكّد")) + "</button>") + "</div>";
        }).join("") + "</div>" +
          (rp && r.slots.length > 1 ? '<button type="button" class="btn btn--primary btn--sm areq__all" data-ap-okall="' + r.id + '">✅ ' + esc(T("Confirm all " + r.slots.length + " weekly times", "أكّد الـ" + r.slots.length + " مواعيد الأسبوعية")) + "</button>" : "") +
          (rp ? '<p class="muted areq__hint">' + esc(T("Each time you confirm becomes a weekly series in your diary, " + rpTxt + ".", "كل وقت بتأكّده بيبقى سلسلة أسبوعية في جدولك، " + rpTxt + ".")) + "</p>" : "") +
          '<details class="areq__more"><summary>' + esc(T("🕐 Offer another time · ❌ Decline", "🕐 اعرض وقت تاني · ❌ ارفض")) + "</summary>" +
          '<div class="areq__counter"><label>' + esc(T("Date", "التاريخ")) + '<input type="date" data-ap-cd="' + r.id + '" min="' + todayISO() + '" /></label><label>' + esc(T("Time", "الوقت")) + '<input type="time" step="900" data-ap-ct="' + r.id + '" /></label>' +
          '<label>' + esc(T("In", "بتوقيت")) + '<select data-ap-cz="' + r.id + '"><option value="mine">🏠 ' + esc(T("my time", "توقيتي")) + '</option><option value="theirs">🧑 ' + esc(T("their time", "توقيته")) + "</option></select></label></div>" +
          '<input class="areq__noteIn" data-ap-note="' + r.id + '" maxlength="300" placeholder="' + esc(T("A note for them (optional)", "ملاحظة ليه (اختياري)")) + '" />' +
          '<div class="areq__acts"><button type="button" class="btn btn--ghost btn--sm" data-ap-counter="' + r.id + '">🕐 ' + esc(T("Send this time", "ابعت الوقت ده")) + '</button><button type="button" class="btn btn--ghost btn--sm areq__no" data-ap-no="' + r.id + '">❌ ' + esc(T("Decline", "ارفض")) + "</button></div></details></div>";
      }).join("");
    }
    /* a decision the server wants a yes for (#12): it overlaps, it is a late move, or it goes past their hours.
       Resolves to the body to send again, or null to stop. */
    function needsYes(e, body) {
      var d2 = (e && e.data) || {};
      if (e.status !== 409) return Promise.resolve(null);
      if (d2.late_move && typeof body.charge_late !== "boolean") {
        return ask(T("Count it as a late cancel?", "يتحسب إلغاء متأخر؟"), T("They asked inside the free-cancel window. Count it as a late cancel (the lesson's hours are used), or move it for free?", "طلب جوه مهلة الإلغاء المجاني. يتحسب إلغاء متأخر (ساعات الحصة تتخصم)، ولا تغيّره ببلاش؟"), [
          { value: "charge", label: T("Count it (hours used)", "احسبه (تتخصم)"), cls: "btn--primary" }, { value: "free", label: T("Move it for free", "غيّره ببلاش") }, { value: "cancel", label: T("Cancel", "إلغاء"), cls: "btn--link" },
        ]).then(function (v) { if (!v) return null; body.charge_late = v === "charge"; return body; });
      }
      if (d2.beyond || /Book it anyway|beyond/i.test(e.message || "")) {
        if (body.beyond_credit) return Promise.resolve(null);
        return askYes(T("More than their hours", "أكتر من ساعاته"), T("This goes beyond their hours — book anyway (unpaid)?", "ده أكتر من الساعات اللي معاه — تحجز برضه (من غير دفع)؟"), T("Book anyway", "احجز برضه"))
          .then(function (y) { if (!y) return null; body.beyond_credit = true; return body; });
      }
      if ((d2.overlap || /overlap/i.test(e.message || "")) && !body.allow_overlap) {
        return askYes(T("It overlaps", "فيه تداخل"), e.message, T("Book anyway", "احجز برضه")).then(function (y) { if (!y) return null; body.allow_overlap = true; return body; });
      }
      return Promise.resolve(null);
    }
    /* ✕ Decline, with a few seconds to take it back (#25) */
    function declineLater(clientId, body, el) {
      later({
        msg: T("Request declined — they'll be told.", "الطلب اترفض — هيتبلّغ."),
        apply: function () { if (el) el.hidden = true; },
        revert: function () { if (el) el.hidden = false; },
        commit: function () { return api(P + "&do=decide", { method: "POST", keepalive: true, body: Object.assign({ client_id: clientId }, body) }); },
        done: function () { reqHome(); inbox(); if (state.route === "client" && cur && cur.id === clientId) openClient(clientId); },
      });
    }
    function decide(body, btn) {
      busy(btn, true);
      return api(P + "&do=decide", { method: "POST", body: Object.assign({ client_id: cur.id }, body) }).then(function () {
        if (window.Motion && body.action === "approve") Motion.burst(btn, 28);
        toast(body.action === "approve" ? T("Booked ✓ They were told.", "اتحجز ✓ واتبلّغ.") : body.action === "counter" ? T("Offer sent ✓", "العرض اتبعت ✓") : T("Declined — they were told.", "اترفض — واتبلّغ."));
        if (Go.play) Go.play("coin");
        return openClient(cur.id);
      }).catch(function (e) {
        busy(btn, false);
        return needsYes(e, body).then(function (again) { if (again) return decide(again, btn); if (e.status !== 409 || !(e.data && (e.data.late_move || e.data.beyond || e.data.overlap))) toast(e.message, true); });
      });
    }

    /* activity + offers */
    function actHtml() {
      if (!ov) return '<p class="muted">' + esc(T("Loading…", "بيحمّل…")) + "</p>";
      var s = ov.stats || {}, sig = ov.signals || [];
      var KIND = { "v:open": "👀 " + T("Opened the page", "فتح الصفحة"), "v:pack_view": "💳 " + T("Looked at packages", "شاف الباقات"), "v:book_start": "📅 " + T("Started booking", "بدأ يحجز"), "v:book_send": "📨 " + T("Sent a booking", "بعت طلب حجز"), request: "📅 " + T("Asked for a lesson", "طلب درس"), reschedule: "🔁 " + T("Asked to move", "طلب تغيير"), cancel: "🚫 " + T("Cancelled (in time)", "لغى (في الوقت)"), cancel_late: "⚠️ " + T("Cancelled late", "لغى متأخر"), paid: "💰 " + T("Paid", "دفع"), "v:pay_click": "💳 " + T("Clicked buy", "داس شراء"), pay_start: "💳 " + T("Opened Ziina", "فتح Ziina"), offer_sent: "🎁 " + T("You sent an offer", "بعتله عرض"), profile: "👤 " + T("Filled in their details", "كتب بياناته"), "v:chat_send": "💬 " + T("Sent a message", "بعت رسالة"), "v:cancel_open": "🤔 " + T("Thought about cancelling", "فكّر يلغي"), accepted_offer: "✅ " + T("Accepted your time", "وافق على وقتك") };
      var evs = (ov.events || []).filter(function (e) { return KIND[e.kind]; }).slice(0, 25);
      return '<div class="aact__stats">' +
        stat(s.month || 0, T("visits (30 days)", "زيارة (30 يوم)")) + stat(s.packs || 0, T("looked at packages", "مرة شاف الباقات")) + stat(s.starts || 0, T("booking starts", "مرة بدأ يحجز")) + stat(s.requests || 0, T("requests", "طلب")) + stat(s.cancels || 0, T("cancels", "إلغاء")) + "</div>" +
        '<h3 class="aact__h">' + esc(T("Signals", "إشارات")) + "</h3>" +
        (sig.length ? sig.map(function (g) {
          var o = ov.offers[g.offer] || {};
          return '<div class="aact__sig aact__sig--' + g.level + '"><b>' + (g.level === "hot" ? "🔥 " : "🌡️ ") + esc(T(g.en, g.ar)) + "</b>" + '<button type="button" class="btn btn--primary btn--sm" data-ap-offer="' + esc(g.offer) + '" data-reason="' + esc(g.key) + '">🎁 ' + esc(T("Send an offer", "ابعت عرض")) + "</button>" +
            '<p class="muted">' + esc(o.subject || "") + "</p></div>";
        }).join("") : '<p class="muted">✅ ' + esc(T("All good — nothing worrying.", "كله تمام — مفيش حاجة تقلق.")) + "</p>") +
        '<div class="aact__offer" id="apOffer" hidden></div>' +
        '<h3 class="aact__h">' + esc(T("Payments", "المدفوعات")) + ' <button type="button" class="btn btn--ghost btn--sm" data-ap-recheck>↻ ' + esc(T("Check with Ziina", "شيّك مع Ziina")) + "</button></h3>" +
        ((ov.payments || []).length ? ov.payments.map(function (p) { return '<div class="aact__row"><span>' + esc(fmtDate(p.created_at)) + " · " + fmtH(p.hours) + " · " + Number(p.amount) + " " + esc(p.currency) + (Number(p.vat) ? ' <small class="muted">(' + esc(T("incl. VAT ", "شامل ضريبة ")) + Number(p.vat) + ")</small>" : "") + '</span><b class="' + (p.status === "completed" ? "ok" : "") + '">' + esc(p.status) + (p.status === "completed" ? ' <button type="button" class="btn btn--ghost btn--sm" data-ap-inv="' + p.id + '">🧾</button>' : "") + "</b></div>"; }).join("") : '<p class="muted">' + esc(T("No online payments yet.", "مفيش مدفوعات أونلاين لسه.")) + "</p>") +
        '<h3 class="aact__h">' + esc(T("Recent activity", "آخر نشاط")) + "</h3>" +
        (evs.length ? '<ul class="aact__tl">' + evs.map(function (e) { return "<li><span>" + esc(KIND[e.kind]) + "</span><small>" + esc(rel(e.at)) + "</small></li>"; }).join("") + "</ul>" : '<p class="muted">' + esc(T("Nothing yet.", "لسه مفيش.")) + "</p>") +
        '<div class="aact__test"><label class="sx-chk"><input type="checkbox" data-ap-testbuyer' + (ov.profile.test_buyer ? " checked" : "") + " /> 🧪 " + esc(T("Test buyer — show a “Test buy (no money)” button on their page (Ziina test mode)", "مشتري تجريبي — يظهر زرار «شراء تجريبي (من غير فلوس)» في صفحته (Ziina وضع التجربة)")) + "</label>" +
          ((ov.payments || []).some(function (x) { return x.is_test; }) ? ' <button type="button" class="btn btn--ghost btn--sm" data-ap-purgetest>🧹 ' + esc(T("Delete test purchases", "امسح المشتريات التجريبية")) + "</button>" : "") + "</div>" +
        '<p class="muted aact__prof">' + (ov.profile.onboarded ? "✅ " + esc(T("Filled in their details", "كتب بياناته")) : "⏳ " + esc(T("Hasn't filled in their details yet", "لسه مكتبش بياناته"))) + "</p>";
    }
    function stat(n, label) { return '<div class="aact__stat"><b>' + n + "</b><small>" + esc(label) + "</small></div>"; }
    function fetchOverview() {
      if (!cur) return;
      var id = cur.id;
      api(P + "&do=overview&client_id=" + id).then(function (d) { if (cur && cur.id === id) { ov = d; draw(); if (popOpen) drawChat(false); } }).catch(function () {});
    }

    card.addEventListener("click", function (ev) {
      if (cur && rhClick(ev)) return;
      var b = ev.target.closest("button, [data-ap-tab]"); if (!b || !cur) return;
      var v;
      if (b.hasAttribute("data-pop-open")) return openPop();
      if (b.hasAttribute("data-ap-resetpass")) return resetPass(cur, b);
      if (b.hasAttribute("data-ap-purgetest")) {
        if (!confirm(T("Delete this client's test purchases and the hours they added?", "تمسح المشتريات التجريبية بتاعة العميل ده والساعات اللي ضافتها؟"))) return;
        busy(b, true);
        return api(P + "&do=purge_test", { method: "POST", body: { client_id: cur.id } })
          .then(function (r) { toast(T("🧹 " + r.payments + " test purchases deleted", "🧹 اتمسح " + r.payments + " شراء تجريبي")); return openClient(cur.id); })
          .catch(function (e) { toast(e.message, true); busy(b, false); });
      }
      if (b.hasAttribute("data-ap-testtoggle")) {
        var on = !(ov && ov.profile && ov.profile.test_buyer);
        busy(b, true);
        return api(P + "&do=test_buyer", { method: "POST", body: { client_id: cur.id, on: on } })
          .then(function () { if (ov) ov.profile.test_buyer = on; toast(on ? T("🧪 Test buy is ON — open their page → Buy hours", "🧪 الشراء التجريبي اشتغل — افتح صفحته ← اشتري ساعات") : T("Test buy is off", "الشراء التجريبي اتقفل")); draw(); })
          .catch(function (e) { toast(e.message, true); busy(b, false); });
      }
      if ((v = b.getAttribute("data-ap-tab"))) { view = v; draw(); fetchOverview(); return; }
      if ((v = b.getAttribute("data-ap-ok"))) {
        var note = card.querySelector('[data-ap-note="' + v + '"]');
        return decide({ request_id: Number(v), action: "approve", starts_at: b.getAttribute("data-at"), note: note ? note.value : "" }, b);
      }
      if ((v = b.getAttribute("data-ap-okall"))) {
        var nn = card.querySelector('[data-ap-note="' + v + '"]');
        return decide({ request_id: Number(v), action: "approve", all: true, note: nn ? nn.value : "" }, b);
      }
      if ((v = b.getAttribute("data-ap-no"))) { var n2 = card.querySelector('[data-ap-note="' + v + '"]'); return declineLater(cur.id, { request_id: Number(v), action: "decline", note: n2 ? n2.value : "" }, b.closest(".areq")); }
      if ((v = b.getAttribute("data-ap-counter"))) {
        var d = card.querySelector('[data-ap-cd="' + v + '"]').value, t = card.querySelector('[data-ap-ct="' + v + '"]').value, z = card.querySelector('[data-ap-cz="' + v + '"]').value;
        if (!d || !t) return toast(T("Pick a date and a time", "اختار تاريخ ووقت"), true);
        var r = ov.requests.filter(function (x) { return x.id === Number(v); })[0];
        var n3 = card.querySelector('[data-ap-note="' + v + '"]');
        return decide({ request_id: Number(v), action: "counter", counter: { local: d + "T" + t, tz: z === "theirs" ? r.tz : myZone() }, note: n3 ? n3.value : "" }, b);
      }
      if ((v = b.getAttribute("data-ap-offer"))) {
        var o = ov.offers[v] || {}, box = card.querySelector("#apOffer");
        box.hidden = false;
        box.innerHTML = '<label>' + esc(T("Subject", "العنوان")) + '<input data-of-s value="' + esc(o.subject || "") + '" /></label><label>' + esc(T("Message", "الرسالة")) + '<textarea data-of-t rows="4">' + esc(o.text || "") + "</textarea></label>" +
          '<p class="muted">' + esc(ov.settings.emails && ov.profile.email ? T("Goes to their chat and to " + ov.profile.email, "هيروح للشات بتاعه ولـ " + ov.profile.email) : T("Goes to their chat (emails are off or no email saved).", "هيروح للشات بتاعه (الإيميلات مقفولة أو مفيش إيميل).")) + "</p>" +
          '<div class="aact__code"><span>🏷 ' + esc(T("Add a code just for them:", "ضيف كود ليه هو بس:")) + '</span><input type="number" min="1" max="100" value="10" data-of-pct /> % · ' + esc(T("valid", "صالح")) + ' <input type="number" min="1" max="60" value="7" data-of-days /> ' + esc(T("days", "يوم")) + ' <button type="button" class="btn btn--ghost btn--sm" data-of-code>' + esc(T("Make code", "اعمل كود")) + "</button></div>" +
          '<div class="form__actions"><button type="button" class="btn btn--primary btn--sm" data-of-send="' + esc(b.getAttribute("data-reason")) + '">🎁 ' + esc(T("Send", "ابعت")) + '</button><button type="button" class="btn btn--ghost btn--sm" data-of-x>' + esc(T("Cancel", "إلغاء")) + "</button></div>";
        box.scrollIntoView({ behavior: "smooth", block: "center" });
        return;
      }
      if (b.hasAttribute("data-of-x")) { card.querySelector("#apOffer").hidden = true; return; }
      if (b.hasAttribute("data-of-code")) {
        var pct = Number(card.querySelector("[data-of-pct]").value) || 10, days = Number(card.querySelector("[data-of-days]").value) || 7;
        var code = (firstName(cur.name) || "VIP").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10) + pct;
        var until = new Date(Date.now() + days * 864e5).toISOString().slice(0, 10);
        busy(b, true);
        return api(P + "&do=promo", { method: "POST", body: { code: code + Math.floor(Math.random() * 90 + 10), kind: "percent", value: pct, client_id: cur.id, max_uses: 1, expires_at: until, note: "offer" } })
          .then(function (r) {
            var ta = card.querySelector("[data-of-t]");
            var link = cur.share_token ? location.origin + "/c/" + cur.share_token + "?code=" + r.code : "";
            ta.value = ta.value.replace(/\n*🏷[\s\S]*$/, "") + "\n\n🏷 " + T("Your code: ", "الكود بتاعك: ") + r.code + " — " + pct + T("% off any package until ", "% خصم على أي باقة لحد ") + until + (link ? "\n" + link : "");
            toast(T("Code " + r.code + " made ✓", "الكود " + r.code + " اتعمل ✓")); busy(b, false); packs();
          }).catch(function (e) { toast(e.message, true); busy(b, false); });
      }
      if ((v = b.getAttribute("data-of-send"))) {
        busy(b, true);
        return api(P + "&do=offer", { method: "POST", body: { client_id: cur.id, reason: v, subject: card.querySelector("[data-of-s]").value, text: card.querySelector("[data-of-t]").value } })
          .then(function (r) { toast(r.emailed ? T("Offer sent to the chat and by email ✓", "العرض اتبعت للشات وبالإيميل ✓") : T("Offer sent to their chat ✓", "العرض اتبعت للشات ✓")); card.querySelector("#apOffer").hidden = true; fetchOverview(); openPop(); })
          .catch(function (e) { toast(e.message, true); busy(b, false); });
      }
      if ((v = b.getAttribute("data-ap-inv"))) {
        return api(P + "&do=invoice&id=" + v).then(function (r) { Invoice.open(r.invoice, { ar: !!(window.I18N && I18N.ar) }); }).catch(function (e) { toast(e.message, true); });
      }
      if (b.hasAttribute("data-ap-recheck")) {
        busy(b, true);
        return api(P + "&do=recheck", { method: "POST", body: { client_id: cur.id } }).then(function (r) { toast(r.credited ? T(r.credited + " payment(s) added ✓", "اتضاف " + r.credited + " دفع ✓") : T("Nothing new from Ziina", "مفيش جديد من Ziina")); if (r.credited) openClient(cur.id); else fetchOverview(); })
          .catch(function (e) { toast(e.message, true); }).then(function () { busy(b, false); });
      }
    });
    card.addEventListener("change", function (ev) {
      if (!ev.target.hasAttribute || !ev.target.hasAttribute("data-ap-testbuyer") || !cur) return;
      var on = ev.target.checked;
      api(P + "&do=test_buyer", { method: "POST", body: { client_id: cur.id, on: on } })
        .then(function () { toast(on ? T("🧪 Test buy is on for " + cur.name, "🧪 الشراء التجريبي اشتغل لـ " + cur.name) : T("Test buy is off", "الشراء التجريبي اتقفل")); if (ov) ov.profile.test_buyer = on; })
        .catch(function (e) { toast(e.message, true); ev.target.checked = !on; });
    });
    pop.addEventListener("submit", function (ev) {
      if (!ev.target.hasAttribute("data-ap-send")) return;
      ev.preventDefault();
      var ta = ev.target.querySelector("[data-ap-text]"), text = ta.value.trim(); if (!text) return;
      ta.value = ""; send(text);
    });
    pop.addEventListener("keydown", function (ev) { if (ev.target.hasAttribute && ev.target.hasAttribute("data-ap-text") && ev.key === "Enter" && !ev.shiftKey) { ev.preventDefault(); ev.target.form.requestSubmit(); } });
    pop.addEventListener("change", function (ev) { if (ev.target.hasAttribute && ev.target.hasAttribute("data-ap-file")) { var f = ev.target.files[0]; ev.target.value = ""; if (f) send("", f); } });

    /* ---------- 📥 every open request on the clients home, acted on right there (owner, 2026-12-02) ---------- */
    var reqHomeEl = wait.reqBox, homeReqs = [], lastInbox = [];
    function decideFor(clientId, body, btn) {
      busy(btn, true);
      return api(P + "&do=decide", { method: "POST", body: Object.assign({ client_id: clientId }, body) }).then(function () {
        if (odlg && odlg.open) odlg.close();
        if (window.Motion && body.action === "approve") Motion.burst(btn, 28);
        toast(body.action === "approve" ? T("Booked ✓ They were told.", "اتحجز ✓ واتبلّغ.") : body.action === "counter" ? T("Offer sent ✓", "العرض اتبعت ✓") : T("Declined — they were told.", "اترفض — واتبلّغ."));
        if (Go.play) Go.play("coin");
        reqHome(); inbox();
        if (state.route === "client" && cur && cur.id === clientId) return openClient(clientId);
        if (state.route !== "client") return loadClients();   // the agenda and the cards show the new lesson at once
      }).catch(function (e) {
        busy(btn, false);
        return needsYes(e, body).then(function (again) { if (again) return decideFor(clientId, again, btn); if (e.status !== 409 || !(e.data && (e.data.late_move || e.data.beyond || e.data.overlap))) toast(e.message, true); });
      });
    }
    /* one request card, the same on the clients home and inside the client (owner, 2026-12-02) */
    function rhCard(r, client, showWho) {
      var mine = myZone(), rp = r.repeat;
      var inSeries = r.kind === "reschedule" && (r.scope === "following" || (r.current && r.current.series));
      var kind = r.kind === "reschedule" ? (inSeries ? "🔁 " + T("Repeating lesson", "درس متكرر") : "↔️ " + T("Move a lesson", "تغيير ميعاد")) : rp ? "🔁 " + T("New repeating lessons", "دروس متكررة جديدة") + " · " + (rp.interval === 2 ? T("every 2 weeks", "كل أسبوعين") : T("weekly", "كل أسبوع")) : "📅 " + T("New lesson", "درس جديد");
      var tags = [];
      if (r.kind === "reschedule") tags.push(r.scope === "following" ? ["is-all", T("this day + all after it", "اليوم ده وكل اللي بعده")] : inSeries ? ["is-one", T("this day only", "اليوم ده بس")] : ["is-one", T("one lesson", "درس واحد")]);
      if (r.kind === "reschedule" && r.current) tags.push(["is-day", T("from ", "من ") + when(r.current.starts_at, mine)]);
      if (r.late) tags.push(["is-late", T("⚠️ late move — inside the free-cancel window", "⚠️ تغيير متأخر — جوه مهلة الإلغاء المجاني")]);
      if (r.kind !== "reschedule" && rp) tags.push(["is-all", T(r.slots.length + " time" + (r.slots.length === 1 ? "" : "s") + " a week", r.slots.length + " مرة في الأسبوع")]);
      var first = String(client.name || "").split(" ")[0];
      var says = r.kind === "reschedule"
        ? (r.scope === "following" ? T(first + " wants to move this lesson and every lesson after it in the series.", first + " عايز يغيّر الدرس ده وكل اللي بعده في السلسلة.")
          : inSeries ? T(first + " wants to move only this day — the rest of the series stays the same.", first + " عايز يغيّر اليوم ده بس — باقي السلسلة زي ما هي.")
          : T(first + " wants to move this lesson to another time.", first + " عايز يغيّر ميعاد الدرس ده."))
        : rp ? T(first + " wants a repeating lesson. Confirming books the whole series.", first + " عايز درس متكرر. التأكيد بيحجز السلسلة كلها.")
        : T(first + " picked " + r.slots.length + " time" + (r.slots.length === 1 ? "" : "s") + " — confirm the one that suits you.", first + " اختار " + r.slots.length + " أوقات — أكّد اللي يناسبك.");
      var age = Math.round((Date.now() - new Date(r.created_at)) / 60000), ago = age < 60 ? T(age + " min ago", "من " + age + " دقيقة") : age < 1440 ? T(Math.round(age / 60) + "h ago", "من " + Math.round(age / 60) + " ساعة") : T(Math.round(age / 1440) + " days ago", "من " + Math.round(age / 1440) + " يوم");
      return '<div class="rh">' +
        '<div class="rh__who">' + (showWho ? '<button type="button" class="rh__name" data-rh-open="' + client.id + '">' + avatarHtml(client, "avatar--sm") + "<b>" + esc(client.name) + "</b></button>" : "") +
        '<span class="rh__kind">' + esc(kind) + " · " + r.duration_min + T(" min", " د") + "</span>" + tags.map(function (g) { return '<span class="rh__tag ' + g[0] + '">' + esc(g[1]) + "</span>"; }).join("") + '<small class="muted">' + esc(ago) + "</small></div>" +
        '<p class="rh__says">' + esc(says) + "</p>" +
        (r.kind === "reschedule" && r.current ? '<div class="areq__ba"><span class="areq__was">' + esc(T("Now", "دلوقتي")) + " <b>" + esc(when(r.current.starts_at, mine)) + '</b></span><span class="areq__arrow">→</span><span>' + esc(T("wants:", "عايز:")) + "</span></div>" : "") +
        (r.note ? '<p class="rh__note" dir="auto">💬 ' + esc(r.note) + "</p>" : "") +
        '<div class="rh__slots">' + r.slots.map(function (x) {
          var self = (x.clashes || []).filter(function (c) { return c.who && c.who.id === client.id; });
          var bad = x.clashes && x.clashes.length;
          var span2 = function (c) { return c.from_at ? Meet.fmtTime(new Date(c.from_at), mine) + " – " + Meet.fmtTime(new Date(c.to_at), mine) : c.from + " – " + c.to; };
          var clash = self.length ? '<div class="rh__clash rh__clash--self"><span class="rh__clash-ic">🔁</span><span><b>' + esc(T("Already booked", "محجوز قبل كده")) + "</b> — " + esc(T("they have a lesson then", "عنده درس في الوقت ده")) + "<br><small>🕒 " + esc(span2(self[0])) + "</small></span></div>" : bad ? x.clashes.slice(0, 2).map(function (c) {
            return '<div class="rh__clash">' + (c.who ? avatarHtml(c.who, "avatar--xs") : '<span class="rh__clash-ic">' + (c.kind === "routine" ? "🔁" : "📌") + "</span>") +
              "<span><b>" + esc(c.who ? c.who.name : c.title) + "</b> " + esc(c.who ? T("has a lesson", "عنده درس") : T("is on your plan", "في خطتك")) + "<br><small>🕒 " + esc(span2(c)) + "</small></span></div>";
          }).join("") + (x.clashes.length > 2 ? '<small class="rh__more">+' + (x.clashes.length - 2) + " " + esc(T("more", "كمان")) + "</small>" : "")
            : '<div class="rh__free">✓ ' + esc(T("You're free then", "إنت فاضي الوقت ده")) + "</div>";
          return '<div class="rh__slot' + (bad ? " is-bad" : "") + (x.past ? " is-past" : "") + '"><div class="rh__top"><span><b>' + esc(when(x.starts_at, mine)) + "</b><small>🌍 " + esc(T("their time ", "توقيته ") + Meet.fmtTime(new Date(x.starts_at), r.tz)) + "</small></span>" +
            (x.past ? '<span class="muted">' + esc(T("passed", "فات")) + "</span>" : self.length ? '<span class="rh__dup">' + esc(T("duplicate", "مكرر")) + "</span>" : '<button type="button" class="btn btn--primary btn--sm rh__ok" data-rh-ok="' + r.id + '" data-cid="' + client.id + '" data-at="' + esc(x.starts_at) + '"' + (bad ? " data-bad" : "") + ">✓ " + esc(T("Confirm", "أكّد")) + "</button>") + "</div>" + clash + "</div>";
        }).join("") + "</div>" +
        (function () {
          var live = r.slots.filter(function (x) { return !x.past; });
          var dup = live.length && live.every(function (x) { return (x.clashes || []).some(function (c) { return c.who && c.who.id === client.id; }); });
          if (!dup) return "";
          var w = live.map(function (x) { return when(x.starts_at, r.tz); }).join(", ");
          return '<div class="rh__dupbar"><span>⚠️ <b>' + esc(T("Duplicate request", "طلب مكرر")) + "</b> — " + esc(T(String(client.name || "").split(" ")[0] + " already has a lesson at this time.", String(client.name || "").split(" ")[0] + " عنده درس في الوقت ده أصلاً.")) + '</span><button type="button" class="btn btn--primary btn--sm" data-rh-dup="' + r.id + '" data-cid="' + client.id + '" data-when="' + esc(w) + '">↩️ ' + esc(T("Decline · tell them it's a duplicate", "ارفض · وقوله إنه مكرر")) + "</button></div>";
        })() +
        '<div class="rh__acts">' + (rp && r.slots.length > 1 ? '<button type="button" class="btn btn--primary btn--sm" data-rh-all="' + r.id + '" data-cid="' + client.id + '">✓ ' + esc(T("Confirm all weekly", "أكّد الكل أسبوعي")) + "</button>" : "") +
        '<button type="button" class="btn btn--ghost btn--sm" data-rh-offer="' + r.id + '" data-cid="' + client.id + '">🗓 ' + esc(T("Offer another time", "اعرض وقت تاني")) + '</button><button type="button" class="btn btn--ghost btn--sm rh__no" data-rh-no="' + r.id + '" data-cid="' + client.id + '">✕ ' + esc(T("Decline", "ارفض")) + "</button></div></div>";
    }
    function findReq(id) { return homeReqs.concat(ov ? ov.requests : []).filter(function (x) { return x.id === id; })[0]; }
    /* clicks on a request card, wherever it is */
    function rhClick(ev) {
      var b = ev.target.closest("button"); if (!b) return false; var v;
      if ((v = b.getAttribute("data-rh-open"))) { view = "req"; openClient(Number(v)).then(function () { card.scrollIntoView({ behavior: "smooth", block: "start" }); }); return true; }
      var cid = Number(b.getAttribute("data-cid"));
      if ((v = b.getAttribute("data-rh-ok"))) { decideFor(cid, { request_id: Number(v), action: "approve", starts_at: b.getAttribute("data-at") }, b); return true; }
      if ((v = b.getAttribute("data-rh-all"))) { decideFor(cid, { request_id: Number(v), action: "approve", all: true }, b); return true; }
      if ((v = b.getAttribute("data-rh-no"))) { declineLater(cid, { request_id: Number(v), action: "decline" }, b.closest(".rh")); return true; }
      if ((v = b.getAttribute("data-rh-dup"))) { decideFor(cid, { request_id: Number(v), action: "decline", duplicate: true, note: "You already have a lesson on " + b.getAttribute("data-when") + " (your time)." }, b); return true; }
      if ((v = b.getAttribute("data-rh-offer"))) { var r = findReq(Number(v)); if (r) offerTime(r, cid); return true; }
      return false;
    }

    /* 🗓 offer another time: a calendar → times (your busy ones marked) → a preview to confirm (owner, 2026-12-02) */
    var odlg = document.createElement("dialog"); odlg.className = "dialog offerdlg"; document.body.appendChild(odlg);
    function offerTime(r, cid) {
      var mine = myZone(), now = new Date();
      var st = { step: "day", m: new Date(now.getFullYear(), now.getMonth(), 1), date: "", time: "", zone: "mine", busy: {}, loading: false, note: "", dur: r.duration_min };
      var DURS = [30, 45, 60, 90, 120]; if (DURS.indexOf(r.duration_min) < 0) DURS.push(r.duration_min); DURS.sort(function (a, b) { return a - b; });
      var durTxt = function (n) { return n < 60 ? n + T(" min", " د") : (n % 60 ? (n / 60).toFixed(1) : n / 60) + T("h", " س"); };
      var z = function () { return st.zone === "mine" ? mine : r.tz; };
      var ymd = function (d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
      var asked = {}; r.slots.forEach(function (x) { asked[Meet.localFields(new Date(x.starts_at), mine).date] = true; });
      function slotsOf(date) { var out = []; for (var m = 7 * 60; m < 24 * 60; m += 30) out.push(String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0")); return out; }
      function loadBusy() {
        st.loading = true; st.busy = {}; draw();
        var list = slotsOf(st.date).map(function (hm) { var d = Meet.zonedToUtc(st.date + "T" + hm, z()); return d ? d.toISOString() : null; });
        api(P + "&do=clashcheck", { method: "POST", body: { starts: list.filter(Boolean), duration_min: st.dur, skip_meeting: r.meeting_id } }).then(function (d) {
          var k = 0; list.forEach(function (iso, i) { if (iso) { st.busy[i] = (d.clashes || [])[k] || []; k++; } });
          st.loading = false; draw();
        }).catch(function () { st.loading = false; draw(); });
      }
      function head(title, n) { return '<div class="od__head"><div class="od__steps">' + [1, 2, 3].map(function (i) { return '<i class="' + (i < n ? "done" : i === n ? "on" : "") + '"></i>'; }).join("") + '</div><h2>' + title + '</h2><button type="button" class="od__x" data-od="x" aria-label="Close">✕</button></div>' +
        '<p class="muted od__for">' + esc(T("For ", "لـ ")) + "<b>" + esc((r.client && r.client.name) || (cur && cur.name) || "") + "</b> · " + r.duration_min + T(" min", " دقيقة") + (r.kind === "reschedule" && r.current ? " · " + esc(T("now ", "دلوقتي ")) + esc(when(r.current.starts_at, mine)) : "") + "</p>"; }
      function draw() {
        var h = "";
        if (st.step === "day") {
          var y = st.m.getFullYear(), mo = st.m.getMonth(), first = new Date(y, mo, 1), lead = (first.getDay() + 6) % 7, dim = new Date(y, mo + 1, 0).getDate(), today = ymd(now);
          var cells = ""; for (var i = 0; i < lead; i++) cells += "<span></span>";
          for (var d = 1; d <= dim; d++) {
            var key = ymd(new Date(y, mo, d)), past = key < today;
            cells += '<button type="button" class="od__day' + (key === today ? " is-today" : "") + (key === st.date ? " is-on" : "") + (asked[key] ? " is-asked" : "") + '" data-od-day="' + key + '"' + (past ? " disabled" : "") + ">" + d + "</button>";
          }
          h = head("🗓 " + esc(T("Pick a day", "اختار اليوم")), 1) +
            '<div class="od__mon"><button type="button" class="iconbtn" data-od="prev">‹</button><b>' + esc(st.m.toLocaleDateString(T("en-GB", "ar-EG"), { month: "long", year: "numeric" })) + '</b><button type="button" class="iconbtn" data-od="next">›</button></div>' +
            '<div class="od__wk">' + (T("Mo Tu We Th Fr Sa Su", "ن ث ر خ ج س ح").split(" ").map(function (w) { return "<span>" + w + "</span>"; }).join("")) + '</div><div class="od__grid">' + cells + "</div>" +
            '<p class="muted od__legend"><i class="od__dot"></i> ' + esc(T("days they asked for", "الأيام اللي طلبها")) + "</p>";
        } else if (st.step === "time") {
          var list = slotsOf(st.date), nowMs = Date.now();
          h = head("🕐 " + esc(T("Pick a time", "اختار الوقت")), 2) +
            '<div class="od__bar"><button type="button" class="pt-link od__back" data-od="toDay">‹ ' + esc(new Date(st.date + "T12:00:00").toLocaleDateString(T("en-GB", "ar-EG"), { weekday: "long", day: "numeric", month: "short" })) + "</button>" +
            '<span class="od__zone"><button type="button" class="' + (st.zone === "mine" ? "is-on" : "") + '" data-od-zone="mine">🏠 ' + esc(T("My time", "توقيتي")) + '</button><button type="button" class="' + (st.zone === "theirs" ? "is-on" : "") + '" data-od-zone="theirs">🧑 ' + esc(T("Their time", "توقيته")) + "</button></span></div>" +
            '<div class="od__dur"><span>' + esc(T("Length", "المدة")) + "</span>" + DURS.map(function (n) { return '<button type="button" class="' + (st.dur === n ? "is-on" : "") + '" data-od-dur="' + n + '">' + esc(durTxt(n)) + (n === r.duration_min ? ' <small>' + esc(T("asked", "طلبه")) + "</small>" : "") + "</button>"; }).join("") + "</div>" +
            (st.loading ? '<p class="muted">⏳ ' + esc(T("Checking your schedule…", "بشيّك على جدولك…")) + "</p>" : "") +
            '<div class="od__times">' + list.map(function (hm, i) {
              var at = Meet.zonedToUtc(st.date + "T" + hm, z()); if (!at) return "";
              var past = at.getTime() < nowMs + 30 * 60000, busy = st.busy[i] && st.busy[i].length, other = Meet.fmtTime(at, st.zone === "mine" ? r.tz : mine);
              return '<button type="button" class="od__t' + (busy ? " is-busy" : "") + (st.time === hm ? " is-on" : "") + '" data-od-time="' + hm + '"' + (past ? " disabled" : "") + (busy ? ' title="' + esc(st.busy[i].map(function (c) { return c.title + " " + c.from + "–" + c.to; }).join(", ")) + '"' : "") + ">" +
                "<b>" + esc(Meet.fmtTime(at, z())) + "</b><small>" + esc((st.zone === "mine" ? T("them ", "هو ") : T("you ", "إنت ")) + other) + "</small>" + (busy ? "<em>" + esc(T("busy", "مشغول")) + "</em>" : "") + "</button>";
            }).join("") + "</div>";
        } else {
          var at2 = Meet.zonedToUtc(st.date + "T" + st.time, z()), i2 = slotsOf(st.date).indexOf(st.time), cl = st.busy[i2] || [];
          h = head("👀 " + esc(T("Check and send", "راجع وابعت")), 3) +
            '<div class="od__pv"><div><span>🏠 ' + esc(T("You", "إنت")) + "</span><b>" + esc(when(at2.toISOString(), mine)) + "</b><small>" + esc(Meet.zoneLabel(mine)) + "</small></div>" +
            "<div><span>🧑 " + esc((r.client && r.client.name) || (cur && cur.name) || T("Them", "هو")) + "</span><b>" + esc(when(at2.toISOString(), r.tz)) + "</b><small>" + esc(Meet.zoneLabel(r.tz)) + "</small></div>" +
            "<div><span>⏳ " + esc(T("Length", "المدة")) + "</span><b>" + esc(durTxt(st.dur)) + "</b>" + (st.dur !== r.duration_min ? "<small>" + esc(T("they asked for ", "طلب ") + durTxt(r.duration_min)) + "</small>" : "") + (r.repeat ? "<small>🔁 " + esc(T("repeats as they asked", "بيتكرر زي ما طلب")) + "</small>" : "") + "</div></div>" +
            (cl.length ? '<p class="od__warn">⚠️ ' + esc(T("Overlaps: ", "متداخل مع: ")) + esc(cl.map(function (c) { return c.title + " " + c.from + "–" + c.to; }).join(", ")) + "</p>" : '<p class="od__ok">✓ ' + esc(T("You're free then", "إنت فاضي الوقت ده")) + "</p>") +
            '<textarea class="od__note" rows="2" placeholder="' + esc(T("A note for them (optional)", "ملاحظة ليه (اختياري)")) + '">' + esc(st.note) + "</textarea>" +
            '<div class="dialog__actions"><button type="button" class="btn btn--ghost" data-od="toTime">← ' + esc(T("Back", "رجوع")) + '</button><button type="button" class="btn btn--primary" data-od="send">' + esc(cl.length ? T("Send anyway", "ابعت برضه") : T("Send this time ✓", "ابعت الوقت ده ✓")) + "</button></div>";
        }
        odlg.innerHTML = h;
        var nt = odlg.querySelector(".od__note"); if (nt) nt.oninput = function () { st.note = this.value; };
      }
      odlg.onclick = function (ev) {
        if (ev.target === odlg) return odlg.close();
        var b = ev.target.closest("button"); if (!b) return; var v;
        if ((v = b.getAttribute("data-od-day"))) { st.date = v; st.time = ""; st.step = "time"; return loadBusy(); }
        if ((v = b.getAttribute("data-od-zone"))) { st.zone = v; st.time = ""; return loadBusy(); }
        if ((v = b.getAttribute("data-od-dur"))) { st.dur = Number(v); st.time = ""; return loadBusy(); }
        if ((v = b.getAttribute("data-od-time"))) { st.time = v; st.step = "preview"; return draw(); }
        v = b.getAttribute("data-od");
        if (v === "x") return odlg.close();
        if (v === "prev") { st.m = new Date(st.m.getFullYear(), st.m.getMonth() - 1, 1); return draw(); }
        if (v === "next") { st.m = new Date(st.m.getFullYear(), st.m.getMonth() + 1, 1); return draw(); }
        if (v === "toDay") { st.step = "day"; return draw(); }
        if (v === "toTime") { st.step = "time"; return draw(); }
        if (v === "send") {
          var at3 = Meet.zonedToUtc(st.date + "T" + st.time, z()), i3 = slotsOf(st.date).indexOf(st.time), busy3 = (st.busy[i3] || []).length > 0;
          decideFor(cid, { request_id: r.id, action: "counter", counter: { starts_at: at3.toISOString(), duration_min: st.dur }, note: st.note, allow_overlap: busy3 }, b).then(function () { if (odlg.open) odlg.close(); });
        }
      };
      draw(); odlg.showModal();
    }


    /* a temporary password for a client: make it, then copy / WhatsApp / email it (owner, 2026-12-02) */
    function resetPass(client, btn) {
      if (!client) return;
      /* owner, 2026-12-09: a reset clears the password: their link asks for a new one the next time it opens */
      if (!confirm(T("Reset " + client.name + "'s password? Their current one stops working, and the next time they open their link it asks them to make a new one.", "تعمل ريسيت لباسورد " + client.name + "؟ الباسورد القديم هيبطل، وأول ما يفتح اللينك بتاعه هيطلب منه باسورد جديد."))) return;
      if (btn) btn.disabled = true;
      api(P + "&do=reset_pass", { method: "POST", body: { client_id: client.id, open: true } }).then(function (d) {
        if (btn) btn.disabled = false;
        var first = String(client.name || "").split(" ")[0];
        var msg = "Hi " + first + "! Your password was reset. Open your page" + (d.link ? " " + d.link : "") + " and choose a new password.";
        d.temp = d.link || "";
        var phone = String(d.phone || "").replace(/[^\d]/g, "");
        var box = document.createElement("div"); box.className = "pw-dlg";
        box.innerHTML = '<div class="pw-dlg__card"><div class="pw-dlg__ic">🔑</div><h3>' + esc(T("Password reset for ", "ريسيت الباسورد لـ ") + client.name) + "</h3>" +
          '<button type="button" class="pw-dlg__code" data-pw-copy title="' + esc(T("Copy", "انسخ")) + '">' + esc(d.temp) + "<small>" + esc(T("tap to copy", "دوس عشان تنسخ")) + "</small></button>" +
          '<p class="muted">' + esc(T("Their link now asks for a new password when they open it. Send them the link.", "اللينك بتاعه دلوقتي هيطلب باسورد جديد أول ما يفتحه. ابعتله اللينك.")) + "</p>" +
          '<div class="pw-dlg__acts">' + (phone ? '<a class="btn btn--primary btn--sm pw-wa" target="_blank" rel="noopener" href="https://wa.me/' + phone + "?text=" + encodeURIComponent(msg) + '">🟢 WhatsApp</a>' : "") +
          (d.email ? '<button type="button" class="btn btn--ghost btn--sm" data-pw-mail>📧 ' + esc(T("Email it", "ابعته إيميل")) + "</button>" : "") +
          '<button type="button" class="btn btn--ghost btn--sm" data-pw-msg>📋 ' + esc(T("Copy message", "انسخ الرسالة")) + '</button></div><button type="button" class="pw-dlg__x" data-pw-x>' + esc(T("Done", "تمام")) + "</button></div>";
        document.body.appendChild(box); requestAnimationFrame(function () { box.classList.add("is-on"); });
        var copy = function (s, what) { (navigator.clipboard ? navigator.clipboard.writeText(s) : Promise.reject()).then(function () { toast("✓ " + what); }).catch(function () { prompt(T("Copy this:", "انسخ ده:"), s); }); };
        box.addEventListener("click", function (ev) {
          var b = ev.target.closest("button"); if (ev.target === box || (b && b.hasAttribute("data-pw-x"))) { box.classList.remove("is-on"); setTimeout(function () { box.remove(); }, 200); return; }
          if (!b) return;
          if (b.hasAttribute("data-pw-copy")) return copy(d.temp, T("Link copied", "اللينك اتنسخ"));
          if (b.hasAttribute("data-pw-msg")) return copy(msg, T("Message copied", "الرسالة اتنسخت"));
          if (b.hasAttribute("data-pw-mail")) { b.disabled = true; api(P + "&do=mail_pass", { method: "POST", body: { client_id: client.id, temp: d.temp, open: true } }).then(function () { toast("📧 " + T("Emailed to ", "اتبعت لـ ") + d.email); b.textContent = "✓ " + T("Emailed", "اتبعت"); }).catch(function (e) { toast(e.message, true); b.disabled = false; }); }
        });
        if (cur && cur.id === client.id) fetchOverview();
        reqHome();
      }).catch(function (e) { if (btn) btn.disabled = false; toast(e.message, true); });
    }
    function reqHome() {
      return api(P + "&requests=1").then(function (d) {
        homeReqs = d.requests || [];
        var resets = d.resets || [];
        if (!homeReqs.length && !resets.length) { reqHomeEl.innerHTML = ""; renderWait(); return; }
        var resetHtml = resets.map(function (x) {
          return '<div class="pw-ask">' + avatarHtml(x, "avatar--sm") + "<span><b>" + esc(x.name) + "</b> " + esc(T("forgot their password", "نسي الباسورد")) + "<small>" + esc(rel(x.at)) + '</small></span><button type="button" class="btn btn--primary btn--sm" data-pw-reset="' + x.id + '">🔑 ' + esc(T("Reset", "اعمل جديد")) + "</button></div>";
        }).join("");
        var mine = myZone();
        reqHomeEl.innerHTML = resetHtml + (homeReqs.length ? '<div class="rh-list">' + homeReqs.map(function (r) { return rhCard(r, r.client, true); }).join("") + "</div>" : "");
        reqHomeEl.querySelectorAll("[data-pw-reset]").forEach(function (b) { b.addEventListener("click", function () { var id = Number(b.getAttribute("data-pw-reset")), x = resets.filter(function (r) { return r.id === id; })[0]; resetPass(x, b); }); });
        renderWait();
      }).catch(function () {});
    }
    reqHomeEl.addEventListener("click", function (ev) { rhClick(ev); });
    /* labels on the outside of each client card: requests, unread messages, a lesson today */
    function paintFlags() {
      var today = new Date().toDateString();
      document.querySelectorAll("#clientGrid .client-card").forEach(function (el) {
        var id = Number(el.getAttribute("data-id")), x = lastInbox.filter(function (i) { return i.id === id; })[0] || {};
        var lesson = (state.agenda || []).filter(function (m) { return m.client_id === id && new Date(m.starts_at).toDateString() === today && new Date(m.starts_at).getTime() + m.duration_min * 60000 > Date.now(); })[0];
        var old = el.querySelector(".cc-flags"); if (old) old.remove();
        var f = [];
        if (x.pending) f.push('<span class="cc-flag cc-flag--req">📅 ' + x.pending + " " + esc(T(x.pending === 1 ? "request" : "requests", "طلب")) + "</span>");
        if (x.unread) f.push('<span class="cc-flag cc-flag--msg">💬 ' + x.unread + "</span>");
        if (lesson) f.push('<span class="cc-flag cc-flag--today">🟢 ' + esc(T("Today ", "النهارده ") + Meet.fmtTime(new Date(lesson.starts_at), myZone())) + "</span>");
        if (f.length) el.insertAdjacentHTML("afterbegin", '<span class="cc-flags">' + f.join("") + "</span>");
        el.classList.toggle("has-flags", f.length > 0);
      });
    }
    window.__paintFlags = paintFlags;

    /* ---------- inbox across clients, polled; a browser notification when something new comes in ----------
       It feeds the chat bubble, the flags on the client cards and "Waiting for you" (the side panel is gone: audit #26). */
    function inbox() {
      return api(P + "&inbox=1").then(function (d) {
        var items = (d.inbox || []).filter(function (x) { return x.unread || x.pending; });
        var total = (d.unread || 0) + (d.pending || 0);
        if (lastUnread >= 0 && total > lastUnread && "Notification" in window && Notification.permission === "granted" && document.hidden) {
          try { new Notification(T("New from a client", "جديد من عميل"), { body: items.map(function (x) { return x.name + (x.pending ? " · 📅" : "") + (x.unread ? " · 💬" + x.unread : ""); }).join("\n"), icon: "/logo/icon-192.png", tag: "admin-inbox" }); } catch (e) {}
        }
        lastUnread = total;
        lastInbox = d.inbox || []; window.__inboxRows = lastInbox; paintFlags();
        if (state.route === "client" && window.__paintQuick) window.__paintQuick();
        if (state.route !== "client" && state.clients && state.clients.length) renderClientGrid();
        inboxData = d; fab.hidden = false; fabCount(d.unread || 0); drawList();
        document.title = (total ? "(" + total + ") " : "") + document.title.replace(/^\(\d+\) /, "");
        renderWait();
      }).catch(function () {});
    }
    setInterval(function () { if (!document.hidden && state.loaded) { inbox(); if (state.route !== "client") reqHome(); } }, 25000);
    // coming back to the tab refreshes what waits for you (the blocking "did it happen?" popup is gone: audit #7)
    document.addEventListener("visibilitychange", function () { if (document.visibilityState === "visible" && state.loaded) { wait.load(); inbox(); } });
    setInterval(function () { if (!document.hidden && state.loaded && popOpen && popMode === "list") inbox(); }, 8000);

    /* notifications with the admin closed: this device subscribes once (Web Push via /portal-sw.js) */
    var pushed = false;
    function b64key(x) { var p = "=".repeat((4 - (x.length % 4)) % 4), r = atob((x + p).replace(/-/g, "+").replace(/_/g, "/")), a = new Uint8Array(r.length); for (var i = 0; i < r.length; i++) a[i] = r.charCodeAt(i); return a; }
    function pushOn() {
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) return Promise.reject(new Error(T("This browser can't do notifications.", "المتصفح ده مبيدعمش التنبيهات.")));
      return api(P + "&do=pushkey").then(function (k) {
        if (!k.key) throw new Error(T("Notification keys are not set up.", "مفاتيح التنبيهات مش متظبطة."));
        return navigator.serviceWorker.register("/portal-sw.js", { scope: "/" }).then(function () {
      // subscribing needs an active worker: wait until it is ready (a fresh install is still "installing")
      return navigator.serviceWorker.ready;
    }).then(function (reg) {
          return Notification.requestPermission().then(function (perm) {
            if (perm !== "granted") throw new Error(T("Notifications are blocked in this browser.", "التنبيهات مقفولة في المتصفح ده."));
            return reg.pushManager.getSubscription().then(function (x) { return x || reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64key(k.key) }); });
          });
        });
      }).then(function (sub) { return api(P + "&do=push", { method: "POST", body: { sub: sub.toJSON() } }); }).then(function () { pushed = true; });
    }
    if ("serviceWorker" in navigator) navigator.serviceWorker.getRegistration("/").then(function (reg) { if (reg && reg.pushManager) reg.pushManager.getSubscription().then(function (x) { if (x) { pushed = true; api(P + "&do=push", { method: "POST", body: { sub: x.toJSON() } }).catch(function () {}); } }); }).catch(function () {});

    /* ---------- packages for sale (Ziina) + portal settings ---------- */
    var editing = null, promoEdit = null, PK = { packs: [], clients: [], promos: [] };
    function fld(label, input, wide) { return '<label class="sx-f' + (wide ? " sx-f--wide" : "") + '"><span>' + esc(label) + "</span>" + input + "</label>"; }
    function promoLine(x) {
      var pk = PK.packs.filter(function (y) { return y.id === x.pack_id; })[0];
      var off = x.kind === "percent" ? x.value + "%" : x.value + " " + ((pk && pk.currency) || "AED");
      var exp = x.expires_at ? String(x.expires_at).slice(0, 10) : "";
      var dead = !x.active || (x.max_uses != null && x.used >= x.max_uses) || (exp && exp < todayISO());
      var uses = x.max_uses != null ? Math.min(100, Math.round((x.used / x.max_uses) * 100)) : 0;
      return '<div class="tk' + (dead ? " is-off" : "") + '"><div class="tk__l"><b class="tk__off">−' + esc(off) + '</b><small>' + esc(x.kind === "percent" ? T("off", "خصم") : T("off", "خصم")) + "</small></div>" +
        '<div class="tk__r"><div class="tk__top"><code class="tk__code">' + esc(x.code) + '</code><span class="tk__acts"><button type="button" class="iconbtn" title="' + esc(T("Copy the code", "انسخ الكود")) + '" data-pc-copy="' + esc(x.code) + '">🔗</button><button type="button" class="iconbtn" data-pc-edit="' + x.id + '">✎</button><button type="button" class="iconbtn" data-pc-del="' + x.id + '">✕</button></span></div>' +
        '<div class="tk__tags"><span>📦 ' + esc(pk ? fmtH(pk.hours) : T("All packages", "كل الباقات")) + "</span><span>👤 " + esc(x.client_name || T("Anyone", "أي حد")) + "</span>" + (exp ? "<span>⏳ " + esc(exp) + "</span>" : "") + (dead ? '<span class="tk__dead">' + esc(T("not active", "مش شغّال")) + "</span>" : "") + "</div>" +
        '<div class="tk__use"><small>' + esc(T("Used ", "اتستخدم ")) + x.used + (x.max_uses != null ? " / " + x.max_uses : " · " + T("no limit", "من غير حد")) + "</small>" + (x.max_uses != null ? '<i><b style="width:' + uses + '%"></b></i>' : "") + "</div></div></div>";
    }
    function promoForm(x) {
      x = x || {};
      return '<div class="sx-form" data-pc-form="' + (x.id || 0) + '"><h4>' + esc(x.id ? T("Edit code", "عدّل الكود") : T("New promo code", "كود خصم جديد")) + '</h4><div class="sx-grid">' +
        fld(T("Code", "الكود"), '<input data-g="code" maxlength="24" placeholder="EXAM10" value="' + esc(x.code || "") + '" />') +
        fld(T("Discount type", "نوع الخصم"), '<select data-g="kind"><option value="percent"' + (x.kind !== "amount" ? " selected" : "") + ">% " + esc(T("percentage", "نسبة")) + '</option><option value="amount"' + (x.kind === "amount" ? " selected" : "") + ">" + esc(T("Fixed amount", "مبلغ ثابت")) + "</option></select>") +
        fld(T("Value", "القيمة"), '<input data-g="value" type="number" min="1" step="any" placeholder="10" value="' + esc(x.value || "") + '" />') +
        fld(T("Package", "الباقة"), '<select data-g="pack_id"><option value="">' + esc(T("All packages", "كل الباقات")) + "</option>" + PK.packs.map(function (y) { return '<option value="' + y.id + '"' + (x.pack_id === y.id ? " selected" : "") + ">" + esc(fmtH(y.hours) + " · " + y.price + " " + y.currency) + "</option>"; }).join("") + "</select>") +
        fld(T("Who can use it", "مين يستخدمه"), '<select data-g="client_id"><option value="">' + esc(T("Anyone", "أي حد")) + "</option>" + PK.clients.map(function (c) { return '<option value="' + c.id + '"' + (x.client_id === c.id ? " selected" : "") + ">👤 " + esc(c.name) + "</option>"; }).join("") + "</select>") +
        fld(T("Max uses", "أقصى استخدام"), '<input data-g="max_uses" type="number" min="1" placeholder="∞" value="' + esc(x.max_uses == null ? "" : x.max_uses) + '" />') +
        fld(T("Valid until", "صالح لحد"), '<input data-g="expires_at" type="date" value="' + esc(x.expires_at ? String(x.expires_at).slice(0, 10) : "") + '" />') +
        '<label class="sx-chk"><input type="checkbox" data-g="active"' + (x.active === false ? "" : " checked") + " /> " + esc(T("Active", "شغّال")) + "</label></div>" +
        '<div class="sx-acts"><button type="button" class="btn btn--ghost btn--sm" data-pc-x>' + esc(T("Cancel", "إلغاء")) + '</button><button type="button" class="btn btn--primary btn--sm" data-pc-ok>' + esc(T("Save code", "احفظ الكود")) + "</button></div></div>";
    }
    function packCard(p, minPer) {
      var per = p.price / p.hours;
      return '<div class="pkc' + (p.active ? "" : " is-off") + (p.popular ? " is-pop" : "") + '">' + (p.popular ? '<span class="pkc__flag">⭐ ' + esc(T("Most popular", "الأكثر طلباً")) + "</span>" : "") +
        // its controls in one ⋯ per card, clear of the title (audit #40)
        '<details class="pkc__more"><summary class="pkc__dots" aria-label="' + esc(T("Package options", "خيارات الباقة")) + '" title="' + esc(T("Package options", "خيارات الباقة")) + '">⋯</summary><div class="pkc__menu">' +
        '<button type="button" data-pk-edit="' + p.id + '">✎ ' + esc(T("Edit", "عدّل")) + '</button><button type="button" data-pk-dup="' + p.id + '">⧉ ' + esc(T("Duplicate", "انسخ")) + "</button>" +
        '<button type="button" data-pk-mv="up" data-id="' + p.id + '">' + esc(T("← Move earlier", "→ حرّكها قبل")) + '</button><button type="button" data-pk-mv="down" data-id="' + p.id + '">' + esc(T("Move later →", "حرّكها بعد ←")) + "</button>" +
        '<button type="button" class="pkc__del" data-pk-del="' + p.id + '">✕ ' + esc(T("Remove from sale", "شيلها من البيع")) + "</button></div></details>" +
        '<small class="pkc__title">' + esc(p.title || T("Package", "باقة")) + '</small><b class="pkc__h">' + fmtH(p.hours) + '</b><div class="pkc__price">' + Number(p.price).toLocaleString() + " <small>" + esc(p.currency) + "</small></div>" +
        (p.blurb ? '<p class="pkc__blurb">' + esc(p.blurb) + "</p>" : "") +
        '<div class="pkc__meta"><span>' + (Math.round(per * 10) / 10) + " " + esc(p.currency) + T(" / hour", " / ساعة") + (per === minPer && PK.packs.length > 1 ? ' · <b class="ok">' + esc(T("best value", "أوفر")) + "</b>" : "") + "</span><span>⏳ " + p.months + T(" month(s) valid", " شهر صلاحية") + "</span>" + (p.active ? "" : '<span class="pkc__hid">' + esc(T("Hidden from clients", "مخفية عن العملاء")) + "</span>") + "</div></div>";
    }
    function packForm(p) {
      return '<div class="sx-form" data-pk-form="' + (p.id || 0) + '"><h4>' + esc(p.id ? T("Edit package", "عدّل الباقة") : T("New package", "باقة جديدة")) + '</h4><div class="sx-grid">' +
        fld(T("Hours", "الساعات"), '<input type="number" min="0.5" step="0.5" placeholder="10" value="' + esc(p.hours || "") + '" data-f="hours" />') +
        fld(T("Price (before VAT)", "السعر (قبل الضريبة)"), '<input type="number" min="2" step="any" placeholder="900" value="' + esc(p.price || "") + '" data-f="price" />') +
        fld(T("Currency", "العملة"), '<input maxlength="8" placeholder="AED" value="' + esc(p.currency || "AED") + '" data-f="currency" />') +
        fld(T("Valid for (months)", "صالحة (شهور)"), '<input type="number" min="1" max="24" value="' + esc(p.months || 1) + '" data-f="months" />') +
        fld(T("Title (optional)", "الاسم (اختياري)"), '<input maxlength="80" placeholder="' + esc(T("Exam pack", "باقة الامتحان")) + '" value="' + esc(p.title || "") + '" data-f="title" />', true) +
        fld(T("Description (shown to clients)", "الوصف (بيظهر للعملاء)"), '<input maxlength="200" placeholder="' + esc(T("Solid commitment, regular weekly progress.", "التزام ثابت وتقدّم كل أسبوع.")) + '" value="' + esc(p.blurb || "") + '" data-f="blurb" />', true) +
        '<label class="sx-chk"><input type="checkbox" data-f="popular"' + (p.popular ? " checked" : "") + " /> ⭐ " + esc(T("Most popular", "الأكثر طلباً")) + '</label><label class="sx-chk"><input type="checkbox" data-f="active"' + (p.active === false ? "" : " checked") + " /> " + esc(T("On sale", "معروضة")) + "</label></div>" +
        '<div class="sx-acts"><button type="button" class="btn btn--ghost btn--sm" data-pk-x>' + esc(T("Cancel", "إلغاء")) + '</button><button type="button" class="btn btn--primary btn--sm" data-pk-ok>' + esc(T("Save package", "احفظ الباقة")) + "</button></div></div>";
    }
    function packs() {
      return api(P + "&packs=1").then(function (d) {
        var st = d.settings || {};
        PK = { packs: d.packs || [], clients: d.clients || [], promos: d.promos || [] };
        var minPer = PK.packs.length ? Math.min.apply(null, PK.packs.map(function (p) { return p.price / p.hours; })) : 0;
        var chip = function (ok, txt) { return '<span class="sx-st' + (ok ? " ok" : "") + '"><i></i>' + esc(txt) + "</span>"; };
        packsEl.innerHTML =
          '<div class="sx-head"><div><h2>🛒 ' + esc(T("Sell hours", "بيع الساعات")) + '</h2><p class="muted">' + esc(T("What clients can buy on their page, the codes they can use, and the rules.", "اللي العملاء يقدروا يشتروه من صفحتهم، الأكواد، والقواعد.")) + "</p></div>" +
          (st.ziina ? '<button type="button" class="btn btn--ghost btn--sm" data-pk-hook>⚡ ' + esc(st.hook ? T("Reconnect Ziina", "اربط Ziina تاني") : T("Turn on instant confirmation", "شغّل التأكيد الفوري")) + "</button>" : "") + "</div>" +
          '<div class="sx-status">' +
            chip(st.ziina, "Ziina · " + (st.ziina ? (st.ziina_test ? T("test mode", "تجربة") : T("live", "شغّال")) : T("not set up", "مش متظبط"))) +
            chip(st.hook, st.hook ? T("Instant confirmation", "تأكيد فوري") : T("Instant confirmation off", "التأكيد الفوري مقفول")) +
            chip(st.emails, st.emails ? T("Emails from Ahmed Tarek", "إيميلات من Ahmed Tarek") : T("Emails off", "الإيميلات مقفولة")) +
            chip(true, T("Files kept 30 days", "الملفات 30 يوم")) + "</div>" +

          '<section class="sx-sec"><div class="sx-sec__h"><h3>📦 ' + esc(T("Packages", "الباقات")) + " <small>" + PK.packs.length + "</small></h3></div>" +
          '<div class="pkc-grid">' + PK.packs.map(function (p) { return editing === p.id ? "" : packCard(p, minPer); }).join("") +
          (editing === null ? '<button type="button" class="pkc pkc--add" data-pk-new><span>＋</span>' + esc(T("Add a package", "ضيف باقة")) + "</button>" : "") + "</div>" +
          (editing !== null ? packForm(editing ? PK.packs.filter(function (p) { return p.id === editing; })[0] || {} : {}) : "") + "</section>" +

          '<section class="sx-sec"><div class="sx-sec__h"><h3>🏷 ' + esc(T("Promo codes", "أكواد الخصم")) + " <small>" + PK.promos.length + '</small></h3><p class="muted">' + esc(T("% or a fixed amount, on one package or all. Share the code, or the client's link + ?code=CODE.", "نسبة أو مبلغ ثابت، على باقة أو الكل. ابعت الكود، أو لينك العميل + ?code=CODE.")) + "</p></div>" +
          '<div class="tk-grid">' + PK.promos.map(function (x) { return promoEdit === x.id ? "" : promoLine(x); }).join("") +
          (promoEdit === null ? '<button type="button" class="tk tk--add" data-pc-new><span>＋</span>' + esc(T("New promo code", "كود خصم جديد")) + "</button>" : "") + "</div>" +
          (promoEdit !== null ? promoForm(promoEdit ? PK.promos.filter(function (x) { return x.id === promoEdit; })[0] || {} : {}) : "") + "</section>" +

          '<section class="sx-sec"><div class="sx-sec__h"><h3>⚙️ ' + esc(T("Rules & invoices", "القواعد والفواتير")) + '</h3></div><div class="sx-form sx-form--flat"><div class="sx-grid">' +
          fld(T("Free cancellation up to (hours before)", "الإلغاء المجاني لحد (ساعة قبل)"), '<input type="number" min="0" max="168" value="' + (st.cancel_hours != null ? st.cancel_hours : 24) + '" data-pk-cancel />') +
          fld(T("Lesson lengths (minutes)", "مدد الدروس (دقيقة)"), '<input value="' + esc((st.lengths || []).join(", ")) + '" data-pk-lengths placeholder="30, 60, 90" />') +
          fld(T("VAT added on top (%)", "الضريبة فوق السعر (%)"), '<input type="number" min="0" max="30" step="0.5" value="' + (st.vat != null ? st.vat : 5) + '" data-pk-vat />') +
          fld(T("TRN (shown on invoices)", "الرقم الضريبي (على الفواتير)"), '<input value="' + esc(st.trn || "") + '" data-pk-trn placeholder="100xxxxxxxxxxxx" />') +
          fld(T("Name on invoices", "الاسم على الفاتورة"), '<input value="' + esc(st.biz || "Ahmed Tarek") + '" data-pk-biz />') +
          fld(T("Address on invoices", "العنوان على الفاتورة"), '<input value="' + esc(st.biz_address || "") + '" data-pk-addr />') +
          '</div><p class="muted sx-note">⚠️ ' + esc(T("Charge VAT only if you're VAT-registered (TRN). Otherwise set it to 0.", "اجمع ضريبة بس لو إنت مسجّل ضريبياً (عندك TRN). غير كده خليها 0.")) + '</p><div class="sx-acts"><button type="button" class="btn btn--primary btn--sm" data-pk-save>' + esc(T("Save rules", "احفظ القواعد")) + "</button></div></div></section>";
        packsEl.hidden = false;
      }).catch(function () { packsEl.hidden = true; });
    }
    packsEl.addEventListener("click", function (ev) {
      var b = ev.target.closest("button"); if (!b) return; var v;
      if (b.hasAttribute("data-pk-new")) { editing = 0; return packs(); }
      if ((v = b.getAttribute("data-pk-mv"))) return api(P + "&do=pack_move", { method: "POST", body: { id: Number(b.getAttribute("data-id")), dir: v } }).then(packs);
      if ((v = b.getAttribute("data-pk-dup"))) {
        var o = PK.packs.filter(function (x) { return x.id === Number(v); })[0]; if (!o) return;
        return api(P + "&do=pack", { method: "POST", body: { hours: o.hours, price: o.price, currency: o.currency, months: o.months, title: (o.title || "") + T(" (copy)", " (نسخة)"), blurb: o.blurb, popular: false, active: false } })
          .then(function () { toast(T("Copied — it's hidden until you turn it on", "اتنسخت — مخفية لحد ما تشغّلها")); packs(); });
      }
      if (b.hasAttribute("data-pk-hook")) {
        busy(b, true);
        return api(P + "&do=ziina_hook", { method: "POST" }).then(function () { toast("⚡ " + T("Ziina will now confirm payments instantly ✓", "Ziina هيأكّد الدفع فوراً ✓")); packs(); })
          .catch(function (e) { toast(e.message, true); busy(b, false); });
      }
      if (b.hasAttribute("data-pc-new")) { promoEdit = 0; return packs(); }
      if ((v = b.getAttribute("data-pc-edit"))) { promoEdit = Number(v); return packs(); }
      if (b.hasAttribute("data-pc-x")) { promoEdit = null; return packs(); }
      if ((v = b.getAttribute("data-pc-del"))) { if (!confirm(T("Delete this code?", "تمسح الكود ده؟"))) return; return api(P + "&promo=" + v, { method: "DELETE" }).then(packs); }
      if ((v = b.getAttribute("data-pc-copy"))) {
        var who = PK.promos.filter(function (x) { return x.code === v; })[0];
        var hint = who && who.client_id ? T(" Open the client's page, copy their 🔗 Share link, and add ?code=" + v + " to the end.", " افتح صفحة العميل، انسخ 🔗 لينك المشاركة، وزوّد ?code=" + v + " في آخره.") : T(" Add ?code=" + v + " to the end of any client's share link.", " زوّد ?code=" + v + " في آخر لينك المشاركة لأي عميل.");
        navigator.clipboard.writeText(v).then(function () { toast(T("Code copied ✓", "الكود اتنسخ ✓") + hint); }, function () { toast(v + hint); });
        return;
      }
      if (b.hasAttribute("data-pc-ok")) {
        var f2 = b.closest("[data-pc-form]"), g2 = function (k) { var el = f2.querySelector('[data-g="' + k + '"]'); return el.type === "checkbox" ? el.checked : el.value; };
        return api(P + "&do=promo", { method: "POST", body: { id: Number(f2.getAttribute("data-pc-form")) || null, code: g2("code"), kind: g2("kind"), value: g2("value"), pack_id: g2("pack_id"), client_id: g2("client_id"), max_uses: g2("max_uses"), expires_at: g2("expires_at"), active: g2("active") } })
          .then(function (r) { promoEdit = null; toast(T("Code " + r.code + " saved ✓", "الكود " + r.code + " اتحفظ ✓")); packs(); }).catch(function (e) { toast(e.message, true); });
      }
      if ((v = b.getAttribute("data-pk-edit"))) { editing = Number(v); return packs(); }
      if (b.hasAttribute("data-pk-x")) { editing = null; return packs(); }
      if ((v = b.getAttribute("data-pk-del"))) { if (!confirm(T("Remove this package from sale?", "تشيل الباقة دي من البيع؟"))) return; return api(P + "&pack=" + v, { method: "DELETE" }).then(packs); }
      if (b.hasAttribute("data-pk-ok")) {
        var f = b.closest("[data-pk-form]"), g = function (k) { var el = f.querySelector('[data-f="' + k + '"]'); return el.type === "checkbox" ? el.checked : el.value; };
        return api(P + "&do=pack", { method: "POST", body: { id: Number(f.getAttribute("data-pk-form")) || null, hours: g("hours"), price: g("price"), currency: g("currency"), months: g("months"), title: g("title"), blurb: g("blurb"), popular: g("popular"), active: g("active") } })
          .then(function () { editing = null; toast(T("Saved ✓", "اتحفظ ✓")); packs(); }).catch(function (e) { toast(e.message, true); });
      }
      if (b.hasAttribute("data-pk-save")) {
        var lens = packsEl.querySelector("[data-pk-lengths]").value.split(/[,\s]+/).map(Number).filter(function (n) { return n >= 15 && n <= 240; });
        return api(P + "&do=settings", { method: "POST", body: { cancel_hours: Number(packsEl.querySelector("[data-pk-cancel]").value), lengths: lens, vat: packsEl.querySelector("[data-pk-vat]").value, trn: packsEl.querySelector("[data-pk-trn]").value, biz: packsEl.querySelector("[data-pk-biz]").value, biz_address: packsEl.querySelector("[data-pk-addr]").value } })
          .then(function () { toast(T("Saved ✓", "اتحفظ ✓")); packs(); }).catch(function (e) { toast(e.message, true); });
      }
    });

    return { load: load, inbox: inbox, packs: packs, reqHome: reqHome, chat: openChat };
  })();

  /* 📞 a country-code dropdown beside every phone field (owner, 2026-12-02): picking a country puts its
     code at the start of the number; typing a number with a code picks the country */
  (function () {
    var CC = [["AE", "+971"], ["EG", "+20"], ["SA", "+966"], ["US", "+1"], ["GB", "+44"], ["TR", "+90"], ["QA", "+974"], ["KW", "+965"], ["OM", "+968"], ["BH", "+973"], ["JO", "+962"], ["LB", "+961"], ["MA", "+212"], ["DZ", "+213"], ["TN", "+216"], ["IQ", "+964"], ["PS", "+970"], ["SY", "+963"], ["SD", "+249"], ["LY", "+218"], ["YE", "+967"], ["IN", "+91"], ["PK", "+92"], ["BD", "+880"], ["DE", "+49"], ["FR", "+33"], ["NL", "+31"], ["IT", "+39"], ["ES", "+34"], ["SE", "+46"], ["CH", "+41"], ["AU", "+61"], ["MY", "+60"], ["ID", "+62"], ["NG", "+234"], ["ZA", "+27"], ["KE", "+254"], ["CA", "+1"]];
    var flag = function (iso) { return window.Country && Country.flag ? Country.flag(iso) : iso; };
    var name = function (iso) { try { return new Intl.DisplayNames([T("en", "ar")], { type: "region" }).of(iso); } catch (e) { return iso; } };
    function codeOf(v) { v = String(v || "").replace(/[^\d+]/g, ""); return CC.filter(function (c) { return v.indexOf(c[1]) === 0; }).sort(function (a, b) { return b[1].length - a[1].length; })[0]; }
    function enhance(input) {
      if (!input || input.dataset.cc) return;
      input.dataset.cc = "1";
      var box = document.createElement("div"); box.className = "phonefield";
      var sel = document.createElement("select"); sel.setAttribute("aria-label", T("Country code", "كود الدولة"));
      sel.innerHTML = '<option value="">🌍 ' + esc(T("Code", "الكود")) + "</option>" + CC.map(function (c) { return '<option value="' + c[0] + '">' + flag(c[0]) + " " + c[1] + " · " + esc(name(c[0])) + "</option>"; }).join("");
      input.parentNode.insertBefore(box, input); box.appendChild(sel); box.appendChild(input);
      var fromInput = function () { var c = codeOf(input.value); if (c && (!sel.value || CC.filter(function (x) { return x[0] === sel.value; })[0][1] !== c[1])) sel.value = c[0]; if (!input.value) sel.value = ""; };
      sel.addEventListener("change", function () {
        var c = CC.filter(function (x) { return x[0] === sel.value; })[0]; if (!c) return;
        var old = codeOf(input.value), rest = input.value.trim();
        rest = old ? rest.replace(/^\s*\+?\s*/, "+").slice(old[1].length) : rest.replace(/^\+/, "");
        input.value = c[1] + " " + rest.trim().replace(/^0+/, "");
        input.dispatchEvent(new Event("input", { bubbles: true })); input.focus();
      });
      input.addEventListener("input", fromInput); input.addEventListener("change", fromInput);
      // values set from code (opening the edit form) do not fire events: check now and then
      new MutationObserver(fromInput).observe(input.closest("form") || document.body, { attributes: true, subtree: true, attributeFilter: ["hidden", "class"] });
      fromInput();
    }
    ["#addClientForm", "#editClientForm"].forEach(function (f) { var el = $(f); if (el) enhance(el.elements.phone); });
  })();

  /* ---------------- go ---------------- */
  boot();
})();
