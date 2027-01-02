/* The side bar of every signed-in page (owner, 2026-12-30: "navigation bar as the resource", then "same navigation"
   on /admin, then "if I click any it has to be in the same page; anything has arrows under, like Time has a lot").
   One bar, the same on /admin, /time, /desk and /dashboard: the year and its word, then every place of the site;
   a place with parts (Time, Desk, Site content) has an arrow that opens them. A part of the page you are on opens in
   place (only the address's #part changes, the page's own router does the rest); another page is fetched as soon as
   the pointer rests on it, and the bar comes back exactly as it was (the same parts open, the same scroll), so it
   feels like one app. (A cross-page view transition was tried and taken out: it sometimes aborted and made the
   bar look as if it jumped.) Wide screens show it beside the page; on a phone a ☰ button in the page's header slides it in.
   Load it right inside <div class="wrap">, before the page's own script. Look: css/tools/side.css. */
(function () {
  "use strict";
  var wrap = document.currentScript && document.currentScript.parentNode;
  if (!wrap) return;
  var ar = function () { return !!(window.I18N && I18N.ar); };
  var T = function (en, a) { return ar() ? a : en; };
  var I = function (d) { return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + d + '"/></svg>'; };
  var IC = {
    home: "M4 11 12 4l8 7M6 9.5V20h12V9.5M10 20v-5h4v5",
    now: "M12 8v4l2.5 2.5M12 4a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17ZM9.5 2h5",
    clients: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14.5c1.8.9 3 2.9 3 5.5",
    time: "M4 6.5A1.5 1.5 0 0 1 5.5 5h13A1.5 1.5 0 0 1 20 6.5v12a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5ZM4 10h16M8 3v4M16 3v4",
    desk: "M4 7.5A1.5 1.5 0 0 1 5.5 6h13A1.5 1.5 0 0 1 20 7.5V10a2 2 0 0 0 0 4v2.5a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 16.5V14a2 2 0 0 0 0-4ZM14 6v12",
    finance: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM14.5 9.2c-.4-.8-1.3-1.2-2.5-1.2-1.5 0-2.5.8-2.5 1.9 0 2.6 5 1.4 5 4.1 0 1.1-1 2-2.5 2-1.3 0-2.2-.5-2.6-1.3M12 6.5V8M12 16v1.5",
    site: "M4 5h16v11H4ZM8 20h8M12 16v4",
    estate: "M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z",
    more: "M5 12h.01M12 12h.01M19 12h.01",
    chev: "m9 6 6 6-6 6",
  };
  // [key, English, Arabic, address, parts]
  var PLACES = [
    ["home", "Home", "الرئيسية", "/admin"],
    ["now", "Now", "دلوقتي", "/now"],
    ["clients", "Clients", "العملاء", "/admin#clients"],
    // (owner, 2027-01-02) Time is the 18 Nov 2026 page again (Today · Quarter · Focus · Days); the newer one, with My week
    // and the year plan, stays at /time2
    ["time", "Time", "الوقت", "/time", [["now", "Now", "دلوقتي", "/time#now"], ["week", "My week", "أسبوعي", "/time#week"], ["life", "My year", "سنتي", "/time2#life"]]],
    ["desk", "Product desk", "مكتب المنتجات", "/desk", [["today", "Today", "النهارده"], ["fix", "Fix day", "يوم التصليح"], ["later", "Later", "بعدين"], ["numbers", "Numbers", "الأرقام"],
      ["done", "Done", "خلصت"], ["products", "Products", "المنتجات"], ["rules", "Rules", "القواعد"]]],
    ["finance", "Finance", "الفلوس", "/finance"],
    ["site", "Site content", "محتوى الموقع", "/dashboard", [["content", "Content", "المحتوى"], ["media", "Media library", "مكتبة الوسائط"], ["news", "Newsletter", "النشرة"], ["visits", "Visitors", "الزوّار"]]],
  ];
  var PAGE = { "/admin": "home", "/time": "time", "/time2": "time", "/desk": "desk", "/dashboard": "site" }[location.pathname.replace(/\.html$/, "").replace(/\/$/, "")] || "";
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };

  var open = {};
  try { open = JSON.parse(localStorage.getItem("side-open") || "{}") || {}; } catch (e) {}

  var side = document.createElement("aside");
  side.className = "t-side"; side.id = "side";
  side.setAttribute("aria-label", "Places"); side.setAttribute("data-ar-aria-label", "الأماكن");
  var html = '<div class="t-side__year"><span id="sideYear"></span><a class="t-side__word" id="sideWord" href="/time2#life" title="Your word for the year" data-ar-title="كلمتك للسنة"></a>' +
    '<button type="button" class="t-side__close" data-side-close aria-label="Close" data-ar-aria-label="اقفل">×</button></div><nav class="t-side__nav">';
  PLACES.forEach(function (p) {
    // the page you are on opens its parts, and that is kept: the bar then looks the same on every page and nothing
    // in it jumps when another page opens (owner, 2026-12-30: "sometimes the navigation moves, then back")
    var kids = p[4];
    if (kids && p[0] === PAGE && !open[p[0]]) open[p[0]] = true;
    var isOpen = kids && !!open[p[0]];
    html += '<div class="t-side__grp' + (isOpen ? " is-open" : "") + '" data-grp="' + p[0] + '"><div class="t-side__row">' +
      '<a class="t-side__item" href="' + p[3] + '" data-key="' + p[0] + '">' + I(IC[p[0]]) + '<span data-ar="' + esc(p[2]) + '">' + esc(p[1]) + "</span></a>" +
      (kids ? '<button type="button" class="t-side__chev" data-toggle="' + p[0] + '" aria-expanded="' + !!isOpen + '" aria-label="' + esc(p[1]) + '">' + I(IC.chev) + "</button>" : "") + "</div>";
    if (kids) html += '<div class="t-side__kids"><div>' + kids.map(function (k) {
      return '<a class="t-side__kid" href="' + (k[3] || p[3] + "#" + k[0]) + '" data-key="' + p[0] + '" data-part="' + k[0] + '"><span data-ar="' + esc(k[2]) + '">' + esc(k[1]) + "</span></a>";
    }).join("") + "</div></div>";
    html += "</div>";
  });
  html += '<hr class="t-side__sep" />' +
    '<button type="button" class="t-side__item" data-estate-open>' + I(IC.estate) + '<span data-ar="الأمانة">Estate</span> <b class="more__n" data-estate-count hidden></b></button>' +
    '<div class="more t-side__more"><button type="button" class="t-side__item" data-side-menu aria-haspopup="menu" aria-expanded="false">' + I(IC.more) + '<span data-ar="الإعدادات">Settings</span></button></div>' +
    "</nav>";
  side.innerHTML = html;
  wrap.insertBefore(side, wrap.firstChild);
  var shade = document.createElement("div");
  shade.className = "t-side__shade"; shade.setAttribute("data-side-close", "");
  wrap.insertBefore(shade, side.nextSibling);
  if (ar()) side.querySelectorAll("[data-ar]").forEach(function (el) { el.textContent = el.getAttribute("data-ar"); });
  try { localStorage.setItem("side-open", JSON.stringify(open)); } catch (e) {}
  // and where the bar was scrolled to comes along to the next page
  // (put back once the bar has its place beside the page, in sync below: before that it is wider and shorter)
  var restored = false;
  var restoreScroll = function () {
    if (restored) return; restored = true;
    try { var sy = +sessionStorage.getItem("side-scroll") || 0; if (sy) side.scrollTop = sy; } catch (e) {}
  };
  var keepScroll = function () { if (restored) try { sessionStorage.setItem("side-scroll", String(side.scrollTop)); } catch (e) {} };
  side.addEventListener("scroll", keepScroll, { passive: true });
  window.addEventListener("pagehide", keepScroll);

  // the year of the plan (it starts on 1 Jan 2027) and its word, as /time keeps them
  function paintYear() {
    var y = Math.max(2027, new Date().getFullYear()), w = "";
    try { w = localStorage.getItem("goals-word-" + y) || ""; } catch (e) {}
    side.querySelector("#sideYear").textContent = y;
    side.querySelector("#sideWord").textContent = (w || T("your word", "كلمتك")).toUpperCase();
  }
  paintYear();

  /* which place and part are lit: from the address, or told by the page (Time switches parts without one) */
  var told = null;
  function current() {
    var h = location.hash.replace(/^#/, "");
    if (PAGE === "home") return { key: /^client/.test(h) ? "clients" : "home", part: "" };
    return { key: PAGE, part: (told && told.key === PAGE ? told.part : "") || h };
  }
  function paint() {
    var c = current();
    side.querySelectorAll("[data-key]").forEach(function (a) {
      var on = a.dataset.key === c.key && (a.dataset.part ? a.dataset.part === c.part : !c.part || !a.closest(".t-side__grp").querySelector('[data-part="' + c.part + '"]'));
      if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
      if (!a.dataset.part) a.classList.toggle("is-here", a.dataset.key === c.key);
    });
  }
  paint();
  window.addEventListener("hashchange", paint);
  window.addEventListener("popstate", paint);
  ["pushState", "replaceState"].forEach(function (m) {
    var orig = history[m];
    history[m] = function () { var r = orig.apply(this, arguments); told = null; setTimeout(paint, 0); return r; };
  });

  function setOpen(key, on) {
    var g = side.querySelector('[data-grp="' + key + '"]'); if (!g) return;
    g.classList.toggle("is-open", on);
    var b = g.querySelector("[data-toggle]"); if (b) b.setAttribute("aria-expanded", String(on));
    open[key] = on;
    try { localStorage.setItem("side-open", JSON.stringify(open)); } catch (e) {}
  }

  side.addEventListener("click", function (ev) {
    var t = ev.target.closest("[data-toggle]");
    if (t) { setOpen(t.dataset.toggle, !t.closest(".t-side__grp").classList.contains("is-open")); return; }
    if (ev.target.closest("[data-side-close]")) { drawer(false); return; }
    var m = ev.target.closest("[data-side-menu]");
    if (m) { settings(m); return; }
    var a = ev.target.closest("a[href]");
    if (!a || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.button) return;
    var u = new URL(a.href, location.href);
    if (u.pathname === location.pathname) {
      // the same page: only the #part changes, the page's own router opens it, no reload
      ev.preventDefault();
      if (a.id === "sideWord" && window.__askWord) { window.__askWord(); return; }
      if (u.hash !== location.hash) history.pushState(null, "", u.pathname + u.search + u.hash);
      told = null;
      window.dispatchEvent(new HashChangeEvent("hashchange"));
      window.dispatchEvent(new PopStateEvent("popstate"));
      if (a.dataset.part) setOpen(a.dataset.key, true);
      paint(); drawer(false);
      if (!/^#(focus|ideas)$/.test(u.hash)) window.scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    }
  });
  side.addEventListener("click", function (ev) { if (ev.target.closest("[data-estate-open]")) drawer(false); });

  /* Settings opens the page's own ⋯ menu (language, theme, sound, log out…) over the bar */
  function settings(btn) {
    var pageBtn = document.getElementById("btnMore") ||
      Array.prototype.filter.call(document.querySelectorAll("[data-more-btn]"), function (b) { return !side.contains(b) && b.offsetParent !== null; })[0] ||
      Array.prototype.filter.call(document.querySelectorAll("[data-more-btn]"), function (b) { return !side.contains(b); })[0];
    if (!pageBtn) return;
    pageBtn.click();
    var mm = document.getElementById("moreMenu");
    if (mm && !mm.hidden && PAGE !== "desk") { btn.parentNode.appendChild(mm); mm.classList.add("more__menu--side"); }
    btn.setAttribute("aria-expanded", String(!!(mm && !mm.hidden)));
  }
  if (PAGE === "site") side.querySelector(".t-side__more").hidden = true; // Site content has its buttons in its header

  /* on, once the signed-in view shows (not on the sign-in screens) */
  function sync() {
    // the views are read each time: this file runs before the page below it is parsed
    var on = Array.prototype.some.call(wrap.children, function (el) { return /^view-(app|home|list|client)$/.test(el.id) && !el.hidden; });
    document.body.classList.toggle("side-on", on);
    if (on) { addMenuButtons(); requestAnimationFrame(restoreScroll); }
  }
  new MutationObserver(sync).observe(wrap, { subtree: true, attributes: true, attributeFilter: ["hidden"] });
  document.addEventListener("DOMContentLoaded", sync);
  setTimeout(sync, 0);

  /* phones: a ☰ in each header slides the bar in */
  function addMenuButtons() {
    wrap.querySelectorAll("header.topbar, header.dash-head").forEach(function (h) {
      if (h.querySelector(".t-side__open")) return;
      var b = document.createElement("button");
      b.type = "button"; b.className = "btn btn--ghost btn--sm t-side__open";
      b.setAttribute("aria-label", T("All places", "كل الأماكن")); b.setAttribute("aria-controls", "side");
      b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>';
      b.addEventListener("click", function () { drawer(true); });
      h.insertBefore(b, h.firstChild);
    });
  }
  function drawer(on) {
    document.body.classList.toggle("side-open", on);
    if (on) { var f = side.querySelector('[aria-current="page"]') || side.querySelector("a"); if (f) f.focus({ preventScroll: true }); }
  }
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && document.body.classList.contains("side-open")) drawer(false); });

  /* the other pages are fetched as the pointer rests on them, so they open at once */
  if (HTMLScriptElement.supports && HTMLScriptElement.supports("speculationrules")) {
    var s = document.createElement("script");
    s.type = "speculationrules";
    s.textContent = JSON.stringify({ prefetch: [{ source: "list", urls: ["/admin", "/time", "/time2", "/desk", "/dashboard", "/now", "/finance"], eagerness: "moderate" }] });
    document.head.appendChild(s);
  }

  window.SideBar = {
    // a page that switches parts without changing the address tells the bar (Time)
    setPart: function (part) { told = { key: PAGE, part: part }; paint(); },
    paintYear: paintYear,
  };
})();
