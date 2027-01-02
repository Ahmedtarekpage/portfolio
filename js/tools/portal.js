/* The client's own page, /c/<token> (owner, 2026-12-02: "like Preply", in English and Arabic).
   Home · Lessons · Messages · Buy hours · Progress; the first-visit setup; asking for a lesson at the
   times THEY are free, in their own time zone; moving and cancelling; chat with files and voice notes;
   paying with Ziina (price + VAT, promo codes, the expiry policy confirmed first); invoices; notifications
   with the page closed. Every request goes to /api/share?token=…&do=… */
(function () {
  "use strict";
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var Meet = window.Meet;
  var AR = !!(window.I18N && window.I18N.ar);
  var t = function (en, ar) { return AR && ar != null ? ar : en; };
  // one digit style everywhere (Western digits, like Floosy): the Arabic locale with Latin numbers
  var LOC = window.I18N && I18N.loc ? I18N.loc() : (AR ? "ar-EG-u-nu-latn" : "en-GB");
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function r1(n) { return Math.round((Number(n) || 0) * 10) / 10; }
  /* Arabic plurals (41/22): 1 ساعة · 2 ساعتين · 3–10 ساعات · 11+ (and fractions) ساعة — the head script's N() */
  function plural(n, one, many, arf) { return window.I18N && I18N.N ? I18N.N(n, one, many, arf) : r1(n) + " " + (r1(n) === 1 ? one : many); }
  var AR_H = ["ساعة", "ساعتين", "ساعات", "ساعة"], AR_LES = ["درس", "درسين", "دروس", "درس"], AR_DAY = ["يوم", "يومين", "أيام", "يوم"], AR_MIN = ["دقيقة", "دقيقتين", "دقايق", "دقيقة"];
  function hrs(n) { return AR ? plural(n, "", "", AR_H) : r1(n) + "h"; }
  var fmtH = hrs;   // "5.5h" / "5.5 ساعة" — one way of writing hours on the whole page
  function lessonsN(n) { return plural(n, "lesson", "lessons", AR_LES); }
  function daysN(n) { return plural(n, "day", "days", AR_DAY); }
  function minsN(n) { return AR ? plural(n, "", "", AR_MIN) : n + " min"; }
  function fmtDate(iso) { if (!iso) return "—"; return new Date(String(iso).slice(0, 10) + "T00:00:00Z").toLocaleDateString(LOC, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }); }
  /* times: "7:30 PM" in English, "7:30 م" in Arabic */
  function clock12(d, z) { var s = Meet.fmtTime(d, z); return AR ? s.replace(/\s?AM/i, " ص").replace(/\s?PM/i, " م") : s; }
  /* the city in the reader's language (41/22): "الرياض · GMT+3" */
  var CITY_AR = { Cairo: "القاهرة", Dubai: "دبي", Riyadh: "الرياض", Kuwait: "الكويت", Qatar: "الدوحة", Doha: "الدوحة", Muscat: "مسقط", Bahrain: "البحرين", Amman: "عمّان", Beirut: "بيروت", Baghdad: "بغداد", Damascus: "دمشق", Jerusalem: "القدس", Gaza: "غزة", Hebron: "الخليل", Aden: "عدن",
    Khartoum: "الخرطوم", Tripoli: "طرابلس", Tunis: "تونس", Algiers: "الجزائر", Casablanca: "الدار البيضاء", Istanbul: "إسطنبول", London: "لندن", Paris: "باريس", Berlin: "برلين", Amsterdam: "أمستردام", Rome: "روما", Madrid: "مدريد", Stockholm: "ستوكهولم",
    Dublin: "دبلن", Brussels: "بروكسل", Vienna: "فيينا", Zurich: "زيورخ", Athens: "أثينا", Moscow: "موسكو", "New York": "نيويورك", Chicago: "شيكاغو", Denver: "دنفر", "Los Angeles": "لوس أنجلوس", Toronto: "تورونتو", Vancouver: "فانكوفر",
    Kolkata: "كولكاتا", Karachi: "كراتشي", Singapore: "سنغافورة", "Kuala Lumpur": "كوالالمبور", Jakarta: "جاكرتا", Tokyo: "طوكيو", Shanghai: "شنغهاي", Sydney: "سيدني", Lagos: "لاغوس", Johannesburg: "جوهانسبرج", Nairobi: "نيروبي", UTC: "UTC" };
  function zl(z, d) { var c = Meet.city(z); return (AR && CITY_AR[c] ? CITY_AR[c] : c) + " · " + Meet.offsetLabel(z, d || new Date()); }
  function first(n) { return String(n || "").trim().split(/\s+/)[0] || ""; }
  function money(n, cur) { return Number(n || 0).toLocaleString("en-US", { maximumFractionDigits: 2 }) + " " + esc(cur || "AED"); }

  // the static words in the page itself
  if (AR) {
    $$("[data-ar]").forEach(function (el) { el.textContent = el.getAttribute("data-ar"); });
    $$("[data-ar-html]").forEach(function (el) { el.innerHTML = el.getAttribute("data-ar-html"); });
    $$("[data-ar-ph]").forEach(function (el) { el.placeholder = el.getAttribute("data-ar-ph"); });
    $$("[data-ar-label]").forEach(function (el) { el.setAttribute("aria-label", el.getAttribute("data-ar-label")); });
    $$("[data-ar-title]").forEach(function (el) { el.title = el.getAttribute("data-ar-title"); });
  }
  /* 🌗 dark (Floosy) by default; light is a choice in your settings, remembered on this device (44) */
  function theme() { return document.documentElement.getAttribute("data-client-theme") === "light" ? "light" : "dark"; }
  function setTheme(v) {
    var de = document.documentElement;
    if (v === "light") { de.setAttribute("data-client-theme", "light"); de.setAttribute("data-theme", "light"); } else { de.removeAttribute("data-client-theme"); de.setAttribute("data-theme", "dark"); }
    try { localStorage.setItem("pt-theme", v); } catch (e) {}
    var m = document.querySelector('meta[name="theme-color"]'); if (m) m.content = v === "light" ? "#f3f5fa" : "#131c31";
  }
  if (theme() === "light") setTheme("light");
  $("#langBtn").textContent = AR ? "English" : "عربي";
  $("#langBtn").addEventListener("click", function () { try { localStorage.setItem("pt-lang", AR ? "en" : "ar"); } catch (e) {} location.reload(); });

  var token = new URLSearchParams(location.search).get("token") || decodeURIComponent(location.pathname.split("/").filter(Boolean).pop() || "");
  // a link pasted with the message after it ("…/c/<token> Hi Anfaal! …"): only the token, and the address is cleaned
  var tok0 = token; token = ((token || "").trim().match(/^[A-Za-z0-9_-]+/) || [""])[0];
  if (token && tok0 !== token && /^\/c\//.test(location.pathname)) try { history.replaceState(null, "", "/c/" + token + location.search + location.hash); } catch (e) {}
  // 👁 Ahmed's preview from his admin page (owner, 2026-12-21): the same page, read-only
  var PREVIEW = new URLSearchParams(location.search).has("preview");
  var base = "/api/share?token=" + encodeURIComponent(token) + (PREVIEW ? "&preview=1" : "");
  if (PREVIEW) {
    var pv = document.createElement("div"); pv.className = "pt-preview";
    pv.textContent = t("👁 Preview — this is what your client sees. Nothing you click here is saved.", "👁 معاينة — ده اللي العميل شايفه. أي حاجة تدوس عليها هنا مش بتتحفظ.");
    document.body.insertBefore(pv, document.body.firstChild);
  }
  var D = null, tz = Meet.deviceZone(), tab = "home";
  // is the zone really known? (the device's, the one saved on their profile, or one they picked) — else booking asks first
  var tzSure = (function () { try { return Meet.isZone(Intl.DateTimeFormat().resolvedOptions().timeZone); } catch (e) { return false; } })();

  // installable on the phone (needed for notifications on iPhone), opening straight on this page
  var mf = document.createElement("link"); mf.rel = "manifest"; mf.href = base + "&do=manifest"; document.head.appendChild(mf);

  function api(act, body, method) {
    var url = base + (act ? "&do=" + act : "");
    var opt = { method: method || (body ? "POST" : "GET"), headers: { "Content-Type": "application/json" } };
    if (body) opt.body = JSON.stringify(body);
    return fetch(url, opt).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) { if (r.status === 401 && d.auth) { location.reload(); return new Promise(function () {}); } if (!r.ok) { var e = new Error(errText(d, r.status)); e.data = d; e.status = r.status; throw e; } return d; });
    });
  }
  /* the server's answers, said plainly and in the reader's language (the new 409s, 404s and 429s) */
  function errText(d, status) {
    if (d.busy) return t("Ahmed is updating this — try again in a moment.", "أحمد بيحدّث ده دلوقتي — جرّب تاني كمان شوية.");
    if (d.beyond) return t("Your hours don't cover a lesson on that day — they run out or expire before it. Buy hours first, then accept.", "ساعاتك مش مغطية درس في اليوم ده — بتخلص أو بتنتهي قبله. اشتري ساعات الأول وبعدين وافق.");
    if (status === 404 && /already cancelled/i.test(d.error || "")) return t("That lesson was already cancelled.", "الدرس ده اتلغى قبل كده.");
    if (status === 429) return AR ? "محاولات كتير — استنى شوية وجرّب تاني." : d.error || "Too many tries — wait a little and try again.";
    if (d.own) return t(d.error, "فيه وقت متداخل مع درس عندك أصلاً — شيله وابعت تاني.");
    if (status === 409 && /linked to someone else|already linked/i.test(d.error || "")) return t("This device already gets notifications for someone else's page.", "الجهاز ده بيوصله تنبيهات صفحة حد تاني.");
    if (d.late_move) return d.error;   // shown in a confirm, translated there
    if (AR && d.error) return "حصلت مشكلة: " + d.error;
    return d.error || t("Something went wrong", "حصلت مشكلة");
  }
  /* only the events the server keeps (TRACKED in api/_lib/portal.js): the rest were dropped there anyway (55) */
  function track(kind, meta) { if (PREVIEW) return; fetch(base + "&do=track", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: kind, meta: meta || null }), keepalive: true }).catch(function () {}); }
  var toastT;
  function toast(msg, bad) { var x = $("#toast"); x.textContent = msg; x.className = "pt-toast" + (bad ? " is-bad" : ""); x.hidden = false; clearTimeout(toastT); toastT = setTimeout(function () { x.hidden = true; }, 4200); }
  function when(iso, z, o) { return Meet.fmt(new Date(iso), z || tz, o || { weekday: "short", day: "numeric", month: "short" }) + " · " + clock12(new Date(iso), z || tz); }

  /* 🎬 Ahmed's welcome video (owner, 2026-12-02): plays muted by itself (browsers allow nothing louder), 🔊 for sound */
  function welcomeVideo(loop, cls) {
    // owner, 2026-12-02: the intro where Ahmed talks about himself
    return '<div class="wv' + (cls ? " " + cls : "") + '"><video data-voice src="/assets/ahmed-intro.mp4" poster="/assets/ahmed-intro.jpg" autoplay muted playsinline preload="auto"' + (loop ? " loop" : "") + "></video>" +
      '<button type="button" class="wv__sound" data-vsound>🔊 ' + t("Tap for sound", "دوس للصوت") + "</button></div>";
  }
  /* 🎞 a scene: a silent clip of Ahmed + text that animates in beside him (owner, 2026-12-02: "text motion graphics,
     not only video"). side = where the text goes: "l" or "r" (Ahmed stands on the other side in each clip). */
  var CLIP_SIDE = { wave: "r", ipad: "l", thumbs: "r", think: "l", how: "l", done: "r" };
  var VOICED = { how: 1, done: 1 }; // the clips made with Ahmed's voice: 🔊 plays it
  function scene(clip, lines, cls) {
    return '<div class="sc sc--' + CLIP_SIDE[clip] + (cls ? " " + cls : "") + '"><video' + (VOICED[clip] ? " data-voice" : "") + ' src="/assets/ahmed-' + clip + '.mp4" poster="/assets/ahmed-' + clip + '.jpg" autoplay muted loop playsinline preload="auto"></video>' +
      (VOICED[clip] ? '<button type="button" class="wv__sound" data-vsound>🔊 ' + t("Tap for sound", "دوس للصوت") + "</button>" : "") +
      '<div class="sc__txt">' + lines.map(function (l, i) { return '<span class="sc__l ' + (l[1] || "") + '" style="animation-delay:' + (0.2 + i * 0.5).toFixed(2) + 's">' + l[0] + "</span>"; }).join("") + "</div></div>";
  }
  function factsStrip() {
    var f = [t("👋 Hi, I'm Ahmed", "👋 أهلاً، أنا أحمد"), t("💻 Python · AI · Robotics", "💻 بايثون · ذكاء اصطناعي · روبوتات"), t("⏱ 10 years teaching", "⏱ 10 سنين تدريس"), t("🎓 1,000+ hours 1-to-1", "🎓 +1000 ساعة فردي"), t("🌍 3,000+ students", "🌍 +3000 طالب"), t("🥇 RoboCup Egypt · Japan", "🥇 RoboCup مصر · اليابان")];
    return '<div class="facts"><div class="facts__run">' + f.concat(f).map(function (x) { return "<span>" + esc(x) + "</span>"; }).join("") + "</div></div>";
  }
  /* 🔊 sound by itself (owner, 2026-12-02: "the client shouldn't press unmute every time"): browsers only allow sound
     after the person has touched the page once. From then on Ahmed's voice plays by itself in every popup, once,
     then the clip keeps looping quietly. 🔇 turns it off for good (remembered). */
  var touched = false;
  ["pointerdown", "keydown", "touchstart"].forEach(function (ev) { document.addEventListener(ev, function () { touched = true; }, { capture: true, passive: true }); });
  function soundOff() { try { return localStorage.getItem("pt-sound") === "off"; } catch (e) { return false; } }
  function setSound(on) { try { localStorage.setItem("pt-sound", on ? "on" : "off"); } catch (e) {} }
  function setLabel(b, v) { if (b) b.textContent = v.muted ? "🔊 " + t("Tap for sound", "دوس للصوت") : "🔇 " + t("Mute", "اكتم"); }
  function voiceOnce(v) {
    var keepLoop = v.loop;
    v.muted = false; v.loop = false; v.currentTime = 0;
    var b = v.parentNode.querySelector("[data-vsound]");
    return v.play().then(function () {
      setLabel(b, v);
      v.onended = function () { v.muted = true; v.loop = keepLoop; setLabel(b, v); if (keepLoop) v.play().catch(function () {}); };
    }).catch(function () { v.muted = true; v.loop = keepLoop; v.play().catch(function () {}); setLabel(b, v); });
  }
  function autoVoice(root) {
    if (!touched || soundOff()) return;
    var v = (root || document).querySelector("video[data-voice]"); if (v) voiceOnce(v);
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-vsound]"); if (!b) return;
    var v = b.parentNode.querySelector("video"); if (!v) return;
    if (v.muted) { setSound(true); voiceOnce(v); }
    else { v.muted = true; setLabel(b, v); setSound(false); }
  });

  /* ---------------- modal ---------------- */
  var onClose = null;
  function modal(html, close) {
    if (/<video/.test(html) && !/data-close>[^<]*(Done|تمام|Close|قفل)/.test(html) && !/data-bz=|data-bk-send|data-ob=|payGo|cnGo/.test(html)) {
      html += '<div class="pt-modal__acts pt-modal__acts--done"><button type="button" class="pt-btn pt-btn--main" data-close>' + t("Done ✓", "تمام ✓") + "</button></div>";
    }
    if (/<video/.test(html) && !/class="pt-x"/.test(html) && !/data-ob=/.test(html)) html = X + html;
    $("#modalBox").innerHTML = html; $("#modal").hidden = false; document.body.classList.add("pt-lock"); onClose = close || null; autoVoice($("#modalBox")); var f = $("#modalBox input:not([type=checkbox]), #modalBox textarea, #modalBox select"); if (f && window.innerWidth > 700) setTimeout(function () { f.focus(); }, 60); }
  function stopVideos(root) { $$("video", root || document).forEach(function (v) { v.onended = null; v.pause(); v.muted = true; v.autoplay = false; }); }
  function shut() { stopVideos($("#modalBox")); $$("#modalBox video").forEach(function (v) { v.src = ""; v.load(); }); $("#modalBox").innerHTML = ""; $("#modal").hidden = true; document.body.classList.remove("pt-lock"); if (onClose) { var f = onClose; onClose = null; f(); } }
  $("#modal").addEventListener("click", function (e) { if ((e.target.id === "modal" && !$("#modal").classList.contains("is-locked")) || e.target.closest("[data-close]")) shut(); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !$("#modal").hidden && !$("#modal").classList.contains("is-locked")) shut(); });
  function steps(i, n) { var s = ""; for (var k = 0; k < n; k++) s += '<i class="' + (k < i ? "done" : k === i ? "on" : "") + '"></i>'; return '<div class="pt-steps">' + s + "</div>"; }
  var X = '<button type="button" class="pt-x" data-close aria-label="' + t("Close", "قفل") + '">✕</button>';

  /* ---------------- load ---------------- */
  function load(firstTime) {
    return fetch(base).then(function (r) { return r.json().then(function (d) { if (r.status === 401 && d.auth && !firstTime) { location.reload(); return new Promise(function () {}); } if (r.status === 401 && d.auth) { var ae = new Error("auth"); ae.auth = true; throw ae; } if (!r.ok) throw new Error(AR ? "اللينك ده مبقاش شغال. اطلب من أحمد لينك جديد." : d.error || "Invalid link"); return d; }); }).then(function (d) {
      D = d;
      var saved = null; try { saved = localStorage.getItem("pt-tz"); } catch (e) {}
      if (d.profile && d.profile.timezone && Meet.isZone(d.profile.timezone)) { tz = d.profile.timezone; tzSure = true; }
      if (saved && Meet.isZone(saved) && !PREVIEW) { tz = saved; tzSure = true; }   // the preview shows the client's own clock
      $("#view-loading").hidden = true; $("#view-app").hidden = false;
      render();
      if (!firstTime) setTimeout(checkDecisions, 300);
      if (firstTime) {
        track("open");
        quipOnce(d);
        if (d.profile.onboarded && d.profile.has_photo && d.profile.currency) setTimeout(checkDecisions, 900);
        if (!d.profile.onboarded) onboarding();
        else if (!d.profile.currency) onboarding(["place"]);   // owner, 2026-12-21: a photo is never forced
        afterPay();
      }
    });
  }

  /* 😄 Ahmed's joke bubble (32): at most one per visit, on Home only, English only (its lines and labels are English),
     above the tab bar, gone as soon as you scroll or leave Home — and it never catches a tap meant for what is under it
     (portal.css lets taps through everything but its ✕). The idle lines are pushed out of reach. */
  function quipOnce(d) {
    if (!window.Quips || AR || PREVIEW) return;
    try { if (sessionStorage.getItem("pt-quip")) return; } catch (e) {}
    var bar = $(".pt-tabbar"), barH = bar && bar.offsetHeight ? bar.offsetHeight : 0;
    Quips.init({ who: "client", bottom: (barH ? barH : 0) + 16, idleMs: 2147483647 });
    setTimeout(function () {
      if (tab !== "home" || !$("#modal").hidden || document.hidden || window.scrollY > 40) return;
      try { sessionStorage.setItem("pt-quip", "1"); } catch (e) {}
      var pend = (d.requests || []).some(function (x) { return x.status === "pending"; }), av = (d.totals || {}).available || 0;
      Quips.say(pend ? "waiting" : av > 0 && av < 2 ? "low" : "hello", true);
      var off = function () { Quips.hide(); window.removeEventListener("scroll", off); };
      setTimeout(function () { window.addEventListener("scroll", off, { passive: true }); }, 300);
    }, 5000);
  }

  /* ---------------- what Ahmed decided: an animated popup (owner, 2026-12-02: "any action from my side, the client
     sees a popup with animation to act or see what happened"). Each decision shows once, then it's remembered. */
  function seenMap() { try { return JSON.parse(localStorage.getItem("pt-seen-dec") || "{}"); } catch (e) { return {}; } }
  function markSeen(r) { var m = seenMap(); m[r.id] = r.status + "|" + (r.decided_at || ""); try { localStorage.setItem("pt-seen-dec", JSON.stringify(m)); } catch (e) {} }
  function checkDecisions() {
    if (!D || !$("#modal").hidden) return;
    var m = seenMap();
    var r = (D.requests || []).filter(function (x) { return ["approved", "declined", "countered"].indexOf(x.status) >= 0 && m[x.id] !== x.status + "|" + (x.decided_at || ""); })[0];
    if (!r) return;
    markSeen(r);
    var note = r.answer ? '<p class="dc-note" dir="auto">💬 ' + esc(r.answer) + "</p>" : "";
    if (r.status === "approved") {
      if (window.Motion) setTimeout(function () { Motion.burst(null, 40); }, 350);
      var lesson = r.chosen ? when(r.chosen) : "";
      modal(scene("done", [[t("Confirmed! ✅", "اتأكد! ✅"), "sc__big sc__pop"], [esc(lesson), "sc__hl"], [r.repeat ? (r.repeat.interval === 2 ? t("every 2 weeks", "كل أسبوعين") : t("every week", "كل أسبوع")) : lenLabel(r.duration_min)]]) +
        '<div class="pt-center dc"><h2>' + (r.kind === "reschedule" ? t("Your lesson was moved", "ميعاد درسك اتغيّر") : r.repeat ? t("Your lessons are booked", "دروسك اتحجزت") : t("Your lesson is booked", "درسك اتحجز")) + '</h2><p class="pt-muted">' + esc(lesson) + (r.repeat ? " · 🔁 " + t("repeats", "بيتكرر") : "") + "</p>" + note +
        '<div class="pt-modal__acts"><a class="pt-btn pt-btn--ghost" target="_blank" rel="noopener" href="' + esc(gcalUrl()) + '">🗓 ' + t("Add to calendar", "ضيفه للكالندر") + '</a><a class="pt-btn pt-btn--main" href="#lessons" data-tab="lessons" data-close>' + t("See my lessons", "شوف دروسي") + "</a></div></div>", checkDecisions);
    } else if (r.status === "countered") {
      var cd = (r.counter.duration_min && r.counter.duration_min !== r.duration_min ? lenLabel(r.counter.duration_min) + t(" (you asked " + lenLabel(r.duration_min) + ")", " (طلبت " + lenLabel(r.duration_min) + ")") : lenLabel(r.duration_min)) + repeatNote(r);
      modal(scene("how", [[t("New time offered", "وقت جديد"), "sc__big sc__pop"], [esc(when(r.counter.starts_at)), "sc__hl"], [esc(cd)]], "sc--banner") +
        '<div class="pt-center dc"><h2>' + t("Ahmed suggests another time", "أحمد بيقترح وقت تاني") + '</h2><p class="pt-muted">' + t("Your times didn't work — does this one?", "أوقاتك مكانتش مناسبة — الوقت ده ينفع؟") + "</p>" +
        '<div class="dc-when"><b>' + esc(when(r.counter.starts_at)) + "</b><span>" + esc(cd) + "</span></div>" + note +
        '<div class="pt-modal__acts"><button type="button" class="pt-btn pt-btn--ghost" data-ans="' + r.id + '" data-close>' + t("Decline", "لا مش مناسب") + '</button><button type="button" class="pt-btn pt-btn--main" data-ans="' + r.id + '" data-yes="1" data-close>✅ ' + t("Accept", "موافق") + "</button></div></div>", checkDecisions);
    } else {
      modal(scene("think", [[t("Not this time", "مش المرة دي"), "sc__big"], [t("those times don't work", "الأوقات دي مش مناسبة"), "sc__hl sc__hl--red"], [t("pick others →", "اختار غيرها ←")]], "sc--banner") +
        '<div class="pt-center dc"><h2>' + t("Ahmed can't make those times", "أحمد مش هيقدر في الأوقات دي") + '</h2><p class="pt-muted">' + t("Pick a few other times and he'll confirm one.", "اختار أوقات تانية وهو هيأكّد واحد.") + "</p>" + note +
        '<div class="pt-modal__acts"><button type="button" class="pt-btn pt-btn--ghost" data-close>' + t("Done ✓", "تمام ✓") + '</button><button type="button" class="pt-btn pt-btn--main" data-close data-book>📅 ' + t("Pick other times", "اختار أوقات تانية") + "</button></div></div>", checkDecisions);
    }
  }
  // the page checks quietly for news every 40 seconds while it's open
  setInterval(function () { if (D && !document.hidden && $("#modal").hidden) load().then(checkDecisions).catch(function () {}); }, 40000);

  /* ---------------- tabs ---------------- */
  /* 4 places (29): Home · Lessons · Messages · Buy. The hours history ("progress") opens from the hours card and
     counts as Home in the bars. No floating chat button any more: Messages is in the tab bar and the top bar. */
  function go(x, quiet) {
    if (!document.querySelector('[data-panel="' + x + '"]')) x = "home";
    tab = x;
    if (x !== "home" && window.Quips) Quips.hide();
    $$(".pt-tab").forEach(function (p) { if (p.getAttribute("data-panel") !== x) stopVideos(p); p.hidden = p.getAttribute("data-panel") !== x; });
    var lit = x === "progress" ? "home" : x;
    $$("[data-tab]").forEach(function (a) { var on = a.getAttribute("data-tab") === lit; a.classList.toggle("is-on", on); if (a.closest(".pt-nav, .pt-tabbar")) { if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); } });
    if (!quiet && x === "buy") track("pack_view");
    if (x === "messages") chatOpen(); else chatStop();
    if (x === "progress" && D) renderChart();
    window.scrollTo(0, 0);
    // 🎬 the tab's cards come in one after another (owner, 2026-12-21)
    if (window.Motion && !quiet) Motion.enter(document.querySelectorAll('[data-panel="' + x + '"] > *'));
  }
  document.addEventListener("click", function (e) {
    var a = e.target.closest("[data-tab]"); if (a) { e.preventDefault(); history.replaceState(null, "", "#" + a.getAttribute("data-tab")); go(a.getAttribute("data-tab")); }
    if (e.target.closest("[data-book]")) bookWizard();
  });

  /* ---------------- render ---------------- */
  function render() {
    var tt = D.totals, name = first(D.profile.name || D.name);
    document.title = t("Your lessons — ", "دروسك — ") + (D.profile.name || D.name);
    var h = Number(Meet.localFields(new Date(), tz).time.slice(0, 2));
    $("#hello").textContent = (h < 12 ? t("Good morning", "صباح الخير") : h < 18 ? t("Good afternoon", "مساء الخير") : t("Good evening", "مساء النور")) + (name ? t(", ", " يا ") + name : "") + " 👋";
    var up = upcoming();
    $("#helloSub").textContent = up.length ? t(lessonsN(up.length) + " coming up", up.length === 1 ? "عندك درس جاي" : "عندك " + lessonsN(up.length) + " جاية") + " · " + t("times in ", "المواعيد بتوقيت ") + zl(tz)
      : t("Nothing booked yet — pick a time that suits you.", "مفيش حاجة محجوزة لسه — اختار وقت يناسبك.");
    $("#topBal").textContent = t(fmtH(freeHours()) + " free", hrs(freeHours()) + " متاحة");
    $("#topBal").title = t("Hours you can still book", "الساعات اللي لسه تقدر تحجزها");
    if (!$("#meetAhmed")) $("#helloSub").insertAdjacentHTML("afterend", '<button type="button" class="pt-meet" id="meetAhmed"><span>▶</span>' + t("Meet Ahmed", "اتعرّف على أحمد") + "</button>");
    avatar($("#meBtn"));
    renderAlerts(); renderNext(); renderRequests(); renderBalance(); renderCalCard(); renderLessons(); renderPacks(); renderProgress();
    badge(D.unread || 0);
  }
  function avatar(el) {
    if (D.photo) el.innerHTML = '<img src="' + esc(D.photo) + '" alt="" />';
    else el.textContent = (first(D.profile.name || D.name) || "?").charAt(0).toUpperCase();
  }
  function upcoming() { var now = Date.now(); return (D.meetings || []).filter(function (m) { return new Date(m.starts_at).getTime() + m.duration_min * 60000 > now; }).sort(function (a, b) { return new Date(a.starts_at) - new Date(b.starts_at); }); }
  /* the hours numbers come from the server (10): the same free / booked / waiting the booking checks and Ahmed's page use,
     so both sides always agree (a lesson that ended but isn't logged yet still holds its hours there) */
  function num(v, dflt) { v = Number(v); return isFinite(v) ? v : dflt; }
  function freeHours() { return Math.max(0, num(D.totals.free_h, D.totals.available || 0)); }
  function bookedHours() { return num(D.totals.booked_h, upcoming().reduce(function (s, m) { return s + m.duration_min / 60; }, 0)); }
  function waitingHours() { return num(D.totals.waiting_h, 0); }
  // whole days from "today" on the client's own calendar (the server counts expiry the same way)
  function daysTo(iso) { return Math.round((Date.parse(String(iso).slice(0, 10) + "T12:00:00Z") - Date.parse(Meet.localFields(new Date(), tz).date + "T12:00:00Z")) / 864e5); }
  /* "in 1 day 22 h" said as a person would (41/22): "بعد يوم و22 ساعة" */
  function spanAr(ms) {
    var mins = Math.max(1, Math.round(ms / 60000));
    if (mins < 60) return plural(mins, "", "", AR_MIN);
    var h = Math.floor(mins / 60), m = mins % 60;
    if (h < 24) return plural(h, "", "", AR_H) + (m ? " و" + plural(m, "", "", AR_MIN) : "");
    var d = Math.floor(h / 24), rh = h % 24;
    return plural(d, "", "", AR_DAY) + (rh ? " و" + plural(rh, "", "", AR_H) : "");
  }
  function relText(m) {
    var a = new Date(m.starts_at).getTime(), z = a + m.duration_min * 60000, n = Date.now();
    if (!AR) return Meet.relative(m, new Date());
    return n < a ? "بعد " + spanAr(a - n) : n < z ? "فاضل " + spanAr(z - n) : "من " + spanAr(n - z);
  }

  // a counter-offer on a repeating request repeats too: say so (owner, 2026-12-21)
  function repeatNote(r) {
    if (!r.repeat) return "";
    var n = r.repeat.until === "count" ? r.repeat.count : 0;
    return " · 🔁 " + (r.repeat.interval === 2 ? t("every 2 weeks", "كل أسبوعين") : t("every week", "كل أسبوع")) + (n ? (" · " + lessonsN(n)) : r.repeat.until === "credit" ? t(" · until your hours run out", " · لحد ما ساعاتك تخلص") : "");
  }
  function renderAlerts() {
    var out = [], tt = D.totals;
    (D.requests || []).filter(function (r) { return r.status === "countered"; }).forEach(function (r) {
      var cd = (r.counter.duration_min && r.counter.duration_min !== r.duration_min ? " · " + lenLabel(r.counter.duration_min) + t(" (you asked " + lenLabel(r.duration_min) + ")", " (طلبت " + lenLabel(r.duration_min) + ")") : "") + repeatNote(r);
      out.push('<div class="pt-alert pt-alert--offer"><b>🕐 ' + t("Ahmed offered a new time", "أحمد اقترح وقت تاني") + "</b><span>" + esc(when(r.counter.starts_at)) + esc(cd) + (r.answer ? " — " + esc(r.answer) : "") +
        '</span><div class="pt-alert__acts"><button type="button" class="pt-btn pt-btn--main pt-btn--sm" data-ans="' + r.id + '" data-yes="1">✅ ' + t("Accept", "موافق") + '</button><button type="button" class="pt-btn pt-btn--ghost pt-btn--sm" data-ans="' + r.id + '">' + t("Decline", "لا مش مناسب") + "</button></div></div>");
    });
    if (tt.nextExpiry && tt.nextExpiry.hours > 0 && daysTo(tt.nextExpiry.date) <= 14) {
      var d = daysTo(tt.nextExpiry.date);
      out.push('<div class="pt-alert pt-alert--warn"><b>⏳ ' + t(fmtH(tt.nextExpiry.hours) + " expire " + (d <= 0 ? "today" : "in " + daysN(d)), hrs(tt.nextExpiry.hours) + " هتنتهي " + (d <= 0 ? "النهارده" : "بعد " + daysN(d))) + "</b><span>" +
        t("Book before " + fmtDate(tt.nextExpiry.date) + " so you don't lose them.", "احجز قبل " + fmtDate(tt.nextExpiry.date) + " عشان متضيعش.") +
        '</span><div class="pt-alert__acts"><button type="button" class="pt-btn pt-btn--main pt-btn--sm" data-book>' + t("Book now", "احجز دلوقتي") + "</button></div></div>");
    }
    if ((tt.available || 0) <= 1 && D.packs && D.packs.length) out.push('<div class="pt-alert"><b>💳 ' + (tt.available > 0 ? t("Only " + fmtH(tt.available) + " left", "فاضلك " + hrs(tt.available) + " بس") : t("No hours left", "الساعات خلصت")) + "</b><span>" + t("Top up to keep your lessons going.", "اشحن ساعات عشان دروسك تكمل.") + '</span><div class="pt-alert__acts"><a class="pt-btn pt-btn--main pt-btn--sm" href="#buy" data-tab="buy">' + t("Buy hours", "اشتري ساعات") + "</a></div></div>");
    if (pushable() && !pushOn && !localStorage.getItem("pt-push-ask")) out.push('<div class="pt-alert pt-alert--soft"><b>🔔 ' + t("Get notified on your phone", "خلي التنبيهات توصلك على موبايلك") + "</b><span>" + t("New messages, confirmed lessons and offers — even with this page closed.", "رسايل جديدة، دروس اتأكدت وعروض — حتى لو الصفحة مقفولة.") +
      '</span><div class="pt-alert__acts"><button type="button" class="pt-btn pt-btn--main pt-btn--sm" data-push>' + t("Turn on", "شغّلها") + '</button><button type="button" class="pt-btn pt-btn--ghost pt-btn--sm" data-push-no>' + t("Not now", "مش دلوقتي") + "</button></div></div>");
    $("#alerts").innerHTML = out.join("");
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-ans]"); if (!b) return;
    var yes = b.hasAttribute("data-yes");
    b.disabled = true;
    api("answer", { request_id: Number(b.getAttribute("data-ans")), accept: yes }).then(function (r) {
      toast(yes ? t("Booked ✅ See you then!", "اتحجز ✅ نشوفك ساعتها!") + (r && r.charged_hours ? " " + t("(" + fmtH(r.charged_hours) + " used — moved late)", "(اتخصم " + hrs(r.charged_hours) + " — تغيير متأخر)") : "")
        : t("Okay — pick other times whenever you like.", "تمام — اختار أوقات تانية وقت ما تحب.")); return load();
    }).catch(function (er) {
      b.disabled = false;
      // the offer is on a day their hours don't reach: say so and offer to buy (the new 409 beyond/buy)
      if (er.data && er.data.buy) return needHours(er.message);
      toast(er.message, true);
    });
  });
  function needHours(msg) {
    modal('<div class="pt-center"><div class="pt-big">💳</div><h2>' + t("Buy hours first", "اشتري ساعات الأول") + '</h2><p class="pt-muted">' + esc(msg) + "</p>" +
      '<div class="pt-modal__acts"><button type="button" class="pt-btn pt-btn--ghost" data-close>' + t("Later", "بعدين") + '</button><a class="pt-btn pt-btn--main" href="#buy" data-tab="buy" data-close>' + t("Buy hours", "اشتري ساعات") + "</a></div></div>");
  }

  function actions(m, st) {
    if (st === "past" || st === "live") return "";
    return '<button type="button" class="pt-btn pt-btn--ghost pt-btn--sm" data-move="' + m.id + '">🔁 ' + t("Reschedule", "غيّر الميعاد") + '</button><button type="button" class="pt-btn pt-btn--ghost pt-btn--sm pt-btn--red" data-cancel="' + m.id + '">' + t("Cancel", "إلغاء") + "</button>";
  }
  /* the shared lesson card (meetings.js), with the city, the "in …" and the times in the reader's language */
  function card(m, hero) {
    var pend = (D.requests || []).filter(function (r) { return r.meeting_id === m.id && (r.status === "pending" || r.status === "countered"); })[0];
    var st = new Date(m.starts_at), en = new Date(st.getTime() + m.duration_min * 60000);
    var html = Meet.cardHtml(m, new Date(), { tz: tz, hero: !!hero, noLinkText: t("The link will appear here", "اللينك هيظهر هنا"), lectureBase: base + "&meeting=", actions: actions })
      .replace(/<span class="meet__rel">[^<]*<\/span>/, '<span class="meet__rel">' + esc(relText(m)) + "</span>")
      // meetings.js may or may not wrap these in <bdi>: the whole line is rewritten either way
      .replace(/<div class="meet__time">.*?<span class="meet__zone">.*?<\/span><\/div>/, '<div class="meet__time"><bdi' + (AR ? "" : ' dir="ltr"') + ">" + esc(clock12(st, tz)) + " – " + esc(clock12(en, tz)) + '</bdi> <span class="meet__zone"><bdi>' + esc(zl(tz, st)) + "</bdi></span></div>");
    return html + (pend ? '<p class="pt-pend">🔁 ' + t("You asked to move this lesson — it stays at this time until Ahmed confirms.", "طلبت تغيّر ميعاد الدرس ده — هيفضل في ميعاده لحد ما أحمد يأكّد.") + "</p>" : "");
  }
  function renderNext() {
    var up = upcoming(), el = $("#nextCard");
    if (!up.length) {
      // owner, 2026-12-02: nothing booked → Ahmed's intro (Meet Ahmed), with sound on a tap
      el.innerHTML = '<div class="pt-empty">' + welcomeVideo(true, "wv--home") + '<h3>' + t("No lesson booked", "مفيش درس محجوز") + '</h3><p class="pt-muted">' + t("Tell Ahmed when you are free — he confirms one of your times.", "قول لأحمد إمتى إنت فاضي — وهو يأكّد وقت منهم.") + '</p><button type="button" class="pt-btn pt-btn--main" data-book>' + t("Book a lesson", "احجز درس") + "</button></div>";
      return;
    }
    el.innerHTML = '<div class="pt-card__head"><h3>' + t("Next lesson", "الدرس الجاي") + "</h3>" + (up.length > 1 ? '<a class="pt-more" href="#lessons" data-tab="lessons">' + t("All " + up.length + " →", "الكل (" + up.length + ") ←") + "</a>" : "") + "</div>" + card(up[0], true) +
      (up.length > 1 ? '<div class="pt-mini">' + up.slice(1, 4).map(function (m) { return '<div class="pt-mini__row"><b>' + esc(when(m.starts_at)) + "</b><span>" + esc(minsN(m.duration_min)) + (m.topic ? " · " + esc(m.topic) : "") + "</span></div>"; }).join("") + "</div>" : "");
  }
  var STATUS = { pending: ["⏳", t("Waiting for Ahmed", "مستني أحمد")], countered: ["🕐", t("Ahmed offered another time", "أحمد اقترح وقت تاني")], approved: ["✅", t("Confirmed", "اتأكد")], declined: ["❌", t("Ahmed can't make it", "أحمد مش هيقدر")], declined_by_client: ["↩️", t("You declined the offer", "رفضت الاقتراح")], withdrawn: ["↩️", t("Withdrawn", "اتسحب")], expired: ["⌛", t("Times passed — pick new ones", "الأوقات فاتت — اختار غيرها")] };
  function reqHtml(r) {
    var s = STATUS[r.status] || ["•", r.status];
    return '<div class="pt-req pt-req--' + r.status + '"><div class="pt-req__top"><span>' + s[0] + " <b>" + (r.kind === "book" ? t("New lesson", "درس جديد") : r.scope === "following" ? t("Move this + all after", "تغيير ده وكل اللي بعده") : t("Move a lesson", "تغيير ميعاد")) + "</b> · " + esc(minsN(r.duration_min)) + (r.repeat ? " · 🔁 " + (r.repeat.interval === 2 ? t("every 2 weeks", "كل أسبوعين") : t("every week", "كل أسبوع")) : "") + '</span><span class="pt-tag">' + esc(s[1]) + "</span></div>" +
      (r.status === "approved" && r.chosen ? '<div class="pt-req__when">📅 ' + esc(when(r.chosen)) + "</div>"
        : r.status === "countered" ? '<div class="pt-req__when">🕐 ' + esc(when(r.counter.starts_at)) + '</div><div class="pt-alert__acts"><button type="button" class="pt-btn pt-btn--main pt-btn--sm" data-ans="' + r.id + '" data-yes="1">' + t("Accept", "موافق") + '</button><button type="button" class="pt-btn pt-btn--ghost pt-btn--sm" data-ans="' + r.id + '">' + t("Decline", "لا") + "</button></div>"
        : '<div class="pt-req__slots">' + (r.slots || []).map(function (x) { return "<span>" + esc(when(x.starts_at)) + "</span>"; }).join("") + "</div>") +
      (r.answer ? '<p class="pt-muted pt-req__note" dir="auto">💬 ' + esc(r.answer) + "</p>" : "") +
      (r.status === "pending" ? '<button type="button" class="pt-btn pt-btn--ghost pt-btn--sm pt-req__wd" data-withdraw="' + r.id + '">' + t("Withdraw", "اسحب الطلب") + "</button>" : "") + "</div>";
  }
  /* Home shows the requests still waiting (29); the answered ones sit under Lessons */
  function renderRequests() {
    var open = (D.requests || []).filter(function (r) { return r.status === "pending" || r.status === "countered"; }), el = $("#reqCard");
    el.hidden = !open.length;
    if (open.length) el.innerHTML = '<div class="pt-card__head"><h3>' + t("Waiting for Ahmed", "مستنية رد أحمد") + "</h3></div>" + open.map(reqHtml).join("");
    var old = (D.requests || []).filter(function (r) { return r.status !== "withdrawn" && r.status !== "pending" && r.status !== "countered"; }).slice(0, 5), el2 = $("#reqOld");
    el2.hidden = !old.length;
    if (old.length) el2.innerHTML = '<div class="pt-card__head"><h3>' + t("Your recent requests", "طلباتك الأخيرة") + "</h3></div>" + old.map(reqHtml).join("");
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-withdraw]"); if (!b) return;
    b.disabled = true;
    api("withdraw", { request_id: Number(b.getAttribute("data-withdraw")) }).then(function () { toast(t("Withdrawn", "اتسحب")); return load(); }).catch(function (er) { b.disabled = false; toast(er.message, true); });
  });
  /* the hours card, Floosy style (29/33): one big number (free to book), a bar, the rest in plain rows,
     "Unpaid" when lessons ran past what was paid, and "See history" for the old Progress chart */
  function renderBalance() {
    var tt = D.totals, free = freeHours(), booked = bookedHours(), waiting = waitingHours(), owe = num(tt.overdraft, 0), lost = lostHours();
    var pct = tt.purchased ? Math.min(100, Math.round(((tt.used || 0) / tt.purchased) * 100)) : 0;
    // the hero number: hours free to book (digits + word: 3–10 ساعات, otherwise ساعة)
    var big = r1(free), parts = AR ? [String(big), (big >= 3 && big <= 10 && big === Math.floor(big) ? "ساعات" : "ساعة") + " متاحة للحجز"] : [String(big), (big === 1 ? "hour" : "hours") + " free to book"];
    $("#balCard").innerHTML = '<div class="pt-card__head"><h3>' + t("Your hours", "ساعاتك") + '</h3><a class="pt-more" href="#buy" data-tab="buy">' + t("Buy more", "اشتري أكتر") + "</a></div>" +
      '<div class="pt-balance__big"><span>' + esc(parts[0]) + "</span><small>" + esc(parts[1]) + "</small></div>" +
      '<div class="pt-bar" role="img" aria-label="' + esc(t(pct + "% of your hours used", "استخدمت " + pct + "% من ساعاتك")) + '"><i style="width:' + (window.Motion && !renderBalance.done ? 0 : pct) + '%" data-w="' + pct + '"></i></div>' +
      (owe > 0 ? '<div class="pt-owe">⚠️ <span>' + esc(t("Unpaid: " + fmtH(owe) + " — your next package pays it first", "غير مدفوع: " + hrs(owe) + " — أول باقة جاية بتسدّده الأول")) + "</span></div>" : "") +
      '<div class="pt-balance__rows"><span>' + t("Left in your packages", "فاضل في باقاتك") + " <b>" + fmtH(tt.available) + "</b></span><span>" + t("Booked", "محجوز") + " <b>" + fmtH(booked) + "</b></span>" +
      (waiting > 0 ? "<span>" + t("Waiting for Ahmed", "مستني أحمد") + " <b>" + fmtH(waiting) + "</b></span>" : "") +
      "<span>" + t("Done", "خلصت") + " <b>" + fmtH(Math.max(0, (tt.used || 0) - lost)) + "</b></span>" +
      (lost > 0 ? '<span class="pt-red">' + t("Lost (late cancels)", "راحت (إلغاء متأخر)") + " <b>" + fmtH(lost) + "</b></span>" : "") +
      (tt.nextExpiry && tt.nextExpiry.hours > 0 ? '<span class="pt-red">' + t(fmtH(tt.nextExpiry.hours) + " expire", hrs(tt.nextExpiry.hours) + " بتنتهي") + " <b>" + fmtDate(tt.nextExpiry.date) + "</b></span>" : "") + "</div>" +
      '<a class="pt-btn pt-btn--ghost pt-btn--block pt-hist" href="#progress" data-tab="progress">📈 ' + t("See history", "شوف التاريخ") + "</a>";
    balanceMotion();
  }
  // hours charged without a lesson: late cancels, no-shows, late moves
  function lostHours() { return (D.sessions || []).filter(function (s) { return /^(Cancelled late|Missed by the client|Moved late)/.test(s.topic || ""); }).reduce(function (h, s) { return h + Number(s.hours); }, 0); }
  // 🎬 the first time: the bar fills and the hours count up
  function balanceMotion() {
    if (renderBalance.done || !window.Motion) return; renderBalance.done = true;
    requestAnimationFrame(function () { requestAnimationFrame(function () { var i = $("#balCard .pt-bar i"); if (i) i.style.width = i.getAttribute("data-w") + "%"; }); });
    var big = $("#balCard .pt-balance__big > span"); if (big) Motion.countUp(big, 900);
  }
  /* 🗓 the calendar feed: its address changes with the password (old ones only show cancellations from then on) */
  function calUrl() { return String(D.calendar_url || ""); }
  function gcalUrl() { return "https://calendar.google.com/calendar/render?cid=" + encodeURIComponent(calUrl().replace(/^https?:/, "webcal:")); }
  function renderCalCard() {
    $("#calCard").innerHTML = '<div class="pt-card__head"><h3>🗓️ ' + t("Add to your calendar", "ضيف دروسك للكالندر") + '</h3></div><p class="pt-muted">' + t("Your lessons show up in your own calendar by themselves, with a reminder 15 minutes before.", "دروسك بتظهر في الكالندر بتاعك لوحدها، مع تنبيه قبلها بربع ساعة.") + "</p>" +
      '<div class="pt-row"><a class="pt-btn pt-btn--ghost pt-btn--sm" target="_blank" rel="noopener" href="' + esc(gcalUrl()) + '">Google Calendar</a><a class="pt-btn pt-btn--ghost pt-btn--sm" href="' + esc(calUrl().replace(/^https?:/, "webcal:")) + '">Apple / Outlook</a><button type="button" class="pt-btn pt-btn--ghost pt-btn--sm" data-calcopy>📋 ' + t("Copy link", "انسخ اللينك") + "</button></div>" +
      '<p class="pt-muted pt-small">' + t("Added it before you changed your password? Add it again — old calendar links only show cancellations now.", "ضفته قبل ما تغيّر الباسورد؟ ضيفه تاني — اللينكات القديمة بقت بتظهر الإلغاءات بس.") + "</p>" +
      (pushable() ? '<div class="pt-row"><button type="button" class="pt-btn pt-btn--ghost pt-btn--sm" data-push>🔔 ' + (pushOn ? t("Notifications on ✓", "التنبيهات شغالة ✓") : t("Turn on notifications", "شغّل التنبيهات")) + "</button></div>" : iosHint()) +
      '<p class="pt-muted pt-small pt-tzline">' + t("Times shown in ", "المواعيد بتوقيت ") + "<b>" + esc(zl(tz)) + '</b> <button type="button" class="pt-btn pt-btn--ghost pt-btn--sm" data-tz>' + t("Change", "غيّر") + "</button></p>";
  }
  document.addEventListener("click", function (e) {
    if (e.target.closest("[data-tz]")) tzPicker();
    if (e.target.closest("[data-calcopy]")) {
      var u = calUrl(), ok = function () { toast("📋 " + t("Calendar link copied — paste it in your calendar app.", "اتنسخ لينك الكالندر — حطه في تطبيق الكالندر.")); };
      if (navigator.clipboard) navigator.clipboard.writeText(u).then(ok).catch(function () { prompt(t("Copy this link:", "انسخ اللينك ده:"), u); });
      else prompt(t("Copy this link:", "انسخ اللينك ده:"), u);
    }
  });
  function tzPicker() {
    modal("<h2>" + t("Your time zone", "منطقتك الزمنية") + '</h2><p class="pt-muted">' + t("All times on this page follow it.", "كل المواعيد في الصفحة ماشية عليها.") + '</p><select id="tzSel" class="pt-input"></select><div class="pt-modal__acts"><button type="button" class="pt-btn pt-btn--ghost" data-close>' + t("Cancel", "إلغاء") + '</button><button type="button" class="pt-btn pt-btn--main" id="tzOk">' + t("Save", "احفظ") + "</button></div>");
    Meet.fillZoneSelect($("#tzSel"), tz, [tz, Meet.deviceZone()]);
    $("#tzOk").onclick = function () {
      tz = $("#tzSel").value; try { localStorage.setItem("pt-tz", tz); } catch (e) {} shut(); render();
      if (!PREVIEW) api("timezone", { timezone: tz }).catch(function () {});   // so Ahmed sees your clock too
    };
  }

  /* ---------------- notifications with the page closed (Web Push) ---------------- */
  var pushOn = false;
  function pushable() { return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window && D && D.portal && D.portal.push_key; }
  function isIOS() { return /iphone|ipad|ipod/i.test(navigator.userAgent); }
  function iosHint() {
    if (!isIOS() || window.navigator.standalone) return "";
    return '<p class="pt-muted pt-small">🔔 ' + t("On iPhone: tap Share → “Add to Home Screen”, open it from there, then turn on notifications.", "على الآيفون: دوس مشاركة ← «إضافة إلى الشاشة الرئيسية»، افتحها من هناك، وبعدين شغّل التنبيهات.") + "</p>";
  }
  function b64key(s) { var p = "=".repeat((4 - (s.length % 4)) % 4), r = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")), a = new Uint8Array(r.length); for (var i = 0; i < r.length; i++) a[i] = r.charCodeAt(i); return a; }
  function pushStart() {
    if (!pushable()) return Promise.resolve(false);
    return navigator.serviceWorker.register("/portal-sw.js", { scope: "/" }).then(function () {
      // subscribing needs an active worker: wait until it is ready (a fresh install is still "installing")
      return navigator.serviceWorker.ready;
    }).then(function (reg) {
      return Notification.requestPermission().then(function (perm) {
        if (perm !== "granted") throw new Error(t("Notifications are blocked in this browser's settings.", "التنبيهات مقفولة من إعدادات المتصفح."));
        return reg.pushManager.getSubscription().then(function (s) { return s || reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64key(D.portal.push_key) }); });
      });
    }).then(function (sub) { return api("push", { sub: sub.toJSON() }); }).then(function () { pushOn = true; localStorage.setItem("pt-push-ask", "1"); return true; });
  }
  if ("serviceWorker" in navigator) navigator.serviceWorker.getRegistration("/").then(function (reg) { if (reg && reg.pushManager) reg.pushManager.getSubscription().then(function (s) { pushOn = !!s; if (s && D) { api("push", { sub: s.toJSON() }).catch(function () {}); render(); } }); }).catch(function () {});
  document.addEventListener("click", function (e) {
    if (e.target.closest("[data-push-no]")) { localStorage.setItem("pt-push-ask", "1"); renderAlerts(); return; }
    var b = e.target.closest("[data-push]"); if (!b) return;
    b.disabled = true;
    pushStart().then(function () { toast("🔔 " + t("Notifications are on — even with this page closed.", "التنبيهات اشتغلت — حتى والصفحة مقفولة.")); render(); })
      .catch(function (er) { toast(er.message, true); b.disabled = false; });
  });

  /* ---------------- lessons ---------------- */
  var seg = "up";
  $("#lessonSeg").addEventListener("click", function (e) { var b = e.target.closest("[data-seg]"); if (!b) return; seg = b.getAttribute("data-seg"); $$("#lessonSeg button").forEach(function (x) { x.classList.toggle("is-on", x === b); }); if (D) renderLessons(); });
  function renderLessons() {
    var el = $("#lessonList");
    if (seg === "up") {
      var up = upcoming();
      el.innerHTML = up.length ? '<div class="pt-list">' + up.map(function (m) { return '<div class="pt-card">' + card(m) + "</div>"; }).join("") + "</div>"
        : '<div class="pt-card pt-empty">' + scene("ipad", [[t("Your calendar", "الكالندر بتاعك"), "sc__big"], [t("is empty", "فاضي"), "sc__hl"], [t("let's fill it", "يلا نملاه")]], "sc--home") + "<h3>" + t("Nothing coming up", "مفيش دروس جاية") + '</h3><button type="button" class="pt-btn pt-btn--main" data-book>' + t("Book a lesson", "احجز درس") + "</button></div>";
      return;
    }
    var past = D.sessions || [];
    el.innerHTML = past.length ? '<div class="pt-card"><div class="pt-past">' + past.map(function (s) {
      var d = new Date(String(s.session_date).slice(0, 10) + "T12:00:00");
      return '<div class="pt-past__row"><div class="pt-past__d"><b>' + d.getDate() + "</b><small>" + d.toLocaleDateString(LOC, { month: "short" }) + "</small></div>" +
        '<div class="pt-past__t"><b>' + esc(s.topic || t("Lesson", "درس")) + "</b><small>" + fmtH(s.hours) + "</small></div>" +
        (s.has_pdf ? fileChip(s) : s.pdf_deleted_at && s.pdf_name ? '<span class="pt-gone">🗑️ ' + t("file deleted after 40 days", "الملف اتمسح بعد 40 يوم") + "</span>" : "") + "</div>";
    }).join("") + "</div></div>" : '<div class="pt-card pt-empty"><h3>' + t("No past lessons yet", "مفيش دروس فاتت لسه") + "</h3></div>";
  }
  document.addEventListener("click", function (e) {
    var mv = e.target.closest("[data-move]"); if (mv) return moveWizard(meetingById(Number(mv.getAttribute("data-move"))));
    var cn = e.target.closest("[data-cancel]"); if (cn) return cancelWizard(meetingById(Number(cn.getAttribute("data-cancel"))));
  });
  function laterInSeries(m) { if (!m || !m.series_id) return []; return upcoming().filter(function (x) { return x.series_id === m.series_id && new Date(x.starts_at) > new Date(m.starts_at); }); }


  /* 🔁 moving a lesson, step by step (owner, 2026-12-02: "make him offer 3 times; choose this-only or this-and-upcoming
     first, then the date, then the hour — every step a popup with feedback"):
     ① which lessons (only when it repeats) → ② a day on a calendar → ③ an hour on a clock → ✓ saved … ×3 → ④ review, send. */
  function scopeCards(m, scope, attr, verb) {
    var later = laterInSeries(m); if (!later.length) return "";
    var dots = function (all) { var s = ""; for (var i = 0; i < Math.min(later.length + 1, 6); i++) s += '<i class="' + (i === 0 || all ? "on" : "") + '"></i>'; return '<span class="sc2__line"><em class="past"></em><em class="past"></em>' + s + (later.length + 1 > 6 ? "<b>…</b>" : "") + "</span>"; };
    return '<div class="sc2">' +
      '<button type="button" class="sc2__o' + (scope === "one" ? " is-on" : "") + '" ' + attr + '="one"><span class="sc2__ic">1️⃣</span><b>' + t("Only this lesson", "الدرس ده بس") + "</b><small>" + esc(when(m.starts_at)) + "</small>" + dots(false) + "<span class=\"sc2__note\">" + t("the rest stay as they are", "الباقي زي ما هو") + "</span></button>" +
      '<button type="button" class="sc2__o' + (scope === "following" ? " is-on" : "") + '" ' + attr + '="following"><span class="sc2__ic">🔁</span><b>' + t("This and all upcoming", "ده وكل اللي جاي") + "</b><small>" + t((later.length + 1) + " lessons " + verb, lessonsN(later.length + 1)) + "</small>" + dots(true) + "<span class=\"sc2__note\">" + t("same day & time each week", "نفس اليوم والوقت كل أسبوع") + "</span></button></div>";
  }
  function moveWizard(m) {
    if (!m) return;
    var NEED = 3, later = laterInSeries(m);
    var st = { step: later.length ? "scope" : "date", scope: "one", picks: [], i: 0, day: null, month: null, note: "", dir: 1 };
    var mine = upcoming().filter(function (x) { return x.id !== m.id; }).map(function (x) { var a = new Date(x.starts_at).getTime(); return [a, a + x.duration_min * 60000]; });
    var nowL = Meet.localFields(new Date(Date.now() + 60 * 60000), tz), last = addDaysIso(nowL.date, 60);
    var ownAt = function (k) { var a = Meet.zonedToUtc(k, tz).getTime(), z = a + m.duration_min * 60000; return mine.some(function (w) { return w[0] < z && a < w[1]; }); };
    var myDays = {}; upcoming().forEach(function (x) { myDays[Meet.localFields(new Date(x.starts_at), tz).date] = x.id === m.id ? "now" : "mine"; });
    var nice = function (k) { var d = Meet.zonedToUtc(k, tz); return { day: Meet.fmt(d, tz, { weekday: "short", day: "numeric", month: "short" }), time: clock12(d, tz) }; };
    st.month = nowL.date.slice(0, 7);

    function steps() {
      var list = (later.length ? [["scope", t("Which", "أنهي")]] : []).concat([["date", t("Day", "اليوم")], ["time", t("Hour", "الساعة")], ["review", t("Send", "ابعت")]]);
      var at = list.map(function (x) { return x[0]; }).indexOf(st.step);
      return '<div class="mw__steps">' + list.map(function (x, k) { return '<span class="' + (k < at ? "done" : k === at ? "on" : "") + '"><i>' + (k < at ? "✓" : k + 1) + "</i>" + x[1] + "</span>"; }).join('<em></em>') + "</div>";
    }
    function opts() {
      var s = ""; for (var k = 0; k < NEED; k++) { var p = st.picks[k], n = p && nice(p);
        s += '<button type="button" class="mw__opt' + (p ? " has" : "") + (k === st.i && st.step !== "review" ? " is-cur" : "") + '"' + (p ? ' data-mw-redo="' + k + '"' : " disabled") + "><small>" + t("Option " + (k + 1), "اختيار " + (k + 1)) + "</small>" + (p ? "<b>" + esc(n.day) + "</b><span>" + esc(n.time) + "</span>" : "<b>—</b>") + "</button>"; }
      return '<div class="mw__opts">' + s + "</div>";
    }
    function scopeStep() {
      return "<h2>" + t("What do you want to move?", "عايز تغيّر إيه؟") + '</h2><p class="pt-muted">' + t("This lesson repeats every week.", "الدرس ده بيتكرر كل أسبوع.") + "</p>" + scopeCards(m, st.scope, "data-mw-scope", "move") +
        '<button type="button" class="pt-btn pt-btn--main pt-btn--block" data-mw-next>' + t("Next: pick a day →", "التالي: اختار يوم ←") + "</button>";
    }
    function dateStep() {
      var y = Number(st.month.slice(0, 4)), mo = Number(st.month.slice(5, 7)), first = new Date(Date.UTC(y, mo - 1, 1)), dow = first.getUTCDay(), dim = new Date(Date.UTC(y, mo, 0)).getUTCDate();
      var cells = ""; for (var k = 0; k < dow; k++) cells += "<span></span>";
      for (var d = 1; d <= dim; d++) {
        var iso = st.month + "-" + String(d).padStart(2, "0"), off = iso < nowL.date || iso > last, picked = st.picks.some(function (p) { return p.indexOf(iso) === 0; }), mark = myDays[iso];
        cells += '<button type="button" class="mw__d' + (off ? " off" : "") + (st.day === iso ? " is-on" : "") + (picked ? " picked" : "") + (iso === nowL.date ? " today" : "") + '" data-mw-day="' + iso + '"' + (off ? " disabled" : "") + ">" + d + (mark ? '<i class="' + mark + '"></i>' : "") + "</button>";
      }
      var mName = first.toLocaleDateString(LOC, { month: "long", year: "numeric", timeZone: "UTC" });
      var canPrev = st.month > nowL.date.slice(0, 7), canNext = st.month < last.slice(0, 7);
      var wk = ""; for (var w = 0; w < 7; w++) wk += "<span>" + new Date(Date.UTC(2023, 0, 1 + w)).toLocaleDateString(LOC, { weekday: "narrow", timeZone: "UTC" }) + "</span>";
      return "<h2>" + t("Option " + (st.i + 1) + " of " + NEED + ": pick a day", "اختيار " + (st.i + 1) + " من " + NEED + ": اختار يوم") + "</h2>" + opts() +
        '<div class="mw__cal"><div class="mw__mhead"><button type="button" data-mw-month="-1"' + (canPrev ? "" : " disabled") + '>‹</button><b>' + esc(mName) + '</b><button type="button" data-mw-month="1"' + (canNext ? "" : " disabled") + ">›</button></div>" +
        '<div class="mw__wk">' + wk + '</div><div class="mw__grid">' + cells + "</div>" +
        '<div class="mw__legend"><span><i class="now"></i>' + t("this lesson now", "الدرس ده دلوقتي") + '</span><span><i class="mine"></i>' + t("your other lessons", "دروسك التانية") + "</span></div></div>";
    }
    function clock(hm) {
      var h = hm ? Number(hm.slice(0, 2)) % 12 : 0, mi = hm ? Number(hm.slice(3, 5)) : 0, ha = (h + mi / 60) * 30, ma = mi * 6, ticks = "";
      for (var k = 0; k < 12; k++) ticks += '<line x1="50" y1="8" x2="50" y2="' + (k % 3 ? 12 : 15) + '" transform="rotate(' + k * 30 + ' 50 50)"/>';
      return '<svg class="mw__clock' + (hm ? " set" : "") + '" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="46"/>' + ticks +
        '<line class="hh" x1="50" y1="50" x2="50" y2="28" style="transform:rotate(' + ha + 'deg)"/><line class="mh" x1="50" y1="50" x2="50" y2="17" style="transform:rotate(' + ma + 'deg)"/><circle class="c" cx="50" cy="50" r="3.5"/></svg>';
    }
    function timeStep() {
      var groups = [[t("Morning", "الصبح"), "🌅", 7, 12], [t("Afternoon", "بعد الضهر"), "☀️", 12, 17], [t("Evening", "بالليل"), "🌙", 17, 24]], html = "";
      groups.forEach(function (g) {
        var row = "";
        for (var mm = g[2] * 60; mm < g[3] * 60; mm += 30) {
          var hm = String(Math.floor(mm / 60)).padStart(2, "0") + ":" + String(mm % 60).padStart(2, "0"), k = st.day + "T" + hm;
          if (st.day === nowL.date && hm <= nowL.time) continue;
          var own = ownAt(k), used = st.picks.indexOf(k) >= 0 && st.picks.indexOf(k) !== st.i, cur2 = k === m.local;
          row += '<button type="button" class="mw__t' + (own ? " own" : "") + (used ? " used" : "") + '" data-mw-time="' + k + '"' + (own || used ? " disabled" : "") + ' title="' + (own ? t("You have a lesson then", "عندك درس في الوقت ده") : used ? t("Already one of your options", "ده واحد من اختياراتك") : "") + '">' + ((Math.floor(mm / 60) % 12) || 12) + ":" + hm.slice(3) + "<small>" + (mm < 720 ? t("am", "ص") : t("pm", "م")) + "</small>" + (own ? '<em class="mw__why">' + t("you have a lesson", "عندك درس") + "</em>" : used ? '<em class="mw__why">' + t("option " + (st.picks.indexOf(k) + 1), "اختيار " + (st.picks.indexOf(k) + 1)) + "</em>" : "") + "</button>";
        }
        if (row) html += (html ? "" : (mine.length ? '<p class="mw__info">🔒 ' + t("Striped times overlap a lesson you already have, so they can't be picked.", "الأوقات المخططة متداخلة مع درس عندك أصلاً، فمش ممكن تختارها.") + "</p>" : "")) + '<div class="mw__tg"><span class="mw__tl">' + g[1] + " " + g[0] + '</span><div class="mw__tr">' + row + "</div></div>";
      });
      var dd = Meet.zonedToUtc(st.day + "T12:00", tz);
      return "<h2>" + t("Option " + (st.i + 1) + ": pick the hour", "اختيار " + (st.i + 1) + ": اختار الساعة") + "</h2>" + opts() +
        '<div class="mw__th">' + clock(st.hover || null) + '<div><b>' + esc(Meet.fmt(dd, tz, { weekday: "long", day: "numeric", month: "long" })) + '</b><button type="button" class="pt-link" data-mw-back>' + t("change day", "غيّر اليوم") + '</button><small class="pt-muted">' + t("Times in ", "بتوقيت ") + esc(zl(tz)) + " · " + lenLabel(m.duration_min) + "</small></div></div>" +
        (html || '<p class="pt-muted">' + t("No times left on this day — pick another.", "مفيش أوقات في اليوم ده — اختار يوم تاني.") + "</p>");
    }
    function reviewStep() {
      return "<h2>" + t("Ready to send ✓", "جاهز للإرسال ✓") + '</h2><p class="pt-muted">' + t("Ahmed picks one of your 3 times. Until then your lesson stays at ", "أحمد هيختار واحد من الـ3 أوقات. لحد كده درسك فاضل ") + "<b>" + esc(when(m.starts_at)) + "</b>.</p>" +
        (later.length ? '<div class="mw__scopeTag">' + (st.scope === "following" ? "🔁 " + t("Moving this and all " + later.length + " lessons after it", "تغيير ده وكل الـ" + later.length + " دروس اللي بعده") : "1️⃣ " + t("Moving only this lesson", "تغيير الدرس ده بس")) + "</div>" : "") +
        opts().replace('class="mw__opts"', 'class="mw__opts mw__opts--big"') + '<p class="mw__hint">' + t("Tap an option to change it.", "دوس على أي اختيار عشان تغيّره.") + "</p>" +
        '<textarea id="mwNote" class="pt-input" rows="2" placeholder="' + t("A note for Ahmed (optional)", "ملاحظة لأحمد (اختياري)") + '">' + esc(st.note) + "</textarea>" +
        '<button type="button" class="pt-btn pt-btn--main pt-btn--block" data-mw-send>' + t("Send my 3 times to Ahmed ✓", "ابعت الـ3 أوقات لأحمد ✓") + "</button>";
    }
    function draw() {
      var body = st.step === "scope" ? scopeStep() : st.step === "date" ? dateStep() : st.step === "time" ? timeStep() : reviewStep();
      var canBack = st.step !== (later.length ? "scope" : "date") || st.i > 0;
      var box = $("#mwBox");
      var html = '<div class="mw__top">' + (canBack ? '<button type="button" class="mw__back" data-mw-back aria-label="' + t("Back", "رجوع") + '">‹</button>' : "<span></span>") + steps() + "</div>" +
        '<div class="mw__step ' + (st.dir > 0 ? "fwd" : "bwd") + '">' + body + "</div>";
      if (!box) { modal(X + '<div id="mwBox" class="mw">' + html + "</div>"); box = $("#mwBox"); wire(box); } else box.innerHTML = html;
      var n = $("#mwNote"); if (n) n.oninput = function () { st.note = this.value; };
    }
    function go2(step, dir) { st.step = step; st.dir = dir || 1; draw(); }
    function saved(k) {
      var n = nice(k), box = $("#mwBox"), f = document.createElement("div");
      f.className = "mw__saved"; f.innerHTML = '<span class="mw__tick">✓</span><b>' + t("Option " + (st.i + 1) + " saved", "اختيار " + (st.i + 1) + " اتحفظ") + "</b><small>" + esc(n.day + " · " + n.time) + "</small>";
      box.appendChild(f);
      setTimeout(function () {
        var next = -1; for (var q = 0; q < NEED; q++) if (!st.picks[q]) { next = q; break; }
        if (next < 0) { st.i = NEED; go2("review"); } else { st.i = next; st.day = null; go2("date"); }
      }, 900);
    }
    function wire(box) {
      box.addEventListener("click", function (e) {
        var b = e.target.closest("button"); if (!b || b.disabled) return; var v;
        if ((v = b.getAttribute("data-mw-scope"))) { st.scope = v; box.querySelectorAll(".sc2__o").forEach(function (o) { o.classList.toggle("is-on", o === b); }); return; }
        if (b.hasAttribute("data-mw-next")) return go2("date");
        if ((v = b.getAttribute("data-mw-month"))) { var y = Number(st.month.slice(0, 4)), mo = Number(st.month.slice(5, 7)) - 1 + Number(v); st.month = new Date(Date.UTC(y, mo, 1)).toISOString().slice(0, 7); st.dir = Number(v); return draw(); }
        if ((v = b.getAttribute("data-mw-day"))) { st.day = v; b.classList.add("is-on"); return setTimeout(function () { go2("time"); }, 160); }
        if ((v = b.getAttribute("data-mw-time"))) {
          st.picks[st.i] = v; b.classList.add("is-on");
          var c = box.querySelector(".mw__clock"); if (c) c.outerHTML = clock(v.slice(11, 16));
          return setTimeout(function () { saved(v); }, 350);
        }
        if ((v = b.getAttribute("data-mw-redo"))) { st.i = Number(v); st.day = st.picks[st.i].slice(0, 10); st.month = st.day.slice(0, 7); return go2("date", -1); }
        if (b.hasAttribute("data-mw-back")) {
          if (st.step === "time") return go2("date", -1);
          if (st.step === "review") { st.i = NEED - 1; st.day = st.picks[st.i].slice(0, 10); return go2("time", -1); }
          if (st.step === "date" && st.i > 0) { st.i--; st.day = st.picks[st.i].slice(0, 10); return go2("time", -1); }
          if (st.step === "date" && later.length) return go2("scope", -1);
          return;
        }
        if (b.hasAttribute("data-mw-send")) {
          b.disabled = true; b.textContent = t("Sending…", "بيتبعت…");
          var sendMove = function (lateOk) { return api("request", { kind: "reschedule", meeting_id: m.id, scope: st.scope, duration_min: m.duration_min, tz: tz, note: st.note, accept_late: lateOk, slots: st.picks.map(function (p) { return { local: p }; }) }); };
          // inside the cancel window: moving counts as a late cancel unless Ahmed agrees — they say yes first
          sendMove(false).catch(function (er) {
            if (er.data && er.data.late_move && confirm(t(er.message + "\n\nSend the request anyway?", "فاضل أقل من " + hrs((D.portal && D.portal.cancel_hours) || 24) + " على الدرس. تغيير الميعاد دلوقتي بيتحسب زي الإلغاء المتأخر (ساعاته بتتخصم) — إلا لو أحمد وافق يغيّره ببلاش.\n\nتبعت الطلب برضه؟"))) return sendMove(true);
            throw er;
          })
            .then(function () {
              box.innerHTML = '<div class="mw__done"><div class="mw__plane">✈️</div><h2>' + t("Sent to Ahmed!", "اتبعت لأحمد!") + '</h2><p class="pt-muted">' + t("You'll get a popup and a notification when he confirms one of your times.", "هيجيلك تنبيه أول ما يأكّد واحد من أوقاتك.") + '</p><button type="button" class="pt-btn pt-btn--main" data-close>' + t("Great", "تمام") + "</button></div>";
              load();
            }).catch(function (er) { toast(er.message, true); b.disabled = false; b.textContent = t("Send my 3 times to Ahmed ✓", "ابعت الـ3 أوقات لأحمد ✓"); });
        }
      });
      box.addEventListener("mouseover", function (e) {
        var b = e.target.closest("[data-mw-time]"); if (!b || b.disabled) return;
        var c = box.querySelector(".mw__clock"); if (c) c.outerHTML = clock(b.getAttribute("data-mw-time").slice(11, 16));
      });
    }
    draw();
  }
  function meetingById(id) { return (D.meetings || []).filter(function (m) { return m.id === id; })[0]; }

  /* ---------------- booking: the times THEY are free, in their zone ---------------- */
  function lenLabel(n) { return n < 60 ? minsN(n) : hrs(n / 60); }
  function addDaysIso(d, n) { var x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); }
  /* 📅 booking straight from Ahmed's free time (owner, 2026-12-22; docs/time-booking-logic.md §3): the free starts in
     the client's zone, grouped by day; a tap → a confirm box with both clocks → booked at once. "None of these times
     suit me" opens the request form below (Ahmed approves, offers another time or declines). Nothing published yet →
     straight to the request form. A zone the device can't tell is asked for first. */
  function bookWizard() {
    var lengths = (D.portal && D.portal.lengths) || [30, 60, 90];
    if (freeHours() < Math.min.apply(null, lengths) / 60) return requestForm();   // it says "buy hours first"
    track("book_start");
    if (!tzSure) return zoneFirst(function () { freeTimes(); });
    freeTimes();
  }
  function zoneFirst(next) {
    modal(X + "<h2>" + t("Which time zone are you in?", "إنت في أنهي منطقة زمنية؟") + '</h2><p class="pt-muted">' + t("Your device didn't tell us. Free times are shown in your zone.", "جهازك مقالناش. الأوقات الفاضية بتظهر بتوقيتك.") + "</p>" +
      '<select id="ftTz" class="pt-input" aria-label="' + t("Time zone", "المنطقة الزمنية") + '"></select><div class="pt-modal__acts"><button type="button" class="pt-btn pt-btn--main" id="ftTzOk">' + t("Continue", "كمّل") + "</button></div>");
    Meet.fillZoneSelect($("#ftTz"), tz, [tz, "Africa/Cairo", "Asia/Dubai", "Asia/Riyadh"]);
    $("#ftTzOk").onclick = function () {
      tz = $("#ftTz").value; tzSure = true; try { localStorage.setItem("pt-tz", tz); } catch (e) {}
      if (!PREVIEW) api("timezone", { timezone: tz }).catch(function () {});   // Ahmed sees their clock too
      render(); next();
    };
  }
  function freeTimes(len) {
    var lengths = (D.portal && D.portal.lengths) || [30, 60, 90], free = freeHours();
    var st = { tz: tz, len: len || (lengths.indexOf(60) >= 0 ? 60 : lengths[0]), list: null, admin: "", days: [], by: {}, day: null, picked: null, seq: 0 };
    if (st.len / 60 > free) st.len = lengths.filter(function (n) { return n / 60 <= free + 1e-9; })[0] || st.len;
    var dayName = function (d) { return new Date(d + "T12:00:00Z").toLocaleDateString(LOC, { weekday: "short", timeZone: "UTC" }); };
    function group() {
      st.by = {}; st.days = [];
      (st.list || []).forEach(function (iso) { var d = Meet.localFields(new Date(iso), st.tz).date; if (!st.by[d]) { st.by[d] = []; st.days.push(d); } st.by[d].push(iso); });
      if (st.days.indexOf(st.day) < 0) st.day = st.days[0] || null;
    }
    function fetchList() {
      var my = ++st.seq; st.list = null; draw();
      api("free&dur=" + st.len).then(function (r) {
        if (my !== st.seq || !$("#ftRoot")) return;          // closed, or another length asked for since
        if (r.unpublished) return requestForm(true);   // nothing published: only the request flow
        st.list = r.free || []; st.admin = r.tz || ""; group(); draw();
      }).catch(function () { if (my === st.seq && $("#ftRoot")) requestForm(true); });
    }
    function chip(on, attr, label) { return '<button type="button" class="bk-chip' + (on ? " is-on" : "") + '" ' + attr + ">" + label + "</button>"; }
    function draw() {
      var head = "<h2>" + t("Book a lesson", "احجز درس") + "</h2>" +
        '<p class="bk-lead">' + t("Pick one of Ahmed's free times — it's booked straight away.", "اختار وقت من أوقات أحمد الفاضية — بيتحجز على طول.") + "</p>" +
        '<p class="bk-tz ft-tz"><span>🕐 ' + t("Times are in your zone: ", "المواعيد بتوقيتك: ") + "<b>" + esc(st.tz) + "</b>" + (st.admin ? ' <span class="ft-ahm">(' + t("Ahmed: ", "أحمد: ") + esc(st.admin) + ")</span>" : "") + "</span>" +
        ' <button type="button" class="pt-btn pt-btn--ghost pt-btn--sm" data-ft-tz>' + t("Change", "غيّر") + '</button> <span class="bk-free">' + t(fmtH(free) + " free", hrs(free) + " متاحة") + "</span></p>";
      var lenRow = '<div class="bk-row"><span class="bk-lbl">' + t("Length", "المدة") + "</span>" + lengths.map(function (n) { return chip(st.len === n, 'data-ft-len="' + n + '"' + (n / 60 > free + 1e-9 ? " disabled" : ""), lenLabel(n)); }).join("") + "</div>";
      var body;
      if (!st.list) body = '<div class="ft-wait" role="status"><div class="pt-spin"></div><span>' + t("Finding free times…", "بندوّر على الأوقات الفاضية…") + "</span></div>";
      else if (!st.days.length) body = '<p class="pt-muted ft-empty">' + t("No free times for this length right now — ask Ahmed for your own times below.", "مفيش أوقات فاضية للمدة دي دلوقتي — اطلب من أحمد الأوقات اللي تناسبك تحت.") + "</p>";
      else body = '<p class="bk-q">' + t("Day", "اليوم") + '</p><div class="pt-days">' + st.days.map(function (d) {
          return '<button type="button" class="pt-day' + (st.day === d ? " is-on" : "") + '" data-ft-day="' + d + '"><small>' + dayName(d) + "</small><b>" + Number(d.slice(8)) + "</b></button>";
        }).join("") + '</div><p class="bk-q">' + esc(Meet.fmt(new Date(st.by[st.day][0]), st.tz, { weekday: "long", day: "numeric", month: "long" })) + '</p><div class="pt-times bk-times ft-times">' +
        st.by[st.day].map(function (iso) { return '<button type="button" class="pt-time" data-ft="' + iso + '">' + esc(clock12(new Date(iso), st.tz)) + "</button>"; }).join("") + "</div>";
      var none = '<div class="ft-none"><button type="button" class="pt-btn pt-btn--ghost pt-btn--block" data-ft-none>' + t("None of these times suit me", "ولا وقت من دول مناسب ليا") + "</button>" +
        '<small class="pt-muted">' + t("Tell Ahmed when you're free — he approves, offers another time, or declines.", "قول لأحمد إمتى إنت فاضي — يوافق، أو يقترح وقت تاني، أو يعتذر.") + "</small></div>";
      modal(X + '<div id="ftRoot">' + head + lenRow + body + none + "</div>");
      $("#modalBox").onclick = click;
    }
    function confirmBox(iso) {
      var d = new Date(iso), e = new Date(d.getTime() + st.len * 60000), win = (D.portal && D.portal.cancel_hours) || 24, z2 = st.admin && st.admin !== st.tz;
      modal(X + '<div id="ftRoot"><h2>' + t("Book this time?", "تحجز الوقت ده؟") + "</h2>" +
        '<div class="ft-when"><small>' + t("Your time", "بتوقيتك") + " · " + esc(zl(st.tz, d)) + "</small><b>" + esc(Meet.fmt(d, st.tz, { weekday: "long", day: "numeric", month: "long" })) + '</b><span class="ft-big">' + esc(clock12(d, st.tz)) + " – " + esc(clock12(e, st.tz)) + "</span></div>" +
        (z2 ? '<div class="ft-when ft-when--ahmed"><small>' + t("Ahmed's time", "بتوقيت أحمد") + " · " + esc(zl(st.admin, d)) + "</small><b>" + esc(Meet.fmt(d, st.admin, { weekday: "long", day: "numeric", month: "long" })) + "</b><span>" + esc(clock12(d, st.admin)) + " – " + esc(clock12(e, st.admin)) + "</span></div>" : "") +
        '<ul class="ft-facts"><li>⏱ ' + esc(lenLabel(st.len)) + " · " + t("uses " + fmtH(st.len / 60) + " of your " + fmtH(freeHours()) + " free", "هيتخصم " + hrs(st.len / 60) + " من " + hrs(freeHours()) + " متاحة") + "</li>" +
        "<li>✅ " + t("Confirmed at once — it goes in your calendar.", "بيتأكد على طول — وبيتحط في الكالندر بتاعك.") + "</li><li>↩️ " + t("Free to cancel up to " + win + "h before.", "الإلغاء مجاني لحد " + hrs(win) + " قبل الدرس.") + "</li></ul>" +
        '<div class="pt-modal__acts"><button type="button" class="pt-btn pt-btn--ghost" data-ft-back>' + t("Back", "رجوع") + '</button><button type="button" class="pt-btn pt-btn--main" data-ft-book>' + t("Book ✓", "احجز ✓") + "</button></div></div>");
      $("#modalBox").onclick = click;
    }
    function click(e) {
      var b = e.target.closest("button"); if (!b || b.disabled) return;
      if (b.hasAttribute("data-ft-len")) { st.len = Number(b.getAttribute("data-ft-len")); return fetchList(); }
      if (b.hasAttribute("data-ft-day")) { st.day = b.getAttribute("data-ft-day"); return draw(); }
      if (b.hasAttribute("data-ft")) { st.picked = b.getAttribute("data-ft"); return confirmBox(st.picked); }
      if (b.hasAttribute("data-ft-back")) return draw();
      if (b.hasAttribute("data-ft-none")) return requestForm(true, true);
      if (b.hasAttribute("data-ft-tz")) {
        var p = $(".ft-tz"); p.innerHTML = '🕐 <select id="ftTzSel" class="bk-until" aria-label="' + t("Time zone", "المنطقة الزمنية") + '"></select>';
        Meet.fillZoneSelect($("#ftTzSel"), st.tz, [st.tz, tz, Meet.deviceZone()]);
        $("#ftTzSel").onchange = function () { st.tz = this.value; group(); draw(); };
        return;
      }
      if (b.hasAttribute("data-ft-book")) {
        b.disabled = true; b.textContent = t("Booking…", "بيتحجز…");
        var iso = st.picked;
        api("book_free", { starts_at: iso, duration_min: st.len, tz: st.tz }).then(function () {
          track("book_send", { free: 1 });
          if (window.Motion) Motion.burst(b, 30);
          var d = new Date(iso);
          modal(scene("done", [[t("Booked! ✅", "اتحجز! ✅"), "sc__big sc__pop"], [Meet.fmt(d, st.tz, { weekday: "short", day: "numeric", month: "short" }) + " · " + clock12(d, st.tz), "sc__hl"], [t("see you then", "نشوفك ساعتها")]]) +
            '<div class="pt-center"><h2>' + t("Your lesson is booked", "درسك اتحجز") + '</h2><p class="pt-muted">' + esc(when(iso, st.tz)) + " · " + esc(lenLabel(st.len)) + "<br>" + t("It's on your Lessons page and in your calendar.", "هتلاقيه في دروسك وفي الكالندر بتاعك.") + '</p><div class="pt-modal__acts"><button type="button" class="pt-btn pt-btn--main" data-close>' + t("Done", "تمام") + "</button></div></div>");
          load();
        }).catch(function (er) {
          var dt = er.data || {};
          if (dt.taken) { toast(t("That time was just taken — here are the free times again.", "الوقت ده لسه اتحجز — دي الأوقات الفاضية من جديد."), true); return fetchList(); }
          if (dt.buy) return needHours(er.message);
          b.disabled = false; b.textContent = t("Book ✓", "احجز ✓"); toast(er.message, true);
        });
      }
    }
    fetchList();
  }
  /* 📅 booking on ONE screen (owner, 2026-12-02: "make booking much simpler"): length and how often at the top,
     a day strip and times, a one-line summary with the dates, send. The time zone is a small line you can change. */
  function requestForm(tracked, fromFree) {   // asking Ahmed for times (he approves, offers another or declines); moving one is moveWizard
    var lengths = (D.portal && D.portal.lengths) || [30, 60, 90];
    var free = freeHours();
    if (!tracked) track("book_start");
    if (free < Math.min.apply(null, lengths) / 60) {
      modal('<div class="pt-center"><div class="pt-big">💳</div><h2>' + t("Not enough hours", "الساعات مش كفاية") + '</h2><p class="pt-muted">' + t("You have " + fmtH(free) + " free to book. Top up and pick your times right after.", "متاحلك " + hrs(free) + " للحجز. اشحن ساعات واختار مواعيدك بعدها على طول.") + "</p>" +
        '<div class="pt-modal__acts"><button type="button" class="pt-btn pt-btn--ghost" data-close>' + t("Later", "بعدين") + '</button><a class="pt-btn pt-btn--main" href="#buy" data-tab="buy" data-close>' + t("Buy hours", "اشتري ساعات") + "</a></div></div>");
      return;
    }
    var st = { tz: tz, len: lengths.indexOf(60) >= 0 ? 60 : lengths[0], day: null, picks: [], note: "", showDates: false, showNote: false,
      rep: { interval: 0, until: "credit", count: 8, until_date: "" } };
    if (st.len / 60 > free) st.len = lengths.filter(function (n) { return n / 60 <= free; })[0] || st.len;
    var days;
    function makeDays() { days = []; for (var i = 0; i < 28; i++) days.push(Meet.localFields(new Date(Date.now() + i * 864e5), st.tz).date); days = days.filter(function (v, k, a) { return a.indexOf(v) === k; }); if (days.indexOf(st.day) < 0) st.day = days[0]; }
    makeDays();
    var creditLessons = function () { return Math.max(0, Math.floor((free * 60 + 1e-6) / st.len)); };
    function lessons() {
      if (!st.rep.interval) return st.picks.slice();
      var out = [], cap = st.rep.until === "count" ? st.rep.count : st.rep.until === "credit" ? creditLessons() : 60;
      for (var w = 0; w < 60; w++) st.picks.forEach(function (p) {
        var d = addDaysIso(p.slice(0, 10), w * 7 * st.rep.interval);
        if (st.rep.until === "date" && st.rep.until_date && d > st.rep.until_date) return;
        out.push(d + p.slice(10));
      });
      out.sort();
      return out.slice(0, Math.min(cap, 60));
    }
    function chip(on, attr, label) { return '<button type="button" class="bk-chip' + (on ? " is-on" : "") + '" ' + attr + ">" + label + "</button>"; }
    function draw() {
      var rep = st.rep.interval, nowLocal = Meet.localFields(new Date(Date.now() + 60 * 60000), st.tz);
      // one screen, top to bottom (31): length → day → times → send. No video here (it lives in "Meet Ahmed").
      var win = (D.portal && D.portal.cancel_hours) || 24;
      var head = (fromFree ? '<button type="button" class="pt-link ft-back" data-bk-free>' + t("← Free times", "→ الأوقات الفاضية") + "</button>" : "") + "<h2>" + t("Book a lesson", "احجز درس") + "</h2>" +
        '<p class="bk-lead">' + t("Pick 2–3 times you're free — Ahmed confirms one. Free to cancel up to " + win + "h before.", "اختار 2–3 أوقات إنت فاضي فيها — أحمد يأكّد واحد. الإلغاء مجاني لحد " + hrs(win) + " قبل الدرس.") + "</p>" +
        '<p class="bk-tz">🕐 ' + t("Times in ", "المواعيد بتوقيت ") + "<b>" + esc(zl(st.tz)) + '</b> <button type="button" class="pt-btn pt-btn--ghost pt-btn--sm" data-bk-tz>' + t("Change", "غيّر") + "</button>" +
        ' <span class="bk-free">' + t(fmtH(free) + " free", hrs(free) + " متاحة") + "</span></p>";
      var lenRow = '<div class="bk-row"><span class="bk-lbl">' + t("Length", "المدة") + "</span>" + lengths.map(function (n) { return chip(st.len === n, 'data-len="' + n + '"' + (n / 60 > free + 1e-9 ? " disabled" : ""), lenLabel(n)); }).join("") + "</div>";
      var opts =
        '<div class="bk-row bk-row--rep"><span class="bk-lbl">' + t("Repeat", "التكرار") + "</span>" + chip(rep === 0, 'data-rep="0"', t("Once", "مرة")) + chip(rep === 1, 'data-rep="1"', "🔁 " + t("Weekly", "كل أسبوع")) + chip(rep === 2, 'data-rep="2"', t("Every 2 weeks", "كل أسبوعين")) +
        (rep ? '<select class="bk-until" data-bk-until><option value="credit"' + (st.rep.until === "credit" ? " selected" : "") + ">" + t("until my hours run out (≈" + creditLessons() + ")", "لحد ما ساعاتي تخلص (≈" + creditLessons() + ")") + '</option><option value="count"' + (st.rep.until === "count" ? " selected" : "") + ">" + t("for a number of lessons", "لعدد دروس") + '</option><option value="date"' + (st.rep.until === "date" ? " selected" : "") + ">" + t("until a date", "لحد تاريخ") + "</option></select>" +
          (st.rep.until === "count" ? '<span class="rp-step"><i data-cnt="-1">−</i><em>' + st.rep.count + '</em><i data-cnt="1">+</i></span>' : "") +
          (st.rep.until === "date" ? '<input type="date" class="bk-date" id="bkDate" min="' + nowLocal.date + '" value="' + esc(st.rep.until_date) + '" />' : "") : "") + "</div>";
      var dayBtns = days.map(function (d) {
        var dt = new Date(d + "T12:00:00"), n = st.picks.filter(function (p) { return p.indexOf(d) === 0; }).length;
        return '<button type="button" class="pt-day' + (st.day === d ? " is-on" : "") + '" data-day="' + d + '"><small>' + dt.toLocaleDateString(LOC, { weekday: "short" }) + "</small><b>" + dt.getDate() + "</b>" + (n ? "<i>" + n + "</i>" : "") + "</button>";
      }).join("");
      var times = "", mineL = upcoming().map(function (x) { var a = new Date(x.starts_at).getTime(); return [a, a + x.duration_min * 60000]; });
      var ownAt = function (k) { var a = Meet.zonedToUtc(k, st.tz).getTime(), z = a + st.len * 60000; return mineL.some(function (w) { return w[0] < z && a < w[1]; }); };
      for (var m = 7 * 60; m < 24 * 60; m += 30) {
        var hm = String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0"), k = st.day + "T" + hm;
        if (st.day < nowLocal.date || (st.day === nowLocal.date && hm <= nowLocal.time)) continue;
        var tk = ownAt(k);
        if (tk && st.picks.indexOf(k) >= 0) st.picks.splice(st.picks.indexOf(k), 1);
        times += '<button type="button" class="pt-time' + (st.picks.indexOf(k) >= 0 ? " is-on" : "") + (tk ? " is-mine" : "") + '" data-slot="' + k + '"' + (tk ? ' disabled title="' + t("You have a lesson then", "عندك درس في الوقت ده") + '"' : "") + ">" + ((Math.floor(m / 60) % 12) || 12) + ":" + hm.slice(3) + (m < 720 ? t("am", " ص") : t("pm", " م")) + (tk ? "<small>" + t("your lesson", "درسك") + "</small>" : "") + "</button>";
      }
      var pick = '<p class="bk-q">' + t("Day", "اليوم") + '</p><div class="pt-days">' + dayBtns + "</div>" +
        '<p class="bk-q">' + (rep ? t("Your weekly time — up to 3", "ميعادك الأسبوعي — لحد 3") : t("Times — pick 2 or 3", "الأوقات — اختار 2 أو 3")) + '</p><div class="pt-times bk-times">' + (times || '<p class="pt-muted">' + t("No times left on this day.", "مفيش أوقات فاضلة في اليوم ده.") + "</p>") + "</div>";
      // the summary line, with the dates one tap away
      var L = lessons(), sum = "";
      if (st.picks.length) {
        var exp = D.totals.nextExpiry;
        if (rep) sum = "🔁 <b>" + esc(lessonsN(L.length)) + "</b> · " + fmtH(L.length * st.len / 60) + (L.length ? " · " + Meet.fmt(Meet.zonedToUtc(L[0], st.tz), st.tz, { day: "numeric", month: "short" }) + " → " + Meet.fmt(Meet.zonedToUtc(L[L.length - 1], st.tz), st.tz, { day: "numeric", month: "short" }) : "");
        else sum = "🕐 <b>" + esc(plural(st.picks.length, "time", "times", ["وقت", "وقتين", "أوقات", "وقت"])) + "</b> · " + lenLabel(st.len);
        sum = '<div class="bk-sum"><span>' + sum + '</span><button type="button" class="pt-link" data-bk-dates>' + (st.showDates ? t("hide", "اخفي") : t("see dates", "شوف المواعيد")) + "</button></div>" +
          (st.showDates ? '<div class="rv-grid bk-dates">' + L.map(function (p, i) {
            var d = Meet.zonedToUtc(p, st.tz), late = exp && exp.hours > 0 && p.slice(0, 10) > String(exp.date).slice(0, 10);
            return '<div class="rv-card' + (late ? " is-late" : "") + '" style="animation-delay:' + Math.min(i, 14) * 45 + 'ms"><small>' + (rep ? "#" + (i + 1) : t("Option ", "اختيار ") + (i + 1)) + "</small><b>" + Meet.fmt(d, st.tz, { day: "numeric" }) + "</b><span>" + Meet.fmt(d, st.tz, { weekday: "short" }) + " · " + Meet.fmt(d, st.tz, { month: "short" }) + "</span><em>" + esc(clock12(d, st.tz)) + "</em></div>";
          }).join("") + "</div>" : "") +
          (rep && L.length * st.len / 60 > free + 1e-9 ? '<p class="pt-fb pt-fb--warn">⏳ ' + t("Your hours cover " + creditLessons() + " of these.", "ساعاتك تكفي " + creditLessons() + " بس.") + "</p>" : "");
      }
      var note = st.showNote ? '<textarea id="bzNote" class="pt-input" rows="2" placeholder="' + t("Topic, homework, anything…", "الموضوع، الواجب، أي حاجة…") + '">' + esc(st.note) + "</textarea>" : '<button type="button" class="pt-link bk-note" data-bk-note>＋ ' + t("Add a note for Ahmed", "ضيف ملاحظة لأحمد") + "</button>";
      var ready = st.picks.length > 0 && !(rep && st.rep.until === "date" && !st.rep.until_date);
      modal(X + head + lenRow + pick + opts + sum + note +
        '<div class="bk-send"><button type="button" class="pt-btn pt-btn--main pt-btn--block" data-bk-send' + (ready ? "" : " disabled") + ">" +
        (ready ? (rep ? t("Send " + lessonsN(L.length) + " to Ahmed ✓", "ابعت " + lessonsN(L.length) + " لأحمد ✓") : t("Send to Ahmed ✓", "ابعت لأحمد ✓")) : t("Pick a time to continue", "اختار وقت عشان تكمّل")) + "</button>" +
        '<small class="pt-muted">' + t("Nothing is booked until Ahmed confirms.", "مفيش حاجة بتتحجز غير لما أحمد يأكّد.") + "</small></div>");
      var dt = $("#bkDate"); if (dt) dt.onchange = function () { st.rep.until_date = this.value; draw(); };
      var un = $("[data-bk-until]"); if (un) un.onchange = function () { st.rep.until = this.value; draw(); if (this.value === "date") { var di = $("#bkDate"); if (di) try { di.showPicker(); } catch (er) {} } };
      var nt = $("#bzNote"); if (nt) nt.oninput = function () { st.note = this.value; };
      $("#modalBox").onclick = function (e) {
        var c = e.target.closest("[data-cnt]");
        if (c) { st.rep.count = Math.max(1, Math.min(60, st.rep.count + Number(c.getAttribute("data-cnt")))); return draw(); }
        var b = e.target.closest("button"); if (!b) return;
        if (b.hasAttribute("data-bk-tz")) return tzInline();
        if (b.hasAttribute("data-bk-free")) return freeTimes(st.len);
        if (b.hasAttribute("data-bk-dates")) { st.showDates = !st.showDates; return draw(); }
        if (b.hasAttribute("data-bk-note")) { st.showNote = true; draw(); var n2 = $("#bzNote"); if (n2) n2.focus(); return; }
        if (b.hasAttribute("data-rep")) { st.rep.interval = Number(b.getAttribute("data-rep")); if (st.rep.interval && st.picks.length > 3) st.picks = st.picks.slice(0, 3); return draw(); }
        if (b.hasAttribute("data-len")) { st.len = Number(b.getAttribute("data-len")); return draw(); }
        if (b.hasAttribute("data-day")) { st.day = b.getAttribute("data-day"); return draw(); }
        if (b.hasAttribute("data-slot")) { var k = b.getAttribute("data-slot"), ix = st.picks.indexOf(k), max = st.rep.interval ? 3 : 6; if (ix >= 0) st.picks.splice(ix, 1); else if (st.picks.length < max) st.picks.push(k); else toast(t("That's enough times 🙂", "كده كفاية 🙂")); st.picks.sort(); return draw(); }
        if (b.hasAttribute("data-bk-send")) {
          b.disabled = true; b.textContent = t("Sending…", "بيتبعت…");
          api("request", { kind: "book", duration_min: st.len, tz: st.tz, note: st.note, slots: st.picks.map(function (p) { return { local: p }; }),
            repeat: st.rep.interval ? { interval: st.rep.interval, until: st.rep.until, count: st.rep.count, until_date: st.rep.until_date } : null })
            .then(function () {
              track("book_send", { slots: st.picks.length, repeat: st.rep.interval });
              if (window.Motion) Motion.burst(b, 30);
              modal(scene("done", [[t("Sent! 📨", "اتبعت! 📨"), "sc__big sc__pop"], [t("I'll confirm soon", "هأكّد قريب"), "sc__hl"], [t("you'll get a notification", "هيوصلك تنبيه")]]) + '<div class="pt-center"><h2>' + t("Sent to Ahmed", "اتبعت لأحمد") + '</h2><p class="pt-muted">' + t("You'll see the answer here, by notification and by email. Usually within a few hours.", "هتلاقي الرد هنا، وفي التنبيهات والإيميل. عادةً خلال كام ساعة.") + '</p><div class="pt-modal__acts"><button type="button" class="pt-btn pt-btn--main" data-close>' + t("Done", "تمام") + "</button></div></div>");
              load();
            }).catch(function (er) { b.disabled = false; b.textContent = t("Send to Ahmed ✓", "ابعت لأحمد ✓"); if (er.data && er.data.buy) return needHours(er.message); toast(er.message, true); });
        }
      };
      function tzInline() {
        var p = $(".bk-tz"); p.innerHTML = '🕐 <select id="bkTz" class="bk-until"></select>';
        Meet.fillZoneSelect($("#bkTz"), st.tz, [st.tz, tz, Meet.deviceZone()]);
        $("#bkTz").onchange = function () { st.tz = this.value; st.picks = []; makeDays(); draw(); };
      }
    }
    draw();
  }

  /* ---------------- cancelling: early → hours back, late → hours used (they see which before) ---------------- */
  function cancelWizard(m) {
    if (!m) return;
    var h = (new Date(m.starts_at) - Date.now()) / 36e5, win = (D.portal && D.portal.cancel_hours) || 24, late = h < win, lost = m.duration_min / 60;
    track("cancel_open", { late: late });
    var cScope = "one";
    modal(X + scene("think", late ? [[t("Less than " + win + "h left", "فاضل أقل من " + hrs(win)), "sc__big"], [t("cancelling now uses " + fmtH(lost), "الإلغاء دلوقتي بيخصم " + hrs(lost)), "sc__hl sc__hl--red"], [t("moving it may still work", "ممكن تغيّر الميعاد بدل كده")]] : [[t("Free cancellation", "إلغاء مجاني"), "sc__big"], [t("your " + fmtH(lost) + " come back", "هيرجعلك " + hrs(lost)), "sc__hl"]], "sc--banner") + "<h2>" + t("Cancel this lesson?", "تلغي الدرس ده؟") + '</h2><div class="pt-sum"><div><span>' + t("Lesson", "الدرس") + "</span><b>" + esc(when(m.starts_at)) + "</b></div><div><span>" + t("Length", "المدة") + "</span><b>" + lenLabel(m.duration_min) + "</b></div></div>" +
      (late ? '<div class="pt-alert pt-alert--bad"><b>⚠️ ' + t("Less than " + win + "h before the lesson", "فاضل أقل من " + hrs(win) + " على الدرس") + "</b><span>" + t("If you cancel now, its " + fmtH(lost) + " are used and don't come back. You can ask to move it instead — Ahmed decides if it still counts.", "لو لغيت دلوقتي، هيتخصم " + hrs(lost) + " ومش هترجع. ممكن تغيّر الميعاد بدل كده — اسأل أحمد.") + "</span></div>"
        : '<div class="pt-alert pt-alert--ok"><b>✅ ' + t("Free cancellation", "إلغاء مجاني") + "</b><span>" + t("It's more than " + win + "h away: your " + fmtH(lost) + " go back to your balance.", "فاضل أكتر من " + hrs(win) + ": هيرجعلك " + hrs(lost) + " في رصيدك.") + "</span></div>") +
      (laterInSeries(m).length ? '<p class="sc2__q">🔁 ' + t("This lesson repeats. What do you want to cancel?", "الدرس ده بيتكرر. عايز تلغي إيه؟") + "</p>" : "") + '<div id="cnScope">' + scopeCards(m, cScope, "data-cscope", "cancelled") + "</div>" +
      '<textarea id="cnWhy" class="pt-input" rows="2" placeholder="' + t("Reason (optional)", "السبب (اختياري)") + '"></textarea>' +
      '<div class="pt-modal__acts"><button type="button" class="pt-btn pt-btn--ghost" data-move="' + m.id + '" data-close>🔁 ' + t("Reschedule instead", "غيّر الميعاد بدل كده") + '</button><button type="button" class="pt-btn pt-btn--red-solid" id="cnGo">' + (late ? t("Cancel and lose " + fmtH(lost), "إلغاء وخسارة " + hrs(lost)) : t("Cancel lesson", "إلغاء الدرس")) + "</button></div>");
    // "this and all after": every lesson still inside the window is charged too, so the button says the total
    var lostFor = function (sc) { return sc === "following" ? [m].concat(laterInSeries(m)).filter(function (x) { return (new Date(x.starts_at) - Date.now()) / 36e5 < win; }).reduce(function (s, x) { return s + x.duration_min / 60; }, 0) : lost; };
    var sc = $("#cnScope"); if (sc) sc.onclick = function (e) {
      var o = e.target.closest("[data-cscope]"); if (!o) return; cScope = o.getAttribute("data-cscope"); sc.innerHTML = scopeCards(m, cScope, "data-cscope", "cancelled");
      if (late) $("#cnGo").textContent = t("Cancel and lose " + fmtH(lostFor(cScope)), "إلغاء وخسارة " + hrs(lostFor(cScope)));
    };
    $("#cnGo").onclick = function () {
      var b = this; b.disabled = true;
      api("cancel", { meeting_id: m.id, accept_loss: late, reason: $("#cnWhy").value, scope: cScope }).then(function (r) {
        shut(); toast((r.also ? t("Cancelled " + (r.also + 1) + " lessons", "اتلغى " + lessonsN(r.also + 1)) : t("Cancelled", "اتلغى")) + " — " + (r.late ? t(fmtH(r.charged_hours || lost) + " used (late cancel).", "اتخصم " + hrs(r.charged_hours || lost) + " (إلغاء متأخر).") : t("your hours are back ✓", "ساعاتك رجعت ✓"))); load();
      }).catch(function (er) {
        // a second tap, or cancelled on another device: it's already gone — refresh instead of an error (404)
        if (er.status === 404) { shut(); toast(t("That lesson was already cancelled — refreshed.", "الدرس ده اتلغى قبل كده — حدّثنا الصفحة.")); return load(); }
        toast(er.message, true); b.disabled = false;
      });
    };
  }

  /* ---------------- first visit: who you are ---------------- */
  var CODES = [["AE", "🇦🇪", "+971"], ["EG", "🇪🇬", "+20"], ["SA", "🇸🇦", "+966"], ["US", "🇺🇸", "+1"], ["CA", "🇨🇦", "+1"], ["GB", "🇬🇧", "+44"], ["TR", "🇹🇷", "+90"], ["QA", "🇶🇦", "+974"], ["KW", "🇰🇼", "+965"], ["OM", "🇴🇲", "+968"], ["BH", "🇧🇭", "+973"], ["JO", "🇯🇴", "+962"], ["LB", "🇱🇧", "+961"], ["MA", "🇲🇦", "+212"], ["DZ", "🇩🇿", "+213"], ["TN", "🇹🇳", "+216"], ["IQ", "🇮🇶", "+964"], ["PS", "🇵🇸", "+970"], ["SY", "🇸🇾", "+963"], ["SD", "🇸🇩", "+249"], ["LY", "🇱🇾", "+218"], ["IN", "🇮🇳", "+91"], ["PK", "🇵🇰", "+92"], ["DE", "🇩🇪", "+49"], ["FR", "🇫🇷", "+33"], ["NL", "🇳🇱", "+31"], ["IT", "🇮🇹", "+39"], ["ES", "🇪🇸", "+34"], ["SE", "🇸🇪", "+46"], ["AU", "🇦🇺", "+61"], ["MY", "🇲🇾", "+60"], ["ID", "🇮🇩", "+62"], ["NG", "🇳🇬", "+234"], ["ZA", "🇿🇦", "+27"]];
  var ZONE_CC = { Dubai: "AE", Cairo: "EG", Riyadh: "SA", Istanbul: "TR", Qatar: "QA", Kuwait: "KW", Muscat: "OM", Bahrain: "BH", Amman: "JO", Beirut: "LB", Casablanca: "MA", Algiers: "DZ", Tunis: "TN", Baghdad: "IQ", London: "GB", Berlin: "DE", Paris: "FR", Amsterdam: "NL", Rome: "IT", Madrid: "ES", Stockholm: "SE", Kolkata: "IN", Karachi: "PK", Sydney: "AU", Toronto: "CA", Kuala_Lumpur: "MY", Jakarta: "ID", Lagos: "NG", Johannesburg: "ZA", Khartoum: "SD", Tripoli: "LY", Damascus: "SY" };
  /* currency to see prices in (they pay in AED): a guess from the phone's country, changeable any time */
  var CUR = { AE: "AED", EG: "EGP", SA: "SAR", US: "USD", CA: "CAD", GB: "GBP", TR: "TRY", QA: "QAR", KW: "KWD", OM: "OMR", BH: "BHD", JO: "JOD", IN: "INR", PK: "PKR", AU: "AUD", MA: "MAD", DE: "EUR", FR: "EUR", NL: "EUR", IT: "EUR", ES: "EUR" };
  var CUR_FLAG = { AED: "🇦🇪", USD: "🇺🇸", EUR: "🇪🇺", GBP: "🇬🇧", SAR: "🇸🇦", EGP: "🇪🇬", KWD: "🇰🇼", QAR: "🇶🇦", OMR: "🇴🇲", BHD: "🇧🇭", JOD: "🇯🇴", TRY: "🇹🇷", INR: "🇮🇳", PKR: "🇵🇰", CAD: "🇨🇦", AUD: "🇦🇺", MAD: "🇲🇦" };
  function curOptions(sel) { var r = (D.fx && D.fx.rates) || { AED: 1 }; return Object.keys(CUR_FLAG).filter(function (c) { return r[c]; }).map(function (c) { return '<option value="' + c + '"' + (c === sel ? " selected" : "") + ">" + CUR_FLAG[c] + " " + c + "</option>"; }).join(""); }

  /* 📸 photo: pick, then drag to place it and zoom, inside a circle; saved as a 320px square */
  function cropper(host, done) {
    var S = 260, img = null, zoom = 1, min = 1, x = 0, y = 0, drag = null;
    host.innerHTML = '<div class="crop"><div class="crop__stage"><canvas width="' + S * 2 + '" height="' + S * 2 + '"></canvas><div class="crop__ring"></div>' +
      '<label class="crop__pick"><input type="file" accept="image/*" hidden /><span>📸</span><b>' + t("Choose a photo", "اختار صورة") + "</b><small>" + t("or take one", "أو صوّر واحدة") + "</small></label></div>" +
      '<div class="crop__bar" hidden><span>➖</span><input type="range" min="1" max="4" step="0.01" value="1" aria-label="' + t("Zoom", "تكبير") + '" /><span>➕</span></div>' +
      '<p class="pt-muted pt-small crop__hint" hidden>👆 ' + t("Drag to move it into the circle, slide to zoom.", "اسحب الصورة عشان تظبطها في الدايرة، وحرّك الشريط عشان تكبّر.") + ' · <button type="button" class="pt-link" data-repick>' + t("another photo", "صورة تانية") + "</button></p></div>";
    var cv = host.querySelector("canvas"), cx = cv.getContext("2d"), file = host.querySelector("input[type=file]"), range = host.querySelector("input[type=range]");
    function clamp() { var w = img.width * zoom, h = img.height * zoom; x = Math.min(0, Math.max(S * 2 - w, x)); y = Math.min(0, Math.max(S * 2 - h, y)); }
    function paint() { if (!img) return; clamp(); cx.fillStyle = "#fff"; cx.fillRect(0, 0, S * 2, S * 2); cx.drawImage(img, x, y, img.width * zoom, img.height * zoom); done(out); }
    function out() { if (!img) return ""; var c = document.createElement("canvas"); c.width = c.height = 320; c.getContext("2d").drawImage(cv, 0, 0, S * 2, S * 2, 0, 0, 320, 320); return c.toDataURL("image/jpeg", 0.86); }
    function load(f) {
      if (!f || !/^image\//.test(f.type)) return toast(t("That isn't a photo", "ده مش صورة"), true);
      var r = new FileReader();
      r.onload = function () {
        var im = new Image();
        im.onload = function () {
          img = im; min = Math.max((S * 2) / im.width, (S * 2) / im.height); zoom = min;
          range.min = min; range.max = min * 4; range.value = min;
          x = (S * 2 - im.width * zoom) / 2; y = (S * 2 - im.height * zoom) / 2;
          host.querySelector(".crop").classList.add("has-img"); host.querySelector(".crop__bar").hidden = false; host.querySelector(".crop__hint").hidden = false;
          paint();
        };
        im.src = r.result;
      };
      r.readAsDataURL(f);
    }
    file.addEventListener("change", function () { load(this.files && this.files[0]); this.value = ""; });
    host.querySelector("[data-repick]").addEventListener("click", function () { file.click(); });
    range.addEventListener("input", function () {
      var z = Number(this.value), c = S; // zoom around the middle
      x = c - ((c - x) * z) / zoom; y = c - ((c - y) * z) / zoom; zoom = z; paint();
    });
    cv.addEventListener("pointerdown", function (e) { if (!img) return; drag = { px: e.clientX, py: e.clientY, x: x, y: y }; cv.setPointerCapture(e.pointerId); });
    cv.addEventListener("pointermove", function (e) { if (!drag) return; var k = (S * 2) / cv.getBoundingClientRect().width; x = drag.x + (e.clientX - drag.px) * k; y = drag.y + (e.clientY - drag.py) * k; paint(); });
    cv.addEventListener("pointerup", function () { drag = null; });
    cv.addEventListener("wheel", function (e) { if (!img) return; e.preventDefault(); range.value = Math.min(Number(range.max), Math.max(min, zoom * (e.deltaY < 0 ? 1.06 : 0.94))); range.dispatchEvent(new Event("input")); }, { passive: false });
    return { out: out, has: function () { return !!img; } };
  }

  /* ---------------- first visit: who you are (and, for anyone set up before, the photo and currency) ---------------- */
  var CODES = [["AE", "🇦🇪", "+971"], ["EG", "🇪🇬", "+20"], ["SA", "🇸🇦", "+966"], ["US", "🇺🇸", "+1"], ["CA", "🇨🇦", "+1"], ["GB", "🇬🇧", "+44"], ["TR", "🇹🇷", "+90"], ["QA", "🇶🇦", "+974"], ["KW", "🇰🇼", "+965"], ["OM", "🇴🇲", "+968"], ["BH", "🇧🇭", "+973"], ["JO", "🇯🇴", "+962"], ["LB", "🇱🇧", "+961"], ["MA", "🇲🇦", "+212"], ["DZ", "🇩🇿", "+213"], ["TN", "🇹🇳", "+216"], ["IQ", "🇮🇶", "+964"], ["PS", "🇵🇸", "+970"], ["SY", "🇸🇾", "+963"], ["SD", "🇸🇩", "+249"], ["LY", "🇱🇾", "+218"], ["IN", "🇮🇳", "+91"], ["PK", "🇵🇰", "+92"], ["DE", "🇩🇪", "+49"], ["FR", "🇫🇷", "+33"], ["NL", "🇳🇱", "+31"], ["IT", "🇮🇹", "+39"], ["ES", "🇪🇸", "+34"], ["SE", "🇸🇪", "+46"], ["AU", "🇦🇺", "+61"], ["MY", "🇲🇾", "+60"], ["ID", "🇮🇩", "+62"], ["NG", "🇳🇬", "+234"], ["ZA", "🇿🇦", "+27"]];
  var ZONE_CC = { Dubai: "AE", Cairo: "EG", Riyadh: "SA", Istanbul: "TR", Qatar: "QA", Kuwait: "KW", Muscat: "OM", Bahrain: "BH", Amman: "JO", Beirut: "LB", Casablanca: "MA", Algiers: "DZ", Tunis: "TN", Baghdad: "IQ", London: "GB", Berlin: "DE", Paris: "FR", Amsterdam: "NL", Rome: "IT", Madrid: "ES", Stockholm: "SE", Kolkata: "IN", Karachi: "PK", Sydney: "AU", Toronto: "CA", Kuala_Lumpur: "MY", Jakarta: "ID", Lagos: "NG", Johannesburg: "ZA", Khartoum: "SD", Tripoli: "LY", Damascus: "SY" };
  function onboarding(only) {
    var p = D.profile, z = Meet.deviceZone(), cc = ZONE_CC[z.split("/").pop()] || (/^America\//.test(z) ? "US" : "AE");
    var num = String(p.phone || "").replace(/\s/g, ""), code = CODES.filter(function (c) { return num.indexOf(c[2]) === 0; }).sort(function (a, b) { return b[2].length - a[2].length; })[0];
    var st = { step: 0, name: p.name || D.name || "", email: p.email || "", cc: code ? code[0] : cc, num: code ? num.slice(code[2].length) : num.replace(/^\+/, ""), tz: p.timezone || z, cal: false, photo: "", cur: p.currency || CUR[code ? code[0] : cc] || "USD" };
    // owner, 2026-12-21: steps Ahmed already filled are skipped; phone and photo can be skipped too
    var STEPS = only || ["name", "email", "phone", "photo", "place", "cal"].filter(function (k, i) {
      if (i === 0) return true;   // the welcome (with the name) always shows
      if (k === "email") return !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(p.email || "");
      if (k === "phone") return !p.phone;
      if (k === "photo") return !p.has_photo;
      return true;
    });
    var crop = null;
    $("#modal").classList.add("is-locked");
    function draw(err) {
      var k = STEPS[st.step], body = "";
      if (k === "name") body = welcomeVideo(false, "wv--ob") + factsStrip() + '<h2>' + t("Welcome! Let's set up your page", "أهلاً بيك! يلا نجهّز صفحتك") + '</h2><p class="pt-muted">' + t("A few quick steps, then you can book lessons, chat with Ahmed and see your hours.", "كام خطوة سريعة، وبعدها تقدر تحجز دروس، تكلم أحمد وتشوف ساعاتك.") + '</p><label class="pt-lbl">' + t("Your full name", "اسمك بالكامل") + '<input id="obName" class="pt-input" value="' + esc(st.name) + '" autocomplete="name" placeholder="' + t("First and last name", "الاسم الأول والأخير") + '" /></label>' +
        '<p class="pt-muted pt-small">🌐 <button type="button" class="pt-link" id="obLang">' + (AR ? "English" : "عربي") + "</button></p>";
      if (k === "email") body = "<h2>" + t("Your email", "إيميلك") + '</h2><p class="pt-muted">' + t("For lesson confirmations, reminders and invoices. No spam.", "لتأكيد الدروس والتذكيرات والفواتير. من غير سبام.") + '</p><label class="pt-lbl">' + t("Email", "الإيميل") + '<input id="obEmail" class="pt-input" type="email" dir="ltr" value="' + esc(st.email) + '" autocomplete="email" placeholder="you@example.com" /></label>';
      if (k === "phone") body = "<h2>" + t("Your phone (optional)", "رقم موبايلك (اختياري)") + '</h2><p class="pt-muted">' + t("In case Ahmed needs to reach you quickly before a lesson.", "لو أحمد احتاج يكلمك بسرعة قبل درس.") + '</p><div class="pt-phone" dir="ltr"><select id="obCc" class="pt-input">' +
        CODES.map(function (c) { return '<option value="' + c[0] + '"' + (st.cc === c[0] ? " selected" : "") + ">" + c[1] + " " + c[2] + "</option>"; }).join("") + '</select><input id="obNum" class="pt-input" inputmode="tel" value="' + esc(st.num) + '" placeholder="50 123 4567" autocomplete="tel-national" /></div>';
      if (k === "photo") body = "<h2>" + t("Your photo (optional)", "صورتك (اختياري)") + '</h2><p class="pt-muted">' + t("So Ahmed sees who he's talking to. Move and zoom it to fit the circle.", "عشان أحمد يعرف بيكلم مين. حرّكها وكبّرها لحد ما تظبط في الدايرة.") + '</p><div id="obCrop"></div>';
      if (k === "place") body = "<h2>" + t("Time and money", "الوقت والفلوس") + '</h2><p class="pt-muted">' + t("Lesson times follow your time zone; prices are shown in your currency (you pay in AED).", "مواعيد الدروس بتوقيتك؛ والأسعار بتظهر بعملتك (الدفع بالدرهم).") + '</p><label class="pt-lbl">' + t("Time zone", "المنطقة الزمنية") + '<select id="obTz" class="pt-input"></select></label><p class="pt-fb" id="obNow"></p>' +
        '<label class="pt-lbl">' + t("Show prices in", "اعرض الأسعار بـ") + '<select id="obCur" class="pt-input">' + curOptions(st.cur) + "</select></label>";
      if (k === "cal") body = '<div class="pt-center"><div class="pt-big">🗓️</div></div><h2>' + t("Add lessons to your calendar?", "تضيف الدروس للكالندر بتاعك؟") + '</h2><p class="pt-muted">' + t("Optional. Every lesson appears in your Google Calendar by itself, with a reminder — and moves if the time changes.", "اختياري. كل درس هيظهر في Google Calendar لوحده بتنبيه — ويتحرك لو الميعاد اتغيّر.") + "</p>" +
        '<a class="pt-btn pt-btn--ghost pt-btn--block" target="_blank" rel="noopener" href="' + esc(gcalUrl()) + '" id="obCal">➕ ' + t("Connect Google Calendar", "اربط Google Calendar") + '</a><p class="pt-muted pt-small pt-center">' + t("You can also do it later from Home.", "وممكن تعملها بعدين من الرئيسية.") + "</p>";
      var last = st.step === STEPS.length - 1;
      modal(steps(st.step, STEPS.length) + body + (err ? '<p class="pt-fb pt-fb--warn">' + esc(err) + "</p>" : "") +
        '<div class="pt-modal__acts">' + (st.step ? '<button type="button" class="pt-btn pt-btn--ghost" data-ob="back">' + t("← Back", "→ رجوع") + "</button>" : "<span></span>") +
        '<button type="button" class="pt-btn pt-btn--main" data-ob="next">' + (last ? (k === "cal" && !st.cal ? t("Skip & finish", "تخطّي وخلّص") : t("Finish ✓", "خلّص ✓")) : t("Next →", "التالي ←")) + "</button></div>");
      if (k === "name") $("#obLang").onclick = function () { try { localStorage.setItem("pt-lang", AR ? "en" : "ar"); } catch (e) {} location.reload(); };
      if (k === "photo") { crop = cropper($("#obCrop"), function () {}); }
      if (k === "place") { Meet.fillZoneSelect($("#obTz"), st.tz, [st.tz, z]); var f = function () { $("#obNow").textContent = "🕐 " + t("It's " + clock12(new Date(), $("#obTz").value) + " there now.", "الساعة هناك دلوقتي " + clock12(new Date(), $("#obTz").value) + "."); }; f(); $("#obTz").onchange = f; }
      if (k === "cal") $("#obCal").onclick = function () { st.cal = true; setTimeout(function () { draw(); }, 300); };
      var inp = $("#modalBox input.pt-input"); if (inp) inp.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); next(); } });
      $("#modalBox").onclick = function (e) { var b = e.target.closest("[data-ob]"); if (!b) return; if (b.getAttribute("data-ob") === "back") { st.step--; draw(); } else next(); };
    }
    function next() {
      var k = STEPS[st.step];
      if (k === "name") { st.name = $("#obName").value.trim(); if (st.name.split(/\s+/).length < 2) return draw(t("Please write your first and last name.", "اكتب اسمك الأول والأخير.")); }
      if (k === "email") { st.email = $("#obEmail").value.trim(); if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(st.email)) return draw(t("That email doesn't look right.", "الإيميل ده شكله مش مظبوط.")); }
      if (k === "phone") { st.cc = $("#obCc").value; st.num = $("#obNum").value.replace(/[^\d]/g, "").replace(/^0+/, ""); if (st.num && st.num.length < 6) return draw(t("That number looks too short.", "الرقم ده شكله ناقص.")); if (!p.currency) st.cur = CUR[st.cc] || st.cur; }
      if (k === "photo") { if (crop && crop.has()) st.photo = crop.out(); }   // optional: Next without one skips it
      if (k === "place") { st.tz = $("#obTz").value; st.cur = $("#obCur").value; }
      if (st.step < STEPS.length - 1) { st.step++; return draw(); }
      var code = (CODES.filter(function (c) { return c[0] === st.cc; })[0] || CODES[0])[2];
      api("profile", { name: st.name, email: st.email, phone: st.num ? code + " " + st.num : p.phone, timezone: st.tz, calendar: st.cal, currency: st.cur, photo: st.photo || undefined }).then(function () {
        $("#modal").classList.remove("is-locked"); tz = st.tz; try { localStorage.setItem("pt-tz", tz); } catch (e) {}
        modal(scene("thumbs", [[t("All set! 🎉", "كله جاهز! 🎉"), "sc__big sc__pop"], [t("your page is ready", "صفحتك جاهزة"), "sc__hl"], [t("book your first lesson", "احجز أول درس")]]) + '<div class="pt-center">' + (st.photo ? '<img class="pt-avatar pt-avatar--lg pt-pop" src="' + st.photo + '" alt="" />' : "") + "<h2>" + t("All set, " + esc(first(st.name)) + "!", "كله جاهز يا " + esc(first(st.name)) + "!") + '</h2><p class="pt-muted">' + t("Book your first lesson whenever you like.", "احجز أول درس وقت ما تحب.") + '</p><div class="pt-modal__acts"><button type="button" class="pt-btn pt-btn--ghost" data-close>' + t("Look around", "اتفرّج") + '</button><button type="button" class="pt-btn pt-btn--main" data-close data-book>📅 ' + t("Book a lesson", "احجز درس") + "</button></div></div>");
        load();
      }).catch(function (er) { if (er.data && er.data.photo) { st.step = STEPS.indexOf("photo") >= 0 ? STEPS.indexOf("photo") : st.step; } draw(er.message); });
    }
    draw();
  }
  document.addEventListener("click", function (e) {
    if (!e.target.closest("#meetAhmed")) return;
    modal(X + welcomeVideo(false, "wv--ob") + factsStrip() + "<h2>" + t("Hi, I'm Ahmed 👋", "أهلاً، أنا أحمد 👋") + '</h2><p class="pt-muted">' + t("Computer science teacher — Python, AI and robotics. Book a time that suits you and let's start.", "مدرّس علوم كمبيوتر — بايثون وذكاء اصطناعي وروبوتات. احجز وقت يناسبك ويلا نبدأ.") + '</p><div class="pt-modal__acts"><button type="button" class="pt-btn pt-btn--ghost" data-close>' + t("Done ✓", "تمام ✓") + '</button><button type="button" class="pt-btn pt-btn--main" data-close data-book>📅 ' + t("Book a lesson", "احجز درس") + "</button></div>");
    var v = $("#modalBox video"); if (v && v.muted && !soundOff()) voiceOnce(v); // a direct tap: with sound
  });
  $("#meBtn").addEventListener("click", function () {
    var p = D.profile;
    modal(X + '<div class="pt-center"><div class="pt-avatar pt-avatar--lg" id="meAv"></div><h2>' + esc(p.name || D.name) + "</h2></div>" +
      '<div class="pt-sum"><div><span>' + t("Email", "الإيميل") + '</span><b dir="ltr">' + esc(p.email || "—") + "</b></div><div><span>" + t("Phone", "الموبايل") + '</span><b dir="ltr">' + esc(p.phone || "—") + "</b></div><div><span>" + t("Time zone", "المنطقة الزمنية") + "</span><b>" + esc(zl(tz)) + "</b></div></div>" +
      // 🌗 the look: dark (Floosy) or light, remembered on this device (44)
      '<div class="pt-theme" role="group" aria-label="' + t("Appearance", "الشكل") + '"><span>' + t("Appearance", "الشكل") + '</span><div class="pt-seg pt-seg--theme"><button type="button" data-theme-set="dark"' + (theme() === "dark" ? ' class="is-on" aria-pressed="true"' : ' aria-pressed="false"') + ">🌙 " + t("Dark", "غامق") + '</button><button type="button" data-theme-set="light"' + (theme() === "light" ? ' class="is-on" aria-pressed="true"' : ' aria-pressed="false"') + ">☀️ " + t("Light", "فاتح") + "</button></div></div>" +
      '<div class="pt-modal__acts"><button type="button" class="pt-btn pt-btn--ghost" id="mePhoto">📸 ' + t("Change photo", "غيّر الصورة") + '</button><button type="button" class="pt-btn pt-btn--ghost" id="meTz">' + t("Change time zone", "غيّر المنطقة الزمنية") + '</button><button type="button" class="pt-btn pt-btn--main" id="meEdit">' + t("Edit my details", "عدّل بياناتي") + "</button></div>");
    avatar($("#meAv"));
    $$("[data-theme-set]", $("#modalBox")).forEach(function (b) { b.onclick = function () {
      setTheme(b.getAttribute("data-theme-set"));
      $$("[data-theme-set]", $("#modalBox")).forEach(function (x) { var on = x === b; x.classList.toggle("is-on", on); x.setAttribute("aria-pressed", on ? "true" : "false"); });
    }; });
    $("#meEdit").onclick = function () { shut(); onboarding(); };
    $("#mePhoto").onclick = function () { shut(); onboarding(["photo"]); };
    $("#meTz").onclick = function () { shut(); tzPicker(); };
    // owner, 2026-12-21: their own password, and a way out on a shared device
    $("#modalBox").insertAdjacentHTML("beforeend", '<div class="pt-me__more"><button type="button" class="pt-link" id="mePass">🔑 ' + t("Change password", "غيّر الباسورد") + '</button><button type="button" class="pt-link pt-red" id="meOut">🚪 ' + t("Log out", "اخرج") + "</button></div>");
    $("#meOut").onclick = function () {
      if (!confirm(t("Log out of your page on this device?", "تخرج من صفحتك على الجهاز ده؟"))) return;
      api("auth_logout", {}).then(function () { location.reload(); }).catch(function (er) { toast(er.message, true); });
    };
    $("#mePass").onclick = function () {
      modal(X + "<h2>🔑 " + t("Change password", "غيّر الباسورد") + '</h2><label class="pt-lbl">' + t("Current password", "الباسورد الحالي") + '<input id="cpOld" class="pt-input" type="password" autocomplete="current-password" /></label>' +
        '<label class="pt-lbl">' + t("New password (8+ characters)", "باسورد جديد (8 حروف أو أكتر)") + '<input id="cpNew" class="pt-input" type="password" autocomplete="new-password" minlength="8" /></label>' +
        '<div class="pt-modal__acts"><button type="button" class="pt-btn pt-btn--ghost" data-close>' + t("Cancel", "إلغاء") + '</button><button type="button" class="pt-btn pt-btn--main" id="cpGo">' + t("Save", "احفظ") + "</button></div>");
      $("#cpGo").onclick = function () {
        var b = this; b.disabled = true;
        api("auth_change", { old: $("#cpOld").value, password: $("#cpNew").value }).then(function (r) {
          // the calendar address changes with the password: show the new one, and say the old one stops
          if (r && r.calendar_url) { D.calendar_url = r.calendar_url; renderCalCard(); }
          shut(); toast(t("Password changed ✓ — if your calendar shows your lessons, add it again from Home (the old link stops).", "الباسورد اتغيّر ✓ — لو الكالندر بتاعك بيعرض دروسك، ضيفه تاني من الرئيسية (اللينك القديم وقف)."));
        })
          .catch(function (er) { toast(er.message, true); b.disabled = false; });
      };
    };
  });

  /* ---------------- chat ---------------- */
  var msgs = [], lastId = 0, seenId = 0, poll = null, sending = false;
  function badge(n) { [$("#navBadge"), $("#barBadge")].forEach(function (b) { b.hidden = !n; b.textContent = n > 9 ? "9+" : n; }); document.title = (n ? "(" + n + ") " : "") + t("Your lessons", "دروسك"); }
  function chatOpen() {
    chatFetch(false);
    clearInterval(poll); poll = setInterval(function () { if (!document.hidden) chatFetch(false); }, 3500);
    $("#notifBtn").hidden = !(pushable() && !pushOn);
    if (window.innerWidth > 700) setTimeout(function () { $("#chatText").focus(); }, 50);
  }
  function chatStop() { clearInterval(poll); poll = null; }
  function chatFetch(peek) {
    return api("chat&after=" + lastId + (peek ? "&peek=1" : "")).then(function (d) {
      // two checks can cross in flight: only what is newer than what is already shown is added
      var fresh = (d.messages || []).filter(function (m) { return m.id > lastId; });
      if (fresh.length) { msgs = msgs.concat(fresh); lastId = fresh[fresh.length - 1].id; }
      if (d.seen !== seenId || fresh.length) { seenId = d.seen; if (tab === "messages") drawChat(fresh.length > 0); }
      badge(peek ? d.unread : 0);
    }).catch(function () {});
  }
  setInterval(function () { if (D && tab !== "messages" && !document.hidden) chatFetch(true); }, 20000);
  function dayLabel(iso) { var d = new Date(iso), n = new Date(); var k = function (x) { return x.toDateString(); }; if (k(d) === k(n)) return t("Today", "النهارده"); if (k(d) === k(new Date(n.getTime() - 864e5))) return t("Yesterday", "امبارح"); return d.toLocaleDateString(LOC, { weekday: "long", day: "numeric", month: "short" }); }
  function fileUrl(m) { return base + "&do=file&id=" + m.id; }
  function bubbleFile(m) {
    var f = m.file; if (!f) return "";
    if (f.gone) return '<div class="chat__file chat__file--gone">🗑️ ' + esc(f.name) + "<small>" + t("deleted after 30 days", "اتمسح بعد 30 يوم") + "</small></div>";
    if (/^image\//.test(f.type)) return '<a class="chat__img" href="' + esc(fileUrl(m)) + '" target="_blank" rel="noopener"><img src="' + esc(fileUrl(m)) + '" alt="' + esc(f.name) + '" loading="lazy" /></a>';
    if (/^audio\//.test(f.type)) return '<audio class="chat__audio" controls preload="none" src="' + esc(fileUrl(m)) + '"></audio>';
    var k = window.Files ? Files.kind(f.name) : { glyph: "📄" };
    return '<a class="chat__file" href="' + esc(fileUrl(m)) + '" target="_blank" rel="noopener"><span>' + (k.glyph || "📄") + "</span><b>" + esc(f.name) + "</b><small>" + (f.size && window.Files ? Files.size(f.size) : "") + "</small></a>";
  }
  function linkify(s) { return esc(s).replace(/https?:\/\/[^\s<]+/g, function (u) { return '<a href="' + u + '" target="_blank" rel="noopener">' + u + "</a>"; }).replace(/\n/g, "<br>"); }
  function tm(iso) { return new Date(iso).toLocaleTimeString(LOC, { hour: "numeric", minute: "2-digit" }); }
  function drawChat(scroll) {
    var body = $("#chatBody"), near = body.scrollHeight - body.scrollTop - body.clientHeight < 120, last = "", prev = "";
    var html = msgs.map(function (m) {
      var d = dayLabel(m.at), sep = d !== last ? '<div class="chat__day"><span>' + d + "</span></div>" : ""; last = d;
      if (m.kind === "system") return sep + '<div class="chat__sys" dir="auto">' + linkify(m.body || "") + "<small>" + tm(m.at) + "</small></div>";
      var mine = m.sender === "client";
      var firstOfRun = !mine && (prev !== "admin" || sep); prev = m.sender;
      if (!mine) return sep + '<div class="chat__row' + (firstOfRun ? " is-first" : "") + '"><span class="chat__pic">' + (firstOfRun ? '<img src="/assets/ahmed-logo-192.png" alt="Ahmed" />' : "") + "</span>" +
        '<div class="chat__msg is-them">' + bubbleFile(m) + (m.body ? '<div class="chat__txt" dir="auto">' + linkify(m.body) + "</div>" : "") +
        '<div class="chat__meta">' + tm(m.at) + "</div></div></div>";
      return sep + '<div class="chat__msg ' + (mine ? "is-me" : "is-them") + (m.pending ? " is-pending" : "") + '">' + bubbleFile(m) + (m.body ? '<div class="chat__txt" dir="auto">' + linkify(m.body) + "</div>" : "") +
        '<div class="chat__meta">' + tm(m.at) + (mine ? ' <i class="chat__tick' + (m.id <= seenId ? " is-read" : "") + '">' + (m.pending ? "🕓" : "✓✓") + "</i>" : "") + "</div></div>";
    }).join("");
    body.innerHTML = '<div class="chat__empty"' + (msgs.length ? " hidden" : "") + ">" + t("Say hi 👋 — questions, homework, files: everything goes here.", "قول أهلاً 👋 — أسئلة، واجبات، ملفات: كله هنا.") + "</div>" + html;
    if (scroll || near) body.scrollTop = body.scrollHeight;
  }
  var ta = $("#chatText");
  ta.addEventListener("input", function () { ta.style.height = "auto"; ta.style.height = Math.min(140, ta.scrollHeight) + "px"; });
  ta.addEventListener("keydown", function (e) { if (e.key === "Enter" && !e.shiftKey && window.innerWidth > 700) { e.preventDefault(); $("#chatForm").requestSubmit(); } });
  $("#chatForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var text = ta.value.trim(); if (!text || sending) return;
    sending = true; ta.value = ""; ta.style.height = "auto";
    var tmp = { id: 1e12, sender: "client", kind: "text", body: text, at: new Date().toISOString(), pending: true };
    msgs.push(tmp); drawChat(true);
    api("chat", { text: text }).then(function () { msgs = msgs.filter(function (m) { return m !== tmp; }); return chatFetch(false); })
      .catch(function (er) { msgs = msgs.filter(function (m) { return m !== tmp; }); ta.value = text; drawChat(); toast(er.message, true); })
      .then(function () { sending = false; });
    track("chat_send");
  });
  $("#notifBtn").addEventListener("click", function () { var b = this; pushStart().then(function () { b.hidden = true; toast("🔔 " + t("Notifications are on — even with this page closed.", "التنبيهات اشتغلت — حتى والصفحة مقفولة.")); }).catch(function (er) { toast(er.message, true); }); });

  function randomId() { var a = new Uint8Array(16); crypto.getRandomValues(a); return Array.prototype.map.call(a, function (x) { return ("0" + x.toString(16)).slice(-2); }).join(""); }
  function b64(blob) { return new Promise(function (ok, no) { var r = new FileReader(); r.onload = function () { ok(String(r.result).split(",")[1]); }; r.onerror = no; r.readAsDataURL(blob); }); }
  function sendFile(file, name) {
    name = name || file.name;
    if (file.size > 20 * 1024 * 1024) return toast(t("Files up to 20 MB", "الملفات لحد 20 ميجا"), true);
    var tmp = { id: 1e12, sender: "client", kind: "text", body: "📎 " + name + " — " + t("uploading…", "بيترفع…"), at: new Date().toISOString(), pending: true };
    msgs.push(tmp); drawChat(true);
    var done = function () { msgs = msgs.filter(function (m) { return m !== tmp; }); };
    var id = randomId(), CH = 2.4 * 1024 * 1024, n = Math.ceil(file.size / CH) || 1, i = 0;
    var next = function () {
      if (i >= n) return api("chat", { upload_id: id, file_name: name });
      var k = i++;
      tmp.body = "📎 " + name + " — " + Math.round((k / n) * 100) + "%"; drawChat();
      return b64(file.slice(k * CH, (k + 1) * CH)).then(function (data) { return api("chunk", { upload_id: id, index: k, data_base64: data }); }).then(next);
    };
    next().then(function () { done(); return chatFetch(false); }).catch(function (er) { done(); drawChat(); toast(er.message, true); });
  }
  $("#chatFile").addEventListener("change", function () { var f = this.files && this.files[0]; this.value = ""; if (f) sendFile(f); });
  var chatEl = $(".chat");
  ["dragenter", "dragover"].forEach(function (x) { chatEl.addEventListener(x, function (e) { e.preventDefault(); $("#chatDrop").hidden = false; }); });
  ["dragleave", "drop"].forEach(function (x) { chatEl.addEventListener(x, function (e) { e.preventDefault(); if (x === "drop" || e.target === $("#chatDrop")) $("#chatDrop").hidden = true; }); });
  chatEl.addEventListener("drop", function (e) { var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if (f) sendFile(f); });
  var rec = null, chunks = [], recT = 0;
  $("#micBtn").addEventListener("click", function () {
    var btn = this;
    if (rec) { rec.stop(); return; }
    if (!navigator.mediaDevices || !window.MediaRecorder) return toast(t("Voice notes aren't supported on this browser", "الرسايل الصوتية مش مدعومة في المتصفح ده"), true);
    navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
      var type = MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : MediaRecorder.isTypeSupported("audio/mp4") ? "audio/mp4" : "";
      rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined); chunks = []; recT = Date.now();
      btn.classList.add("is-rec"); btn.textContent = "⏹"; toast("🎙 " + t("Recording… tap ⏹ to send", "بيسجّل… دوس ⏹ عشان تبعت"));
      rec.ondataavailable = function (e) { if (e.data.size) chunks.push(e.data); };
      rec.onstop = function () {
        stream.getTracks().forEach(function (x) { x.stop(); });
        btn.classList.remove("is-rec"); btn.textContent = "🎤";
        var ty = rec.mimeType || type || "audio/webm"; rec = null;
        if (Date.now() - recT < 800) return;
        sendFile(new Blob(chunks, { type: ty }), "voice-" + new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-") + (/mp4/.test(ty) ? ".m4a" : ".webm"));
      };
      rec.start();
    }).catch(function () { toast(t("Allow the microphone to record a voice note", "اسمح للمايك عشان تسجّل رسالة صوتية"), true); });
  });

  /* ---------------- buy hours (Ziina): price + VAT, promo codes, the expiry policy confirmed first ---------------- */
  /* prices in the client's currency, AED beside it (that's what Ziina charges) */
  function myCur() { var c = (D.profile && D.profile.currency) || "AED"; return D.fx && D.fx.rates && D.fx.rates[c] ? c : "AED"; }
  function conv(aed) { var c = myCur(), r = (D.fx && D.fx.rates && D.fx.rates[c]) || 1; var v = aed * r; return v >= 100 ? Math.round(v) : Math.round(v * 100) / 100; }
  function price(aed, big) { var c = myCur(); if (c === "AED") return money(aed, "AED"); return (big ? "≈ " : "≈ ") + Number(conv(aed)).toLocaleString("en-US") + " " + c + ' <small class="pt-aed">(' + money(aed, "AED") + ")</small>"; }
  function vatRate() { return Number((D.portal && D.portal.vat) || 0); }
  function quoteOf(list, off) { var sub = Math.max(0, Math.round((list - off) * 100) / 100), v = Math.round(sub * vatRate()) / 100; return { list: list, discount: off, subtotal: sub, vat: v, vat_rate: vatRate(), total: Math.round((sub + v) * 100) / 100 }; }
  function renderPacks() {
    var packs = D.packs || [], el = $("#packs");
    var code = sessionStorage.getItem("pt-code");
    var sw = $("#curSwitch");
    if (!sw) { sw = document.createElement("label"); sw.id = "curSwitch"; sw.className = "pt-cur"; $("#packs").parentNode.insertBefore(sw, $("#packs")); }
    sw.innerHTML = "💱 " + t("Show prices in", "اعرض الأسعار بـ") + ' <select id="curSel">' + curOptions(myCur()) + "</select>" + (myCur() !== "AED" ? '<small class="pt-muted">' + t("approximate · you pay in AED", "تقريبي · الدفع بالدرهم") + "</small>" : "");
    $("#curSel").onchange = function () { var c = this.value; D.profile.currency = c; renderPacks(); api("currency", { currency: c }).catch(function () {}); };
    $("#buyNote").textContent = (code ? "🏷 " + t("Code " + code + " will be applied · ", "الكود " + code + " هيتطبق · ") : "") + (D.portal && D.portal.pay ? (D.portal.pay_test ? "🧪 " + t("Test mode — no money moves", "وضع تجربة — مفيش فلوس بتتحرك") : "🔒 " + t("Secure payment with Ziina · card, Apple Pay, Google Pay", "دفع آمن بـ Ziina · كارت، Apple Pay، Google Pay")) : "");
    var payOn = !!(D.portal && D.portal.pay), per1 = function (p) { return p.price / p.hours; };
    if (!payOn) $("#buyNote").textContent = t("Online payment isn't on yet — ask Ahmed and he'll add your hours.", "الدفع أونلاين مش شغال لسه — اطلب من أحمد وهو يضيفلك الساعات.");
    if (!packs.length) { el.innerHTML = '<div class="pt-card pt-empty"><div class="pt-big">💬</div><h3>' + t("Packages are coming soon", "الباقات جاية قريب") + '</h3><p class="pt-muted">' + t("Message Ahmed to top up your hours.", "ابعت لأحمد عشان تشحن ساعات.") + '</p><a class="pt-btn pt-btn--main" href="#messages" data-tab="messages">' + t("Message Ahmed", "ابعت لأحمد") + "</a></div>"; }
    else {
      var minPer = Math.min.apply(null, packs.map(per1)), maxPer = Math.max.apply(null, packs.map(per1)), win = (D.portal && D.portal.cancel_hours) || 24;
      /* each card says two numbers (30): the price and the price per hour, in the client's currency; the rest
         (VAT, what is charged in AED, how long it's valid) sits behind "Details" */
      el.innerHTML = packs.map(function (p) {
        var per = per1(p), save = maxPer > per ? Math.round((1 - per / maxPer) * 100) : 0, q = quoteOf(p.price, 0), aed = myCur() === "AED";
        var bigPrice = aed ? Number(p.price).toLocaleString("en-US") + " " + esc(p.currency || "AED") : "≈ " + Number(conv(p.price)).toLocaleString("en-US") + " " + myCur();
        var perHour = (aed ? (Math.round(per * 10) / 10).toLocaleString("en-US") + " " + esc(p.currency || "AED") : "≈ " + Number(conv(per)).toLocaleString("en-US") + " " + myCur()) + t(" / hour", " / الساعة");
        var title = p.title || t(fmtH(p.hours) + " package", "باقة " + hrs(p.hours));
        var months = AR ? (p.months === 1 ? "شهر" : p.months === 2 ? "شهرين" : p.months <= 10 ? p.months + " شهور" : p.months + " شهر") : p.months + " month" + (p.months === 1 ? "" : "s");
        return '<div class="pack' + (p.popular ? " pack--pop" : "") + '">' + (p.popular ? '<span class="pack__flag">⭐ ' + t("Most popular", "الأكثر طلباً") + "</span>" : per === minPer && packs.length > 1 ? '<span class="pack__flag pack__flag--best">' + t("Best value", "أوفر") + "</span>" : "") +
          "<h3>" + esc(title) + (p.title ? ' <small class="pack__h">' + esc(fmtH(p.hours)) + "</small>" : "") + "</h3>" +
          '<div class="pack__price">' + bigPrice + "</div>" +
          '<div class="pack__per">' + perHour + (save ? ' <b class="pack__save">' + t("save " + save + "%", "وفّر " + save + "%") + "</b>" : "") + "</div>" +
          (p.blurb ? '<p class="pack__blurb" dir="auto">' + esc(p.blurb) + "</p>" : "") +
          '<details class="pack__more"><summary>' + t("Details", "التفاصيل") + "</summary><ul>" +
            "<li>" + t("Hours", "الساعات") + " <b>" + fmtH(p.hours) + "</b></li>" +
            (aed ? "" : "<li>" + t("Charged in AED", "الدفع بالدرهم") + " <b>" + money(p.price, "AED") + "</b></li>") +
            (vatRate() ? "<li>" + t("VAT", "ضريبة القيمة المضافة") + " (" + vatRate() + "%) <b>+" + money(q.vat, p.currency) + "</b></li><li>" + t("Total with VAT", "الإجمالي بالضريبة") + " <b>" + money(q.total, p.currency) + (aed ? "" : ' <small class="pt-aed">≈ ' + Number(conv(q.total)).toLocaleString("en-US") + " " + myCur() + "</small>") + "</b></li>" : "") +
            "<li>" + t("Valid for", "صالحة لمدة") + " <b>" + months + "</b></li>" +
            "<li>" + t("Unused hours expire · free cancel up to " + win + "h before a lesson", "اللي متستخدمش بينتهي · إلغاء مجاني لحد " + hrs(win) + " قبل الدرس") + "</li></ul></details>" +
          (payOn ? '<button type="button" class="pt-btn ' + (p.popular ? "pt-btn--main" : "pt-btn--dark") + ' pt-btn--block" data-pay="' + p.id + '">' + t("Buy now", "اشتري دلوقتي") + "</button>"
            // no online payment (no Ziina): ask Ahmed in the chat, the message already written (30)
            : '<button type="button" class="pt-btn ' + (p.popular ? "pt-btn--main" : "pt-btn--dark") + ' pt-btn--block" data-ask="' + p.id + '">💬 ' + t("Ask Ahmed to buy", "اطلب من أحمد") + "</button>") +
          (D.portal && D.portal.test_buy && payOn ? '<button type="button" class="pt-btn pt-btn--test pt-btn--block" data-pay="' + p.id + '" data-test>🧪 ' + t("Test buy (no money)", "شراء تجريبي (من غير فلوس)") + "</button>" : "") + "</div>";
      }).join("");
    }
    // only finished payments: a Ziina page opened and left is not a payment (owner, 2026-12-02)
    var hist = (D.payments || []).filter(function (p) { return p.status === "completed"; });
    $("#payHist").hidden = !hist.length;
    $("#payHist").innerHTML = '<div class="pt-card__head"><h3>' + t("Your payments", "مدفوعاتك") + "</h3></div>" + hist.map(function (p) {
      var ok = p.status === "completed";
      return '<div class="pt-past__row"><div class="pt-past__t"><b>' + (p.is_test ? "🧪 " : "") + fmtH(p.hours) + " · " + money(p.amount, p.currency) + "</b><small>" + fmtDate(p.paid_at || p.created_at) + (ok && p.expires_on ? " · " + t("valid until ", "صالحة لحد ") + fmtDate(p.expires_on) : "") + "</small></div>" +
        (ok ? '<button type="button" class="pt-btn pt-btn--ghost pt-btn--sm" data-inv="' + p.id + '">🧾 ' + t("Invoice", "الفاتورة") + "</button>" : '<span class="pt-tag pt-tag--wait">' + (p.status === "failed" ? t("Failed", "فشل") : t("Not finished", "مخلصش")) + "</span>") + "</div>";
    }).join("");
  }
  /* 💬 "Ask Ahmed to buy": opens Messages with the request already written — they only press send */
  document.addEventListener("click", function (e) {
    var ab = e.target.closest("[data-ask]"); if (!ab || !D) return;
    var p = (D.packs || []).filter(function (x) { return x.id === Number(ab.getAttribute("data-ask")); })[0]; if (!p) return;
    var name = p.title || t(fmtH(p.hours) + " package", "باقة " + hrs(p.hours));
    history.replaceState(null, "", "#messages"); go("messages");
    var ta2 = $("#chatText"); ta2.value = t("Hi Ahmed, I'd like to buy the “" + name + "” package (" + fmtH(p.hours) + "). How do I pay?", "أهلاً يا أحمد، عايز أشتري باقة «" + name + "» (" + hrs(p.hours) + "). أدفع إزاي؟");
    ta2.dispatchEvent(new Event("input")); setTimeout(function () { ta2.focus(); }, 60);
  });
  document.addEventListener("click", function (e) {
    var iv = e.target.closest("[data-inv]");
    if (iv) {
      iv.disabled = true;
      api("invoice&id=" + iv.getAttribute("data-inv")).then(function (r) { Invoice.open(r.invoice, { ar: AR }); }).catch(function (er) { toast(er.message, true); }).then(function () { iv.disabled = false; });
      return;
    }
    var b = e.target.closest("[data-pay]"); if (!b) return;
    var p = (D.packs || []).filter(function (x) { return x.id === Number(b.getAttribute("data-pay")); })[0]; if (!p) return;
    var test = b.hasAttribute("data-test");
    track("pay_click", { pack: p.id, test: test });
    var promo = null, saved = sessionStorage.getItem("pt-code") || "", agree = false;
    var until = (function () { var d = new Date(); d.setMonth(d.getMonth() + p.months); return d.toLocaleDateString(LOC, { day: "numeric", month: "long", year: "numeric" }); })();
    var win = (D.portal && D.portal.cancel_hours) || 24;
    function drawPay(err) {
      var q = promo ? promo.quote : quoteOf(p.price, 0);
      modal(X + scene("think", [[t(fmtH(p.hours) + " for you", hrs(p.hours) + " ليك"), "sc__big"], [t("valid until " + until, "صالحة لحد " + until), "sc__hl"], [t("unused hours expire", "اللي متستخدمش بينتهي")]], "sc--banner") + "<h2>" + (test ? "🧪 " : "") + t("Buy " + fmtH(p.hours), "اشتري " + hrs(p.hours)) + "</h2>" + (test ? '<p class="pt-fb pt-fb--warn">🧪 ' + t("Test purchase: it acts paid and confirmed straight away — no Ziina page, no money. The hours are added and marked TEST.", "شراء تجريبي: بيتأكد على طول كأنه اتدفع — من غير صفحة Ziina ومن غير فلوس. الساعات بتتضاف ومتعلّم عليها تجربة.") + "</p>" : "") + '<div class="pt-sum">' +
        "<div><span>" + t("Package", "الباقة") + "</span><b>" + esc(p.title || hrs(p.hours)) + "</b></div>" +
        "<div><span>" + t("Price", "السعر") + "</span><b>" + money(q.list, p.currency) + "</b></div>" +
        (q.discount > 0 ? '<div class="pt-sum__off"><span>🏷 ' + esc(promo.code) + " (" + (promo.kind === "percent" ? promo.value + "%" : money(promo.value, p.currency)) + ")</span><b>−" + money(q.discount, p.currency) + "</b></div>" : "") +
        (q.vat_rate ? "<div><span>" + t("VAT", "ضريبة القيمة المضافة") + " (" + q.vat_rate + "%)</span><b>+" + money(q.vat, p.currency) + "</b></div>" : "") +
        "<div><span>" + t("You pay", "هتدفع") + '</span><b class="pt-sum__total">' + (q.total > 0 ? money(q.total, p.currency) + (myCur() !== "AED" ? '<br><small class="pt-aed">≈ ' + Number(conv(q.total)).toLocaleString("en-US") + " " + myCur() + "</small>" : "") : t("Free 🎉", "مجاناً 🎉")) + "</b></div></div>" +
        (promo ? '<p class="pt-fb pt-fb--ok">✅ ' + t("Code applied — you save " + money(q.discount, p.currency), "الكود اتطبق — وفّرت " + money(q.discount, p.currency)) + ' <button type="button" class="pt-link" id="promoX">' + t("remove", "شيله") + "</button></p>"
          : '<details class="pt-promo"' + (err || saved ? " open" : "") + "><summary>🏷 " + t("Have a promo code?", "معاك كود خصم؟") + '</summary><div class="pt-promo__row"><input id="promoIn" class="pt-input" dir="ltr" placeholder="CODE" autocapitalize="characters" value="' + esc(saved) + '" /><button type="button" class="pt-btn pt-btn--dark" id="promoGo">' + t("Apply", "طبّق") + "</button></div>" + (err ? '<p class="pt-fb pt-fb--warn">' + esc(err) + "</p>" : "") + "</details>") +
        // the policy, confirmed before anything is paid (owner, 2026-12-02)
        '<label class="pt-policy' + (agree ? " is-ok" : "") + '"><input type="checkbox" id="payAgree"' + (agree ? " checked" : "") + " /><span>" +
        t("I understand these <b>" + fmtH(p.hours) + "</b> are valid until <b>" + until + "</b>. Hours I don't use by then <b>expire and are not refunded</b>. Lessons can be cancelled for free up to " + win + "h before.",
          "فاهم إن الباقة دي (<b>" + hrs(p.hours) + "</b>) صالحة لحد <b>" + until + "</b>. الساعات اللي مستخدمهاش لحد التاريخ ده <b>بتنتهي ومش بترجع فلوسها</b>. ممكن ألغي الدرس مجاناً لحد " + hrs(win) + " قبله.") + "</span></label>" +
        '<div class="pt-modal__acts"><button type="button" class="pt-btn pt-btn--ghost" data-close>' + t("Cancel", "إلغاء") + '</button><button type="button" class="pt-btn pt-btn--main" id="payGo"' + (agree ? "" : " disabled") + ">" + (q.total > 0 ? "💳 " + t("Pay ", "ادفع ") + money(q.total, p.currency) : "🎁 " + t("Get my hours", "خد ساعاتك")) + "</button></div>" +
        (q.total > 0 ? '<p class="pt-muted pt-small pt-center">🔒 ' + t("You'll pay on Ziina's secure page and come straight back here.", "هتدفع على صفحة Ziina الآمنة وترجع هنا على طول.") + "</p>" : ""));
      $("#payAgree").onchange = function () { agree = this.checked; drawPay(); };
      var inp = $("#promoIn");
      if (inp) inp.addEventListener("keydown", function (ev) { if (ev.key === "Enter") { ev.preventDefault(); $("#promoGo").click(); } });
      if ($("#promoGo")) $("#promoGo").onclick = function () {
        var c = $("#promoIn").value.trim(); if (!c) return;
        this.disabled = true;
        api("promo", { pack_id: p.id, code: c }).then(function (r) { promo = r; sessionStorage.setItem("pt-code", r.code); drawPay(); })
          .catch(function (er) { saved = c; drawPay(er.message); });
      };
      if ($("#promoX")) $("#promoX").onclick = function () { promo = null; saved = ""; sessionStorage.removeItem("pt-code"); drawPay(); };
      $("#payGo").onclick = function () {
        if (!agree) return;
        var g = this; g.disabled = true; g.textContent = test ? t("Confirming…", "بيأكّد…") : q.total > 0 ? t("Opening Ziina…", "بيفتح Ziina…") : t("Adding…", "بيضيف…");
        api("pay", { pack_id: p.id, code: promo ? promo.code : "", agree: true, test: test }).then(function (r) {
          sessionStorage.removeItem("pt-code");
          if (r.test) {
            (window.Motion && Motion.burst(null, 44)), modal(scene("done", [[t("Paid! 🎉", "اتدفع! 🎉"), "sc__big sc__pop"], [t(fmtH(r.hours) + " added", "اتضافت " + hrs(r.hours)), "sc__hl"], [t("test · no money", "تجربة · من غير فلوس")]]) + '<div class="pt-center"><h2>' + t("Test payment confirmed", "الدفع التجريبي اتأكد") + '</h2><p class="pt-muted">' + t(fmtH(r.hours) + " added · " + money(r.total, r.currency) + " (no money moved). This is exactly what a client sees after paying.", "اتضافت " + hrs(r.hours) + " · " + money(r.total, r.currency) + " (من غير فلوس). ده بالظبط اللي العميل بيشوفه بعد ما يدفع.") + '</p><div class="pt-modal__acts"><button type="button" class="pt-btn pt-btn--ghost" data-inv="' + r.payment_id + '">🧾 ' + t("See the invoice", "شوف الفاتورة") + '</button><button type="button" class="pt-btn pt-btn--main" data-close data-book>📅 ' + t("Book a lesson", "احجز درس") + "</button></div></div>");
            return load();
          }
          if (r.free) {
            modal(scene("done", [[t(fmtH(r.hours) + " added! 🎁", "اتضافلك " + hrs(r.hours) + "! 🎁"), "sc__big sc__pop"], [t("your code covered it", "الكود غطّى كل حاجة"), "sc__hl"]]) + '<div class="pt-center"><h2>' + t(fmtH(r.hours) + " added!", "اتضافلك " + hrs(r.hours) + "!") + '</h2><p class="pt-muted">' + t("Your code covered it all. Time to book!", "الكود غطّى كل حاجة. يلا احجز!") + '</p><div class="pt-modal__acts"><button type="button" class="pt-btn pt-btn--ghost" data-close>' + t("Done ✓", "تمام ✓") + '</button>' + (r.payment_id ? '<button type="button" class="pt-btn pt-btn--ghost" data-inv="' + r.payment_id + '">🧾 ' + t("See invoice", "شوف الفاتورة") + "</button>" : "") + '<button type="button" class="pt-btn pt-btn--main" data-close data-book>📅 ' + t("Book a lesson", "احجز درس") + "</button></div></div>");
            return load();
          }
          location.href = r.url;
        }).catch(function (er) { toast(er.message, true); g.disabled = false; g.textContent = t("Try again", "جرّب تاني"); });
      };
    }
    drawPay();
    if (saved) { var gb = $("#promoGo"); if (gb) gb.click(); }
  });
  /* after a payment comes back from Ziina the invoice prints by itself, with the printer sound, then "Download PDF" or "Skip" */
  function autoInvoice(id) {
    if (!id || !window.Invoice) return;
    setTimeout(function () {
      api("invoice&id=" + id).then(function (r) { Invoice.open(r.invoice, { ar: AR, ask: true }); }).catch(function () {});
    }, 700);
  }
  function afterPay() {
    var q = new URLSearchParams(location.search), id = q.get("paid"), bad = q.get("pay");
    if (q.get("code")) { sessionStorage.setItem("pt-code", q.get("code").toUpperCase()); history.replaceState(null, "", location.pathname + "#buy"); setTimeout(function () { go("buy", true); toast("🏷 " + t("Code " + q.get("code").toUpperCase() + " is ready — pick a package", "الكود " + q.get("code").toUpperCase() + " جاهز — اختار باقة")); }, 50); }
    if (bad) { toast(bad === "cancelled" ? t("Payment cancelled — nothing was charged.", "الدفع اتلغى — مفيش فلوس اتخصمت.") : t("The payment didn't go through. Try again or message Ahmed.", "الدفع منجحش. جرّب تاني أو ابعت لأحمد."), bad !== "cancelled"); history.replaceState(null, "", location.pathname + "#buy"); go("buy", true); return; }
    if (!id) return;
    history.replaceState(null, "", location.pathname);
    modal('<div class="pt-center"><div class="pt-spin"></div><h2>' + t("Checking your payment…", "بنتأكد من الدفع…") + "</h2></div>");
    var tries = 0;
    (function check() {
      api("paid", { intent: id }).then(function (r) {
        if (r.status === "completed") {
          (window.Motion && Motion.burst(null, 44)), modal(scene("done", [[t("Paid! 🎉", "اتدفع! 🎉"), "sc__big sc__pop"], [t(fmtH(r.hours) + " added", "اتضافت " + hrs(r.hours)), "sc__hl"], [t("time to book", "يلا احجز")]]) + '<div class="pt-center"><h2>' + t("Payment received!", "الدفع وصل!") + '</h2><p class="pt-muted">' + t(fmtH(r.hours) + " were added to your balance. Your invoice is under Buy hours.", "اتضافلك " + hrs(r.hours) + " في رصيدك. الفاتورة موجودة في «اشتري ساعات».") + '</p><div class="pt-modal__acts"><button type="button" class="pt-btn pt-btn--ghost" data-close>' + t("Done ✓", "تمام ✓") + '</button>' + (r.payment_id ? '<button type="button" class="pt-btn pt-btn--ghost" data-inv="' + r.payment_id + '">🧾 ' + t("See invoice", "شوف الفاتورة") + "</button>" : "") + '<button type="button" class="pt-btn pt-btn--main" data-close data-book>📅 ' + t("Book a lesson", "احجز درس") + "</button></div></div>");
          load();
          autoInvoice(r.payment_id);   // 56: the invoice opens by itself after paying ("Download PDF" or "Skip")
        } else if (++tries < 8) setTimeout(check, 2500);
        else modal('<div class="pt-center"><div class="pt-big">⏳</div><h2>' + t("Still processing", "لسه بيتعالج") + '</h2><p class="pt-muted">' + t("Ziina hasn't confirmed it yet. Your hours will appear as soon as it does — no need to pay again.", "Ziina لسه مأكّدش. ساعاتك هتظهر أول ما يأكّد — متدفعش تاني.") + '</p><div class="pt-modal__acts"><button type="button" class="pt-btn pt-btn--main" data-close>' + t("OK", "تمام") + "</button></div></div>");
      }).catch(function (er) { modal('<div class="pt-center"><h2>' + t("Couldn't check the payment", "مقدرناش نتأكد من الدفع") + '</h2><p class="pt-muted">' + esc(er.message) + '</p><div class="pt-modal__acts"><button type="button" class="pt-btn pt-btn--main" data-close>' + t("OK", "تمام") + "</button></div></div>"); });
    })();
  }

  /* ---------------- progress (the old overview: tiles, chart, tables) ---------------- */
  var chartFrom = null, chartTo = null;
  function renderChart() {
    if (!D || $('[data-panel="progress"]').hidden) return;
    $("#chartDetail").hidden = true;
    window.renderBalanceChart($("#chart"), $("#chartTip"), D.timeline, { from: chartFrom, to: chartTo });
  }
  window.chartRangeControls($("#chartFilter"), function (f, x) { chartFrom = f; chartTo = x; renderChart(); });
  function renderProgress() {
    var tt = D.totals;
    $("#tiles").innerHTML = [
      { label: t("Available now", "المتاح دلوقتي"), value: fmtH(tt.available), cls: "tile--accent", sub: tt.nextExpiry ? t(fmtH(tt.nextExpiry.hours) + " expire " + fmtDate(tt.nextExpiry.date), hrs(tt.nextExpiry.hours) + " بتنتهي " + fmtDate(tt.nextExpiry.date)) : "" },
      { label: t("Purchased", "اتشترت"), value: fmtH(tt.purchased) }, { label: t("Used", "اتستخدمت"), value: fmtH(tt.used), sub: plural((D.sessions || []).length, "session", "sessions", ["جلسة", "جلستين", "جلسات", "جلسة"]) },
      { label: t("Expired", "انتهت"), value: fmtH(tt.expired), cls: tt.expired > 0 ? "tile--warn" : "" },
    ].map(function (x) { return '<div class="tile ' + (x.cls || "") + '"><div class="tile__label">' + x.label + '</div><div class="tile__value">' + x.value + "</div>" + (x.sub ? '<div class="tile__sub">' + esc(x.sub) + "</div>" : "") + "</div>"; }).join("");
    var today = new Date().toISOString().slice(0, 10);
    $("#packagesTable tbody").innerHTML = (D.packages || []).map(function (p) {
      return "<tr><td>" + fmtDate(p.purchased_at) + '</td><td class="num"><strong>' + fmtH(p.hours) + '</strong></td><td class="muted">' + fmtDate(p.expires_at) + (String(p.expires_at).slice(0, 10) < today ? ' <span class="badge badge--warn">' + t("expired", "انتهت") + "</span>" : "") + "</td></tr>";
    }).join("");
    renderChart();
  }
  function fileChip(s) {
    var k = Files.kind(s.pdf_name);
    return '<button type="button" class="file-chip file-chip--' + k.tone + '" data-file="' + Number(s.id) + '"><span class="file-chip__icon" aria-hidden="true">' + k.glyph + '</span><span class="file-chip__text"><b>' + esc(s.pdf_name || t("File", "ملف")) + "</b><small>" + esc(k.label + (s.file_size ? " · " + Files.size(s.file_size) : "")) + "</small></span></button>";
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-file]"); if (!b || !D) return;
    var s = (D.sessions || []).filter(function (x) { return x.id === Number(b.getAttribute("data-file")); })[0]; if (!s) return;
    b.classList.add("is-busy");
    Files.open(base + "&pdf=" + s.id, { size: s.file_size, name: s.pdf_name, type: s.file_type }).catch(function () {}).then(function () { b.classList.remove("is-busy"); });
  });
  var rT; window.addEventListener("resize", function () { clearTimeout(rT); rT = setTimeout(renderChart, 150); });


  /* ---------------- the password (owner, 2026-12-02) ----------------
     First visit: make one. After that: log in. Forgot: Ahmed gets a flag and sends a temporary one,
     which must be replaced right after logging in with it. */
  function gate() {
    return fetch(base + "&do=auth", { credentials: "same-origin" }).then(function (r) { return r.json(); }).then(function (a) {
      if (a.signed_in && !a.must_change) return;
      return new Promise(function (done) { lockScreen(a, done); });
    });
  }
  function lockScreen(a, done) {
    $("#view-loading").hidden = true;
    var mode = !a.has_pass ? "create" : a.must_change ? "change" : "login";
    var el = document.createElement("div"); el.className = "pl"; document.body.appendChild(el);
    var who = a.photo ? '<img src="' + esc(a.photo) + '" alt="" />' : "<b>" + esc((a.name || "?").charAt(0).toUpperCase()) + "</b>";
    function eye(id) { return '<button type="button" class="pl__eye" data-eye="' + id + '" aria-label="' + t("Show", "اظهر") + '">👁</button>'; }
    function strength(v) { var s = 0; if (v.length >= 8) s++; if (v.length >= 12) s++; if (/[A-Z]/.test(v) && /[a-z]/.test(v)) s++; if (/\d/.test(v)) s++; if (/[^\w]/.test(v)) s++; return Math.min(4, s); }
    function draw(msg) {
      var title, sub, body;
      if (mode === "create") { title = t("Hi " + a.name + " — make your password", "أهلاً " + a.name + " — اعمل الباسورد بتاعك"); sub = t("Your page has your lessons, chat and payments. A password keeps it yours.", "صفحتك فيها دروسك والشات والمدفوعات. الباسورد بيخليها ليك إنت بس."); }
      else if (mode === "change") { title = t("Now choose your own password", "دلوقتي اختار باسورد خاص بيك"); sub = t("You logged in with a temporary password from Ahmed. Pick a new one to continue.", "إنت دخلت بباسورد مؤقت من أحمد. اختار واحد جديد عشان تكمّل."); }
      else if (mode === "sent") { title = t("Ahmed got your request ✓", "أحمد وصله طلبك ✓"); sub = t("He'll send you a temporary password on WhatsApp or email. Then log in with it here.", "هيبعتلك باسورد مؤقت على واتساب أو الإيميل. وبعدين ادخل بيه هنا."); }
      else { title = t("Welcome back, " + a.name + " 👋", "أهلاً بيك تاني يا " + a.name + " 👋"); sub = t("Enter your password to open your page.", "اكتب الباسورد عشان تفتح صفحتك."); }
      if (mode === "sent") body = '<div class="pl__sent">📨</div><button type="button" class="pt-btn pt-btn--main pt-btn--block" data-pl="login">' + t("I have it — log in", "وصلني — ادخل") + "</button>";
      else if (mode === "login") body = '<label class="pl__f"><span>' + t("Password", "الباسورد") + '</span><div class="pl__in"><input type="password" id="plP" autocomplete="current-password" required />' + eye("plP") + "</div></label>" +
        '<button type="submit" class="pt-btn pt-btn--main pt-btn--block">' + t("Log in", "ادخل") + "</button>" +
        '<button type="button" class="pl__link" data-pl="forgot">' + t("Forgot password?", "نسيت الباسورد؟") + "</button>";
      else body = '<label class="pl__f"><span>' + t("New password", "باسورد جديد") + '</span><div class="pl__in"><input type="password" id="plP" autocomplete="new-password" minlength="8" required />' + eye("plP") + '</div><i class="pl__meter"><b></b></i><small class="pl__hint">' + t("At least 8 characters", "8 حروف على الأقل") + "</small></label>" +
        '<label class="pl__f"><span>' + t("Type it again", "اكتبه تاني") + '</span><div class="pl__in"><input type="password" id="plP2" autocomplete="new-password" required />' + eye("plP2") + "</div></label>" +
        '<button type="submit" class="pt-btn pt-btn--main pt-btn--block">' + (mode === "change" ? t("Save and open my page", "احفظ وافتح صفحتي") : t("Create and open my page", "اعمل وافتح صفحتي")) + "</button>";
      el.innerHTML = '<form class="pl__card" novalidate><div class="pl__pics"><span class="pl__ahmed"><img src="/assets/ahmed-logo-192.png" alt="Ahmed" /></span><span class="pl__lock">' + (mode === "sent" ? "✉️" : "🔒") + '</span><span class="pl__me">' + who + "</span></div>" +
        "<h1>" + esc(title) + '</h1><p class="pl__sub">' + esc(sub) + "</p>" + (msg ? '<p class="pl__err" role="alert">' + esc(msg) + "</p>" : "") + body + "</form>";
      requestAnimationFrame(function () { el.classList.add("is-on"); var i = el.querySelector("input"); if (i) i.focus(); });
      var p = el.querySelector("#plP"), meter = el.querySelector(".pl__meter b");
      if (p && meter) p.oninput = function () { var s = strength(p.value); meter.style.width = (s * 25) + "%"; meter.className = "s" + s; };
    }
    function busy(on) { var b = el.querySelector("[type=submit]"); if (b) { b.disabled = on; b.classList.toggle("is-busy", on); } }
    function shake(msg) { draw(msg); var c = el.querySelector(".pl__card"); c.classList.remove("is-shake"); void c.offsetWidth; c.classList.add("is-shake"); }
    function post(act, body) {
      return fetch(base + "&do=" + act, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok) { var e = new Error(d.error || t("Something went wrong", "حصلت مشكلة")); e.data = d; throw e; } return d; }); });
    }
    function finish() { el.classList.add("is-done"); setTimeout(function () { el.remove(); }, 650); $("#view-loading").hidden = false; done(); }
    el.addEventListener("click", function (ev) {
      var e2 = ev.target.closest("[data-eye]"); if (e2) { var i = $("#" + e2.getAttribute("data-eye")); i.type = i.type === "password" ? "text" : "password"; return; }
      var b = ev.target.closest("[data-pl]"); if (!b) return;
      var v = b.getAttribute("data-pl");
      if (v === "login") { mode = "login"; return draw(); }
      if (v === "forgot") { b.disabled = true; post("auth_forgot").then(function () { mode = "sent"; draw(); }).catch(function (er) { shake(er.message); }); }
    });
    el.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var p = $("#plP"), p2 = $("#plP2");
      if (mode === "login") {
        if (!p.value) return shake(t("Type your password.", "اكتب الباسورد."));
        busy(true);
        return post("auth_login", { password: p.value }).then(function (d) {
          if (d.must_change) { mode = "change"; return draw(); }
          finish();
        }).catch(function (er) { if (er.data && er.data.auth === "create") { mode = "create"; return draw(); } shake(er.message); });
      }
      if (p.value.length < 8) return shake(t("Use at least 8 characters.", "استخدم 8 حروف على الأقل."));
      if (p.value !== p2.value) return shake(t("The two passwords don't match.", "الباسوردين مش زي بعض."));
      busy(true);
      post("auth_create", { password: p.value }).then(function () {
        var c = el.querySelector(".pl__card"); c.innerHTML = '<div class="pl__ok">✓</div><h1>' + esc(t("All set!", "تمام!")) + '</h1><p class="pl__sub">' + esc(t("Your page is protected. Opening it now…", "صفحتك بقت محمية. بنفتحها دلوقتي…")) + "</p>";
        setTimeout(finish, 1100);
      }).catch(function (er) { shake(er.message); });
    });
    draw();
  }

  /* ---------------- go ---------------- */
  setInterval(function () { if (D && !document.hidden && tab === "home") renderNext(); }, 60000);
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) { $$("video").forEach(function (v) { v.pause(); v.muted = true; }); return; }
    $$(".pt-tab:not([hidden]) video[loop]").forEach(function (v) { v.play().catch(function () {}); });
    if (D) load();
  });
  load(true).catch(function (e) { if (e && e.auth) return gate().then(function () { return load(true); }); throw e; }).then(function () { go((location.hash || "#home").slice(1), true); }).catch(function (e) {
    $("#view-loading").hidden = true;
    // signed in but the cookie didn't stick (private mode, in-app browsers, blocked cookies): say what to do, not "auth" (44)
    if (e && e.auth) { $("#errorHead").textContent = t("Couldn't open your page", "مقدرناش نفتح صفحتك"); $("#errorMsg").textContent = t("Please allow cookies or open this link in Safari or Chrome.", "من فضلك اسمح بالكوكيز أو افتح اللينك في Safari أو Chrome."); }
    else $("#errorMsg").textContent = (e && e.message) || t("This link is not valid anymore.", "اللينك ده مبقاش شغال.");
    $("#view-error").hidden = false;
  });
})();
