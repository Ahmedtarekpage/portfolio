/* Time-tracking page logic: passkey auth (shared with /admin), daily to-do list
   with a completion %, and quarterly category goals with a progress chart. */
(function () {
  "use strict";

  var $ = function (sel) { return document.querySelector(sel); };
  var state = {
    currentDate: todayISO(),
    quarters: [],
    selectedQuarterId: null,
    quarterDetail: null, // { quarter, categories }
    editingQuarterId: null,
    editingTaskId: null,
    selectingTasks: false, // Today tab's select mode, for deleting several tasks at once
    selectedTaskIds: {},   // id -> true while selecting
    dayTasks: [],          // the tasks of the day on screen, for "Add to Google Calendar"
    daysData: null,  // { quarterId, from, to, days: [{date,pct,done,total}], avg } for the Days tab
    quarterStats: null, // { byId: {id: {avg,tracked,days}}, avg, tracked } for the Quarters gallery
    daysFocus: null, // { quarterId, from, to, preset } — the week/range focused under the days chart
    // "all": the Days tab spans every quarter at once instead of one of them
    daysScope: (function () {
      try { return localStorage.getItem("time-days-scope") === "all" ? "all" : null; } catch (e) { return null; }
    })(),
    goalsView: (function () {
      try { return localStorage.getItem("time-goals-view") || "category"; } catch (e) { return "category"; }
    })(), // 'category' (grouped cards, always fully shown) or 'flat' (one drag-orderable list, goals can be hidden)
  };

  /* ---------------- helpers (same conventions as admin.js) ---------------- */

  function api(path, opts) {
    opts = opts || {};
    var init = {
      method: opts.method || "GET",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
    };
    if (opts.body !== undefined) init.body = JSON.stringify(opts.body);
    return fetch(path, init).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (data) {
        if (!r.ok) {
          if (r.status === 401 && path.indexOf("action=me") === -1) toSignIn();
          throw new Error(data.error || T("Request failed (" + r.status + ")", "الطلب فشل (" + r.status + ")"));
        }
        return data;
      });
    });
  }

  function show(id) {
    ["view-loading", "view-login", "view-setup", "view-app"].forEach(function (v) {
      var el = document.getElementById(v);
      if (el) el.hidden = v !== id;
    });
    if (id === "view-login" || id === "view-setup") loadWebAuthn().catch(function () {});
    placeLangSwitch(id === "view-app");
  }

  // i18n.js adds its switch as a floating button on every tools page; here, once the app is
  // up, it moves into the header (on a phone it sat over the cards and the tab bar)
  function placeLangSwitch(inHeader) {
    var sw = document.getElementById("langSwitch"), bar = document.getElementById("topActions");
    if (!sw || !bar) return;
    if (inHeader && sw.parentNode !== bar) {
      sw.dataset.float = sw.style.cssText;
      sw.style.cssText = "";
      sw.className = "btn btn--ghost btn--sm lang-switch";
      bar.insertBefore(sw, bar.firstChild);
    } else if (!inHeader && sw.parentNode === bar) {
      sw.className = "";
      sw.style.cssText = sw.dataset.float || "";
      document.body.appendChild(sw);
    }
  }
  // i18n.js adds the switch on DOMContentLoaded, after this file has run
  document.addEventListener("DOMContentLoaded", function () { placeLangSwitch(!$("#view-app").hidden); });

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function fmtDate(iso) {
    if (!iso) return "—";
    var d = new Date(String(iso).slice(0, 10) + "T00:00:00Z");
    return d.toLocaleDateString(I18N.loc("en-GB"), { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  }

  // day-tile grid only: no weekday text needed there since the Sat-Fri
  // column headers above the grid already convey it
  function fmtDayMonth(iso) {
    if (!iso) return "—";
    var d = new Date(String(iso).slice(0, 10) + "T00:00:00Z");
    return d.toLocaleDateString(I18N.loc("en-GB"), { day: "numeric", month: "short", timeZone: "UTC" });
  }

  function fmtH(n) {
    n = Number(n) || 0;
    return (Number.isInteger(n) ? n : n.toFixed(1)) + T("h", " س");
  }

  function todayISO() {
    var d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }

  function addDays(iso, n) {
    var d = new Date(iso + "T00:00:00Z");
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }

  /* ---------------- remembered choices (per device, same "time-" keys as the theme/tab) ----------------
     Only view preferences live here — which quarter was open, which range was
     focused. Nothing that belongs to the data itself. */

  function remember(key, value) {
    try {
      if (value == null) localStorage.removeItem("time-" + key);
      else localStorage.setItem("time-" + key, typeof value === "string" ? value : JSON.stringify(value));
    } catch (e) {}
  }
  function recall(key, fallback) {
    try { var raw = localStorage.getItem("time-" + key); return raw == null ? fallback : raw; }
    catch (e) { return fallback; }
  }
  function recallJSON(key, fallback) {
    try { return JSON.parse(localStorage.getItem("time-" + key)) || fallback; }
    catch (e) { return fallback; }
  }

  var toastTimer, toastHideTimer;
  function toast(msg, isError) {
    var t = $("#toast");
    clearTimeout(toastTimer);
    clearTimeout(toastHideTimer);
    t.textContent = msg;
    t.className = "toast" + (isError ? " toast--error" : "");
    t.hidden = false;
    toastTimer = setTimeout(function () {
      // exit the same way it entered (fade + settle), instead of vanishing instantly
      t.classList.add("toast--leaving");
      toastHideTimer = setTimeout(function () { t.hidden = true; t.classList.remove("toast--leaving"); }, 200);
    }, 3500);
  }

  function busy(btn, on) {
    if (btn) btn.disabled = on;
  }

  function formData(form) {
    var out = {};
    new FormData(form).forEach(function (v, k) { if (typeof v === "string") out[k] = v.trim(); });
    return out;
  }

  /* ---------------- theme ----------------
     The toggle itself lives in js/tools/theme.js, shared with /admin and
     /dashboard. All this page adds is a redraw: the charts read their colours
     from CSS custom properties at render time, so they need re-rendering
     after the switch or they keep the old theme's palette. */

  window.Theme.onChange(function () {
    if (state.quarterDetail) renderQuarter(state.quarterDetail);
    if (state.quarterStats && !$("#quarterGalleryView").hidden) renderQuartersSummary();
    if (state.daysData && !document.querySelector('.tabpanel[data-tabpanel="days"]').hidden) {
      renderDaysFocus({ animateChart: false, tiles: false });
    }
  });

  /* ---------------- the Plan tab: the owner's own page, framed ----------------
     /plan is served behind the passkey and reads the same theme key, so the
     frame only has to be sized to its content and told when the theme flips. */

  function loadPlan() {
    var frame = $("#planFrame");
    if (!frame || frame.getAttribute("src")) return;
    try { localStorage.setItem("plan-lang", I18N.ar ? "ar" : "en"); } catch (e) {}
    frame.addEventListener("load", function () {
      var doc = frame.contentDocument;
      if (!doc) return;
      var own = doc.getElementById("langBtn");
      if (own) own.style.display = "none";
      var fit = function () { frame.style.height = Math.max(400, doc.documentElement.scrollHeight) + "px"; };
      fit();
      if (window.ResizeObserver) new ResizeObserver(fit).observe(doc.documentElement);
      else setInterval(fit, 1000);
    });
    frame.src = frame.getAttribute("data-src");
  }

  window.Theme.onChange(function (theme) {
    var frame = $("#planFrame");
    var win = frame && frame.contentWindow;
    if (!win || !frame.contentDocument) return;
    frame.contentDocument.documentElement.setAttribute("data-theme", theme);
    if (typeof win.replan === "function") win.replan();
  });

  /* ---------------- tabs: Today / My week / Goals / Numbers ----------------
     Four tabs (owner, 2026-12-21: "it feels so complicated"). Goals holds two of the old
     tabs, Quarter and Plan; Numbers holds Days and Analytics; a small switch at the top of
     each flips between them, and each tab opens on the one it was last on. The old panels
     are still there under their old names (data-tabpanel), one shown at a time, so the
     code that asks "is the days panel open?" still works. Focus and Ideas are sheets now
     (openSheet below), not tabs. "time-tab" keeps the panel's name, as before, so an old
     saved tab still opens where it was. */

  var GROUP_OF = { today: "today", week: "week", life: "goals", quarter: "goals", plan: "goals", days: "numbers", analytics: "numbers" };
  var SUB_DEFAULT = { goals: "life", numbers: "days" };
  state.view = "today";

  function subOf(group) {
    var v = recall("sub-" + group, SUB_DEFAULT[group]);
    return GROUP_OF[v] === group ? v : SUB_DEFAULT[group];
  }

  function showTab(name) {
    if (!GROUP_OF[name]) name = SUB_DEFAULT[name] ? subOf(name) : "today";
    var group = GROUP_OF[name];
    state.view = name;
    // each tab has its own colours in time-3d.css
    document.documentElement.setAttribute("data-tab", name);
    document.documentElement.setAttribute("data-group", group);
    document.querySelectorAll("#tabbar .tab").forEach(function (btn) {
      var on = btn.dataset.tab === group;
      btn.classList.toggle("tab--active", on);
      if (on) btn.setAttribute("aria-current", "page"); else btn.removeAttribute("aria-current");
    });
    document.querySelectorAll(".subnav__btn").forEach(function (btn) {
      btn.setAttribute("aria-pressed", String(btn.dataset.view === name));
    });
    if (window.SideBar) SideBar.setPart(name); // the side bar (side.js) lights this part
    if (group === "goals" || group === "numbers") remember("sub-" + group, name);
    if (name === "plan") loadPlan();
    document.querySelectorAll(".tabpanel:not(.sheet)").forEach(function (panel) {
      var isTarget = panel.dataset.tabpanel === name;
      panel.hidden = !isTarget;
      if (isTarget && !reduceMotion) {
        panel.classList.remove("tabpanel--enter");
        void panel.offsetWidth; // restart the animation on repeat visits
        panel.classList.add("tabpanel--enter");
      }
    });
    try { localStorage.setItem("time-tab", name); } catch (e) {}
  }

  // what a panel needs the first time (and each time) it is shown — as each tab did before
  function enterView(name) {
    if (name === "days") loadDaysGallery();
    if (name === "quarter") restoreQuarterView();
  }
  function goView(name) { showTab(name); enterView(state.view); }

  $("#tabbar").addEventListener("click", function (ev) {
    var btn = ev.target.closest(".tab");
    if (!btn) return;
    goView(btn.dataset.tab);
  });
  document.querySelectorAll(".subnav").forEach(function (nav) {
    nav.addEventListener("click", function (ev) {
      var btn = ev.target.closest(".subnav__btn");
      if (btn && btn.dataset.view !== state.view) goView(btn.dataset.view);
    });
  });

  /* An old link or bookmark (/time#plan, #focus …) or a new one (#goals, #numbers) lands on its
     tab; #focus and #ideas open their sheet over Today. Read once at start and on every change. */
  function viewFromHash() {
    var h = String(location.hash || "").replace(/^#/, "").toLowerCase();
    if (!h) return null;
    if (h === "focus" || h === "ideas") return { view: state.view || "today", sheet: h };
    if (GROUP_OF[h] || SUB_DEFAULT[h]) return { view: h };
    return null;
  }
  window.addEventListener("hashchange", function () {
    if ($("#view-app").hidden) return;
    var h = viewFromHash();
    if (!h) return;
    if (h.view !== state.view) goView(h.view);
    if (h.sheet) openSheet(h.sheet); else closeSheets();
  });

  /* ---------------- live countdown to the selected quarter's start/end ---------------- */

  var countdownTimer = null;
  var lastCountdownText = null;

  function setCountdownUnit(id, value) {
    var el = $("#" + id);
    var text = String(value).padStart(2, "0");
    if (el.textContent === text) return;
    el.textContent = text;
    if (!reduceMotion) {
      var unit = el.closest(".countdown__unit");
      unit.classList.remove("countdown__unit--tick");
      void unit.offsetWidth;
      unit.classList.add("countdown__unit--tick");
    }
  }

  function updateCountdown() {
    var box = $("#quarterCountdown");
    var q = state.quarterDetail && state.quarterDetail.quarter;
    if (!q) { box.hidden = true; lastCountdownText = null; return; }

    var now = new Date();
    var start = new Date(String(q.start_date).slice(0, 10) + "T00:00:00");
    var end = new Date(String(q.end_date).slice(0, 10) + "T23:59:59.999");

    box.hidden = false;
    if (now > end) {
      box.classList.add("countdown--ended");
      if (lastCountdownText !== "ended") {
        $("#countdownLabel").textContent = T("This quarter has ended", "ربع السنة ده خلص");
        $("#countdownSpent").textContent = "";
        $("#countdownBar").style.width = "100%";
        ["cdDays", "cdHours", "cdMinutes", "cdSeconds"].forEach(function (id) { $("#" + id).textContent = "00"; });
        lastCountdownText = "ended";
      }
      return;
    }

    box.classList.remove("countdown--ended");
    var target = now < start ? start : end;
    $("#countdownLabel").textContent = now < start ? T("Starts in", "هيبدأ بعد") : T("Time left in this quarter", "الوقت الباقي في ربع السنة ده");

    if (now < start) {
      $("#countdownSpent").textContent = "";
      $("#countdownBar").style.width = "0%";
    } else {
      var totalQuarterDays = Math.max(1, Math.round((end - start) / 86400000));
      var spentDays = Math.min(totalQuarterDays, Math.max(0, Math.floor((now - start) / 86400000)));
      var done = Math.min(1, Math.max(0, (now - start) / (end - start)));
      $("#countdownSpent").textContent = T("Day " + spentDays + " of " + totalQuarterDays + " · " + Math.round(done * 100) + "% gone", "اليوم " + spentDays + " من " + totalQuarterDays + " · " + Math.round(done * 100) + "% عدّى");
      $("#countdownBar").style.width = (done * 100).toFixed(2) + "%";
    }

    var totalSeconds = Math.max(0, Math.floor((target - now) / 1000));
    setCountdownUnit("cdDays", Math.floor(totalSeconds / 86400));
    setCountdownUnit("cdHours", Math.floor((totalSeconds % 86400) / 3600));
    setCountdownUnit("cdMinutes", Math.floor((totalSeconds % 3600) / 60));
    setCountdownUnit("cdSeconds", totalSeconds % 60);
    lastCountdownText = "ticking";
  }

  /* ---------------- live age + "$500K/yr by age <n>" deadline counters ---------------- */

  var BIRTH_DATE = new Date(1998, 4, 15, 0, 0, 0); // 15 May 1998
  var DEFAULT_GOAL_AGE = 34;

  function loadGoalAge() {
    try {
      var a = parseInt(localStorage.getItem("time-goal-age"), 10);
      if (a && a > 0 && a < 150) return a;
    } catch (e) {}
    return DEFAULT_GOAL_AGE;
  }
  function saveGoalAge(a) {
    try { localStorage.setItem("time-goal-age", String(a)); } catch (e) {}
  }

  var GOAL_DATE = new Date(BIRTH_DATE.getFullYear() + loadGoalAge(), 4, 15, 0, 0, 0); // that birthday

  // human "age" style diff (e.g. "28y 2mo 9d") — calendar-aware, not just total days/86400
  function calendarDiff(from, to) {
    var years = to.getFullYear() - from.getFullYear();
    var months = to.getMonth() - from.getMonth();
    var days = to.getDate() - from.getDate();
    var hours = to.getHours() - from.getHours();
    var minutes = to.getMinutes() - from.getMinutes();
    var seconds = to.getSeconds() - from.getSeconds();
    if (seconds < 0) { seconds += 60; minutes--; }
    if (minutes < 0) { minutes += 60; hours--; }
    if (hours < 0) { hours += 24; days--; }
    if (days < 0) { days += new Date(to.getFullYear(), to.getMonth(), 0).getDate(); months--; }
    if (months < 0) { months += 12; years--; }
    return { years: years, months: months, days: days, hours: hours, minutes: minutes, seconds: seconds };
  }

  function setCalendarUnits(prefix, diff) {
    setCountdownUnit(prefix + "Years", diff.years);
    setCountdownUnit(prefix + "Months", diff.months);
    setCountdownUnit(prefix + "Days", diff.days);
    setCountdownUnit(prefix + "Hours", diff.hours);
    setCountdownUnit(prefix + "Minutes", diff.minutes);
    setCountdownUnit(prefix + "Seconds", diff.seconds);
  }

  function updateLifeCounters() {
    var now = new Date();
    setCalendarUnits("age", calendarDiff(BIRTH_DATE, now));

    var goalBox = $("#goalCounter");
    if (now >= GOAL_DATE) {
      goalBox.classList.add("countdown--ended");
      ["goalYears", "goalMonths", "goalDays", "goalHours", "goalMinutes", "goalSeconds"].forEach(function (id) { $("#" + id).textContent = "00"; });
    } else {
      goalBox.classList.remove("countdown--ended");
      setCalendarUnits("goal", calendarDiff(now, GOAL_DATE));
    }
  }

  /* ---- the long-run target: ONE number, kept with the plan (owner, 2026-12-21) ----
     It used to be three: "$500K/yr" written into this page, its ladder starting at "$977", and the
     plan page's own "$200K a year". Now the target and its age live in the plan's saved state
     (settings.longRunUsd / longRunAge, /api/tasks?plan=state), are edited here in Goals, and the
     counters, the peek line, the ladder and the plan page's title all read them. The plan's own
     goal (settings.goalYearlyUsd) is a nearer horizon: it shows as one rung of this ladder. */
  var LONG_RUN_DEFAULT = 500000;
  var LONG_RUN = { usd: LONG_RUN_DEFAULT, age: loadGoalAge() };
  function fmtK(v) { v = Number(v) || 0; return "$" + (v >= 1000 ? (Math.round(v / 100) / 10).toLocaleString("en-US") + "K" : Math.round(v).toLocaleString("en-US")); }
  function planGoalUsd() { var st = state.planState && state.planState.settings; var g = st && Number(st.goalYearlyUsd); return g > 0 ? g : 200000; }

  function applyLongRun() {
    var st = state.planState && state.planState.settings;
    var usd = st && Number(st.longRunUsd) > 0 ? Number(st.longRunUsd) : LONG_RUN_DEFAULT;
    var age = st && Number(st.longRunAge) > 0 ? Number(st.longRunAge) : loadGoalAge();
    LONG_RUN = { usd: usd, age: age };
    MILESTONE_TARGET = usd;
    GOAL_DATE = new Date(BIRTH_DATE.getFullYear() + age, 4, 15, 0, 0, 0);
    var ui = $("#goalUsdInput"), ai = $("#goalAgeInput");
    if (ui && document.activeElement !== ui) ui.value = Math.round(usd / 1000);
    if (ai && document.activeElement !== ai) ai.value = age;
    document.querySelectorAll(".js-longrun").forEach(function (el) { el.textContent = fmtK(usd); });
    var vs = $("#milestoneVsPlan");
    if (vs) vs.textContent = T("This is the long-run target. The plan below works toward a nearer goal, " + fmtK(planGoalUsd()) + " a year — it is the 🧭 rung on this ladder.",
      "ده الهدف البعيد. الخطة اللي تحت شغالة على هدف أقرب، " + fmtK(planGoalUsd()) + " في السنة — وهو الدرجة 🧭 في السلّم ده.");
    updateLifeCounters(); renderMilestones(); updateNextMilestoneCounter(); updateCountdownPeek();
  }

  // read the plan's state fresh, change only the long-run numbers, write it back
  function saveLongRun(usd, age) {
    return api("/api/tasks?plan=state").then(function (r) {
      var ps = r.state && typeof r.state === "object" ? r.state : {};
      ps.settings = Object.assign({}, ps.settings || {}, { longRunUsd: usd, longRunAge: age });
      return api("/api/tasks?plan=state", { method: "PUT", body: ps }).then(function () {
        state.planState = ps;
        saveGoalAge(age);
        applyLongRun();
        // the plan page in the Plan tab holds its own copy: load it again so it neither shows nor saves the old one
        var frame = $("#planFrame");
        if (frame && frame.getAttribute("src")) frame.src = frame.getAttribute("data-src");
      });
    });
  }
  function longRunInputChanged() {
    var k = parseFloat($("#goalUsdInput").value), a = parseInt($("#goalAgeInput").value, 10);
    var cur = LONG_RUN;
    if (!(k >= 1 && k <= 100000) || !(a > 0 && a < 150)) { $("#goalUsdInput").value = Math.round(cur.usd / 1000); $("#goalAgeInput").value = cur.age; return; }
    var usd = Math.round(k * 1000);
    if (usd === cur.usd && a === cur.age) return;
    saveLongRun(usd, a).then(function () { toast(T("Long-run target saved ✓ — the ladder and the plan follow it", "الهدف البعيد اتحفظ ✓ — السلّم والخطة ماشيين عليه")); })
      .catch(function (e) { toast(e.message, true); });
  }
  if ($("#goalAgeInput")) $("#goalAgeInput").addEventListener("change", longRunInputChanged);
  if ($("#goalUsdInput")) $("#goalUsdInput").addEventListener("change", longRunInputChanged);

  // at start: the plan's state; an age chosen on this device before it lived there is carried over once
  function loadLongRun() {
    return loadPlanState().then(function () {
      applyLongRun();
      var st = state.planState && state.planState.settings, localAge = loadGoalAge();
      if (!(st && Number(st.longRunAge) > 0) && localAge !== DEFAULT_GOAL_AGE) saveLongRun(LONG_RUN.usd, localAge).catch(function () {});
    });
  }

  /* The folded line that stands for the four counters on a phone (time.css hides the row
     outside the Plan tab until it is opened): age, the long-run target, the quarter. */
  function updateCountdownPeek() {
    var out = $("#countdownPeekText");
    if (!out) return;
    var now = new Date(), age = calendarDiff(BIRTH_DATE, now), parts = [];
    parts.push("🎂 " + T(age.years + "y " + age.months + "mo", age.years + " سنة و" + age.months + " شهر"));
    if (now < GOAL_DATE) { var g = calendarDiff(now, GOAL_DATE); parts.push("💰 " + T(g.years + "y " + g.months + "mo to " + fmtK(LONG_RUN.usd) + "/yr", g.years + " سنة و" + g.months + " شهر لـ\u2066" + fmtK(LONG_RUN.usd) + "\u2069")); }
    var q = state.quarterDetail && state.quarterDetail.quarter;
    if (q) {
      var end = new Date(String(q.end_date).slice(0, 10) + "T23:59:59.999");
      var left = Math.max(0, Math.ceil((end - now) / 86400000));
      parts.push("⏳ " + (now > end ? T("quarter ended", "الربع خلص") : T(left + "d left in the quarter", "فاضل " + left + " يوم في الربع")));
    }
    var text = parts.join(" · ");
    if (out.textContent !== text) out.textContent = text;
  }

  $("#countdownPeek").addEventListener("click", function () {
    var open = this.getAttribute("aria-expanded") !== "true";
    this.setAttribute("aria-expanded", String(open));
    $("#countdownRow").classList.toggle("is-open", open);
  });

  function startCountdownTimer() {
    if (countdownTimer) return;
    function tick() { updateCountdown(); updateLifeCounters(); updateNextMilestoneCounter(); updateCountdownPeek(); updatePrayerPeek(); }
    tick();
    renderMilestones(); // date-level granularity only — no need to redraw every second
    countdownTimer = setInterval(tick, 1000);
  }

  /* ---------------- $500K/yr milestone ladder ----------------
     Halve the target down from $500K until ~$976 (9 halvings) — 10 values.

     The pace used to be a fixed five months a step counted from today, which
     ran years past the deadline above: ten steps took 50 months while the
     $500K-by-age-30 date was 18 months away. Owner, 2026-10-17: "this dates
     has to be depends on this year". So the steps are now spread evenly
     between today and that date, and the last one lands exactly on it. Change
     the age and every date moves with it.

     If the date has already gone by, there is nothing to spread, so the old
     five-month cadence carries the ladder forward instead. */

  var MILESTONE_HALVINGS = 9;          // how far down the old ladder went: $500K → ~$977
  var MILESTONE_TARGET = LONG_RUN_DEFAULT;
  var MILESTONE_MONTHS_PER_DOUBLING = 5;
  /* owner, 2026-12-21: a "next rung" of $977 a year said nothing next to a $200K plan. The rungs now
     stop at $15K a year (about the first job's pay); one below that stays only while it holds a
     tick or an amount, so nothing entered is hidden. The plan's own goal is a rung of its own. */
  var LADDER_FLOOR = 15000;

  function ladderValues() {
    var marks = loadLadderMarks(), rows = [], v = MILESTONE_TARGET;
    for (var i = 0; i <= MILESTONE_HALVINGS; i++, v /= 2) {
      var key = "r:" + Math.round(v);
      if (v >= LADDER_FLOOR || marks.checked[key] || Number(marks.amounts[key]) > 0) rows.push({ value: v, key: key });
    }
    // a rung of an earlier target (or below the floor) that holds a tick or an amount stays in the ladder
    Object.keys(marks.checked).concat(Object.keys(marks.amounts)).forEach(function (key) {
      var mm = /^r:(\d+)$/.exec(key);
      if (mm && (marks.checked[key] || Number(marks.amounts[key]) > 0) && !rows.some(function (r) { return r.key === key; })) rows.push({ value: Number(mm[1]), key: key });
    });
    var pg = planGoalUsd();
    if (pg > 0 && pg < MILESTONE_TARGET && !rows.some(function (r) { return Math.round(r.value) === Math.round(pg); })) rows.push({ value: pg, key: "plan:" + Math.round(pg), plan: true });
    return rows.sort(function (a, b) { return a.value - b.value; });
  }

  function buildMilestones() {
    var values = ladderValues();

    var today = new Date(); today.setHours(0, 0, 0, 0);
    var deadline = new Date(GOAL_DATE.getFullYear(), GOAL_DATE.getMonth(), GOAL_DATE.getDate());
    var span = deadline - today;

    if (span <= 0) {
      return values.map(function (r, idx) {
        var monthsOut = (idx + 1) * MILESTONE_MONTHS_PER_DOUBLING;
        return { value: r.value, key: r.key, plan: r.plan, date: new Date(today.getFullYear(), today.getMonth() + monthsOut, today.getDate()) };
      });
    }

    var step = span / values.length;
    return values.map(function (r, idx) {
      // the last one is the deadline itself, to the day, not a rounded step
      var when = idx === values.length - 1 ? deadline : new Date(today.getTime() + step * (idx + 1));
      when.setHours(0, 0, 0, 0);
      return { value: r.value, key: r.key, plan: r.plan, date: when };
    });
  }

  // the line above the ladder, which has to say what the pace now is
  function milestonePaceLine() {
    var today = new Date(); today.setHours(0, 0, 0, 0);
    var deadline = new Date(GOAL_DATE.getFullYear(), GOAL_DATE.getMonth(), GOAL_DATE.getDate());
    var age = GOAL_DATE.getFullYear() - BIRTH_DATE.getFullYear();
    var ms = ladderValues(), n = ms.length, low = ms.length ? ms[0].value : MILESTONE_TARGET;
    var what = T(n + " rungs from " + fmtK(low) + " up to " + fmtK(MILESTONE_TARGET) + " a year, each double the one before, with the plan's goal (🧭) among them",
      n + " درجات من " + fmtK(low) + " لحد " + fmtK(MILESTONE_TARGET) + " في السنة، كل واحدة ضعف اللي قبلها، ومعاهم هدف الخطة (🧭)");
    if (deadline <= today) {
      return what + T(". The age " + age + " date has gone by, so the ladder keeps a " + MILESTONE_MONTHS_PER_DOUBLING + "-month pace from today. Check one off once you've actually reached it.",
        ". تاريخ سن " + age + " عدّى، فالسلّم ماشي بمعدل خطوة كل " + MILESTONE_MONTHS_PER_DOUBLING + " شهور من النهارده. علّم على الخطوة لما توصلها فعلاً.");
    }
    var weeks = Math.max(1, Math.round((deadline - today) / 604800000 / Math.max(1, n)));
    var every = weeks >= 9 ? I18N.N(Math.round(weeks / 4.345), "month", "months", ["شهر", "شهرين", "شهور", "شهر"]) : I18N.N(weeks, "week", "weeks", ["أسبوع", "أسبوعين", "أسابيع", "أسبوع"]);
    var deadlineLabel = deadline.toLocaleDateString(I18N.loc("en-GB"), { day: "numeric", month: "short", year: "numeric" });
    return what + T(" — one about every " + every + ", the last on your " + age + "th birthday (" + deadlineLabel + "). Check one off once you've actually reached it.",
      " — واحدة كل " + every + " تقريباً، وآخر واحدة في عيد ميلادك رقم " + age + " (" + deadlineLabel + "). علّم على الخطوة لما توصلها فعلاً.");
  }

  function fmtMoney(v) {
    return Math.round(v).toLocaleString("en-US");
  }

  var MS_UNIT_IDS = ["nextMsYears", "nextMsMonths", "nextMsDays", "nextMsHours", "nextMsMinutes", "nextMsSeconds"];

  // live countdown to whichever milestone is next in line (first unchecked one)
  function updateNextMilestoneCounter() {
    var box = $("#nextMilestoneCounter");
    var label = $("#nextMilestoneLabel");
    if (!box || !label) return;
    var now = new Date();
    var milestones = buildMilestones();
    var checked = loadMilestoneChecks();
    var next = milestones.find(function (_, i) { return !checked[i]; });
    if (!next) {
      box.classList.add("countdown--ended");
      label.textContent = T("🎉 All milestones reached!", "🎉 وصلت لكل المحطات!");
      MS_UNIT_IDS.forEach(function (id) { $("#" + id).textContent = "00"; });
      return;
    }
    box.classList.remove("countdown--ended");
    var nextIdx = milestones.indexOf(next);
    var reached = Number(loadMilestoneAmounts()[nextIdx]) || 0;
    var pct = next.value > 0 ? Math.min(100, Math.round((reached / next.value) * 100)) : 0;
    label.textContent = T("🪜 Next rung of the " + fmtK(LONG_RUN.usd) + " ladder: $" + fmtMoney(next.value) + (next.plan ? " (the plan's goal)" : "") + " · " + pct + "% there", "🪜 الدرجة الجاية في سلّم الـ\u2066" + fmtK(LONG_RUN.usd) + "\u2069: \u2066$" + fmtMoney(next.value) + "\u2069" + (next.plan ? " (هدف الخطة)" : "") + " · وصلت " + pct + "%");
    setCalendarUnits("nextMs", calendarDiff(now, next.date));
  }

  // manually-ticked "reached it" state per milestone — this is a personal
  // motivational checklist, not tied to any real income data, so a plain
  // per-device localStorage flag (same pattern as time-theme/time-tab) is enough
  /* The ticks and amounts are kept by rung (its value, or "plan:" for the plan's goal), not by row
     number, so a target that changes or a rung that comes or goes never moves them onto another
     row. The two old row-numbered lists (the $500K halvings) are read once and carried over. */
  function loadLadderMarks() {
    var m = null;
    try { m = JSON.parse(localStorage.getItem("time-ladder-marks") || "null"); } catch (e) {}
    if (m && m.checked && m.amounts) return m;
    m = { checked: {}, amounts: {} };
    try {
      var oc = JSON.parse(localStorage.getItem("time-milestones-checked") || "[]"), oa = JSON.parse(localStorage.getItem("time-milestones-amounts") || "[]");
      for (var i = 0; i <= MILESTONE_HALVINGS; i++) {
        var key = "r:" + Math.round(500000 / Math.pow(2, MILESTONE_HALVINGS - i));
        if (oc[i]) m.checked[key] = true;
        if (Number(oa[i]) > 0) m.amounts[key] = Number(oa[i]);
      }
    } catch (e) {}
    saveLadderMarks(m);
    return m;
  }
  function saveLadderMarks(m) { try { localStorage.setItem("time-ladder-marks", JSON.stringify(m)); } catch (e) {} }
  // as lists in the order of the rungs on screen, the way the ladder below reads and writes them
  function loadMilestoneChecks() { var m = loadLadderMarks(); return buildMilestones().map(function (r) { return !!m.checked[r.key]; }); }
  function saveMilestoneChecks(arr) {
    var m = loadLadderMarks();
    buildMilestones().forEach(function (r, i) { if (arr[i]) m.checked[r.key] = true; else delete m.checked[r.key]; });
    saveLadderMarks(m);
  }
  function loadMilestoneAmounts() { var m = loadLadderMarks(); return buildMilestones().map(function (r) { return Number(m.amounts[r.key]) || 0; }); }
  function saveMilestoneAmounts(arr) {
    var m = loadLadderMarks();
    buildMilestones().forEach(function (r, i) { if (Number(arr[i]) > 0) m.amounts[r.key] = Number(arr[i]); else delete m.amounts[r.key]; });
    saveLadderMarks(m);
  }

  function renderMilestones() {
    var list = $("#milestoneList");
    if (!list) return;
    var milestones = buildMilestones();
    var checked = loadMilestoneChecks();
    var amounts = loadMilestoneAmounts();
    var paceEl = $("#milestonePace");
    if (paceEl) paceEl.textContent = milestonePaceLine();
    var nextIdx = milestones.findIndex(function (_, i) { return !checked[i]; });

    var total = amounts.reduce(function (sum, v) { return sum + (Number(v) || 0); }, 0);
    var totalEl = $("#milestoneTotalAmount");
    if (totalEl) totalEl.textContent = "$" + fmtMoney(total);

    list.innerHTML = milestones.map(function (m, i) {
      var isChecked = !!checked[i];
      var isNext = i === nextIdx;
      var cls = "milestone-row" + (isChecked ? " milestone-row--done" : "") + (isNext ? " milestone-row--next" : "");
      var prevVal = i === 0 ? 0 : milestones[i - 1].value;
      var dateLabel = m.date.toLocaleDateString(I18N.loc("en-GB"), { day: "numeric", month: "short", year: "numeric" });
      var rowAmount = Number(amounts[i]) || 0;
      var pct = m.value > 0 ? Math.min(100, Math.round((rowAmount / m.value) * 100)) : 0;
      return '<div class="' + cls + '" data-idx="' + i + '">' +
        '<input type="checkbox" class="task-row__check milestone-row__check"' + (isChecked ? " checked" : "") + ' aria-label="' + T("Mark $" + fmtMoney(m.value) + " reached", "علّم إنك وصلت $" + fmtMoney(m.value)) + '" />' +
        '<span class="milestone-row__body">' +
          '<span class="milestone-row__top">' +
            '<span class="milestone-row__amount">' + (m.plan ? "🧭 " : "") + '$' + fmtMoney(m.value) + (m.plan ? ' <small class="milestone-row__tag">' + T("the plan's goal", "هدف الخطة") + '</small>' : '') + '</span>' +
            '<span class="milestone-row__delta">+$' + fmtMoney(m.value - prevVal) + T(" to add", " زيادة") + '</span>' +
          '</span>' +
          '<span class="goal-row__nums milestone-row__reached">' +
            '<input type="number" class="goal-row__current milestone-row__amount-input" min="0" step="any" placeholder="0" value="' + (rowAmount || "") + '" />' +
            ' / $' + fmtMoney(m.value) + T(" reached", " وصلتلها") +
          '</span>' +
          '<span class="milestone-row__date">' + T("pace: by ", "المعدل: قبل ") + dateLabel + '</span>' +
          '<span class="milestone-row__progress">' +
            '<span class="milestone-row__bar"><span class="milestone-row__bar-fill' + (pct >= 100 ? ' milestone-row__bar-fill--done' : '') +
              '" style="width:' + pct + '%"></span></span>' +
            '<span class="milestone-row__pct">' + pct + '%</span>' +
          '</span>' +
        '</span></div>';
    }).join("");

    list.querySelectorAll(".milestone-row__check").forEach(function (box) {
      box.addEventListener("change", function () {
        var idx = Number(box.closest(".milestone-row").dataset.idx);
        var checks = loadMilestoneChecks();
        checks[idx] = box.checked;
        saveMilestoneChecks(checks);
        if (box.checked) {
          if (idx === milestones.length - 1) { playSuccessSound(); if (!reduceMotion) burstConfetti(30); }
          else playCheckSound();
        }
        renderMilestones();
        updateNextMilestoneCounter();
      });
    });

    // update just this row's bar/%/total in place — a full renderMilestones()
    // on every keystroke would recreate the input mid-typing and lose focus
    list.querySelectorAll(".milestone-row__amount-input").forEach(function (input) {
      input.addEventListener("input", function () {
        var row = input.closest(".milestone-row");
        var idx = Number(row.dataset.idx);
        var v = input.value === "" ? 0 : Number(input.value);
        if (!isFinite(v) || v < 0) return;
        var arr = loadMilestoneAmounts();
        arr[idx] = v;
        saveMilestoneAmounts(arr);

        var m = milestones[idx];
        var pct = m.value > 0 ? Math.min(100, Math.round((v / m.value) * 100)) : 0;
        var fill = row.querySelector(".milestone-row__bar-fill");
        fill.style.width = pct + "%";
        fill.classList.toggle("milestone-row__bar-fill--done", pct >= 100);
        row.querySelector(".milestone-row__pct").textContent = pct + "%";

        var total = arr.reduce(function (sum, x) { return sum + (Number(x) || 0); }, 0);
        var totalEl = $("#milestoneTotalAmount");
        if (totalEl) totalEl.textContent = "$" + fmtMoney(total);

        updateNextMilestoneCounter();
      });
    });
  }

  /* The focus blocks' lengths: 25 on, 5 off, 15 after every fourth, unless the
     old timer's settings changed them on this device (kept under the same key). */
  function loadPomodoroDurations() {
    try {
      var raw = JSON.parse(localStorage.getItem("time-pomodoro-durations") || "{}");
      return {
        work: raw.work > 0 ? raw.work : 25,
        short: raw.short > 0 ? raw.short : 5,
        long: raw.long > 0 ? raw.long : 15,
      };
    } catch (e) { return { work: 25, short: 5, long: 15 }; }
  }

  /* ---------------- auth ---------------- */

  // every page signs in on /admin, then comes back here
  function toSignIn() { location.replace("/admin?next=" + encodeURIComponent(location.pathname + location.search + location.hash)); }

  function boot() {
    api("/api/auth?action=me").then(function (me) {
      if (me.authed) return initApp();
      toSignIn();
    }).catch(function (e) {
      show("view-login");
      showErr("#loginError", e.message);
    });
  }

  /* The passkey library (/vendor/simplewebauthn…) is only needed on the lock
     screen, which a signed-in visit never shows: it is fetched when the lock
     appears, so it is there by the time the button is pressed. */
  var webAuthnP = null;
  function loadWebAuthn() {
    if (window.SimpleWebAuthnBrowser) return Promise.resolve(window.SimpleWebAuthnBrowser);
    if (!webAuthnP) webAuthnP = new Promise(function (resolve, reject) {
      var sc = document.createElement("script");
      sc.src = "/vendor/simplewebauthn-browser-13.1.0.umd.min.js";
      sc.onload = function () { resolve(window.SimpleWebAuthnBrowser); };
      sc.onerror = function () { webAuthnP = null; reject(new Error(T("Couldn't load the passkey helper — check the connection and try again", "مقدرتش أحمّل أداة مفتاح الدخول — اتأكد من النت وجرّب تاني"))); };
      document.head.appendChild(sc);
    });
    return webAuthnP;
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
      .then(function (options) { return loadWebAuthn().then(function (W) { return W.startAuthentication({ optionsJSON: options }); }); })
      .then(function (response) { return api("/api/auth?action=login-verify", { method: "POST", body: { response: response } }); })
      .then(function () { initApp(); })
      .catch(function (e) { if (e.name !== "NotAllowedError") showErr("#loginError", e.message || T("Sign-in failed", "الدخول فشل")); })
      .finally(function () { busy(btn, false); });
  });

  $("#btnSetup").addEventListener("click", function () {
    var btn = this;
    showErr("#setupError", "");
    busy(btn, true);
    api("/api/auth?action=register-options", { method: "POST", body: {} })
      .then(function (options) { return loadWebAuthn().then(function (W) { return W.startRegistration({ optionsJSON: options }); }); })
      .then(function (response) {
        return api("/api/auth?action=register-verify", { method: "POST", body: { response: response, label: "admin device" } });
      })
      .then(function () { toast(T("Passkey registered ✓", "مفتاح الدخول اتسجّل ✓")); initApp(); })
      .catch(function (e) {
        if (e.name === "InvalidStateError") showErr("#setupError", T("This device already holds the passkey — reload and sign in.", "الجهاز ده عليه مفتاح الدخول بالفعل — حمّل الصفحة تاني وادخل."));
        else if (e.name !== "NotAllowedError") showErr("#setupError", e.message || T("Setup failed", "الإعداد فشل"));
      })
      .finally(function () { busy(btn, false); });
  });

  // signing out also forgets this device's copies of personal data: the prayer place and times, the plan page,
  // the own adhan file, the /now board view and world clocks, and the local copy of the week (2026-12-21)
  function forgetDevice() { ["time-prayer-loc", "time-prayer-times", "khatet", "week.alert.file", "now.clock", "now.board", "desk.v1"].forEach(function (k) { try { localStorage.removeItem(k); } catch (e) {} }); }
  $("#btnLogout").addEventListener("click", function () {
    forgetDevice();
    api("/api/auth?action=logout", { method: "POST", body: {} }).then(function () { location.replace("/admin"); });
  });

  /* ---------------- boot the app shell ---------------- */

  function initApp() {
    show("view-loading");
    // the saved tab is an old panel's name ("quarter", "days" …): it opens its new tab and switch.
    // Focus and Ideas were tabs once; a saved one of those opens Today (they are a tap away in ⋯)
    var savedTab = (function () { try { return localStorage.getItem("time-tab"); } catch (e) { return null; } })();
    var fromHash = viewFromHash();
    showTab(fromHash ? fromHash.view : GROUP_OF[savedTab] || SUB_DEFAULT[savedTab] ? savedTab : "today");
    startCountdownTimer();
    loadLongRun();
    // the prayer bar fills itself in when the place and times are known (the
    // location can take a few seconds), without holding the rest of the page
    refreshPrayers();
    loadQuarters()
      .then(function () {
        show("view-app");
        enterView(state.view);
        // the focus list is loaded whenever a block is mid-run, whichever tab
        // is open, so the clock in the browser tab keeps counting
        if (pomo.run) loadPomodoros();
        if (fromHash && fromHash.sheet) openSheet(fromHash.sheet);
      })
      .catch(function (e) { toast(e.message, true); show("view-app"); });
  }

  /* ---------------- Today ----------------
     The day itself (its blocks and ticks) is My week's (js/tools/week.js). What
     this file adds to Today is the prayer bar above it, and the sky's "how far
     along is the day" figure (time-sky.js, time-fx.js), taken from that plan. */

  function refreshPrayers() {
    var date = todayISO();
    state.currentDate = date;
    return prayerSync(date);
  }

  function announceDay() {
    var MW = window.MyWeek, p = MW && MW.pct ? MW.pct(todayISO()) : null;
    var done = p ? p.done : 0, total = p ? p.total : 0;
    window.dispatchEvent(new CustomEvent("time:day", { detail: { pct: total ? Math.round((done / total) * 100) : 0, done: done, total: total } }));
  }

  window.addEventListener("myweek:change", function () { announceDay(); });
  window.addEventListener("myweek:ready", function () {
    announceDay();
    // the Quarter tab's execution reads the same plan as the Days tab
    if (state.quarterRaw) { computeQuarterStats(); renderQuarterGallery(); }
  });

  var reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  var audioCtx = null;
  function playCheckSound() {
    try {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtx) audioCtx = new Ctx();
      if (audioCtx.state === "suspended") audioCtx.resume();
      var t0 = audioCtx.currentTime;
      var osc = audioCtx.createOscillator();
      var gain = audioCtx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(880, t0);
      osc.frequency.exponentialRampToValueAtTime(1320, t0 + 0.1);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.18, t0 + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.18);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.2);
    } catch (e) { /* Web Audio unavailable — fail silently */ }
  }

  // shared tone generator for the rest of the sound effects — a single
  // sine oscillator with an exponential attack/decay envelope
  function playTone(freqFrom, freqTo, duration, volume) {
    try {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtx) audioCtx = new Ctx();
      if (audioCtx.state === "suspended") audioCtx.resume();
      var t0 = audioCtx.currentTime;
      var osc = audioCtx.createOscillator();
      var gain = audioCtx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freqFrom, t0);
      if (freqTo !== freqFrom) osc.frequency.exponentialRampToValueAtTime(freqTo, t0 + duration * 0.6);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(volume, t0 + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(t0);
      osc.stop(t0 + duration + 0.02);
    } catch (e) { /* Web Audio unavailable — fail silently */ }
  }

  function playAddSound() { playTone(520, 760, 0.14, 0.13); }
  function playDeleteSound() { playTone(420, 260, 0.16, 0.12); }
  function playSuccessSound() {
    playTone(660, 660, 0.12, 0.15);
    setTimeout(function () { playTone(880, 880, 0.22, 0.17); }, 110);
  }
  function playStepSound() { playTone(600, 640, 0.07, 0.08); }



  /* ---------------- prayers and azkar fill themselves in (owner, 2026-11-21) ----------------
     Rules (the business logic, in short):
     1. Where you are: the phone's location, named by OpenStreetMap (free, no key) down to
        the neighbourhood. Times for that exact spot from AlAdhan (free, no key), which picks
        the official method of that country by itself. Offline → worked out on the phone
        (js/tools/prayer.js); no location → the last place, else your clock's capital.
     2. Iqama = adhan + the wait in that country's rule (no free API publishes mosque iqama
        times): UAE Fajr 20, Dhuhr 20, Asr 20, Maghrib 5, Isha 20. Editable, kept per country.
     3. Each prayer gets the half hour (on :00 or :30) that the iqama falls in:
        adhan 3:22 + 30 → iqama 3:52 → 3:30–4:00. The real adhan and iqama are written beside it.
     4. Friday: Dhuhr becomes Jumu'ah, a full hour from the half hour before the khutba
        (UAE khutba 12:45 since Jan 2026 → 12:30–1:30).
     5. Morning azkar right after the Fajr half hour; evening azkar right after Asr's
        (15 minutes each by default).
     6. Today and later days only — a past day is what it was. An existing task with the
        prayer's name is used (and timed); a missing one is added once. A prayer whose time
        you changed by hand is left alone. Done tasks are never touched. */
  var PRAYER_KEYS = ["fajr", "dhuhr", "asr", "maghrib", "isha"];
  var PRAYER_AR = { fajr: "الفجر", sunrise: "الشروق", dhuhr: "الظهر", asr: "العصر", maghrib: "المغرب", isha: "العشاء", jumuah: "الجمعة" };
  var PRAYER_EN = { fajr: "Fajr", sunrise: "Sunrise", dhuhr: "Dhuhr", asr: "Asr", maghrib: "Maghrib", isha: "Isha", jumuah: "Jumu'ah" };
  // each country's usual wait from adhan to iqama (by country code); "" = Jumu'ah at Dhuhr's adhan
  // the iqama rule, the capitals and the place to fall back on are shared with My week and /now (js/tools/prayer.js)
  var IQAMA_DEFAULT = window.Prayer.IQAMA_DEFAULT;

  function lsGet(k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }

  // the country the iqama rule follows: the place found, else your clock's country
  function placeCC() { return window.Prayer.placeCC(); }
  function prayerSettings() { return window.Prayer.settings(); }
  function savePrayerSettings(patch) {
    var saved = lsGet("time-prayer") || {}, region = placeCC();
    saved[region] = Object.assign({}, saved[region] || {}, patch.region || {});
    if (patch.on != null) saved.on = patch.on;
    lsSet("time-prayer", saved);
  }

  // where you are: the phone's location (asked at most every 30 minutes), else the last one, else your clock's capital
  var locAsk = null, geoErr = 0; // 1 = blocked by the browser, 2 = off on the device, 3 = took too long
  function prayerPlace(fresh) {
    var saved = lsGet("time-prayer-loc");
    var region = window.Prayer ? window.Prayer.regionOf() : "uae";
    var fallback = window.Prayer.place();
    if (!navigator.geolocation) return Promise.resolve(fallback);
    if (!fresh && saved && saved.region === region && Date.now() - (saved.at || 0) < 30 * 60000) return Promise.resolve(saved);
    // a place picked by hand stays until the phone's own location is asked for
    if (!fresh && saved && saved.manual) return Promise.resolve(saved);
    if (locAsk) return locAsk;
    locAsk = new Promise(function (resolve) {
      var done = false, finish = function (v) { if (!done) { done = true; locAsk = null; resolve(v); } };
      var failed = function (code) { geoErr = code; finish(Object.assign({}, fallback, { failed: true })); };
      setTimeout(function () { failed(3); }, 9000);
      navigator.geolocation.getCurrentPosition(function (pos) {
        // kept on this device rounded to 2 decimals (about a kilometre) with a city-level name: enough for prayer times, not an address
        var here = { lat: +pos.coords.latitude.toFixed(2), lng: +pos.coords.longitude.toFixed(2), region: region, at: Date.now() };
        var old = saved && Math.abs(saved.lat - here.lat) < 0.005 && Math.abs(saved.lng - here.lng) < 0.005 && saved.name ? saved : null;
        (old ? Promise.resolve(old) : placeName(here.lat, here.lng)).then(function (n) {
          if (n) { here.name = n.name; here.cc = n.cc; }
          geoErr = 0;
          lsSet("time-prayer-loc", here);
          finish(here);
        });
      }, function (err) { failed(err && err.code || 2); }, { enableHighAccuracy: true, timeout: 8000, maximumAge: 30 * 60000 });
    });
    return locAsk;
  }

  // what is sent to the outside services (AlAdhan, OpenStreetMap, BigDataCloud): two decimals,
  // about a kilometre, which is all prayer times or a neighbourhood name need
  function coarse(x) { return Math.round(Number(x) * 100) / 100; }

  function getJSON(url, ms) {
    var ctl = window.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctl) ctl.abort(); }, ms || 6000);
    return fetch(url, ctl ? { signal: ctl.signal } : {}).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .finally(function () { clearTimeout(timer); });
  }
  // the name of the spot, city level only (it is kept on this device): OpenStreetMap, else BigDataCloud
  function placeName(lat, lng) {
    var lang = T("en", "ar");
    lat = coarse(lat); lng = coarse(lng);
    return getJSON("https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=10&lat=" + lat + "&lon=" + lng + "&accept-language=" + lang)
      .then(function (d) {
        var a = d.address || {};
        var parts = [a.city || a.town || a.village || a.county, a.state]
          .filter(function (x, i, all) { return x && all.indexOf(x) === i; });
        if (!parts.length) throw new Error("no name");
        return { name: parts.slice(0, 2).join(T(", ", "، ")), cc: String(a.country_code || "").toUpperCase() || null };
      })
      .catch(function () {
        return getJSON("https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=" + lat + "&longitude=" + lng + "&localityLanguage=" + lang)
          .then(function (d) { return { name: [d.city || d.locality, d.countryName].filter(function (x, i, all) { return x && all.indexOf(x) === i; }).join(T(", ", "، ")), cc: d.countryCode || null }; });
      })
      .catch(function () { return null; });
  }
  // that day's times for that spot (js/tools/prayer.js, shared with My week and /now): AlAdhan on this device's
  // clock, kept per day and place; offline → worked out on the phone
  function prayerTimesFor(date, place) { return window.Prayer.timesFor(date, place); }

  function hmToMin(hm) { var p = String(hm).split(":"); return (+p[0]) * 60 + (+p[1]); }
  // "15:22" -> "3:22"; the from–to says ص/م (AM/PM) once, at the end
  function clock12(hm) { var m = hmToMin(hm), h = Math.floor(m / 60) % 12 || 12; return h + ":" + String(m % 60).padStart(2, "0"); }

  // the week card (js/tools/week.js) uses the same place, times and iqama rule
  window.TimePrayer = { place: prayerPlace, timesFor: prayerTimesFor, settings: prayerSettings };

  // the day's times for where you are, for the bar at the top of Today
  var lastPrayer = null; // { date, times, place, set, friday } what the bar shows
  function prayerSync(date) {
    var set = prayerSettings();
    if (!window.Prayer || !set.on || date < todayISO()) { lastPrayer = null; renderPrayerBar(date); return Promise.resolve(); }
    return prayerPlace(false).then(function (place) {
      return prayerTimesFor(date, place).then(function (times) {
        if (state.currentDate !== date) return;
        lastPrayer = { date: date, times: times, place: place, set: prayerSettings(), friday: new Date(date + "T12:00:00").getDay() === 5 };
        renderPrayerBar(date);
      });
    }).catch(function () {});
  }

  function renderPrayerBar(date) {
    var bar = $("#prayerBar");
    if (!bar) return;
    var set = prayerSettings();
    if (!lastPrayer || lastPrayer.date !== date) {
      window.__timePrayer = null;
      window.dispatchEvent(new CustomEvent("time:prayer", { detail: null }));
      bar.hidden = !(!set.on && date >= todayISO());
      if (!bar.hidden) bar.innerHTML = '<button type="button" class="btn btn--ghost btn--sm" data-prayer="on">' + T("🕌 Turn prayer times on", "🕌 شغّل مواقيت الصلاة") + '</button>';
      return;
    }
    var pt = lastPrayer.times, now = new Date(), nowMin = now.getHours() * 60 + now.getMinutes();
    window.__timePrayer = { times: pt, date: date, today: date === todayISO(), friday: lastPrayer.friday,
      names: { fajr: T("Fajr", "الفجر"), sunrise: T("Sunrise", "الشروق"), dhuhr: lastPrayer.friday ? T("Jumu'ah", "الجمعة") : T("Dhuhr", "الظهر"), asr: T("Asr", "العصر"), maghrib: T("Maghrib", "المغرب"), isha: T("Isha", "العشاء") } };
    window.dispatchEvent(new CustomEvent("time:prayer", { detail: window.__timePrayer }));
    var isToday = date === todayISO(), next = null;
    var keys = ["fajr", "sunrise", "dhuhr", "asr", "maghrib", "isha"];
    if (isToday) next = keys.filter(function (k) { return k !== "sunrise" && hmToMin(pt[k]) > nowMin; })[0] || null;
    var name = function (k) { return k === "dhuhr" && lastPrayer.friday ? T(PRAYER_EN.jumuah, PRAYER_AR.jumuah) : T(PRAYER_EN[k], PRAYER_AR[k]); };
    var pl = lastPrayer.place;
    var where = pl.guess ? T(pl.name + " (guess — allow location)", pl.name + " (تقريبي — اسمح بالموقع)")
      : (pl.name || T("your location", "مكانك دلوقتي")) + (pl.manual ? T(" (set by hand)", " (متحدد بإيدك)") : "");
    var src = pt.source === "AlAdhan" ? T("Times: AlAdhan", "المواقيت: AlAdhan") + (pt.method ? " · " + pt.method : "")
      : T("Times: worked out on this phone (offline)", "المواقيت: محسوبة على الموبايل (من غير نت)");
    var rule = IQAMA_DEFAULT[lastPrayer.set.region] ? T("Iqama: " + ({ AE: "UAE", EG: "Egypt", SA: "Saudi" }[lastPrayer.set.region] || lastPrayer.set.region) + " rule", "الإقامة: قاعدة " + ({ AE: "الإمارات", EG: "مصر", SA: "السعودية" }[lastPrayer.set.region] || lastPrayer.set.region))
      : T("Iqama: general rule", "الإقامة: قاعدة عامة");
    bar.hidden = false;
    bar.innerHTML =
      '<div class="prayer-bar__times">' + keys.map(function (k) {
        return '<span class="prayer-bar__t' + (k === next ? " is-next" : "") + (k === "sunrise" ? " is-sun" : "") + '"><small>' + esc(name(k)) + '</small><b>' + clock12(pt[k]) + '</b></span>';
      }).join("") + '</div>' +
      '<div class="prayer-bar__foot"><span title="' + esc(pl.full || "") + '">📍 ' + esc(where) + '<small class="prayer-bar__src">' + esc(src) + ' · ' + esc(rule) + '</small></span>' +
      '<button type="button" class="btn btn--ghost btn--sm" data-prayer="locate">' + T("Update location", "حدّث المكان") + '</button>' +
      '<button type="button" class="btn btn--ghost btn--sm" data-prayer="edit" aria-expanded="false">' + T("⚙️ Iqama times", "⚙️ مواعيد الإقامة") + '</button></div>' +
      '<form class="prayer-bar__set" hidden>' +
        PRAYER_KEYS.map(function (k) {
          return '<label><span>' + esc(T(PRAYER_EN[k], PRAYER_AR[k])) + '</span><input type="number" min="0" max="60" step="1" name="' + k + '" value="' + set[k] + '" /><small>' + T("min", "دقيقة") + '</small></label>';
        }).join("") +
        '<label><span>' + T("Jumu'ah khutba", "خطبة الجمعة") + '</span><input type="time" name="jumuah" value="' + esc(set.jumuah || "") + '" /></label>' +
        '<div class="prayer-bar__btns"><button type="submit" class="btn btn--primary btn--sm">' + T("Save", "حفظ") + '</button>' +
        '<button type="button" class="btn btn--ghost btn--sm" data-prayer="off">' + T("Turn off", "اقفلها") + '</button></div>' +
        '<p class="muted prayer-bar__hint">' + T("Minutes from adhan to iqama at your mosque. Each prayer gets 30 minutes, from about 10 minutes before the iqama.",
          "الدقايق من الأذان للإقامة في مسجدك. كل صلاة بتاخد 30 دقيقة، من قبل الإقامة بحوالي 10 دقايق.") + '</p>' +
      '</form>';
  }

  /* The prayer card, folded to one line by default (owner, 2026-12-21): the next prayer and how
     long until it, kept live by the page's one-second tick. A tap opens the whole card (the sky,
     the six times, the place and its buttons) and the choice is kept on this device. */
  function prayerPeekText() {
    var set = prayerSettings();
    if (!set.on) return T("🕌 Prayer times are off", "🕌 مواقيت الصلاة مقفولة");
    if (!lastPrayer || !lastPrayer.times) return T("🕌 Prayer times", "🕌 مواقيت الصلاة");
    var pt = lastPrayer.times, now = new Date(), nowMin = now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;
    var keys = ["fajr", "dhuhr", "asr", "maghrib", "isha"], next = null, at = 0;
    for (var i = 0; i < keys.length; i++) { if (hmToMin(pt[keys[i]]) > nowMin) { next = keys[i]; at = hmToMin(pt[next]); break; } }
    if (!next) { next = "fajr"; at = hmToMin(pt.fajr) + 1440; } // after Isha: tomorrow's Fajr, near enough today's
    var name = next === "dhuhr" && lastPrayer.friday ? T(PRAYER_EN.jumuah, PRAYER_AR.jumuah) : T(PRAYER_EN[next], PRAYER_AR[next]);
    var left = Math.max(0, Math.ceil(at - nowMin)), h = Math.floor(left / 60), m = left % 60;
    var inTxt = left < 1 ? T("now", "دلوقتي") : T("in " + (h ? h + "h " : "") + m + "m", "بعد " + (h ? h + "س " : "") + m + "د");
    return "🕌 " + name + " " + clock12(pt[next]) + " · " + inTxt;
  }
  function updatePrayerPeek() {
    var out = $("#prayerPeekText");
    if (!out) return;
    var text = prayerPeekText();
    if (out.textContent !== text) out.textContent = text;
  }
  function setPrayerOpen(open, save) {
    var card = $("#todayPrayers"), btn = $("#prayerPeek");
    if (!card || !btn) return;
    card.classList.toggle("is-open", open);
    btn.setAttribute("aria-expanded", String(open));
    if (save) remember("prayer-open", open ? "1" : null);
    // the sky (time-sky.js) sizes itself off its box: it was 0×0 while folded
    if (open) requestAnimationFrame(function () { window.dispatchEvent(new Event("resize")); });
  }
  window.addEventListener("time:prayer", updatePrayerPeek);
  $("#prayerPeek").addEventListener("click", function () {
    setPrayerOpen(this.getAttribute("aria-expanded") !== "true", true);
  });
  setPrayerOpen(recall("prayer-open", null) === "1", false);

  /* when the location can't be read: say where to allow it for this browser and device,
     open the Mac's own setting when the Mac has it off, or let the place be typed in */
  function geoHelp(code) {
    var bar = $("#prayerBar"); if (!bar) return;
    var box = document.getElementById("geoHelp");
    if (!code) { if (box) box.remove(); return; }
    if (!box) { box = document.createElement("div"); box.id = "geoHelp"; box.className = "geo-help"; bar.parentNode.insertBefore(box, bar.nextSibling); }
    var ua = navigator.userAgent, ios = /iPhone|iPad|iPod/.test(ua) || (/Mac/.test(ua) && navigator.maxTouchPoints > 1);
    var mac = !ios && /Mac/.test(ua), edge = /Edg\//.test(ua), safari = /Safari/.test(ua) && !/Chrome|Chromium|Edg\//.test(ua);
    var app = edge ? "Microsoft Edge" : safari ? "Safari" : "Google Chrome";
    var steps;
    if (code === 1 && ios) steps = [
      T("Open the iPhone <b>Settings</b> app → <b>Privacy & Security</b> → <b>Location Services</b> → make sure it's on.", "افتح <b>الإعدادات</b> في الآيفون ← <b>الخصوصية والأمان</b> ← <b>خدمات الموقع</b> ← اتأكد إنها شغالة."),
      T("In the same list: <b>Safari Websites</b> → <b>While Using the App</b>.", "في نفس القايمة: <b>مواقع Safari</b> ← <b>أثناء استخدام التطبيق</b>."),
      T("Back in Safari on this page: tap <b>aA</b> → <b>Website Settings</b> → <b>Location</b> → <b>Allow</b>.", "ارجع للصفحة في Safari: دوس <b>aA</b> ← <b>إعدادات الموقع الإلكتروني</b> ← <b>الموقع</b> ← <b>سماح</b>.")];
    else if (code === 1 && safari) steps = [
      T("Top menu: <b>Safari</b> → <b>Settings for ahmedtarek.tech…</b>", "من القايمة اللي فوق: <b>Safari</b> ← <b>Settings for ahmedtarek.tech…</b>"),
      T("<b>Location</b> → <b>Allow</b>, then press <b>Try again</b> below.", "<b>Location</b> ← <b>Allow</b>، وبعدين دوس <b>جرّب تاني</b> تحت.")];
    else if (code === 1) steps = [
      T("Click the <b>🔒 lock</b> (or <b>ⓘ</b>) at the left of the address bar, where it says ahmedtarek.tech.", "دوس على <b>🔒 القفل</b> (أو <b>ⓘ</b>) على شمال شريط العنوان، جنب ahmedtarek.tech."),
      T("Find <b>Location</b> and switch it to <b>Allow</b>.", "دوّر على <b>Location / الموقع</b> وخليها <b>Allow / سماح</b>."),
      T("Press <b>Try again</b> below (or reload the page).", "دوس <b>جرّب تاني</b> تحت (أو اعمل reload للصفحة).")];
    else if (mac) steps = [
      T("Your Mac has location off for " + app + ". Press the button below — it opens the Mac's Location Services.", "الماك قافل الموقع عن " + app + ". دوس الزرار اللي تحت، هيفتحلك إعدادات خدمات الموقع في الماك."),
      T("Turn on <b>Location Services</b>, then turn on <b>" + app + "</b> in the list.", "شغّل <b>Location Services</b>، وبعدين شغّل <b>" + app + "</b> في القايمة."),
      T("Come back and press <b>Try again</b>.", "ارجع هنا ودوس <b>جرّب تاني</b>.")];
    else steps = [
      T("Turn on your device's location, then press <b>Try again</b>.", "شغّل الموقع في جهازك، وبعدين دوس <b>جرّب تاني</b>."),
      T("Or type your area below.", "أو اكتب منطقتك تحت.")];
    box.innerHTML = '<button type="button" class="iconbtn geo-help__x" data-geo="close" aria-label="' + T("Close", "قفل") + '">✕</button>' +
      '<h4>📍 ' + (code === 1 ? T("Location is blocked for this site", "الموقع مقفول للموقع ده") : T("Couldn't get your location", "مقدرتش أجيب مكانك")) + '</h4>' +
      '<ol>' + steps.map(function (x) { return '<li>' + x + '</li>'; }).join("") + '</ol>' +
      '<div class="geo-help__btns">' +
        (mac && code !== 1 ? '<a class="btn btn--primary btn--sm" href="x-apple.systempreferences:com.apple.preference.security?Privacy_LocationServices">⚙️ ' + T("Open Mac location settings", "افتح إعدادات الموقع في الماك") + '</a>' : '') +
        '<button type="button" class="btn btn--primary btn--sm" data-geo="retry">🔄 ' + T("Try again", "جرّب تاني") + '</button></div>' +
      '<form class="geo-help__find"><label>' + T("Or type your area / city:", "أو اكتب منطقتك أو مدينتك:") + '</label>' +
        '<div><input name="q" placeholder="' + T("e.g. Al Barsha, Dubai", "مثلاً: البرشاء، دبي") + '" autocomplete="off"><button type="submit" class="btn btn--ghost btn--sm">' + T("Search", "دوّر") + '</button></div>' +
        '<ul class="geo-help__res"></ul></form>';
    box.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
  document.addEventListener("click", function (ev) {
    var g = ev.target.closest && ev.target.closest("[data-geo]");
    if (!g) return;
    if (g.dataset.geo === "close") { geoHelp(0); return; }
    if (g.dataset.geo === "retry") { var lb = document.querySelector('#prayerBar [data-prayer="locate"]'); if (lb) lb.click(); return; }
    if (g.dataset.geo === "pick") {
      var r = JSON.parse(g.dataset.place);
      var region = window.Prayer ? window.Prayer.regionOf() : "uae";
      lsSet("time-prayer-loc", { lat: window.Prayer.coarse(r.lat), lng: window.Prayer.coarse(r.lng), name: r.city || r.name, cc: r.cc, region: region, at: Date.now(), manual: true });
      geoHelp(0);
      toast(T("📍 Set to " + r.name + " — prayer times updated ✓", "📍 اتظبط على " + r.name + " — المواقيت اتحدّثت ✓"));
      refreshPrayers();
    }
  });
  document.addEventListener("submit", function (ev) {
    var f = ev.target;
    if (!f.classList || !f.classList.contains("geo-help__find")) return;
    ev.preventDefault();
    var q = f.elements.q.value.trim(), list = f.querySelector(".geo-help__res");
    if (q.length < 2) return;
    list.innerHTML = '<li class="muted">' + T("Searching…", "بدوّر…") + '</li>';
    fetch("https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=6&accept-language=" + T("en", "ar") + "&q=" + encodeURIComponent(q))
      .then(function (r) { return r.json(); })
      .then(function (rows) {
        if (!rows.length) { list.innerHTML = '<li class="muted">' + T("Nothing found — try the city name", "ملقتش حاجة — جرّب اسم المدينة") + '</li>'; return; }
        list.innerHTML = rows.map(function (x) {
          var a = x.address || {};
          var name = [a.neighbourhood || a.suburb || a.quarter, a.city || a.town || a.village || a.state].filter(Boolean).join(T(", ", "، ")) || x.name || x.display_name.split(",")[0];
          var place = { lat: +(+x.lat).toFixed(2), lng: +(+x.lon).toFixed(2), name: name, city: [a.city || a.town || a.village || a.county, a.state].filter(function (v, i, all) { return v && all.indexOf(v) === i; }).join(T(", ", "، ")) || name, cc: String(a.country_code || "").toUpperCase() || null };
          return '<li><button type="button" data-geo="pick" data-place="' + esc(JSON.stringify(place)) + '"><b>' + esc(name) + '</b><small>' + esc(x.display_name) + '</small></button></li>';
        }).join("");
      })
      .catch(function () { list.innerHTML = '<li class="muted">' + T("Search failed — check the internet", "البحث وقع — اتأكد من النت") + '</li>'; });
  });

  document.addEventListener("click", function (ev) {
    var b = ev.target.closest && ev.target.closest("[data-prayer]");
    if (!b || !$("#prayerBar").contains(b)) return;
    var what = b.dataset.prayer;
    if (what === "edit") {
      var f = $("#prayerBar .prayer-bar__set");
      f.hidden = !f.hidden; b.setAttribute("aria-expanded", String(!f.hidden));
      return;
    }
    if (what === "locate") {
      busy(b, true);
      // blocked already: asking again shows nothing, so say how to allow it
      var perm = navigator.permissions && navigator.permissions.query ? navigator.permissions.query({ name: "geolocation" }).then(function (r) { return r.state; }).catch(function () { return ""; }) : Promise.resolve("");
      perm.then(function (state0) {
        if (state0 === "denied") { geoErr = 1; geoHelp(1); return; }
        return prayerPlace(true).then(function (p) {
          if (p.failed || p.guess) { geoHelp(geoErr || 2); return; }
          geoHelp(0);
          toast(T("📍 You're in " + (p.name || "this spot") + " — prayer times updated ✓", "📍 إنت في " + (p.name || "المكان ده") + " — المواقيت اتحدّثت ✓"));
          return refreshPrayers();
        });
      }).finally(function () { busy(b, false); });
      return;
    }
    if (what === "off" || what === "on") {
      savePrayerSettings({ on: what === "on" });
      refreshPrayers();
    }
  });
  document.addEventListener("submit", function (ev) {
    var f = ev.target;
    if (!f.classList || !f.classList.contains("prayer-bar__set")) return;
    ev.preventDefault();
    var v = {};
    PRAYER_KEYS.forEach(function (k) { v[k] = Math.max(0, Math.min(60, Math.round(Number(f.elements[k].value) || 0))); });
    v.jumuah = f.elements.jumuah.value || "";
    savePrayerSettings({ region: v });
    toast(T("Iqama times saved ✓", "مواعيد الإقامة اتحفظت ✓"));
    refreshPrayers();
  });

  /* ---------------- drag to reorder ----------------
     Pointer Events (not the HTML5 drag-and-drop API) so this works with a
     finger on a phone, not just a mouse — native dragstart/dragover never
     fire from a touchscreen. */

  function makeReorderable(opts) {
    var state = null;

    opts.listEl.addEventListener("pointerdown", function (ev) {
      var handle = ev.target.closest(opts.handleSelector);
      var row = handle && handle.closest(opts.rowSelector);
      if (!row) return;
      ev.preventDefault();
      state = { id: Number(row.dataset.id), el: row, pointerId: ev.pointerId };
      row.classList.add(opts.draggingClass);
      try { handle.setPointerCapture(ev.pointerId); } catch (e) {}
    });

    opts.listEl.addEventListener("pointermove", function (ev) {
      if (!state || ev.pointerId !== state.pointerId) return;
      var overEl = document.elementFromPoint(ev.clientX, ev.clientY);
      var over = overEl && overEl.closest(opts.rowSelector);
      if (!over || over === state.el || over.parentElement !== opts.listEl) return;
      var rect = over.getBoundingClientRect();
      var before = (ev.clientY - rect.top) < rect.height / 2;
      opts.listEl.insertBefore(state.el, before ? over : over.nextSibling);
    });

    function finish(ev) {
      if (!state || (ev && ev.pointerId !== state.pointerId)) return;
      state.el.classList.remove(opts.draggingClass);
      // a list can hold things that aren't rows (a note above the cards, the
      // "add" form below them) — those have no id and must not enter the order
      var ids = Array.prototype.slice.call(opts.listEl.children)
        .filter(function (el) { return el.matches(opts.rowSelector); })
        .map(function (el) { return Number(el.dataset.id); });
      state = null;
      if (opts.onReorder) opts.onReorder(ids);
      else api(opts.apiUrl, { method: "PATCH", body: { ids: ids } }).catch(opts.onError);
    }
    opts.listEl.addEventListener("pointerup", finish);
    opts.listEl.addEventListener("pointercancel", finish);
  }

  function burstConfetti(count) {
    var colors = ["#91A3C9", "#FA968B", "#34d399", "#f59e0b", "#F47F72"];
    for (var i = 0; i < (count || 18); i++) {
      var piece = document.createElement("div");
      piece.className = "confetti-piece";
      piece.style.left = Math.random() * 100 + "vw";
      piece.style.background = colors[i % colors.length];
      piece.style.borderRadius = Math.random() > 0.5 ? "50%" : "2px";
      piece.style.animationDelay = (Math.random() * 0.3) + "s";
      document.body.appendChild(piece);
      (function (el) { setTimeout(function () { el.remove(); }, 1900); })(piece);
    }
  }

  /* ---------------- quarterly goals ---------------- */

  function loadQuarters() {
    return api("/api/quarters").then(function (data) {
      state.quarters = data.quarters || [];
      renderQuarterGallery();
      fillCopyFrom(); // the "start it from an earlier cycle" list

      if (!state.quarters.length) {
        state.selectedQuarterId = null;
        state.quarterDetail = null;
        renderQuarter(null);
        updateCountdown();
        return;
      }
      // the one you last opened wins over the one today happens to fall in
      var today = todayISO();
      var saved = parseInt(recall("quarter-id", ""), 10);
      var pick = (!isNaN(saved) && state.quarters.filter(function (q) { return q.id === saved; })[0])
        || state.quarters.filter(function (q) { return q.start_date <= today && today <= q.end_date; })[0]
        || state.quarters[0];
      state.selectedQuarterId = pick.id;
      remember("quarter-id", String(pick.id));
      return loadQuarterDetail(pick.id);
    }).catch(function (e) { toast(e.message, true); });
  }

  /* ---------------- quarters gallery: pick one card to open its detail view ---------------- */

  /* Every quarter's average, on the same rule and from the same days the Days
     tab uses: a day counts only if it has a plan, its figure is the share of its
     planned minutes ticked in My week (a day before the plan: its to-do list's
     tasks done), and a quarter's days start where the plan starts. The quarter's
     figure is the mean of those days. One request covers the whole span rather
     than one per quarter — /api/tasks?stats=1 only returns days that have tasks. */
  function loadQuarterStats() {
    var qs = state.quarters || [];
    if (!qs.length) {
      state.quarterStats = null;
      state.quarterRaw = null;
      $("#quartersSummary").hidden = true;
      return Promise.resolve();
    }
    var span = allQuartersSpan();
    return Promise.all([
      api("/api/tasks?stats=1&from=" + span.from + "&to=" + span.to),
      api("/api/goals?by_quarter=1"),
    ]).then(function (results) {
      var goalsByQuarter = {};
      (results[1].goals || []).forEach(function (g) {
        (goalsByQuarter[g.quarter_id] = goalsByQuarter[g.quarter_id] || []).push(g);
      });
      state.quarterRaw = { stats: results[0].stats || [], goalsByQuarter: goalsByQuarter, from: span.from, to: span.to };
      computeQuarterStats();
      renderQuarterGallery();
    }).catch(function (e) { toast(e.message, true); });
  }

  // a quarter's days as the Days tab shows them: from the plan's first day when the plan starts inside it
  function quarterDays(q) {
    var qf = String(q.start_date).slice(0, 10), qt = String(q.end_date).slice(0, 10);
    var MW = window.MyWeek, planFrom = MW && MW.start;
    if (planFrom && qf < planFrom && planFrom <= qt) qf = planFrom;
    return { from: qf, to: qt };
  }

  function computeQuarterStats() {
    var raw = state.quarterRaw, qs = state.quarters || [];
    if (!raw) return;
    var stats = planStats(raw.stats, raw.from, raw.to);
    var today = todayISO();
    var byId = {};
    qs.forEach(function (q) {
      var r = quarterDays(q);
      var sum = 0, tracked = 0;
      stats.forEach(function (st) {
        var d = String(st.date).slice(0, 10);
        if (d < r.from || d > r.to || !st.total) return;
        sum += Math.round((st.done / st.total) * 100);
        tracked++;
      });
      byId[q.id] = {
        avg: tracked ? Math.round(sum / tracked) : 0,
        tracked: tracked,
        days: daysBetween(r.from, r.to),
        // Goals reached, the same target-weighted sum the bar inside a quarter
        // shows, so the two can never disagree. A quarter that hasn't started
        // gets none: its goals at 0% aren't a result yet.
        goals: String(q.start_date).slice(0, 10) <= today ? combinedGoalsPct(raw.goalsByQuarter[q.id]) : null,
      };
    });
    // the headline is the mean of the quarters that have anything in them, so
    // an untouched future quarter can't drag the number toward zero
    var withData = qs.filter(function (q) { return byId[q.id].tracked; });
    var withGoals = qs.filter(function (q) { return byId[q.id].goals != null; });
    state.quarterStats = {
      byId: byId,
      avg: withData.length
        ? Math.round(withData.reduce(function (a, q) { return a + byId[q.id].avg; }, 0) / withData.length)
        : 0,
      goalsAvg: withGoals.length
        ? Math.round(withGoals.reduce(function (a, q) { return a + byId[q.id].goals; }, 0) / withGoals.length)
        : null,
      goalsCounted: withGoals.length,
      counted: withData.length,
      trackedDays: qs.reduce(function (a, q) { return a + byId[q.id].tracked; }, 0),
    };
  }

  function daysBetween(from, to) {
    return Math.round((new Date(to + "T00:00:00Z") - new Date(from + "T00:00:00Z")) / 86400000) + 1;
  }

  function renderQuartersSummary() {
    var st = state.quarterStats;
    var box = $("#quartersSummary");
    if (!st || !state.quarters.length) { box.hidden = true; return; }
    box.hidden = false;

    $("#quartersAvgValue").textContent = st.avg + "%";
    $("#quartersAvgSub").textContent = T("of each day's plan done, on average · " + plural(st.counted, "quarter"), "من خطة كل يوم اتعملت، في المتوسط · " + I18N.N(st.counted, "quarter", "quarters", ["ربع سنة واحد", "ربعين", "أرباع", "ربع"]));
    $("#quartersGoalsValue").textContent = st.goalsAvg == null ? "—" : st.goalsAvg + "%";
    $("#quartersGoalsSub").textContent = st.goalsAvg == null
      ? T("no goals set yet", "لسه مفيش أهداف")
      : T("of goals reached · " + plural(st.goalsCounted, "quarter"), "من الأهداف اتحققت · " + I18N.N(st.goalsCounted, "quarter", "quarters", ["ربع سنة واحد", "ربعين", "أرباع", "ربع"]));
    $("#quartersDaysValue").textContent = st.trackedDays;
    $("#quartersDaysSub").textContent = T("across " + plural(state.quarters.length, "quarter"), "على مدار " + I18N.N(state.quarters.length, "quarter", "quarters", ["ربع سنة واحد", "ربعين", "أرباع", "ربع"]));

    var best = null;
    state.quarters.forEach(function (q) {
      var s = st.byId[q.id];
      if (s && s.tracked && (!best || s.avg > best.s.avg)) best = { q: q, s: s };
    });
    $("#quartersBestValue").textContent = best ? best.s.avg + "%" : "—";
    $("#quartersBestSub").textContent = best ? best.q.name : T("no tracked days yet", "لسه مفيش أيام متسجلة");

    // oldest first — a trend line that ran newest-to-oldest would read backwards
    var today = todayISO();
    var points = state.quarters.slice().reverse().map(function (q) {
      var s = st.byId[q.id] || { avg: 0, tracked: 0, days: 0 };
      return {
        id: q.id, name: q.name, avg: s.avg, tracked: s.tracked, days: s.days,
        goals: s.goals == null ? null : s.goals,
        isCurrent: q.start_date <= today && today <= q.end_date,
      };
    });
    window.renderQuartersChart($("#quartersChart"), $("#quartersChartTip"), points, { avg: st.avg });
  }

  function quarterMeasureHtml(label, pct, kind) {
    return '<div class="quarter-card__measure quarter-card__measure--' + kind + '">' +
      '<div class="quarter-card__avg-row"><span>' + label + '</span><b>' + (pct == null ? "—" : pct + "%") + '</b></div>' +
      '<div class="quarter-card__bar"><div class="quarter-card__fill' + (pct != null && pct >= 100 ? ' quarter-card__fill--done' : '') +
        '" style="width:' + (pct || 0) + '%"></div></div>' +
    '</div>';
  }

  function renderQuarterGallery() {
    $("#noQuarters").hidden = state.quarters.length > 0;
    var today = todayISO();
    var box = $("#quarterGallery");
    box.innerHTML = state.quarters.map(function (q) {
      var badge = today < q.start_date ? '<span class="badge badge--muted">' + T("Upcoming", "جاي") + '</span>'
        : today > q.end_date ? '<span class="badge badge--muted">' + T("Past", "فات") + '</span>'
        : '<span class="badge badge--good">' + T("Current", "الحالي") + '</span>';
      var s = state.quarterStats && state.quarterStats.byId[q.id];
      return '<div class="quarter-card" data-id="' + q.id + '">' +
        '<div class="quarter-card__top"><span class="quarter-card__name">' + esc(q.name) + '</span>' + badge + '</div>' +
        '<div class="quarter-card__dates">' + fmtDate(q.start_date) + ' – ' + fmtDate(q.end_date) + '</div>' +
        (s ?
          '<div class="quarter-card__avg">' +
            quarterMeasureHtml(T("Execution", "التنفيذ"), s.tracked ? s.avg : null, "exec") +
            quarterMeasureHtml(T("Goals", "الأهداف"), s.goals, "goals") +
            '<div class="quarter-card__foot">' +
              (s.tracked ? T(s.tracked + ' of ' + s.days + ' days tracked', s.tracked + ' من ' + s.days + ' يوم متسجل') : T('nothing logged yet', 'لسه مفيش حاجة متسجلة')) +
            '</div>' +
          '</div>'
          : '') +
      '</div>';
    }).join("");
    box.querySelectorAll(".quarter-card").forEach(function (card) {
      card.addEventListener("click", function () {
        var id = Number(card.dataset.id);
        state.selectedQuarterId = id;
        remember("quarter-id", String(id));
        loadQuarterDetail(id).then(function () { showQuarterDetailView(); });
      });
    });
    renderQuartersSummary();
  }

  function showQuarterGallery() {
    $("#quarterGalleryView").hidden = false;
    $("#quarterDetailView").hidden = true;
    remember("quarter-view", "gallery");
    renderQuarterGallery(); // paint from what's cached, then refresh in the background
    loadQuarterStats();
  }

  function showQuarterDetailView() {
    $("#quarterGalleryView").hidden = true;
    $("#quarterDetailView").hidden = false;
    remember("quarter-view", "detail");
  }

  // opening the tab lands where you left it — the gallery, or the quarter you opened
  function restoreQuarterView() {
    if (recall("quarter-view", "gallery") === "detail" && state.quarterDetail) showQuarterDetailView();
    else showQuarterGallery();
  }

  $("#btnBackToQuarters").addEventListener("click", showQuarterGallery);

  // the plan's rhythm (hours a day per track, weekend) rides along, for due dates
  function loadPlanState() {
    return api("/api/tasks?plan=state").then(function (r) { state.planState = r.state || null; }).catch(function () { state.planState = state.planState || null; });
  }

  function loadQuarterDetail(id) {
    return Promise.all([api("/api/quarters?id=" + id + "&today=" + todayISO()), loadPlanState()]).then(function (res) {
      var data = res[0];
      state.quarterDetail = data;
      weekLogged(data);
      renderQuarter(data);
      updateCountdown();
      applyLongRun(); // the plan's state came with it: its goal is a rung of the ladder
    }).catch(function (e) { toast(e.message, true); });
  }

  /* ---------------- Logged hours, from My week (owner, 2026-12-21) ----------------
     The old to-do list wrote tasks.actual_hours; nothing does any more. A category's Logged hours
     (and its burn-up line, and the Analytics hours) are now its My week blocks ticked ✓ — the same
     ticks the Days tab's Execution % is made of, so the numbers agree. Which blocks count is the
     category's week_cats (chips in the Edit quarter form), or a guess from its name. Days before
     My week began keep the hours the server counted from tasks. Needs MyWeek.byCat(date) →
     { cat: { plan, done } } in minutes (js/tools/week.js); without it the server's numbers stand. */

  // the My week categories a quarter category can count (week.js CAT); the labels are a fallback for MyWeek.cats()
  var WEEK_CATS = [
    ["product", "🛠️", "Product", "المنتج"], ["system", "⚙️", "Business system", "سيستم البيزنس"], ["content", "🎥", "Media", "ميديا"],
    ["agents", "🤖", "AI agents", "AI Agents"], ["plan", "📋", "Planning", "التخطيط"], ["biz", "💼", "Open business time", "وقت بيزنس مفتوح"],
    ["bizall", "💼", "Business (all)", "البيزنس (كله)"], ["job", "🎯", "Job search", "البحث عن وظيفة"], ["client", "🤝", "Client meetings", "مواعيد العملاء"],
    ["udacity", "🎓", "Udacity", "يوداسيتي"], ["office", "🏢", "Part-time job", "البارت تايم"], ["fulljob", "💼", "Full-time job", "الوظيفة الفول تايم"],
    ["learn", "🧠", "Learning", "تعلّم"], ["deen", "🕌", "Islamic", "دين"], ["fitness", "🏋️", "Fitness", "رياضة"]
  ];
  var WEEK_CAT_GUESS = [
    [/job.?(search|hunt)|applications?|interview|\bcv\b|resume|career|وظيف/i, ["job"]],
    [/product|bug|feature|app\b|منتج/i, ["product"]],
    [/system|operation|automat|\bops\b|سيستم|تشغيل/i, ["system"]],
    [/media|content|brand|video|youtube|linkedin|social|audience|ميديا|محتوى|براند/i, ["content"]],
    [/udacity|يوداسيتي/i, ["udacity"]],
    [/learn|study|course|read|book|english|skill|تعلم|تعلّم|كورس/i, ["learn"]],
    [/agent/i, ["agents"]],
    [/client|meeting|teach|tutor|lesson|عميل|عملاء|تدريس|حصص|درّس|درس/i, ["client"]],
    [/business|biz|startup|company|sales|cash|بيزنس/i, ["product", "system", "biz", "plan"]],
    [/part.?time|office|بارت/i, ["office"]], [/full.?time|فول/i, ["fulljob"]],
    [/fitness|gym|sport|health|رياضة|جيم/i, ["fitness"]], [/deen|islam|quran|دين|قرآن/i, ["deen"]],
    [/plan|تخطيط/i, ["plan"]]
  ];
  function guessWeekCats(name) {
    for (var i = 0; i < WEEK_CAT_GUESS.length; i++) if (WEEK_CAT_GUESS[i][0].test(name || "")) return WEEK_CAT_GUESS[i][1].slice();
    return [];
  }
  function weekCatsFor(c) { return c.week_cats && c.week_cats.length ? c.week_cats : guessWeekCats(c.name); }
  function weekCatLabel(k) {
    var row = WEEK_CATS.filter(function (x) { return x[0] === k; })[0];
    return row ? row[1] + " " + T(row[2], row[3]) : k;
  }

  function weekLogged(data) {
    var MW = window.MyWeek;
    if (!data || !data.quarter || !MW || !MW.loaded || !MW.loaded() || typeof MW.byCat !== "function" || !MW.start) return false;
    var qFrom = String(data.quarter.start_date).slice(0, 10), qTo = String(data.quarter.end_date).slice(0, 10), today = todayISO();
    var to = qTo < today ? qTo : today, from = qFrom > MW.start ? qFrom : MW.start, days = {};
    for (var d = from; d <= to; d = addDays(d, 1)) { var t = MW.byCat(d); if (t) days[d] = t; }
    (data.categories || []).forEach(function (c) {
      var p = c.progress;
      if (!p) return;
      if (!p.server) p.server = { actual: p.actual, timeline: p.timeline || [], pace: p.pace };
      var keys = weekCatsFor(c), inc = {}, prev = 0;
      // the server's hours, only for the days before My week began
      p.server.timeline.forEach(function (x) {
        var add = Number(x.cumulative) - prev; prev = Number(x.cumulative);
        if (x.date < MW.start && add > 0) inc[x.date] = (inc[x.date] || 0) + add;
      });
      Object.keys(days).forEach(function (day) {
        /* Client meetings (audit G5): a lesson counts once its record exists on the client's page, the same hours the
           admin's "taught" adds up; its 15-min prep stays in the day's plan but is not taught time (prep). */
        var h = 0; keys.forEach(function (k) { var x = days[day][k]; if (x) h += Math.max(0, (Number(x.done) || 0) - (k === "client" ? Number(x.prep) || 0 : 0)) / 60; });
        if (h > 0) inc[day] = (inc[day] || 0) + h;
      });
      var run = 0;
      p.timeline = Object.keys(inc).sort().map(function (day) { run += inc[day]; return { date: day, cumulative: Math.round(run * 100) / 100 }; });
      p.actual = Math.round(run * 100) / 100;
      p.remaining = Math.max((Number(p.target) || 0) - p.actual, 0);
      var wk = Number(c.weekly_hours) || 0, exp = Number(p.expectedToDate) || 0;
      if (p.server.pace !== "not-started") p.pace = p.actual + 1e-9 < exp - wk * 0.5 ? "behind" : p.actual > exp + wk * 0.5 ? "ahead" : "on-track";
      p.weekKeys = keys;
    });
    data.fromWeek = true;
    return true;
  }
  // a block ticked in Today or My week moves the quarter's Logged hours with it
  function weekLoggedAgain() {
    if (!state.quarterDetail || !weekLogged(state.quarterDetail)) return;
    if (state.view === "quarter" && !$("#quarterDetailView").hidden || state.view === "analytics") renderQuarter(state.quarterDetail);
  }
  var weekLoggedTimer;
  window.addEventListener("myweek:change", function () { clearTimeout(weekLoggedTimer); weekLoggedTimer = setTimeout(weekLoggedAgain, 400); });
  window.addEventListener("myweek:ready", weekLoggedAgain);

  var PACE_LABEL = { ahead: T("Ahead", "سابق"), "on-track": T("On track", "ماشي تمام"), behind: T("Behind", "متأخر"), "not-started": T("Not started", "لسه ما بدأش") };
  var PACE_CLASS = { ahead: "badge--good", "on-track": "badge--muted", behind: "badge--danger", "not-started": "badge--muted" };
  var PACE_DONUT_COLOR = { ahead: "#1fa876", "on-track": "#91A3C9", behind: "#e2586a", "not-started": "#5f6b7d" };
  // Categorical palette led by the site's blurple accent. Every hue sits at a
  // similar mid lightness so the same swatch reads on the white ground and on
  // the dark one, without a per-theme second palette.
  var CATEGORY_PALETTE = ["#879AC4", "#3aa682", "#c98a2b", "#6A82B6", "#C46E64", "#4F689F", "#d1704f", "#8b8fa3"];
  var GOAL_STATUS_LABEL = { done: T("Completed", "خلصت"), "in-progress": T("In progress", "شغال عليه"), "not-started": T("Not started", "لسه ما بدأش") };
  var GOAL_STATUS_COLOR = { done: "#1fa876", "in-progress": "#91A3C9", "not-started": "#5f6b7d" };

  function fmtNum(n) {
    n = Number(n) || 0;
    return Number.isInteger(n) ? String(n) : n.toFixed(1);
  }

  function goalPct(g) {
    return Number(g.target) > 0 ? Math.max(0, Math.min(100, Math.round((Number(g.current) / Number(g.target)) * 100))) : 0;
  }

  // weighted by target, so a 500-target goal counts more than a 10-target one —
  // more representative of real progress than a plain average of percentages
  function combinedGoalsPct(goals) {
    if (!goals || !goals.length) return null;
    var sumCurrent = 0, sumTarget = 0;
    // (2027-01-01 audit) each goal counts up to its own target, so one goal done twice over cannot hide the others
    goals.forEach(function (g) { var t = Number(g.target) || 0; sumCurrent += Math.max(0, Math.min(t, Number(g.current) || 0)); sumTarget += t; });
    return sumTarget > 0 ? Math.min(100, Math.round((sumCurrent / sumTarget) * 100)) : 0;
  }

  function overallBarHtml(pct, label, dataId) {
    return '<div class="goals-overall"' + (dataId != null ? ' data-cat-id="' + dataId + '"' : '') + '>' +
      '<div class="goals-overall__top"><span>' + esc(label) + '</span><span class="goals-overall__pct">' + pct + '%</span></div>' +
      '<div class="goal-row__bar"><div class="goal-row__fill' + (pct >= 100 ? ' goal-row__fill--done' : '') +
        '" style="width:' + pct + '%"></div></div>' +
    '</div>';
  }

  /* ---------------- due dates from the plan, in series ----------------
     The plan's four tracks run one after another across the quarter (the same
     stretches as the Plan tab's "In series" popup: working days between the
     quarter's dates, the weekend out, each track's share by its hours a day).
     Inside a track's stretch, the goals of its categories — the ones not
     hidden, in the All-goals order — split the days equally, and each goal is
     due on the day its share ends (owner, 2026-10-21: "distribute as days,
     then depends on order in all goals non hidden add days, so this will be
     the due date"). */
  var TRACK_KEYS = ["biz", "brand", "job", "learn"];
  var TRACK_NAME = { biz: T("Business", "البيزنس"), brand: T("Branding", "البراند"), job: T("Job", "الوظيفة"), learn: T("Learning", "التعلّم") };
  var TRACK_COLOR = { biz: "#e0652f", brand: "#15966b", job: "#5570AB", learn: "#d99a00" };
  var TRACK_WORDS = { biz: /business|biz|startup|company|product|cashflow|sales|client/i, brand: /brand|content|linkedin|youtube|social|writing|audience/i, job: /job|work|career|interview|applications?|cv|resume/i, learn: /learn|study|course|read|book|skill|english/i };
  // the plan's own starting numbers, per phase, for when it has not been saved yet
  var PLAN_DEFAULT_HOURS = { 1: { biz: 5, brand: 3, job: 2.5, learn: 1.5 }, 2: { biz: 2, brand: 1.5, job: 8, learn: 0.5 }, 3: { biz: 2.5, brand: 1, job: 8, learn: 0.5 }, 4: { biz: 6, brand: 4, job: 0, learn: 2 } };
  var PLAN_PHASE_NAME = { 1: T("Job hunt and building the business", "تدوير على وظيفة وبناء البيزنس"), 2: T("Job and business together", "الوظيفة والبيزنس مع بعض"), 3: T("Job, with the team running", "الوظيفة، والفريق شغال"), 4: T("Business full-time", "البيزنس فول تايم") };

  function guessTrack(name) {
    for (var i = 0; i < TRACK_KEYS.length; i++) if (TRACK_WORDS[TRACK_KEYS[i]].test(name || "")) return TRACK_KEYS[i];
    return "";
  }

  // the plan's phase from its ticked milestones
  function planPhaseNow() {
    var ps = state.planState, phase = 1, after = { offer: 2, team: 3, passed: 3, left: 4, goal200: 4, goal: 5 };
    if (ps && ps.milestones) Object.keys(after).forEach(function (k) { if (ps.milestones[k] && ps.milestones[k].done) phase = Math.max(phase, after[k]); });
    return Math.min(phase, 4);
  }

  // hours a day per track and the weekend, from a plan phase (the quarter's
  // chosen one, else the plan's current one), its "in series" override if set,
  // else the numbers the plan was born with
  function planRhythm(chosenPhase, ownWeekend) {
    var ps = state.planState, weekend = [5, 6];
    var phase = chosenPhase >= 1 && chosenPhase <= 4 ? Number(chosenPhase) : planPhaseNow();
    var hours = PLAN_DEFAULT_HOURS[phase];
    if (ps && ps.hours) {
      var p = "p" + phase;
      var sr = ps.series && ps.series[p];
      hours = (sr && sr.hours) || ps.hours[p] || hours;
      if (sr && Array.isArray(sr.weekend)) weekend = sr.weekend;
    }
    if (Array.isArray(ownWeekend)) weekend = ownWeekend; // the quarter picked its own days off
    return { hours: hours, weekend: weekend, phase: phase, chosen: !!chosenPhase };
  }

  // the quarter's working days (ISO), its tracks' stretches, and a due date on every goal in play
  function computeDueDates(data) {
    if (!data) return null;
    var r = planRhythm(data.quarter.plan_phase, data.quarter.weekend);
    var days = [];
    for (var iso = String(data.quarter.start_date).slice(0, 10), end = String(data.quarter.end_date).slice(0, 10); iso <= end; iso = addDays(iso, 1)) {
      if (r.weekend.indexOf(new Date(iso + "T00:00:00Z").getUTCDay()) < 0) days.push(iso);
    }
    var W = days.length, perDay = 0;
    TRACK_KEYS.forEach(function (k) { perDay += Number(r.hours[k]) || 0; });
    var stretches = {}, cur = 0;
    if (W && perDay) TRACK_KEYS.forEach(function (k) {
      var h = Number(r.hours[k]) || 0; if (!h) return;
      var span = W * h / perDay;
      stretches[k] = { start: cur, span: span, from: days[Math.floor(cur + 1e-9)], to: days[Math.min(W - 1, Math.ceil(cur + span - 1e-9) - 1)] };
      cur += span;
    });

    var catTrack = {};
    data.categories.forEach(function (c) { catTrack[c.id] = c.track || guessTrack(c.name); c.trackKey = catTrack[c.id]; });
    var goals = data.categories.reduce(function (acc, c) { return acc.concat(c.goals || []); }, [])
      .sort(function (a, b) { return (Number(a.position) || 0) - (Number(b.position) || 0); });
    goals.forEach(function (g) { g.due = null; g.dueTrack = catTrack[g.category_id] || ""; });
    TRACK_KEYS.forEach(function (k) {
      var st = stretches[k]; if (!st) return;
      var mine = goals.filter(function (g) { return !g.hidden && catTrack[g.category_id] === k; });
      if (!mine.length) return;
      var per = st.span / mine.length, c = st.start;
      mine.forEach(function (g) { c += per; g.due = days[Math.min(W - 1, Math.max(0, Math.ceil(c - 1e-9) - 1))]; });
    });
    return { days: days, stretches: stretches, weekend: r.weekend, hours: r.hours, perDay: perDay, phase: r.phase, chosen: r.chosen };
  }

  function dueChipHtml(g) {
    if (!g.due) return "";
    var today = todayISO(), cls = "", text = T("due " + fmtDayMonth(g.due), "المعاد " + fmtDayMonth(g.due));
    if (goalPct(g) >= 100) { cls = "goal-row__due--done"; text = T("done · was due " + fmtDayMonth(g.due), "خلصت · كان معادها " + fmtDayMonth(g.due)); }
    else if (g.due < today) { cls = "goal-row__due--late"; text = T("late · was due " + fmtDayMonth(g.due), "متأخر · كان معاده " + fmtDayMonth(g.due)); }
    else if (addDays(today, 2) >= g.due) cls = "goal-row__due--soon";
    return '<span class="goal-row__due ' + cls + '" title="' + T("From the plan: " + TRACK_NAME[g.dueTrack] + " days, split equally in the All-goals order", "من الخطة: أيام " + TRACK_NAME[g.dueTrack] + "، متقسمة بالتساوي بترتيب كل الأهداف") + '">' + text + '</span>';
  }

  function renderQuarterSeries(data, due) {
    var box = $("#quarterSeries");
    if (!data || !due) { box.hidden = true; return; }
    var keys = TRACK_KEYS.filter(function (k) { return due.stretches[k]; });
    if (!due.days.length) { box.hidden = true; return; }
    var anyTrack = data.categories.some(function (c) { return c.trackKey; });
    var dayName = function (d) { return [T("Sun", "الأحد"), T("Mon", "الاتنين"), T("Tue", "التلات"), T("Wed", "الأربع"), T("Thu", "الخميس"), T("Fri", "الجمعة"), T("Sat", "السبت")][d]; };
    // which phase's hours: the plan's own (auto) or one chosen for this quarter
    var phaseSel = '<select class="quarter-series__phase" id="quarterPhase" aria-label="' + T("Plan phase for the due dates", "مرحلة الخطة لحساب المواعيد") + '">' +
      '<option value=""' + (due.chosen ? '' : ' selected') + '>' + T("Plan now · Phase " + planPhaseNow(), "الخطة دلوقتي · المرحلة " + planPhaseNow()) + '</option>' +
      [1, 2, 3, 4].map(function (n) { return '<option value="' + n + '"' + (due.chosen && due.phase === n ? ' selected' : '') + '>' + T("Phase " + n, "المرحلة " + n) + ' · ' + PLAN_PHASE_NAME[n] + '</option>'; }).join("") +
      '</select>';
    box.innerHTML = phaseSel + '<span>' + T("in series:", "بالترتيب:") + '</span>' + keys.map(function (k) {
      var s = due.stretches[k];
      return '<span class="quarter-series__chip"><i class="quarter-series__dot" style="background:' + TRACK_COLOR[k] + '"></i>' +
        TRACK_NAME[k] + ' ' + fmtDayMonth(s.from) + (s.from === s.to ? '' : T(" → ", " ← ") + fmtDayMonth(s.to)) + '</span>';
    }).join("") +
      '<span class="quarter-series__hint">' + T(due.days.length + " working days · weekend ", I18N.N(due.days.length, "", "", ["يوم شغل", "يومين شغل", "أيام شغل", "يوم شغل"]) + " · الإجازة ") + (due.weekend.length ? due.weekend.map(dayName).join(T(", ", "، ")) : T("none", "مفيش")) +
      (anyTrack ? '' : T(" · set each category's track in Edit quarter to get due dates", " · حدد مسار كل تصنيف من تعديل ربع السنة عشان تطلع المواعيد")) + '</span>';
    box.hidden = false;
    $("#quarterPhase").addEventListener("change", function () {
      var v = this.value ? Number(this.value) : null;
      api("/api/quarters?id=" + data.quarter.id, { method: "PATCH", body: { plan_phase: v } })
        .then(function (r) { data.quarter.plan_phase = r.quarter ? r.quarter.plan_phase : v; renderQuarter(data); if (window.Go) window.Go.play("tap"); })
        .catch(function (e) { toast(e.message, true); });
    });
  }

  function goalRowHtml(g, opts) {
    opts = opts || {};
    var pct = goalPct(g);
    return '<div class="goal-row' + (pct >= 100 ? " goal-row--done" : "") + '" data-id="' + g.id + '">' +
      '<div class="goal-row__top">' +
        (opts.draggable || opts.handle ? '<span class="goal-row__handle" title="' + T("Drag to reorder", "اسحب لإعادة الترتيب") + '">⠿</span>' : '') +
        (opts.categoryName ? '<span class="goal-row__cat-tag">' + esc(opts.categoryName) + '</span>' : '') +
        '<span class="goal-row__title">' + esc(g.title) + '</span>' +
        dueChipHtml(g) +
        '<span class="goal-row__pct">' + pct + '%</span>' +
        (opts.draggable ? '<button type="button" class="iconbtn iconbtn--hide" title="' + T("Hide from this view", "إخفاء من العرض ده") + '">🙈</button>' : '') +
        '<button type="button" class="iconbtn iconbtn--edit" title="' + T("Edit goal", "تعديل الهدف") + '">✎</button>' +
        '<button type="button" class="iconbtn iconbtn--delete" title="' + T("Delete goal", "مسح الهدف") + '">✕</button>' +
      '</div>' +
      '<div class="goal-row__bar"><div class="goal-row__fill' + (pct >= 100 ? ' goal-row__fill--done' : '') +
        '" style="width:' + pct + '%"></div></div>' +
      '<div class="goal-row__nums">' +
        '<button type="button" class="goal-row__step" data-delta="-1" title="-1">−</button>' +
        '<input type="number" min="0" step="any" class="goal-row__current" value="' + fmtNum(g.current) + '" />' +
        '<button type="button" class="goal-row__step" data-delta="1" title="+1">+</button>' +
        // the target moves by its own buttons too, rather than only through the
        // edit form (owner, 2026-10-17: "like additional shortcut")
        '<span class="goal-row__target">' +
          '<span class="goal-row__slash">/</span>' +
          '<button type="button" class="goal-row__tstep" data-tdelta="-1" title="' + T("Lower the target", "قلّل المستهدف") + '" aria-label="' + T("Lower the target", "قلّل المستهدف") + '">−</button>' +
          '<input type="number" min="0" step="any" class="goal-row__target-input" value="' + fmtNum(g.target) + '" aria-label="' + T("Target", "المستهدف") + '" />' +
          '<button type="button" class="goal-row__tstep" data-tdelta="1" title="' + T("Raise the target", "زوّد المستهدف") + '" aria-label="' + T("Raise the target", "زوّد المستهدف") + '">+</button>' +
          (g.unit ? '<span class="goal-row__unit">' + esc(g.unit) + '</span>' : '') +
        '</span>' +
      '</div>' +
    '</div>';
  }

  // updates the bar/percentage/input in place, no page-wide reload — used by the
  // +1/-1 buttons so quick repeated taps (e.g. logging each prayer) feel instant
  function updateGoalRowUI(row, current, target) {
    var pct = target > 0 ? Math.min(100, Math.round((current / target) * 100)) : 0;
    row.querySelector(".goal-row__pct").textContent = pct + "%";
    var fill = row.querySelector(".goal-row__fill");
    fill.style.width = pct + "%";
    fill.classList.toggle("goal-row__fill--done", pct >= 100);
    // the moment it is reached, the goal goes green and says so once
    var wasDone = row.classList.contains("goal-row--done");
    row.classList.toggle("goal-row--done", pct >= 100);
    var targetInput = row.querySelector(".goal-row__target-input");
    if (targetInput && document.activeElement !== targetInput) targetInput.value = fmtNum(target);
    if (pct >= 100 && !wasDone && window.Go) {
      var r = row.getBoundingClientRect();
      window.Go.burst(r.left + r.width / 2, r.top + r.height / 2, 20, ["🎯", "✨"]);
      window.Go.play("success");
    }
    row.querySelector(".goal-row__current").value = fmtNum(current);
  }

  // same in-place update as updateGoalRowUI, but for a combined "overall" bar
  // (a category's goals combined, or the whole quarter's goals combined)
  function updateOverallBarUI(container, pct) {
    if (!container) return;
    container.querySelector(".goals-overall__pct").textContent = pct + "%";
    var fill = container.querySelector(".goal-row__fill");
    fill.style.width = pct + "%";
    fill.classList.toggle("goal-row__fill--done", pct >= 100);
  }

  // recomputes a category's overall bar (wherever it appears — its own card
  // and the analytics rollup both share the same data-cat-id) and the
  // whole-quarter overall bar from in-memory state — no reload, so it stays
  // instant alongside +1/-1 taps
  function refreshOverallBars(category) {
    var catPct = combinedGoalsPct(category.goals);
    if (catPct != null) {
      document.querySelectorAll('.goals-overall[data-cat-id="' + category.id + '"]').forEach(function (el) {
        updateOverallBarUI(el, catPct);
      });
    }

    if (state.quarterDetail) {
      var allGoals = state.quarterDetail.categories.reduce(function (acc, c) { return acc.concat(c.goals || []); }, []);
      var qPct = combinedGoalsPct(allGoals);
      if (qPct != null) updateOverallBarUI($("#quarterOverallBar").querySelector(".goals-overall"), qPct);
    }
  }

  // updates every instance of this goal's row in the DOM — a goal can appear
  // both in its category card and in the flat "all goals" list at once
  /* The target, moved from the row itself. A target of nothing would make the
     percentage meaningless, so the buttons stop at 1; typing any number is
     still allowed. */
  function setGoalTarget(goal, target, category) {
    var current = Number(goal.current) || 0;
    var wasDone = goalPct(goal) >= 100;
    goal.target = target;
    updateAllGoalRowInstances(goal.id, current, target);
    refreshOverallBars(category);
    bumpGoalRows(goal.id);
    if (!(target > 0 && current >= target && !wasDone)) playStepSound(); // the done moment makes its own noise
    api("/api/goals?id=" + goal.id, { method: "PATCH", body: { target: target, log_date: todayISO() } })
      .catch(function (e) { toast(e.message, true); loadQuarterDetail(state.selectedQuarterId); });
  }

  function stepGoalTarget(goal, delta, category) {
    setGoalTarget(goal, Math.max(1, (Number(goal.target) || 0) + delta), category);
  }

  function updateAllGoalRowInstances(goalId, current, target) {
    document.querySelectorAll('.goal-row[data-id="' + goalId + '"]').forEach(function (row) {
      updateGoalRowUI(row, current, target);
    });
  }

  // a quick "bump" pop on every instance of a goal row, so incrementing feels
  // tactile rather than the number just silently changing
  function bumpGoalRows(goalId) {
    if (reduceMotion) return;
    document.querySelectorAll('.goal-row[data-id="' + goalId + '"]').forEach(function (row) {
      row.classList.remove("goal-row--bump");
      void row.offsetWidth;
      row.classList.add("goal-row--bump");
    });
  }

  function stepGoal(goal, delta, category) {
    var target = Number(goal.target) || 0;
    var wasDone = goalPct(goal) >= 100;
    var v = Math.max(0, (Number(goal.current) || 0) + delta);
    goal.current = v; // keep in sync so another quick tap steps from the right base
    updateAllGoalRowInstances(goal.id, v, target);
    refreshOverallBars(category);
    bumpGoalRows(goal.id);
    var nowDone = target > 0 && v >= target;
    if (!wasDone && nowDone) { playSuccessSound(); if (!reduceMotion) burstConfetti(14); }
    else playStepSound();
    api("/api/goals?id=" + goal.id, { method: "PATCH", body: { current: v, log_date: todayISO() } })
      .catch(function (e) { toast(e.message, true); loadQuarterDetail(state.selectedQuarterId); });
  }

  // editing a goal always happens through its category's add-form, regardless
  // of which view (grouped or flat) the edit was triggered from
  function startEditGoal(category, goal) {
    setGoalsView("category");
    var card = document.querySelector('.category-card[data-cat-id="' + category.id + '"]');
    if (!card) return;
    var form = card.querySelector(".goal-add-form");
    form.elements.title.value = goal.title;
    form.elements.target.value = Number(goal.target);
    form.elements.unit.value = goal.unit || "";
    form.dataset.editingId = goal.id;
    form.querySelector("button[type=submit]").textContent = T("Update", "تحديث");
    form.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  // wires one .goal-row element's steppers/copy/edit/delete — used for both
  // the grouped-by-category view and the flat "all goals" view
  function wireGoalRow(row, g, category) {
    row.querySelectorAll(".goal-row__step").forEach(function (btn) {
      btn.addEventListener("click", function () { stepGoal(g, Number(btn.dataset.delta), category); });
    });
    row.querySelectorAll(".goal-row__tstep").forEach(function (btn) {
      btn.addEventListener("click", function () { stepGoalTarget(g, Number(btn.dataset.tdelta), category); });
    });
    row.querySelector(".goal-row__target-input").addEventListener("change", function (ev) {
      var v = Number(ev.target.value);
      if (!(v > 0)) { ev.target.value = fmtNum(g.target); toast(T("A target has to be more than 0", "المستهدف لازم يكون أكبر من 0"), true); return; }
      setGoalTarget(g, v, category);
    });
    row.querySelector(".goal-row__current").addEventListener("change", function (ev) {
      var v = ev.target.value === "" ? 0 : Number(ev.target.value);
      var wasDone = goalPct(g) >= 100;
      var nowDone = Number(g.target) > 0 && v >= Number(g.target);
      api("/api/goals?id=" + g.id, { method: "PATCH", body: { current: v, log_date: todayISO() } })
        .then(function () {
          if (!wasDone && nowDone) { playSuccessSound(); if (!reduceMotion) burstConfetti(14); }
          return loadQuarterDetail(state.selectedQuarterId);
        })
        .catch(function (e) { toast(e.message, true); });
    });
    row.querySelector(".iconbtn--edit").addEventListener("click", function () { startEditGoal(category, g); });
    row.querySelector(".iconbtn--delete").addEventListener("click", function () {
      if (!confirm(T('Delete goal "' + g.title + '"?', 'تمسح الهدف "' + g.title + '"؟'))) return;
      api("/api/goals?id=" + g.id, { method: "DELETE" })
        .then(function () { playDeleteSound(); return loadQuarterDetail(state.selectedQuarterId); })
        .catch(function (e) { toast(e.message, true); });
    });
  }

  // wires a category card's "+ add goal" form (editing an existing goal also
  // submits through here, once startEditGoal has pre-filled it)
  function wireGoalAddForm(card, category) {
    var addForm = card.querySelector(".goal-add-form");
    addForm.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var form = this;
      var btn = form.querySelector("button[type=submit]");
      var editingId = form.dataset.editingId;
      var body = {
        title: form.elements.title.value.trim(),
        target: Number(form.elements.target.value),
        unit: form.elements.unit.value.trim() || null,
        log_date: todayISO(), // a new or re-targeted goal is history too
      };
      if (!editingId) body.category_id = category.id;
      busy(btn, true);
      (editingId ? api("/api/goals?id=" + editingId, { method: "PATCH", body: body })
                 : api("/api/goals", { method: "POST", body: body }))
        .then(function () {
          toast(editingId ? T("Goal updated ✓", "الهدف اتحدّث ✓") : T("Goal added ✓", "الهدف اتضاف ✓"));
          if (!editingId) playAddSound();
          return loadQuarterDetail(state.selectedQuarterId);
        })
        .catch(function (e) { toast(e.message, true); })
        .finally(function () { busy(btn, false); });
    });
  }

  // horizontal-bar analytics for the selected quarter: hours pace and goals
  // completion side by side across every category, reusing the same bar
  // markup as the per-category/per-quarter "overall" rollups above
  function renderAnalytics(data) {
    var hoursBox = $("#analyticsHours");
    var goalsBox = $("#analyticsGoals");
    hoursBox.innerHTML = "";
    goalsBox.innerHTML = "";

    var hoursCats = data ? data.categories.filter(function (c) { return c.weekly_hours != null && Number(c.weekly_hours) > 0; }) : [];
    var goalsCats = data ? data.categories.filter(function (c) { return (c.goals || []).length > 0; }) : [];
    $("#noAnalytics").hidden = hoursCats.length > 0 || goalsCats.length > 0;

    var hoursSlices = hoursCats.map(function (c, i) {
      return { label: c.name, value: c.progress.actual, color: CATEGORY_PALETTE[i % CATEGORY_PALETTE.length] };
    });
    var totalHoursLogged = hoursCats.reduce(function (sum, c) { return sum + (Number(c.progress.actual) || 0); }, 0);
    window.renderDonutChart($("#donutHoursByCategory"), hoursSlices, {
      label: T("Hours logged by category", "الساعات المسجلة حسب التصنيف"), centerValue: fmtH(totalHoursLogged), centerLabel: T("logged", "مسجّل"),
    });

    var paceCounts = { ahead: 0, "on-track": 0, behind: 0, "not-started": 0 };
    hoursCats.forEach(function (c) { paceCounts[c.progress.pace] = (paceCounts[c.progress.pace] || 0) + 1; });
    var paceSlices = Object.keys(PACE_LABEL).map(function (key) {
      return { label: PACE_LABEL[key], value: paceCounts[key], color: PACE_DONUT_COLOR[key] };
    });
    window.renderDonutChart($("#donutPace"), paceSlices, { label: T("Pace breakdown", "توزيع المعدل"), centerLabel: T("categories", "تصنيفات") });

    if (hoursCats.length) {
      var hoursTitle = document.createElement("div");
      hoursTitle.className = "goals__label";
      hoursTitle.textContent = T("Hours pace — logged vs. quarter target", "معدل الساعات — المسجّل قصاد مستهدف ربع السنة");
      hoursBox.appendChild(hoursTitle);
      hoursCats.forEach(function (c) {
        var p = c.progress;
        var pct = p.target > 0 ? Math.min(100, Math.round((p.actual / p.target) * 100)) : 0;
        var wrap = document.createElement("div");
        wrap.innerHTML = overallBarHtml(pct, c.name);
        hoursBox.appendChild(wrap.firstChild);
      });
    }

    var goalsByCatSlices = goalsCats.map(function (c, i) {
      return { label: c.name, value: (c.goals || []).length, color: CATEGORY_PALETTE[i % CATEGORY_PALETTE.length] };
    });
    window.renderDonutChart($("#donutGoalsByCategory"), goalsByCatSlices, { label: T("Goals by category", "الأهداف حسب التصنيف"), centerLabel: T("goals", "أهداف") });

    var allGoalsFlat = data ? data.categories.reduce(function (acc, c) { return acc.concat(c.goals || []); }, []) : [];
    var statusCounts = { done: 0, "in-progress": 0, "not-started": 0 };
    allGoalsFlat.forEach(function (g) {
      var status = goalPct(g) >= 100 ? "done" : (Number(g.current) > 0 ? "in-progress" : "not-started");
      statusCounts[status]++;
    });
    var statusSlices = Object.keys(GOAL_STATUS_LABEL).map(function (key) {
      return { label: GOAL_STATUS_LABEL[key], value: statusCounts[key], color: GOAL_STATUS_COLOR[key] };
    });
    window.renderDonutChart($("#donutGoalsStatus"), statusSlices, { label: T("Goals status", "حالة الأهداف"), centerLabel: T("goals", "أهداف") });

    if (goalsCats.length) {
      var goalsTitle = document.createElement("div");
      goalsTitle.className = "goals__label";
      if (hoursCats.length) goalsTitle.style.marginTop = "16px";
      goalsTitle.textContent = T("Goals completion", "إنجاز الأهداف");
      goalsBox.appendChild(goalsTitle);
      goalsCats.forEach(function (c) {
        var wrap = document.createElement("div");
        wrap.innerHTML = overallBarHtml(combinedGoalsPct(c.goals), c.name, c.id);
        goalsBox.appendChild(wrap.firstChild);
      });
    }
  }

  // Rewrites the global goal order so that this category's goals sit in `ids`
  // order while every goal keeps the slot it already held. Everything outside
  // the category — and the flat "All goals" view — is left untouched.
  function reorderGoalsWithinCategory(category, ids) {
    var data = state.quarterDetail;
    if (!data) return;
    var all = data.categories.reduce(function (acc, c) { return acc.concat(c.goals || []); }, [])
      .slice().sort(function (a, b) { return (Number(a.position) || 0) - (Number(b.position) || 0); });

    var byId = {};
    all.forEach(function (g) { byId[g.id] = g; });
    var queue = ids.slice();
    var globalIds = all.map(function (g) {
      return Number(g.category_id) === Number(category.id) ? queue.shift() : g.id;
    });

    // keep the in-memory copy in step, or the next renderQuarter (a theme
    // switch, a resize) would redraw the order the user just moved away from
    globalIds.forEach(function (id, i) { if (byId[id]) byId[id].position = i; });
    category.goals = ids.map(function (id) { return byId[id]; }).filter(Boolean);

    api("/api/goals?reorder=1", { method: "PATCH", body: { ids: globalIds } })
      .then(function () { renderQuarter(data); }) // the due dates follow the new order
      .catch(function (e) { toast(e.message, true); loadQuarterDetail(state.selectedQuarterId); });
  }

  // the flat list: the new order is the global order; the due dates follow it
  function reorderGoalsFlat(ids) {
    var data = state.quarterDetail;
    if (!data) return;
    var byId = {};
    data.categories.forEach(function (c) { (c.goals || []).forEach(function (g) { byId[g.id] = g; }); });
    ids.forEach(function (id, i) { if (byId[id]) byId[id].position = i; });
    data.categories.forEach(function (c) { (c.goals || []).sort(function (a, b) { return (Number(a.position) || 0) - (Number(b.position) || 0); }); });
    api("/api/goals?reorder=1", { method: "PATCH", body: { ids: ids } })
      .then(function () { renderQuarter(data); })
      .catch(function (e) { toast(e.message, true); loadQuarterDetail(state.selectedQuarterId); });
  }

  function reorderCategories(ids) {
    var data = state.quarterDetail;
    if (!data) return;
    var byId = {};
    data.categories.forEach(function (c) { byId[c.id] = c; });
    data.categories = ids.map(function (id) { return byId[id]; }).filter(Boolean);
    data.categories.forEach(function (c, i) { c.position = i; });
    api("/api/quarters?reorder_categories=1", { method: "PATCH", body: { ids: ids } })
      .then(function () { renderAnalytics(data); }) // the rollups list categories in order too
      .catch(function (e) { toast(e.message, true); loadQuarterDetail(state.selectedQuarterId); });
  }

  makeReorderable({
    listEl: $("#categoryCards"),
    rowSelector: ".category-card",
    handleSelector: ".category-card__handle",
    draggingClass: "category-card--dragging",
    onReorder: reorderCategories,
  });

  function renderQuarter(data) {
    $("#quarterActions").hidden = !data;
    $("#btnCopyCategories").hidden = !data || !data.categories.length;
    $("#quarterDetailName").textContent = data ? data.quarter.name : "";
    $("#quarterDetailDates").textContent = data ? (fmtDate(data.quarter.start_date) + " – " + fmtDate(data.quarter.end_date)) : "";
    var due = computeDueDates(data);
    renderQuarterSeries(data, due);
    renderAnalytics(data);

    var quarterBarBox = $("#quarterOverallBar");
    quarterBarBox.innerHTML = "";
    var box = $("#categoryCards");
    box.innerHTML = "";
    var flatBox = $("#goalsFlatList");
    flatBox.innerHTML = "";
    $("#goalsViewToggle").hidden = !data;
    if (!data) { $("#noGoalsFlat").hidden = true; return; }

    if (data.quarter.anti_perfectionist) {
      var note = document.createElement("p");
      note.className = "go-note";
      note.textContent = T("🌤 Anti-perfectionist mode is on — targets below already count 75% as done.", "🌤 وضع «مش لازم كمال» شغال — المستهدفات اللي تحت بتتحسب خلصانة عند 75%.");
      box.appendChild(note);
    }

    var allGoals = data.categories.reduce(function (acc, c) { return acc.concat(c.goals || []); }, []);
    var quarterPct = combinedGoalsPct(allGoals);
    if (quarterPct != null) {
      quarterBarBox.innerHTML = overallBarHtml(quarterPct, T("This quarter — all categories' goals", "ربع السنة ده — أهداف كل التصنيفات"));
    }

    data.categories.forEach(function (c) {
      var p = c.progress;
      var hasHours = c.weekly_hours != null && Number(c.weekly_hours) > 0;
      var catPct = combinedGoalsPct(c.goals);
      var card = document.createElement("div");
      card.className = "category-card";
      card.dataset.catId = c.id;
      card.dataset.id = c.id; // makeReorderable reads data-id
      card.innerHTML =
        '<div class="category-card__head">' +
          '<span class="category-card__handle" title="' + T("Drag to reorder categories", "اسحب لإعادة ترتيب التصنيفات") + '">⠿</span>' +
          '<span class="category-card__name">' + esc(c.name) + '</span>' +
        (hasHours ? '<span class="badge ' + PACE_CLASS[p.pace] + '">' + PACE_LABEL[p.pace] + '</span>' : '') +
          '<button type="button" class="iconbtn iconbtn--edit category-card__copy" title="' + T("Copy to another quarter", "انسخ لربع سنة تاني") + '" aria-label="' + T("Copy " + esc(c.name) + " to another quarter", "انسخ " + esc(c.name) + " لربع سنة تاني") + '">⧉</button>' +
        '</div>' +
        (c.trackKey && due && due.stretches[c.trackKey]
          ? '<div class="category-card__track"><i class="quarter-series__dot" style="background:' + TRACK_COLOR[c.trackKey] + '"></i>' +
            T(TRACK_NAME[c.trackKey] + " days", "أيام " + TRACK_NAME[c.trackKey]) + ' · ' + fmtDayMonth(due.stretches[c.trackKey].from) + T(" → ", " ← ") + fmtDayMonth(due.stretches[c.trackKey].to) + '</div>'
          : '') +
        (hasHours ?
          '<div class="category-card__stats">' +
            '<div>' + T("Weekly target", "مستهدف الأسبوع") + '<b>' + fmtH(c.weekly_hours) + '</b></div>' +
            '<div>' + T("Quarter target", "مستهدف ربع السنة") + '<b>' + fmtH(p.target) + '</b></div>' +
            '<div>' + T("Logged", "المسجّل") + '<b>' + fmtH(p.actual) + '</b></div>' +
            '<div>' + T("Remaining", "الباقي") + '<b>' + fmtH(p.remaining) + '</b></div>' +
          '</div>' +
          (p.weekKeys ? '<p class="category-card__src muted">' + (p.weekKeys.length
            ? T("Logged = My week blocks ticked ✓: ", "المسجّل = بلوكات أسبوعي المتعلّم عليها ✓: ") + p.weekKeys.map(function (k) { return esc(weekCatLabel(k)); }).join(T(", ", "، "))
            : T("Not linked to any My week blocks yet — pick them in Edit quarter.", "مش مربوط ببلوكات من أسبوعي لسه — اختارهم من تعديل الربع.")) + '</p>' : '') +
          '<div class="chart" style="min-height:190px"></div>'
          : '<p class="muted" style="margin:0">' + T("No hour target set for this category.", "مفيش مستهدف ساعات للتصنيف ده.") + '</p>') +
        '<div class="goals">' +
          '<div class="goals__label">' + T("Goals", "الأهداف") + '</div>' +
          (catPct != null ? overallBarHtml(catPct, T("Overall", "الإجمالي"), c.id) : '') +
          '<div class="goals__list">' +
            (c.goals || []).map(function (g) { return goalRowHtml(g, { handle: true }); }).join("") +
          '</div>' +
          '<form class="goal-add-form">' +
            '<input name="title" placeholder="' + T("Goal (e.g. Job applications)", "هدف (مثلاً: تقديمات شغل)") + '" required />' +
            '<input name="target" type="number" min="0.01" step="any" placeholder="' + T("Target", "المستهدف") + '" required />' +
            '<input name="unit" placeholder="' + T("unit", "الوحدة") + '" />' +
            '<button type="submit" class="btn btn--ghost btn--sm">' + T("+ Add goal", "+ إضافة هدف") + '</button>' +
          '</form>' +
        '</div>';
      box.appendChild(card);
      if (hasHours) {
        window.renderProgressChart(card.querySelector(".chart"), p.timeline, {
          start: data.quarter.start_date, end: data.quarter.end_date, target: p.target,
        });
      }
      (c.goals || []).forEach(function (g) {
        var row = card.querySelector('.goal-row[data-id="' + g.id + '"]');
        if (row) wireGoalRow(row, g, c);
      });
      wireGoalAddForm(card, c);
      card.querySelector(".category-card__copy").addEventListener("click", function () { openCopyDialog([c.id]); });

      // Goals inside one category. `position` is a single counter shared by every
      // goal in the quarter, so sending just this category's ids would renumber
      // them 0..n and collide with the other categories. Instead the category's
      // goals are permuted within the global slots they already occupy, which
      // leaves the "All goals" list exactly as it was.
      makeReorderable({
        listEl: card.querySelector(".goals__list"),
        rowSelector: ".goal-row",
        handleSelector: ".goal-row__handle",
        draggingClass: "goal-row--dragging",
        onReorder: function (ids) { reorderGoalsWithinCategory(c, ids); },
      });
    });

    // flat "all goals" view — every goal across every category, in one global
    // drag-orderable list (position is a single shared counter, so this sort
    // also matches the order shown within each category above)
    var flatGoals = allGoals.slice().sort(function (a, b) { return (Number(a.position) || 0) - (Number(b.position) || 0); });
    var catById = {};
    data.categories.forEach(function (c) { catById[c.id] = c; });
    flatGoals.forEach(function (g) {
      var cat = catById[g.category_id];
      var wrap = document.createElement("div");
      wrap.innerHTML = goalRowHtml(g, { categoryName: cat ? cat.name : "", draggable: true, handle: true });
      var row = wrap.firstChild;
      row.hidden = !!g.hidden;
      flatBox.appendChild(row);
      if (cat) wireGoalRow(row, g, cat);
      row.querySelector(".iconbtn--hide").addEventListener("click", function () {
        api("/api/goals?id=" + g.id, { method: "PATCH", body: { hidden: true } })
          .then(function () {
            g.hidden = true;
            renderQuarter(state.quarterDetail); // the hidden goal gives its days to the rest
          })
          .catch(function (e) { toast(e.message, true); });
      });
    });

    setGoalsView(state.goalsView);
  }

  /* ---------------- goals view toggle: grouped by category, or one flat drag-orderable list ---------------- */

  function setGoalsView(view) {
    state.goalsView = view;
    try { localStorage.setItem("time-goals-view", view); } catch (e) {}
    $("#categoryCards").hidden = view !== "category";
    $("#goalsFlatList").hidden = view !== "flat";
    $("#noGoalsFlat").hidden = view !== "flat" || $("#goalsFlatList").children.length > 0;
    document.querySelectorAll(".goals-view-toggle__btn").forEach(function (btn) {
      btn.classList.toggle("goals-view-toggle__btn--active", btn.dataset.view === view);
    });
    updateGoalsHiddenBanner();
  }

  $("#goalsViewToggle").addEventListener("click", function (ev) {
    var btn = ev.target.closest(".goals-view-toggle__btn");
    if (!btn) return;
    setGoalsView(btn.dataset.view);
  });

  function updateGoalsHiddenBanner() {
    var allGoals = state.quarterDetail
      ? state.quarterDetail.categories.reduce(function (acc, c) { return acc.concat(c.goals || []); }, [])
      : [];
    var count = allGoals.filter(function (g) { return g.hidden; }).length;
    var banner = $("#goalsHiddenBanner");
    banner.hidden = count === 0 || state.goalsView !== "flat"; // hiding only applies to the flat view
    if (count > 0) banner.querySelector(".goals-hidden-count").textContent = count;
  }

  $("#btnShowHiddenGoals").addEventListener("click", function (ev) {
    ev.preventDefault();
    if (!state.quarterDetail) return;
    var categoryIds = state.quarterDetail.categories.map(function (c) { return c.id; });
    api("/api/goals?unhide_all=1", { method: "PATCH", body: { category_ids: categoryIds } })
      .then(function () {
        state.quarterDetail.categories.forEach(function (c) {
          (c.goals || []).forEach(function (g) { g.hidden = false; });
        });
        renderQuarter(state.quarterDetail);
      })
      .catch(function (e) { toast(e.message, true); });
  });

  makeReorderable({
    listEl: $("#goalsFlatList"),
    rowSelector: ".goal-row",
    handleSelector: ".goal-row__handle",
    draggingClass: "goal-row--dragging",
    onReorder: reorderGoalsFlat,
  });

  $("#btnAddCategoryRow").addEventListener("click", function () { addCategoryRow(); });

  /* ---------------- Ideas: freeform, drag-to-reorder list ---------------- */

  function ideaRowHtml(idea) {
    return '<div class="idea-row idea-row--enter" data-id="' + idea.id + '">' +
      '<span class="idea-row__handle" title="' + T("Drag to reorder", "اسحب لإعادة الترتيب") + '">⠿</span>' +
      '<div class="idea-row__body"><span class="idea-row__text">' + esc(idea.text) + '</span></div>' +
      '<button type="button" class="iconbtn iconbtn--edit" title="' + T("Edit idea", "تعديل الفكرة") + '">✎</button>' +
      '<button type="button" class="iconbtn" title="' + T("Delete idea", "مسح الفكرة") + '">✕</button>' +
    '</div>';
  }

  function startEditIdea(row, idea) {
    var body = row.querySelector(".idea-row__body");
    body.innerHTML = '<input class="idea-row__edit-input" value="' + esc(idea.text) + '" />';
    var input = body.querySelector("input");
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);

    function save() {
      var text = input.value.trim();
      if (!text || text === idea.text) { renderIdeaBody(); return; }
      api("/api/ideas?id=" + idea.id, { method: "PATCH", body: { text: text } })
        .then(function (data) { idea.text = data.idea.text; renderIdeaBody(); })
        .catch(function (e) { toast(e.message, true); renderIdeaBody(); });
    }
    function renderIdeaBody() {
      body.innerHTML = '<span class="idea-row__text">' + esc(idea.text) + '</span>';
    }
    input.addEventListener("keydown", function (ev) {
      if (ev.key === "Enter") { ev.preventDefault(); input.blur(); }
      if (ev.key === "Escape") { ev.preventDefault(); renderIdeaBody(); }
    });
    input.addEventListener("blur", save);
  }

  function loadIdeas() {
    return api("/api/ideas").then(function (data) {
      var ideas = data.ideas || [];
      $("#ideasEmpty").hidden = ideas.length > 0;
      var list = $("#ideaList");
      list.innerHTML = ideas.map(ideaRowHtml).join("");
      list.querySelectorAll(".idea-row").forEach(function (row) {
        var id = Number(row.dataset.id);
        var idea = ideas.filter(function (x) { return x.id === id; })[0];
        row.querySelector(".idea-row__text").addEventListener("click", function () { startEditIdea(row, idea); });
        row.querySelector(".iconbtn--edit").addEventListener("click", function () { startEditIdea(row, idea); });
        row.querySelector(".iconbtn:not(.iconbtn--edit)").addEventListener("click", function () {
          if (!confirm(T("Delete this idea?", "تمسح الفكرة دي؟"))) return;
          api("/api/ideas?id=" + id, { method: "DELETE" })
            .then(function () { playDeleteSound(); return loadIdeas(); })
            .catch(function (e) { toast(e.message, true); });
        });
      });
    }).catch(function (e) { toast(e.message, true); });
  }

  $("#ideaForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var form = ev.target;
    var text = form.elements.text.value.trim();
    if (!text) return;
    api("/api/ideas", { method: "POST", body: { text: text } })
      .then(function () { form.reset(); playAddSound(); return loadIdeas(); })
      .catch(function (e) { toast(e.message, true); });
  });

  makeReorderable({
    listEl: $("#ideaList"),
    rowSelector: ".idea-row",
    handleSelector: ".idea-row__handle",
    draggingClass: "idea-row--dragging",
    apiUrl: "/api/ideas?reorder=1",
    onError: function (e) { toast(e.message, true); loadIdeas(); },
  });

  function addCategoryRow(cat) {
    var row = document.createElement("div");
    row.className = "category-row";
    if (cat && cat.id) row.dataset.id = cat.id;
    var hoursVal = cat && cat.weekly_hours != null ? Number(cat.weekly_hours) : "";
    var track = cat ? (cat.track || guessTrack(cat.name)) : "";
    row.innerHTML =
      '<input name="cat_name" placeholder="' + T("Category (e.g. Deep work)", "تصنيف (مثلاً: شغل بتركيز)") + '" value="' + esc(cat ? cat.name : "") + '" required />' +
      '<input name="cat_hours" type="number" min="0.5" step="0.5" placeholder="' + T("h/week (optional)", "ساعة/أسبوع (اختياري)") + '" value="' + hoursVal + '" />' +
      // which of the plan's four tracks it belongs to: its goals' due dates come from that track's stretch
      '<select name="cat_track" title="' + T("Track in the plan", "المسار في الخطة") + '" aria-label="' + T("Track in the plan", "المسار في الخطة") + '">' +
        '<option value="">' + T("— track —", "— المسار —") + '</option>' +
        TRACK_KEYS.map(function (k) { return '<option value="' + k + '"' + (track === k ? ' selected' : '') + '>' + TRACK_NAME[k] + '</option>'; }).join("") +
      '</select>' +
      '<button type="button" class="iconbtn category-row__remove" title="' + T("Remove category", "شيل التصنيف") + '">✕</button>' +
      // which My week blocks, ticked ✓, are its Logged hours (guessed from the name until one is tapped)
      '<details class="category-row__week">' +
        '<summary><span class="category-row__week-label">' + T("Logged from My week ✓:", "المسجّل من أسبوعي ✓:") + '</span> <span class="category-row__week-sel"></span></summary>' +
        '<div class="category-row__week-chips" role="group" aria-label="' + T("Counts these My week blocks", "بيحسب بلوكات أسبوعي دي") + '">' +
        WEEK_CATS.map(function (w) { return '<button type="button" class="chip week-cat" data-week-cat="' + w[0] + '" aria-pressed="false">' + w[1] + " " + esc(T(w[2], w[3])) + '</button>'; }).join("") +
      '</div></details>';
    var paintWeekCats = function (keys) {
      row.querySelectorAll("[data-week-cat]").forEach(function (b) { b.setAttribute("aria-pressed", String(keys.indexOf(b.dataset.weekCat) >= 0)); });
      syncWeekSel();
    };
    var syncWeekSel = function () {
      var on = Array.prototype.map.call(row.querySelectorAll('[data-week-cat][aria-pressed="true"]'), function (b) { return weekCatLabel(b.dataset.weekCat); });
      row.querySelector(".category-row__week-sel").textContent = on.length ? on.join(T(", ", "، ")) : T("nothing yet — tap to pick", "ولا حاجة لسه — دوس واختار");
    };
    paintWeekCats(cat ? weekCatsFor(cat) : []);
    if (cat && cat.week_cats && cat.week_cats.length) row.dataset.weekTouched = "1";
    row.querySelector(".category-row__week").addEventListener("click", function (ev) {
      var b = ev.target.closest("[data-week-cat]"); if (!b) return;
      b.setAttribute("aria-pressed", String(b.getAttribute("aria-pressed") !== "true"));
      row.dataset.weekTouched = "1";
      syncWeekSel();
    });
    row.querySelector("[name=cat_name]").addEventListener("input", function () {
      if (!row.dataset.weekTouched) paintWeekCats(guessWeekCats(this.value));
    });
    // a fresh row guesses its track as the name is typed, until a track is picked by hand
    row.querySelector("[name=cat_name]").addEventListener("input", function () {
      var sel = row.querySelector("[name=cat_track]");
      if (!sel.dataset.touched) sel.value = guessTrack(this.value);
    });
    row.querySelector("[name=cat_track]").addEventListener("change", function () { this.dataset.touched = "1"; });
    // a category already saved is only marked here; it goes (with its goals) when the form is saved and confirmed
    row.querySelector(".category-row__remove").addEventListener("click", function () {
      if (row.dataset.id) (state.deletedCategoryIds = state.deletedCategoryIds || []).push(Number(row.dataset.id));
      row.remove();
      if (!$("#categoryRows").children.length) addCategoryRow();
    });
    $("#categoryRows").appendChild(row);
    syncCopyFrom();
  }

  /* With a cycle to copy from, the categories come with it, so an empty row
     here must not stand in the way of saving. */
  function syncCopyFrom() {
    var copying = !!($("#quarterCopyFrom") || {}).value;
    $("#categoryRows").querySelectorAll("[name=cat_name]").forEach(function (i) { i.required = !copying; });
    $("#categoryRowsNote").hidden = !copying;
  }

  /* How long it runs, counted from the first day (owner, 2026-10-16: "make it
     21 days starts from 22 oct"). 21 days from the 22nd ends on the 11th —
     the first day counts as one. */
  function syncLengthPicks() {
    var form = $("#quarterForm");
    var from = form.elements.start_date.value, to = form.elements.end_date.value;
    var days = from && to && to >= from ? Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1 : 0;
    $("#quarterLength").querySelectorAll(".go-pick").forEach(function (b) {
      b.setAttribute("aria-pressed", String(Number(b.dataset.days) === days));
    });
  }

  $("#quarterLength").addEventListener("click", function (ev) {
    var btn = ev.target.closest(".go-pick");
    if (!btn) return;
    var form = $("#quarterForm");
    if (!form.elements.start_date.value) form.elements.start_date.value = todayISO();
    form.elements.end_date.value = addDays(form.elements.start_date.value, Number(btn.dataset.days) - 1);
    syncLengthPicks(); syncDaysOff();
  });
  ["start_date", "end_date"].forEach(function (n) {
    $("#quarterForm").elements[n].addEventListener("input", function () { syncLengthPicks(); syncDaysOff(); });
  });

  /* A new cycle can be born as a copy of an earlier one — its categories and
     their goals (owner, 2026-10-16: "duplicate same goals exactly of cycle 7
     part 1"). Editing an existing cycle hides this; it is only about birth. */
  function fillCopyFrom() {
    var select = $("#quarterCopyFrom");
    var keep = select.value;
    select.innerHTML = '<option value="">' + T("Nothing — start empty", "ولا حاجة — ابدأ فاضي") + '</option>' +
      (state.quarters || []).map(function (q) {
        return '<option value="' + q.id + '">' + esc(q.name) + " · " + fmtDate(q.start_date) + " – " + fmtDate(q.end_date) + "</option>";
      }).join("");
    select.value = keep;
    syncCopyFrom();
  }

  $("#quarterCopyFrom").addEventListener("change", syncCopyFrom);

  /* Days off per quarter: 7 day buttons (Sat first, the week as it's lived here), and a live
     count — total days, working days, days off — for the dates in the form. */
  var DAY_ORDER = [6, 0, 1, 2, 3, 4, 5];
  var DAY_N = function (d) { return [T("Sun", "الأحد"), T("Mon", "الاتنين"), T("Tue", "التلات"), T("Wed", "الأربع"), T("Thu", "الخميس"), T("Fri", "الجمعة"), T("Sat", "السبت")][d]; };
  function setDaysOff(list) {
    state.quarterWeekend = (list || []).slice();
    $("#quarterWeekend").innerHTML = DAY_ORDER.map(function (d) {
      return '<button type="button" class="go-pick q-off__day" data-wd="' + d + '" aria-pressed="' + (state.quarterWeekend.indexOf(d) >= 0) + '">' + DAY_N(d) + "</button>";
    }).join("");
    syncDaysOff();
  }
  function syncDaysOff() {
    var form = $("#quarterForm"), from = form.elements.start_date.value, to = form.elements.end_date.value, out = $("#quarterDaysInfo");
    if (!from || !to || to < from) { out.textContent = T("Pick the start and end dates to see the days.", "اختار البداية والنهاية عشان تشوف عدد الأيام."); return; }
    var total = 0, work = 0, d = new Date(from + "T00:00:00Z"), end = new Date(to + "T00:00:00Z");
    for (; d <= end; d.setUTCDate(d.getUTCDate() + 1)) { total++; if (state.quarterWeekend.indexOf(d.getUTCDay()) < 0) work++; }
    out.innerHTML = '<b>' + T(total + " days total", I18N.N(total, "", "", ["يوم", "يومين", "أيام", "يوم"]) + " إجمالي") + '</b> · <b class="q-off__work">' +
      T(work + " working days", I18N.N(work, "", "", ["يوم شغل", "يومين شغل", "أيام شغل", "يوم شغل"])) + '</b> · ' +
      T((total - work) + " days off", I18N.N(total - work, "", "", ["يوم إجازة", "يومين إجازة", "أيام إجازة", "يوم إجازة"])) +
      (state.quarterWeekend.length ? " (" + DAY_ORDER.filter(function (x) { return state.quarterWeekend.indexOf(x) >= 0; }).map(DAY_N).join(T(", ", "، ")) + ")" : "");
  }
  $("#quarterWeekend").addEventListener("click", function (ev) {
    var b = ev.target.closest("[data-wd]"); if (!b) return;
    var d = Number(b.dataset.wd), i = state.quarterWeekend.indexOf(d);
    if (i >= 0) state.quarterWeekend.splice(i, 1); else state.quarterWeekend.push(d);
    if (state.quarterWeekend.length > 6) state.quarterWeekend.splice(state.quarterWeekend.indexOf(d), 1); // at least one working day
    b.setAttribute("aria-pressed", String(state.quarterWeekend.indexOf(d) >= 0));
    syncDaysOff();
  });
  state.quarterWeekend = [];
  setDaysOff(planRhythm(0).weekend);

  function resetQuarterForm() {
    var form = $("#quarterForm");
    form.reset();
    $("#categoryRows").innerHTML = "";
    addCategoryRow();
    state.editingQuarterId = null;
    state.deletedCategoryIds = [];
    $("#btnQuarterSubmit").textContent = T("Save quarter", "حفظ ربع السنة");
    $("#btnCancelQuarterEdit").hidden = true;
    $("#quarterCopyFromBox").hidden = false;
    $("#quarterCopyFrom").value = "";
    $("#quarterCopyProgress").checked = false;
    fillCopyFrom();
    syncCopyFrom();
    syncLengthPicks();
    setDaysOff(planRhythm(0).weekend); // a new quarter starts with the plan's weekend
  }

  $("#btnCancelQuarterEdit").addEventListener("click", function () {
    resetQuarterForm();
    $("#addQuarterBox").open = false;
  });

  $("#btnEditQuarter").addEventListener("click", function () {
    if (!state.quarterDetail) return;
    var q = state.quarterDetail.quarter;
    showQuarterGallery(); // the create/edit form lives in the gallery view
    var form = $("#quarterForm");
    form.elements.name.value = q.name;
    form.elements.start_date.value = String(q.start_date).slice(0, 10);
    form.elements.end_date.value = String(q.end_date).slice(0, 10);
    form.elements.anti_perfectionist.checked = !!q.anti_perfectionist;
    form.elements.plan_phase.value = q.plan_phase ? String(q.plan_phase) : "";
    setDaysOff(planRhythm(q.plan_phase, q.weekend).weekend);
    $("#categoryRows").innerHTML = "";
    state.deletedCategoryIds = [];
    (state.quarterDetail.categories || []).forEach(function (c) { addCategoryRow(c); });
    if (!state.quarterDetail.categories.length) addCategoryRow();
    state.editingQuarterId = q.id;
    $("#quarterCopyFromBox").hidden = true;
    $("#quarterCopyFrom").value = "";
    syncCopyFrom();
    syncLengthPicks();
    $("#btnQuarterSubmit").textContent = T("Update quarter", "تحديث ربع السنة");
    $("#btnCancelQuarterEdit").hidden = false;
    $("#addQuarterBox").open = true;
    form.scrollIntoView({ behavior: "smooth", block: "center" });
  });

  $("#btnDeleteQuarter").addEventListener("click", function () {
    if (!state.quarterDetail) return;
    var q = state.quarterDetail.quarter;
    if (!confirm(T('Delete quarter "' + q.name + '"? Its categories will be removed (logged tasks are kept, just uncategorized).', 'تمسح ربع السنة "' + q.name + '"؟ تصنيفاته هتتشال (المهام المسجلة هتفضل، بس من غير تصنيف).'))) return;
    api("/api/quarters?id=" + q.id, { method: "DELETE" })
      .then(function () { playDeleteSound(); toast(T("Quarter deleted", "ربع السنة اتمسح")); remember("quarter-id", null); return loadQuarters(); })
      .then(function () { showQuarterGallery(); })
      .catch(function (e) { toast(e.message, true); });
  });

  /* ---------------- copy categories (with goals) to another quarter ---------------- */

  function copyTargetDefault(current, others) {
    var saved = Number(recall("copy-target"));
    var pick = others.filter(function (q) { return q.id === saved; })[0];
    if (pick) return pick.id;
    // otherwise the quarter that comes right after this one — the usual case is
    // carrying this quarter's plan into the next — else the newest other one
    var start = String(current.start_date).slice(0, 10);
    var later = others.filter(function (q) { return String(q.start_date).slice(0, 10) > start; })
      .sort(function (a, b) { return String(a.start_date) < String(b.start_date) ? -1 : 1; });
    return (later[0] || others[0]).id;
  }

  function syncCopyToggle() {
    var boxes = $("#copyCategoryList").querySelectorAll("input");
    var checked = $("#copyCategoryList").querySelectorAll("input:checked").length;
    $("#copyToggleAll").textContent = checked === boxes.length ? T("Select none", "شيل التحديد") : T("Select all", "حدد الكل");
    $("#btnCopySubmit").disabled = !checked;
    $("#btnCopySubmit").textContent = checked ? T("Copy ", "نسخ ") + I18N.N(checked, "category", "categories", ["تصنيف", "تصنيفين", "تصنيفات", "تصنيف"]) : T("Copy", "نسخ");
  }

  function openCopyDialog(onlyIds) {
    var data = state.quarterDetail;
    if (!data || !data.categories.length) return;
    var others = (state.quarters || []).filter(function (q) { return q.id !== data.quarter.id; });
    if (!others.length) { toast(T("Create another quarter first, then copy into it.", "اعمل ربع سنة تاني الأول، وبعدين انسخ فيه.")); return; }

    var select = $("#copyTarget");
    select.innerHTML = others.map(function (q) {
      return '<option value="' + q.id + '">' + esc(q.name) + " · " + fmtDate(q.start_date) + " – " + fmtDate(q.end_date) + "</option>";
    }).join("");
    select.value = String(copyTargetDefault(data.quarter, others));

    $("#copyCategoryList").innerHTML = data.categories.map(function (c) {
      var n = (c.goals || []).length;
      var on = !onlyIds || onlyIds.indexOf(c.id) !== -1;
      return '<label class="copy-dialog__item">' +
        '<input type="checkbox" value="' + c.id + '"' + (on ? " checked" : "") + ' />' +
        '<span class="copy-dialog__name">' + esc(c.name) + '</span>' +
        '<span class="muted">' + (n ? I18N.N(n, "goal", "goals", ["هدف", "هدفين", "أهداف", "هدف"]) : T("no goals", "مفيش أهداف")) + '</span>' +
      '</label>';
    }).join("");
    $("#copyForm").elements.keep_progress.checked = false;
    syncCopyToggle();
    $("#copyDialog").showModal();
  }

  /* ---------------- the 2027 plan from Notion, copied in once ----------------
     owner, 2026-12-30: "in Notion I have the target for all … copy once into the site". The first 21-day quarter of
     his Notion "Workstation" page (Y1 · Cycle 1 · Q1, 1–21 Jan 2027): its six areas, the weekly hours Notion gives
     four of them, and their targets as numbered goals. Nothing is written until the popup is approved; a quarter
     already running on 1 Jan takes it in (its dates stay), a category of the same name is reused and a goal it
     already has is skipped, so running it twice adds nothing. Edited here from then on, not in Notion. */
  var NOTION_Q1 = {
    name: "Y1 · Cycle 1 · Q1 — Let's Go!", start: "2027-01-01", end: "2027-01-21",
    cats: [
      { name: "🕌 Religion", hours: null, goals: [["Prayers in the masjid (5 a day)", 105, "prayers"], ["Azkar El-Sabah", 21, "days"], ["Azkar El-Masaa", 21, "days"]] },
      { name: "💪 Health", hours: null, goals: [["Days with 8,000 steps", 21, "days"], ["Days of natural food (Friday free)", 18, "days"], ["Days with 3 L water (0.5 L each prayer)", 21, "days"]] },
      { name: "🏢 Business", hours: 30, track: "biz", goals: [["GoBachaloria: product and content finished", 1, "done"], ["GoBachaloria: operations system ready", 1, "done"], ["GoBachaloria: marketing plan ready to launch 22 Jan", 1, "done"]] },
      { name: "💰 Cashflow", hours: 15, track: "job", goals: [["Tailored job applications, PM first then ICT Teacher (goal: a job at 2,500 USD/month)", 15, "applications"], ["Follow-ups 7 days after applying", 15, "follow-ups"]] },
      { name: "📚 Learning", hours: 7.5, track: "learn", goals: [["Content creation course, applied on every video", 3, "videos"]] },
      { name: "🎥 Personal Branding", hours: 3.5, track: "brand", goals: [["YouTube videos, Arabic personal channel", 3, "videos"], ["Shorts", 6, "shorts"]] }
    ]
  };
  var NOTION_PLAN = null; // what the open popup will do
  function nameKey(s) { return String(s || "").toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, " ").trim(); }
  function notionPlan() {
    var qs = state.quarters || [];
    var q = qs.filter(function (x) { return String(x.start_date).slice(0, 10) <= NOTION_Q1.start && String(x.end_date).slice(0, 10) >= NOTION_Q1.start; })[0];
    var got = q ? api("/api/quarters?id=" + q.id) : Promise.resolve({ categories: [] });
    return got.then(function (d) {
      var have = d.categories || [];
      var steps = NOTION_Q1.cats.map(function (c) {
        var ex = have.filter(function (h) { return nameKey(h.name) === nameKey(c.name); })[0];
        var titles = {}; (ex && ex.goals || []).forEach(function (g) { titles[nameKey(g.title)] = 1; });
        return { cat: c, ex: ex || null, goals: c.goals.filter(function (g) { return !titles[nameKey(g[0])]; }) };
      });
      return { q: q || null, have: have, steps: steps, n: steps.reduce(function (a, x) { return a + (x.ex ? 0 : 1) + x.goals.length; }, 0) };
    });
  }
  function openNotionDialog() {
    var btn = $("#btnNotionImport"); busy(btn, true);
    loadQuarters().then(notionPlan).then(function (p) {
      NOTION_PLAN = p;
      var d = function (x) { return String(x).slice(0, 10); };
      $("#notionWhere").textContent = p.q
        ? T("Into your quarter \u201c" + p.q.name + "\u201d (" + d(p.q.start_date) + " → " + d(p.q.end_date) + "). Its dates and what is already in it stay as they are.", "في ربعك \u201c" + p.q.name + "\u201d (" + d(p.q.start_date) + " ← " + d(p.q.end_date) + "). تواريخه واللي فيه يفضلوا زي ما هم.")
        : T("A new quarter: \u201c" + NOTION_Q1.name + "\u201d, 1 → 21 Jan 2027.", "ربع جديد: \u201c" + NOTION_Q1.name + "\u201d، من 1 لـ 21 يناير 2027.");
      $("#notionList").innerHTML = p.steps.map(function (x) {
        var c = x.cat, hrs = c.hours ? " · " + c.hours + T(" h a week", " ساعة في الأسبوع") : " · " + T("goals only", "أهداف بس");
        var head = x.ex ? T("already there: adds its missing goals", "موجود: بيضيف الأهداف الناقصة بس") : T("new category", "تصنيف جديد") + hrs;
        return '<div class="notion-cat' + (x.ex && !x.goals.length ? " is-done" : "") + '"><b>' + esc(c.name) + "</b> <small>" + esc(head) + "</small>" +
          (x.goals.length ? "<ul>" + x.goals.map(function (g) { return "<li>" + esc(g[0]) + " <b>0 / " + esc(g[1]) + "</b> <small>" + esc(g[2]) + "</small></li>"; }).join("") + "</ul>"
            : '<p class="muted">' + esc(T("✓ Nothing new", "✓ مفيش جديد")) + "</p>") + "</div>";
      }).join("");
      $("#btnNotionApprove").disabled = !p.n;
      $("#btnNotionApprove").textContent = p.n ? T("Approve and add", "موافق، ضيف") : T("Nothing new to add", "مفيش جديد يتضاف");
      $("#notionDialog").showModal();
    }).catch(function (e) { toast(e.message, true); }).then(function () { busy(btn, false); });
  }
  function applyNotionPlan(p) {
    // 1. the quarter (new, or the one running on 1 Jan) and the categories it lacks, kept in their order
    var newCats = p.steps.filter(function (x) { return !x.ex; }).map(function (x) { return { name: x.cat.name, weekly_hours: x.cat.hours, track: x.cat.track || null }; });
    var mk = p.q
      ? (newCats.length
          ? api("/api/quarters?id=" + p.q.id, { method: "PATCH", body: { categories: p.have.map(function (h) { return { id: h.id, name: h.name, weekly_hours: h.weekly_hours, track: h.track }; }).concat(newCats) } })
          : Promise.resolve()).then(function () { return p.q.id; })
      : api("/api/quarters", { method: "POST", body: { name: NOTION_Q1.name, start_date: NOTION_Q1.start, end_date: NOTION_Q1.end, categories: newCats } }).then(function (r) { return r.quarter.id; });
    return mk.then(function (qid) {
      // 2. each goal into its category, one after the other so their order stays
      return api("/api/quarters?id=" + qid).then(function (d) {
        var byName = {}; (d.categories || []).forEach(function (c) { byName[nameKey(c.name)] = c.id; });
        var chain = Promise.resolve(), added = 0;
        p.steps.forEach(function (x) {
          var cid = x.ex ? x.ex.id : byName[nameKey(x.cat.name)];
          if (!cid) return;
          x.goals.forEach(function (g) {
            chain = chain.then(function () { return api("/api/goals", { method: "POST", body: { category_id: cid, title: g[0], target: g[1], unit: g[2], log_date: todayISO() } }).then(function () { added++; }); });
          });
        });
        return chain.then(function () { return { qid: qid, cats: newCats.length, goals: added }; });
      });
    });
  }
  $("#btnNotionImport").addEventListener("click", openNotionDialog);
  $("#btnNotionCancel").addEventListener("click", function () { $("#notionDialog").close(); });
  $("#notionDialog").addEventListener("click", function (ev) { if (ev.target === this) this.close(); });
  $("#btnNotionApprove").addEventListener("click", function () {
    var p = NOTION_PLAN, btn = this; if (!p || !p.n) return;
    busy(btn, true);
    applyNotionPlan(p).then(function (r) {
      $("#notionDialog").close(); playAddSound();
      remember("quarter-id", r.qid);
      toast(T("✓ From Notion: ", "✓ من نوشن: ") + r.cats + T(" categories, ", " تصنيفات، ") + r.goals + T(" goals", " أهداف"));
      return loadQuarters();
    }).catch(function (e) { toast(e.message, true); }).then(function () { busy(btn, false); NOTION_PLAN = null; });
  });

  $("#btnCopyCategories").addEventListener("click", function () { openCopyDialog(null); });
  $("#copyCategoryList").addEventListener("change", syncCopyToggle);
  $("#copyToggleAll").addEventListener("click", function () {
    var boxes = $("#copyCategoryList").querySelectorAll("input");
    var all = $("#copyCategoryList").querySelectorAll("input:checked").length === boxes.length;
    boxes.forEach(function (b) { b.checked = !all; });
    syncCopyToggle();
  });
  $("#btnCopyCancel").addEventListener("click", function () { $("#copyDialog").close(); });
  // a click on the backdrop (outside the form) closes it too
  $("#copyDialog").addEventListener("click", function (ev) { if (ev.target === this) this.close(); });

  $("#copyForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var ids = Array.prototype.map.call($("#copyCategoryList").querySelectorAll("input:checked"), function (b) { return Number(b.value); });
    if (!ids.length) return;
    var toId = Number($("#copyTarget").value);
    var target = (state.quarters || []).filter(function (q) { return q.id === toId; })[0];
    var btn = $("#btnCopySubmit");
    busy(btn, true);
    api("/api/quarters?copy_categories=1", {
      method: "POST",
      body: { to_quarter_id: toId, category_ids: ids, keep_progress: this.elements.keep_progress.checked, log_date: todayISO() },
    }).then(function (r) {
      remember("copy-target", toId);
      $("#copyDialog").close();
      playAddSound();
      var parts = [];
      if (r.categories_added) parts.push(I18N.N(r.categories_added, "category", "categories", ["تصنيف", "تصنيفين", "تصنيفات", "تصنيف"]));
      if (r.goals_added) parts.push(I18N.N(r.goals_added, "goal", "goals", ["هدف", "هدفين", "أهداف", "هدف"]));
      var msg = parts.length ? T("Copied ", "اتنسخ ") + parts.join(T(" and ", " و")) : T("Nothing new to copy", "مفيش جديد يتنسخ");
      if (r.categories_merged) msg += T(" — " + r.categories_merged + " already there, merged", " — " + r.categories_merged + " كانوا موجودين واتدمجوا");
      toast(msg + (target ? T(" into ", " في ") + target.name : ""));
    }).catch(function (e) { toast(e.message, true); })
      .then(function () { busy(btn, false); syncCopyToggle(); });
  });

  $("#quarterForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var form = this;
    var btn = $("#btnQuarterSubmit");
    var b = formData(form);
    var rows = Array.prototype.slice.call($("#categoryRows").children);
    // a saved category with its name cleared is a mistake to point at, not a deletion
    // (only the ✕ removes one); an empty new row is just left out
    var unnamed = rows.filter(function (row) { return row.dataset.id && !row.querySelector("[name=cat_name]").value.trim(); })[0];
    if (unnamed) {
      var inp = unnamed.querySelector("[name=cat_name]");
      toast(T("A category needs a name — to remove it, use its ✕", "التصنيف لازم يبقى ليه اسم — لو عايز تشيله دوس على ✕ اللي جنبه"), true);
      inp.focus();
      return;
    }
    var categories = rows.map(function (row) {
      var hoursVal = row.querySelector("[name=cat_hours]").value;
      return {
        id: row.dataset.id ? Number(row.dataset.id) : undefined,
        name: row.querySelector("[name=cat_name]").value.trim(),
        weekly_hours: hoursVal ? Number(hoursVal) : null,
        track: row.querySelector("[name=cat_track]").value || null,
        // the chips as they stand (a guess not touched is saved too, so it stays what was shown)
        week_cats: Array.prototype.map.call(row.querySelectorAll('[data-week-cat][aria-pressed="true"]'), function (b) { return b.dataset.weekCat; }),
      };
    }).filter(function (c) { return c.name; });
    var deletedIds = state.editingQuarterId ? (state.deletedCategoryIds || []).slice() : [];
    // what is about to be lost, by name, before it is
    if (deletedIds.length) {
      var gone = ((state.quarterDetail && state.quarterDetail.categories) || []).filter(function (c) { return deletedIds.indexOf(Number(c.id)) >= 0; });
      var lines = gone.map(function (c) {
        var gs = (c.goals || []).map(function (g) { return "   · " + g.title; });
        return "• " + c.name + (gs.length ? T(" — its goals:\n", " — وأهدافه:\n") + gs.join("\n") : T(" (no goals)", " (مفيهوش أهداف)"));
      });
      if (!confirm(T("Delete " + I18N.N(gone.length, "category", "categories", null) + " with all their goals and history? This can't be undone.\n\n",
        "تمسح " + I18N.N(gone.length, "category", "categories", ["تصنيف", "تصنيفين", "تصنيفات", "تصنيف"]) + " بكل أهدافهم وتاريخهم؟ مش هينفع ترجعهم.\n\n") + lines.join("\n"))) return;
    }
    var body = {
      name: b.name, start_date: b.start_date, end_date: b.end_date,
      anti_perfectionist: form.elements.anti_perfectionist.checked,
      plan_phase: form.elements.plan_phase.value ? Number(form.elements.plan_phase.value) : null,
      weekend: (state.quarterWeekend || []).slice().sort(),
      categories: categories,
    };
    // the server deletes only these; a category left out of the list is kept
    if (state.editingQuarterId) body.deleted_ids = deletedIds;

    busy(btn, true);
    var editingId = state.editingQuarterId;
    var copyFrom = editingId ? 0 : Number($("#quarterCopyFrom").value) || 0;
    var keepProgress = $("#quarterCopyProgress").checked;
    (editingId ? api("/api/quarters?id=" + editingId, { method: "PATCH", body: body })
               : api("/api/quarters", { method: "POST", body: body }))
      // born as a copy: the older cycle's categories and goals, carried over whole
      .then(function (r) {
        var newId = r.quarter && r.quarter.id;
        if (!copyFrom || !newId) return { r: r, copied: "" };
        return api("/api/quarters?id=" + copyFrom).then(function (src) {
          var ids = (src.categories || []).map(function (c) { return c.id; });
          if (!ids.length) return { r: r, copied: T(" — that cycle had nothing to copy", " — الدورة دي ماكانش فيها حاجة تتنسخ") };
          return api("/api/quarters?copy_categories=1", {
            method: "POST",
            body: { to_quarter_id: newId, category_ids: ids, keep_progress: keepProgress, log_date: todayISO() },
          }).then(function (c) {
            return { r: r, copied: T(" with ", " ومعاه ") + I18N.N(c.categories_added, "category", "categories", ["تصنيف", "تصنيفين", "تصنيفات", "تصنيف"]) +
              (c.goals_added ? T(" and ", " و") + I18N.N(c.goals_added, "goal", "goals", ["هدف", "هدفين", "أهداف", "هدف"]) : "") +
              T(" from ", " من ") + src.quarter.name };
          });
        });
      })
      .then(function (done) {
        var r = done.r;
        toast(editingId ? T("Quarter updated ✓", "ربع السنة اتحدّث ✓") : T("Quarter created" + done.copied + " ✓", "ربع السنة اتعمل" + done.copied + " ✓"));
        if (!editingId) playAddSound();
        resetQuarterForm();
        $("#addQuarterBox").open = false;
        return loadQuarters().then(function () {
          var newId = editingId || (r.quarter && r.quarter.id);
          if (newId) {
            state.selectedQuarterId = newId;
            return loadQuarterDetail(newId).then(function () { showQuarterDetailView(); });
          }
        });
      })
      .catch(function (e) { toast(e.message, true); })
      .finally(function () { busy(btn, false); });
  });

  addCategoryRow(); // one empty row to start with

  /* ---------------- days: a photo gallery, one tile per day in the selected quarter ---------------- */


  /* ---------------- a day's photo, before it is saved (owner, 2026-11-27) ----------------
     "Check the orientation while uploading, and crop, reposition or fit." The picture is read the
     way the camera held it (its orientation tag is applied), then shown in the frame it will hang
     in: drag to move it, zoom, turn it a quarter at a time, or Fit to keep the whole picture.
     Saved: the square as framed (the small one on the rope) and the whole picture, turned the same
     way, for the full-size view. */
  function loadOrientedImage(file) {
    var viaTag = function () {
      return new Promise(function (resolve, reject) {
        var url = URL.createObjectURL(file), img = new Image();
        img.onload = function () { resolve({ src: img, w: img.naturalWidth, h: img.naturalHeight, done: function () { URL.revokeObjectURL(url); } }); };
        img.onerror = function () { URL.revokeObjectURL(url); reject(new Error(T("Could not read that image", "مقدرناش نقرا الصورة دي"))); };
        img.src = url;   // an <img> turns the picture by its orientation tag on its own
      });
    };
    if (!window.createImageBitmap) return viaTag();
    return createImageBitmap(file, { imageOrientation: "from-image" })
      .then(function (bmp) { return { src: bmp, w: bmp.width, h: bmp.height, done: function () { if (bmp.close) bmp.close(); } }; })
      .catch(viaTag);
  }
  function editDayPhoto(file) {
    return loadOrientedImage(file).then(function (im) {
      return new Promise(function (resolve, reject) {
        // the working copy: never larger than 1800 on its long side, turned as chosen
        var st = { rot: 0, mode: "fill", zoom: 1, cx: 0.5, cy: 0.5 }, work = document.createElement("canvas");
        var bake = function () {
          var k = Math.min(1, 1800 / Math.max(im.w, im.h)), w = Math.max(1, Math.round(im.w * k)), h = Math.max(1, Math.round(im.h * k)), q = st.rot % 2;
          work.width = q ? h : w; work.height = q ? w : h;
          var c = work.getContext("2d"); c.save(); c.translate(work.width / 2, work.height / 2); c.rotate(st.rot * Math.PI / 2); c.drawImage(im.src, -w / 2, -h / 2, w, h); c.restore();
        };
        var paint = function (cv) {
          var S = cv.width, c = cv.getContext("2d"), w = work.width, h = work.height;
          c.fillStyle = "#F4EDE0"; c.fillRect(0, 0, S, S);
          if (st.mode === "fit") {
            // the whole picture, on a soft blurred copy of itself so the frame is still full
            var cov = Math.max(S / w, S / h) * 1.15;
            c.save(); if ("filter" in c) c.filter = "blur(" + Math.round(S / 22) + "px) brightness(0.92)"; c.globalAlpha = 0.9; c.drawImage(work, (S - w * cov) / 2, (S - h * cov) / 2, w * cov, h * cov); c.restore();
            var k = Math.min(S / w, S / h); c.drawImage(work, (S - w * k) / 2, (S - h * k) / 2, w * k, h * k);
            return;
          }
          var sc = Math.max(S / w, S / h) * st.zoom, hw = S / 2 / (w * sc), hh = S / 2 / (h * sc);
          st.cx = Math.max(hw, Math.min(1 - hw, st.cx)); st.cy = Math.max(hh, Math.min(1 - hh, st.cy));   // never past the picture's edge
          c.drawImage(work, S / 2 - st.cx * w * sc, S / 2 - st.cy * h * sc, w * sc, h * sc);
        };
        var el = document.createElement("div"); el.className = "pcrop"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", T("Frame the photo", "ظبّط الصورة"));
        el.innerHTML = '<div class="pcrop__box"><h3>' + T("Frame the photo", "ظبّط الصورة") + '</h3>' +
          '<div class="pcrop__frame"><canvas class="pcrop__cv" width="640" height="640"></canvas><i class="pcrop__grid" aria-hidden="true"></i></div>' +
          '<p class="pcrop__hint muted"></p>' +
          '<div class="pcrop__tools"><button type="button" class="btn btn--ghost btn--sm" data-pc="left" aria-label="' + T("Turn left", "لف شمال") + '">⟲ ' + T("Turn", "لف") + '</button>' +
            '<button type="button" class="btn btn--ghost btn--sm" data-pc="right" aria-label="' + T("Turn right", "لف يمين") + '">⟳ ' + T("Turn", "لف") + '</button>' +
            '<span class="pcrop__modes" role="group"><button type="button" data-pc="fill">' + T("Fill", "املا") + '</button><button type="button" data-pc="fit">' + T("Fit", "كلها") + "</button></span></div>" +
          '<label class="pcrop__zoom">' + T("Zoom", "زوم") + ' <input type="range" min="1" max="4" step="0.01" value="1" data-pc-zoom></label>' +
          '<div class="pcrop__acts"><button type="button" class="btn btn--ghost" data-pc="cancel">' + T("Cancel", "إلغاء") + '</button><button type="button" class="btn btn--primary" data-pc="save">' + T("Save photo", "احفظ الصورة") + "</button></div></div>";
        document.body.appendChild(el);
        var cv = el.querySelector(".pcrop__cv"), zoom = el.querySelector("[data-pc-zoom]"), hint = el.querySelector(".pcrop__hint");
        var draw = function () {
          paint(cv);
          el.querySelectorAll(".pcrop__modes button").forEach(function (b) { b.classList.toggle("is-on", b.getAttribute("data-pc") === st.mode); b.setAttribute("aria-pressed", b.getAttribute("data-pc") === st.mode); });
          zoom.disabled = st.mode === "fit"; cv.classList.toggle("is-fit", st.mode === "fit"); el.querySelector(".pcrop__grid").hidden = st.mode === "fit";
          hint.textContent = st.mode === "fit" ? T("The whole picture is kept. Turn it if it is on its side.", "الصورة كلها باينة. لفها لو مقلوبة.") : T("Drag to move it, zoom to get closer. Turn it if it is on its side.", "اسحب تحرّكها، وقرّب بالزوم. لفها لو مقلوبة.");
        };
        var finish = function (out) { document.removeEventListener("keydown", onKey); el.remove(); im.done(); if (out) resolve(out); else reject({ cancelled: true }); };
        var onKey = function (e) { if (e.key === "Escape") finish(null); };
        document.addEventListener("keydown", onKey);
        el.addEventListener("click", function (e) {
          var b = e.target.closest("[data-pc]"), k = b && b.getAttribute("data-pc");
          if (e.target === el || k === "cancel") return finish(null);
          if (!k) return;
          if (k === "left" || k === "right") { var ox = st.cx, oy = st.cy; st.rot = (st.rot + (k === "right" ? 1 : 3)) % 4; if (k === "right") { st.cx = 1 - oy; st.cy = ox; } else { st.cx = oy; st.cy = 1 - ox; } bake(); return draw(); }
          if (k === "fill" || k === "fit") { st.mode = k; return draw(); }
          if (k === "save") {
            var th = document.createElement("canvas"); th.width = th.height = 400; paint(th);
            return finish({ thumb: th.toDataURL("image/jpeg", 0.78), full: work.toDataURL("image/jpeg", 0.85) });
          }
        });
        zoom.addEventListener("input", function () { st.zoom = +zoom.value || 1; draw(); });
        cv.addEventListener("wheel", function (e) { if (st.mode !== "fill") return; e.preventDefault(); st.zoom = Math.max(1, Math.min(4, st.zoom * (e.deltaY < 0 ? 1.06 : 0.94))); zoom.value = st.zoom; draw(); }, { passive: false });
        // one finger moves it, two fingers zoom
        var pts = {}, pinch0 = 0, zoom0 = 1;
        var dist = function () { var k = Object.keys(pts); return Math.hypot(pts[k[0]].x - pts[k[1]].x, pts[k[0]].y - pts[k[1]].y); };
        cv.addEventListener("pointerdown", function (e) { if (st.mode !== "fill") return; pts[e.pointerId] = { x: e.clientX, y: e.clientY }; try { cv.setPointerCapture(e.pointerId); } catch (x) {} if (Object.keys(pts).length === 2) { pinch0 = dist(); zoom0 = st.zoom; } });
        cv.addEventListener("pointermove", function (e) {
          var p = pts[e.pointerId]; if (!p) return;
          var n = Object.keys(pts).length, dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
          if (n === 2 && pinch0) { st.zoom = Math.max(1, Math.min(4, zoom0 * dist() / pinch0)); zoom.value = st.zoom; return draw(); }
          if (n !== 1) return;
          var shown = cv.getBoundingClientRect().width, sc = Math.max(shown / work.width, shown / work.height) * st.zoom;
          st.cx -= dx / (work.width * sc); st.cy -= dy / (work.height * sc); draw();
        });
        var up = function (e) { delete pts[e.pointerId]; pinch0 = 0; };
        cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
        bake(); draw();
        var sv = el.querySelector('[data-pc="save"]'); if (sv) sv.focus();
      });
    });
  }

  // the whole tracked span: the earliest quarter's first day to the latest one's last
  function allQuartersSpan() {
    var qs = state.quarters || [];
    return {
      from: qs.reduce(function (m, q) { var d = String(q.start_date).slice(0, 10); return d < m ? d : m; }, "9999-12-31"),
      to: qs.reduce(function (m, q) { var d = String(q.end_date).slice(0, 10); return d > m ? d : m; }, "0000-01-01"),
    };
  }

  // Goals across every quarter, each quarter's goals kept inside their own
  // quarter. Summing them all together would have Q3's targets weighing on a
  // day in Q2, when those goals didn't exist yet.
  function goalsSeriesAllQuarters(log) {
    var byQuarter = {};
    (log || []).forEach(function (r) { (byQuarter[r.quarter_id] = byQuarter[r.quarter_id] || []).push(r); });
    var values = {}, estimated = {};
    (state.quarters || []).forEach(function (q) {
      var rows = byQuarter[q.id];
      if (!rows) return;
      var series = goalsSeries(rows, String(q.start_date).slice(0, 10), String(q.end_date).slice(0, 10));
      Object.keys(series.values).forEach(function (d) { values[d] = series.values[d]; });
      Object.keys(series.estimated).forEach(function (d) { estimated[d] = true; });
    });
    return { values: values, estimated: estimated };
  }

  function loadDaysGallery(opts) {
    var quarters = state.quarters || [];
    var all = state.daysScope === "all" && quarters.length > 0;
    var quarter = state.quarterDetail && state.quarterDetail.quarter;
    /* owner, 2026-11-27: the days start where the plan starts, and a day's percentage is its plan in
       My week (the blocks ticked), so the tab works with no quarter at all. */
    var MW = window.MyWeek && window.MyWeek.loaded ? window.MyWeek : null, planFrom = MW && MW.start;
    if (MW && !MW.loaded()) { clearTimeout(loadDaysGallery.wait); loadDaysGallery.wait = setTimeout(function () { if (!document.querySelector('.tabpanel[data-tabpanel="days"]').hidden) loadDaysGallery({ animate: false }); }, 900); }
    if (!all && !quarter && planFrom) {
      $("#noDaysQuarter").hidden = true; $("#daysQuarterPicker").hidden = true;
      // owner, 2026-11-27: the number of cards is the quarter's. With a quarter it is that quarter's days
      // (below); with none yet, one quarter of 13 weeks from the plan's first day
      var pTo = addDays(planFrom, 90);
      $("#daysQuarterLabel").textContent = fmtDate(planFrom) + " – " + fmtDate(pTo) + " · " + T("91 days", "91 يوم");
      $("#daysGoalsValue").textContent = "—"; $("#daysGoalsSub").textContent = T("no quarter yet", "مفيش ربع لسه");
      return api("/api/day-photos?from=" + planFrom + "&to=" + pTo).then(function (r) {
        renderDaysGallery(planFrom, pTo, planStats([], planFrom, pTo), (r && r.photos) || [], Object.assign(opts || {}, { noQuarter: true }));
      }).catch(function (e) { toast(e.message, true); });
    }
    if (!all && !quarter) {
      $("#dayGallery").innerHTML = "";
      $("#noDaysQuarter").hidden = false;
      $("#daysQuarterLabel").textContent = "";
      $("#daysQuarterPicker").hidden = true;
      $("#daysAvgValue").textContent = "0%";
      $("#daysAvgSub").textContent = T("0 days tracked", "مفيش أيام متسجلة");
      $("#daysGoalsValue").textContent = "—";
      state.daysData = null;
      $("#focusRange").hidden = true;
      return Promise.resolve();
    }
    $("#noDaysQuarter").hidden = true;
    var picker = $("#daysQuarterPicker");
    picker.innerHTML = (quarters.length > 1 ? '<option value="all">' + T("All quarters", "كل الأرباع") + '</option>' : "") +
      quarters.map(function (q) { return '<option value="' + q.id + '">' + esc(q.name) + "</option>"; }).join("");
    picker.value = all ? "all" : String(quarter.id);
    renderCycleChips(quarters, picker.value);

    var span = all ? allQuartersSpan() : { from: String(quarter.start_date).slice(0, 10), to: String(quarter.end_date).slice(0, 10) };
    var from = span.from, to = span.to;
    if (!all && planFrom && from < planFrom && planFrom <= to) from = planFrom;   // one quarter: its days start with the plan
    $("#daysQuarterLabel").textContent = (all ? plural(quarters.length, "quarter") + " · " : quarters.length < 2 ? quarter.name + " · " : "") +
      fmtDate(from) + " – " + fmtDate(to);

    return Promise.all([
      api("/api/tasks?stats=1&from=" + from + "&to=" + to),
      api("/api/day-photos?from=" + from + "&to=" + to),
      api(all ? "/api/goals?history=1&all=1" : "/api/goals?history=1&quarter_id=" + quarter.id),
      all ? api("/api/goals?by_quarter=1") : Promise.resolve(null),
    ]).then(function (results) {
      opts = opts || {};
      var log = results[2].log || [];
      var series = all ? goalsSeriesAllQuarters(log) : goalsSeries(log, from, to);
      opts.goalsByDate = series.values;
      opts.goalsEstimatedByDate = series.estimated;
      opts.all = all;
      opts.goalsByQuarter = results[3] ? results[3].goals || [] : null;
      renderDaysGallery(from, to, planStats(results[0].stats, from, to), results[1].photos, opts);
    }).catch(function (e) { toast(e.message, true); });
  }

  // a day's done / total: from its plan in My week (minutes ticked of minutes planned) from the plan's
  // first day on; an older day keeps what its to-do list says
  function planStats(stats, from, to) {
    var MW = window.MyWeek, out = (stats || []).filter(function (x) { return !MW || !MW.start || String(x.date).slice(0, 10) < MW.start; });
    if (!MW || !MW.loaded || !MW.loaded()) return stats || [];
    for (var d = from > MW.start ? from : MW.start; d <= to; d = addDays(d, 1)) { var p = MW.pct(d); if (p) out.push({ date: d, done: p.done, total: p.total, mins: true }); }
    return out;
  }

  /* The quarters as a row of cards: name, dates, and "Now" on the running one.
     A tap writes into the hidden select, whose change handler does the rest. */
  function renderCycleChips(quarters, current) {
    var box = $("#daysQuarterChips");
    box.hidden = quarters.length < 2; // nothing to switch to
    if (box.hidden) { box.innerHTML = ""; return; }
    var today = todayISO();
    var chip = function (value, title, sub, glyph, now) {
      var on = String(value) === String(current);
      return '<button type="button" class="cycle-pick' + (on ? " is-on" : "") + (now ? " is-now" : "") + '" data-value="' + esc(value) + '" aria-pressed="' + on + '">' +
        '<span class="cycle-pick__glyph" aria-hidden="true">' + glyph + "</span>" +
        '<span class="cycle-pick__text"><b>' + esc(title) + "</b><small>" + esc(sub) + "</small></span>" +
        (now ? '<span class="cycle-pick__now">' + T("Now", "دلوقتي") + '</span>' : "") + "</button>";
    };
    var span = allQuartersSpan();
    box.innerHTML = chip("all", T("All quarters", "كل الأرباع"), plural(quarters.length, "quarter") + " · " + fmtDate(span.from) + " – " + fmtDate(span.to), "🗂", false) +
      quarters.map(function (q) {
        var from = String(q.start_date).slice(0, 10), to = String(q.end_date).slice(0, 10);
        var now = from <= today && today <= to;
        var done = to < today;
        return chip(q.id, q.name, fmtDate(from) + " – " + fmtDate(to), now ? "🚀" : done ? "🏁" : "🗓", now);
      }).join("");
    var on = box.querySelector(".is-on");
    if (on) setTimeout(function () { on.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" }); }, 50);
  }

  $("#daysQuarterChips").addEventListener("click", function (ev) {
    var b = ev.target.closest(".cycle-pick");
    if (!b || b.classList.contains("is-on")) return;
    var picker = $("#daysQuarterPicker");
    picker.value = b.getAttribute("data-value");
    this.querySelectorAll(".cycle-pick").forEach(function (x) {
      x.classList.toggle("is-on", x === b);
      x.setAttribute("aria-pressed", String(x === b));
    });
    picker.dispatchEvent(new Event("change"));
  });

  $("#daysQuarterPicker").addEventListener("change", function () {
    if (this.value === "all") {
      state.daysScope = "all";
      remember("days-scope", "all");
      loadDaysGallery();
      return;
    }
    var id = Number(this.value);
    if (!id) return;
    var wasAll = state.daysScope === "all";
    state.daysScope = null;
    remember("days-scope", null);
    if (id === state.selectedQuarterId) { if (wasAll) loadDaysGallery(); return; }
    state.selectedQuarterId = id;
    remember("quarter-id", String(id));
    loadQuarterDetail(id)
      .then(function () { return loadDaysGallery(); })
      .catch(function (e) { toast(e.message, true); });
  });

  /* Goals reached on each day of a quarter, from the goal log.

     Each goal holds its last logged value until it changes (a goal set to 40
     on Monday is still 40 on Wednesday if nobody touched it). A day's figure is
     the same target-weighted sum the quarter's goals bar uses, over the goals
     known by then. Days before the first reading have no value — the line
     starts where the record does, it isn't extended backwards — and nothing is
     drawn past today, where there is nothing to carry forward into yet. */
  function goalsSeries(log, from, to) {
    var today = todayISO();
    var latest = {}, byDate = {}, estimated = {}, i = 0;
    for (var d = from; d <= to && d <= today; d = addDays(d, 1)) {
      while (i < log.length && String(log[i].day).slice(0, 10) <= d) {
        latest[log[i].goal_id] = log[i];
        i++;
      }
      var ids = Object.keys(latest);
      if (!ids.length) continue;
      var cur = 0, tgt = 0, est = false;
      ids.forEach(function (id) {
        cur += Number(latest[id].current) || 0;
        tgt += Number(latest[id].target) || 0;
        if (latest[id].estimated) est = true;
      });
      byDate[d] = tgt > 0 ? Math.min(100, Math.round((cur / tgt) * 100)) : 0;
      // a day resting on even one backfilled reading is an estimate, not a record
      if (est) estimated[d] = true;
    }
    return { values: byDate, estimated: estimated };
  }

  function renderDaysGallery(from, to, stats, photos, opts) {
    opts = opts || {};
    var statsByDate = {};
    (stats || []).forEach(function (s) { statsByDate[s.date] = s; });
    var photosByDate = {};
    (photos || []).forEach(function (p) { photosByDate[p.task_date] = p.photo_data; });
    var estimatedByDate = {};
    (stats || []).forEach(function (s) { if (s.estimated) estimatedByDate[String(s.date).slice(0, 10)] = true; });

    // one walk of the whole quarter, for the chart and the quarter average. The
    // focus range only ever narrows what's drawn from this — it never re-fetches.
    var sumPct = 0, countedDays = 0, totalDays = 0, chartDays = [];
    var walk = from;
    while (walk <= to) {
      totalDays++;
      var st = statsByDate[walk];
      var p = st && st.total ? Math.round((st.done / st.total) * 100) : null;
      if (p != null) { sumPct += p; countedDays++; }
      chartDays.push({ date: walk, pct: p || 0, done: st ? st.done : 0, total: st ? st.total : 0, mins: !!(st && st.mins) });
      walk = addDays(walk, 1);
    }

    var avg = countedDays ? Math.round(sumPct / countedDays) : 0;
    $("#daysAvgValue").textContent = avg + "%";
    $("#daysAvgSub").textContent = T(countedDays + " of " + totalDays + " days tracked", countedDays + " من " + totalDays + " يوم متسجلين");

    var quarter = state.quarterDetail && state.quarterDetail.quarter;
    state.daysData = {
      quarterId: opts.all ? "all" : quarter ? quarter.id : null,
      from: from, to: to, days: chartDays, avg: avg,
      statsByDate: statsByDate, photosByDate: photosByDate, estimatedByDate: estimatedByDate,
      goalsByDate: opts.goalsByDate || {},
      goalsEstimatedByDate: opts.goalsEstimatedByDate || {},
    };

    if (opts.noQuarter) {
      // no quarter: the goals tile was filled by the caller
    } else if (opts.all) {
      // across quarters, each quarter's own goals figure counts once — one
      // quarter with far more goals shouldn't speak for all the others
      var byQuarter = {};
      (opts.goalsByQuarter || []).forEach(function (g) { (byQuarter[g.quarter_id] = byQuarter[g.quarter_id] || []).push(g); });
      var pcts = Object.keys(byQuarter).map(function (id) { return combinedGoalsPct(byQuarter[id]); })
        .filter(function (v) { return v != null; });
      var mean = pcts.length ? Math.round(pcts.reduce(function (a2, b) { return a2 + b; }, 0) / pcts.length) : null;
      $("#daysGoalsValue").textContent = mean == null ? "—" : mean + "%";
      $("#daysGoalsSub").textContent = mean == null
        ? T("no goals yet", "مفيش أهداف لسه")
        : T("averaged over ", "المتوسط على ") + plural(pcts.length, "quarter");
    } else {
      // the goals tile reads the live goals, not the log, so it always matches the
      // bar inside the quarter even on a day the log hasn't caught up with
      var allGoals = (state.quarterDetail && state.quarterDetail.categories || [])
        .reduce(function (acc, c) { return acc.concat(c.goals || []); }, []);
      var goalsNow = combinedGoalsPct(allGoals);
      $("#daysGoalsValue").textContent = goalsNow == null ? "—" : goalsNow + "%";
      $("#daysGoalsSub").textContent = goalsNow == null
        ? T("no goals in this quarter", "مفيش أهداف في الربع ده")
        : T("of ", "من ") + plural(allGoals.length, "goal") + T(", target-weighted", "، بوزن المستهدف");
    }
    renderDaysFocus({ animateChart: opts.animate !== false, animateTiles: opts.animate !== false });
  }

  // The photo grid for one date range — the focus filter decides which range, so
  // picking a week narrows the photos to that week too, not just the graph.
  // In "All quarters" the grid is broken into one run of weeks per quarter,
  // each under its own heading — a year of tiles in one unbroken run is
  // impossible to place. Days that fall between two quarters get a run of
  // their own, and only if anything was logged or photographed in them.
  function daySegments(from, to) {
    var data = state.daysData;
    if (!data || data.quarterId !== "all") return [{ label: null, from: from, to: to }];
    var hasData = function (a, b) {
      for (var d = a; d <= b; d = addDays(d, 1)) {
        var st = data.statsByDate[d];
        if ((st && st.total) || data.photosByDate[d]) return true;
      }
      return false;
    };
    var qs = (state.quarters || []).slice().sort(function (x, y) {
      return String(x.start_date) < String(y.start_date) ? -1 : 1;
    });
    var segs = [], cursor = from;
    qs.forEach(function (q) {
      var qf = String(q.start_date).slice(0, 10), qt = String(q.end_date).slice(0, 10);
      if (qf < cursor) qf = cursor;
      if (qt > to) qt = to;
      if (qt < qf) return;
      if (qf > cursor && hasData(cursor, addDays(qf, -1))) {
        segs.push({ label: T("Between quarters", "بين الأرباع"), from: cursor, to: addDays(qf, -1) });
      }
      segs.push({ label: q.name + " · " + fmtDate(qf) + " – " + fmtDate(qt), from: qf, to: qt });
      cursor = addDays(qt, 1);
    });
    if (cursor <= to && hasData(cursor, to)) segs.push({ label: T("Between quarters", "بين الأرباع"), from: cursor, to: to });
    return segs.length ? segs : [{ label: null, from: from, to: to }];
  }

  function renderDayTiles(from, to, animate) {
    var box = $("#dayGallery");
    box.innerHTML = "";
    paintWeekdayHead();
    daySegments(from, to).forEach(function (seg) {
      if (seg.label) {
        var head = document.createElement("div");
        head.className = "day-gallery__head";
        head.textContent = seg.label;
        box.appendChild(head);
      }
      renderTileRun(box, seg.from, seg.to, animate);
    });
  }

  /* A day with no picture, drawn rather than left as a camera emoji (owner,
     2026-10-16). It says which kind of empty it is: today is an invitation,
     a day already gone is plainly empty, and a day still to come is quiet.
     The mark is the summit from the logo, so an empty day still looks ours. */
  var SUMMIT = '<svg class="day-empty__mark" viewBox="0 0 48 36" aria-hidden="true">' +
    '<path class="day-empty__range" d="M3 31 L17 11 L26 23 L33 15 L45 31" />' +
    '<circle class="day-empty__sun" cx="37" cy="7" r="3.2" /></svg>';

  function emptyPhotoHtml(day, today) {
    var when = day === today ? "today" : day < today ? "past" : "future";
    var word = when === "today" ? T("Add photo", "ضيف صورة") : when === "past" ? T("No photo", "مفيش صورة") : T("Not yet", "لسه");
    return '<span class="day-empty day-empty--' + when + '">' + SUMMIT +
      '<span class="day-empty__word">' + word + "</span>" +
      (when === "future" ? "" : '<span class="day-empty__add">' + T("+ Add a photo", "+ ضيف صورة") + '</span>') + "</span>";
  }

  /* Adding or removing a day's picture builds the whole gallery again, which
     empties the page for a moment: the browser then pulls the scroll to the
     top, and on a phone you lose your place (owner, 2026-10-16). This holds on
     to where that day sits on the screen and puts it back afterwards. */
  function keepDayPlace(date) {
    var el = document.querySelector('[data-day="' + date + '"]');
    if (!el) return function () {};
    var was = el.getBoundingClientRect().top;
    return function () {
      var again = function () {
        var now = document.querySelector('[data-day="' + date + '"]');
        if (!now) return;
        var move = now.getBoundingClientRect().top - was;
        if (Math.abs(move) > 1) window.scrollTo(0, Math.max(0, window.scrollY + move));
      };
      // a phone scrolls the file input back into view after its picker closes,
      // and the picture lands a frame later again: hold the place through both
      again();
      requestAnimationFrame(again);
      setTimeout(again, 120);
      setTimeout(again, 400);
    };
  }

  function renderTileRun(box, from, to, animate) {
    var statsByDate = state.daysData.statsByDate;
    var photosByDate = state.daysData.photosByDate;
    var estimatedByDate = state.daysData.estimatedByDate || {};
    var today = todayISO();

    // weeks start Saturday: pad the grid with blank cells so day `from`
    // lands in its real weekday column and every row is one calendar week
    var leadingBlanks = (new Date(from + "T00:00:00Z").getUTCDay() - weekFirstDow() + 7) % 7;
    for (var i = 0; i < leadingBlanks; i++) {
      var blank = document.createElement("div");
      blank.className = "day-tile day-tile--placeholder";
      box.appendChild(blank);
    }

    var d = from;
    while (d <= to) {
      var s = statsByDate[d];
      var pct = s && s.total ? Math.round((s.done / s.total) * 100) : null;
      var photo = photosByDate[d];

      var estimated = !!estimatedByDate[d];
      var tile = document.createElement("div");
      tile.className = "day-tile" + (photo ? " day-tile--has-photo" : "") + (d === today ? " day-tile--today" : "") +
        (estimated ? " day-tile--estimated" : "") + (animate ? " day-tile--enter" : "");
      tile.setAttribute("data-day", d);
      if (estimated) {
        // written in afterwards rather than ticked off on the day itself
        var mark = document.createElement("span");
        mark.className = "day-tile__estimated";
        mark.textContent = T("estimated", "تقديري");
        mark.title = T("These tasks were written in afterwards, not tracked on the day", "المهام دي اتكتبت بعدين، مش متسجلة في نفس اليوم");
        tile.appendChild(mark);
      }

      var photoLabel = document.createElement("div");
      photoLabel.className = "day-tile__photo";
      if (photo) photoLabel.style.backgroundImage = "url(" + photo + ")";
      else photoLabel.innerHTML = emptyPhotoHtml(d, today);
      var fileInput = document.createElement("input");
      fileInput.type = "file";
      fileInput.accept = "image/*";
      photoLabel.appendChild(fileInput);
      tile.appendChild(photoLabel);

      photoLabel.addEventListener("click", function (dd, ph, input) {
        return function () { openDayPhotoMenu(dd, ph, input); };
      }(d, photo, fileInput));

      var bar = document.createElement("div");
      bar.className = "day-tile__bar";
      bar.innerHTML = '<div class="day-tile__fill' + (pct != null && pct >= 100 ? " day-tile__fill--done" : "") +
        '" style="width:' + (pct || 0) + '%"></div>';
      tile.appendChild(bar);

      var meta = document.createElement("div");
      meta.className = "day-tile__meta";
      meta.title = T("Open " + fmtDate(d) + "'s to-do list", "افتح مهام " + fmtDate(d));
      meta.innerHTML = "<span>" + fmtDayMonth(d) + "</span><b>" + (pct == null ? "—" : pct + "%") + "</b>";
      // a day of the plan opens in the Today tab, where its blocks are ticked; an older one opens its to-do list
      meta.addEventListener("click", function (dd) { return function () { openDayDetail(dd); }; }(d));
      tile.appendChild(meta);

      if (photo) {
        var removeBtn = document.createElement("button");
        removeBtn.type = "button";
        removeBtn.className = "day-tile__remove";
        removeBtn.title = T("Remove photo", "امسح الصورة");
        removeBtn.textContent = "✕";
        tile.appendChild(removeBtn);
        removeBtn.addEventListener("click", function (dd) {
          return function (ev) {
            ev.preventDefault();
            if (!confirm(T("Remove this day's photo?", "تمسح صورة اليوم ده؟"))) return;
            var hold = keepDayPlace(dd);
            api("/api/day-photos?date=" + dd, { method: "DELETE" })
              .then(function () { playDeleteSound(); return loadDaysGallery({ animate: false }); })
              .then(hold)
              .catch(function (e) { toast(e.message, true); });
          };
        }(d));
      }

      fileInput.addEventListener("change", function (dd) {
        return function () {
          var file = this.files[0];
          if (!file) return;
          var hold = keepDayPlace(dd), input = this;
          this.blur(); // a focused input is something a phone scrolls to
          editDayPhoto(file)
            .then(function (sizes) {
              return api("/api/day-photos", { method: "POST", body: { date: dd, photo_data: sizes.thumb, photo_full: sizes.full } });
            })
            .then(function () { playAddSound(); toast(T("Photo saved ✓", "الصورة اتحفظت ✓")); return loadDaysGallery({ animate: false }); })
            .then(hold)
            .catch(function (e) { input.value = ""; if (!e || !e.cancelled) toast((e && e.message) || T("Could not save the photo", "الصورة ما اتحفظتش"), true); });
        };
      }(d));

      box.appendChild(tile);
      d = addDays(d, 1);
    }
  }

  /* ---------------- days: focus one week (or any from–to range) of the quarter ----------------
     The chart above always shows the whole quarter and its average. This narrows the
     same already-loaded days down to a slice and reports that slice's own average —
     no extra request, and the quarter line stays on screen for comparison. */

  // weeks start Saturday here, same as the day-tile grid
  /* owner, 2026-11-27: the week starts the day after the day off, from the weekend switch in My week:
     day off Sunday → the week is Monday to Sunday; day off Friday → Saturday to Friday. */
  function weekFirstDow() {
    var MW = window.MyWeek, off = MW && MW.offDay ? MW.offDay() : null;
    return off == null ? 6 : (off + 1) % 7;
  }
  // the weekday names over the photo grid, in that order
  function paintWeekdayHead() {
    var box = document.querySelector(".day-gallery__weekdays"); if (!box) return;
    var names = [["Sun", "الأحد"], ["Mon", "الاتنين"], ["Tue", "التلات"], ["Wed", "الأربع"], ["Thu", "الخميس"], ["Fri", "الجمعة"], ["Sat", "السبت"]], first = weekFirstDow();
    var spans = box.querySelectorAll("span");
    for (var i = 0; i < spans.length && i < 7; i++) { var n = names[(first + i) % 7]; spans[i].textContent = T(n[0], n[1]); spans[i].setAttribute("data-ar", n[1]); }
  }
  function weekStart(iso) {
    var dow = new Date(iso + "T00:00:00Z").getUTCDay(); // 0 = Sun … 6 = Sat
    return addDays(iso, -((dow - weekFirstDow() + 7) % 7));
  }

  function clampToQuarter(iso) {
    var d = state.daysData;
    if (!d) return iso;
    if (iso < d.from) return d.from;
    if (iso > d.to) return d.to;
    return iso;
  }

  function focusPreset(key) {
    var d = state.daysData;
    if (!d) return null;
    if (key === "all") return { from: d.from, to: d.to };
    // anchor on today, or on the nearest end of the quarter if today is outside it
    var thisWeek = weekStart(clampToQuarter(todayISO()));
    var starts = { "this-week": thisWeek, "last-week": addDays(thisWeek, -7), "last-4-weeks": addDays(thisWeek, -21) };
    if (!starts[key]) return null;
    var end = key === "last-4-weeks" ? addDays(thisWeek, 6) : addDays(starts[key], 6);
    return { from: clampToQuarter(starts[key]), to: clampToQuarter(end) };
  }

  // light up a preset chip when the range happens to match it, however it was set
  function matchingPreset(from, to) {
    var keys = ["this-week", "last-week", "last-4-weeks", "all"];
    for (var i = 0; i < keys.length; i++) {
      var p = focusPreset(keys[i]);
      if (p && p.from === from && p.to === to) return keys[i];
    }
    return null;
  }

  // A preset is re-evaluated against today rather than restored as fixed dates —
  // "this week" should still mean this week when the page is opened next week.
  // A hand-picked range has no preset, so its exact dates come back instead.
  function savedFocus(quarterId) {
    var raw = recallJSON("days-focus", null);
    if (!raw || raw.quarterId !== quarterId) return null;
    if (raw.preset) {
      // a today-anchored preset stops meaning anything once the quarter no longer
      // contains today — fall through to the default rather than restore a stub
      var today = todayISO();
      if (raw.preset !== "all" && (today < state.daysData.from || today > state.daysData.to)) return null;
      var p = focusPreset(raw.preset);
      return p ? { quarterId: quarterId, from: p.from, to: p.to, preset: raw.preset } : null;
    }
    if (!raw.from || !raw.to) return null;
    return { quarterId: quarterId, from: raw.from, to: raw.to, preset: null };
  }

  function focusStats(from, to) {
    var days = (state.daysData && state.daysData.days) || [];
    // a day in the plan counts minutes (ticked of planned), a day before it counts its to-do list's tasks
    var sum = 0, tracked = 0, spanned = 0, done = 0, planned = 0, tDone = 0, tPlanned = 0, best = null, worst = null;
    days.forEach(function (d) {
      if (d.date < from || d.date > to) return;
      spanned++;
      if (!d.total) return; // a day with no tasks isn't a 0% day, it's an untracked one
      tracked++;
      sum += d.pct;
      if (d.mins) { done += d.done; planned += d.total; } else { tDone += d.done; tPlanned += d.total; }
      if (!best || d.pct > best.pct) best = d;
      if (!worst || d.pct < worst.pct) worst = d;
    });
    return {
      avg: tracked ? Math.round(sum / tracked) : 0,
      tracked: tracked, spanned: spanned, done: done, planned: planned, tDone: tDone, tPlanned: tPlanned, best: best, worst: worst,
    };
  }

  var PLURAL_AR = {
    "day": ["يوم", "يومين", "أيام", "يوم"],
    "tracked day": ["يوم متسجل", "يومين متسجلين", "أيام متسجلة", "يوم متسجل"],
    "quarter": ["ربع سنة", "ربعين", "أرباع", "ربع"],
    "goal": ["هدف", "هدفين", "أهداف", "هدف"],
    "task": ["مهمة", "مهمتين", "مهام", "مهمة"]
  };
  function plural(n, word) { return I18N.N(n, word, word + "s", PLURAL_AR[word]); }

  function renderDaysFocus(opts) {
    opts = opts || {};
    var data = state.daysData;
    if (!data) { $("#focusRange").hidden = true; return; }
    $("#focusRange").hidden = false;

    // switching quarters drops whatever week was focused in the old one
    if (state.daysFocus && state.daysFocus.quarterId !== data.quarterId) state.daysFocus = null;
    var spanAll = data.quarterId === "all";
    var today = todayISO();
    var todayInQuarter = today >= data.from && today <= data.to;
    // asking for every quarter means wanting to see all of it, not this week of it
    if (!state.daysFocus) state.daysFocus = savedFocus(data.quarterId) || (function () {
      var def = focusPreset(!spanAll && todayInQuarter ? "this-week" : "all");
      return { quarterId: data.quarterId, from: def.from, to: def.to, preset: matchingPreset(def.from, def.to) };
    })();
    var f = state.daysFocus;
    f.from = clampToQuarter(f.from);
    f.to = clampToQuarter(f.to);
    if (f.to < f.from) f.to = f.from;
    remember("days-focus", f);

    ["#focusFrom", "#focusTo"].forEach(function (sel) {
      var el = $(sel);
      el.min = data.from;
      el.max = data.to;
      el.value = sel === "#focusFrom" ? f.from : f.to;
    });

    $("#focusWeekLabel").textContent = fmtDayMonth(f.from) + T(" → ", " ← ") + fmtDayMonth(f.to);
    $("#btnFocusPrevWeek").disabled = f.from <= data.from;
    $("#btnFocusNextWeek").disabled = f.to >= data.to;
    // the "all" chip covers the whole quarter, or everything, depending on scope
    $('#focusRange .chip[data-focus-preset="all"]').textContent = spanAll ? T("Every quarter", "كل الأرباع") : T("Whole quarter", "الربع كله");
    $("#btnDaysChartAll").textContent = spanAll ? T("↩ Every quarter", "↪ كل الأرباع") : T("↩ Whole quarter", "↪ الربع كله");
    document.querySelectorAll("#focusRange .chip").forEach(function (c) {
      c.classList.toggle("chip--on", c.dataset.focusPreset === f.preset);
      // "this week" and friends are anchored on today — meaningless for a quarter
      // that hasn't started or is already over; the arrows still browse any week
      c.disabled = !todayInQuarter && c.dataset.focusPreset !== "all";
    });

    var s = focusStats(f.from, f.to);

    $("#focusAvgValue").textContent = s.avg + "%";
    $("#focusAvgSub").textContent = T(s.tracked + " of " + plural(s.spanned, "day") + " tracked", s.tracked + " متسجلين من " + plural(s.spanned, "day"));
    // planned time in My week, in hours and minutes; the to-do days before the plan in tasks, beside it
    $("#focusTasksValue").textContent = s.planned || !s.tPlanned ? fmtMins(Math.round(s.done)) + " / " + fmtMins(Math.round(s.planned)) : s.tDone + "/" + s.tPlanned;
    $("#focusTasksSub").textContent = T("across ", "على ") + plural(s.tracked, "tracked day") +
      (s.planned && s.tPlanned ? T(" · and " + s.tDone + "/" + s.tPlanned + " to-do tasks before the plan", " · و" + s.tDone + "/" + s.tPlanned + " مهام قبل الخطة") : "");
    $("#focusTasksLabel").textContent = s.planned || !s.tPlanned ? T("Planned time done", "الوقت المخطط اللي اتعمل") : T("Tasks done", "مهام خلصت");

    $("#focusBestValue").textContent = s.best ? s.best.pct + "%" : "—";
    $("#focusBestSub").textContent = s.best
      ? fmtDate(s.best.date) + (s.worst && s.worst.date !== s.best.date ? T(" · worst ", " · الأسوأ ") + s.worst.pct + "% " + fmtDayMonth(s.worst.date) : "")
      : T("no days tracked in this range", "مفيش أيام متسجلة في المدة دي");

    $("#focusRangeNote").textContent = s.tracked
      ? T(fmtDate(f.from) + " → " + fmtDate(f.to) + ": averaging " + s.avg + "%, against " + data.avg + "% " +
        (spanAll ? "across every quarter." : "for the quarter."),
        fmtDate(f.from) + " ← " + fmtDate(f.to) + ": المتوسط " + s.avg + "%، قصاد " + data.avg + "% " +
        (spanAll ? "في كل الأرباع." : "للربع كله."))
      : T("Nothing planned between " + fmtDate(f.from) + " and " + fmtDate(f.to) + ".",
        "مفيش حاجة متخططة بين " + fmtDate(f.from) + " و" + fmtDate(f.to) + ".");

    // picking a week zooms the graph to that week — the quarter's average still
    // rides along as a faint line, so the slice never reads without its context
    var slice = data.days.filter(function (dd) { return dd.date >= f.from && dd.date <= f.to; });
    var zoomed = slice.length > 0 && slice.length < data.days.length;

    $("#daysChartRange").innerHTML = zoomed
      ? T("Showing <b>", "معروض <b>") + esc(fmtDate(f.from)) + T(" → ", " ← ") + esc(fmtDate(f.to)) + "</b> · " + plural(slice.length, "day")
      : (spanAll ? T("Showing every quarter · ", "معروض كل الأرباع · ") : T("Showing the whole quarter · ", "معروض الربع كله · ")) + plural(data.days.length, "day");
    $("#btnDaysChartAll").hidden = !zoomed;

    if (opts.tiles !== false) {
      renderDayTiles(f.from, f.to, opts.animateTiles !== false);
      $("#dayGalleryHint").textContent = zoomed
        ? T("Showing " + plural(slice.length, "day") + ". Tap a photo to add or change it, and a percentage to open that day's plan.",
          "معروض " + plural(slice.length, "day") + ". دوس على الصورة تضيفها أو تغيّرها، وعلى النسبة تفتح خطة اليوم.")
        : T("Tap a photo to add or change the day's picture, and its percentage to open that day's plan.", "دوس على الصورة تضيف أو تغيّر صورة اليوم، ودوس على النسبة تفتح خطة اليوم.");
    }

    window.renderDaysChart($("#daysChart"), $("#daysChartTip"), zoomed ? slice : data.days, {
      avg: data.avg,
      goalsByDate: data.goalsByDate,
      goalsEstimatedByDate: data.goalsEstimatedByDate,
      avgLabel: zoomed ? (spanAll ? T("All time", "كل الوقت") : T("Quarter", "ربع السنة")) : T("Avg", "المتوسط"),
      // where each quarter begins, so a year-long line can be read quarter by quarter
      dividers: spanAll ? (state.quarters || []).map(function (q) {
        return { date: String(q.start_date).slice(0, 10), label: q.name };
      }) : null,
      // unzoomed, the range average would sit exactly on the quarter's line
      focus: zoomed ? { avg: s.tracked ? s.avg : null, label: T("This range", "المدة دي") } : null,
      ariaLabel: zoomed
        ? T("Daily completion from " + fmtDate(f.from) + " to " + fmtDate(f.to), "نسبة الإنجاز اليومية من " + fmtDate(f.from) + " لـ " + fmtDate(f.to))
        : (spanAll ? T("Daily completion across every quarter", "نسبة الإنجاز اليومية في كل الأرباع") : T("Daily completion across the quarter", "نسبة الإنجاز اليومية في الربع كله")),
      animate: opts.animateChart !== false,
    });
  }

  function setDaysFocus(from, to) {
    if (!state.daysData) return;
    state.daysFocus = {
      quarterId: state.daysData.quarterId,
      from: from, to: to, preset: matchingPreset(from, to),
    };
    // the line shouldn't replay its draw-in, but a fresh set of tiles should enter
    renderDaysFocus({ animateChart: false, animateTiles: true });
  }

  // step to the adjacent Saturday–Friday week; the buttons are disabled at the
  // quarter's edges, so the shifted week can never fall outside it
  function shiftFocusWeek(dir) {
    if (!state.daysData || !state.daysFocus) return;
    var s = addDays(weekStart(state.daysFocus.from), dir * 7);
    setDaysFocus(clampToQuarter(s), clampToQuarter(addDays(s, 6)));
  }

  $("#focusRange").addEventListener("click", function (ev) {
    var chip = ev.target.closest(".chip[data-focus-preset]");
    if (!chip) return;
    var p = focusPreset(chip.dataset.focusPreset);
    if (p) setDaysFocus(p.from, p.to);
  });
  $("#btnDaysChartAll").addEventListener("click", function () {
    var p = focusPreset("all");
    if (p) setDaysFocus(p.from, p.to);
  });
  $("#btnFocusPrevWeek").addEventListener("click", function () { shiftFocusWeek(-1); });
  $("#btnFocusNextWeek").addEventListener("click", function () { shiftFocusWeek(1); });
  ["#focusFrom", "#focusTo"].forEach(function (sel) {
    $(sel).addEventListener("change", function () {
      var from = $("#focusFrom").value, to = $("#focusTo").value;
      if (!from || !to) return;
      if (to < from) { if (sel === "#focusFrom") to = from; else from = to; }
      setDaysFocus(clampToQuarter(from), clampToQuarter(to));
    });
  });

  // a day opens in My week, where its plan is; days before the plan have no day view any more
  // (the old to-do list is gone), so they say so instead
  function openDayDetail(date) {
    var MW = window.MyWeek;
    if (MW && MW.start && date >= MW.start && MW.open) { MW.open(date); return; }
    toast(T("That day is before the plan in My week — there's no day view for it.", "اليوم ده قبل الخطة في «أسبوعي» — مفيش له عرض يوم."));
  }

  /* ---------------- day-tile photo action menu: view / replace / go to day ---------------- */
  var dayPhotoMenuState = null;

  function openDayPhotoMenu(date, photoUrl, fileInput) {
    dayPhotoMenuState = { date: date, photoUrl: photoUrl, fileInput: fileInput };
    $("#dayPhotoMenuTitle").textContent = fmtDate(date);
    $("#dayPhotoMenuView").hidden = !photoUrl;
    $("#dayPhotoMenuUpload").textContent = photoUrl ? T("🔁 Replace photo", "🔁 غيّر الصورة") : T("📤 Upload photo", "📤 ارفع صورة");
    $("#dayPhotoMenu").hidden = false;
  }
  function closeDayPhotoMenu() {
    $("#dayPhotoMenu").hidden = true;
    dayPhotoMenuState = null;
  }
  // shows the already-loaded thumbnail immediately, then swaps in the
  // higher-resolution copy (fetched one at a time, not part of the bulk
  // gallery load) once it arrives
  function openDayPhotoView(date, thumbUrl) {
    // src="" is not "no picture" — the browser reads it as this page's own
    // URL and downloads the whole document again to try to decode it
    if (thumbUrl) $("#dayPhotoViewImg").src = thumbUrl;
    else $("#dayPhotoViewImg").removeAttribute("src");
    $("#dayPhotoView").hidden = false;
    $("#dayPhotoView").classList.add("photo-view--loading");
    api("/api/day-photos?date=" + date + "&full=1")
      .then(function (data) {
        var url = data.photo_full || data.photo_data || thumbUrl;
        if (url) $("#dayPhotoViewImg").src = url;
      })
      .catch(function () {})
      .then(function () { $("#dayPhotoView").classList.remove("photo-view--loading"); });
  }
  function closeDayPhotoView() {
    $("#dayPhotoView").hidden = true;
    $("#dayPhotoViewImg").removeAttribute("src");
  }

  $("#dayPhotoMenuBackdrop").addEventListener("click", closeDayPhotoMenu);
  $("#dayPhotoMenuCancel").addEventListener("click", closeDayPhotoMenu);
  $("#dayPhotoMenuView").addEventListener("click", function () {
    if (!dayPhotoMenuState || !dayPhotoMenuState.photoUrl) return;
    var date = dayPhotoMenuState.date, url = dayPhotoMenuState.photoUrl;
    closeDayPhotoMenu();
    openDayPhotoView(date, url);
  });
  $("#dayPhotoMenuUpload").addEventListener("click", function () {
    if (!dayPhotoMenuState) return;
    var input = dayPhotoMenuState.fileInput;
    closeDayPhotoMenu();
    input.click();
  });
  $("#dayPhotoMenuGoto").addEventListener("click", function () {
    if (!dayPhotoMenuState) return;
    var date = dayPhotoMenuState.date;
    closeDayPhotoMenu();
    openDayDetail(date);
  });
  $("#dayPhotoViewClose").addEventListener("click", closeDayPhotoView);
  $("#dayPhotoView").addEventListener("click", function (ev) {
    if (ev.target === this) closeDayPhotoView();
  });
  document.addEventListener("keydown", function (ev) {
    if (ev.key !== "Escape") return;
    if (!$("#dayPhotoView").hidden) closeDayPhotoView();
    else if (!$("#dayPhotoMenu").hidden) closeDayPhotoMenu();
    else if (!$("#fillDays").hidden) closeFillDays();
  });

  /* ---------------- fill the empty days of a stretch (owner, 2026-10-16) ----------------
     The same daily list written onto every day in a range that has nothing on
     it yet. One task per line; a line ending in the word "check" is written
     already ticked. A day with any task on it is never touched, so this can be
     run again later without doubling anything up. */

  var ROUTINE_KEY = "time-routine";
  var DEFAULT_ROUTINE = [
    "Pray Fajr on Time", "Azkar Elsbah", "Pray Dohr on Time", "Pray Asr on Time",
    "Azkar Elmsaa", "Pray Maghrib on Time", "Pray Isha on Time", "Walking 5K Steps",
    "Healthy Breakfast", "Healthy dinner", "Healthy lunch", "Dwa 1",
    "Dwa 2 check",
    "Work 2 hours check", "Work 2 hours check", "Work 2 hours check",
    "Work 2 hours check", "Work 2 hours check",
    "Free time check",
  ].join("\n");

  function readRoutine(text) {
    return String(text || "").split("\n").map(function (line) {
      var t = line.trim();
      if (!t) return null;
      var done = /(^|\s)check$/i.test(t);
      var title = t.replace(/(^|\s)check$/i, "").trim();
      return title ? { title: title.slice(0, 500), done: done } : null;
    }).filter(Boolean);
  }

  function datesBetween(from, to) {
    var out = [];
    if (!from || !to || from > to) return out;
    var d = from;
    while (d <= to && out.length < 400) { out.push(d); d = addDays(d, 1); }
    return out;
  }

  function fillCountNow() {
    var list = readRoutine($("#fillList").value);
    var days = datesBetween($("#fillFrom").value, $("#fillTo").value);
    var ticked = list.filter(function (t) { return t.done; }).length;
    var box = $("#fillCount");
    if (!days.length || !list.length) {
      box.textContent = !list.length ? T("Write at least one task.", "اكتب مهمة واحدة على الأقل.") : T("Pick a first and last day.", "اختار أول يوم وآخر يوم.");
      $("#fillGo").disabled = true;
      return;
    }
    $("#fillGo").disabled = false;
    box.textContent = T(days.length + " day" + (days.length === 1 ? "" : "s") + " × " + list.length +
      " task" + (list.length === 1 ? "" : "s") + ", " + ticked + " of them ticked — only the empty days get them.",
      plural(days.length, "day") + " × " + plural(list.length, "task") + "، منهم " + ticked + " متعلّم عليهم — الأيام الفاضية بس اللي هتاخدهم.");
  }

  function openFillDays() {
    var q = state.quarterDetail && state.quarterDetail.quarter;
    var saved = null;
    try { saved = localStorage.getItem(ROUTINE_KEY); } catch (e) { /* no storage */ }
    $("#fillList").value = saved || DEFAULT_ROUTINE;
    $("#fillFrom").value = q ? String(q.start_date).slice(0, 10) : addDays(todayISO(), -27);
    // never the days still to come unless you ask for them
    $("#fillTo").value = todayISO();
    $("#fillGo").textContent = T("Fill the days", "املا الأيام");
    fillCountNow();
    $("#fillDays").hidden = false;
  }
  function closeFillDays() { $("#fillDays").hidden = true; }

  $("#btnFillDays").addEventListener("click", openFillDays);
  $("#fillCancel").addEventListener("click", closeFillDays);
  $("#fillDaysBackdrop").addEventListener("click", closeFillDays);
  ["#fillList", "#fillFrom", "#fillTo"].forEach(function (sel) {
    $(sel).addEventListener("input", fillCountNow);
  });

  /* The days filled in before the label existed, and a stretch marked by
     mistake (owner, 2026-10-16: "I have filled days from 25th Sep to 17 Oct,
     so add this to them"). The dates above say which days. */
  function markRange(estimated, btn) {
    var from = $("#fillFrom").value, to = $("#fillTo").value;
    if (!from || !to || from > to) { toast(T("Pick a first and last day", "اختار أول يوم وآخر يوم"), true); return; }
    var was = btn.textContent;
    btn.disabled = true;
    btn.textContent = estimated ? T("Marking…", "بيتعلّم…") : T("Removing…", "بيتشال…");
    api("/api/tasks?estimate=1", { method: "PATCH", body: { from: from, to: to, estimated: estimated } })
      .then(function (r) {
        if (!r.days) { toast(estimated ? T("Those days already say estimated", "الأيام دي مكتوب عليها تقديري أصلاً") : T("No label to remove in those days", "مفيش علامة تتشال في الأيام دي")); return null; }
        closeFillDays();
        playAddSound();
        toast(T(r.days + " day" + (r.days === 1 ? "" : "s") +
          (estimated ? " now say estimated ✓" : " no longer say estimated ✓"),
          plural(r.days, "day") + (estimated ? " بقى مكتوب عليهم تقديري ✓" : " اتشالت منهم علامة تقديري ✓")));
        return loadDaysGallery({ animate: false });
      })
      .catch(function (e) { toast(e.message, true); })
      .finally(function () { btn.disabled = false; btn.textContent = was; });
  }

  $("#fillMark").addEventListener("click", function () { markRange(true, this); });
  $("#fillUnmark").addEventListener("click", function () { markRange(false, this); });

  $("#fillGo").addEventListener("click", function () {
    var btn = this;
    var list = readRoutine($("#fillList").value);
    var days = datesBetween($("#fillFrom").value, $("#fillTo").value);
    if (!list.length || !days.length) return;
    try { localStorage.setItem(ROUTINE_KEY, $("#fillList").value); } catch (e) { /* no storage */ }
    btn.disabled = true;

    api("/api/tasks?stats=1&from=" + days[0] + "&to=" + days[days.length - 1])
      .then(function (res) {
        var taken = {};
        (res.stats || []).forEach(function (st) { if (st.total > 0) taken[String(st.date).slice(0, 10)] = true; });
        var empty = days.filter(function (d) { return !taken[d]; });
        if (!empty.length) { toast(T("Every day in that stretch already has tasks", "كل يوم في المدة دي عليه مهام أصلاً")); return null; }
        var total = empty.length * list.length, made = 0;

        // one at a time: hundreds of rows, and the order they are written is
        // the order they show in the day's list
        var step = function (i) {
          if (i >= empty.length) return Promise.resolve(empty.length);
          var day = empty[i];
          var one = function (k) {
            if (k >= list.length) return Promise.resolve();
            // marked, so the day's card can say it was written in afterwards
            return api("/api/tasks", { method: "POST", body: { task_date: day, title: list[k].title, estimated: true } })
              .then(function (r) {
                made++;
                btn.textContent = T("Writing… ", "بيكتب… ") + Math.round((made / total) * 100) + "%";
                if (!list[k].done || !r.task) return null;
                return api("/api/tasks?id=" + r.task.id, { method: "PATCH", body: { done: true } });
              })
              .then(function () { return one(k + 1); });
          };
          return one(0).then(function () { return step(i + 1); });
        };
        return step(0);
      })
      .then(function (filled) {
        if (filled == null) return null;
        closeFillDays();
        playAddSound();
        toast(T(filled + " day" + (filled === 1 ? "" : "s") + " filled ✓", plural(filled, "day") + " اتملوا ✓"));
        return loadDaysGallery({ animate: false });
      })
      .catch(function (e) { toast(e.message, true); })
      .finally(function () { btn.disabled = false; btn.textContent = T("Fill the days", "املا الأيام"); });
  });

  /* ---------------- Focus: ten pomodoros a day ----------------
     Owner, 2026-10-17: "daily target is 10 pomodoro … 1st will be sitting,
     2nd standing, 3rd walking treadmill and etc … reset with Cairo time
     zone", and then: "I want it like checklist, can do daily or click its
     button to work its pomodoro". So: a checklist of ten blocks, each
     carrying the posture it asks for. Tick one off by hand, or press its ▶
     and let its own 25 minutes run it in.

     The day is Cairo's, not the device's, so the list turns over at midnight
     in Cairo wherever he is. A running block is kept by the clock it ends on,
     not by a counter, so a locked phone or a reloaded page never loses time. */

  var POMO_TARGET = 10; // the day's blocks when no hours are typed
  var POMO_MINUTES = 25;

  /* The hours typed decide the blocks, counted the way the plan counts them:
     25 on, 5 off, 5, 5, then a 15-minute break after every fourth. 12 hours is
     22 blocks, not 28 (owner, 2026-10-21: "I write hours, you do that"). The
     durations are the timer's own, if they were changed on this device. */
  function pomoRhythm() {
    var d = typeof loadPomodoroDurations === "function" ? loadPomodoroDurations() : { work: 25, short: 5, long: 15 };
    return { work: d.work || 25, short: d.short || 5, long: d.long || 15, rounds: 4 };
  }
  function pomosInHours(hours) {
    var r = pomoRhythm(), left = hours * 60, n = 0;
    while (left >= r.work) { n++; left -= r.work; left -= (n % r.rounds === 0 ? r.long : r.short); }
    return n;
  }
  function pomoBreakAfter(slot) { var r = pomoRhythm(); return slot % r.rounds === 0 ? r.long : r.short; }
  function pomoTarget() { return pomo.hours > 0 ? Math.max(1, pomosInHours(pomo.hours)) : POMO_TARGET; }
  function fmtMins(m) { var h = Math.floor(m / 60), r = m % 60; return (h ? h + T("h ", "س ") : "") + (r || !h ? r + T("m", "د") : "").trim(); }
  // the postures, in the order he asked for; after the third it starts again
  var POMO_MODES = [
    // name is what the server stores; label is what the page shows
    { glyph: "🪑", name: "Sitting", label: T("Sitting", "قاعد") },
    { glyph: "🧍", name: "Standing", label: T("Standing", "واقف") },
    { glyph: "🚶", name: "Walking (treadmill)", label: T("Walking (treadmill)", "مشي (على المشاية)") },
  ];
  function pomoMode(slot) { return POMO_MODES[(slot - 1) % POMO_MODES.length]; }

  function cairoToday() {
    try {
      return new Intl.DateTimeFormat("en-CA", {
        timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit",
      }).format(new Date());
    } catch (e) { return todayISO(); }
  }

  // how long until the list turns over, in Cairo
  function cairoLeft() {
    var now = new Date();
    var parts;
    try {
      parts = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Africa/Cairo", hour: "2-digit", minute: "2-digit", hour12: false,
      }).formatToParts(now).reduce(function (m, p) { m[p.type] = p.value; return m; }, {});
    } catch (e) { return ""; }
    var mins = (24 * 60) - (Number(parts.hour) * 60 + Number(parts.minute));
    var h = Math.floor(mins / 60), m = mins % 60;
    return T("Resets in " + (h ? h + "h " : "") + m + "m · Cairo", "هيتصفّر بعد " + (h ? h + "س " : "") + m + "د · القاهرة");
  }

  var pomo = { date: null, done: {}, extra: 0, history: [], run: null, hours: Number(recall("pomo-hours", "12")) || 0 };
  // a block left running when the page was closed picks up where it was
  var pomoSaved = recallJSON("pomo-run", null);
  if (pomoSaved && pomoSaved.slot) pomo.run = pomoSaved;

  function pomoSlots() {
    var highest = 0;
    Object.keys(pomo.done).forEach(function (s) { highest = Math.max(highest, Number(s)); });
    return Math.max(pomoTarget(), highest, pomoTarget() + pomo.extra);
  }

  function loadPomodoros() {
    var day = cairoToday();
    return api("/api/tasks?pomodoros=1&date=" + day).then(function (r) {
      pomo.date = r.date || day;
      pomo.done = {};
      (r.slots || []).forEach(function (s) { pomo.done[s.slot] = s; });
      pomo.history = r.history || [];
      renderPomodoros();
      if (pomo.run) paintPomoRun(); // a block that was running when the page closed
    }).catch(function (e) { toast(e.message, true); });
  }

  function renderPomodoros() {
    var total = pomoSlots();
    var done = Object.keys(pomo.done).length;
    $("#pomoDone").textContent = done;
    $("#pomoTarget").textContent = pomoTarget();
    $("#pomoFill").style.width = Math.min(100, Math.round((done / pomoTarget()) * 100)) + "%";
    $("#pomoFill").classList.toggle("goal-row__fill--done", done >= pomoTarget());
    $("#pomoReset").textContent = cairoLeft();
    var target = pomoTarget(), r = pomoRhythm();
    var hoursIn = $("#pomoHours"); if (document.activeElement !== hoursIn) hoursIn.value = pomo.hours || "";
    $("#pomoSay").textContent = done >= target
      ? T((target === 10 ? "Ten" : target) + " done — that is the day's work 🎉", target + " خلصوا — ده شغل اليوم كله 🎉")
      : done === 0 ? T((target === 10 ? "Ten" : target) + " blocks waiting. Press ▶ on the first one.", target + " بلوك مستنيينك. دوس ▶ على أول واحد.")
        : T((target - done) + " to go. " + pomoMode(done + 1).glyph + " " + pomoMode(done + 1).name + " is next.",
          "فاضل " + (target - done) + ". اللي جاي: " + pomoMode(done + 1).glyph + " " + pomoMode(done + 1).label + ".");
    var mins = 0;
    Object.keys(pomo.done).forEach(function (s) { mins += Number(pomo.done[s].minutes) || 0; });
    // what the hours become: the blocks, the focus in them, and the clock time with the breaks
    var focusMin = target * r.work, withBreaks = focusMin;
    for (var b = 1; b < target; b++) withBreaks += pomoBreakAfter(b);
    $("#pomoMinutes").textContent = T((pomo.hours ? pomo.hours + "h → " : "") + target + " × " + r.work + " min = " + fmtMins(focusMin) + " of focus, " + fmtMins(withBreaks) + " with the breaks" +
      (mins ? " · " + fmtMins(mins) + " logged today" : ""),
      (pomo.hours ? pomo.hours + "س ← " : "") + target + " × " + r.work + " دقيقة = " + fmtMins(focusMin) + " تركيز، " + fmtMins(withBreaks) + " بالاستراحات" +
      (mins ? " · " + fmtMins(mins) + " متسجلين النهارده" : ""));

    var list = $("#pomoList");
    list.innerHTML = "";
    for (var slot = 1; slot <= total; slot++) {
      var mode = pomoMode(slot);
      var row = document.createElement("div");
      var isDone = !!pomo.done[slot];
      var isRunning = pomo.run && pomo.run.slot === slot;
      row.className = "pomo-row" + (isDone ? " pomo-row--done" : "") + (isRunning ? " pomo-row--running" : "") +
        (slot > pomoTarget() ? " pomo-row--extra" : "");
      row.dataset.slot = slot;
      row.innerHTML =
        '<button type="button" class="pomo-row__check" aria-pressed="' + isDone + '" ' +
          'aria-label="' + (isDone ? T("Undo block ", "الغي بلوك ") : T("Tick off block ", "علّم على بلوك ")) + slot + '">' + (isDone ? "✓" : "") + '</button>' +
        '<span class="pomo-row__n">' + slot + '</span>' +
        '<span class="pomo-row__mode"><span class="pomo-row__glyph">' + mode.glyph + '</span>' + esc(mode.label) + '</span>' +
        '<span class="pomo-row__len">' + (pomo.done[slot] && pomo.done[slot].minutes ? pomo.done[slot].minutes : POMO_MINUTES) + T(" min", " دقيقة") + '</span>' +
        '<button type="button" class="btn btn--ghost btn--sm pomo-row__go">' +
          (isRunning ? T("Running…", "شغال…") : isDone ? T("Again", "تاني") : T("▶ Start", "▶ ابدأ")) + '</button>';
      list.appendChild(row);
      // the break that follows: 5 minutes, or 15 after every fourth block
      if (slot < total) {
        var br = pomoBreakAfter(slot), gap = document.createElement("div");
        gap.className = "pomo-break" + (br >= pomoRhythm().long ? " pomo-break--long" : "") + (isDone ? " pomo-break--done" : "");
        gap.textContent = (br >= pomoRhythm().long ? "🛋 " : "☕ ") + T(br + " min break", "استراحة " + br + " دقيقة");
        list.appendChild(gap);
      }
    }
    renderPomoHistory();
  }

  function renderPomoHistory() {
    var byDate = {};
    pomo.history.forEach(function (h) { byDate[String(h.date).slice(0, 10)] = h.done; });
    var box = $("#pomoHistory");
    box.innerHTML = "";
    for (var i = 13; i >= 0; i--) {
      var d = addDays(pomo.date || cairoToday(), -i);
      var n = byDate[d] || 0;
      var cell = document.createElement("div");
      cell.className = "pomo-day" + (n >= pomoTarget() ? " pomo-day--full" : n ? " pomo-day--some" : "");
      cell.style.setProperty("--fill", Math.min(100, Math.round((n / pomoTarget()) * 100)) + "%");
      cell.title = fmtDate(d) + " — " + n + T(" of ", " من ") + pomoTarget();
      cell.innerHTML = '<span class="pomo-day__n">' + (n || "") + "</span>";
      box.appendChild(cell);
    }
  }

  function tickPomodoro(slot, minutes) {
    var mode = pomoMode(slot);
    return api("/api/tasks?pomodoros=1", {
      method: "POST",
      body: { date: pomo.date || cairoToday(), slot: slot, mode: mode.name, minutes: minutes || null },
    }).then(function (r) {
      pomo.done[slot] = r.slot || { slot: slot, mode: mode.name, minutes: minutes || null };
      var today = pomo.date || cairoToday();
      var seen = false;
      pomo.history.forEach(function (h) { if (String(h.date).slice(0, 10) === today) { h.done = Object.keys(pomo.done).length; seen = true; } });
      if (!seen) pomo.history.push({ date: today, done: Object.keys(pomo.done).length });
      renderPomodoros();
    });
  }

  function untickPomodoro(slot) {
    return api("/api/tasks?pomodoros=1&date=" + (pomo.date || cairoToday()) + "&slot=" + slot, { method: "DELETE" })
      .then(function () {
        delete pomo.done[slot];
        var today = pomo.date || cairoToday();
        pomo.history.forEach(function (h) { if (String(h.date).slice(0, 10) === today) h.done = Object.keys(pomo.done).length; });
        renderPomodoros();
      });
  }

  /* ---- the running block ---- */

  function savePomoRun() { remember("pomo-run", pomo.run); }

  // started for a block of Today (time:focus): never longer than what is left of that block
  function focusLenNow() {
    if (!focusFor || !focusFor.endsAt || focusFor.full) return POMO_MINUTES;
    var left = Math.floor((focusFor.endsAt - Date.now()) / 60000);
    return left >= 1 ? Math.min(POMO_MINUTES, left) : POMO_MINUTES;
  }

  function startPomodoro(slot, minutes) {
    var len = minutes > 0 ? minutes : focusLenNow();
    pomo.run = { slot: slot, endsAt: Date.now() + len * 60000, left: null, minutes: len };
    // started from Today's now bar (the time:focus event): the block carries that task's name
    if (focusFor && focusFor.title && !focusFor.full) pomo.run.label = focusFor.title.slice(0, 80);
    if (focusFor) focusFor.asked = false;
    paintFocusFor();
    savePomoRun();
    if (window.Go) window.Go.play("open");
    renderPomodoros();
    paintPomoRun();
  }

  function stopPomodoro(silent) {
    pomo.run = null;
    savePomoRun();
    document.title = pomoTitleBase;
    $("#pomoRun").hidden = true;
    syncFocusPill();
    if (!silent && window.Go) window.Go.play("tap");
    renderPomodoros();
  }

  function pomoLeftMs() {
    if (!pomo.run) return 0;
    return pomo.run.left != null ? pomo.run.left : Math.max(0, pomo.run.endsAt - Date.now());
  }

  var pomoTitleBase = document.title;

  function paintPomoRun() {
    var box = $("#pomoRun");
    if (!pomo.run) { box.hidden = true; document.title = pomoTitleBase; syncFocusPill(); return; }
    box.hidden = false;
    var mode = pomoMode(pomo.run.slot);
    var ms = pomoLeftMs();
    var secs = Math.ceil(ms / 1000);
    var clock = Math.floor(secs / 60) + ":" + ("0" + (secs % 60)).slice(-2);
    $("#pomoRunMode").textContent = T("Block ", "بلوك ") + pomo.run.slot + " · " + mode.glyph + " " + mode.label + (pomo.run.label ? " · " + pomo.run.label : "");
    $("#pomoRunClock").textContent = clock;
    $("#pomoRunFill").style.width = (100 - Math.min(100, (ms / (pomo.run.minutes * 60000)) * 100)) + "%";
    $("#pomoPause").textContent = pomo.run.left != null ? T("Resume", "كمّل") : T("Pause", "وقّف مؤقتاً");
    document.title = clock + " · " + mode.label + " — " + pomoTitleBase;
    syncFocusPill((pomo.run.left != null ? "⏸ " : "") + clock);
    if (ms <= 0) finishPomodoro();
  }

  function finishPomodoro() {
    var run = pomo.run;
    if (!run) return;
    pomo.run = null;
    savePomoRun();
    document.title = pomoTitleBase;
    $("#pomoRun").hidden = true;
    syncFocusPill();
    tickPomodoro(run.slot, run.minutes).then(function () {
      var row = document.querySelector('.pomo-row[data-slot="' + run.slot + '"]');
      if (row && window.Go) {
        var r = row.getBoundingClientRect();
        window.Go.burst(r.left + r.width / 2, r.top + r.height / 2, 22, ["🍅", "✨"]);
      }
      if (window.Go) window.Go.play("success");
      var done = Object.keys(pomo.done).length;
      toast(done >= pomoTarget() ? T("Ten blocks done today 🎉", "بلوكات النهارده كلها خلصت 🎉") : T("Block " + run.slot + " done — " + (pomoTarget() - done) + " to go", "بلوك " + run.slot + " خلص — فاضل " + (pomoTarget() - done)));
    }).catch(function (e) { toast(e.message, true); });
  }

  // one timer for the page: the clock, the Cairo turnover, and nothing else
  setInterval(function () {
    if (document.querySelector('.tabpanel[data-tabpanel="focus"]').hidden && !pomo.run) return;
    if (pomo.date && cairoToday() !== pomo.date) { stopPomodoro(true); loadPomodoros(); return; }
    if (pomo.run) paintPomoRun();
    else if (pomo.date) $("#pomoReset").textContent = cairoLeft();
  }, 1000);

  $("#pomoList").addEventListener("click", function (ev) {
    var row = ev.target.closest(".pomo-row");
    if (!row) return;
    var slot = Number(row.dataset.slot);
    if (ev.target.closest(".pomo-row__check")) {
      if (pomo.done[slot]) {
        untickPomodoro(slot).catch(function (e) { toast(e.message, true); });
      } else {
        if (pomo.run && pomo.run.slot === slot) stopPomodoro(true);
        tickPomodoro(slot).then(function () {
          if (window.Go) {
            var r = row.getBoundingClientRect();
            window.Go.burst(r.left + r.width / 2, r.top + r.height / 2, 14, ["🍅"]);
            window.Go.play("coin");
          }
        }).catch(function (e) { toast(e.message, true); });
      }
      return;
    }
    if (ev.target.closest(".pomo-row__go")) {
      if (pomo.run && pomo.run.slot !== slot && pomoLeftMs() > 0) {
        if (!confirm(T("Block " + pomo.run.slot + " is still running. Start block " + slot + " instead?", "بلوك " + pomo.run.slot + " لسه شغال. تبدأ بلوك " + slot + " بداله؟"))) return;
      }
      startPomodoro(slot);
      row.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  });

  $("#pomoPause").addEventListener("click", function () {
    if (!pomo.run) return;
    if (pomo.run.left != null) { pomo.run.endsAt = Date.now() + pomo.run.left; pomo.run.left = null; }
    else pomo.run.left = Math.max(0, pomo.run.endsAt - Date.now());
    savePomoRun();
    if (window.Go) window.Go.play("tap");
    paintPomoRun();
  });
  $("#pomoDoneNow").addEventListener("click", function () {
    if (!pomo.run) return;
    // credit the minutes actually spent, not the whole block
    var spent = Math.max(1, Math.round((pomo.run.minutes * 60000 - pomoLeftMs()) / 60000));
    pomo.run.minutes = spent;
    finishPomodoro();
  });
  $("#pomoStop").addEventListener("click", function () { stopPomodoro(); });
  $("#pomoHours").addEventListener("change", function () {
    var v = Math.max(0, Math.min(18, Math.round((Number(this.value) || 0) * 2) / 2));
    pomo.hours = v; remember("pomo-hours", v ? String(v) : null); pomo.extra = 0;
    renderPomodoros();
    if (window.Go) window.Go.play("tap");
  });
  $("#pomoAddOne").addEventListener("click", function () {
    pomo.extra++;
    renderPomodoros();
    if (window.Go) window.Go.play("tap");
  });

  /* ---------------- sheets: Focus, Ideas, the shortcuts ----------------
     Focus and Ideas were tabs; now each opens over the page as a sheet (the same panel, the
     same code), from the ⋯ menu, a key, a link (#focus, #ideas) or Today's now bar. */

  var focusFor = null; // { title, id, minutesLeft } — what Today's ▶ asked to focus on
  var sheetOpener = null;

  function sheetEl(name) {
    return name === "keys" ? $("#keysSheet") : document.querySelector('.sheet[data-tabpanel="' + name + '"]');
  }
  function openSheet(name) {
    var el = sheetEl(name);
    if (!el) return Promise.resolve();
    closeMenu(false);
    document.querySelectorAll(".sheet").forEach(function (x) { if (x !== el) x.hidden = true; });
    if (el.hidden) sheetOpener = document.activeElement;
    el.hidden = false;
    el.scrollTop = 0;
    document.documentElement.classList.add("sheet-open");
    if (!reduceMotion) { el.classList.remove("sheet--enter"); void el.offsetWidth; el.classList.add("sheet--enter"); }
    var close = el.querySelector("[data-sheet-close]");
    if (close) close.focus({ preventScroll: true });
    syncFocusPill();
    if (name === "focus") { paintFocusFor(); return loadPomodoros() || Promise.resolve(); }
    if (name === "ideas") return loadIdeas() || Promise.resolve();
    return Promise.resolve();
  }
  function openSheetName() {
    var open = document.querySelector(".sheet:not([hidden])");
    return open ? (open.id === "keysSheet" ? "keys" : open.dataset.tabpanel) : null;
  }
  function closeSheets() {
    var was = openSheetName();
    if (!was) return;
    document.querySelectorAll(".sheet").forEach(function (x) { x.hidden = true; });
    document.documentElement.classList.remove("sheet-open");
    if (was === "focus") focusFor = null;
    // a #focus / #ideas link opened it: drop the hash, so the same link opens it again
    if (/^#(focus|ideas)$/i.test(location.hash)) try { history.replaceState(null, "", location.pathname + location.search); } catch (e) {}
    syncFocusPill();
    if (sheetOpener && sheetOpener.isConnected && sheetOpener.focus) sheetOpener.focus({ preventScroll: true });
    sheetOpener = null;
  }
  document.addEventListener("click", function (ev) {
    var sh = ev.target.closest && ev.target.closest(".sheet");
    if (!sh) return;
    // the ✕, or a tap on the dim ground around the card
    if (ev.target === sh || ev.target.closest("[data-sheet-close]")) closeSheets();
  });

  function focusLeftMin() { return focusFor && focusFor.endsAt ? Math.max(0, Math.floor((focusFor.endsAt - Date.now()) / 60000)) : null; }
  function paintFocusFor() {
    var p = $("#pomoFor");
    if (!p) return;
    p.hidden = !(focusFor && focusFor.title);
    if (p.hidden) { p.innerHTML = ""; return; }
    var left = focusLeftMin();
    var head = esc(T("For: ", "على: ") + focusFor.title) + (left != null ? esc(T(" · " + left + " min left in this block", " · فاضل " + left + " دقيقة في البلوك ده")) : "");
    if (pomo.run) { p.innerHTML = head; return; }
    // under five minutes left: a whole block would run past it, so ask
    if (focusFor.asked) {
      p.innerHTML = head + '<span class="pomo-for__q">' + esc(T("Only " + left + " min left in this block.", "فاضل " + left + " دقيقة بس في البلوك ده.")) + '</span>' +
        '<span class="pomo-for__btns"><button type="button" class="btn btn--primary btn--sm" data-focus-choice="anyway">' + esc(T("Focus anyway (" + Math.max(1, left) + " min)", "ركّز برضه (" + Math.max(1, left) + " دقيقة)")) + '</button>' +
        '<button type="button" class="btn btn--ghost btn--sm" data-focus-choice="next">' + esc(T("Start next block (" + POMO_MINUTES + " min)", "ابدأ البلوك اللي بعده (" + POMO_MINUTES + " دقيقة)")) + '</button></span>';
      return;
    }
    p.innerHTML = head + esc(T(" — ▶ starts a " + focusLenNow() + "-min block", " — ▶ بيبدأ بلوك " + focusLenNow() + " دقيقة"));
  }
  function nextPomoSlot() {
    for (var i = 1; i <= pomoSlots(); i++) if (!pomo.done[i]) return i;
    return pomoSlots() + 1;
  }
  $("#pomoFor").addEventListener("click", function (ev) {
    var b = ev.target.closest("[data-focus-choice]");
    if (!b || !focusFor) return;
    if (b.dataset.focusChoice === "next") { focusFor.full = true; startPomodoro(nextPomoSlot(), POMO_MINUTES); }
    else startPomodoro(nextPomoSlot(), Math.max(1, focusLeftMin() || 1));
  });

  // Today's now bar (js/tools/week.js) asks for a focus block on the task running now:
  // Focus opens with that task's name on it, the next block's ▶ ready under the finger
  window.addEventListener("time:focus", function (e) {
    var d = (e && e.detail) || {};
    var ml = Number(d.minutesLeft);
    focusFor = d.title ? { title: String(d.title), id: d.id, endsAt: ml > 0 ? Date.now() + ml * 60000 : null, asked: ml >= 0 && ml < 5 && d.minutesLeft != null && !pomo.run } : null;
    openSheet("focus").then(function () {
      if (pomo.run || $("#focusSheet").hidden) return;
      paintFocusFor();
      if (focusFor && focusFor.asked) { var q = document.querySelector('#pomoFor [data-focus-choice="anyway"]'); if (q) q.focus({ preventScroll: true }); return; }
      var go = document.querySelector(".pomo-row:not(.pomo-row--done) .pomo-row__go");
      if (go) { go.focus({ preventScroll: true }); go.scrollIntoView({ block: "center", behavior: reduceMotion ? "auto" : "smooth" }); }
    });
  });

  // keep Tab inside an open sheet
  document.addEventListener("keydown", function (ev) {
    if (ev.key !== "Tab") return;
    var sh = document.querySelector(".sheet:not([hidden])");
    if (!sh) return;
    var f = Array.prototype.filter.call(sh.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'), function (x) { return !x.disabled && x.offsetParent !== null; });
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1];
    if (!sh.contains(document.activeElement)) { ev.preventDefault(); first.focus(); }
    else if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); }
    else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
  });

  /* the running block's clock, as a small pill over the page while Focus is shut */
  function syncFocusPill(clock) {
    var pill = $("#focusPill");
    if (!pill) return;
    var show = !!pomo.run && $("#focusSheet").hidden && !$("#view-app").hidden;
    if (show && clock) $("#focusPillClock").textContent = clock;
    if (pill.hidden === show) pill.hidden = !show;
  }
  $("#focusPill").addEventListener("click", function () { openSheet("focus"); });

  /* ---------------- the ⋯ menu ----------------
     Everything the header used to carry. The language, sound, theme and log-out items press
     the old buttons (kept out of sight in #topActions), so each does just what it did. */

  var moreBtn = $("#btnMore"), moreMenu = $("#moreMenu");
  function menuItems() { return Array.prototype.filter.call(moreMenu.querySelectorAll(".more__item"), function (x) { return !x.hidden; }); }
  function syncMenu() {
    var lang = moreMenu.querySelector(".more__lang");
    if (lang) lang.textContent = I18N.ar ? "English" : "عربي";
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
  }
  function openMenu() {
    syncMenu();
    moreMenu.hidden = false;
    moreBtn.setAttribute("aria-expanded", "true");
    var first = menuItems()[0];
    if (first) first.focus({ preventScroll: true });
  }
  function closeMenu(refocus) {
    if (moreMenu.hidden) return;
    moreMenu.hidden = true;
    moreBtn.setAttribute("aria-expanded", "false");
    if (refocus) moreBtn.focus({ preventScroll: true });
  }
  moreBtn.addEventListener("click", function () {
    if (moreMenu.parentNode !== moreBtn.parentNode) { moreBtn.parentNode.appendChild(moreMenu); moreMenu.classList.remove("more__menu--side"); }
    if (moreMenu.hidden) openMenu(); else closeMenu(false);
  });
  // a tap anywhere else shuts it
  document.addEventListener("pointerdown", function (ev) {
    if (!moreMenu.hidden && !ev.target.closest("#more") && !ev.target.closest("#moreMenu") && !ev.target.closest("[data-side-menu]")) closeMenu(false);
  });
  moreMenu.addEventListener("keydown", function (ev) {
    var items = menuItems(), i = items.indexOf(document.activeElement);
    if (ev.key === "ArrowDown") { ev.preventDefault(); items[(i + 1) % items.length].focus(); }
    else if (ev.key === "ArrowUp") { ev.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
    else if (ev.key === "Home") { ev.preventDefault(); items[0].focus(); }
    else if (ev.key === "End") { ev.preventDefault(); items[items.length - 1].focus(); }
    else if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); closeMenu(true); }
    else if (ev.key === "Tab") closeMenu(false);
  });
  moreMenu.addEventListener("click", function (ev) {
    var it = ev.target.closest("[data-more]");
    if (!it) { if (ev.target.closest("a.more__item")) closeMenu(false); return; }
    var what = it.dataset.more;
    if (what === "focus" || what === "ideas" || what === "keys") { closeMenu(false); openSheet(what); return; }
    if (what === "lang") { var sw = $("#langSwitch"); if (sw) sw.click(); else I18N.set(I18N.ar ? "en" : "ar"); return; }
    if (what === "sound") { var snd = document.querySelector("#topActions .go-sound"); if (snd) snd.click(); syncMenu(); return; }
    if (what === "theme") { $("#btnTheme").click(); syncMenu(); return; }
    if (what === "logout") { closeMenu(false); $("#btnLogout").click(); }
  });

  /* ---------------- keys (desktop) ----------------
     1–4 the four tabs, F Focus, Esc shuts what is open. N, Space, ← → and T belong to
     Today (js/tools/week.js). Never while typing, with a modifier, or under a dialog. */

  function overlayOpen() {
    return !!document.querySelector('.sheet:not([hidden]), dialog[open], .photo-menu:not([hidden]), .photo-view:not([hidden]), .clk, [aria-modal="true"]:not([hidden]):not(.sheet)') ||
      !moreMenu.hidden;
  }
  function typing(t) {
    return !!(t && t.closest && (t.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]') || t.isContentEditable));
  }
  document.addEventListener("keydown", function (ev) {
    if (ev.key === "Escape") {
      if (!moreMenu.hidden) { closeMenu(true); return; }
      // a photo menu, a dialog or the clock over the sheet shuts first (their own Esc)
      if (openSheetName() && !document.querySelector('dialog[open], .photo-menu:not([hidden]), .photo-view:not([hidden]), .clk')) closeSheets();
      return;
    }
    if (ev.defaultPrevented || ev.ctrlKey || ev.metaKey || ev.altKey || ev.shiftKey || ev.repeat) return;
    if ($("#view-app").hidden || typing(ev.target) || overlayOpen()) return;
    var digit = /^(Digit|Numpad)([1-4])$/.exec(ev.code || "");
    var n = digit ? Number(digit[2]) : /^[1-4]$/.test(ev.key) ? Number(ev.key) : 0;
    if (n) { ev.preventDefault(); goView(["today", "week", "goals", "numbers"][n - 1]); return; }
    if (ev.code === "KeyF" || ev.key === "f" || ev.key === "F") { ev.preventDefault(); openSheet("focus"); }
  });

  /* ---------------- resize: redraw progress charts ---------------- */

  var resizeTimer;
  window.addEventListener("resize", function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      if ($("#view-app").hidden) return;
      if (state.quarterDetail) renderQuarter(state.quarterDetail);
      // the days chart is sized off box.clientWidth, so it needs the same nudge
      if (state.daysData && !document.querySelector('.tabpanel[data-tabpanel="days"]').hidden) {
        renderDaysFocus({ animateChart: false, tiles: false });
      }
      if (state.quarterStats && !$("#quarterGalleryView").hidden) renderQuartersSummary();
    }, 150);
  });

  /* ---------------- go ---------------- */
  boot();
})();
