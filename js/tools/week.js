/* My week, on /time.

   The weekly routine used to sit in the product desk as "Today's blocks". It is
   a plan for the owner's whole life, not for one product, so it lives here:

     - a strip of seven days, each labelled with what that day is FOR
     - click a day: its whole schedule, morning to bed. Morning and free time
       are the same every day; the work part is that day's own work. Prayers
       are worked out for that date where you are and put in between; no work
       runs inside them (Pomodoro pauses).
     - the list is the owner's: add, edit, delete, and drag a row by its handle
       to put the day in the order he wants
     - the week as one picture, to open or download

   Saved inside the same private document the desk uses (key `week`), so it
   follows him across devices; on this computer (no server) it is kept in the
   browser. The desk passes the key through untouched. */
(function () {
  "use strict";
  var host = document.getElementById("weekCard");
  if (!host) return;

  var T = window.T || function (en) { return en; };
  function I18N_AR() { return !!(window.I18N && window.I18N.ar); }
  var LOCAL = /^(localhost|127\.0\.0\.1|\[::1\]|)$/.test(location.hostname);
  var KEY = "desk.v1", API = "/api/ideas?desk=data";
  var doc = {}, rev = "", W = null, saveTimer = null, status = "", moved = false;
  var alerted = {}, lastPhase = "";
  // today's weekday, worked out at each use: a page left open past midnight must not pair the new date with
  // yesterday's weekday (Google sync, the hours table, Now)
  function todayDow() { return new Date().getDay(); }
  var sel = todayDow(), editing = null, drag = null;

  // the calendar grid stays Saturday first; the day tabs and the hours table run Monday to Sunday (owner, 2026-12-07)
  var ORDER = [6, 0, 1, 2, 3, 4, 5], WK = [1, 2, 3, 4, 5, 6, 0];
  // the day names; what each day is FOR (its icon and labels) comes with the default week from the server
  // (GET ?desk=defaults, api/_lib/week-default.js), so the routine is not in this public file
  var DAY = {
    1: { en: "Mon", ar: "الاثنين", ico: "📅", fen: "", far: "", len: "", lar: "" },
    2: { en: "Tue", ar: "الثلاثاء", ico: "📅", fen: "", far: "", len: "", lar: "" },
    3: { en: "Wed", ar: "الأربعاء", ico: "📅", fen: "", far: "", len: "", lar: "" },
    4: { en: "Thu", ar: "الخميس", ico: "📅", fen: "", far: "", len: "", lar: "" },
    5: { en: "Fri", ar: "الجمعة", ico: "📅", fen: "", far: "", len: "", lar: "" },
    6: { en: "Sat", ar: "السبت", ico: "📅", fen: "", far: "", len: "", lar: "" },
    0: { en: "Sun", ar: "الأحد", ico: "📅", fen: "", far: "", len: "", lar: "" }
  };

  /* Modes (owner, 2026-12-15): "part-time or freelancing, full time, or business". The three phases of the
     plan page (khatet). Each mode keeps its own week (days, morning rows, day labels) in W.modes; the one in
     use sits in W.days / W.myday / W.lbl, so everything else (Today, the hours table) reads it unchanged.
     Days can be swapped by dragging a day square onto another, and a block moved by dropping it on a day. */
  var DAY0 = JSON.parse(JSON.stringify(DAY));
  var MODES = [
    { k: "part", ico: "🏢", en: "Part-time · freelance", ar: "بارت تايم · فريلانس", p: "p1" },
    { k: "full", ico: "💼", en: "Full-time job", ar: "وظيفة فول تايم", p: "p2" },
    { k: "biz", ico: "🚀", en: "Business", ar: "بيزنس", p: "p3" }
  ];
  function modeOf() { return W && W.mode && MODES.some(function (m) { return m.k === W.mode; }) ? W.mode : "part"; }
  function applyLbl() {
    Object.keys(DAY0).forEach(function (k) { DAY[k] = JSON.parse(JSON.stringify(DAY0[k])); });
    var L0 = (W && W.lbl) || (W && modeOf() !== "part" ? MODE_LBL[modeOf()] : null);
    if (L0) Object.keys(L0).forEach(function (k) { if (DAY[k]) ["ico", "fen", "far", "len", "lar"].forEach(function (f) { if (L0[k][f] != null) DAY[k][f] = L0[k][f]; }); });
  }
  function lblNow() { var o = {}; [1, 2, 3, 4, 5, 6, 0].forEach(function (k) { o[k] = { ico: DAY[k].ico, fen: DAY[k].fen, far: DAY[k].far, len: DAY[k].len, lar: DAY[k].lar }; }); return o; }
  function setMode(m) {
    if (m === modeOf()) return;
    W.modes = W.modes || {};
    W.modes[modeOf()] = { days: W.days, myday: W.myday, lbl: W.lbl || lblNow() };
    var nx = W.modes[m] || seedMode(m);
    if (!W.modes[m]) lifeWeek(nx);
    W.days = nx.days; W.myday = nx.myday; W.lbl = nx.lbl; W.mode = m;
    delete W.modes[m];
    applyLbl();
  }
  /* the hours a day of each phase, from the plan page when this browser has it (khatet), else the agreed ones */
  function phaseHours(p) {
    var D = { p1: { biz: 2, brand: 3, job: 3.5, learn: 1 }, p2: { biz: 1, brand: 1, job: 7, learn: 0.5 }, p3: { biz: 5, brand: 3, job: 0, learn: 1.5 } };   // owner, 2026-12-15: 9.5 h a day, same balance
    try { var k = JSON.parse(localStorage.getItem("khatet") || "null"); if (k && k.v >= 5 && k.hours && k.hours[p]) return k.hours[p]; /* an older plan copy (11 h) waits for the plan page */ } catch (e) {}
    return D[p];
  }
  function uid() { return "w" + Math.random().toString(36).slice(2, 9); }
  function it(from, to, en, ar, more) {
    var o = { id: uid(), from: from, to: to, en: en, ar: ar };
    if (more) for (var k in more) o[k] = more[k];
    return o;
  }
  /* The default week (owner's rules: prayers 15 min with the iqama in them, free time between Isha and sleep,
     sleep 7 h, the work hours of the mode) is kept on the server, behind the sign-in, and comes with
     GET ?desk=defaults (api/_lib/week-default.js): DEF = { v, day, modeLbl, modes: { part, full, biz } }.
     A week is built from its rows here, each row getting its own id. WEEK_V must match the server's v. */
  var WEEK_V = 36, DEF = null, MODE_LBL = {};
  function useDefaults(d) {
    if (!d || !d.modes || !d.modes.part) return false;
    DEF = d; MODE_LBL = d.modeLbl || {};
    // the owner's own category names come with the defaults (this public file only has neutral ones)
    Object.keys(d.cat || {}).forEach(function (k) { var c = d.cat[k]; if (CAT[k] && c && typeof c.en === "string" && typeof c.ar === "string") { CAT[k].en = c.en; CAT[k].ar = c.ar; } });
    Object.keys(d.day || {}).forEach(function (k) { if (DAY0[k]) ["ico", "fen", "far", "len", "lar"].forEach(function (f) { if (d.day[k][f] != null) DAY0[k][f] = d.day[k][f]; }); });
    return true;
  }
  function withIds(rows) { return (rows || []).map(function (x) { var o = JSON.parse(JSON.stringify(x)); o.id = uid(); return o; }); }
  function seedRows(m) {
    var s = (DEF && DEF.modes && DEF.modes[m]) || { myday: [], days: {} }, days = {};
    [0, 1, 2, 3, 4, 5, 6].forEach(function (k) { days[k] = withIds(s.days && s.days[k]); });
    return { myday: withIds(s.myday), days: days };
  }
  function seed() { var s = seedRows("part"); return { v: WEEK_V, jobs: { daily: 5, log: {} }, meetings: [], myday: s.myday, days: s.days }; }
  function seedMode(m) { var s = seedRows(m); return { days: s.days, myday: s.myday, lbl: m === "part" || !MODE_LBL[m] ? null : JSON.parse(JSON.stringify(MODE_LBL[m])) }; }

  var SEC = {
    m: { en: "🌅 Morning routine", ar: "🌅 روتين الصبح" },
    w: { en: "💼 Work", ar: "💼 الشغل" },
    f: { en: "🏡 Free time · me and family", ar: "🏡 الوقت الحر · أنا والعيلة" }
  };

  /* Prayers, the same way the Time page does them (js/tools/time.js, shared through
     window.TimePrayer when it is there):
       where you are (phone location, kept in "time-prayer-loc") → that day's times
       from AlAdhan (cached in "time-prayer-times"; offline → js/tools/prayer.js)
       → iqama = adhan + your mosque's wait (UAE: Fajr 20, Dhuhr 20, Asr 20,
       Maghrib 5, Isha 20; changed on the Time page) → the prayer takes the half
       hour the iqama falls in, so you pray in the masjid. Friday: Jumu'ah from
       the half hour before the khutba (UAE 12:45). */
  var PNAME = { fajr: ["Fajr", "الفجر"], dhuhr: ["Dhuhr", "الظهر"], asr: ["Asr", "العصر"], maghrib: ["Maghrib", "المغرب"], isha: ["Isha", "العشا"] };
  var PNOTE = { fajr: ["wake up 10 min before", "اصحى قبلها بـ10 دقايق"], dhuhr: ["", ""], asr: ["", ""], maghrib: ["right at the adhan", "على الأذان على طول"], isha: ["then wrap up the day's work", "وبعدها خلّص شغل اليوم"] };
  var IQ_DEFAULT = { AE: { fajr: 20, dhuhr: 20, asr: 20, maghrib: 5, isha: 20, jumuah: "12:45" }, EG: { fajr: 20, dhuhr: 10, asr: 10, maghrib: 7, isha: 10, jumuah: "" },
    SA: { fajr: 25, dhuhr: 20, asr: 20, maghrib: 10, isha: 20, jumuah: "" }, "*": { fajr: 20, dhuhr: 15, asr: 15, maghrib: 10, isha: 15, jumuah: "" } };
  var PT = {}, ptAsk = {};
  function lsGet(k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  // the place and the iqama rule are the Time page's (js/tools/prayer.js): the saved place when it is in the region this
  // device's clock is in, else that region's capital, never a fixed city
  function place() { return window.Prayer && Prayer.place ? Prayer.place() : (lsGet("time-prayer-loc") || { lat: 25.2048, lng: 55.2708, name: "Dubai", cc: "AE", guess: true }); }
  function iqamaSet() {
    if (window.TimePrayer && TimePrayer.settings) return TimePrayer.settings();
    if (window.Prayer && Prayer.settings) return Prayer.settings();
    var cc = place().cc || "AE", saved = (lsGet("time-prayer") || {})[cc] || {}, d = IQ_DEFAULT[cc] || IQ_DEFAULT["*"], out = {};
    for (var k in d) out[k] = saved[k] != null ? saved[k] : d[k];
    return out;
  }
  // the date `off` days from today at noon, by the calendar (setDate), so a DST change never skips or repeats a day
  function dayAt(off) { var d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + (+off || 0)); return d; }
  function iso(d) { return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
  // right now, without waiting: the cached times, else worked out on this device
  function timesNow(date) {
    if (PT[date]) return PT[date];
    var pl = place(), c = window.Prayer && Prayer.cached ? Prayer.cached(date, pl) : null;
    if (c) return (PT[date] = { t: c, place: pl, src: c.source || "AlAdhan" });
    var t = window.Prayer ? window.Prayer.times(date, pl.lat, pl.lng) : dubaiTimes(new Date(date + "T12:00:00"));
    return { t: t, place: pl, src: "device" };
  }
  // then the real thing, and draw again when it comes
  function askTimes(date) {
    if (PT[date] || ptAsk[date]) return;
    ptAsk[date] = 1;
    var got = function (t, pl) { PT[date] = { t: t, place: pl, src: t.source || "AlAdhan" }; render(); if (nowHost) renderNow(); };
    if (window.TimePrayer && TimePrayer.place) {
      TimePrayer.place().then(function (pl) { return TimePrayer.timesFor(date, pl).then(function (t) { got(t, pl); }); }).catch(function () {});
      return;
    }
    // AlAdhan on this device's clock (or worked out here), the same call and cache the Time page uses
    if (!window.Prayer || !Prayer.timesFor) return;
    var pl = place();
    Prayer.timesFor(date, pl).then(function (t) { got(t, pl); }).catch(function () {});
  }
  // another tab (the Time page found a new place, the iqama changed, AlAdhan answered there): the same times here
  window.addEventListener("storage", function (e) {
    if (!/^time-prayer/.test(e.key || "")) return;
    PT = {}; ptAsk = {};
    if (W && !editing && !drag) render();
    if (nowHost) renderNow();
  });
  // last resort with no prayer.js: Dubai, UAE method
  function dubaiTimes(date) {
    var lat = 25.2048, lng = 55.2708, tz = 4, rad = Math.PI / 180;
    var jd = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 864e5 + 2440587.5 - lng / 360 + 0.5;
    var D = jd - 2451545, g = (357.529 + 0.98560028 * D) * rad, q = 280.459 + 0.98564736 * D;
    var L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad, e = (23.439 - 0.00000036 * D) * rad;
    var ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)) / rad / 15, dec = Math.asin(Math.sin(e) * Math.sin(L));
    var eqt = q / 15 - ((ra % 24) + 24) % 24; eqt = ((eqt + 12) % 24 + 24) % 24 - 12;
    var noon = 12 + tz - lng / 15 - eqt, la = lat * rad;
    function TT(alt) { return Math.acos((Math.sin(alt * rad) - Math.sin(dec) * Math.sin(la)) / (Math.cos(dec) * Math.cos(la))) / rad / 15; }
    var asrAlt = Math.atan(1 / (1 + Math.tan(Math.abs(la - dec)))) / rad;
    var h = { fajr: noon - TT(-18.2), dhuhr: noon + 3 / 60, asr: noon + TT(asrAlt), maghrib: noon + TT(-0.833) + 3 / 60, isha: noon + TT(-18.2) };
    var out = {}; for (var k in h) out[k] = hhmm(Math.round(h[k] * 60)); return out;
  }
  function hhmm(m) { m = ((m % 1440) + 1440) % 1440; return ("0" + Math.floor(m / 60)).slice(-2) + ":" + ("0" + (m % 60)).slice(-2); }
  function mins(t) { return t ? +t.slice(0, 2) * 60 + +t.slice(3, 5) : 0; }
  // 13:30 → "1:30 PM" (Arabic ص / م); times are still kept as 24-hour "HH:MM"
  function ap(t) {
    var m = typeof t === "number" ? t : mins(t); m = ((m % 1440) + 1440) % 1440;
    var h = Math.floor(m / 60), pm = h >= 12;
    return (h % 12 || 12) + ":" + ("0" + (m % 60)).slice(-2) + " " + T(pm ? "PM" : "AM", pm ? "م" : "ص");
  }
  // how long a block is: "30 min", "1 h", "1 h 30 min" (Arabic: دقيقة / ساعة)
  function howLong(a, b) {
    var n = (typeof b === "number" ? b : mins(b)) - (typeof a === "number" ? a : mins(a));
    if (n === 0 && a === 0) return T("0 min", "0 دقيقة");
    if (n <= 0) n += 1440;
    var h = Math.floor(n / 60), m = n % 60;
    return T((h ? h + " h" : "") + (h && m ? " " : "") + (m ? m + " min" : ""), (h ? (h === 1 ? "ساعة" : h === 2 ? "ساعتين" : h + " ساعات") : "") + (h && m ? " و" : "") + (m ? m + " دقيقة" : ""));
  }
  function durTag(a, b) { return '<i class="day-tag day-tag--dur">⏱ ' + esc(howLong(a, b)) + "</i>"; }
  /* Categories: every block has one, by its words unless picked by hand (x.cat).
     Each has a colour (the stub, the edge, the day strip) and an icon. */
  var CAT = {
    deen:    { c: "#3AA682", ico: "🕌", en: "Islamic", ar: "دين" },
    learn:   { c: "#F9B233", ico: "🧠", en: "Learning", ar: "تعلّم" },
    office:  { c: "#C9B79C", ico: "🏢", en: "Part-time job", ar: "شغل بارت تايم" },
    fulljob: { c: "#B9A27E", ico: "💼", en: "Full-time job", ar: "وظيفة فول تايم" },
    bizall:  { c: "#7F94C2", ico: "💼", en: "Business (product · system · team)", ar: "البيزنس (المنتج · السيستم · الفريق)" },
    job:     { c: "#FF6B5B", ico: "🎯", en: "Career", ar: "الشغل والمسار" },
    client:  { c: "#E86A92", ico: "🤝", en: "Client meetings", ar: "مواعيد العملاء" },
    udacity: { c: "#F28C6B", ico: "🎓", en: "Teaching", ar: "تدريس" },
    product: { c: "#7F94C2", ico: "🛠️", en: "Product (bugs & features)", ar: "المنتج (الأخطاء والميزات)" },
    system:  { c: "#9D8DF1", ico: "⚙️", en: "Business System (operations & automation)", ar: "سيستم البيزنس (التشغيل والأتمتة)" },
    content: { c: "#4FB3BF", ico: "🎥", en: "Media (script · shoot · edit · schedule · distribute)", ar: "ميديا (سكريبت · تصوير · مونتاج · جدولة · توزيع)" },
    agents:  { c: "#B48EE8", ico: "🤖", en: "Good AI Agents", ar: "Good AI Agents" },
    plan:    { c: "#8FA3C2", ico: "📋", en: "Planning", ar: "التخطيط" },
    biz:     { c: "#5E86C1", ico: "💼", en: "Open business time", ar: "وقت بيزنس مفتوح" },
    rest:    { c: "#7CC6A4", ico: "🌿", en: "Free hours", ar: "ساعات حرة" },
    buffer:  { c: "#C4C9D6", ico: "🛟", en: "Buffer time", ar: "وقت احتياطي" },
    bufSport: { c: "#C9E3A8", ico: "🛟", en: "Buffer: sport (shower, way home)", ar: "احتياطي: الرياضة (دش ومشوار)" },
    bufSleep: { c: "#AEB8D6", ico: "🛟", en: "Buffer: sleep (wind down)", ar: "احتياطي: النوم (تهدية)" },
    bufLearn: { c: "#FAD98A", ico: "🛟", en: "Buffer: learning", ar: "احتياطي: التعلّم" },
    bufOffice: { c: "#E6DCC9", ico: "🛟", en: "Buffer: part-time (+25%)", ar: "احتياطي: البارت تايم (+25%)" },
    bufBiz:  { c: "#B3C6E6", ico: "🛟", en: "Buffer: business (+25%)", ar: "احتياطي: البيزنس (+25%)" },
    bufCash: { c: "#F7B9AD", ico: "🛟", en: "Buffer: cashflow (+25%)", ar: "احتياطي: الكاش فلو (+25%)" },
    fitness: { c: "#9CCC65", ico: "🏋️", en: "Fitness", ar: "رياضة" },
    food:    { c: "#F4A261", ico: "🍽️", en: "Food", ar: "أكل" },
    sleep:   { c: "#5B6B9A", ico: "😴", en: "Sleep", ar: "نوم" },
    wife:    { c: "#FF8FB1", ico: "💑", en: "Partner", ar: "شريك الحياة" },
    family:  { c: "#E8A87C", ico: "👨‍👩‍👧", en: "Family", ar: "العيلة" },
    friends: { c: "#B5838D", ico: "🤝", en: "Friends", ar: "الصحاب" },
    me:      { c: "#A3B18A", ico: "🎮", en: "Me", ar: "أنا" },
    life:    { c: "#8D99AE", ico: "🏠", en: "Getting ready & on the way", ar: "تجهيز ومشاوير" },
    free:    { c: "#3A4566", ico: "⬜", en: "Not planned", ar: "مش متخطط" }
  };
  // two groups: the business (Good Marketing, Good System, Good Product) and cashflow from side income
  var GROUPS = [
    { id: "biz", ico: "💼", en: "Business (product · system)", ar: "البيزنس (المنتج · السيستم)", cats: ["plan", "product", "system", "biz"] },
    { id: "media", ico: "🎥", en: "Media (marketing)", ar: "الميديا (التسويق)", cats: ["content"] },
    { id: "cash", ico: "💸", en: "Cashflow (side income)", ar: "كاش فلو (دخل جانبي)", cats: ["job", "client", "udacity"] },
    { id: "free", ico: "🎉", en: "Free time & entertainment", ar: "وقت حر وترفيه", cats: ["wife", "family", "friends", "me", "rest"] },
    { id: "spare", ico: "🛟", en: "Spare time (buffers)", ar: "وقت احتياطي", cats: ["bufSport", "bufSleep", "bufLearn"] }
  ];
  var CAT_ORDER = ["plan", "content", "product", "system", "agents", "biz", "job", "client", "udacity", "office", "learn", "deen", "wife", "family", "friends", "me", "fitness", "food", "sleep", "life", "rest", "bufSport", "bufSleep", "bufLearn", "free"];
  var CAT_WORDS = [
    ["life", /wind down|تهدية/i],
    ["deen", /azkar|quran|khulwa|masjid|pray|أذكار|قرآن|خلوة|صلا/i],
    ["learn", /learn|اتعلم|تعلّم/i],
    ["wife", /wife|مراتي/i],
    ["family", /family|العيلة/i],
    ["friends", /friends|الصحاب/i],
    ["me", /^🎮|\bme:|أنا:/i],
    ["life", /get ready|اجهز/i],
    ["fitness", /gym|sport|جيم|رياضة/i],
    ["food", /breakfast|lunch|food|فطار|غدا|أكل/i],
    ["life", /get ready|to the office|shower|home \(|read or relax|metro|اجهز|للمكتب|دش|البيت|اقرا أو ارتاح/i],
    ["office", /part-time|^🏢|office:|البارت|المكتب:/i],
    ["job", /job hunt|job search|job application|الوظايف|تقديمات/i],
    ["udacity", /udacity|يوداسيتي/i],
    ["client", /client meeting|prep for|prep:|meeting with|ميعاد عميل|تحضير لـ|تحضير:/i],
    ["content", /distribute|cold call|dms? |reply to|emails go|students|التوزيع|مكالمات|رسايل|إيميلات/i],
    ["plan", /plan the week|close the week|reports|my path|next week|خطة الأسبوع|قفّل الأسبوع|التقارير|طريقي|الأسبوع الجاي/i],
    ["system", /automat|good system|أوتوماتيك/i],
    ["product", /build with|bugs|feature|البناء|الأخطاء|ميزة/i],
    ["content", /create part|script|shoot|montage|posts|schedule everything|search page|comments|المحتوى|سكريبت|صوّر|مونتاج|بوست|جدول|صفحة بحث|التعليقات/i]
  ];
  function catOf(x) {
    if (x.cat === "agents") return "product";
    if (x.cat && CAT[x.cat]) return x.cat;
    if (x.kind === "pray") return "deen";
    if (x.kind === "meet" || x.kind === "prep") return x.cat || "client";
    if (x.kind === "gap") return x.cat;
    var t = (x.text || "") + " " + (x.en || "");
    for (var i = 0; i < CAT_WORDS.length; i++) if (CAT_WORDS[i][1].test(t)) return CAT_WORDS[i][0];
    return "product";
  }
  // the time stub: start big with AM/PM small, the end under it, and how long
  // a block's own picture: the emoji its title starts with (⏰ Wake up, 📿 azkar, 🏋️ Gym …); none → the category's
  var LEAD_ICO = null; try { LEAD_ICO = new RegExp("^\\s*((?:\\p{Extended_Pictographic}|\\p{Regional_Indicator})(?:\\uFE0F|\\u200D\\p{Extended_Pictographic}|[\\u{1F3FB}-\\u{1F3FF}]|\\p{Regional_Indicator})*)", "u"); } catch (e) {}
  function ownIco(x) { var m = LEAD_ICO && LEAD_ICO.exec(String((x && (x.text || T(x.en, x.ar))) || "")); return m ? m[1] : ""; }
  function stub(from, to, cat, extraCls, ico) {
    var a = ap(from).split(" "), cc = CAT[cat]; ico = ico || cc.ico;
    return '<b dir="ltr" class="cat-stub' + (extraCls || "") + '" style="--cat:' + cc.c + '" data-ico="' + ico + '" title="' + esc(T(cc.en, cc.ar)) + '">' +
      '<span class="cat-stub__ico">' + ico + "</span>" +
      "<strong>" + esc(a[0]) + "<sup>" + esc(a[1]) + "</sup></strong>" +
      (to ? "<small>" + esc(T("to ", "لحد ")) + esc(ap(to)) + "</small><em>⏱ " + esc(howLong(from, to)) + "</em>" : "") + "</b>";
  }
  function catTag(cat) { var cc = CAT[cat]; return '<i class="day-cat" style="--cat:' + cc.c + '">' + cc.ico + " " + esc(T(cc.en, cc.ar)) + "</i>"; }
  function dateOf(dow) { if (mode === "today" && dow === viewDow()) { var v = dayAt(viewOff); v.setHours(12, 0, 0, 0); return v; } var d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + ((dow - d.getDay() + 7) % 7)); return d; }
  function prayers(dow, key) {
    var date = key || iso(dateOf(dow)), got = timesNow(date), t = got.t, set = iqamaSet(), fri = dow === 5;
    askTimes(date);
    return ["fajr", "dhuhr", "asr", "maghrib", "isha"].map(function (k) {
      var adhan = mins(t[k]), n = PNAME[k], note = (k === "isha" && tpl(dow) === 0) ? ["", ""] : PNOTE[k] || ["", ""];
      if (k === "dhuhr" && fri) {
        // Jumu'ah is the one longer than 30 min: the khutba, then the prayer
        var kh = set.jumuah ? mins(set.jumuah) : adhan, f0 = Math.floor((kh - 5) / 5) * 5;   // owner, 2026-12-07: the khutba and the prayer, 35 min
        return { kind: "pray", k: k, at: adhan, iq: kh, from: f0, to: f0 + 35, en: "Jumu'ah", ar: "الجمعة", sub: [ "khutba " + ap(kh), "الخطبة " + ap(kh)] };
      }
      // from: wudu and the walk to the masjid (Fajr: waking up too), never before the adhan's half hour
      // to: the prayer, the sunnah and the walk back
      var iq = adhan + (Number(set[k]) || 0);
      // on quarter hours, 30 minutes at most: start ~10 min before the iqama (never before the adhan), end 30 min later
      // owner, 2026-12-22: "Islamic time is constant: 30 minutes including the iqama, 2.5 hours a day", the same
      // as the essentials table (it was 15 minutes from 2026-12-07): from 10 min before the iqama, on 5 minutes
      var pl = E("pray"), from = Math.max(adhan, Math.floor((iq - Math.min(10, pl / 3)) / 5) * 5);
      var to = from + pl;
      return { kind: "pray", k: k, at: adhan, iq: iq, from: from, to: to, en: n[0], ar: n[1], note: note,
        sub: ["adhan " + ap(adhan) + " · iqama " + ap(iq), "الأذان " + ap(adhan) + " · الإقامة " + ap(iq)] };
    });
  }

  /* Client meetings: from the Clients page on the site (GET /api/sessions?resource=meetings&from=…: the last
     95 days and everything still to come, each with logged: a lesson record exists for it), plus any non-client
     event added here by hand (W.meetings). Each one sits at its real start and end (2026-12-21, audit G12; it
     used to snap to half hours) and gets a 15-minute prep right before its real start when that slot is free.
     CLI: the clients for the meeting pickers (/time and /now), archived ones left out, with their free hours
     (totals.free_h, the number on their own page). ADMZ: the admin's saved time zone (settings), for the
     "times in …" label when this device is somewhere else. */
  var MEET = [], PREP = 15, CLI = null, CLI_AT = 0, CLI_P = null, ADMZ = "", MEET_P = null;
  /* ---------- Google Calendar (api/_lib/gcal.js) ----------
     Connected once from Today. Then: today and tomorrow are written to the "My day" calendar a
     couple of seconds after any change (add, edit, delete, move, tick), and the meetings and
     interviews you accepted (from email, in your Google Calendar) come into Today and Tomorrow. */
  var GC = { configured: false, connected: false, last: "", err: "" }, GEV = [], GEVR = null, gcTimer = null;
  function gcStatus() {
    if (LOCAL) return;
    feedsLoad().catch(function () {});
    fetch("/api/ideas?gcal=status", { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      if (!d) return;
      GC.configured = !!d.configured; GC.connected = !!d.connected;
      if (GC.connected) { gcSync(); gcCals(); }
      if (W) render();
    }).catch(function () {});
  }
  // the days written to Google: today and the next 2, and the whole planned days (offsets from today)
  function gcOffs() {
    var t0 = new Date(iso(dayAt(0)) + "T12:00:00"), offs = [0, 1, 2];
    fullKeys().forEach(function (k) { var o = Math.round((new Date(k + "T12:00:00") - t0) / 864e5); if (offs.indexOf(o) < 0) offs.push(o); });
    return offs;
  }
  function dayEvents(off) {
    var d = dayAt(off), dow = d.getDay(), key = iso(d), essDay = !isFull(key);
    var o = W.dates && W.dates[key], oc = ownDay(key), rows = anchorRows(oc ? oc.myday.concat(oc.work || []) : W.myday.filter(function (x) { return onDay(x, dow); }).concat(W.days[tpl(dow)] || []), dow, key);
    var done = (o && o.done) || {}, ev = [];
    rows.forEach(function (x) {
      if (!x.from || !x.to || x._z) return;
      if (essDay && !ESS_CATS[catOf(x)]) return;   // a day that is not planned yet: the essentials only
      var its = Array.isArray(x.items) ? x.items.map(function (y) { return "• " + T(y.en, y.ar); }).join("\n") : "";
      ev.push({ key: "r" + x.id, title: (done[x.id] ? "✓ " : "") + (x.text || T(x.en, x.ar)), from: x.from, to: x.to, desc: (its ? its + "\n\n" : "") + (CAT[catOf(x)] ? T(CAT[catOf(x)].en, CAT[catOf(x)].ar) : "") });
    });
    // sleep (owner, 2026-12-22: "everything in my Google Calendar, praying, sleeping"): 6:30 ending at Fajr; the night
    // part starts at bed on this day, from tomorrow's Fajr
    var sl = sleepWins(key);
    sl.forEach(function (w, i) { ev.push({ key: "s" + i, title: "😴 " + T("Sleep", "نوم"), from: hhmm(w[0]), to: w[1] >= 1440 ? "23:59" : hhmm(w[1]), desc: T("6:30 before Fajr", "6:30 قبل الفجر") }); });
    prayers(dow).forEach(function (p) {
      ev.push({ key: "p" + p.k, title: (done["pray:" + p.k] ? "✓ " : "") + "🕌 " + T(p.en, p.ar) + " · " + T("iqama ", "الإقامة ") + ap(p.iq), from: hhmm(p.from), to: hhmm(p.to), desc: T("Adhan ", "الأذان ") + ap(p.at) });
    });
    return { date: key, events: ev };
  }
  // the new plan starts on Thursday 26 Nov 2026 (owner, 2026-11-24): nothing from it goes to Google
  // Calendar or into the Today tab for an earlier day
  // owner, 2026-11-27: the plan starts on Monday 30 Nov. Before it a day has no plan; as the one exception the
  // "Tomorrow" button opens that first day, so it can be planned ahead as if it were tomorrow.
  var PLAN_START = "2027-01-01";   // (owner, 2026-12-22: "in Time start from 1st January, nothing before") Fri 1 Jan 2027
  // (before: Mon 21 Dec 2026, owner 2026-12-15: "delete all data and make me start from next Monday")
  // (before: Mon 14 Dec, owner 2026-12-07; Mon 7 Dec and Fri 4 Dec before that)
  // days before the start that still run something: Sat 5 Dec is planning only (owner, 2026-12-04: "plan only, the exception")
  var PRE = {};
  function before(k) { return k < PLAN_START && !(PRE[k] && W && W.dates && W.dates[k] && W.dates[k].plan); }
  // "Tomorrow: plan it" goes to the first day from tomorrow that has a plan (a planning-only day counts)
  /* owner, 2026-12-30: "as an exception, in Time I want to see the plan of 1st January". Until the plan starts,
     the Today tab opens on its first day; ☀️ "Back to today" and T still go to today. From that day on it opens on today. */
  function homeOff() { return iso(dayAt(0)) < PLAN_START ? planOff() : 0; }
  function planOff() { for (var i = 1; i < 14; i++) if (!before(iso(dayAt(i)))) return i; return 1; }
  function gcSync() {
    if (LOCAL || !GC.connected || !W) return;
    clearTimeout(gcTimer);
    gcTimer = setTimeout(function () {
      var tz = ""; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) {}
      fetch("/api/ideas?gcal=sync", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tz: tz, days: gcOffs().map(dayEvents) }) })
        .then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); })
        .then(function (x) {
          if (x.ok) { var n = new Date(); GC.last = ap(n.getHours() * 60 + n.getMinutes()); GC.err = ""; }
          else { GC.err = (x.d && x.d.error) || "sync failed"; if (/not connected/i.test(GC.err)) GC.connected = false; }
          var el = host.querySelector(".gc-bar"); if (el) el.outerHTML = gcBar();
        }).catch(function () { GC.err = T("No connection", "مفيش نت"); });
    }, 2000);
  }
  function gcEvents() {
    if (LOCAL) return;
    var tz = ""; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) {}
    // a week back and a month ahead (owner, 2026-11-26: a Preply lesson on Saturday did not show on Thursday);
    // opening a day outside that range fetches around that day
    var c = mode === "today" ? viewOff : 0, from = iso(dayAt(c - 7)), to = iso(dayAt(c + 31));
    GEVR = { from: from, to: to };
    var qs = "&from=" + from + "&to=" + to + "&tz=" + encodeURIComponent(tz);
    var get = function (what) { return fetch("/api/ideas?gcal=" + what + qs, { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : { events: [], err: what + " " + r.status }; }).catch(function () { return { events: [], err: T("No connection", "مفيش نت") }; }); };
    // the calendars by their iCal address (always), and Google's own connection when it is set up
    Promise.all([get("ics"), GC.connected ? get("events") : Promise.resolve(null)]).then(function (x) {
      var all = [], keys = {};
      x.forEach(function (d) { if (d && Array.isArray(d.events)) d.events.forEach(function (e) { var k = e.title + "|" + new Date(e.start).getTime(); if (!keys[k]) { keys[k] = 1; all.push(e); } }); });
      GEV = all; GC.seen = [].concat((x[0] && x[0].seen) || [], (x[1] && x[1].seen) || []);
      GC.evErr = [x[0] && x[0].err, x[1] && x[1].err].filter(Boolean).join(" · ");
      if (x[1]) { GC.reconnect = !!x[1].reconnect; }
      if (W) render();
    });
  }
  function feedsLoad(method, body, id) {
    if (LOCAL) return Promise.resolve();
    return fetch("/api/ideas?gcal=feeds" + (id ? "&id=" + id : ""), { method: method || "GET", cache: "no-store", headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().then(function (d) { if (!r.ok) throw new Error(d.error || ("" + r.status)); return d; }); })
      .then(function (d) { GC.feeds = d.feeds || []; gcEvents(); if (W) render(); });
  }
  // the owner's Google calendars, ticked = read into Time (owner, 2026-12-22: choose through the access, no URL)
  function gcCals(ids) {
    if (LOCAL || !GC.connected) return;
    fetch("/api/ideas?gcal=calendars", ids ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids: ids }) } : { cache: "no-store" })
      .then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); })
      .then(function (x) { if (!x.ok) { GC.calErr = x.d.error || "error"; GC.reconnect = GC.reconnect || !!x.d.reconnect; } else { GC.cals = x.d.calendars || []; GC.calErr = ""; } if (ids) gcEvents(); if (W) render(); })
      .catch(function () {});
  }
  function gcPicker() {
    if (!GC.connected) return "";
    if (GC.calErr) return '<p class="gc-add__err">⚠️ ' + esc(GC.calErr) + "</p>";
    if (!GC.cals) return "";
    return '<div class="gc-pick"><b>' + esc(T("Show these Google calendars in Time:", "اعرض كالندرات جوجل دي في Time:")) + "</b>" +
      GC.cals.map(function (c) { return '<label class="gc-pick__c" style="--gc:' + esc(c.color) + '"><input type="checkbox" data-gc-cal="' + esc(c.id) + '"' + (c.on ? " checked" : "") + "> <span>" + esc(c.name) + (c.primary ? " · " + esc(T("main", "الأساسي")) : "") + "</span></label>"; }).join("") +
      (GC.cals.length ? "" : "<small>" + esc(T("No calendars found", "مفيش كالندرات")) + "</small>") + "</div>";
  }
  function gcBar() {
    if (LOCAL) return '<div class="gc-bar muted">📅 ' + esc(T("Your calendars show on the live site", "الكالندر بتاعك بيظهر على الموقع نفسه")) + "</div>";
    var feeds = GC.feeds || [];
    var chips = feeds.map(function (f) { return '<span class="gc-chip">' + esc(f.name) + ' <button type="button" class="iconbtn" data-feed-del="' + f.id + '" aria-label="' + esc(T("Remove", "شيل")) + '">✕</button></span>'; }).join("");
    var diag = (GC.seen && GC.seen.length) || GC.evErr ? '<details class="gc-diag"><summary>' + esc(T("What is read", "بيقرا إيه")) + " (" + GEV.length + ")</summary><ul>" +
      (GC.seen || []).map(function (c) { return "<li>" + esc(c.name) + " · " + (c.err ? "⚠️ " + esc(c.err) : c.n + " " + esc(T("events", "حدث"))) + "</li>"; }).join("") + "</ul>" +
      (GC.evErr ? "<small>⚠️ " + esc(GC.evErr) + "</small>" : "") + "</details>" : "";
    var google = GC.configured && GC.connected && GC.reconnect ? '<a class="btn btn--ghost btn--sm" href="/api/ideas?gcal=connect">' + esc(T("Connect Google again", "اربط جوجل تاني")) + "</a>"
      : GC.configured && !GC.connected ? '<a class="btn btn--primary btn--sm" href="/api/ideas?gcal=connect">📅 ' + esc(T("Connect Google Calendar", "اربط جوجل كالندر")) + "</a>"
      : GC.connected ? '<span class="gc-chip gc-chip--ok">✓ ' + esc(T("Google Calendar connected: your day is written to 'My day'", "جوجل كالندر مربوط: يومك بيتكتب في 'My day'")) + "</span>"
      // owner, 2026-12-22: "for Google Calendar I want a button: click and connect". Until the site has its Google
      // keys, the button says the one-time step that is missing instead of hiding.
      : '<button type="button" class="btn btn--primary btn--sm" data-gc-setup>📅 ' + esc(T("Connect Google Calendar", "اربط جوجل كالندر")) + "</button>" +
        (GC.setupOpen ? '<div class="gc-add"><p><b>' + esc(T("One time only: the site needs its Google keys first.", "مرة واحدة بس: الموقع محتاج مفاتيح جوجل الأول.")) + "</b></p><ol>" +
          "<li>" + esc(T("Open console.cloud.google.com → a new project → APIs → turn on Google Calendar API.", "افتح console.cloud.google.com ← مشروع جديد ← APIs ← شغّل Google Calendar API.")) + "</li>" +
          "<li>" + esc(T("OAuth consent screen: External, add your own Gmail as a test user.", "شاشة الموافقة OAuth: External، وضيف إيميلك كـ test user.")) + "</li>" +
          "<li>" + esc(T("Credentials → OAuth client ID → Web application. Redirect URI: https://ahmedtarek.tech/gcal/callback", "Credentials ← OAuth client ID ← Web application. الـ Redirect URI: https://ahmedtarek.tech/gcal/callback")) + "</li>" +
          "<li>" + esc(T("Put the Client ID and Client secret in Vercel as GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, then redeploy. This button then connects in one click.", "حط الـ Client ID والـ Client secret في Vercel باسم GOOGLE_CLIENT_ID و GOOGLE_CLIENT_SECRET، وبعدين انشر تاني. ساعتها الزرار ده بيربط بضغطة.")) + "</li></ol></div>" : "");
    if (GC.connected) return '<div class="gc-bar"><span>' + google + "</span>" + gcPicker() +
      (feeds.length ? '<span>' + esc(T("Added by link:", "متضافة بلينك:")) + " " + chips + "</span>" : "") +
      '<button type="button" class="btn btn--ghost btn--sm" data-gc-now>↻ ' + esc(T("Refresh", "حدّث")) + "</button>" + diag + "</div>";
    return '<div class="gc-bar' + (feeds.length ? "" : " gc-bar--warn") + '"><span>📅 ' + (feeds.length ? esc(T("My calendars:", "الكالندرات:")) + " " + chips
        : esc(T("Add your Google calendars so their events (Preply, meetings…) show here.", "ضيف كالندرات جوجل بتاعتك عشان مواعيدها (Preply، الاجتماعات…) تظهر هنا."))) + "</span>" +
      '<button type="button" class="btn btn--' + (feeds.length ? "ghost" : "primary") + ' btn--sm" data-feed-add>+ ' + esc(T("Add a calendar", "ضيف كالندر")) + "</button>" +
      (feeds.length ? '<button type="button" class="btn btn--ghost btn--sm" data-gc-now>↻ ' + esc(T("Refresh", "حدّث")) + "</button>" : "") + google + diag +
      (GC.addOpen ? '<div class="gc-add"><ol>' +
        "<li>" + esc(T("Open Google Calendar settings:", "افتح إعدادات جوجل كالندر:")) + ' <a href="https://calendar.google.com/calendar/r/settings" target="_blank" rel="noopener">⚙️ ' + esc(T("Settings ↗", "الإعدادات ↗")) + "</a></li>" +
        "<li>" + esc(T("On the left, under “Settings for my calendars”, click the calendar (e.g. Preply Schedule).", "على الشمال، تحت «Settings for my calendars»، دوس على الكالندر (مثلاً Preply Schedule).")) + "</li>" +
        "<li>" + esc(T("Scroll to “Integrate calendar” and copy “Secret address in iCal format” (ends with basic.ics).", "انزل لـ «Integrate calendar» وانسخ «Secret address in iCal format» (آخره basic.ics).")) + "</li>" +
        "<li>" + esc(T("Paste it here:", "الزقه هنا:")) + "</li></ol>" +
        '<div class="gc-add__row"><input type="url" data-feed-url placeholder="https://calendar.google.com/calendar/ical/…/basic.ics" dir="ltr"><input type="text" data-feed-name placeholder="' + esc(T("Name (Preply)", "الاسم (Preply)")) + '">' +
        '<button type="button" class="btn btn--primary btn--sm" data-feed-save>' + esc(T("Add", "ضيف")) + '</button><button type="button" class="btn btn--ghost btn--sm" data-feed-add>' + esc(T("Close", "اقفل")) + "</button></div>" +
        (GC.addErr ? '<p class="gc-add__err">⚠️ ' + esc(GC.addErr) + "</p>" : "") + "</div>" : "") + "</div>";
  }
  function devZone() { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) { return ""; } }
  // the admin's own zone, the way the server picks it (api/_lib/meetings.js adminZone): the saved one, else the detected one
  function zoneOf(st) { if (!st) return ""; if (st.timezone && st.timezone !== "auto") return String(st.timezone); return st.detected_timezone ? String(st.detected_timezone) : ""; }
  // a zone's offset from UTC right now, in minutes ("" when the zone is not known here)
  function zoneOff(z, at) {
    try {
      var d = at || new Date(), p = {}; new Intl.DateTimeFormat("en-US", { timeZone: z, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(d).forEach(function (x) { p[x.type] = x.value; });
      return Math.round((Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute) - Math.floor(d.getTime() / 60000) * 60000) / 60000);
    } catch (e) { return ""; }
  }
  /* "🌐 times in <zone>": only when this device's clock is not the saved admin zone's (same offset = same times) */
  function tzAway() {
    var dz = devZone(); if (!ADMZ || !dz || ADMZ === dz) return "";
    var a = zoneOff(ADMZ), b = zoneOff(dz); return a === "" || b === "" || a === b ? "" : dz;
  }
  function tzTag() {
    var dz = tzAway(); if (!dz) return "";
    return '<span class="day-tag tz-away" data-tz-away title="' + esc(T("Your saved zone (Clients settings) is " + ADMZ + "; this device shows " + dz + ".", "التوقيت المحفوظ (إعدادات العملاء) " + ADMZ + "؛ الجهاز ده بيعرض " + dz + ".")) + '">🌐 ' + esc(T("Times in " + dz.replace(/_/g, " "), "المواعيد بتوقيت " + dz.replace(/_/g, " "))) + "</span>";
  }
  /* the clients for a meeting picker (archived ones out) and the admin's zone, from GET /api/clients; kept 5 min,
     read again on force (the page comes back, a picker opens, after a booking) */
  function loadClients(force) {
    if (LOCAL) return Promise.resolve(CLI || []);
    if (CLI_P) return CLI_P;
    if (!force && CLI && Date.now() - CLI_AT < 5 * 60000) return Promise.resolve(CLI);
    CLI_P = fetch("/api/clients", { cache: "no-store" }).then(function (r) {
      if (r.status === 401 && NOW && NOW.signedOut) NOW.signedOut();
      return r.ok ? r.json() : null;
    }).then(function (d) {
      CLI_P = null;
      if (d && d.settings) ADMZ = zoneOf(d.settings) || ADMZ;
      if (d && Array.isArray(d.clients)) {
        CLI_AT = Date.now();
        CLI = d.clients.filter(function (c) { return c && !c.archived_at; }).map(function (c) {
          var t = c.totals || {}, fr = t.free_h != null ? +t.free_h : t.available != null ? +t.available : null;
          return { id: +c.id, name: String(c.name || ""), free: isFinite(fr) ? fr : null, ahead: isFinite(+t.booked_ahead_h) ? +t.booked_ahead_h : null };
        }).sort(function (a, b) { return a.name.localeCompare(b.name); });
      }
      return { clients: CLI || [], meetings: d && Array.isArray(d.meetings) ? d.meetings : null };
    }).catch(function () { CLI_P = null; return { clients: CLI || [], meetings: null }; });
    return CLI_P;
  }
  function loadMeetings(force) {
    if (LOCAL) return Promise.resolve();
    if (MEET_P) return MEET_P;
    // the last 95 days too (audit G10): a lesson that ended stays on Today, past days and the whole quarter's hours
    var from = iso(dayAt(-95));
    var mp = fetch("/api/sessions?resource=meetings&from=" + from, { cache: "no-store" }).then(function (r) {
      if (r.status === 401 && NOW && NOW.signedOut) NOW.signedOut();
      return r.ok ? r.json() : null;
    }).catch(function () { return null; });
    MEET_P = Promise.all([mp, loadClients(force === true)]).then(function (x) {
      MEET_P = null;
      var got = x[0] && Array.isArray(x[0].meetings) ? x[0].meetings : null, up = x[1] && x[1].meetings;
      // GET /api/clients carries the upcoming ones: they fill in what the first answer lacks (an older server)
      if (got || up) {
        var by = {}, out = [];
        (got || []).concat(up || []).forEach(function (m) { if (m && m.id != null && !by[m.id]) { by[m.id] = 1; out.push(m); } });
        // no answer from the first call: the past ones already here stay
        if (!got) MEET.forEach(function (m) { if (!by[m.id] && new Date(m.starts_at) < new Date()) { by[m.id] = 1; out.push(m); } });
        var was = JSON.stringify(MEET.map(function (m) { return [m.id, m.starts_at, m.duration_min, !!m.logged, !!m.counted]; }));
        MEET = out;
        // the quarter's Clients hours (time.js) follow a lesson recorded or approved meanwhile
        if (W && was !== JSON.stringify(MEET.map(function (m) { return [m.id, m.starts_at, m.duration_min, !!m.logged, !!m.counted]; }))) try { window.dispatchEvent(new CustomEvent("myweek:change")); } catch (e) {}
      }
      if (W) render(); if (nowHost) renderNow();
    });
    return MEET_P;
  }
  /* Book a real client meeting (POST /api/sessions?resource=meetings), the one path for /time and /now:
     o = { client_id, date: "YYYY-MM-DD", time: "HH:MM", dur, topic }, typed on this device's clock. The time is sent
     as the admin's saved zone's wall time (the server keeps the client's own zone itself); client_key makes a
     retried send land once. The server asks first when it overlaps the day (overlap → allow_overlap), when the
     client's hours don't cover it (beyond → beyond_credit), and refuses an archived client (409 archived).
     Resolves true when booked. */
  function bookMeeting(o) {
    var dz = devZone(), z = ADMZ || dz, local = o.date + "T" + o.time;
    if (z && dz && z !== dz) {
      var p = o.date.split("-"), q = o.time.split(":"), at = new Date(+p[0], +p[1] - 1, +p[2], +q[0], +q[1]);
      try {
        var r = {}; new Intl.DateTimeFormat("en-US", { timeZone: z, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(at).forEach(function (x) { r[x.type] = x.value; });
        local = r.year + "-" + r.month + "-" + r.day + "T" + ("0" + (+r.hour % 24)).slice(-2) + ":" + r.minute;
      } catch (e) { z = dz; }
    }
    var body = { client_id: +o.client_id, local: local, timezone: z, duration_min: +o.dur || 60, topic: String(o.topic || "").trim().slice(0, 300), client_key: uid() + uid() + Date.now().toString(36) };
    var tries = 0, send = function () {
      return fetch("/api/sessions?resource=meetings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
        .then(function (r) {
          if (r.status === 401) { if (NOW && NOW.signedOut) NOW.signedOut(); throw new Error("signed out"); }
          return r.json().catch(function () { return {}; }).then(function (d) { return { ok: r.ok, s: r.status, d: d || {} }; });
        })
        .then(function (x) {
          if (x.ok) return true;
          // the same client_key is still being saved (a send that timed out here): ask again in a moment, it answers with that booking
          if (x.s === 409 && x.d.pending && tries++ < 6) return new Promise(function (r) { setTimeout(r, 1500); }).then(send);
          if (x.s === 409 && x.d.archived) { window.alert(T("This client is archived, so no new meetings can be booked for them. Bring them back from the Clients page first.", "العميل ده متأرشف، فمينفعش تحجزله مواعيد جديدة. رجّعه الأول من صفحة العملاء.")); loadClients(true).then(function () { if (W) render(); if (nowHost) renderNow(); }); return false; }
          if (x.s === 409 && x.d.overlap && !body.allow_overlap) { if (!window.confirm((x.d.error || T("This overlaps your schedule.", "ده متداخل مع جدولك.")) + "\n\n" + T("Book anyway?", "تحجز برضه؟"))) return false; body.allow_overlap = true; return send(); }
          if (x.s === 409 && x.d.beyond && !body.beyond_credit) { if (!window.confirm(T(x.d.error || "The client's hours don't cover this session. Book it anyway?", "ساعات العميل مش مغطية الجلسة دي. لو حجزت، هتظهر \"مش مدفوعة\" لحد ما يشتري. تحجز برضه؟"))) return false; body.beyond_credit = true; return send(); }
          window.alert(x.d.error || T("The meeting was not added.", "الميعاد ما اتضافش.")); return false;
        });
    };
    return send().then(function (ok) {
      if (ok) { loadMeetings(true); setTimeout(gcSync, 1500); }
      return ok;
    });
  }
  /* ✅ Lessons waiting for a yes before they count in the goals (owner, 2026-12-21): GET /api/ideas?suggest=list&kind=hours.
     /time only (never /now). A small card, not a blocking dialog: Yes / No for one, Yes to all / No to all for several,
     ✕ hides it for this visit (it comes back next time while they still wait). A decision reloads the meetings, so
     Today, the day % and the quarter's Clients hours move with it. */
  var HA = { list: [], shut: false, busy: false, el: null };
  function hoursAsk() {
    if (LOCAL || document.getElementById("nowCard")) return;
    fetch("/api/ideas?suggest=list&kind=hours", { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      HA.list = d && Array.isArray(d.suggestions) ? d.suggestions.filter(function (x) { return x && x.kind === "goal_hours"; }) : [];
      hoursAskDraw();
    }).catch(function () {});
  }
  function haLine(x) {
    var p = x.payload || {}, h = +p.hours || 0, dd = p.date ? new Date(String(p.date).slice(0, 10) + "T12:00:00") : null;
    var day = dd && !isNaN(dd) ? T(DAY[dd.getDay()].en.slice(0, 3), DAY[dd.getDay()].ar) + " " + dd.getDate() : "";
    return { who: String(p.client || p.client_name || T("a client", "عميل")), what: (day ? day + " " : "") + fmtH(h) + T(" h", " س") };
  }
  function hoursAskDraw() {
    if (HA.el) { HA.el.remove(); HA.el = null; }
    if (HA.shut || !HA.list.length) return;
    var L = HA.list, one = L.length === 1, a = haLine(L[0]), el = document.createElement("div");
    el.className = "rem-toast ha-ask"; el.setAttribute("role", "region"); el.setAttribute("aria-live", "polite");
    el.setAttribute("aria-label", T("Lessons to count in your goals", "حصص تتحسب في أهدافك"));
    el.setAttribute("dir", document.documentElement.getAttribute("dir") || (I18N_AR() ? "rtl" : "ltr"));
    el.style.cssText = "flex-wrap:wrap;max-width:min(94vw,460px)";
    var q = one ? T("Count " + a.who + "'s lesson (" + a.what + ") in your Clients hours?", "تحسب حصة " + a.who + " (" + a.what + ") في ساعات العملاء بتاعتك؟")
      : T("Count these " + L.length + " lessons in your Clients hours?", "تحسب الـ" + L.length + " حصص دول في ساعات العملاء بتاعتك؟");
    var b = function (attr, txt, cls) { return '<button type="button" class="btn btn--' + cls + ' btn--sm" ' + attr + (HA.busy ? " disabled" : "") + ">" + esc(txt) + "</button>"; };
    el.innerHTML = '<b style="flex:1 1 220px">✅ ' + esc(q) + (one ? "" : '<small style="display:block;font-weight:600;opacity:.8;margin-top:4px">' + L.slice(0, 6).map(function (x) { var l = haLine(x); return esc(l.who + " · " + l.what); }).join("<br>") + (L.length > 6 ? "<br>+" + (L.length - 6) : "") + "</small>") + "</b>" +
      "<span>" + (one ? b('data-ha="1"', T("Yes", "أيوه"), "primary") + b('data-ha="0"', T("No", "لأ"), "ghost")
        : b('data-ha-all="1"', T("Yes to all", "أيوه للكل"), "primary") + b('data-ha-all="0"', T("No to all", "لأ للكل"), "ghost")) +
      '<button type="button" class="btn btn--ghost btn--sm" data-ha-x aria-label="' + esc(T("Later", "بعدين")) + '" title="' + esc(T("Later (asks again next visit)", "بعدين (هسألك تاني الزيارة الجاية)")) + '">✕</button></span>';
    el.addEventListener("click", function (e) {
      if (e.target.closest("[data-ha-x]")) { HA.shut = true; return hoursAskDraw(); }
      var o = e.target.closest("[data-ha]"), all = e.target.closest("[data-ha-all]"); if ((!o && !all) || HA.busy) return;
      var yes = (o || all).getAttribute(o ? "data-ha" : "data-ha-all") === "1";
      HA.busy = true; hoursAskDraw();
      fetch(all ? "/api/ideas?suggest=decide_all" : "/api/ideas?suggest=decide", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(all ? { kind: "hours", ok: yes } : { id: L[0].id, ok: yes }) })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { return { ok: r.ok, d: d || {} }; }); })
        .then(function (x) {
          HA.busy = false;
          if (!x.ok || x.d.ok === false) window.alert(x.d.error || T("Not saved. Try again.", "ما اتحفظش. جرّب تاني."));
          else note(yes ? T("Counted in your goals ✓", "اتحسبت في أهدافك ✓") : T("Not counted", "مش هتتحسب"));
          hoursAsk(); loadMeetings(true);
        }).catch(function () { HA.busy = false; hoursAskDraw(); window.alert(T("No connection", "مفيش نت")); });
    });
    document.body.appendChild(el); HA.el = el;
  }
  function fmtH(n) { n = Math.round(n * 10) / 10; return (n % 1 ? n.toFixed(1) : String(n)); }
  // "Sara · 3 h free" for a picker (archived ones are already out)
  function cliLabel(c) {
    if (c.free == null) return c.name;
    return c.name + " · " + (c.free > 0 ? T(fmtH(c.free) + " h free", fmtH(c.free) + " س فاضية") : c.free < 0 ? T(fmtH(-c.free) + " h unpaid", fmtH(-c.free) + " س مش مدفوعة") : T("no hours left", "مفيش ساعات"));
  }
  // a Google / iCal event that is one of our own meetings (the feed of client meetings, or a client's lesson calendar)
  function ownEvent(e, list) {
    var mm = /^(?:meeting|lesson)-(\d+)@/.exec(String(e.id || "")), t0 = new Date(e.start).getTime(), ttl = String(e.title || "").toLowerCase();
    return list.some(function (m) {
      if (mm && String(m.id) === mm[1]) return true;
      if (new Date(m.starts_at).getTime() !== t0) return false;
      var nm = String(m.client_name || "").toLowerCase().trim(), first = nm.split(/\s+/)[0];
      return !!nm && (ttl.indexOf(nm) > -1 || (first.length > 2 && ttl.indexOf(first) > -1));
    });
  }
  /* The meetings of one date (YYYY-MM-DD): client meetings (api), the ones added here by hand, accepted Google
     events (not ours again: audit G4). rowsFn gives that day's blocks, for the prep slot check. */
  function meetsOn(date, rowsFn) {
    var out = [], rws = null, nowMs = Date.now();
    /* (2026-12-21) a 15-min "📝 Prep" right before each meeting's real start, unless a block of the day already sits
       in that slot (then no prep, and that block is no clash for it) */
    var prep = function (st, o) {
      if (st - PREP < 0) return 0;
      rws = rws || rowsFn().filter(function (y) { return y.from && y.to && !y._z; });
      if (rws.some(function (y) { return mins(y.from) < st && mins(y.to) > st - PREP; })) return 0;
      o.from = st - PREP; o.to = st; out.push(o); return PREP;
    };
    var add = function (start, dur, who, topic, id, mine, more) {
      dur = +dur || 60;
      var f0 = start, t0 = Math.min(1440, start + dur), lbl = more && more.other ? ["Meeting: " + who, "ميعاد: " + who] : ["Client: " + who, "عميل: " + who];
      var pp = { kind: "prep", en: "Prep: " + who, ar: "تحضير: " + who, sub: [topic || "", topic || ""], id: id, mine: mine };
      if (more) for (var k0 in more) pp[k0] = more[k0];
      var pl = prep(f0, pp);
      var o = { kind: "meet", prep: pl, from: f0, to: t0, en: lbl[0], ar: lbl[1], sub: [ap(start) + " · " + dur + " min" + (topic ? " · " + topic : ""), ap(start) + " · " + dur + " دقيقة" + (topic ? " · " + topic : "")], id: id, mine: mine };
      if (more) for (var k in more) o[k] = more[k];
      out.push(o);
    };
    var mine = [];
    MEET.forEach(function (m) {
      var s = new Date(m.starts_at); if (isNaN(s) || iso(s) !== date) return;
      mine.push(m);
      var dur = +m.duration_min || 60;
      add(s.getHours() * 60 + s.getMinutes(), dur, m.client_name || T("client", "عميل"), m.topic, "api" + m.id, false,
        { api: m.id, client_id: m.client_id, logged: !!m.logged, counted: !!m.counted, lh: m.logged_hours != null ? +m.logged_hours : null, ended: s.getTime() + dur * 60000 <= nowMs, link: /^https:\/\//.test(m.link || "") ? m.link : "" });
    });
    (W.meetings || []).forEach(function (m) { if (m.date === date) add(mins(m.from), m.dur, m.client, m.topic, m.id, true, m.other ? { other: true } : null); });
    // from Google Calendar: meetings and interviews accepted from email (not all-day ones, not our own meetings again)
    GEV.forEach(function (e) {
      if (e.allDay || !e.start) return;
      var s0 = new Date(e.start), s1 = e.end ? new Date(e.end) : null; if (isNaN(s0) || iso(s0) !== date) return;
      if (mine.length && ownEvent(e, mine)) return;
      var st = s0.getHours() * 60 + s0.getMinutes(), dur = s1 && !isNaN(s1) ? Math.max(15, Math.round((s1 - s0) / 60000)) : 60;
      var job = /interview|hiring|recruit|screen|مقابلة|انترفيو/i.test(e.title), cat = job ? "job" : "client";
      var f0 = st, t0 = Math.min(1440, st + dur), lbl = (job ? "🎯 " : "📅 ") + e.title;
      var pl = prep(f0, { kind: "prep", cat: cat, en: "Prep: " + e.title, ar: "تحضير: " + e.title, sub: ["", ""], id: "g" + e.id });
      out.push({ kind: "meet", prep: pl, cat: cat, from: f0, to: t0, en: lbl, ar: lbl, sub: [ap(st) + " · " + dur + " min · " + (e.calendar || "Google"), ap(st) + " · " + dur + " دقيقة · " + (e.calendar || "Google")], id: "g" + e.id, link: /^https:\/\//.test(e.link || "") ? e.link : "" });
    });
    return out;
  }
  function meetings(dow) { return meetsOn(iso(dateOf(dow)), function () { return rowsOf(dow); }); }

  /* Pomodoro, 25 minutes on and 5 off, counted from the block's start, with prayer
     minutes taken out: the clock stops while you pray. */
  function pomo(x, P, nowM) {
    var a = mins(x.from), b = mins(x.to); if (!(b > a)) return null;
    var free = function (t0, t1) { var n = t1 - t0; P.forEach(function (p) { n -= Math.max(0, Math.min(t1, p.to) - Math.max(t0, p.from)); }); return Math.max(0, n); };
    var total = free(a, b), cycles = Math.max(1, Math.round(total / 30));
    var r = { cycles: cycles, pauses: P.filter(function (p) { return p.from < b && p.to > a; }) };
    if (nowM < a || nowM >= b) return r;
    var inPray = P.filter(function (p) { return nowM >= p.from && nowM < p.to; })[0];
    if (inPray) { r.pray = inPray; return r; }
    var done = free(a, nowM), c = Math.floor(done / 30), inC = done % 30;
    r.cycle = Math.min(cycles, c + 1); r.focus = inC < 25; r.left = r.focus ? 25 - inC : 30 - inC;
    return r;
  }
  function beep(n) {
    try {
      var A = window.AudioContext || window.webkitAudioContext; if (!A) return;
      var ac = beep.ac || (beep.ac = new A());
      for (var i = 0; i < (n || 1); i++) {
        var o = ac.createOscillator(), g = ac.createGain(), t0 = ac.currentTime + i * 0.35;
        o.frequency.value = 660 + i * 220; g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.25, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.3);
        o.connect(g); g.connect(ac.destination); o.start(t0); o.stop(t0 + 0.32);
      }
    } catch (e) {}
  }

  // each row keeps the same texture for life: it is picked from the row's id, not its position
  function tex(id) { var n = 0; for (var i = 0; i < id.length; i++) n = (n * 31 + id.charCodeAt(i)) % 997; return n % 6; }

  /* ---------- job applications: a monthly target turned into a number for today ---------- */
  function ymd(d) { return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
  /* (2026-12-21) working days = every day but the current quarter's weekend (GET /api/quarters, its
     `weekend`; Fri + Sat when it has none), the same days off as the Quarter tab. The month's number is
     what can still be done: what is done + the working days left (today too) × the daily number. */
  var QWK = null;
  function qWeekend() { return Array.isArray(QWK) ? QWK : [5, 6]; }
  function loadQWeekend() {
    fetch("/api/quarters", { cache: "no-store", credentials: "same-origin" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      var t = iso(new Date()), q = d && (d.quarters || []).filter(function (x) { return String(x.start_date).slice(0, 10) <= t && String(x.end_date).slice(0, 10) >= t; })[0];
      var wk = q && Array.isArray(q.weekend) ? q.weekend.map(Number) : null;
      if (JSON.stringify(wk) !== JSON.stringify(QWK)) { QWK = wk; if (W) render(); }
    }).catch(function () {});
  }
  function jobs() {
    if (!W.jobs || typeof W.jobs !== "object") W.jobs = { daily: 5, log: {} };
    if (!W.jobs.log) W.jobs.log = {};
    var now = new Date(), key = ymd(now), month = key.slice(0, 7), daily = +W.jobs.daily || 5, wk = qWeekend();
    var done = 0, today = +W.jobs.log[key] || 0;
    for (var k in W.jobs.log) if (k.slice(0, 7) === month) done += +W.jobs.log[k] || 0;
    var d = new Date(now.getFullYear(), now.getMonth(), now.getDate()), left = 0;
    for (var x = new Date(d); x.getMonth() === d.getMonth(); x.setDate(x.getDate() + 1)) if (wk.indexOf(x.getDay()) < 0) left++;
    var rest = wk.indexOf(now.getDay()) > -1, quota = rest ? 0 : daily;
    // today's own number counts against today's slot: the rest of the month is (working days left − today) × daily
    var reach = Math.max(done, (done - today) + Math.max(today, quota ? daily : 0) + Math.max(0, left - (rest ? 0 : 1)) * daily), more = Math.max(0, reach - done);
    return { key: key, daily: daily, target: reach, done: done, today: today, quota: quota, left: left, rest: rest, more: more, wk: wk };
  }
  function jobsCard() {
    var j = jobs(), pct = j.target ? Math.min(100, Math.round(j.done / j.target * 100)) : 0, ok = !j.rest && j.today >= j.quota;
    var wkN = j.wk.map(function (n) { return T(DAY[n].en, DAY[n].ar); }).join(T(" + ", " و"));
    return '<div class="week-jobs' + (ok ? " is-done" : "") + '">' +
      '<div class="week-jobs__top"><b>🎯 ' + esc(T("Job applications", "التقديم على الوظائف")) + '</b>' +
        '<button type="button" class="week-jobs__target" data-jobs-target title="' + esc(T("Change the daily number", "غيّر رقم اليوم")) + '">' + j.daily + " " + esc(T("a day", "في اليوم")) + " ✎</button></div>" +
      '<div class="week-jobs__nums">' +
        '<div><small>' + esc(T("Today's number", "رقم النهارده")) + "</small><strong>" + j.quota + "</strong><em>" + esc(j.rest ? T("Weekend: rest", "إجازة: راحة") : T("every working day", "كل يوم شغل")) + "</em></div>" +
        '<div><small>' + esc(T("Done today", "اتعمل النهارده")) + "</small><strong>" + j.today + '</strong></div>' +
        '<div><small>' + esc(T("This month", "الشهر ده")) + "</small><strong>" + j.done + '<i> / ' + j.target + "</i></strong><em>" + esc(T(j.more + " left · " + j.left + " working days", "فاضل " + j.more + " · " + j.left + " يوم شغل")) + "</em></div>" +
        // the −/+1/+5 buttons: their own item, under Done today (a row of their own on a phone, tide.css)
        '<span class="week-jobs__btns"><button type="button" data-jobs="-1" aria-label="' + esc(T("One less", "واحد أقل")) + '">−</button><button type="button" data-jobs="1">+1</button><button type="button" data-jobs="5">+5</button></span>' +
      "</div>" +
      '<div class="week-jobs__bar"><i style="width:' + pct + '%"></i></div>' +
      '<p class="muted week-jobs__note">' + esc(T(j.daily + " a day on working days (weekend: " + wkN + "). " + j.left + " working days left this month × " + j.daily + " = " + j.more + " more to go. Five good ones beat fifty rushed ones.",
        j.daily + " في اليوم في أيام الشغل (الإجازة: " + wkN + "). فاضل " + j.left + " يوم شغل في الشهر × " + j.daily + " = " + j.more + " كمان. خمسة متعوب عليهم أحسن من خمسين على السريع.")) + "</p></div>";
  }

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  // morning and free time are shared by every day; the work part belongs to the chosen day
  /* The weekend: the free day is Sunday in the UAE and Friday in Egypt. "auto" follows
     where you are (the place the Time page found); Friday or Sunday can be picked by
     hand. The week is written with Sunday as the free day and Friday as the build
     day; with a Friday weekend the two simply swap (prayers stay on the real day,
     so Jumu'ah is always Friday). */
  function offDay() {
    var w = W && W.weekend;
    if (w === "fri") return 5; if (w === "sun") return 0;
    return (place().cc || "AE") === "EG" ? 5 : 0;
  }
  // the night before the day off is the late one (owner, 2026-11-27): it follows the weekend switch
  function isEve(d) { return (d + 1) % 7 === offDay(); }
  // is this shared row on that day: its template days, and "eve" rows only on that night ("noeve" never on it)
  /* owner, 2026-12-22: "sport: 3 days gym and 1 day sport, sport at night that day" (the day off, earlier: "1 day
     sport, that is the weekend"); "no sport today: no block, keep it empty". Gym: Sun, Mon, Wed (Sat when Sunday is
     the day off); sport: the day off, after Isha. */
  function lifeTag(rows, dow) {
    return (rows || []).filter(function (x) {
      var c = x.cat || "", en = x.en || "";
      if (c === "rest" && /rest morning/i.test(en)) return false;
      // owner, 2026-12-22: "remove getting ready"; no commute rows (the essentials table has none)
      if (!x.text && /shower|drive|get ready|getting ready/i.test(en) && (c === "life" || catOf(x) === "life")) return false;
      if (c === "fitness" && /sport|padel|football|swim/i.test(en)) {
        if (dow != null && dow !== offDay()) return false;
        x.life = "sport"; x.sec = "f"; x.anc = { after: "isha", len: 90 };
        x.en = "⚽ Sport: padel, football or swimming (1 h 30)"; x.ar = "⚽ رياضة: بادل أو كورة أو سباحة (ساعة ونص)";
      } else if (c === "fitness" && /gym/i.test(en)) {
        if (dow != null && gymDays().indexOf(dow) < 0) return false;
        x.life = "gym"; x.anc = { after: "fajr", len: 90 };   // right after Fajr (the prayer is 30 min now)
      } else if (c === "food" && /breakfast|lunch|dinner/i.test(en)) { x.life = "meal";
      } else if (/^(wife|family|friends)$/.test(c) && (x.sec === "f" || mins(x.from || "00:00") >= 1020)) x.anc = { free: 1 };
      return true;
    });
  }
  // three meals of 30 min (owner, 2026-12-22): breakfast and lunch are in the week; dinner comes right after Maghrib
  function addDinner(rows) {
    if (rows.some(function (x) { return x.cat === "food" && /dinner/i.test(x.en || ""); })) return rows;
    var o = it("18:00", "18:30", "🍲 Dinner (30 min)", "🍲 عشا (30 دقيقة)", { cat: "food", sec: "f", life: "meal", anc: { after: "maghrib", len: 30 } });
    return rows.concat([o]);
  }
  function lifeWeek(w) {
    if (!w) return;
    var one = function (rows, k) { var a = rows.filter(function (x) { return x.life === k; }); return a.length > 1 ? rows.filter(function (x) { return x.life !== k || x === a[0]; }) : rows; };
    if (Array.isArray(w.myday)) w.myday = addDinner(one(one(lifeTag(w.myday), "sport"), "gym"));
    Object.keys(w.days || {}).forEach(function (k) { if (Array.isArray(w.days[k])) w.days[k] = lifeTag(w.days[k]); });
  }
  function lifeFix() {
    var one = function (rows, k) { var a = rows.filter(function (x) { return x.life === k; }); return a.length > 1 ? rows.filter(function (x) { return x.life !== k || x === a[0]; }) : rows; };
    lifeWeek(W); Object.keys(W.modes || {}).forEach(function (m) { lifeWeek(W.modes[m]); });
    var tk = iso(new Date());
    Object.keys(W.dates || {}).forEach(function (k) { var o = W.dates[k]; if (k >= tk && o) {
      var dw = new Date(k + "T12:00:00").getDay();
      if (Array.isArray(o.myday)) o.myday = addDinner(lifeTag(o.myday, dw));
      if (Array.isArray(o.work)) o.work = lifeTag(o.work, dw);
    } });
  }
  function gymDays() { var o = offDay(); return [0, 1, 3].map(function (d) { return d === o ? 6 : d; }); }
  function onDay(x, d) {
    if (x.life === "gym") return gymDays().indexOf(d) > -1;
    if (x.life === "sport") return d === offDay();
    return (!x.on || x.on.indexOf(tpl(d)) > -1) && (!x.eve || isEve(d)) && (!x.noeve || !isEve(d)); }
  /** the weekday a date follows: its own, unless that day was set to run another one (W.dates[date].as) */
  function asOf(dt) { var o = W && W.dates && W.dates[iso(dt)]; return o && o.as != null ? o.as : tpl(dt.getDay()); }
  function tpl(d) { if (offDay() === 5) { if (d === 5) return 0; if (d === 0) return 5; } return d; }
  /* Two views of one card (owner, 2026-11-24: "today is the day I am in from this week, but I can
     add, remove, rearrange, change times"). In the Today tab ("today"), the card shows today from
     the week, and the first change makes today's own copy (W.dates[date]: myday + work + done), so
     the week itself is never touched. In the My week tab ("week") the card edits the week. */
  var mode = "week", viewOff = 0;   // in the Today tab: 0 = today, 1 = tomorrow
  function viewDow() { return (((todayDow() + viewOff) % 7) + 7) % 7; }
  function todayKey() { return iso(dayAt(viewOff)); }
  function curOv() { return mode === "today" ? ownDay(todayKey()) : null; }
  /* (2027-01-01) a day's ticks alone (done / miss) no longer copy the day: W.dates[k] = { done } follows the week,
     so a later change in My week still reaches it. Only a real change to the day's rows makes its own copy (myday + work). */
  function ownDay(k) { var o = W && W.dates && W.dates[k]; return o && Array.isArray(o.myday) ? o : null; }
  function tickDay(k) { if (!W.dates) W.dates = {}; if (!W.dates[k]) W.dates[k] = { done: {} }; if (!W.dates[k].done) W.dates[k].done = {}; return W.dates[k]; }
  function fillDay(k, dow) {
    if (!W.dates) W.dates = {};
    var o = W.dates[k] || (W.dates[k] = { done: {} });
    if (!Array.isArray(o.myday)) {
      var copy = function (x) { var c = JSON.parse(JSON.stringify(x)); delete c.on; delete c.eve; delete c.noeve; return c; };
      o.myday = W.myday.filter(function (x) { return onDay(x, dow); }).map(copy); o.work = (W.days[tpl(dow)] || []).map(copy); if (!o.done) o.done = {};
    }
    return o;
  }
  function ensureOv() {
    if (mode !== "today") return null;
    if (!W.dates) W.dates = {};
    var k = todayKey();
    if (!ownDay(k)) {
      fillDay(k, viewDow());
      // keep two weeks of days
      var cut = iso(dayAt(-120)); Object.keys(W.dates).forEach(function (d) { if (d < cut) delete W.dates[d]; });
    }
    return W.dates[k];
  }
  function mdRows() { var o = curOv(); return o ? o.myday : W.myday; }
  function setMd(a) { var o = curOv(); if (o) o.myday = a; else W.myday = a; }
  function work() { var o = curOv(); if (o) return o.work; var k = tpl(sel); if (!W.days[k]) W.days[k] = []; return W.days[k]; }
  function setWork(a) { var o = curOv(); if (o) o.work = a; else W.days[tpl(sel)] = a; }
  function find(id) { return mdRows().concat(work()).filter(function (x) { return x.id === id; })[0]; }
  function drop1(id) { setMd(mdRows().filter(function (x) { return x.id !== id; })); setWork(work().filter(function (x) { return x.id !== id; })); }
  /* My week on today's square ticks the real day too (owner, 2026-12-15: "every task, done today") */
  function weekToday() { return mode !== "today" && W && iso(dateOf(sel)) === iso(new Date()); }
  /* the owner's switches (2026-12-21), kept with the week: isha = warn about work after Isha (off: his plan
     works after Isha); auto = an ended block counts as done unless he marks it missed (on) */
  function opt(k) { var o = W && W.opts; return k === "auto" ? !(o && o.auto === false) : !!(o && o[k]); }
  function setOpt(k, v) { if (!W.opts) W.opts = {}; W.opts[k] = v; save(); }
  function canTick() { return mode === "today" ? viewOff <= 0 : weekToday(); }
  // a block's tick on the day on screen: "done" (ticked), "auto" (ended, counts as done), "miss" (✗), "" (open)
  function tickState(id, end) {
    var key = mode === "today" ? todayKey() : iso(new Date()), o = (mode === "today" || weekToday()) && W.dates ? W.dates[key] || null : null;
    if (o && o.done && o.done[id]) return "done";
    if (o && o.miss && o.miss[id]) return "miss";
    var tk = iso(new Date()), nowM = new Date().getHours() * 60 + new Date().getMinutes();
    return opt("auto") && end != null && !before(key) && (key < tk || (key === tk && end <= nowM)) ? "auto" : "";
  }
  function tickBtn(id, end, label) {
    var st = tickState(id, end), on = st === "done" || st === "auto";
    var tip = st === "auto" ? T("Counted as done (it ended). Tap: mark missed", "محسوب خلص (وقته خلص). دوس: فاتني") : st === "miss" ? T("Missed. Tap: done", "فاتني. دوس: خلصت") : st === "done" ? T("Done. Tap: undo", "خلصت. دوس: رجّعه") : label;
    return '<button type="button" class="iconbtn day-tick' + (on ? " is-on" : "") + (st === "auto" ? " is-auto" : "") + (st === "miss" ? " is-miss" : "") + '" data-done="' + esc(id) + '" data-end="' + (end != null ? end : "") + '" aria-pressed="' + on + '" title="' + esc(tip) + '" aria-label="' + esc(tip) + '">' + (st === "miss" ? "✗" : on ? "✓" : "○") + "</button>";
  }
  function isDone(id) { var o = mode === "today" ? W.dates && W.dates[todayKey()] : weekToday() && W.dates ? W.dates[iso(new Date())] : null; return !!(o && o.done && o.done[id]); }

  /* ---------- storage ---------- */
  function adopt(d) {
    doc = d && typeof d === "object" && !Array.isArray(d) ? d : {};
    BASE = doc.week && doc.week.days ? clone(doc.week) : null;   // the server's copy, before anything below changes it
    /* No default week (the server could not be reached for it): keep the saved week as it is, run no
       rebuild, and save nothing on our own. With no saved week either, an empty one that the next load
       rebuilds (v 0) from the defaults. */
    if (!DEF) {
      if (doc.week && doc.week.days) W = doc.week;
      else W = { v: 0, fresh1221: true, jobs: { daily: 5, log: {} }, meetings: [], myday: [], days: {} };
      if (!Array.isArray(W.myday)) W.myday = [];
      applyLbl();
      return;
    }
    // a first visit saves the new week straight away, so its rows keep the same ids
    if (doc.week && doc.week.days) W = doc.week; else { W = seed(); moved = true; }
    /* (owner, 2026-12-15) a clean start from Mon 21 Dec: everything the week card saved (week, modes, ticks, job log,
       meetings, reminders, board) goes, once. The old week is kept whole in doc.weekBackup20261215 first. */
    if (!W.fresh1221) {
      if (doc.week && doc.week.days && !doc.weekBackup20261215) doc.weekBackup20261215 = JSON.parse(JSON.stringify(doc.week));
      W = seed(); W.fresh1221 = true; moved = true;
    }
    /* v35 → v36 (2026-12-21): no rebuild. Only the blocks that are still exactly the default (same name,
       times, category and part, no own text) get the new prayer anchor; every block he changed stays as it is.
       The same for today's and later days' own copies. */
    if (W.v === 35 && WEEK_V === 36) {
      var dk = function (x) { return [x.en, x.from, x.to, x.cat || "", x.sec || ""].join("|"); }, defA = {};
      ["part", "full", "biz"].forEach(function (m) { var s0 = DEF.modes[m]; if (!s0) return;
        (s0.myday || []).concat.apply(s0.myday || [], Object.keys(s0.days || {}).map(function (k) { return s0.days[k] || []; })).forEach(function (x) { if (x.anc) defA[dk(x)] = x.anc; });
      });
      var mig = function (rows) { (rows || []).forEach(function (x) { var a = defA[dk(x)]; if (a && !x.anc && (x.text == null || x.text === x.en)) x.anc = JSON.parse(JSON.stringify(a)); }); };
      var migWeek = function (wk) { if (!wk) return; mig(wk.myday); Object.keys(wk.days || {}).forEach(function (k) { mig(wk.days[k]); }); };
      migWeek(W); Object.keys(W.modes || {}).forEach(function (m) { migWeek(W.modes[m]); });
      var tk0 = iso(new Date()); Object.keys(W.dates || {}).forEach(function (k) { if (k >= tk0 && W.dates[k]) { mig(W.dates[k].myday); mig(W.dates[k].work); } });
      W.v = WEEK_V; moved = true;
    }
    // an older week is replaced by the new one; the job log is kept, and so is the old week (prev)
    if (W.v !== WEEK_V) {
      var fresh = seed();
      if (W.jobs) fresh.jobs = W.jobs;
      if (Array.isArray(W.meetings)) fresh.meetings = W.meetings;
      if (W.weekend) fresh.weekend = W.weekend;
      if (W.modes) fresh.modes = W.modes;
      if (W.fresh1221) fresh.fresh1221 = true;
      // (2027-01-01 audit) his settings survive a rebuild too: lengths, switches, the mode he is in, his cards
      ["essSet", "opts", "cardOv", "wzPlan", "masaa1", "fix0101"].forEach(function (f) { if (W[f] != null) fresh[f] = W[f]; });
      if (W.mode && W.mode !== "part" && W.modes && W.modes.part) { fresh.modes = Object.assign({}, W.modes); fresh.modes[W.mode] = { days: W.days, myday: W.myday, lbl: W.lbl }; }
      // past days keep what happened; today and later follow the new week (prayer ticks kept)
      if (W.dates) { var tk = iso(new Date()); fresh.dates = {}; Object.keys(W.dates).forEach(function (k) {
        if (k < tk) fresh.dates[k] = W.dates[k];
        else { var dn = (W.dates[k] && W.dates[k].done) || {}, keep = {}; Object.keys(dn).forEach(function (id) { if (/^pray:/.test(id)) keep[id] = dn[id]; }); if (Object.keys(keep).length) fresh.pendDone = Object.assign(fresh.pendDone || {}, k === tk ? keep : {}); }
      }); }
      if (W.days && W.v) fresh.prev = { v: W.v, days: W.days };
      W = fresh; moved = true;
    }
    if (!Array.isArray(W.myday)) { W.myday = seed().myday; moved = true; }
    if (!W.fix0101) { /* (2027-01-01 audit) once, only rows still as they came from the default week:
      the morning azkar lost its old 06:15 cap (it hid the azkar every winter day); the wake-up is "life", not prayer;
      the first office block ends before Dhuhr (or Jumu'ah) instead of a fixed time */
      var fx = function (rows) { (rows || []).forEach(function (x) {
        if (!x) return; var a = x.anc, en = x.en || "";
        if (a && a.after === "fajr" && a.to === "06:15" && AZ_RE.test(en + " " + (x.ar || ""))) delete a.to;
        if (!x.cat && x.top == null && /^⏰ Wake up/.test(en)) x.cat = "life";
        if (!a && x.from === "10:00" && /^(12:25|12:40)$/.test(x.to || "") && /^🏢 Part-time job: the urgent things first/.test(en) && (x.text == null || x.text === en)) x.anc = { from: "10:00", before: "dhuhr" };
      }); };
      var fxW = function (wk) { if (!wk) return; fx(wk.myday); Object.keys(wk.days || {}).forEach(function (k) { fx(wk.days[k]); }); };
      fxW(W); Object.keys(W.modes || {}).forEach(function (m) { fxW(W.modes[m]); });
      var tf0 = iso(new Date()); Object.keys(W.dates || {}).forEach(function (k) { if (k >= tf0 && W.dates[k]) { fx(W.dates[k].myday); fx(W.dates[k].work); } });
      W.fix0101 = 1; moved = true;
    }
    if (!W.masaa1) { // 📿 once (2027-01-01): the evening azkar after Asr, only where there is none; nothing else changes
      var hasZ = function (rows) { return (rows || []).some(function (x) { return x && (x.zk === "masaa" || MASAA_RE.test((x.en || "") + " " + (x.ar || "") + " " + (x.text || ""))); }); };
      var addZ = function (rows, dated) { if (!Array.isArray(rows) || hasZ(rows)) return; var z = masaaRow(); if (dated) delete z.on; rows.push(z); };
      addZ(W.myday); Object.keys(W.modes || {}).forEach(function (m) { if (W.modes[m]) addZ(W.modes[m].myday); });
      var tz0 = iso(new Date()); Object.keys(W.dates || {}).forEach(function (k) { if (k >= tz0 && W.dates[k]) addZ(W.dates[k].myday, true); });
      W.masaa1 = 1; moved = true;
    }
    if (!W.life1222e) { lifeFix(); W.life1222 = W.life1222b = W.life1222c = W.life1222d = W.life1222e = 1; moved = true; }
    applyLbl();
    if (W.pendDone) { // today's prayer ticks carried into the new week
      var pk = iso(new Date()), pw = tpl(new Date().getDay()), cp = function (x) { var o = JSON.parse(JSON.stringify(x)); delete o.on; delete o.eve; delete o.noeve; return o; };
      W.dates = W.dates || {};
      W.dates[pk] = { done: W.pendDone }; void pw; void cp;
      delete W.pendDone; moved = true;
    }
    /* (owner, 2026-12-04: "the exception: tomorrow has to be next Monday") Saturday 5 Dec 2026 runs
       Monday's schedule (Script · Shoot), this one day only; the plan day comes back next Saturday.
       It undoes the first try (x1207: no work Fri–Sun, Monday as a plan day). Applied once, as the
       day's own copy (`as` = the weekday it follows), so "Take this day from the week again" undoes it. */
    // re-checked on every load: a tab opened before this change can save the old week back over it
    {
      W.dates = W.dates || {};
      var cp2 = function (x) { var o = JSON.parse(JSON.stringify(x)); delete o.on; delete o.eve; delete o.noeve; return o; };
      var md2 = function (dow) { return W.myday.filter(function (x) { return onDay(x, dow); }).map(cp2); };
      var wk2 = function (dow) { return (W.days[tpl(dow)] || []).map(cp2); };
      var none = function (o) { return !o.done || !Object.keys(o.done).length; };
      if (W.x1207) {
        ["2026-12-04", "2026-12-06"].forEach(function (k) {
          var o = W.dates[k]; if (!o || (o.work && o.work.length)) return;
          if (none(o)) delete W.dates[k]; else o.work = wk2(new Date(k + "T12:00:00").getDay());
        });
        var m7 = W.dates["2026-12-07"];
        if (m7 && (m7.work || []).some(function (x) { return /Plan the week/.test(x.en || ""); })) { if (none(m7)) delete W.dates["2026-12-07"]; else m7.work = wk2(1); }
        delete W.x1207; moved = true;
      }
      // Sat 5 Dec: the plan-the-week blocks only (Saturday's own), nothing else; the full plan starts Mon 7 Dec
      var s5 = W.dates["2026-12-05"];
      // (owner, 2026-12-04, last word) no: Sat and Sun have no plan, and "Tomorrow" is Monday 7 Dec, the plan's first day.
      // The earlier tries (Sat as Monday, Sat as planning only) are taken out here, ticks kept if there were any.
      if (s5 && (s5.plan || s5.as === 1)) { if (none(s5)) delete W.dates["2026-12-05"]; else { delete s5.plan; delete s5.as; } moved = true; }
    }
  }
  // the default week, from the server (behind the sign-in); null when it cannot be had
  function getDefaults() {
    if (DEF) return Promise.resolve(DEF);
    return fetch("/api/ideas?desk=defaults", { credentials: "same-origin" }).then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) { useDefaults(d); return DEF; }).catch(function () { return null; });
  }
  function load(done) {
    var defs = getDefaults();
    if (LOCAL) {
      defs.then(function () {
        try { adopt(JSON.parse(localStorage.getItem(KEY) || "null")); } catch (e) { adopt(null); }
        done();
      });
      return;
    }
    var data = fetch(API, { cache: "no-store" }).then(function (r) {
      if (r.status === 401) { host.innerHTML = '<div class="week-err"><b>🔒 ' + esc(T("Your sign-in ended, so your day could not load.", "الدخول بتاعك خلص، فاليوم ما اتحمّلش.")) + '</b><div class="week-err__acts"><button type="button" class="btn btn--sm" data-reload>⟳ ' + esc(T("Sign in again", "ادخل تاني")) + "</button></div></div>"; return null; } // the page's own sign-in takes over
      rev = r.headers.get("X-Rev") || "";
      return r.status === 404 ? {} : r.json();
    });
    Promise.all([data, defs]).then(function (x) {
      var d = x[0]; if (d === null) return;
      adopt(d);
      if (!DEF) status = T("The default week could not load: your saved week is shown as it is.", "الأسبوع الأساسي ما اتحمّلش: أسبوعك المحفوظ ظاهر زي ما هو.");
      done();
    }).catch(function () { adopt(null); rev = "offline"; status = T("Could not load your week. Changes will not be saved.", "الأسبوع ما اتحمّلش. التعديلات مش هتتحفظ."); done(); });
  }
  var saveQuiet = false;
  function bsave() { saveQuiet = true; try { save(); } finally { saveQuiet = false; } }   // the board: keep the data, skip the redraw
  function save() {
    doc.week = W;
    if (!saveQuiet) setTimeout(syncEss, 2500); // the week changed: the essentials clients see may have too
    if (!saveQuiet) { gcSync(); if (nowHost) setTimeout(renderNow, 0); }
    try { window.dispatchEvent(new CustomEvent("myweek:change")); } catch (e) {}   // the page (sky, day %) follows the ticks
    if (LOCAL) { try { localStorage.setItem(KEY, JSON.stringify(doc)); status = T("Saved", "اتحفظ"); } catch (e) { status = T("Could not save in this browser.", "ما اتحفظش في المتصفح ده."); } return; }
    if (rev === "offline") return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () { saveTimer = null; put(); }, 400);
  }
  /* Two devices (the phone and the laptop): the server refuses a save made on an old copy (409, with its own
     copy). Then only this device's changes since the copy it last had (BASE) go on top of the server's copy,
     block by block (by id) and day by day (by date key), and it saves again. A block changed on both sides
     keeps the newer change (x.mt, stamped below when a change is saved) and a short note says so. Before,
     the whole week of this device was put back, wiping what the other device had saved. */
  var BASE = null, clashN = 0;
  function clone(x) { return x == null ? x : JSON.parse(JSON.stringify(x)); }
  function noMt(k, v) { return k === "mt" ? undefined : v; }
  function same(a, b) { return JSON.stringify(a, noMt) === JSON.stringify(b, noMt); }
  function isObj(x) { return !!x && typeof x === "object" && !Array.isArray(x); }
  function listy(a) { return Array.isArray(a) && a.every(function (x) { return isObj(x) && x.id != null; }); }
  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function merge3(b, m, t, info) {
    if (same(m, b)) return clone(t);              // only the other side changed it (or nobody did)
    if (same(t, b) || same(m, t)) return m;       // only this device changed it
    if (listy(m) && listy(t) && (b == null || listy(b))) return mergeList(b || [], m, t, info);
    if (isObj(m) && isObj(t)) {
      if (m.id != null && m.id === t.id) { info.clash++; return (+t.mt || 0) > (+m.mt || 0) ? clone(t) : m; }   // one block, changed on both: the newer
      var bo = isObj(b) ? b : {}, out = {}, keys = {};
      Object.keys(m).concat(Object.keys(t)).forEach(function (k) { keys[k] = 1; });
      Object.keys(keys).forEach(function (k) { var v = merge3(bo[k], m[k], t[k], info); if (v !== undefined) out[k] = v; });
      return out;
    }
    info.clash++; return m;                       // one value (a number, a tick) changed both ways: this device's, the change being saved now
  }
  function mergeList(b, m, t, info) {
    var ix = function (a) { var o = {}; a.forEach(function (x) { o[x.id] = x; }); return o; }, B0 = ix(b), M0 = ix(m), T0 = ix(t);
    var ids = function (a, o) { return a.filter(function (x) { return has(o, x.id); }).map(function (x) { return x.id; }); };
    var first = !same(ids(m, B0), ids(b, M0)) ? m : t, second = first === m ? t : m, order = first.map(function (x) { return x.id; });
    second.forEach(function (x) { if (order.indexOf(x.id) < 0) order.push(x.id); });
    var out = [];
    order.forEach(function (id) {
      var inB = has(B0, id), inM = has(M0, id), inT = has(T0, id);
      if (inM && inT) out.push(merge3(B0[id], M0[id], T0[id], info));
      else if (inM) { if (!inB) out.push(M0[id]); else if (!same(M0[id], B0[id])) { info.clash++; out.push(M0[id]); } }        // the other side deleted it: gone, unless changed here
      else if (inT) { if (!inB) out.push(clone(T0[id])); else if (!same(T0[id], B0[id])) { info.clash++; out.push(clone(T0[id])); } }   // deleted here: gone, unless changed there
    });
    return out;
  }
  // a day both sides took their own copy of: its base is that copy as the old week made it
  function mergeWeek(b, m, t, info) {
    b = clone(b) || {};
    if (m.dates && t.dates && b.days) {
      b.dates = b.dates || {};
      Object.keys(m.dates).forEach(function (k) {
        if (!t.dates[k] || b.dates[k]) return;
        if (!Array.isArray(m.dates[k] && m.dates[k].myday) || !Array.isArray(t.dates[k].myday)) { b.dates[k] = { done: {} }; return; } // a ticks-only day on one side
        var dow = new Date(k + "T12:00:00").getDay(), cp = function (x) { var o = clone(x); delete o.on; delete o.eve; delete o.noeve; return o; };
        b.dates[k] = { myday: (b.myday || []).filter(function (x) { return onDay(x, dow); }).map(cp), work: (b.days[tpl(dow)] || []).map(cp), done: {} };
      });
    }
    return merge3(b, m, t, info);
  }
  // every block changed since BASE gets the time of the change (mt), for a clash with another device
  function stamp() {
    var now = Date.now(), old = {};
    var walk = function (w, f) {
      if (!w) return;
      (w.myday || []).forEach(function (x) { f("m", x); });
      (w.meetings || []).forEach(function (x) { f("mt", x); });
      Object.keys(w.days || {}).forEach(function (k) { (w.days[k] || []).forEach(function (x) { f("d" + k, x); }); });
      Object.keys(w.dates || {}).forEach(function (k) { var o = w.dates[k] || {}; (o.myday || []).concat(o.work || []).forEach(function (x) { f(k, x); }); });
    };
    walk(BASE, function (p, x) { if (x && x.id) old[p + "|" + x.id] = x; });
    walk(W, function (p, x) { if (x && x.id && !(old[p + "|" + x.id] && same(old[p + "|" + x.id], x))) x.mt = now; });
  }
  function put(tries) {
    if (tries == null) tries = 2;
    stamp();
    var sent = clone(W);
    putting++;
    fetch(API, { method: "PUT", headers: { "Content-Type": "application/json", "If-Match": rev }, body: JSON.stringify(doc) })
      .then(function (r) {
        var next = r.headers.get("X-Rev");
        if (r.status === 401 && NOW && NOW.signedOut) { NOW.signedOut(); throw new Error("signed out"); }   // /now: the sign-in ended
        if (r.status === 409) {
          // the desk or another device saved first: its document, with this device's changes on top, again
          return r.json().then(function (d) {
            if (next) rev = next;
            var theirs = d && typeof d === "object" && d.week && d.week.days ? d.week : null, info = { clash: 0 }, bk = doc.weekBackup20261215;
            doc = d && typeof d === "object" && !Array.isArray(d) ? d : {};
            if (theirs) { W = mergeWeek(BASE, W, theirs, info); BASE = clone(theirs); clashN += info.clash; applyLbl(); }
            doc.week = W;
            if (bk && !doc.weekBackup20261215) doc.weekBackup20261215 = bk;
            if (!editing && !drag) render();
            if (nowHost) renderNow();
            if (tries > 1) return put(tries - 1);
            throw new Error("conflict");
          });
        }
        if (!r.ok) throw new Error("save " + r.status);
        if (next) rev = next;
        BASE = sent;
        if (clashN) { clashN = 0; note(T("Saved · a block changed on another device too: the newer change was kept", "اتحفظ · بلوك اتغيّر على جهاز تاني كمان: خليت التعديل الأحدث")); }
        else note(T("Saved", "اتحفظ"), true);   // every save: the status line only, no toast
      })
      .catch(function () { note(T("Not saved. Check the connection.", "ما اتحفظش. شوف النت.")); })
      .finally(function () { putting--; });
  }
  /* /now (never reloaded by hand): the saved document again when another device changed it (its rev moved on),
     unless a change made here is still on its way. cb(true) when something new was taken. */
  var putting = 0;
  function reload(cb) {
    cb = cb || function () {};
    if (LOCAL || !W || rev === "offline" || saveTimer || putting) return cb(false);
    fetch(API, { cache: "no-store" }).then(function (r) {
      if (r.status === 401) { if (NOW && NOW.signedOut) NOW.signedOut(); return cb(false); }
      var nr = r.headers.get("X-Rev") || "";
      if (!r.ok || !nr || nr === rev) return cb(false);
      return r.json().then(function (d) {
        if (saveTimer || putting) return cb(false);   // a change was made here meanwhile: it goes first (a 409 merges)
        rev = nr; adopt(d);
        if (moved) { moved = false; save(); }
        render(); cb(true);
      });
    }).catch(function () { cb(false); });
  }
  /* A short message: in the card's status line on /time; on /now (the card is hidden there) a toast over the page,
     class "now-toast" (styled in the page's CSS), gone after a few seconds. */
  var toastEl = null, toastT = null;
  function note(t, quiet) {
    status = t; var el = host.querySelector(".week__status"); if (el) el.textContent = t;
    if (!t || quiet || !(nowHost || host.hidden)) return;
    if (!toastEl || !toastEl.isConnected) { toastEl = document.createElement("div"); toastEl.className = "now-toast"; toastEl.setAttribute("role", "status"); toastEl.setAttribute("aria-live", "polite"); document.body.appendChild(toastEl); }
    toastEl.textContent = t; toastEl.hidden = false; toastEl.classList.add("is-on");
    clearTimeout(toastT); toastT = setTimeout(function () { if (toastEl) { toastEl.classList.remove("is-on"); toastEl.hidden = true; } }, 4000);
  }

  /* ---------- drawing ---------- */
  function row(x, P) {
    var now = new Date(), hm = ("0" + now.getHours()).slice(-2) + ":" + ("0" + now.getMinutes()).slice(-2), nowM = now.getHours() * 60 + now.getMinutes();
    var isToday = sel === todayDow();
    var live = isToday && x.from && x.to && hm >= x.from && hm < x.to;
    var past = isToday && x.to && hm >= x.to;
    if (editing === x.id) {
      return '<li class="week-row is-edit" data-id="' + x.id + '"><form class="week-form">' +
        '<div class="week-form__time" dir="ltr"><input type="time" name="from" value="' + esc(x.from || "") + '" aria-label="' + esc(T("From", "من")) + '"><span>–</span><input type="time" name="to" value="' + esc(x.to || "") + '" aria-label="' + esc(T("To", "لحد")) + '"></div>' +
        '<input type="text" name="text" maxlength="140" value="' + esc(x.text || T(x.en, x.ar)) + '" placeholder="' + esc(T("What is this time for?", "الوقت ده لإيه؟")) + '" aria-label="' + esc(T("What the time is for", "الوقت ده لإيه")) + '">' +
        '<select name="cat" class="week-form__cat" aria-label="' + esc(T("Category", "النوع")) + '">' + CAT_ORDER.map(function (k) { return '<option value="' + k + '"' + (catOf(x) === k ? " selected" : "") + ">" + CAT[k].ico + " " + esc(T(CAT[k].en, CAT[k].ar)) + "</option>"; }).join("") + "</select>" +
        '<select name="top" class="week-form__cat" aria-label="' + esc(T("Top 3", "أهم 3")) + '"><option value="auto"' + (x.top == null ? " selected" : "") + ">⭐ " + esc(T("Top 3: by category", "أهم 3: حسب النوع")) + "</option>" +
          TOP3.map(function (t) { return '<option value="' + t.k + '"' + (x.top === t.k ? " selected" : "") + ">⭐ " + t.ico + " " + esc(T(t.en, t.ar)) + "</option>"; }).join("") +
          '<option value=""' + (x.top === "" ? " selected" : "") + ">✕ " + esc(T("Not in Top 3", "مش من أهم 3")) + "</option></select>" +
        '<label class="week-form__pomo"><input type="checkbox" name="pomo"' + (x.pomo ? " checked" : "") + "> 🍅 " + esc(T("Pomodoro", "بومودورو")) + "</label>" +
        '<div class="week-form__acts"><button class="btn btn--primary btn--sm" type="submit">' + esc(T("Save", "احفظ")) + '</button><button class="btn btn--ghost btn--sm" type="button" data-cancel>' + esc(T("Cancel", "إلغاء")) + "</button></div></form></li>";
    }
    var cat = catOf(x), pm = pomo(x, P, nowM), extra = "";
    // the tasks inside the block, and how much of it is work and how much buffer
    var its = Array.isArray(x.items) ? x.items : [], work = its.length ? its.reduce(function (n, y) { return n + (+y.est || 0); }, 0) : (+x.est || 0);
    var body = "";
    if (its.length) body += '<ul class="day-items">' + its.map(function (y) {
      return "<li><span>" + esc(T(y.en, y.ar)) + "</span>" + (y.ai ? '<i class="day-ai">🤖 Claude</i>' : "") + (y.est ? "<em>" + esc(howLong(0, +y.est)) + "</em>" : "") + "</li>";
    }).join("") + "</ul>";
    if (work && x.from && x.to && /^(learn|fitness)$/.test(cat)) {
      var len = mins(x.to) - mins(x.from), buf = Math.max(0, len - work), wp = Math.min(100, Math.round(work / len * 100));
      body += '<div class="day-buf"><div class="day-buf__bar"><i style="width:' + wp + '%"></i></div><small>⚙️ ' + esc(T("work ", "شغل ") + howLong(0, work)) +
        (buf ? " · 🛟 " + esc(T("buffer ", "وقت احتياطي ") + howLong(0, buf)) : " · " + esc(T("no buffer", "مفيش وقت احتياطي"))) + "</small></div>";
    }
    if (pm && x.pomo) extra += ' <i class="day-tag">🍅 ×' + pm.cycles + "</i>";
    if (pm) pm.pauses.forEach(function (p) { extra += ' <i class="day-tag' + (p.kind === "pray" ? " day-tag--pray" : " day-tag--meet") + '">' + (p.kind === "pray" ? "🕌 " : "🤝 ") + esc(T("stop for " + p.en, "وقف عشان " + p.ar) + " " + ap(p.from)) + "</i>"; });
    if (pm && live && x.pomo && pm.pray) extra += '<em class="day-now day-now--pray">' + (pm.pray.kind === "pray" ? "🕌 " + esc(T("Prayer time: no work now", "وقت الصلاة: مفيش شغل دلوقتي")) : "🤝 " + esc(T(pm.pray.en + " now", pm.pray.ar + " دلوقتي"))) + "</em>";
    else if (pm && live && x.pomo && pm.cycle) extra += '<em class="day-now' + (pm.focus ? "" : " day-now--break") + '">' + (pm.focus ? "🍅 " + esc(T("Focus", "تركيز")) : "☕ " + esc(T("Break", "بريك"))) + " · " + pm.cycle + "/" + pm.cycles + " · " + esc(T(pm.left + " min left", "فاضل " + pm.left + " دقيقة")) + "</em>";
    var t3 = topOf(x), t3d = TOP3.filter(function (t) { return t.k === t3; })[0];
    if (t3d) extra = ' <i class="day-tag day-tag--top3" style="--t3:' + t3d.c + '">⭐ ' + t3d.ico + " " + esc(T(t3d.en, t3d.ar)) + "</i>" + extra;
    var tst = canTick() ? tickState(x.id, x.to ? mins(x.to) : null) : "", dn = tst === "done" || tst === "auto";
    return '<li class="week-row has-cat' + (live ? " is-now" : "") + (past ? " is-past" : "") + (dn ? " is-done" : "") + (tst === "auto" ? " is-auto" : "") + (tst === "miss" ? " is-miss" : "") + '" data-id="' + x.id + '" style="--cat:' + CAT[cat].c + '">' +
      '<button type="button" class="week-row__grip" data-drag aria-label="' + esc(T("Drag to move", "اسحب عشان تنقل")) + '" title="' + esc(T("Drag to move", "اسحب عشان تنقل")) + '">⠿</button>' +
      (x.from ? stub(x.from, x.to, cat, "", ownIco(x)) : '<b dir="ltr" class="cat-stub" style="--cat:' + CAT[cat].c + '" data-ico="' + CAT[cat].ico + '"><span class="cat-stub__ico">' + CAT[cat].ico + "</span><strong>--:--</strong></b>") +
      '<span><b class="day-title">' + esc(x.text || T(x.en, x.ar)) + "</b>" + extra + body + "</span>" +
      (live ? '<i class="badge">' + esc(T("now", "دلوقتي")) + "</i>" : "") +
      '<span class="week-row__acts">' + t3Pick(x) + (canTick() ? tickBtn(x.id, x.to ? mins(x.to) : null, T("Done", "خلصت")) : "") + '<button type="button" class="iconbtn" data-edit aria-label="' + esc(T("Edit", "عدّل")) + '" title="' + esc(T("Edit", "عدّل")) + '">✎</button>' +
      '<button type="button" class="iconbtn" data-del aria-label="' + esc(T("Delete", "امسح")) + '" title="' + esc(T("Delete", "امسح")) + '">✕</button></span></li>';
  }

  // a fixed row's address (prayer, meeting, its prep, an open stretch), for the Now bar to scroll to
  function fxKey(p) { return p.kind + ":" + (p.kind === "pray" ? p.k : p.id != null ? p.id : p.from); }
  function fixedRow(p) {
    var now = new Date(), nowM = now.getHours() * 60 + now.getMinutes(), isToday = sel === todayDow() && (mode !== "today" || viewOff === 0);
    var live = isToday && nowM >= p.from && nowM < p.to, past = isToday && nowM >= p.to;
    var cls = { pray: "is-pray", meet: "is-meet", prep: "is-prep", gap: "is-gap" }[p.kind], ico = { pray: "🕌 ", meet: "🤝 ", prep: "📝 ", gap: p.cat === "rest" ? "🌿 " : "✦ " }[p.kind];
    var title = p.kind === "pray" ? T(p.en + " in the masjid" + (p.note && p.note[0] ? ": " + p.note[0] : ""), p.ar + " في المسجد" + (p.note && p.note[1] ? ": " + p.note[1] : "")) : T(p.en, p.ar);
    var cat = catOf(p);
    return '<li class="week-row has-cat ' + cls + (live ? " is-now" : "") + (past ? " is-past" : "") + '" data-fx="' + esc(fxKey(p)) + '" style="--cat:' + CAT[cat].c + '">' +
      (p.kind === "gap" ? '<span class="week-row__grip day-lock" title="' + esc(T("Fills itself: any time with no block", "بيتملا لوحده: أي وقت من غير بلوك")) + '">✦</span>' :
      '<span class="week-row__grip day-lock" title="' + esc(p.kind === "pray" ? T("Prayer is fixed: it follows the iqama", "الصلاة ثابتة: ماشية مع الإقامة") : T("Set by the client meeting", "متحدد بميعاد العميل")) + '">🔒</span>') +
      stub(p.from, p.to, cat, p.kind === "prep" ? " is-soft" : "") +
      "<span>" + ico + esc(title) + (p.sub && p.sub[0] ? ' <i class="day-tag' + (p.kind === "pray" ? " day-tag--pray" : "") + '">' + esc(T(p.sub[0], p.sub[1])) + "</i>" : "") +
        (p.kind === "pray" ? ' <i class="day-tag">' + esc(T("no work", "مفيش شغل")) + "</i>" : "") +
        // a client meeting (audit G5): recorded = counted as taught hours; ended with no record = waiting for one
        (p.kind === "meet" && p.api != null && p.logged ? ' <i class="day-tag" data-meet-state="logged" data-counted="' + !!p.counted + '">✓ ' + esc(p.counted ? T("recorded · in your goals", "اتسجّلت · في أهدافك") : T("recorded · not in your goals", "اتسجّلت · مش في أهدافك")) + "</i>" : "") +
        (p.kind === "meet" && p.api != null && !p.logged && p.ended ? ' <a class="day-tag" data-meet-state="wait" href="/admin#client/' + (+p.client_id || "") + '" title="' + esc(T("Record the lesson on the client's page so its hours count", "سجّل الحصة في صفحة العميل عشان ساعاتها تتحسب")) + '">⏳ ' + esc(T("waiting to be recorded", "مستنية تتسجّل")) + "</a>" : "") + "</span>" +
      (live ? '<i class="badge">' + esc(T("now", "دلوقتي")) + "</i>" : "") +
      (p.kind === "meet" && p.link ? '<a class="btn btn--ghost btn--sm" href="' + esc(p.link) + '" target="_blank" rel="noopener">🔗 ' + esc(T("Join", "ادخل")) + "</a>" : "") +
      (canTick() && p.kind === "pray" ? '<span class="week-row__acts">' + tickBtn("pray:" + p.k, p.to, T("Prayed", "صليت")) + "</span>" : "") +
      (p.kind === "meet" && p.mine ? '<span class="week-row__acts"><button type="button" class="iconbtn" data-meet-del="' + esc(p.id) + '" aria-label="' + esc(T("Delete the meeting", "امسح الميعاد")) + '" title="' + esc(T("Delete the meeting", "امسح الميعاد")) + '">✕</button></span>' : "") +
      "</li>";
  }

  function dayFocus(dow) {
    var n = {};
    (W.days[tpl(dow)] || []).forEach(function (x) {
      var c = catOf(x); if (!x.from || !x.to || ["plan", "content", "product", "system"].indexOf(c) < 0) return;
      n[c] = (n[c] || 0) + mins(x.to) - mins(x.from);
    });
    var best = "product"; for (var k in n) if (!n[best] || n[k] > n[best]) best = k;
    return best;
  }
  /* owner, 2026-12-22: "schedule only the next 2 days; for the others I see only the essentials". In the Today tab a
     day 3 or more days ahead shows only the essential blocks (prayers are drawn on their own); the week is untouched. */
  var ESS_CATS = { deen: 1, food: 1, fitness: 1, sleep: 1, rest: 1, wife: 1, family: 1, friends: 1, me: 1, bufSleep: 1, bufSport: 1 };
  /* owner, 2026-12-22: "the next 2 days means the next 2 planned: now the 1st and 2nd of January; it has to include
     prayer time, gym time and sleeping". From today: today and the next 2 days are whole; before the plan's start,
     its first 2 days. Any other day from today shows the essentials: prayers, sleep, gym, food, free time. */
  var FULL_DAYS = 2;
  function fullKeys() {
    var t = iso(dayAt(0)), pre = t < PLAN_START, d = new Date((pre ? PLAN_START : t) + "T12:00:00"), out = [];
    for (var i = 0; i < (pre ? 2 : FULL_DAYS + 1); i++) { out.push(iso(d)); d.setDate(d.getDate() + 1); }
    return out;
  }
  function isFull(k) { return fullKeys().indexOf(k) > -1; }
  function essOnly() { return mode === "today" && viewOff >= 0 && !isFull(iso(dayAt(viewOff))); }
  function rowsOf(dow) {
    var o = mode === "today" && dow === viewDow() ? curOv() : null, rows;
    if (o) rows = anchorRows(o.myday.concat(o.work), dow, todayKey());
    else rows = anchorRows(W.myday.filter(function (x) { return onDay(x, dow); }).concat(W.days[tpl(dow)] || []), dow);
    if (essOnly() && dow === viewDow()) rows = rows.filter(function (x) { return ESS_CATS[catOf(x)]; });
    return rows;
  }
  /* Anchored blocks (v36, 2026-12-21): a block next to a prayer carries anc (api/_lib/week-default.js) and
     its from / to are worked out here from that day's prayer windows, every time the day is drawn or
     counted. A block a prayer leaves less than 5 min for is off that day (zero length, x._z). A block whose
     time the owner sets by hand (edit, a clash fix, Auto-fix, quick add) loses its anchor and stays put. */
  /* 🕌 (owner, 2027-01-01) what comes right after a prayer goes first, the rest of that time waits for it: the morning
     azkar after Fajr, the evening azkar after Asr, lunch after Dhuhr, dinner after Maghrib ("leads"). Gym after Fajr waits
     for the azkar, the Asr block for the evening azkar, the Maghrib block for dinner. Free time after Isha starts when the
     last block after Isha ends, and nothing after Isha runs past bedtime (summer: Fajr early, Isha late). */
  var AZ_RE = /azkar|adhkar|أذكار|اذكار/i, MASAA_RE = /masaa|evening azkar|أذكار المسا|اذكار المسا|أذكار المساء/i;
  function isLead(x) { var a = x && x.anc; return !!(a && a.after && !a.before && !(+a.gap) && !a.free && (x.zk || x.life === "meal" || AZ_RE.test((x.en || "") + " " + (x.ar || "") + " " + (x.text || "")))); }
  function leadLen(x) { return x.life === "meal" ? E("meal") : +x.anc.len || 10; }
  // all the rows of that day (its own copy, else the week's), so a lead in the morning rows holds a block in the work rows
  function dayRowsOf(dow, key) { var o = key && ownDay(key); return o ? (o.myday || []).concat(o.work || []) : (W.myday || []).filter(function (x) { return onDay(x, dow); }).concat(W.days[tpl(dow)] || []); }
  function anchorRows(rows, dow, key) {
    var P = null, all = null, bed = null;
    var prep = function () {
      if (P) return; P = {}; prayers(dow, key).forEach(function (p) { P[p.k] = p; });
      all = dayRowsOf(dow, key).slice(); rows.forEach(function (r) { if (all.indexOf(r) < 0 && onDay(r, dow)) all.push(r); });
      var nk = key ? (function () { var d0 = new Date(key + "T12:00:00"); d0.setDate(d0.getDate() + 1); return iso(d0); })() : undefined;
      bed = Math.min(1439, prayers((dow + 1) % 7, nk)[0].at - E("sleep") + 1440);
    };
    var lead = function (x, p) { // minutes to wait after prayer p: the leads before x (a lead), or all of them (any other block)
      var L = all.filter(function (r) { return isLead(r) && r.anc.after === p; }), i = L.indexOf(x), n = 0;
      (i > -1 ? L.slice(0, i) : L).forEach(function (r) { n += leadLen(r); }); return n;
    };
    var span = function (x) {
      var a = x.anc;
      if (x.life === "gym" || x.life === "sport" || x.life === "meal") a = Object.assign({}, a, { len: x.life === "meal" ? E("meal") : E("fitness") });
      var s = a.after && P[a.after] ? P[a.after].to + Math.max(+a.gap || 0, lead(x, a.after)) : null;
      // gap: the minutes after the prayer (or before it, for a block with only before); gb: before it, when both
      var e = a.before && P[a.before] ? P[a.before].from - (a.gb != null ? +a.gb : a.after ? 0 : +a.gap || 0) : null;
      var f0 = a.from ? mins(a.from) : null, t0 = a.to ? mins(a.to) : null;
      var st = s != null ? (f0 != null ? Math.max(s, f0) : s) : f0;
      var en = e != null ? (t0 != null ? Math.min(e, t0) : e) : null;
      if (st == null && en != null && a.len) st = en - a.len;
      if (en == null && st != null) en = a.len ? (t0 != null ? Math.min(st + a.len, t0) : st + a.len) : t0;
      if (st != null && en != null && a.after === "isha") en = Math.min(en, bed); // never past bedtime
      return st == null || en == null ? null : [st, en];
    };
    var setZ = function (x, v) { Object.defineProperty(x, "_z", { value: v, writable: true, configurable: true, enumerable: false }); };
    var free = [];
    rows.forEach(function (x) {
      if (x && x.life === "meal" && !x.anc && x.from) x.to = hhmm(mins(x.from) + E("meal"));
      var a = x && x.anc; if (!a || typeof a !== "object") return;
      prep();
      if (a.free) { free.push(x); return; }
      var sp = span(x); if (!sp) return;
      // a block set from the prayer AFTER it (say "15 min before Isha") still never sits on a lead (dinner after Maghrib)
      if (!isLead(x)) all.forEach(function (r) { if (isLead(r) && onDay(r, dow)) { var ls = span(r); if (ls && ls[0] < sp[1] && sp[0] < ls[1]) sp = [Math.max(sp[0], ls[1]), sp[1]]; } });
      var off = sp[1] - sp[0] < 5; setZ(x, off);
      x.from = hhmm(sp[0]); x.to = hhmm(off ? sp[0] : Math.min(1439, sp[1]));
    });
    free.forEach(function (x) {
      if (!P.isha) return;
      var fs0 = P.isha.at + E("afterIsha"); if (dow === offDay()) fs0 = Math.max(fs0, P.isha.to + E("fitness"));
      all.forEach(function (r) { if (r !== x && r.anc && r.anc.after === "isha" && !r.anc.free && onDay(r, dow)) { var sp = span(r); if (sp && sp[1] - sp[0] >= 5) fs0 = Math.max(fs0, sp[1]); } });
      setZ(x, bed - fs0 < 5); x.from = hhmm(fs0); x.to = hhmm(Math.max(fs0, bed));
    });
    return rows;
  }
  function masaaRow() { return { id: uid(), sec: "f", zk: "masaa", cat: "deen", from: "15:40", to: "15:50", en: "📿 Evening azkar", ar: "📿 أذكار المسا", on: [0, 1, 2, 3, 4, 5, 6], anc: { after: "asr", len: 10 } }; }
  function unanchor(x) { if (x && x.anc) { delete x.anc; if (x._z) x._z = false; } }
  function live0(x) { return !x._z; }
  // minutes per category over the 24 hours of a day: the rows, prayers and meetings on top, sleep around them
  function dayMinutes(dow) {
    var map = new Array(1440), out = {};
    var fill = function (a, b, cat, over) { for (var m = Math.max(0, a); m < Math.min(1440, b); m++) if (over || !map[m]) map[m] = cat; };
    var rows = rowsOf(dow);
    // a block with an estimate: its work first, the rest of it is buffer
    rows.forEach(function (x) {
      if (!x.from || !x.to || x._z) return;
      var a = mins(x.from), b = mins(x.to), its = Array.isArray(x.items) ? x.items : [];
      var work = its.length ? its.reduce(function (n, y) { return n + (+y.est || 0); }, 0) : (+x.est || 0);
      var c = catOf(x), bc = c === "learn" ? "bufLearn" : c === "fitness" ? "bufSport" : null;
      if (bc && work > 0 && work < b - a) { fill(a, a + work, c, false); fill(a + work, b, bc, false); }
      else fill(a, b, catOf(x), false);
    });
    prayers(dow).concat(meetings(dow)).forEach(function (p) { fill(p.from, p.to, catOf(p), true); });
    var ends = rows.filter(function (x) { return x.sec === "f" && x.to; }).map(function (x) { return mins(x.to); });
    var bed = ends.length ? Math.max.apply(null, ends) : 1350;
    var wake = Math.min(prayers(dow)[0].from, rows.reduce(function (n, x) { return x.from ? Math.min(n, mins(x.from)) : n; }, 1440));
    fill(0, wake, "sleep", false); fill(bed, 1440, "sleep", false);
    var gapCat = tpl(dow) === 0 || (essOnly() && dow === viewDow()) ? "free" : dayFocus(dow), wEnd = workEnd(dow);
    for (var m = 0; m < 1440; m++) { var c = map[m] || (m < 420 || m >= wEnd ? "rest" : gapCat); out[c] = (out[c] || 0) + 1; }
    return out;
  }
  /* "where the time goes": one panel that can be hidden, with a Day / Week switch.
     A donut of the hours (day = 24 h, week = 168 h) and, per category, the hours
     and the share in percent. Open/closed and Day/Week are kept in the browser. */
  var TP = (function () { try { return JSON.parse(localStorage.getItem("week.tp") || "null") || {}; } catch (e) { return {}; } })();
  if (TP.open == null) TP.open = true;
  if (TP.scope !== "week") TP.scope = "day";
  if (["high", "low", "type"].indexOf(TP.sort) < 0) TP.sort = "high";
  // groups folded shut: their parts hidden in the list, one slice for the whole group in the donut
  if (!TP.shut || typeof TP.shut !== "object") TP.shut = {};
  function tpSave() { try { localStorage.setItem("week.tp", JSON.stringify(TP)); } catch (e) {} }
  // Business, Cashflow and Free time as groups (their parts under them), the rest on their own, in the chosen order
  function entriesOf(got) {
    var inGroup = {}; GROUPS.forEach(function (g) { g.cats.forEach(function (k) { inGroup[k] = g; }); });
    var by = function (a, b) { return TP.sort === "low" ? a.n - b.n : b.n - a.n; }, out = [];
    GROUPS.forEach(function (g) {
      var kids = g.cats.filter(function (k) { return got[k]; });
      if (TP.sort !== "type") kids.sort(function (a, b) { return by({ n: got[a] }, { n: got[b] }); });
      // the buffers stay together, after the rest of the group
      var isBuf = function (k) { return /^buf|^buffer$|^life$/.test(k); };
      kids = kids.filter(function (k) { return !isBuf(k); }).concat(kids.filter(isBuf));
      if (kids.length) out.push({ g: g, kids: kids, n: kids.reduce(function (n, k) { return n + got[k]; }, 0) });
    });
    CAT_ORDER.forEach(function (k) { if (got[k] && !inGroup[k]) out.push({ k: k, n: got[k] }); });
    if (TP.sort !== "type") out.sort(by);
    return out;
  }
  function tipOf(k, g, n, all, scope) {
    return (CAT[k] ? CAT[k].ico + " " + T(CAT[k].en, CAT[k].ar) : "") + (g ? T("  ·  in ", "  ·  جوه ") + g.ico + " " + T(g.en, g.ar) : "") +
      "\n" + howLong(0, n) + "  ·  " + pct(n, all) + T(" of ", " من ") + scope;
  }
  function groupTip(e, got, all, scope) {
    return e.g.ico + " " + T(e.g.en, e.g.ar) + "\n" + howLong(0, e.n) + "  ·  " + pct(e.n, all) + T(" of ", " من ") + scope +
      e.kids.map(function (k) { return "\n   " + CAT[k].ico + " " + T(CAT[k].en, CAT[k].ar) + ": " + howLong(0, got[k]) + " (" + pct(got[k], all) + ")"; }).join("");
  }

  /* ================= Plan vs real, and clashes (owner, 2026-11-26) =================
     "If anything clashes, tell me and reschedule it"; "what really happened today: category X had
     to take Y hours, the % and the + / −"; "see weeks, or from → to, real against the plan". Real =
     the blocks ticked ✓ (a ticked block counts its whole planned time). */
  function hm2(n) { n = Math.round(n); var h = Math.floor(Math.abs(n) / 60), m = Math.abs(n) % 60; return (n < 0 ? "−" : "") + (h ? h + T("h", "س") : "") + (h && m ? " " : "") + (m || !h ? m + T("m", "د") : ""); }
  function planOf(key) {
    var d = new Date(key + "T12:00:00"), dow = d.getDay(), o = W.dates && W.dates[key], oc = ownDay(key);
    var rows = anchorRows(oc ? oc.myday.concat(oc.work || []) : W.myday.filter(function (x) { return onDay(x, dow); }).concat(W.days[tpl(dow)] || []), dow, key);
    var items = [];
    /* (2026-12-21, audit G5) the day's client meetings from the Clients page count too, as 🤝 Client meetings
       (their 15-min prep with them): done only once a lesson record exists for it (logged: true, the same hours
       the admin page calls taught) AND the owner said yes to counting it toward his goals (counted: true; owner,
       2026-12-21: "nothing is added to another page by itself, ask me" — the popup below, hoursAsk); one that ended
       with no record is "waiting to be recorded", planned not done.
       A block of the day in the Client meetings category that sits on one of them is that meeting: it is not
       counted a second time. */
    var mt = meetsOn(key, function () { return rows; }).filter(function (p) { return p.api != null; });
    var spans = mt.map(function (p) { return [p.from, p.to]; });
    rows.forEach(function (x) {
      if (!(x.from && x.to && mins(x.to) > mins(x.from)) || x._z) return;
      var a = mins(x.from), b = mins(x.to), c = catOf(x);
      if (c === "client" && spans.some(function (w) { return a < w[1] && b > w[0]; })) return;
      items.push({ id: x.id, cat: c, top: topOf(x), a: a, b: b });
    });
    prayers(dow, key).forEach(function (p) { items.push({ id: "pray:" + p.k, cat: "deen", top: "deen", a: p.from, b: p.to }); });
    var ctop = topOf({ cat: "client" });
    mt.forEach(function (p) {
      var it = { id: (p.kind === "prep" ? "prep:" : "meet:") + p.api, cat: "client", top: ctop, a: p.from, b: p.to, meet: p };
      // the prep is its own minutes (tally keeps them apart, so the quarter's Clients hours = the hours taught);
      // a logged lesson counts the hours its record says when the server sends them
      if (p.kind === "prep") it.prep = true; else if (p.lh != null && p.lh > 0) it.dl = Math.round(p.lh * 60);
      items.push(it);
    });
    /* (2026-12-21) done = ticked ✓, or (switch "auto", on) ended and not marked missed ✗; the same for prayers.
       Every count reads this: progress, Top 3, plan vs real, the quarter, MyWeek.pct (time.js Days / Numbers).
       A client meeting (and its prep) is done when it was logged, never by the clock. */
    var real = (o && o.done) || {}, miss = (o && o.miss) || {}, eff = {}, nowM = new Date().getHours() * 60 + new Date().getMinutes(), tk = iso(new Date());
    var au = opt("auto") && key <= tk && !before(key);
    items.forEach(function (x) {
      if (x.meet) { if (x.meet.logged && x.meet.counted) eff[x.id] = "logged"; return; }
      if (real[x.id]) eff[x.id] = real[x.id]; else if (au && !miss[x.id] && (key < tk || x.b <= nowM)) eff[x.id] = "auto";
    });
    return { items: items, done: eff, real: real, miss: miss, own: !!o };
  }
  function tally(pl, upto, into) {
    var t = into || {};
    pl.items.forEach(function (x) {
      var c = t[x.cat] || (t[x.cat] = { plan: 0, due: 0, done: 0 }), len = x.b - x.a;
      c.plan += len; c.due += pl.done[x.id] ? len : Math.max(0, Math.min(upto, x.b) - x.a); // ticked early: it is due too
      if (pl.done[x.id]) { var dl = x.dl != null ? x.dl : len; c.done += dl; if (x.prep) c.prep = (c.prep || 0) + dl; }
    });
    return t;
  }
  function pvrTable(t, useDue) {
    var keys = Object.keys(t).filter(function (k) { return t[k].plan > 0; }).sort(function (a, b) { return t[b].plan - t[a].plan; });
    if (!keys.length) return "";
    var tot = { plan: 0, due: 0, done: 0 };
    var rows = keys.map(function (k) {
      var c = t[k], base = useDue ? c.due : c.plan, pct = base ? Math.round(c.done / base * 100) : 0, diff = c.done - base;
      tot.plan += c.plan; tot.due += c.due; tot.done += c.done;
      return '<tr style="--cat:' + CAT[k].c + '"><td><i class="pvr__dot"></i>' + CAT[k].ico + " " + esc(T(CAT[k].en, CAT[k].ar)) + "</td><td>" + hm2(c.plan) + "</td>" + (useDue ? "<td>" + hm2(c.due) + "</td>" : "") +
        "<td>" + hm2(c.done) + '</td><td><b class="pvr__pct' + (pct >= 90 ? " is-ok" : pct >= 60 ? " is-mid" : " is-low") + '">' + (base ? pct + "%" : "—") + "</b></td><td" + (diff < 0 ? ' class="is-neg"' : "") + ">" + (diff > 0 ? "+" : "") + hm2(diff) + "</td></tr>";
    }).join("");
    var tb = useDue ? tot.due : tot.plan, tp = tb ? Math.round(tot.done / tb * 100) : 0;
    return '<table class="pvr"><thead><tr><th>' + esc(T("Category", "النوع")) + "</th><th>" + esc(T("Plan", "المخطط")) + "</th>" + (useDue ? "<th>" + esc(T("Due by now", "المفروض لحد دلوقتي")) + "</th>" : "") +
      "<th>" + esc(T("Done ✓", "اتعمل ✓")) + "</th><th>%</th><th>+/−</th></tr></thead><tbody>" + rows + "</tbody><tfoot><tr><td>" + esc(T("Total", "الإجمالي")) + "</td><td>" + hm2(tot.plan) + "</td>" + (useDue ? "<td>" + hm2(tot.due) + "</td>" : "") +
      "<td>" + hm2(tot.done) + "</td><td><b>" + (tb ? tp + "%" : "—") + "</b></td><td>" + ((tot.done - tb) > 0 ? "+" : "") + hm2(tot.done - tb) + "</td></tr></tfoot></table>";
  }
  // today (or a past day): category by category, the plan against what was ticked
  function realPanel(nowM) {
    var key = todayKey(), t = tally(planOf(key), viewOff < 0 ? 1440 : nowM);
    var tb = pvrTable(t, viewOff === 0); if (!tb) return "";
    return '<details class="pvr-box" open><summary>📊 ' + esc(viewOff === 0 ? T("Plan vs real today, by category", "الخطة والحقيقة النهارده، حسب النوع") : T("Plan vs real that day, by category", "الخطة والحقيقة اليوم ده، حسب النوع")) + "</summary>" + tb +
      '<p class="muted pvr__note">' + esc(T("Real = blocks ticked ✓. + / − is real minus " + (viewOff === 0 ? "what was due by now" : "the plan") + ".", "الحقيقة = البلوكات المتعلّم عليها ✓. الـ + / − = الحقيقة ناقص " + (viewOff === 0 ? "اللي كان المفروض لحد دلوقتي" : "الخطة") + ".")) + "</p></details>";
  }
  // any range: weeks or from → to
  // the day's three parts fold open / shut; remembered in this browser, all open at first
  var SECSHUT = (function () { try { return JSON.parse(localStorage.getItem("week.secs") || "null") || {}; } catch (e) { return {}; } })();
  var RG = (function () { try { return JSON.parse(localStorage.getItem("week.rg") || "null") || {}; } catch (e) { return {}; } })();
  function rgSet(from, to) { RG = { from: from, to: to, open: true }; try { localStorage.setItem("week.rg", JSON.stringify(RG)); } catch (e) {} }
  function rangePanel() {
    var today = iso(new Date());
    if (!RG.from || !RG.to) { RG.from = iso(dayAt(-6)); RG.to = today; }
    var from = RG.from < PLAN_START ? PLAN_START : RG.from, to = RG.to > today ? today : RG.to, t = {}, days = [];
    for (var d = new Date(from + "T12:00:00"); iso(d) <= to && days.length < 120; d.setDate(d.getDate() + 1)) {
      var k = iso(d), pl = planOf(k), upto = k === today ? (new Date().getHours() * 60 + new Date().getMinutes()) : 1440, one = tally(pl, upto);
      tally(pl, upto, t); // today counts only what was due by now
      var p = 0, dn = 0, du = 0; for (var c in one) { p += one[c].plan; dn += one[c].done; du += one[c].due; }
      days.push({ k: k, plan: p, due: du, done: dn, own: pl.own });
    }
    var q = function (lbl, a, b) { return '<button type="button" class="btn btn--ghost btn--sm' + (RG.from === a && RG.to === b ? " is-on" : "") + '" data-rg="' + a + "|" + b + '">' + esc(lbl) + "</button>"; };
    var now = new Date(), wd = (now.getDay() + 1) % 7; // weeks start on Saturday
    var ws = iso(dayAt(-wd)), lws = iso(dayAt(-(wd + 7))), lwe = iso(dayAt(-(wd + 1)));
    var ms = today.slice(0, 8) + "01";
    var list = days.slice().reverse().map(function (x) {
      var base = x.k === today ? x.due : x.plan, pct = base ? Math.round(x.done / base * 100) : 0, dd = new Date(x.k + "T12:00:00");
      return '<li><button type="button" class="pvr-day" data-rg-day="' + x.k + '"><span>' + esc(T(DAY[dd.getDay()].en, DAY[dd.getDay()].ar) + " " + dd.getDate() + "/" + (dd.getMonth() + 1)) + (x.k === today ? " · " + esc(T("so far", "لحد دلوقتي")) : "") + "</span>" +
        '<i class="pvr-bar"><b style="width:' + Math.min(100, pct) + '%"></b></i><em>' + hm2(x.done) + " / " + hm2(base) + " · " + pct + "%</em></button></li>";
    }).join("");
    return '<details class="pvr-box pvr-range"' + (RG.open ? " open" : "") + ' data-rg-box><summary>📈 ' + esc(T("Plan vs real: weeks or any dates", "الخطة والحقيقة: أسابيع أو أي تواريخ")) + "</summary>" +
      '<div class="pvr-range__bar">' + q(T("This week", "الأسبوع ده"), ws, today) + q(T("Last week", "الأسبوع اللي فات"), lws, lwe) + q(T("Last 7 days", "آخر 7 أيام"), iso(dayAt(-6)), today) + q(T("This month", "الشهر ده"), ms, today) +
      '<label>' + esc(T("From", "من")) + ' <input type="date" data-rg-from value="' + RG.from + '"></label><label>' + esc(T("To", "لـ")) + ' <input type="date" data-rg-to value="' + RG.to + '"></label></div>' +
      (days.length ? pvrTable(t, true) + '<p class="muted pvr__note">' + esc(T(days.length + (days.length === 1 ? " day" : " days") + ". Today counts what was due by now. Tap a day to open it.", days.length + " يوم. النهارده محسوب لحد دلوقتي. دوس على أي يوم تفتحه.")) + '</p><ul class="pvr-days">' + list + "</ul>"
        : '<p class="muted">' + esc(T("Nothing to compare yet: the plan starts on 26 Nov.", "مفيش حاجة تتقارن لسه: الخطة بدأت 26 نوفمبر.")) + "</p>") + "</details>";
  }
  // clashes: a block of the day under a meeting or lesson (with its prep), or two meetings at once
  // work stops when the Isha block starts (7 PM in a Dubai winter, later in summer)
  // what counts as work for the three parts of the day: it never sits in Morning routine or Free time
  var WORK_PART = /^(office|fulljob|job|client|udacity|product|system|content|agents|biz|plan|learn)$/;
    function workEnd(dow) { var p = prayers(dow)[4]; return p ? p.from : 1140; }   // free time starts at Isha (owner, 2026-12-07)
  function clashes(dow) {
    var M = meetings(dow).filter(function (p) { return p.kind === "meet"; }), out = [];
    rowsOf(dow).forEach(function (x) {
      if (!x.from || !x.to || x._z) return;
      var a = mins(x.from), b = mins(x.to);
      M.forEach(function (p) { var pa = p.from - (p.prep || 0); if (a < p.to && b > pa) out.push({ x: x, p: p, a: a, b: b, pa: pa }); });
    });
    // the day's rules (owner, 2026-11-26): the morning routine ends before work at 7 AM; work is 7 AM – 7 PM; no work after 7 PM
    var WORKC = /^(office|job|client|udacity|product|system|content|agents|biz|plan)$/, rules = [], ishaRule = opt("isha");
    // owner, 2026-11-27: work is 7 AM until Isha, and never after it; a morning with the gym in it runs to 8:30
    var mIds = {}, mEnd = 510, wEnd = workEnd(dow); mdRows().forEach(function (x) { if (x.sec === "m") mIds[x.id] = 1; });
    rowsOf(dow).forEach(function (x) { if (mIds[x.id] && catOf(x) === "fitness") mEnd = 510; });
    rowsOf(dow).forEach(function (x) {
      if (!x.from || !x.to || x._z) return;
      var a = mins(x.from), b = mins(x.to);
      if (mIds[x.id] && b > mEnd) rules.push({ x: x, a: a, b: b, at: mEnd, morn: 1, why: T("Morning routine runs past " + ap(mEnd) + ", when work starts", "روتين الصبح داخل في وقت الشغل (بعد " + ap(mEnd) + ")") });
      else if (ishaRule && WORKC.test(catOf(x)) && b > wEnd) rules.push({ x: x, a: a, b: b, at: wEnd, why: T("Work after Isha", "شغل بعد العشا") });
    });
    M.forEach(function (p) { if (ishaRule && p.to > wEnd && WORKC.test(catOf(p))) rules.push({ p: p, a: p.from, b: p.to, why: T("A meeting after Isha", "ميعاد بعد العشا") }); });
    /* owner, 2026-12-15: "in masjid times no work or anything, even client work". A block may hold a prayer whole
       (it pauses for it, and its hours already leave it out), but nothing may start or end inside one, and no meeting
       may touch one. Islamic, sleep and masjid blocks are the prayer's own. */
    var PR = prayers(dow);
    /* owner, 2026-12-22: "no problem in part-time or anything: work, then pray, then continue". A block the prayer
       cuts into just pauses for it, like one that holds it whole; only meetings may not touch a prayer (rules above). */
    M.forEach(function (m) { PR.forEach(function (p) { if (m.from < p.to && m.to > p.from) rules.push({ p: m, a: m.from, b: m.to, why: T("A meeting in prayer time (" + p.en + " " + ap(p.from) + ")", "ميعاد في وقت الصلاة (" + p.ar + " " + ap(p.from) + ")") }); }); });
    var two = [];
    M.forEach(function (p, i) { M.slice(i + 1).forEach(function (r) { if (p.from < r.to && r.from < p.to) two.push([p, r]); }); });
    return { rows: out, two: two, rules: rules };
  }
  function clashBar() {
    var c = clashes(sel); if (!c.rows.length && !c.two.length && !c.rules.length) return "";
    var nAll = c.rows.length + c.two.length + c.rules.length;
    var ttl = function (p) { return T(p.en, p.ar).replace(/^📅 |^🎯 /, ""); };
    var fixable = c.rows.length + c.rules.filter(function (r) { return r.x; }).length;
    return '<div class="clash"><div class="clash__head"><b>⚠️ ' + esc(T(nAll + " clash" + (nAll > 1 ? "es" : "") + " on this day", "فيه " + nAll + " تعارض في اليوم ده")) + "</b>" +
      (fixable ? '<button type="button" class="btn btn--sm clash__auto" data-clash-auto>🪄 ' + esc(T("Auto-fix", "حلّها لوحدك")) + "</button>" : "") + "</div><ul>" +
      c.rows.map(function (r) {
        var keepBefore = r.pa - r.a, keepAfter = r.b - r.p.to, canTrim = Math.max(keepBefore, keepAfter) >= 15;
        return "<li><span>" + esc((r.x.text || T(r.x.en, r.x.ar))) + " <small>(" + ap(r.a) + "–" + ap(r.b) + ")</small> ✕ " + (r.pray ? "🕌 " : "") + esc(ttl(r.p)) + " <small>(" + ap(r.p.from) + "–" + ap(r.p.to) + (r.pray ? "" : esc(T(", prep from ", "، التحضير من ")) + ap(r.pa)) + ")</small></span>" +
          '<span class="clash__acts"><button type="button" class="btn btn--ghost btn--sm" data-clash="move" data-cid="' + esc(r.x.id) + '" data-pa="' + r.pa + '" data-pb="' + r.p.to + '">⏩ ' + esc(T("Move after it", "أجّلها لبعده") + " (" + ap(r.p.to) + ")") + "</button>" +
          (canTrim ? '<button type="button" class="btn btn--ghost btn--sm" data-clash="trim" data-cid="' + esc(r.x.id) + '" data-pa="' + r.pa + '" data-pb="' + r.p.to + '">✂️ ' + esc(keepBefore >= keepAfter ? T("Shorten: end at " + ap(r.pa), "قصّرها: تخلص " + ap(r.pa)) : T("Shorten: start at " + ap(r.p.to), "قصّرها: تبدأ " + ap(r.p.to))) + "</button>" : "") +
          '<button type="button" class="btn btn--ghost btn--sm" data-clash="drop" data-cid="' + esc(r.x.id) + '">✕ ' + esc(T("Skip it this day", "شيلها اليوم ده")) + "</button></span></li>";
      }).join("") +
      c.rules.map(function (r) {
        if (r.p) return "<li><span>⏰ " + esc(r.why) + ": " + esc(ttl(r.p)) + " <small>(" + ap(r.a) + "–" + ap(r.b) + ")</small></span><span class=\"muted\">" + esc(T("Move it in Clients or its calendar if you can.", "غيّره من العملاء أو الكالندر بتاعه لو ينفع.")) + "</span></li>";
        return "<li><span>⏰ " + esc(r.why) + ": " + esc(r.x.text || T(r.x.en, r.x.ar)) + " <small>(" + ap(r.a) + "–" + ap(r.b) + ")</small></span><span class=\"clash__acts\">" +
          (r.a < r.at - 10 ? '<button type="button" class="btn btn--ghost btn--sm" data-clash="end" data-cid="' + esc(r.x.id) + '" data-at="' + r.at + '">✂️ ' + esc(T("End at " + ap(r.at), "تخلص " + ap(r.at))) + "</button>" : "") +
          '<button type="button" class="btn btn--ghost btn--sm" data-clash="drop" data-cid="' + esc(r.x.id) + '">✕ ' + esc(T("Skip it this day", "شيلها اليوم ده")) + "</button></span></li>";
      }).join("") +
      c.two.map(function (pr) { return "<li><span>📅 " + esc(ttl(pr[0])) + " <small>(" + ap(pr[0].from) + ")</small> ✕ " + esc(ttl(pr[1])) + " <small>(" + ap(pr[1].from) + ")</small></span><span class=\"muted\">" + esc(T("Two appointments at once: move one in its calendar.", "ميعادين في نفس الوقت: غيّر واحد منهم من الكالندر بتاعه.")) + "</span></li>"; }).join("") +
      "</ul>" + (mode === "today" ? "" : '<p class="muted pvr__note">' + esc(T("Here a change moves the block in the week itself. To change only one day, open it in Today.", "هنا التغيير بيحرّك البلوك في الأسبوع نفسه. عشان تغيّر يوم واحد بس، افتحه من النهارده.")) + "</p>") + "</div>";
  }

  /* Auto-fix (owner, 2026-12-15: "for things like this add auto handle: show me what will happen and I approve").
     It works the fixes out on a copy, one block at a time (each fix can change the next clash), shows them
     before → after, and changes nothing until "Apply". Each block: move it whole to the nearest free time in its
     window (work: 7 AM to Isha), else keep the biggest piece that clashes with nothing, else skip it that day. */
  var AF = null, afEl = null, AF_WORK = /^(office|job|client|udacity|product|system|content|agents|biz|plan)$/;
  function afPlan() {
    var snap = JSON.stringify(W), ops = [], seen = {}, wEnd = workEnd(sel);
    try {
      ensureOv();
      for (var n = 0; n < 40; n++) {
        var c = clashes(sel), it = null;
        c.rows.concat(c.rules).some(function (r) { if (r.x && !seen[r.x.id]) { it = r; return true; } return false; });
        if (!it) break;
        seen[it.x.id] = 1; var x = find(it.x.id); if (!x || !x.from || !x.to) continue;
        var a = mins(x.from), b = mins(x.to), len = b - a, isW = AF_WORK.test(catOf(x));
        var lo = it.morn ? 300 : isW ? 420 : Math.max(300, a - 60), hi = it.morn ? it.at : isW ? wEnd : Math.min(1380, b + 60);   // a drive or a meal stays near its time
        var mt = meetings(sel).map(function (p) { return [p.from, p.to]; });
        var busy = mt.concat(prayers(sel).map(function (p) { return [p.from, p.to]; }),
          rowsOf(sel).filter(function (y) { return y.id !== x.id && y.from && y.to; }).map(function (y) { return [mins(y.from), mins(y.to)]; }));
        var free = function (s, e) { return busy.every(function (q) { return e <= q[0] || s >= q[1]; }); };
        var best = -1;
        for (var st = Math.ceil(lo / 5) * 5; st + len <= hi; st += 5) if (free(st, st + len) && (best < 0 || Math.abs(st - a) < Math.abs(best - a))) best = st;
        var op = { id: x.id, name: x.text || T(x.en, x.ar), a: a, b: b, why: it.p ? T("clashes with ", "بيتعارض مع ") + (it.pray ? "🕌 " : "") + T(it.p.en, it.p.ar).replace(/^📅 |^🎯 /, "") + " (" + ap(it.pa) + "–" + ap(it.p.to) + ")" : it.why };
        if (best >= 0) { op.kind = "move"; op.from = best; op.to = best + len; }
        else {
          // the biggest piece of [a, b] inside the window that no meeting (or its prep) covers
          var segs = [[Math.max(a, lo), Math.min(b, hi)]];
          var pq = prayers(sel).map(function (p) { return [p.from, p.to, 1]; });
          mt.concat(pq).forEach(function (q) { segs = [].concat.apply([], segs.map(function (g) { if (q[1] <= g[0] || q[0] >= g[1] || (q[2] && g[0] < q[0] && q[1] < g[1])) return [g]; return [[g[0], q[0]], [q[1], g[1]]].filter(function (h) { return h[1] > h[0]; }); })); });
          var big = segs.filter(function (g) { return g[1] > g[0]; }).sort(function (u, v) { return (v[1] - v[0]) - (u[1] - u[0]); })[0];
          if (big && big[1] - big[0] >= Math.max(5, Math.min(15, len / 2))) { op.kind = "trim"; op.from = big[0]; op.to = big[1]; }
          else {
            // the biggest free gap in the window, if it holds a useful piece of the block
            var gap = null;
            for (var g0 = Math.ceil(lo / 5) * 5; g0 < hi; g0 += 5) { if (!free(g0, g0 + 5)) continue; var g1 = g0 + 5; while (g1 < hi && g1 - g0 < len && free(g0, g1 + 5)) g1 += 5; if (!gap || g1 - g0 > gap[1] - gap[0]) gap = [g0, g1]; }
            if (gap && gap[1] - gap[0] >= Math.max(30, Math.min(60, len / 2))) { op.kind = "trim"; op.from = gap[0]; op.to = gap[1]; }
            else op.kind = "drop";
          }
        }
        if (op.kind === "drop") drop1(x.id); else { unanchor(x); x.from = hhmm(op.from); x.to = hhmm(op.to); }
        ops.push(op);
      }
      var c2 = clashes(sel), ttl = function (p) { return T(p.en, p.ar).replace(/^📅 |^🎯 /, ""); };
      var left = c2.rules.filter(function (r) { return r.p; }).map(function (r) { return r.why + ": " + ttl(r.p) + " (" + ap(r.a) + "–" + ap(r.b) + ")"; })
        .concat(c2.two.map(function (pr) { return T("Two appointments at once: ", "ميعادين في نفس الوقت: ") + ttl(pr[0]) + " ✕ " + ttl(pr[1]); }));
    } finally { W = JSON.parse(snap); }
    return { ops: ops, left: left, on: ops.map(function () { return true; }) };
  }
  function afOpen() {
    AF = afPlan();
    if (!afEl) {
      afEl = document.createElement("div"); afEl.className = "wz-wrap"; document.body.appendChild(afEl);
      afEl.addEventListener("click", function (e) {
        if (e.target === afEl || e.target.closest("[data-af-no]")) { afEl.hidden = true; AF = null; return; }
        if (e.target.closest("[data-af-yes]")) return afApply();
      });
      afEl.addEventListener("change", function (e) { var i = e.target.getAttribute("data-af-op"); if (i == null || !AF) return; AF.on[+i] = e.target.checked; afDraw(); });
    }
    afEl.hidden = false; afDraw();
  }
  function afDraw() {
    var n = AF.on.filter(Boolean).length, rng = function (f, t) { return ap(f) + "–" + ap(t); };
    var kind = { move: T("Move", "تتنقل"), trim: T("Shorten", "تتقصّر"), drop: T("Skip this day", "تتشال اليوم ده") };
    afEl.innerHTML = '<div class="wz af" role="dialog" aria-modal="true"><div class="wz__top"><b>🪄 ' + esc(T("Auto-fix · ", "حلّ التعارض · ") + dateOf(sel).toLocaleDateString(T("en-GB", "ar-EG"), { weekday: "short", day: "numeric", month: "short" })) + "</b></div>" +
      '<div class="wz__body"><p class="muted">' + esc(T("This is what will change. Nothing changes until you press Apply. Untick anything you don't want.", "ده اللي هيتغيّر. مفيش حاجة هتتغيّر غير لما تدوس تطبيق. شيل العلامة من أي حاجة مش عايزها.")) + "</p>" +
      (AF.ops.length ? '<ul class="af-list">' + AF.ops.map(function (o, i) {
        return '<li class="af-' + o.kind + (AF.on[i] ? "" : " is-off") + '"><label><input type="checkbox" data-af-op="' + i + '"' + (AF.on[i] ? " checked" : "") + "><span><b>" + esc(o.name) + "</b> <small>" + esc(o.why) + "</small><br>" +
          '<s>' + rng(o.a, o.b) + "</s> → <b>" + (o.kind === "drop" ? "✕ " + esc(kind.drop) : esc(kind[o.kind]) + ": " + rng(o.from, o.to)) + "</b></span></label></li>";
      }).join("") + "</ul>" : '<p>' + esc(T("Nothing here can be fixed automatically.", "مفيش حاجة هنا تتحل لوحدها.")) + "</p>") +
      (AF.left.length ? "<h4>" + esc(T("Still left (fix it in its calendar)", "هيفضل (غيّره من الكالندر بتاعه)")) + '</h4><ul class="af-left">' + AF.left.map(function (l) { return "<li>⏰ " + esc(l) + "</li>"; }).join("") + "</ul>" : "") +
      (mode === "today" ? "" : '<p class="muted pvr__note">' + esc(T("In My week this changes the week itself, every week on this day. To change one date only, do it in Today.", "في أسبوعي ده بيغيّر الأسبوع نفسه، كل أسبوع في اليوم ده. عشان تغيّر يوم واحد بس، اعمله من النهارده.")) + "</p>") +
      '</div><div class="wz__foot"><button type="button" class="btn btn--ghost" data-af-no>' + esc(T("Cancel", "إلغاء")) + '</button><button type="button" class="btn" data-af-yes' + (n ? "" : " disabled") + ">✅ " + esc(T("Apply " + n + " change" + (n === 1 ? "" : "s"), "طبّق " + n + " تغيير")) + "</button></div></div>";
  }
  function afApply() {
    if (!AF) return; ensureOv(); var done = 0;
    AF.ops.forEach(function (o, i) {
      if (!AF.on[i]) return; var x = find(o.id); if (!x) return;
      if (o.kind === "drop") drop1(o.id); else { unanchor(x); x.from = hhmm(o.from); x.to = hhmm(o.to); }
      done++;
    });
    afEl.hidden = true; AF = null; sfx && sfx("pop"); save(); render();
    note(T(done + " change" + (done === 1 ? "" : "s") + " applied ✓", "اتطبّق " + done + " تغيير ✓"));
  }

  function timePanel() {
    var head = function (inner) {
      return '<div class="tp__top"><button type="button" class="tp__toggle" data-tp-open aria-expanded="' + TP.open + '">📊 ' + esc(T("Where the time goes", "الوقت بيروح فين")) + ' <span aria-hidden="true">' + (TP.open ? "▾" : "▸") + "</span></button>" + (inner || "") + "</div>";
    };
    if (!TP.open) return '<section class="tp is-closed">' + head() + "</section>";
    var week = TP.scope === "week", got = {};
    if (week) ORDER.forEach(function (n) { var m = dayMinutes(n); for (var k in m) got[k] = (got[k] || 0) + m[k]; });
    else got = dayMinutes(sel);
    var all = week ? 7 * 1440 : 1440, scope = week ? T("the week's 168 h", "168 ساعة في الأسبوع") : T(DAY[sel].en + "'s 24 h", "24 ساعة يوم " + DAY[sel].ar);
    var entries = entriesOf(got);
    // the donut goes round the whole 24 h / 168 h, a group's parts side by side
    var R = 70, C = 2 * Math.PI * R, at = 0, segs = [];
    entries.forEach(function (e) {
      if (e.g && TP.shut[e.g.id]) segs.push({ n: e.n, c: CAT[e.kids[0]].c, tip: groupTip(e, got, all, scope), k: "g-" + e.g.id });
      else (e.g ? e.kids : [e.k]).forEach(function (k) { segs.push({ n: got[k], c: CAT[k].c, tip: tipOf(k, e.g, got[k], all, scope), k: k }); });
    });
    var arcs = segs.map(function (sg) {
      var len = sg.n / all * C, out = '<circle r="' + R + '" cx="90" cy="90" fill="none" stroke="' + sg.c + '" stroke-width="30" stroke-dasharray="' + len.toFixed(3) + " " + (C - len).toFixed(3) +
        '" stroke-dashoffset="' + (-at).toFixed(3) + '" data-tip="' + esc(sg.tip) + '" data-k="' + sg.k + '"></circle>';
      at += len; return out;
    }).join("");
    var worked = ["office", "job", "client", "udacity", "product", "system", "content", "agents", "biz"].reduce(function (n, k) { return n + (got[k] || 0); }, 0);
    var tabs = '<div class="tp__tabs" role="tablist">' +
      '<button type="button" role="tab" data-tp-scope="day" aria-selected="' + !week + '" class="' + (week ? "" : "is-on") + '">' + esc(T("Day", "اليوم")) + "</button>" +
      '<button type="button" role="tab" data-tp-scope="week" aria-selected="' + week + '" class="' + (week ? "is-on" : "") + '">' + esc(T("Week", "الأسبوع")) + "</button></div>";
    var sortLbl = { high: T("↓ Most first", "↓ الأكتر الأول"), low: T("↑ Least first", "↑ الأقل الأول"), type: T("☰ By type", "☰ حسب النوع") }[TP.sort];
    var anyOpen = GROUPS.some(function (g) { return !TP.shut[g.id]; });
    tabs = '<div class="tp__tools"><button type="button" class="tp__sort" data-tp-foldall="' + (anyOpen ? "shut" : "open") + '">' + esc(anyOpen ? T("▸ Fold all", "▸ اقفل الكل") : T("▾ Open all", "▾ افتح الكل")) + "</button>" +
      '<button type="button" class="tp__sort" data-tp-sort title="' + esc(T("Change the order", "غيّر الترتيب")) + '">' + esc(sortLbl) + "</button>" + tabs + "</div>";
    var top = Math.max.apply(null, entries.map(function (e) { return e.n; }).concat([1]));
    var line = function (cls, color, label, n, tip, k) {
      return '<div class="tp__row' + cls + '" style="--cat:' + color + ";--p:" + (n / top * 100).toFixed(1) + "%;--pn:" + (n / top).toFixed(3) + '" data-tip="'  + esc(tip) + '"' + (k ? ' data-k="' + k + '"' : "") + '><span><i></i>' + label + "</span><b>" + esc(howLong(0, n)) + "</b><b>" + esc(pct(n, all)) + "</b></div>";
    };
    var list = entries.map(function (e) {
      if (!e.g) return line("", CAT[e.k].c, CAT[e.k].ico + " " + esc(T(CAT[e.k].en, CAT[e.k].ar)), e.n, tipOf(e.k, null, e.n, all, scope), e.k);
      var shut = !!TP.shut[e.g.id];
      var head = line(" tp__row--group" + (shut ? " is-shut" : ""), CAT[e.kids[0]].c, '<em class="tp__fold" aria-hidden="true">' + (shut ? "▸" : "▾") + "</em>" + e.g.ico + " " + esc(T(e.g.en, e.g.ar)) + ' <small class="tp__count">' + e.kids.length + "</small>", e.n, groupTip(e, got, all, scope), "g-" + e.g.id)
        .replace('<div class="tp__row', '<div role="button" tabindex="0" aria-expanded="' + !shut + '" data-tp-group="' + e.g.id + '" class="tp__row');
      return '<div class="tp__group' + (shut ? " is-shut" : "") + '" data-g="' + e.g.id + '">' + head +
        (shut ? "" : e.kids.map(function (k) { return line(" tp__row--kid", CAT[k].c, CAT[k].ico + " " + esc(T(CAT[k].en, CAT[k].ar)), got[k], tipOf(k, e.g, got[k], all, scope), k); }).join("")) + "</div>";
    }).join("");
    return '<section class="tp">' + head(tabs) + '<div class="tp__body">' +
      '<div class="tp__chart"><svg viewBox="0 0 180 180" role="img" aria-label="' + esc(T("Hours per category", "الساعات لكل نوع")) + '"><g transform="rotate(-90 90 90)">' + arcs + "</g></svg>" +
        '<div class="tp__mid"><small>' + esc(week ? T("Week", "الأسبوع") : T(DAY[sel].en, DAY[sel].ar)) + "</small><b>" + (week ? "168h" : "24h") + '</b><span class="tp__mid-line"></span><em>' + esc(T("Work", "شغل")) + "</em><strong>" + esc(shortH(worked)) + "</strong><i>" + esc(pct(worked, all)) + "</i></div></div>" +
      '<div class="tp__list"><div class="tp__row tp__row--head"><span>' + esc(week ? T("This week · 168 h", "الأسبوع ده · 168 ساعة") : T(DAY[sel].en + " · 24 h", DAY[sel].ar + " · 24 ساعة")) + "</span><b>" + esc(T("Hours", "ساعات")) + "</b><b>%</b></div>" +
        list + "</div></div><div class=\"tp__tip\" role=\"tooltip\" hidden></div></section>";
  }
  // compact hours for tight places: 6h 24m
  function shortH(n) { var h = Math.floor(n / 60), m = n % 60; return (h ? h + "h" : "") + (h && m ? " " : "") + (m || !h ? m + "m" : ""); }
  function pct(n, all) { var p = n / all * 100; return (p >= 10 ? Math.round(p) : Math.round(p * 10) / 10) + "%"; }
  /* Live progress for Today: done against what was planned up to now, and a graph of the day
     (planned minutes building up as a dashed line, done minutes as a solid line, "now" marked).
     A tick counts the whole block, at the time it was ticked. */
  /* ⭐ Top 3 (owner, 2026-12-15): every day three things come first: 🕌 prayer and azkar · 🏋️ fitness · 🎥 media.
     A block belongs to one by its category, or by hand (x.top: "deen" | "fit" | "media", or "" for none).
     The toggle on a Top 3 ticks all its blocks of the day, and ticking all of them below turns it on.
     Progress: today per Top 3, and the quarter (from the plan start) for all blocks and for each Top 3. */
  var TOP3 = [
    { k: "deen", ico: "🕌", c: "#3AA682", en: "Prayer · azkar", ar: "الصلاة والأذكار", cats: ["deen"] },
    { k: "fit", ico: "🏋️", c: "#9CCC65", en: "Fitness", ar: "الرياضة", cats: ["fitness"] },
    { k: "media", ico: "🎥", c: "#4FB3BF", en: "Media", ar: "الميديا", cats: ["content"] }
  ];
  function topOf(x) {
    if (x && x.top != null) return TOP3.some(function (t) { return t.k === x.top; }) ? x.top : null;
    var c = x && x.kind === "pray" ? "deen" : catOf(x);
    for (var i = 0; i < TOP3.length; i++) if (TOP3[i].cats.indexOf(c) > -1) return TOP3[i].k;
    return null;
  }
  /* ⭐ on every block: keep its own category and also count it in a Top 3 (food → fitness, say) */
  function t3Pick(x) {
    var cur = x.top == null ? "auto" : x.top, t = topOf(x), td = TOP3.filter(function (q) { return q.k === t; })[0];
    return '<label class="t3-pick' + (td ? " is-on" : "") + '"' + (td ? ' style="--t3:' + td.c + '"' : "") + ' title="' + esc(T("Count it in a Top 3 (it keeps its own category)", "احسبه في أهم 3 (ويفضل بنوعه)")) + '"><span>' + (td ? "⭐" + td.ico : "☆") + "</span>" +
      '<select data-t3pick="' + x.id + '" aria-label="' + esc(T("Top 3", "أهم 3")) + '"><option value="auto"' + (cur === "auto" ? " selected" : "") + ">⭐ " + esc(T("By category", "حسب النوع")) + "</option>" +
      TOP3.map(function (q) { return '<option value="' + q.k + '"' + (cur === q.k ? " selected" : "") + ">" + q.ico + " " + esc(T("Also in " + q.en, "كمان في " + q.ar)) + "</option>"; }).join("") +
      '<option value=""' + (cur === "" ? " selected" : "") + ">✕ " + esc(T("Not in Top 3", "مش من أهم 3")) + "</option></select></label>";
  }
  function qStart() { var n = new Date(), q = iso(new Date(n.getFullYear(), Math.floor(n.getMonth() / 3) * 3, 1, 12)); return q < PLAN_START ? PLAN_START : q; }
  function quarterTally() {
    var today = iso(new Date()), nowM = new Date().getHours() * 60 + new Date().getMinutes(), all = { due: 0, done: 0 }, per = {};
    TOP3.forEach(function (t) { per[t.k] = { due: 0, done: 0 }; });
    for (var d = new Date(qStart() + "T12:00:00"); iso(d) <= today; d.setDate(d.getDate() + 1)) {
      var k = iso(d), pl = planOf(k), upto = k === today ? nowM : 1440;
      pl.items.forEach(function (x) {
        var dn = pl.done[x.id] ? x.b - x.a : 0, due = dn || Math.max(0, Math.min(upto, x.b) - x.a); // ticked early: it is due too
        if (!due && !dn) return;
        all.due += due; all.done += dn;
        if (x.top && per[x.top]) { per[x.top].due += due; per[x.top].done += dn; }
      });
    }
    return { all: all, per: per };
  }
  /* the day's own copy for any date (the Top 3 toggle in My week ticks today's real day) */
  function ovFor(k) { return fillDay(k, new Date(k + "T12:00:00").getDay()); }
  function top3Panel() {
    var key = mode === "today" ? todayKey() : iso(dateOf(sel)), isT = key === iso(new Date());
    var pl = planOf(key), can = mode === "today" ? viewOff <= 0 : isT, q = quarterTally();
    var dd = new Date(key + "T12:00:00"), dname = T(DAY[dd.getDay()].en, DAY[dd.getDay()].ar) + " " + dd.getDate();
    var pc = function (a, b) { return b ? Math.min(100, Math.round(a / b * 100)) : 0; };
    // (2026-12-21) only what has blocks on this day: no "Media 0 of 0" on a day without media
    var cards = TOP3.filter(function (t) { return pl.items.some(function (x) { return x.top === t.k; }); }).map(function (t) {
      var its = pl.items.filter(function (x) { return x.top === t.k; }), n = its.length, dn = its.filter(function (x) { return pl.done[x.id]; }).length;
      var on = n > 0 && dn === n, qq = q.per[t.k], p = pc(dn, n), plm = its.reduce(function (a, x) { return a + x.b - x.a; }, 0);
      return '<div class="t3' + (on ? " is-on" : "") + '" style="--t3:' + t.c + '">' +
        '<button type="button" class="t3__tog" data-top3="' + t.k + '" data-top3-key="' + key + '" aria-pressed="' + on + '"' + (can && n ? "" : " disabled") + ' title="' + esc(T("Tick all of it for this day", "علّم عليه كله اليوم ده")) + '"><i>' + (on ? "✓" : "") + "</i></button>" +
        '<div class="t3__b"><b>' + t.ico + " " + esc(T(t.en, t.ar)) + "</b><small>" + esc(T("Planned " + hm2(plm) + " · " + n + (n === 1 ? " block" : " blocks"), "متخطط " + hm2(plm) + " · " + n + " بلوك")) + "</small><small>" + esc(T(dn + " of " + n + " done", dn + " من " + n + " خلصوا")) + "</small>" +
        '<span class="t3__bar"><i style="width:' + p + '%"></i></span>' +
        '<small class="t3__q">' + esc(T("Quarter", "الربع")) + " <b>" + pc(qq.done, qq.due) + "%</b> · " + hm2(qq.done) + " / " + hm2(qq.due) + "</small></div></div>";
    }).join("");
    return '<section class="t3-box"><div class="t3-box__h"><b>⭐ ' + esc(isT ? T("Top 3 today", "أهم 3 النهارده") : T("Top 3 · " + dname, "أهم 3 · " + dname)) + "</b><span>" +
      esc(T("Quarter so far, all blocks", "الربع لحد دلوقتي، كل البلوكات")) + ' <b class="t3-box__all">' + pc(q.all.done, q.all.due) + '%</b><span class="t3__bar t3__bar--all"><i style="width:' + pc(q.all.done, q.all.due) + '%"></i></span></span></div>' +
      (cards ? '<div class="t3-grid">' + cards + "</div>" : '<p class="muted t3-note">' + esc(T("No Top 3 blocks on this day.", "مفيش بلوكات من أهم 3 اليوم ده.")) + "</p>") +
      (!can && mode !== "today" ? '<p class="muted t3-note">🕒 ' + esc(T("You can tick these on the day itself (today here, or any day in the Today tab).", "تقدر تعلّم عليهم في اليوم نفسه (النهارده هنا، أو أي يوم من تاب النهارده).")) + "</p>" : "") +
      '<p class="muted t3-note">' + esc(T("Turn one on and all its blocks below get ticked; tick them all below and it turns on. To put a block in a Top 3 (or take it out), edit it ✎.", "شغّل واحد وكل بلوكاته تحت تتعلّم؛ علّم عليهم كلهم تحت وهو يشتغل لوحده. عشان تحط بلوك في أهم 3 (أو تشيله)، عدّله ✎.")) + "</p></section>";
  }
  function progressPanel(groups, nowM) {
    var done = planOf(todayKey()).done, items = [];
    ["m", "w", "f"].forEach(function (k) { groups[k].forEach(function (g) {
      if (g.p && g.p.kind === "pray") items.push({ id: "pray:" + g.p.k, from: g.p.from, to: g.p.to });
      else if (g.x && g.x.from && g.x.to) items.push({ id: g.x.id, from: mins(g.x.from), to: mins(g.x.to) });
    }); });
    if (!items.length) return "";
    items.sort(function (a, b) { return a.from - b.from; });
    var len = function (x) { return Math.max(0, x.to - x.from); };
    var total = items.reduce(function (n, x) { return n + len(x); }, 0);
    var soFar = items.reduce(function (n, x) { return n + Math.max(0, Math.min(nowM, x.to) - x.from > 0 ? Math.min(nowM, x.to) - x.from : 0); }, 0);
    var did = items.filter(function (x) { return done[x.id]; }), doneMin = did.reduce(function (n, x) { return n + len(x); }, 0);
    var dueBlocks = items.filter(function (x) { return x.to <= nowM; }).length;
    var pctDay = total ? Math.round(doneMin / total * 100) : 0, pace = soFar ? doneMin / soFar : 1;
    var mood = !soFar ? T("The day hasn't started yet", "اليوم لسه ما بدأش") : pace >= 0.9 ? T("✅ On track", "✅ ماشي تمام") : pace >= 0.6 ? T("🟡 A bit behind", "🟡 متأخر شوية") : T("🔴 Behind: pick the next block and start", "🔴 متأخر: خد البلوك الجاي وابدأ");
    // the graph
    var t0 = items[0].from, t1 = Math.max.apply(null, items.map(function (x) { return x.to; })), W2 = 600, H2 = 150, pad = 8;
    var X = function (t) { return pad + (t - t0) / Math.max(1, t1 - t0) * (W2 - 2 * pad); };
    var Y = function (m) { return H2 - pad - m / Math.max(1, total) * (H2 - 2 * pad); };
    var planPts = [], step = 15;
    for (var t = t0; t <= t1 + step; t += step) {
      var tt = Math.min(t, t1), m = items.reduce(function (n, x) { return n + Math.max(0, Math.min(tt, x.to) - x.from > 0 ? Math.min(tt, x.to) - x.from : 0); }, 0);
      planPts.push(X(tt).toFixed(1) + "," + Y(m).toFixed(1));
    }
    var ticks = did.map(function (x) { return { at: typeof done[x.id] === "number" ? done[x.id] : x.to, m: len(x) }; }).sort(function (a, b) { return a.at - b.at; });
    var acc = 0, donePts = [X(t0).toFixed(1) + "," + Y(0).toFixed(1)];
    ticks.forEach(function (k) { var at = Math.max(t0, Math.min(t1, k.at)); donePts.push(X(at).toFixed(1) + "," + Y(acc).toFixed(1)); acc += k.m; donePts.push(X(at).toFixed(1) + "," + Y(acc).toFixed(1)); });
    var endAt = Math.max(t0, Math.min(t1, nowM)); donePts.push(X(endAt).toFixed(1) + "," + Y(acc).toFixed(1));
    var hrs = []; for (var h = Math.ceil(t0 / 60) * 60; h <= t1; h += 180) hrs.push(h);
    var svg = '<svg class="pg__graph" viewBox="0 0 ' + W2 + " " + H2 + '" preserveAspectRatio="none" role="img" aria-label="' + esc(T("Planned and done through the day", "المتخطط والمتعمل على مدار اليوم")) + '">' +
      '<polyline points="' + planPts.join(" ") + '" class="pg__plan"/>' +
      '<polyline points="' + donePts.join(" ") + '" class="pg__done"/>' +
      (nowM > t0 && nowM < t1 ? '<line x1="' + X(nowM).toFixed(1) + '" x2="' + X(nowM).toFixed(1) + '" y1="0" y2="' + H2 + '" class="pg__now"/>' : "") + "</svg>" +
      '<div class="pg__hours">' + hrs.map(function (h) { return '<span style="left:' + ((h - t0) / Math.max(1, t1 - t0) * 100).toFixed(1) + '%">' + esc(ap(h).replace(":00", "")) + "</span>"; }).join("") + "</div>";
    return '<section class="pg"><div class="pg__top"><b>📈 ' + esc(T("Today's progress", "تقدّم النهارده")) + "</b><span>" + esc(mood) + "</span></div>" +
      '<div class="pg__nums">' +
        "<div><small>" + esc(T("Done", "خلصت")) + "</small><strong>" + did.length + "<i> / " + items.length + "</i></strong><em>" + esc(T("blocks", "بلوك")) + "</em></div>" +
        "<div><small>" + esc(T("Of the day", "من اليوم")) + "</small><strong>" + pctDay + "%</strong><em>" + esc(howLong(0, doneMin) + T(" of ", " من ") + howLong(0, total)) + "</em></div>" +
        "<div><small>" + esc(T("Should be done by now", "المفروض لحد دلوقتي")) + "</small><strong>" + esc(shortH(soFar)) + "</strong><em>" + esc(T(dueBlocks + " blocks ended", "خلص وقت " + dueBlocks + " بلوك")) + "</em></div>" +
      "</div>" +
      '<div class="pg__bar"><i style="width:' + Math.min(100, pctDay) + '%"></i><b style="left:' + (total ? Math.min(100, soFar / total * 100) : 0).toFixed(1) + '%" title="' + esc(T("where you should be now", "المفروض تكون فين دلوقتي")) + '"></b></div>' +
      '<div class="pg__chart">' + svg + '</div><p class="pg__legend"><span class="pg__k pg__k--plan"></span>' + esc(T("planned", "المتخطط")) + ' <span class="pg__k pg__k--done"></span>' + esc(T("done (tick ○ on a block)", "اللي خلص (علّم ○ على البلوك)")) + "</p></section>";
  }
  // in the office: how much is the part-time job and how much is my own work
  function officeSplit() {
    var off = 0, mine = 0;
    work().forEach(function (x) { if (!x.from || !x.to || mins(x.from) < 600 || mins(x.to) > 1140) return; var n = mins(x.to) - mins(x.from); if (/lunch|food|غدا|أكل/i.test(x.en || "")) return; if (catOf(x) === "office") off += n; else mine += n; });
    return off || mine ? T("  ·  part-time " + howLong(0, off) + " · mine " + howLong(0, mine), "  ·  البارت تايم " + howLong(0, off) + " · بتاعي " + howLong(0, mine)) : "";
  }
  // the day line says what kind of evening it is: gym, sport or off
  function gymNote() {
    var f = mdRows().filter(function (x) { return onDay(x, sel) && catOf(x) === "fitness"; })[0] || (W.days[tpl(sel)] || []).filter(function (x) { return catOf(x) === "fitness"; })[0];
    var days = function (re) { return ORDER.filter(function (n) { return W.myday.filter(function (x) { return x.on && onDay(x, n); }).concat(W.days[tpl(n)] || []).some(function (x) { return catOf(x) === "fitness" && re.test(x.en || ""); }); }).map(function (n) { return T(DAY[n].en, DAY[n].ar); }).join(" · "); };
    if (f) return "<b>" + esc((/sport/i.test(f.en) ? "⚽ " + T("Sport day: ", "يوم رياضة: ") : "🏋️ " + T("Gym day: ", "يوم جيم: ")) + ap(f.from) + " · " + howLong(f.from, f.to)) + "</b>";
    return esc("🛋️ " + T("Rest from sport today (gym: " + days(/gym/i) + " · sport: " + days(/sport/i) + ")", "راحة من الرياضة النهارده (جيم: " + days(/gym/i) + " · رياضة: " + days(/sport/i) + ")"));
  }
  /* The week in hours (owner, 2026-12-07: "a clear weekly table with daily hours and weekly totals"):
     work categories by day, Monday to Sunday, from the week itself, prayer time taken out; the target is
     the 72 h week. Edits to the week show here straight away. */
  var HT_PART = [["office", 24], ["content", 10.75], ["product", 4.08], ["system", 6.33], ["learn", 6]];
  var HT = HT_PART;
  /* targets a week for the mode in use: part-time keeps its own rows; the others come from the plan's hours a day × 6 */
  function htNow(m) {
    m = m || modeOf(); var md = MODES.filter(function (x) { return x.k === m; })[0];
    var h = phaseHours(md.p), r = [], nd = WK.filter(function (d) { return d !== offDay(); }).length;
    if (+h.job) r.push([m === "full" ? "fulljob" : "office", (+h.job || 0) * nd]);
    r.push(["bizall", (+h.biz || 0) * nd, ["product", "system", "plan", "biz"]], ["content", (+h.brand || 0) * nd], ["learn", (+h.learn || 0) * nd]);
    ((W.wzPlan && W.wzPlan[m]) || []).forEach(function (x) { if (!r.some(function (y) { return y[0] === x[0] || (y[2] || []).indexOf(x[0]) > -1; }) && CAT[x[0]]) r.push([x[0], x[1]]); });
    return r;
  }
  function rowKey(c) { for (var i = 0; i < HT.length; i++) if ((HT[i][2] || [HT[i][0]]).indexOf(c) > -1) return HT[i][0]; return null; }
  function hoursTable() {
    var h = function (m) { m = Math.round(m); if (!m) return "–"; var H = Math.floor(m / 60), M = m % 60; return M ? H + ":" + ("0" + M).slice(-2) : String(H); };
    var per = {}, tot = {}, dayTot = {};
    HT = htNow();
    WK.forEach(function (n) {
      var map = {}, P = prayers(n);
      W.myday.filter(function (x) { return onDay(x, n); }).concat(W.days[tpl(n)] || []).forEach(function (x) {
        if (!x.from || !x.to || x._z) return; var c = rowKey(catOf(x)); if (!c) return;
        for (var m = mins(x.from); m < mins(x.to); m++) if (!P.some(function (p) { return m >= p.from && m < p.to; })) map[m] = c;
      });
      per[n] = {}; dayTot[n] = 0;
      for (var k in map) { per[n][map[k]] = (per[n][map[k]] || 0) + 1; tot[map[k]] = (tot[map[k]] || 0) + 1; dayTot[n]++; }
    });
    var all = WK.reduce(function (a, n) { return a + dayTot[n]; }, 0), goal = HT.reduce(function (a, r) { return a + r[1]; }, 0);
    var mark = function (got, want) { return Math.abs(got - want * 60) <= 6 ? " is-ok" : " is-off"; };
    return '<section class="wkh"><h3>📅 ' + esc(T("The week in hours", "الأسبوع بالساعات")) + '</h3><div class="wkh__scroll"><table><thead><tr><th></th>' +
      WK.map(function (n) { return '<th class="' + (n === todayDow() ? "is-today" : "") + '">' + esc(T(DAY[n].en, DAY[n].ar)) + "</th>"; }).join("") +
      "<th>" + esc(T("Week", "الأسبوع")) + "</th><th>" + esc(T("Target", "الهدف")) + "</th></tr></thead><tbody>" +
      HT.map(function (r) {
        var c = r[0];
        return '<tr style="--cat:' + CAT[c].c + '"><th>' + CAT[c].ico + " " + esc(T(CAT[c].en, CAT[c].ar).replace(/ ·.*| \(.*/, "")) + "</th>" +
          WK.map(function (n) { return "<td>" + h(per[n][c] || 0) + "</td>"; }).join("") +
          '<td class="wkh__sum' + mark(tot[c] || 0, r[1]) + '">' + h(tot[c] || 0) + "</td><td>" + h(r[1] * 60) + "</td></tr>";
      }).join("") +
      '<tr class="wkh__total"><th>' + esc(T("Total", "المجموع")) + "</th>" + WK.map(function (n) { return "<td>" + h(dayTot[n]) + "</td>"; }).join("") +
      '<td class="wkh__sum' + mark(all, goal) + '">' + h(all) + "</td><td>" + h(goal * 60) + "</td></tr></tbody></table></div>" +
      '<p class="muted">' + esc(T("Hours (h:mm) from the week's blocks, prayer time not counted. Green: on target.", "الساعات (ساعة:دقيقة) من بلوكات الأسبوع، من غير وقت الصلاة. الأخضر: مظبوط على الهدف.")) + "</p></section>";
  }
  /* The day after the essentials (owner, 2026-12-22): "sleep 6:30, up by Fajr; free time one hour after Isha;
     Islamic 30 min a prayer with the iqama, 2.5 h a day; fitness 1.5 h, 3 gym days and sport on the weekend;
     food 3 meals of 30 min; wife, family and friends inside the free hours; the weekend is all off; getting
     ready and the way 30 min each way. I want to see, by my situation and day, how many hours are left."
     The essentials are fixed (ESS); a gym day is a work day with a fitness block in the week; the way to work
     was dropped (owner, later the same day). What is left is set against the plan's hours.
     Free time (owner, same day): "from one hour after Isha until the time of sleeping", so it follows the
     prayer times: bed = that day's Fajr − 6:30, free = bed − (Isha + 1.5 h). */
  // owner, 2026-12-22 (later): no "getting ready & the way" row; free time starts 1.5 h after Isha
  var ESS = { sleep: 390, deen: 150, food: 90, afterIsha: 90, fitness: 90 };
  /* owner, 2026-12-22: "I can edit the essentials, the total has to stay the same hours; a default button that,
     once approved, goes back to the default I have now". W.essSet keeps only what was changed. */
  var ESS_DEF = { sleep: 390, pray: 30, meal: 30, fitness: 90, afterIsha: 90 };
  var ESS_LIM = { sleep: [300, 540, 15], pray: [15, 45, 5], meal: [15, 60, 5], fitness: [30, 180, 15], afterIsha: [30, 180, 15] };
  function restTable() {
    var h = function (m) { var neg = m < 0; m = Math.abs(Math.round(m)); if (!m) return "–"; var H = Math.floor(m / 60), M = m % 60; return (neg ? "−" : "") + H + ":" + ("0" + M).slice(-2); };
    var md = modeOf(), off = offDay(), work = WK.filter(function (d) { return d !== off; });
    var plan = htNow(md).reduce(function (a, r) { return a + r[1]; }, 0) * 60 / work.length;
    var gymOn = function (n) { return (W.days[tpl(n)] || []).concat(W.myday.filter(function (x) { return onDay(x, n); })).some(function (x) { return catOf(x) === "fitness"; }); };
    var col = {};
    var deenOf = function (n) {
      var m = {}, add = function (a, b) { for (var i = Math.max(0, a); i < Math.min(1440, b); i++) m[i] = 1; };
      prayers(n).forEach(function (p) { add(p.from, p.to); });
      anchorRows(W.myday.filter(function (x) { return onDay(x, n); }).concat(W.days[tpl(n)] || []), n).forEach(function (x) { if (x.from && x.to && !x._z && catOf(x) === "deen") add(mins(x.from), mins(x.to)); });
      return Object.keys(m).length;
    };
    WK.forEach(function (n) {
      // owner, 2026-12-22: "make sure the real timing is the same as my week hours": Islamic time is what the day
      // really holds, the five prayers (30 min, Jumu'ah 35) and the azkar, each minute once
      /* sleep as the calendar day really holds it: midnight to waking up, and bed to midnight (bed comes from tomorrow's
         Fajr, waking from today's), so it is a few minutes off 6:30 and those minutes are not work time */
      var Pn = prayers(n), bedN = Math.min(1439, prayers((n + 1) % 7)[0].at - E("sleep") + 1440);
      var wakeN = anchorRows(W.myday.filter(function (x) { return onDay(x, n); }).concat(W.days[tpl(n)] || []), n).reduce(function (a, x) { return x.from && !x._z ? Math.min(a, mins(x.from)) : a; }, Pn[0].from);
      var isOff = n === off, c = { sleep: wakeN + 1440 - bedN, deen: deenOf(n), food: 3 * E("meal"), fitness: isOff || gymOn(n) ? E("fitness") : 0 };
      var used = c.sleep + c.deen + c.food + c.fitness;
      // bed: 6:30 before the NEXT morning's Fajr, the same as the free-time block on the day itself
      c.free = isOff ? 1440 - used : Math.max(0, bedN - (Pn[4].at + E("afterIsha"))); c.ess = used + (isOff ? 0 : c.free);
      // owner: "if the time left is 9:20, make it 9" — down to the half hour; the cut minutes are slack
      c.raw = isOff ? 0 : 1440 - c.ess; c.left = Math.floor(c.raw / 30) * 30; c.slack = c.raw - c.left; c.plan = isOff ? 0 : plan; c.spare = isOff ? 0 : c.left - plan; c.off = isOff;
      col[n] = c;
    });
    var sum = function (k) { return WK.reduce(function (a, n) { return a + col[n][k]; }, 0); };
    var PT = prayers(todayDow()), fajr = PT[0].at, bed = (fajr - E("sleep") + 1440) % 1440, freeAt = PT[4].at + E("afterIsha");
    var ROWS = [
      ["sleep", "😴", T("Sleep · " + h(E("sleep")) + " a night, up by Fajr (in the day: midnight to waking + bed to midnight)", "نوم · " + h(E("sleep")) + " في الليلة، بتصحى الفجر (في اليوم: من نص الليل للصحيان + من النوم لنص الليل)")],
      ["deen", "🕌", T("Islamic · 5 prayers × " + E("pray") + " min with iqama (Jumu'ah 35) + azkar", "دين · 5 صلوات × " + E("pray") + " دقيقة بالإقامة (الجمعة 35) + الأذكار")],
      ["food", "🍽️", T("Food · 3 meals × " + E("meal") + " min", "أكل · 3 وجبات × " + E("meal") + " دقيقة")],
      ["free", "🌿", T("Free · " + (E("afterIsha") / 60) + " h after Isha until bed · partner, family, friends", "حر · من بعد العشا بـ" + (E("afterIsha") / 60) + " ساعة لحد النوم · شريك الحياة والعيلة والصحاب")],
      ["fitness", "🏋️", T("Fitness · gym days + sport on the day off", "رياضة · أيام الجيم + رياضة يوم الإجازة")]
    ];
    var head = WK.map(function (n) { return '<th class="' + (n === todayDow() ? "is-today" : "") + '">' + esc(T(DAY[n].en, DAY[n].ar)) + (col[n].off ? "<small>" + esc(T("off", "إجازة")) + "</small>" : col[n].fitness ? "<small>🏋️</small>" : "") + "</th>"; }).join("");
    var line = function (cls, cat, label, k, week, perDay) {
      return '<tr class="' + cls + '"' + (cat ? ' style="--cat:' + cat + '"' : "") + "><th>" + label + "</th>" +
        WK.map(function (n) { return "<td" + (k === "spare" && col[n][k] < 0 ? ' class="is-short"' : "") + ">" + (col[n].off && /left|plan|spare|slack/.test(k) ? esc(T("off", "إجازة")) : h(col[n][k])) + "</td>"; }).join("") +
        '<td class="wkh__sum' + (k === "spare" && /^−/.test(week) ? " is-short" : "") + '">' + week + "</td><td" + (k === "spare" && /^−/.test(perDay) ? ' class="is-short"' : "") + ">" + perDay + "</td></tr>";
    };
    var left = sum("left"), planW = plan * work.length, spare = left - planW;
    var hm0 = function (m) { var H = Math.floor(m / 60), M = m % 60; return H + ":" + ("0" + M).slice(-2); };
    var EDN = [["sleep", "😴", T("Sleep", "نوم")], ["pray", "🕌", T("Each prayer", "كل صلاة")], ["meal", "🍽️", T("Each meal (×3)", "كل وجبة (×3)")], ["fitness", "🏋️", T("Gym / sport", "جيم / رياضة")], ["afterIsha", "🌿", T("Free starts after Isha +", "الحر يبدأ بعد العشا بـ")]];
    var changed = W.essSet && Object.keys(W.essSet).length;
    var editor = ESSEDIT ? '<div class="wkr__edit">' + EDN.map(function (e) {
        var v = E(e[0]), L = ESS_LIM[e[0]];
        return '<span class="wkr__ed' + (v !== ESS_DEF[e[0]] ? " is-changed" : "") + '">' + e[1] + " " + esc(e[2]) + ' <button type="button" class="iconbtn" data-ess="' + e[0] + '|-1"' + (v <= L[0] ? " disabled" : "") + ' aria-label="' + esc(T("less", "أقل")) + '">−</button><b>' + hm0(v) + '</b><button type="button" class="iconbtn" data-ess="' + e[0] + '|1"' + (v >= L[1] ? " disabled" : "") + ' aria-label="' + esc(T("more", "أكتر")) + '">+</button></span>';
      }).join("") + "<small class=\"muted\">" + esc(T("Every day stays 24 h: what the essentials take or give comes out of or goes to the work time below, and the cards follow.", "كل يوم بيفضل 24 ساعة: اللي الأساسيات تاخده أو تسيبه بييجي من وقت الشغل تحت أو يروحله، والكروت بتمشي وراه.")) + "</small></div>" : "";
    return '<section class="wkh wkr wlight"><div class="wkr__head"><h3>⏳ ' + esc(T("Your day after the essentials", "يومك بعد الأساسيات")) + "</h3>" +
      '<span class="wkr__acts"><button type="button" class="btn btn--ghost btn--sm" data-ess-edit>' + (ESSEDIT ? "✓ " + esc(T("Done", "تمام")) : "✎ " + esc(T("Edit the essentials", "عدّل الأساسيات"))) + "</button>" +
      (changed || (W.cardOv && W.cardOv[modeOf()] && Object.keys(W.cardOv[modeOf()]).length) ? '<button type="button" class="btn btn--ghost btn--sm" data-ess-default>↺ ' + esc(T("Default", "الافتراضي")) + "</button>" : "") + "</span></div>" + editor +
      '<p class="wkr__sum">' + esc(T("Left for work this week: " + h(left) + " h · your plan asks " + h(planW) + " h · ", "فاضل للشغل في الأسبوع: " + h(left) + " ساعة · خطتك بتطلب " + h(planW) + " · ")) +
        '<b class="' + (spare >= 0 ? "is-ok" : "is-short") + '">' + esc(spare === 0 ? T("exactly on target", "مظبوط على الخطة") : spare > 0 ? T(h(spare) + " h spare", "زيادة " + h(spare)) : T(h(-spare) + " h short", "ناقص " + h(-spare))) + "</b></p>" +
      '<div class="wkh__scroll"><table><thead><tr><th></th>' + head + "<th>" + esc(T("Week", "الأسبوع")) + "</th><th>" + esc(T("Work day", "يوم الشغل")) + "</th></tr></thead><tbody>" +
      ROWS.map(function (r) {
        var cc = CAT[r[0] === "free" ? "rest" : r[0]];
        return line("", cc.c, esc(r[1] + " " + r[2]), r[0], h(sum(r[0])), h(work.reduce(function (a, n) { return a + col[n][r[0]]; }, 0) / work.length));
      }).join("") +
      line("wkh__total", "", esc(T("Essentials", "مجموع الأساسيات")), "ess", h(sum("ess")), h(work.reduce(function (a, n) { return a + col[n].ess; }, 0) / work.length)) +
      line("wkr__slack", "", "🛟 " + esc(T("Slack (to the half hour)", "احتياطي (للتقريب لنص ساعة)")), "slack", h(sum("slack")), h(sum("slack") / work.length)) +
      line("wkr__left", "var(--ac)", "⏳ " + esc(T("Left for work (½ h)", "فاضل للشغل (لأقرب نص ساعة)")), "left", h(left), h(left / work.length)) +
      line("wkr__plan", "", esc(T("Your plan asks", "خطتك بتطلب")), "plan", h(planW), h(plan)) +
      line("wkr__spare", "", esc(T("Spare (+) or short (−)", "زيادة (+) أو ناقص (−)")), "spare", h(spare), h(spare / work.length)) +
      '<tr class="wkr__total"><th>🧮 ' + esc(T("Day total: essentials + slack + work", "مجموع اليوم: الأساسيات + الاحتياطي + الشغل")) + "</th>" + WK.map(function (n) { var c = col[n]; return "<td>" + h(c.off ? c.ess + c.free : c.ess + c.slack + c.left) + "</td>"; }).join("") + "<td></td><td></td></tr>" +
      "</tbody></table></div>" +
      '<p class="muted">' + esc(T("Essentials (h:mm). Today: free from " + ap(hhmm(freeAt)) + " (Isha + 1:30), bed by " + ap(hhmm(bed)) + " (Fajr " + ap(hhmm(fajr)) + " − 6:30). Free time follows the prayer times. A gym day is a work day with a fitness block in your week.",
        "الأساسيات (ساعة:دقيقة). النهارده: الوقت الحر من " + ap(hhmm(freeAt)) + " (العشا + ساعة ونص)، وتنام " + ap(hhmm(bed)) + " (الفجر " + ap(hhmm(fajr)) + " − 6:30). الوقت الحر بيتغير مع مواعيد الصلاة. يوم الجيم هو يوم شغل فيه بلوك رياضة في أسبوعك.")) + "</p></section>" +
      cardsOf(col, h);
  }
  /* owner, 2026-12-22: "I have to see a toggle for all of that, below the hours, on my choice now (full-time,
     part-time…); I can see all, but toggled". The situation in use is shown first; the others are a tap away.
     "Check my week logic and do it inside Time": the week's own blocks can be built from the cards. */
  var cardView = null, CARDEDIT = false, ESSEDIT = false;
  function cardsOf(col, h) {
    var html = {}; MODES.forEach(function (m) { html[m.k] = splitTable(m, col, h); });
    var v = cardView && html[cardView] ? cardView : modeOf();
    var sw = '<div class="wcards__switch" role="tablist">' + MODES.map(function (m) {
      return '<button type="button" role="tab" class="wcards__opt' + (m.k === v ? " is-on" : "") + '" data-cardview="' + m.k + '" aria-selected="' + (m.k === v) + '">' + m.ico + " " + esc(T(m.en, m.ar)) +
        (m.k === modeOf() ? " <small>" + esc(T("· mine now", "· حالتي دلوقتي")) + "</small>" : "") + "</button>";
    }).join("") + "</div>";
    var act = v === modeOf()
      ? '<div class="wcards__acts"><button type="button" class="btn btn--ghost btn--sm" data-cards-edit>' + (CARDEDIT ? "✓ " + esc(T("Done", "تمام")) : "✎ " + esc(T("Edit the hours", "عدّل الساعات"))) + "</button>" +
        '<button type="button" class="btn btn--primary btn--sm" data-cards-build>🧩 ' + esc(T("Build my week from these cards", "ابني أسبوعي من الكروت دي")) + "</button>" +
        (W.cardsBak && W.cardsBak.mode === modeOf() ? '<button type="button" class="btn btn--ghost btn--sm" data-cards-undo>↶ ' + esc(T("Back to the week before", "رجّع الأسبوع اللي قبلها")) + "</button>" : "") +
        realLine() + "</div>"
      : '<p class="muted wcards__peek">' + esc(T("Only a look: your situation now is ", "للفرجة بس: حالتك دلوقتي ")) + esc(T(MODES.filter(function (m) { return m.k === modeOf(); })[0].en, MODES.filter(function (m) { return m.k === modeOf(); })[0].ar)) + "</p>";
    return '<p class="week__kicker">' + esc(T("Click a day to see its whole schedule", "دوس على أي يوم تشوف جدوله كله")) + "</p>" + sw + html[v] + act;
  }
  /* The week from the cards: on every work day the job, learning and the day's focus (its steps) fill the time
     that is not an essential or a kept block, in that order: learning, the job, then the focus. Prayers, sleep,
     food, sport, the morning routine and the free time after Isha are kept as they are; the off day too. */
  // a coloured label: the name and its hours (owner, 2026-12-22: "instead of ',' make a colour background for the label")
  function pill(c, txt, m) { return '<span class="hpill" style="--cat:' + c + '">' + esc(txt) + (m != null ? " <b>" + Math.floor(m / 60) + ":" + ("0" + (m % 60)).slice(-2) + "</b>" : "") + "</span>"; }
  function partPills(d) {
    var S0 = { brand: CAT.content.c, biz: CAT.bizall.c };
    return dayParts(d).map(function (p) { return pill(S0[p.side], SUB[p.k][0] + " " + T(SUB[p.k][1], SUB[p.k][2]), p.m); }).join("");
  }
  function cardPills(n) {
    var S = SHARED[modeOf()], d = S && S.by[n]; if (!d) return "";
    var full = modeOf() === "full", cat = { job: full ? "fulljob" : "office", biz: "bizall", brand: "content", learn: "learn" };
    return '<span class="hpills">' + ["job", "learn"].filter(function (x) { return d[x]; }).map(function (x) {
      return pill(CAT[cat[x]].c, x === "job" ? (full ? T("Job", "الوظيفة") : T("Part-time", "البارت تايم")) : T("Learning", "تعلّم"), d[x]); }).join("") + partPills(d) + "</span>";
  }
  function cardLine(n) {
    var S = SHARED[modeOf()], d = S && S.by[n]; if (!d) return "";
    var full = modeOf() === "full", h = function (m) { var H = Math.floor(m / 60), M = m % 60; return H + ":" + ("0" + M).slice(-2); };
    var parts = ["job", "biz", "brand", "learn"].filter(function (x) { return d[x]; }).map(function (x) {
      var dp = x === "biz" || x === "brand" ? dayParts(d).filter(function (p) { return p.side === x; }).map(function (p) { return T(SUB[p.k][1], SUB[p.k][2]) + " " + h(p.m); }).join(", ") : "";
      return (x === "job" ? (full ? T("Job", "الوظيفة") : T("Part-time", "البارت تايم")) : x === "biz" ? T("Business", "بيزنس") : x === "brand" ? T("Media", "ميديا") : T("Learning", "تعلّم")) + " " + h(d[x]) + (dp ? " (" + dp + ")" : ""); });
    var st = (d.steps || []).map(function (x) { return x[0] + " " + T(x[1], x[2]); }).join(" + ");
    return (st ? st + " · " : "") + parts.join(" · ");
  }
  function stepCat(st) { return st === ST.system ? "system" : st === ST.product || st === ST.both ? "product" : "content"; }
  function realLine() {
    var rv = realVsCards(), h = function (m) { var H = Math.floor(m / 60), M = m % 60; return H + ":" + ("0" + M).slice(-2); };
    var nm = { job: T("Job", "الشغل"), learn: T("Learning", "تعلّم"), biz: T("Business", "بيزنس"), brand: T("Media", "ميديا") };
    if (rv && !rv.length) return '<small class="wcards__real is-ok">✓ ' + esc(T("Your real days match these cards, minute by minute", "أيامك الحقيقية زي الكروت دي بالدقيقة")) + "</small>";
    if (!rv) return "";
    var why = rv.slice(0, 4).map(function (x) { return T(DAY[x.n].en, DAY[x.n].ar) + ": " + x.off.map(function (o) { return nm[o[0]] + " " + h(o[1]) + " / " + h(o[2]); }).join(", ") + (x.meet ? " (" + T("a meeting", "ميعاد") + ")" : ""); }).join(" · ");
    return '<small class="wcards__real">' + esc(W.cardsAt && W.cardsAt[modeOf()]
      ? T("Real days off the cards (real / card): ", "أيام مختلفة عن الكروت (الحقيقي / الكارت): ")
      : T("Your real days don't follow these cards yet (real / card): ", "أيامك الحقيقية لسه مش ماشية على الكروت (الحقيقي / الكارت): ")) + esc(why) + (rv.length > 4 ? " …" : "") + "</small>";
  }
  function buildFromCards() {
    var S = SHARED[modeOf()]; if (!S) return 0;
    var md = MODES.filter(function (m) { return m.k === modeOf(); })[0], jobCat = md.k === "full" ? "fulljob" : "office";
    var h = function (m) { var H = Math.floor(m / 60), M = m % 60; return H + ":" + ("0" + M).slice(-2); };
    if (!(W.cardsBak && W.cardsBak.mode === modeOf())) W.cardsBak = { mode: modeOf(), days: JSON.parse(JSON.stringify(W.days)), myday: JSON.parse(JSON.stringify(W.myday)), lbl: W.lbl ? JSON.parse(JSON.stringify(W.lbl)) : null };
    var isW = function (x) { return WORK_PART.test(catOf(x)); };
    W.myday = W.myday.filter(function (x) { return !isW(x); });
    var lbl = W.lbl ? JSON.parse(JSON.stringify(W.lbl)) : lblNow(), n0 = 0;
    S.days.forEach(function (n) {
      var d = S.by[n]; if (!d) return;
      var k = tpl(n), kept = (W.days[k] || []).filter(function (x) { return !isW(x); });
      var P = prayers(n), busy = [];
      anchorRows(W.myday.filter(function (x) { return onDay(x, n); }).concat(kept), n).forEach(function (x) { if (x.from && x.to && !x._z) busy.push([mins(x.from), mins(x.to)]); });
      P.forEach(function (p) { busy.push([p.from, p.to]); });   // the prayer as the day page draws it, so no scraps are left
      var start = P[0].from, end = P[4].at + E("afterIsha");
      busy.sort(function (a, b) { return a[0] - b[0]; });
      var gaps = [], cur = start;
      busy.forEach(function (b) { if (b[1] <= cur) return; if (b[0] > cur) gaps.push([cur, Math.min(b[0], end)]); cur = Math.max(cur, b[1]); });
      if (cur < end) gaps.push([cur, end]);
      gaps = gaps.filter(function (g) { return g[1] - g[0] >= 5; });
      var q = [];
      if (d.learn) q.push({ cat: "learn", en: "🧠 Learning", ar: "🧠 تعلّم", m: d.learn });
      if (d.job) q.push({ cat: jobCat, en: md.k === "full" ? "💼 Full-time job" : "🏢 Part-time work", ar: md.k === "full" ? "💼 الوظيفة" : "🏢 شغل البارت تايم", m: d.job });
      dayParts(d).forEach(function (p) {
        var c = p.side === "brand" ? "content" : /^(develop|ops)$/.test(p.k) ? "system" : "product", sb = SUB[p.k];
        if (p.m) q.push({ cat: c, en: sb[0] + " " + (p.side === "brand" ? "Media: " : "") + sb[1], ar: sb[0] + " " + (p.side === "brand" ? "ميديا: " : "") + sb[2], m: p.m });
      });
      var out = [];
      gaps.forEach(function (g) {
        var a = g[0];
        // every minute of the cards is placed (owner, 2026-12-22: "real timing the same as my week hours")
        while (q.length && g[1] - a >= 5) {
          var it0 = q[0], len = Math.min(it0.m, g[1] - a);
          out.push({ id: uid(), from: hhmm(a), to: hhmm(a + len), en: it0.en, ar: it0.ar, cat: it0.cat, pomo: 1, sec: "w", cards: 1 });
          a += len; it0.m -= len; if (it0.m <= 0) q.shift();
        }
      });
      W.days[k] = kept.concat(out); n0++;
      var stEn = (d.steps || []).map(function (st) { return st[1]; }).join(" + "), stAr = (d.steps || []).map(function (st) { return st[2]; }).join(" + ");
      var parts = function (ar) { return ["job", "biz", "brand", "learn"].filter(function (x) { return d[x]; }).map(function (x) {
        var nm = x === "job" ? (md.k === "full" ? (ar ? "الوظيفة" : "Job") : (ar ? "البارت تايم" : "Part-time")) : x === "biz" ? (ar ? "بيزنس" : "Business") : x === "brand" ? (ar ? "ميديا" : "Media") : (ar ? "تعلّم" : "Learning");
        return nm + " " + h(d[x]); }).join(" · "); };
      lbl[k] = { ico: (d.steps && d.steps[0] && d.steps[0][0]) || "📅", fen: stEn.replace(/^[^:]+: /, function (p) { return p; }), far: stAr, len: parts(false) + (stEn ? " · " + stEn : ""), lar: parts(true) + (stAr ? " · " + stAr : "") };
    });
    W.lbl = lbl; W.cardsAt = W.cardsAt || {}; W.cardsAt[modeOf()] = Date.now(); applyLbl();
    W.cardsSig = W.cardsSig || {}; W.cardsSig[modeOf()] = cardsSig();
    return n0;
  }
  /* owner, 2026-12-22: "make sure the real example is the same as my week". What the cards were built from: their
     hours, the essentials and the prayer times of the week. When any of it moves (an edit, or the prayers walking
     with the season), a week that follows the cards is built again, so the real days never drift from them. */
  function cardsSig() {
    var S = SHARED[modeOf()]; if (!S) return "";
    return JSON.stringify([S.days.map(function (n) { var d = S.by[n] || {}; return [n, d.job, d.learn, d.biz, d.brand, (d.steps || []).map(function (x) { return x[1]; }).join(), prayers(n).map(function (p) { return p.from + "-" + p.to; }).join()]; }), W.essSet || {}]);
  }
  var cardTry = "";
  function syncCards() {
    if (!W || !W.cardsAt || !W.cardsAt[modeOf()]) return;
    var sg = cardsSig(); if (!sg || (W.cardsSig && W.cardsSig[modeOf()] === sg) || sg === cardTry) return;
    cardTry = sg; buildFromCards(); save(); render();   // once per change, so it can never loop
  }
  /* the real days against the cards, minute by minute: what each day's blocks really give each kind of work */
  function realVsCards() {
    var S = SHARED[modeOf()]; if (!S) return null;
    var out = [];
    S.days.forEach(function (n) {
      var d = S.by[n]; if (!d) return;
      var m = dayMinutes(n), real = { job: (m.office || 0) + (m.fulljob || 0), learn: m.learn || 0, biz: (m.product || 0) + (m.system || 0), brand: m.content || 0 };
      var off = ["job", "learn", "biz", "brand"].filter(function (k) { return Math.abs(real[k] - (d[k] || 0)) > 2; });
      if (off.length) out.push({ n: n, off: off.map(function (k) { return [k, real[k], d[k] || 0]; }), meet: meetings(n).some(function (p) { return p.kind === "meet"; }) });
    });
    return out;
  }
  /* The time left, shared out (owner, 2026-12-22): "time has to be exact as it's left, in the same ratios as
     part-time, full-time or business; the job on every day except the day off, learning too; one focus a day,
     business or media; cards, light". Then: "in media we have idea, script, shoot, edit, schedule; business is
     good product (fix or feature) and good system (develop the system, operations): do the hours and days for
     that; if focused on business, make media higher than business".
     Per situation and work day: the job and learning take their plan share of the day's left time (to the half
     hour, learning at least 30 min); the rest of the day is ONE focus. The number of business and media days
     follows their plan ratio (in Business, media is given the larger share), spread over the week; media days
     walk the stages in order, business days the product then the system steps. Every day adds up exactly. */
  var R30 = function (x) { return Math.round(x / 30) * 30; };
  /* Then: "product fix and features the same day; operations and the system another day; a whole day for
     distributing is a lot: make series days so I focus on making videos and publishing". Business has two days'
     kinds; media days make one series of videos from the ideas to publishing, publishing riding on the last edit. */
  var ST = {
    product: ["🛠️", "Product: fix · feature", "المنتج: تصليح · ميزة"],
    system: ["⚙️", "System: develop · operations", "السيستم: تطوير · تشغيل"],
    both: ["🛠️", "Product + system", "المنتج + السيستم"],
    script: ["✍️", "Series: ideas · scripts", "السلسلة: أفكار · سكريبتات"],
    shoot: ["🎥", "Series: shoot", "السلسلة: تصوير"],
    edit: ["🎬", "Series: edit", "السلسلة: مونتاج"],
    shootEdit: ["🎬", "Series: shoot · edit · publish", "السلسلة: تصوير · مونتاج · نشر"],
    publish: ["📣", "Series: edit · publish", "السلسلة: مونتاج · نشر"],
    all: ["📼", "Series: script · shoot · edit · publish", "السلسلة: سكريبت · تصوير · مونتاج · نشر"]
  };
  /* owner, 2026-12-22: "in part-time tell me the hours in media in detail, also in system and business". Each
     stage of a day is split into its parts by weight, to the half hour, the last part taking what is left. */
  var SUB = {
    ideas: ["💡", "Ideas", "أفكار"], script: ["✍️", "Script", "سكريبت"], shoot: ["🎥", "Shoot", "تصوير"], edit: ["🎬", "Edit", "مونتاج"],
    pubVid: ["🎞️", "Publish videos", "نشر الفيديوهات"], pubBiz: ["📢", "Publish business content", "نشر محتوى البيزنس"], fix: ["🐞", "Product: fix", "المنتج: تصليح"], feature: ["✨", "Product: feature", "المنتج: ميزة"],
    develop: ["🧱", "System: develop", "السيستم: تطوير"], ops: ["⚙️", "System: operations", "السيستم: تشغيل"]
  };
  var SUBW = {
    product: [["fix", 1], ["feature", 1]], system: [["develop", 1], ["ops", 1]], both: [["fix", 1], ["feature", 1], ["develop", 1], ["ops", 1]],
    script: [["ideas", 1], ["script", 2]], shoot: [["shoot", 1]], edit: [["edit", 1]],
    shootEdit: [["shoot", 2], ["edit", 2], ["pub", 1]], publish: [["edit", 2], ["pub", 1]],
    all: [["ideas", 1], ["script", 1], ["shoot", 1], ["edit", 2], ["pub", 1]]
  };
  function stKey(st) { for (var k in ST) if (ST[k] === st) return k; return ""; }
  function subOf(st, m) {
    var w = SUBW[stKey(st)] || [], tw = w.reduce(function (a, x) { return a + x[1]; }, 0), left = m, out = [];
    w.forEach(function (x, i) {
      var v = i === w.length - 1 ? left : Math.min(left, Math.max(30, R30(m * x[1] / tw)));
      if (v > 0) out.push({ k: x[0], m: v }); left -= v;
    });
    /* owner, 2026-12-22: "schedule and publish: make it publish videos and publish business content; take 1 hour
       from edit" */
    var pb = out.filter(function (p) { return p.k === "pub"; })[0];
    if (pb) {
      var ed = out.filter(function (p) { return p.k === "edit"; })[0], take = ed ? Math.min(60, Math.max(0, ed.m - 30)) : 0;
      if (ed) ed.m -= take;
      var tot = pb.m + take, vid = Math.max(30, R30(tot / 2));
      if (vid >= tot) vid = tot;
      out.splice(out.indexOf(pb), 1, { k: "pubVid", m: vid });
      if (tot - vid > 0) out.push({ k: "pubBiz", m: tot - vid });
      out = out.filter(function (p) { return p.m > 0; });
    }
    return out;
  }
  // a day's parts: [{k, m, side: "biz" | "brand"}]
  function dayParts(d) {
    var out = [];
    if (d.own) {
      ["biz", "brand"].forEach(function (side) {
        var m = d[side] || 0; if (!m) return;
        var st = (d.steps || []).filter(function (x) { return (stepCat(x) === "content") === (side === "brand"); });
        if (!st.length) st = [side === "biz" ? ST.product : ST.all];
        var left = m;
        st.forEach(function (x, i) { var v = i === st.length - 1 ? left : Math.min(left, Math.max(30, R30(m / st.length))); subOf(x, v).forEach(function (p) { p.side = side; out.push(p); }); left -= v; });
      });
      return out;
    }
    (d.steps || []).forEach(function (st, i) {
      var c = stepCat(st), side = c === "content" ? "brand" : "biz", m = d.kind === "mix" ? (i === 0 ? d.biz : d.brand) : d[side];
      subOf(st, m || 0).forEach(function (p) { p.side = side; out.push(p); });
    });
    return out;
  }
  /* "Make the days like the product desk: fix on Saturday, the same rule". The week lives in the desk's own
     document, so its settings are here: the desk's fix day is always the product day (when it is a work day). */
  function E(k) { var v = W && W.essSet && W.essSet[k]; return v != null && isFinite(v) ? +v : ESS_DEF[k]; }
  function deskSet() { var st = (doc && doc.settings) || {}; return { fixDay: st.fixDay == null ? 6 : +st.fixDay, fixHours: +st.fixHours || 6 }; }
  // business days: the desk's fix day is product; the rest alternate system, product…
  function bizSteps(k, fixOn) {
    if (k <= 0) return [];
    if (k === 1) return [fixOn ? ST.product : ST.both];
    var out = [ST.product]; for (var i = 1; i < k; i++) out.push(i % 2 ? ST.system : ST.product);
    return out;
  }
  // media days, in order, one series: ideas and scripts → shoot → edit → edit and publish (more days: more shoot and edit)
  function mediaSteps(k) {
    if (k <= 0) return [];
    if (k === 1) return [ST.all];
    if (k === 2) return [ST.script, ST.shootEdit];
    if (k === 3) return [ST.script, ST.shoot, ST.publish];
    var mid = []; for (var i = 0; i < k - 2; i++) mid.push(i % 2 ? ST.edit : ST.shoot);
    return [ST.script].concat(mid, [ST.publish]);
  }
  var JOB_MIN = { part: 240, full: 480, biz: 0 };
  // owner, same day: "full-time has 2 days off (Saturday is the extra one); part-time 1": no job on these days,
  // the whole day goes to learning and the day's focus
  var JOB_OFF = { full: [6] };
  function shareOut(md, col) {
    var p = JSON.parse(JSON.stringify(phaseHours(md.p)));
    // owner, 2026-12-22: "in part-time, full-time and business, make it 2/3 media and 1/3 business between them"
    var bm = (+p.biz || 0) + (+p.brand || 0); p.biz = bm / 3; p.brand = bm * 2 / 3;
    var all = ["job", "biz", "brand", "learn"].reduce(function (a, k) { return a + (+p[k] || 0); }, 0);
    var days = WK.filter(function (n) { return !col[n].off; }), out = {};
    days.forEach(function (n) {
      // owner, 2026-12-22: "part-time is 4 h, full-time 8 h" a day; learning takes its share of what is left after the job
      var L = col[n].left, noJob = (JOB_OFF[md.k] || []).indexOf(n) > -1;
      var job = noJob ? 0 : Math.min(L, JOB_MIN[md.k] != null ? JOB_MIN[md.k] : R30(L * (+p.job || 0) / all));
      var rest3 = (+p.learn || 0) + (+p.biz || 0) + (+p.brand || 0), learn = +p.learn ? Math.min(L - job, Math.max(30, R30((L - job) * p.learn / rest3))) : 0;
      out[n] = { job: job, learn: learn, biz: 0, brand: 0, free: L - job - learn, steps: null, noJob: noJob };
    });
    /* owner, 2026-12-22: "media 2/3 and business 1/3", in hours, in every situation. Every way of making whole
       days business is tried; the desk's fix day may instead carry just enough business (fixes) and the rest of it
       media. Best = closest to a third, then: the fix day is business, no day shared, fewer business days. */
    var pb = +p.biz || 0, pm = +p.brand || 0, nd = days.length, fx = deskSet(), fi = days.indexOf(fx.fixDay);
    var free = days.map(function (n) { return out[n].free; }), pool = free.reduce(function (a, x) { return a + x; }, 0);
    var target = pb + pm ? pool * pb / (pb + pm) : 0, best = null;
    for (var mask = 0; mask < (1 << nd); mask++) {
      var nb = 0, sum = 0, bizFix = -1;
      for (var i = 0; i < nd; i++) if (mask & (1 << i)) { nb++; if (i !== fi) sum += free[i]; }
      var hasFix = fi > -1 && (mask & (1 << fi));
      if (pm && nb === nd) continue;            // keep at least one media day
      if (pb && !nb) continue;
      var opts = [];
      if (hasFix) {
        opts.push({ biz: sum + free[fi], split: 0 });
        var part = Math.max(30, Math.min(free[fi] - 30, R30(target - sum)));
        if (part > 0 && part < free[fi]) opts.push({ biz: sum + part, split: part });
      } else opts.push({ biz: sum, split: 0 });
      opts.forEach(function (o) {
        var cost = Math.abs(o.biz - target) + (fi > -1 && !hasFix ? 60 : 0) + (o.split ? 31 : 0) + nb * 0.01;
        if (!best || cost < best.cost) best = { cost: cost, mask: mask, split: o.split };
      });
    }
    var isBiz = days.map(function (n, i) { return !!(best && (best.mask & (1 << i))); });
    var nbz = isBiz.filter(Boolean).length, fixOn = fi > -1 && isBiz[fi];
    var bAll = bizSteps(nbz, fixOn), bSteps = bAll.slice(fixOn ? 1 : 0), mSteps = mediaSteps(nd - nbz + (best && best.split ? 1 : 0)), bi = 0, mi = 0;
    days.forEach(function (n, i) {
      var d = out[n];
      if (isBiz[i] && i === fi && best.split) { d.biz = best.split; d.brand = d.free - best.split; d.kind = "mix"; d.fix = true; d.steps = [bAll[0], mSteps[mi++]]; }
      else if (isBiz[i]) { d.biz = d.free; d.kind = "biz"; d.steps = [fixOn && i === fi ? bAll[0] : bSteps[bi++]]; d.fix = fixOn && i === fi; }
      else { d.brand = d.free; d.kind = "brand"; d.steps = [mSteps[mi++]]; }
      delete d.free;
    });
    // the owner's own hours for a day (✎ on the cards): kept only while they still add up to the day's work time
    var OV = (W.cardOv && W.cardOv[md.k]) || {};
    days.forEach(function (n) {
      var o = OV[n], d = out[n]; if (!o) return;
      var sum = ["job", "learn", "biz", "brand"].reduce(function (a, k) { return a + (+o[k] || 0); }, 0);
      if (sum !== col[n].left) { delete OV[n]; return; }
      ["job", "learn", "biz", "brand"].forEach(function (k) { d[k] = +o[k] || 0; });
      d.kind = d.biz && d.brand ? "mix" : d.biz ? "biz" : "brand"; d.own = true;
    });
    return { by: out, days: days, p: p, all: all, fix: fx };
  }
  var SHARED = {}; // the last share-out per situation: Today and the desk read it
  function splitTable(md, col, h) {
    var S = shareOut(md, col); SHARED[md.k] = S; if (md.k === modeOf()) setTimeout(function () { syncTimePlan(); syncCards(); }, 0); var cat = { job: md.k === "full" ? "fulljob" : "office", biz: "bizall", brand: "content", learn: "learn" };
    var keys = ["job", "biz", "brand", "learn"].filter(function (k) { return +S.p[k] > 0; });
    var tot = {}; keys.forEach(function (k) { tot[k] = S.days.reduce(function (a, n) { return a + S.by[n][k]; }, 0); });
    var week = keys.reduce(function (a, k) { return a + tot[k]; }, 0);
    var nm = function (k) { var c = CAT[cat[k]]; return c.ico + " " + (k === "biz" ? T("Business", "بيزنس") : k === "brand" ? T("Media", "ميديا") : T(c.en, c.ar).replace(/ ·.*| \(.*/, "")); };
    // steps of one side share their prefix once: "🛠️ Product: fix · feature"
    var stepName = function (st) {
      var names = st.map(function (x) { return T(x[1], x[2]); }), pre = /^[^:]+: /.exec(names[0]);
      if (pre && names.every(function (x) { return x.indexOf(pre[0]) === 0; })) return st[0][0] + " " + pre[0] + names.map(function (x) { return x.slice(pre[0].length); }).join(" · ");
      return st.map(function (x, i) { return x[0] + " " + names[i]; }).join(" + ");
    };
    return '<section class="wlight wcards"><div class="wcards__head"><h3>' + md.ico + " " + esc(T(md.en, md.ar)) + "</h3>" +
      '<div class="wcards__chips">' + keys.map(function (k) { return '<span style="--cat:' + CAT[cat[k]].c + '">' + esc(nm(k)) + " <b>" + h(tot[k]) + "</b><small>" + Math.round(tot[k] / Math.max(1, week) * 100) + "%</small></span>"; }).join("") +
      // a day off from the job: its job hours go to the projects, said once at the top
      (function () { var off = S.days.filter(function (n) { return S.by[n].noJob; }); if (!off.length || !JOB_MIN[md.k]) return "";
        return '<span class="wcards__extra">🏖 ' + esc(off.map(function (n) { return T(DAY[n].en, DAY[n].ar); }).join(" · ") + T(" off the job: +", " إجازة من الوظيفة: +") + h(JOB_MIN[md.k] * off.length) + T(" for your projects", " لمشاريعك")) + "</span>"; })() +
      '<span class="wcards__all">' + esc(T("Week ", "الأسبوع ")) + "<b>" + h(week) + "</b></span></div></div>" +
      (function () {
        var tt = {}, order = ["ideas", "script", "shoot", "edit", "pubVid", "pubBiz", "fix", "feature", "develop", "ops"];
        S.days.forEach(function (n) { dayParts(S.by[n]).forEach(function (p) { tt[p.k] = (tt[p.k] || 0) + p.m; }); });
        var row = function (ks, side) { var on = ks.filter(function (k) { return tt[k]; }); if (!on.length) return "";
          return '<div class="wcards__parts"><b>' + esc(nm(side)) + "</b>" + on.map(function (k) { return '<span style="--cat:' + CAT[cat[side]].c + '">' + SUB[k][0] + " " + esc(T(SUB[k][1], SUB[k][2])) + " <b>" + h(tt[k]) + "</b></span>"; }).join("") + "</div>"; };
        return row(order.slice(0, 6), "brand") + row(order.slice(6), "biz");
      })() +
      '<div class="wcards__grid">' + WK.map(function (n) {
        var head = '<div class="wday__top"><b>' + esc(T(DAY[n].en, DAY[n].ar)) + "</b>" + (n === todayDow() ? '<i class="wday__today">' + esc(T("today", "النهارده")) + "</i>" : "") + "</div>";
        var pk = md.k === modeOf() ? ' role="tab" tabindex="0" data-day="' + n + '" aria-selected="' + (n === sel) + '"' : "", on = md.k === modeOf() && n === sel ? " is-on" : "";
        if (col[n].off) return '<div class="wday wday--off' + on + '"' + pk + ">" + head + '<p class="wday__focus">🌴 ' + esc(T("Day off · all free", "إجازة · كله حر")) + "</p></div>";
        var d = S.by[n], focus = d.kind === "mix" ? "🔀 " + T("Fixes first, then media", "التصليح الأول وبعدين ميديا") : d.kind === "biz" ? CAT.bizall.ico + " " + T("Business day", "يوم بيزنس") : CAT.content.ico + " " + T("Media day", "يوم ميديا");
        return '<div class="wday wday--' + d.kind + (d.kind === "mix" ? " wday--mixed" : "") + on + '"' + pk + ">" + head + (d.noJob ? '<p class="wday__desk wday__nojob">🏖 ' + esc(T("Off from the job", "إجازة من الوظيفة")) + "</p>" : "") + (d.fix ? '<p class="wday__desk" title="' + esc(T("The product desk's fix day", "يوم التصليح في مكتب المنتجات")) + '">🗂 ' + esc(T("Desk fix day", "يوم التصليح في الـ Desk")) + (d.biz < S.fix.fixHours * 60 ? " · " + esc(T("the desk plans " + h(S.fix.fixHours * 60), "الـ Desk مخطط " + h(S.fix.fixHours * 60))) : "") + "</p>" : "") + (d.steps ? '<p class="wday__name">' + esc(stepName(d.steps)) + "</p>" : "") + '<p class="wday__focus">' + esc(focus) + "</p>" +
          '<div class="wday__bar">' + keys.filter(function (k) { return d[k]; }).map(function (k) { return '<i style="flex:' + d[k] + ";background:" + CAT[cat[k]].c + '"></i>'; }).join("") + "</div>" +
          "<ul>" + keys.filter(function (k) { return d[k] || (CARDEDIT && md.k === modeOf()); }).map(function (k) {
            var sub = k === "biz" || k === "brand" ? dayParts(d).filter(function (p) { return p.side === k; }) : [];
            var adj = CARDEDIT && md.k === modeOf() ? '<i class="wday__adj"><button type="button" class="iconbtn" data-cardadj="' + n + "|" + k + '|-1" aria-label="' + esc(T("less", "أقل")) + '">−</button><button type="button" class="iconbtn" data-cardadj="' + n + "|" + k + '|1" aria-label="' + esc(T("more", "أكتر")) + '">+</button></i>' : "";
            return '<li style="--cat:' + CAT[cat[k]].c + '"><span>' + esc(nm(k)) + "</span>" + adj + "<b>" + h(d[k]) + "</b></li>" +
              (sub.length > 1 || (sub.length === 1 && sub[0].k) ? sub.map(function (p) { return '<li class="wday__sub" style="--cat:' + CAT[cat[k]].c + '"><span>' + SUB[p.k][0] + " " + esc(T(SUB[p.k][1], SUB[p.k][2]).replace(/^[^:]+: /, "").replace(/^./, function (c) { return c.toUpperCase(); })) + "</span><b>" + h(p.m) + "</b></li>"; }).join("") : "");
          }).join("") + "</ul>" +
          '<p class="wday__sum">' + esc(T("Work ", "شغل ")) + "<b>" + h(col[n].left) + "</b></p></div>";
      }).join("") + "</div></section>";
  }
  /* "Make me able to see the hours in Time": today's share of the plan, on the Today tab. And for the product desk,
     what Time leaves for its fix day (in the situation in use) is written beside the week in the shared document as
     doc.timePlan; the desk only shows it and changes its own fix-day hours when the owner taps "Use it". */
  function planToday() {
    if (!SHARED[modeOf()]) { try { restTable(); } catch (e) { return ""; } }
    if (essOnly()) return '<p class="tdy-planline tdy-essonly"><b>🧭 ' + esc((function () { var fk = fullKeys(), f0 = new Date(fk[0] + "T12:00:00"), f1 = new Date(fk[fk.length - 1] + "T12:00:00"), dn = function (d) { return d.getDate() + " " + d.toLocaleString(I18N_AR() ? "ar-EG" : "en", { month: "short" }); };
      return T("Only the essentials here: prayers, sleep, gym, food and free time. The whole plan is for " + dn(f0) + " – " + dn(f1) + "; the open time can be booked by clients.", "هنا الأساسيات بس: الصلاة والنوم والجيم والأكل والوقت الحر. الخطة كاملة لأيام " + dn(f0) + " – " + dn(f1) + "؛ والوقت المفتوح العملاء يقدروا يحجزوه."); })()) + "</b></p>";
    var S = SHARED[modeOf()], n = mode === "today" ? viewDow() : todayDow(); if (!S) return "";
    var md = MODES.filter(function (m) { return m.k === modeOf(); })[0], cat = { job: md.k === "full" ? "fulljob" : "office", biz: "bizall", brand: "content", learn: "learn" };
    var h = function (m) { var H = Math.floor(m / 60), M = m % 60; return H + ":" + ("0" + M).slice(-2); };
    var d = S.by[n];
    if (!d) return '<p class="tdy-planline">🌴 ' + esc(viewOff === 0 ? T("Day off today: all free", "النهارده إجازة: كله حر") : T("Day off: all free", "يوم إجازة: كله حر")) + "</p>";
    var step = (d.steps || []).map(function (x) { return x[0] + " " + T(x[1], x[2]); }).join(" + ");
    return '<p class="tdy-planline"><b>📊 ' + esc(viewOff === 0 ? T("Today's plan", "خطة النهارده") : viewOff === 1 ? T("Tomorrow's plan", "خطة بكرة") : T("This day's plan", "خطة اليوم ده")) + (step ? " · " + esc(step) : "") + "</b>" +
      ["job", "learn"].filter(function (k) { return d[k]; }).map(function (k) { var c = CAT[cat[k]]; return '<span style="--cat:' + c.c + '">' + c.ico + " " + esc(k === "biz" ? T("Business", "بيزنس") : k === "brand" ? T("Media", "ميديا") : T(c.en, c.ar).replace(/ ·.*| \(.*/, "")) + " <b>" + h(d[k]) + "</b></span>"; }).join("") + partPills(d) + "</p>";
  }
  /* The essentials for client booking (docs/time-booking-logic.md §3): today + 27 days, local minutes of each day in
     this device's zone, published beside the week as doc.timePlan.ess, only when they changed. */
  var SLEEP_MIN = 390, FREE_AFTER_ISHA = 90, ESS_DAYS = 28;
  function fajrOn(key) { var d = new Date(key + "T12:00:00"); return prayers(d.getDay(), key)[0].at; }
  function sleepWins(key) {
    var f = fajrOn(key), d = new Date(key + "T12:00:00"); d.setDate(d.getDate() + 1);
    var fn = fajrOn(iso(d)), sl = E("sleep"), out = [[Math.max(0, f - sl), f]];
    if (fn - sl < 0) out.push([1440 + fn - sl, 1440]);
    return out;
  }
  function essWins(key) {
    var d = new Date(key + "T12:00:00"), dow = d.getDay();
    if (dow === offDay()) return [[0, 1440, "off"]];
    var out = [], P = prayers(dow, key);
    sleepWins(key).forEach(function (w) { out.push([w[0], w[1], "sleep"]); });
    // 30 minutes a prayer with the iqama (owner, 2026-12-22), or the page window when it is longer (Jumu'ah)
    P.forEach(function (p) { out.push([Math.max(0, p.from), Math.min(1440, Math.max(p.to, p.from + 30)), "pray"]); });
    anchorRows(W.myday.filter(function (x) { return onDay(x, dow); }).concat(W.days[tpl(dow)] || []), dow).forEach(function (x) {
      if (!x.from || !x.to || x._z) return; var c = catOf(x);
      if (c === "food" || c === "fitness") { var a = mins(x.from), b = mins(x.to); if (b > a) out.push([a, b, c]); }
    });
    var bed = out.filter(function (w) { return w[2] === "sleep" && w[1] === 1440; })[0], freeFrom = P[4].at + E("afterIsha");
    var freeTo = bed ? bed[0] : 1440; if (freeTo > freeFrom) out.push([freeFrom, freeTo, "free"]);
    return out.sort(function (a, b) { return a[0] - b[0]; });
  }
  function syncEss() {
    if (!W || !doc || rev === "offline") return;
    var tz = ""; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) {}
    var days = {}, from = iso(dayAt(0));
    for (var i = 0; i < ESS_DAYS; i++) { var k = iso(dayAt(i)); days[k] = essWins(k); }
    var v = { v: 1, tz: tz || "Asia/Dubai", from: from, days: days }, o = (doc.timePlan || {}).ess;
    if (o && o.from === v.from && o.tz === v.tz && JSON.stringify(o.days) === JSON.stringify(v.days)) return;
    doc.timePlan = Object.assign({}, doc.timePlan || {}, { ess: v, essAt: Date.now() }); bsave();
  }
  function syncTimePlan() {
    var S = SHARED[modeOf()]; if (!S || !doc || rev === "offline") return;
    var fx = deskSet(), d = S.by[fx.fixDay];
    var v = { mode: modeOf(), fixDay: fx.fixDay, fixMin: d ? d.biz : 0 };
    var o = doc.timePlan || {};
    if (o.mode === v.mode && o.fixDay === v.fixDay && o.fixMin === v.fixMin) return;
    v.at = Date.now(); doc.timePlan = Object.assign({}, doc.timePlan || {}, v); bsave();
  }
  // Weekend: Auto (from where you are) · Friday · Sunday
  /* 🧭 Mode wizard (owner, 2026-12-15): picking a mode asks first, then builds the week step by step:
     the days and start time → each category's hours for every day (recommended from the plan, editable,
     business and media with a focus per day) → a review where every plan category must equal the plan.
     Building lays the blocks out in time, prayers skipped and lunch put in, so the counted hours are exact. */
  var FOCUS = {
    bugs: ["product", "🛠️ Product: bugs", "🛠️ المنتج: الأخطاء", "Product: bugs", "المنتج: أخطاء"],
    feat: ["product", "🛠️ Product: features", "🛠️ المنتج: الميزات", "Product: features", "المنتج: ميزات"],
    analysis: ["product", "📊 Product: analysis", "📊 المنتج: تحليل", "Analysis", "تحليل"],
    ops: ["system", "⚙️ Business System: operations", "⚙️ سيستم البيزنس: التشغيل", "System", "السيستم"],
    auto: ["system", "🤖 Business System: automation", "🤖 سيستم البيزنس: الأتمتة", "Automation", "الأتمتة"],
    team: ["biz", "👥 Business: team and hiring", "👥 البيزنس: الفريق والتعيين", "Team", "الفريق"],
    script: ["content", "✍️ Media: script", "✍️ ميديا: سكريبت", "Script", "سكريبت"],
    shoot: ["content", "🎥 Media: shoot", "🎥 ميديا: تصوير", "Shoot", "تصوير"],
    edit: ["content", "🎬 Media: edit", "🎬 ميديا: مونتاج", "Edit", "مونتاج"],
    dist: ["content", "📣 Media: schedule and distribute", "📣 ميديا: جدولة وتوزيع", "Distribute", "توزيع"]
  };
  var FOCUS_OF = { biz: ["bugs", "feat", "analysis", "ops", "auto", "team"], brand: ["script", "shoot", "edit", "dist"] };
  var FOCUS_DEF = { biz: { 1: "bugs", 2: "feat", 3: "ops", 4: "auto", 5: "analysis", 6: "team", 0: "feat" }, brand: { 1: "script", 2: "shoot", 3: "edit", 4: "edit", 5: "script", 6: "dist", 0: "edit" } };
  var WZ = null, wzEl = null;
  function wzCatDef(k, m) {
    if (k === "learn") return { k: k, cat: "learn", ico: "🧠", en: "Learning", ar: "التعلّم" };
    if (k === "job") return m === "full" ? { k: k, cat: "fulljob", ico: "💼", en: "Full-time job", ar: "الوظيفة الفول تايم" } : { k: k, cat: "office", ico: "🏢", en: "Part-time · freelance", ar: "البارت تايم · الفريلانس" };
    if (k === "biz") return { k: k, cat: "product", ico: "💼", en: "Business (product · system · team)", ar: "البيزنس (المنتج · السيستم · الفريق)" };
    if (k === "brand") return { k: k, cat: "content", ico: "🎥", en: "Media", ar: "الميديا" };
    var c = CAT[k] || CAT.product; return { k: k, cat: k, ico: c.ico, en: c.en.replace(/ ·.*| \(.*/, ""), ar: c.ar.replace(/ ·.*| \(.*/, ""), extra: true };
  }
  function wzOpen(m) {
    var md = MODES.filter(function (x) { return x.k === m; })[0], h = phaseHours(md.p), off = offDay();
    var days = WK.filter(function (d) { return d !== off; });
    var order = ["learn", "job", "biz", "brand"].filter(function (k) { return (+h[k] || 0) > 0; });
    WZ = { m: m, md: md, step: 0, plan: h, days: days, start: "08:30", lunch: "12:40", commute: false, cats: order.map(function (k) {
      var c = wzCatDef(k, m), per = {}; days.forEach(function (d) { per[d] = +h[k] || 0; });
      c.plan = +h[k] || 0; c.per = per; if (FOCUS_OF[k]) { c.focus = {}; days.forEach(function (d) { c.focus[d] = FOCUS_DEF[k][d]; }); } return c;
    }) };
    if (!wzEl) {
      wzEl = document.createElement("div"); wzEl.className = "wz-wrap"; document.body.appendChild(wzEl);
      wzEl.addEventListener("click", wzClick); wzEl.addEventListener("change", wzChange);
      wzEl.addEventListener("pointerdown", function (e) {
        var tr = e.target.closest("[data-wz-track]"); if (!tr || !WZ) return;
        var d = +tr.getAttribute("data-wz-track"), c = WZ.cats[WZ.step - 2]; if (!c) return;
        wzDragging = { d: d, track: tr, base: wzBase(c, d) }; tr.classList.add("is-drag");
        try { tr.setPointerCapture(e.pointerId); } catch (x) {}
        e.preventDefault(); wzSetFromY(e);
      });
      wzEl.addEventListener("pointermove", function (e) { if (wzDragging) wzSetFromY(e); });
      var wzUp = function () { if (!wzDragging) return; wzDragging.track.classList.remove("is-drag"); wzDragging = null; wzDraw(); };
      wzEl.addEventListener("pointerup", wzUp); wzEl.addEventListener("pointercancel", wzUp);
      wzEl.addEventListener("keydown", function (e) {
        var tr = e.target.closest && e.target.closest("[data-wz-track]"); if (!tr || !WZ) return;
        var st = e.key === "ArrowUp" ? 0.5 : e.key === "ArrowDown" ? -0.5 : 0; if (!st) return;
        e.preventDefault(); var d = +tr.getAttribute("data-wz-track"), c = WZ.cats[WZ.step - 2];
        c.per[d] = Math.max(0, Math.min(WZ_MAX - wzBase(c, d), (+c.per[d] || 0) + st)); wzLive(c, d);
      });
    }
    wzEl.hidden = false; wzDraw();
  }
  function wzClose() { if (wzEl) wzEl.hidden = true; WZ = null; }
  function wzSteps() { return 2 + WZ.cats.length + 1; } // confirm, days, one per category, review
  function wzWeek(c) { return WZ.days.reduce(function (a, d) { return a + (+c.per[d] || 0); }, 0); }
  function wzH(v) { v = Math.round(v * 100) / 100; return String(v).replace(/\.0+$/, ""); }
  function wzDayName(d) { return T(DAY0[d].en, DAY0[d].ar); }
  var WZ_MAX = 12, wzDragging = null;
  function wzPlanDay() { var h = WZ.plan; return ["learn", "job", "biz", "brand"].reduce(function (a, k) { return a + (+h[k] || 0); }, 0); }
  function wzColor(c) { return { learn: "#F9B233", job: "#B9A27E", biz: "#7F94C2", brand: "#4FB3BF" }[c.k] || (CAT[c.cat] || CAT.product).c; }
  function wzOk(c) { return c.extra || Math.abs(wzWeek(c) - c.plan * WZ.days.length) < 0.01; }
  function wzBase(c, d) { var b = 0; for (var i = 0; i < WZ.cats.length && WZ.cats[i] !== c; i++) b += +WZ.cats[i].per[d] || 0; return b; }
  function wzFbParts(c) {
    var wk = wzWeek(c), goal = c.plan * WZ.days.length, diff = Math.round((wk - goal) * 100) / 100;
    var msg = c.extra ? "➕ " + T(wzH(wk) + " h a week on top of the plan", wzH(wk) + " ساعة في الأسبوع فوق الخطة")
      : diff === 0 ? "✅ " + T("Equal to the plan. Tap Next", "قد الخطة بالظبط. دوس التالي")
      : diff < 0 ? "⬆️ " + T(wzH(-diff) + " h left to place: drag a day up", "فاضل " + wzH(-diff) + " ساعة توزّعها: اسحب يوم لفوق")
      : "⬇️ " + T(wzH(diff) + " h too many: take some off a day", "زيادة " + wzH(diff) + " ساعة: قلّل من يوم");
    return { wk: wk, goal: goal, ok: c.extra || diff === 0, msg: msg, pct: goal ? Math.min(100, wk / goal * 100) : 100, over: diff > 0 };
  }
  function wzFb(c) {
    var f = wzFbParts(c);
    return '<div class="wz-fb ' + (f.ok ? "ok" : f.over ? "over" : "short") + '" data-wz-fb><div class="wz-fb__n"><b data-fb-n>' + wzH(f.wk) + "</b>" + (c.extra ? "" : " / " + wzH(f.goal)) + " " + esc(T("h this week", "ساعة الأسبوع ده")) + '</div><div class="wz-fb__bar"><i data-fb-bar style="width:' + f.pct + "%;background:" + wzColor(c) + '"></i></div><div class="wz-fb__msg" data-fb-msg>' + esc(f.msg) + "</div></div>";
  }
  function wzCol(c, d) {
    var base = wzBase(c, d), cur = +c.per[d] || 0, tot = base + cur, pd = wzPlanDay(), pc = function (v) { return (Math.min(WZ_MAX, v) / WZ_MAX * 100).toFixed(2) + "%"; };
    return '<div class="wz-col" data-wz-col="' + d + '"><b class="wz-col__v" data-col-v>' + wzH(cur) + T(" h", " س") + "</b>" +
      '<div class="wz-col__track" data-wz-track="' + d + '" role="slider" aria-label="' + esc(wzDayName(d)) + '" aria-valuemin="0" aria-valuemax="' + WZ_MAX + '" aria-valuenow="' + cur + '" tabindex="0">' +
      (function () { var acc = 0, o = ""; for (var i = 0; i < WZ.cats.length && WZ.cats[i] !== c; i++) { var v = +WZ.cats[i].per[d] || 0; if (v) o += '<i class="wz-col__base" style="bottom:' + pc(acc) + ";height:" + pc(v) + ";background:" + wzColor(WZ.cats[i]) + '"></i>'; acc += v; } return o; })() + '<i class="wz-col__cur" data-col-cur style="bottom:' + pc(base) + ";height:" + pc(cur) + ";background:" + wzColor(c) + '"><em></em></i>' +
      '<i class="wz-col__cap" style="bottom:' + pc(pd) + '"></i></div>' +
      "<strong>" + esc(wzDayName(d)) + '</strong><small class="' + (tot > pd + 0.01 ? "over" : Math.abs(tot - pd) < 0.01 ? "ok" : "") + '" data-col-tot>' + esc(T("day " + wzH(tot) + " h", "اليوم " + wzH(tot) + " س")) + "</small>" +
      '<div class="wz-col__pm"><button type="button" data-wz-pm="' + d + '|-0.5" aria-label="−">−</button><button type="button" data-wz-pm="' + d + '|0.5" aria-label="+">+</button></div>' +
      (c.focus ? '<select data-wz-fo="' + d + '" aria-label="' + esc(T("Focus", "التركيز")) + '">' + FOCUS_OF[c.k].map(function (f) { return '<option value="' + f + '"' + (c.focus[d] === f ? " selected" : "") + ">" + esc(T(FOCUS[f][3], FOCUS[f][4])) + "</option>"; }).join("") + "</select>" : "") + "</div>";
  }
  /* while dragging: update the one column and the counter in place (no redraw, so the drag keeps going) */
  function wzLive(c, d) {
    var col = wzEl.querySelector('[data-wz-col="' + d + '"]'); if (!col) return;
    var base = wzBase(c, d), cur = +c.per[d] || 0, tot = base + cur, pd = wzPlanDay(), pc = function (v) { return (Math.min(WZ_MAX, v) / WZ_MAX * 100).toFixed(2) + "%"; };
    col.querySelector("[data-col-cur]").style.height = pc(cur);
    col.querySelector("[data-col-v]").textContent = wzH(cur) + T(" h", " س");
    var tt = col.querySelector("[data-col-tot]"); tt.textContent = T("day " + wzH(tot) + " h", "اليوم " + wzH(tot) + " س"); tt.className = tot > pd + 0.01 ? "over" : Math.abs(tot - pd) < 0.01 ? "ok" : "";
    var f = wzFbParts(c), fb = wzEl.querySelector("[data-wz-fb]");
    fb.className = "wz-fb " + (f.ok ? "ok" : f.over ? "over" : "short");
    fb.querySelector("[data-fb-n]").textContent = wzH(f.wk); fb.querySelector("[data-fb-bar]").style.width = f.pct + "%"; fb.querySelector("[data-fb-msg]").textContent = f.msg;
    var nx = wzEl.querySelector('[data-wz="next"]'); if (nx) { nx.disabled = !f.ok; nx.textContent = f.ok ? T("Next →", "التالي ←") : T("Place the hours first", "وزّع الساعات الأول"); }
  }
  function wzSetFromY(e) {
    var g = wzDragging, r = g.track.getBoundingClientRect(), c = WZ.cats[WZ.step - 2];
    var hAt = (r.bottom - e.clientY) / r.height * WZ_MAX, v = Math.round((hAt - g.base) * 2) / 2;
    v = Math.max(0, Math.min(WZ_MAX - g.base, v));
    if (v !== c.per[g.d]) { c.per[g.d] = v; wzLive(c, g.d); }
  }
  function wzDraw() {
    var S = WZ.step, n = wzSteps(), md = WZ.md, body = "", foot = "", h = WZ.plan;
    var planDay = ["learn", "job", "biz", "brand"].reduce(function (a, k) { return a + (+h[k] || 0); }, 0);
    var dots = '<div class="wz-dots">' + Array.apply(null, Array(n)).map(function (_, i) { return '<i class="' + (i === S ? "on" : i < S ? "done" : "") + '"></i>'; }).join("") + "</div>";
    var back = S > 0 ? '<button type="button" class="btn btn--ghost btn--sm" data-wz="back">← ' + esc(T("Back", "رجوع")) + "</button>" : "";
    if (S === 0) {
      var same = md.k === modeOf(), has = same || (W.modes && W.modes[md.k]);
      body = "<h3>" + md.ico + " " + esc(T("Switch to " + md.en + "?", "تتحوّل لـ" + md.ar + "؟")) + "</h3>" +
        "<p>" + esc(T("Your plan for this phase: ", "خطتك في المرحلة دي: ")) + "<b>" + ["learn", "job", "biz", "brand"].filter(function (k) { return +h[k] > 0; }).map(function (k) { var c = wzCatDef(k, md.k); return c.ico + " " + esc(T(c.en, c.ar)) + " " + wzH(+h[k]) + T(" h", " س"); }).join(" · ") +
        "</b> = " + wzH(planDay) + esc(T(" h a day", " ساعة في اليوم")) + "</p><p class=\"muted\">" +
        esc(T("I'll take you step by step: your days, then every category's hours day by day (recommended from the plan, you can change them), then a check that the whole week equals the plan. Then I build the week.", "هاخدك خطوة خطوة: أيامك، وبعدين ساعات كل نوع يوم بيوم (مقترحة من الخطة وتقدر تغيّرها)، وبعدين نتأكد إن الأسبوع كله قد الخطة. وبعدها أبني الأسبوع.")) + "</p>";
      foot = '<button type="button" class="btn btn--ghost btn--sm" data-wz="close">' + esc(T("Cancel", "إلغاء")) + "</button>" +
        (has && !same ? '<button type="button" class="btn btn--ghost btn--sm" data-wz="keep">' + esc(T("Switch, keep its saved week", "اتحوّل بأسبوعه المحفوظ")) + "</button>" : "") +
        '<button type="button" class="btn btn--primary btn--sm" data-wz="next">' + esc(T(same ? "Rebuild step by step →" : "Yes, build it step by step →", same ? "ابنيه تاني خطوة خطوة ←" : "أيوه، ابنيه خطوة خطوة ←")) + "</button>";
    } else if (S === 1) {
      body = "<h3>📅 " + esc(T("Step 1: your days", "خطوة 1: أيامك")) + "</h3>" +
        '<div class="wz-days">' + WK.map(function (d) { var on = WZ.days.indexOf(d) > -1; return '<label class="wz-chip' + (on ? " on" : "") + '"><input type="checkbox" data-wz-day="' + d + '"' + (on ? " checked" : "") + (d === offDay() ? " disabled" : "") + "> " + esc(wzDayName(d)) + (d === offDay() ? " 🌿" : "") + "</label>"; }).join("") + "</div>" +
        '<p class="muted">' + esc(T("🌿 is your day off (change it with My weekend).", "🌿 يوم إجازتك (غيّره من الإجازة بتاعتي).")) + "</p>" +
        '<div class="wz-row"><label>⏰ ' + esc(T("Start the work day at", "ابدأ يوم الشغل الساعة")) + ' <input type="time" data-wz-f="start" value="' + WZ.start + '"></label>' +
        '<label>🍽️ ' + esc(T("Lunch (30 min) at", "الغدا (30 دقيقة) الساعة")) + ' <input type="time" data-wz-f="lunch" value="' + WZ.lunch + '"></label>' +
        (WZ.cats.some(function (c) { return c.k === "job"; }) ? '<label><input type="checkbox" data-wz-f="commute"' + (WZ.commute ? " checked" : "") + "> 🚗 " + esc(T("30 min drive before the job", "30 دقيقة مشوار قبل الشغل")) + "</label>" : "") + "</div>" +
        "<h4>" + esc(T("The order of the day", "ترتيب اليوم")) + "</h4><ol class=\"wz-order\">" + WZ.cats.map(function (c, i) {
          return "<li>" + c.ico + " " + esc(T(c.en, c.ar)) + ' <span><button type="button" class="iconbtn" data-wz-up="' + i + '"' + (i ? "" : " disabled") + '>↑</button><button type="button" class="iconbtn" data-wz-down="' + i + '"' + (i < WZ.cats.length - 1 ? "" : " disabled") + ">↓</button>" + (c.extra ? '<button type="button" class="iconbtn" data-wz-rm="' + i + '">✕</button>' : "") + "</span></li>";
        }).join("") + "</ol>" +
        '<div class="wz-row"><select data-wz-add><option value="">＋ ' + esc(T("Add a category (not in the plan)", "ضيف نوع (مش في الخطة)")) + "</option>" +
        CAT_ORDER.filter(function (k) { return WORK_PART.test(k) && ["office", "fulljob", "learn", "product", "system", "content", "biz", "plan", "agents"].indexOf(k) < 0 && !WZ.cats.some(function (c) { return c.k === k; }); }).map(function (k) { return '<option value="' + k + '">' + CAT[k].ico + " " + esc(T(CAT[k].en, CAT[k].ar)) + "</option>"; }).join("") + "</select></div>";
      foot = back + '<button type="button" class="btn btn--primary btn--sm" data-wz="next"' + (WZ.days.length ? "" : " disabled") + ">" + esc(T("Next →", "التالي ←")) + "</button>";
    } else if (S < n - 1) {
      var c = WZ.cats[S - 2], goal = c.plan * WZ.days.length;
      body = "<h3>" + c.ico + " " + esc(T("Step " + S + " of " + (n - 2) + ": " + c.en, "خطوة " + S + " من " + (n - 2) + ": " + c.ar)) + "</h3>" +
        "<p>" + (c.extra ? esc(T("Not in your plan: these hours come on top of it.", "مش في خطتك: الساعات دي فوقيها.")) : esc(T("Your plan: ", "خطتك: ")) + "<b>" + wzH(c.plan) + esc(T(" h a day × " + WZ.days.length + " days = " + wzH(goal) + " h a week", " ساعة في اليوم × " + WZ.days.length + " أيام = " + wzH(goal) + " ساعة في الأسبوع")) + "</b>") + "</p>" +
        wzFb(c) +
        '<p class="wz-hint">👆 ' + esc(T("Drag a bar up or down to set that day's hours (half-hour steps), or tap − / +. Take from one day and give to another; the counter tells you when the week equals the plan.", "اسحب العمود لفوق أو لتحت تحدد ساعات اليوم ده (بالنص ساعة)، أو دوس − / +. خد من يوم وادّي ليوم تاني؛ العدّاد هيقولك لما الأسبوع يبقى قد الخطة.")) + "</p>" +
        '<div class="wz-cols">' + WZ.days.map(function (d) { return wzCol(c, d); }).join("") + "</div>" +
        '<div class="wz-legend">' + WZ.cats.map(function (k, i) { return i <= S - 2 ? '<span><i style="background:' + wzColor(k) + (i < S - 2 ? ";opacity:.45" : "") + '"></i>' + k.ico + " " + esc(T(k.en, k.ar)) + "</span>" : ""; }).join("") + '<span><i class="wz-legend__cap"></i>' + esc(T(wzH(wzPlanDay()) + " h day", "يوم " + wzH(wzPlanDay()) + " ساعة")) + "</span></div>" +
        '<button type="button" class="btn btn--ghost btn--sm" data-wz="even">↺ ' + esc(T("Back to the recommended (same every day)", "ارجع للمقترح (زي بعض كل يوم)")) + "</button>";
      foot = back + '<button type="button" class="btn btn--primary btn--sm" data-wz="next"' + (wzOk(c) ? "" : " disabled") + ">" + esc(T(wzOk(c) ? "Next →" : "Place the hours first", wzOk(c) ? "التالي ←" : "وزّع الساعات الأول")) + "</button>";
    } else {
      var bad = WZ.cats.filter(function (c) { return !c.extra && Math.abs(wzWeek(c) - c.plan * WZ.days.length) > 0.01; });
      var dayTot = function (d) { return WZ.cats.reduce(function (a, c) { return a + (+c.per[d] || 0); }, 0); };
      var pc2 = function (v) { return (Math.min(WZ_MAX, v) / WZ_MAX * 100).toFixed(2) + "%"; };
      var stack = '<div class="wz-cols wz-cols--sum">' + WZ.days.map(function (d) { var acc = 0;
        return '<div class="wz-col"><b class="wz-col__v">' + wzH(dayTot(d)) + T(" h", " س") + '</b><div class="wz-col__track">' + WZ.cats.map(function (c) { var v = +c.per[d] || 0, o = '<i class="wz-col__cur" style="bottom:' + pc2(acc) + ";height:" + pc2(v) + ";background:" + wzColor(c) + '" title="' + esc(T(c.en, c.ar) + " " + wzH(v) + " h") + '"></i>'; acc += v; return o; }).join("") +
          '<i class="wz-col__cap" style="bottom:' + pc2(planDay) + '"></i></div><strong>' + esc(wzDayName(d)) + "</strong></div>"; }).join("") + "</div>" +
        '<div class="wz-legend">' + WZ.cats.map(function (k) { return '<span><i style="background:' + wzColor(k) + '"></i>' + k.ico + " " + esc(T(k.en, k.ar)) + "</span>"; }).join("") + "</div>";
      body = "<h3>✅ " + esc(T("Last step: check the whole week", "آخر خطوة: راجع الأسبوع كله")) + "</h3>" + stack +
        '<table class="wz-t"><tr><th></th>' + WZ.days.map(function (d) { return "<th>" + esc(wzDayName(d)) + "</th>"; }).join("") + "<th>" + esc(T("Week", "الأسبوع")) + "</th><th>" + esc(T("Plan", "الخطة")) + "</th></tr>" +
        WZ.cats.map(function (c) { var wk = wzWeek(c), g = c.extra ? null : c.plan * WZ.days.length, ok = g == null || Math.abs(wk - g) < 0.01;
          return "<tr><th>" + c.ico + " " + esc(T(c.en, c.ar)) + "</th>" + WZ.days.map(function (d) { return "<td>" + (c.per[d] ? wzH(c.per[d]) + (c.focus ? "<small>" + esc(T(FOCUS[c.focus[d]][3], FOCUS[c.focus[d]][4])) + "</small>" : "") : "–") + "</td>"; }).join("") +
            '<td class="' + (ok ? "ok" : "bad") + '"><b>' + wzH(wk) + "</b></td><td>" + (g == null ? "–" : wzH(g)) + "</td></tr>"; }).join("") +
        '<tr class="wz-tot"><th>' + esc(T("Day total", "مجموع اليوم")) + "</th>" + WZ.days.map(function (d) { var t = dayTot(d); return '<td class="' + (Math.abs(t - planDay) < 0.01 ? "ok" : "warn") + '">' + wzH(t) + "</td>"; }).join("") +
        "<td><b>" + wzH(WZ.days.reduce(function (a, d) { return a + dayTot(d); }, 0)) + "</b></td><td>" + wzH(planDay * WZ.days.length) + "</td></tr></table>" +
        (bad.length ? '<p class="wz-msg bad">⚠️ ' + esc(T("Not equal to the plan yet: ", "لسه مش قد الخطة: ")) + bad.map(function (c) { return c.ico + " " + esc(T(c.en, c.ar)); }).join(" · ") + ". " + esc(T("Go back and fix the hours.", "ارجع وظبّط الساعات.")) + "</p>"
          : '<p class="wz-msg ok">✅ ' + esc(T("Every category equals the plan. A day that isn't " + wzH(planDay) + " h is fine as long as the week adds up.", "كل نوع قد الخطة. يوم مش " + wzH(planDay) + " ساعة مفيش مشكلة طالما الأسبوع مظبوط.")) + "</p>") +
        '<p class="muted">' + esc(T("Building replaces this mode's work days (the day off and your morning and evening stay). Prayers are skipped, so the hours are real hours. You can still edit any block after.", "البناء بيغيّر أيام الشغل في الوضع ده (يوم الإجازة والصبح والليل زي ما هم). الصلاة مش محسوبة، فالساعات حقيقية. وتقدر تعدّل أي بلوك بعدها.")) + "</p>";
      foot = back + '<button type="button" class="btn btn--primary btn--sm" data-wz="build"' + (bad.length ? " disabled" : "") + ">🧱 " + esc(T("Build my week", "ابني أسبوعي")) + "</button>";
    }
    wzEl.innerHTML = '<div class="wz" role="dialog" aria-modal="true"><div class="wz__top"><b>' + md.ico + " " + esc(T(md.en, md.ar)) + "</b>" + dots + '<button type="button" class="iconbtn" data-wz="close" aria-label="' + esc(T("Close", "اقفل")) + '">✕</button></div><div class="wz__body">' + body + '</div><div class="wz__foot">' + foot + "</div></div>";
  }
  function wzClick(e) {
    var t = e.target, b;
    if (t === wzEl) return wzClose();
    if ((b = t.closest("[data-wz-up]"))) { var i = +b.getAttribute("data-wz-up"), x = WZ.cats.splice(i, 1)[0]; WZ.cats.splice(i - 1, 0, x); return wzDraw(); }
    if ((b = t.closest("[data-wz-down]"))) { var j = +b.getAttribute("data-wz-down"), y = WZ.cats.splice(j, 1)[0]; WZ.cats.splice(j + 1, 0, y); return wzDraw(); }
    if ((b = t.closest("[data-wz-pm]"))) { var pm = b.getAttribute("data-wz-pm").split("|"), cc = WZ.cats[WZ.step - 2], dd = +pm[0];
      cc.per[dd] = Math.max(0, Math.min(WZ_MAX - wzBase(cc, dd), (+cc.per[dd] || 0) + +pm[1])); return wzLive(cc, dd); }
    if ((b = t.closest("[data-wz-rm]"))) { WZ.cats.splice(+b.getAttribute("data-wz-rm"), 1); return wzDraw(); }
    if (!(b = t.closest("[data-wz]"))) return;
    var a = b.getAttribute("data-wz");
    if (a === "close") return wzClose();
    if (a === "back") { WZ.step--; return wzDraw(); }
    if (a === "next") { WZ.step++; return wzDraw(); }
    if (a === "keep") { setMode(WZ.m); wzClose(); editing = null; save(); return render(); }
    if (a === "even") { var c = WZ.cats[WZ.step - 2]; WZ.days.forEach(function (d) { c.per[d] = c.plan; }); return wzDraw(); }
    if (a === "build") { wzBuild(); wzClose(); editing = null; save(); return render(); }
  }
  function wzChange(e) {
    var t = e.target, c = WZ && WZ.cats[WZ.step - 2];
    if (t.hasAttribute("data-wz-day")) { var d = +t.getAttribute("data-wz-day"); WZ.days = t.checked ? WK.filter(function (x) { return x === d || WZ.days.indexOf(x) > -1; }) : WZ.days.filter(function (x) { return x !== d; });
      WZ.cats.forEach(function (k) { if (t.checked) { k.per[d] = k.extra ? 0 : k.plan; if (k.focus) k.focus[d] = FOCUS_DEF[k.k][d]; } }); return wzDraw(); }
    if (t.hasAttribute("data-wz-f")) { var f = t.getAttribute("data-wz-f"); WZ[f] = t.type === "checkbox" ? t.checked : t.value; return; }
    if (t.hasAttribute("data-wz-add") && t.value) { var nc = wzCatDef(t.value, WZ.m); nc.plan = 0; nc.per = {}; WZ.days.forEach(function (d) { nc.per[d] = 1; }); WZ.cats.push(nc); return wzDraw(); }
    if (t.hasAttribute("data-wz-h") && c) { c.per[+t.getAttribute("data-wz-h")] = Math.max(0, Math.min(12, Math.round((parseFloat(t.value) || 0) * 2) / 2)); return wzDraw(); }
    if (t.hasAttribute("data-wz-fo") && c) { c.focus[+t.getAttribute("data-wz-fo")] = t.value; return wzDraw(); }
  }
  /* lay one day out: from the start time, each category in order, its hours counted only outside prayers;
     lunch (30 min) cuts in when it comes, and a 30 min drive goes before the job if asked */
  function wzDay(dow) {
    var P = prayers(dow).map(function (p) { return [p.from, p.to]; }), lunch = mins(WZ.lunch), out = [], cur = mins(WZ.start), lunchDone = false, isha = workEnd(dow);
    var inPray = function (m) { return P.some(function (p) { return m >= p[0] && m < p[1]; }); };
    var mk = function (a, b, cat, en, ar, pomo) { var o = it(hhmm(a), hhmm(b), en, ar, { cat: cat }); if (pomo) o.pomo = 1; o.sec = "w"; return o; };
    var labels = [];
    WZ.cats.forEach(function (c) {
      var left = Math.round((+c.per[dow] || 0) * 60); if (!left) return;
      var f = c.focus ? FOCUS[c.focus[dow]] : null, cat = f ? f[0] : c.cat;
      var en = f ? f[1] : c.ico + " " + c.en, ar = f ? f[2] : c.ico + " " + c.ar;
      if (c.k === "job" && WZ.commute) { out.push(mk(cur, cur + 30, "life", "🚗 Get ready and drive to work", "🚗 اجهز وروح الشغل")); cur += 30; }
      labels.push({ c: c, f: f, h: c.per[dow] });
      // (owner, 2026-12-15) nothing starts or ends in a prayer, lunch never sits on one, and work stops at Isha
      while (inPray(cur)) cur++;
      var a = cur, last = cur;
      while (left > 0 && cur < isha) {
        if (!lunchDone && cur >= lunch && !P.some(function (p) { return cur < p[1] && cur + 30 > p[0]; })) {
          if (last > a) out.push(mk(a, last, cat, en, ar, true));
          out.push(mk(cur, cur + 30, "food", "🍽️ Lunch (30 min)", "🍽️ غدا (30 دقيقة)")); cur += 30; a = last = cur; lunchDone = true; continue;
        }
        if (!inPray(cur)) { left--; cur++; last = cur; } else cur++;
      }
      if (last > a) out.push(mk(a, last, cat, en, ar, true));
      cur = last;
    });
    return { rows: out, labels: labels };
  }
  function wzBuild() {
    if (WZ.m !== modeOf()) setMode(WZ.m);
    var W6 = WK.filter(function (d) { return d !== offDay(); });
    // the work-ish morning rows (learning, the drives) now come from the wizard
    W.myday = W.myday.filter(function (x) { return !(x.sec === "w" && /^(learn|life)$/.test(catOf(x)) && x.on && x.on.some(function (d) { return W6.indexOf(d) > -1; })); });
    if (!W.lbl) W.lbl = lblNow();
    WK.forEach(function (dow) {
      if (dow === offDay()) return;
      var key = tpl(dow);
      if (WZ.days.indexOf(dow) < 0) { W.days[key] = []; W.lbl[key] = { ico: "🌿", fen: "Free day", far: "يوم حر", len: "No work planned this day", lar: "مفيش شغل متخطط اليوم ده" }; return; }
      var r = wzDay(dow), main = r.labels.filter(function (l) { return l.c.k !== "learn" && l.c.k !== "job"; });
      var name = function (l, ar) { return l.f ? (ar ? l.f[4] : l.f[3]) : (ar ? l.c.ar : l.c.en); };
      W.days[key] = r.rows;
      W.lbl[key] = { ico: (main[0] && main[0].f ? main[0].f[1] : (main[0] || r.labels[0] || { c: { ico: "🗓️" } }).c.ico).split(" ")[0],
        fen: (main.length ? main : r.labels).map(function (l) { return name(l, false); }).join(" · "), far: (main.length ? main : r.labels).map(function (l) { return name(l, true); }).join(" · "),
        len: r.labels.map(function (l) { return name(l, false) + " " + wzH(l.h) + " h"; }).join(" · "), lar: r.labels.map(function (l) { return name(l, true) + " " + wzH(l.h) + " س"; }).join(" · ") };
    });
    W.wzPlan = W.wzPlan || {}; W.wzPlan[WZ.m] = WZ.cats.map(function (c) { return [c.cat === "product" ? "bizall" : c.cat, wzWeek(c)]; });
    applyLbl();
  }
  function modeSwitch() {
    var cur = modeOf();
    return '<div class="wk-end wk-mode"><span>🧭 ' + esc(T("My mode", "وضعي")) + '</span><div class="tp__tabs">' + MODES.map(function (m) {
      return '<button type="button" data-wmode="' + m.k + '" aria-pressed="' + (cur === m.k) + '" class="' + (cur === m.k ? "is-on" : "") + '">' + m.ico + " " + esc(T(m.en, m.ar)) + (cur === m.k ? " · " + esc(T("now", "دلوقتي")) : "") + "</button>";
    }).join("") + '</div><small class="muted">' + esc(T("Tap a mode to build its week step by step from your plan (tap the one you're in to rebuild it). Drag a day onto another day to swap them, or drag a block (⠿) onto a day to move it there.", "دوس على وضع تبني أسبوعه خطوة خطوة من خطتك (دوس على اللي إنت فيه تبنيه تاني). اسحب يوم على يوم تاني تبدّلهم، أو اسحب بلوك (⠿) على يوم تنقله له.")) + "</small></div>";
  }
  function weekendSwitch() {
    var w = W.weekend === "fri" || W.weekend === "sun" ? W.weekend : "auto", pl = place(), eg = (pl.cc || "AE") === "EG";
    var autoLbl = T("Auto", "تلقائي") + " · 📍 " + (eg ? T("Egypt → Fri", "مصر ← الجمعة") : T("UAE → Sun", "الإمارات ← الأحد"));
    var b = function (v, lbl) { return '<button type="button" data-weekend="' + v + '" aria-pressed="' + (w === v) + '" class="' + (w === v ? "is-on" : "") + '">' + esc(lbl) + "</button>"; };
    return '<div class="wk-end"><span>🌿 ' + esc(T("My weekend", "الإجازة بتاعتي")) + '</span><div class="tp__tabs">' + b("auto", autoLbl) + b("fri", T("Friday", "الجمعة")) + b("sun", T("Sunday", "الأحد")) + "</div></div>";
  }
  function render() {
    // on /now the week card is kept hidden and only shares the data: nothing to draw
    if (nowHost && host.hidden) return;
    var qa = host.querySelector("[data-qa] input"), qv = qa ? qa.value : "", qf = !!qa && document.activeElement === qa, qs = qf ? [qa.selectionStart, qa.selectionEnd] : null;
    try { renderDay(); }
    catch (err) {
      try { console.error("My week:", err); } catch (x) {}
      host.innerHTML = '<div class="week-err"><b>⚠️ ' + esc(T("This part could not be drawn", "الجزء ده ما اتعرضش")) + '</b><code dir="ltr">' + esc(String(err && err.message || err)) + "</code>" +
        '<div class="week-err__acts"><button type="button" class="btn btn--ghost btn--sm" data-view="0">☀️ ' + esc(T("Back to today", "ارجع للنهارده")) + "</button>" +
        (W && ownDay(todayKey()) ? '<button type="button" class="btn btn--ghost btn--sm" data-reset-today>↺ ' + esc(T("Take this day from the week again", "رجّع اليوم ده زي الأسبوع")) + "</button>" : "") +
        '<button type="button" class="btn btn--ghost btn--sm" data-reload>⟳ ' + esc(T("Reload", "اعمل ريفريش")) + "</button></div></div>";
    }
    if (qv || qf) { var q2 = host.querySelector("[data-qa] input"); if (q2) { q2.value = qv; if (qf) { try { q2.focus({ preventScroll: true }); q2.setSelectionRange(qs[0], qs[1]); } catch (e) {} } } }
  }

  /* ⏱ Now (audit item 9): the block on now sits ~9 screens down Today, so a small bar at the top of the day
     says what it is, how long is left, ○ ticks it (the same as the row's ○), and the title scrolls to it.
     Nothing on now: the next block and when. It sticks to the top while the day scrolls. */
  function nowBar(groups, nowM) {
    var cur = null, nxt = null, rank = function (g) { return g.p ? (g.p.kind === "gap" ? 3 : g.p.kind === "pray" ? 0 : 1) : 2; };
    ["m", "w", "f"].forEach(function (k) { groups[k].forEach(function (g) {
      var a = g.p ? g.p.from : g.x.from ? mins(g.x.from) : null, z = g.p ? g.p.to : g.x.to ? mins(g.x.to) : null;
      if (a == null || z == null || z <= a) return;
      if (nowM >= a && nowM < z) { if (!cur || rank(g) < rank(cur.g)) cur = { g: g, a: a, z: z }; }
      else if (a > nowM && (!g.p || g.p.kind !== "gap") && (!nxt || a < nxt.a)) nxt = { g: g, a: a, z: z };
    }); });
    var it0 = cur || nxt; if (!it0) return "";
    var g = it0.g, title = g.p ? (g.p.kind === "pray" ? "🕌 " : "") + T(g.p.en, g.p.ar) : g.x.text || T(g.x.en, g.x.ar);
    var go = g.p ? "fx:" + fxKey(g.p) : "id:" + g.x.id, tick = g.p ? (g.p.kind === "pray" ? "pray:" + g.p.k : "") : g.x.id, dn = tick && isDone(tick);
    var when = cur ? T(howLong(nowM, it0.z) + " left", "فاضل " + howLong(nowM, it0.z)) : T(ap(it0.a) + " · in " + howLong(nowM, it0.a), ap(it0.a) + " · كمان " + howLong(nowM, it0.a));
    return '<div class="now-bar' + (cur ? "" : " is-next") + (dn ? " is-done" : "") + '" style="--cat:' + CAT[catOf(g.p || g.x)].c + '">' +
      '<b class="now-bar__lbl">' + esc(cur ? T("Now", "دلوقتي") : T("Next", "الجاي")) + "</b>" +
      '<button type="button" class="now-bar__go" data-now-go="' + esc(go) + '" title="' + esc(T("Show it in the day", "وريهولي في اليوم")) + '">' + esc(title) + "</button>" +
      '<span class="now-bar__left">' + esc(when) + "</span>" +
      (tick && cur && canTick() ? '<button type="button" class="now-bar__tick' + (dn ? " is-on" : "") + '" data-done="' + esc(tick) + '" aria-pressed="' + !!dn + '" aria-label="' + esc(g.p ? T("Prayed", "صليت") : T("Done", "خلصت")) + '">' + (dn ? "✓" : "○") + '<span class="now-bar__w"> ' + esc(g.p ? T("Prayed", "صليت") : T("Done", "خلصت")) + "</span></button>" : "") +
      // ▶ Focus (2026-12-21): the page (time.js) opens its Focus timer on the block on now
      (cur && !(g.p && g.p.kind === "pray") ? '<button type="button" class="now-bar__focus" data-now-focus="' + esc(g.x ? g.x.id : fxKey(g.p)) + '" data-focus-left="' + Math.max(1, it0.z - nowM) + '" data-focus-title="' + esc(g.p ? T(g.p.en, g.p.ar) : g.x.text || T(g.x.en, g.x.ar)) + '" aria-label="' + esc(T("Focus on this block", "ركّز على البلوك ده")) + '" title="' + esc(T("Focus on this block (F)", "ركّز على البلوك ده (F)")) + '">▶<span> ' + esc(T("Focus", "ركّز")) + "</span></button>" : "") +
      '<button type="button" class="btn btn--primary btn--sm" data-al-stop' + (adhanAud ? "" : " hidden") + ">⏹ " + esc(T("Stop", "وقّف")) + "</button></div>";
  }
  /* Quick add (audit item 10): one line at the top of the day. The block goes in the next free stretch of
     the day on screen (from now on today), 30 min unless the text ends with a length ("call the bank 15m",
     "1h"), through the same path as "+ Add a time": this day's own copy, then saved. */
  var qaMsg = null;   // what the last quick add did, under the field for a few seconds (the save's "Saved" takes the status line)
  function qaForm() {
    var msg = qaMsg && Date.now() - qaMsg.at < 15000 ? '<small class="qa__msg' + (qaMsg.bad ? " is-bad" : "") + '" role="status">' + esc(qaMsg.t) + "</small>" : "";
    return '<form class="qa" data-qa><input type="text" name="qa" maxlength="140" autocomplete="off" enterkeyhint="done" placeholder="' +
      esc(viewOff === 0 ? T("Add to today (30 min)…", "ضيف للنهارده (نص ساعة)…") : T("Add to this day (30 min)…", "ضيف لليوم ده (نص ساعة)…")) +
      '" title="' + esc(T("Goes in the next free time, 30 min; end with 15m or 1h for another length", "بيتحط في أول وقت فاضي، نص ساعة؛ اكتب في الآخر 15m أو 1h لمدة تانية")) + '" aria-label="' + esc(T("Add a block", "ضيف بلوك")) + '"><button type="submit" class="btn btn--primary btn--sm">+ ' + esc(T("Add", "ضيف")) + "</button>" + msg + "</form>";
  }
  function qaAdd(text) {
    var len = 30, m = text.match(/\s+(\d{1,3})\s*(m|min|mins|h|hr|hrs|د|دقيقة|س|ساعة)\.?$/i);
    if (m) { len = /^(h|hr|hrs|س|ساعة)$/i.test(m[2]) ? +m[1] * 60 : +m[1]; text = text.slice(0, m.index).trim(); }
    len = Math.max(5, Math.min(480, len || 30));
    if (!text) return;
    var dow = sel, busy = [];
    mdRows().filter(function (x) { return onDay(x, dow); }).concat(work()).forEach(function (x) { if (x.from && x.to && mins(x.to) > mins(x.from)) busy.push([mins(x.from), mins(x.to)]); });
    prayers(dow).concat(meetings(dow)).forEach(function (p) { busy.push([p.from, p.to]); });
    busy.sort(function (a, b) { return a[0] - b[0]; });
    var ends = mdRows().filter(function (x) { return x.sec === "f" && x.to && onDay(x, dow); }).map(function (x) { return mins(x.to); });
    var bed = ends.length ? Math.max.apply(null, ends) : 1350;
    var n = new Date(), t = viewOff === 0 ? Math.ceil((n.getHours() * 60 + n.getMinutes()) / 5) * 5 : (busy.length ? busy[0][0] : 360);
    for (var guard = 0, moved1 = true; moved1 && guard < 200; guard++) {
      moved1 = false;
      for (var i = 0; i < busy.length; i++) if (busy[i][0] < t + len && busy[i][1] > t) { t = Math.ceil(busy[i][1] / 5) * 5; moved1 = true; }
    }
    if (t + len > bed || t + len > 1439) return qaSqueeze(text, len);
    ensureOv();
    var sec = t < 420 ? "m" : t < workEnd(dow) ? "w" : "f", x = { id: uid(), sec: sec, from: hhmm(t), to: hhmm(t + len), text: text.slice(0, 140) };
    (sec === "w" ? work() : mdRows()).push(x);
    qaMsg = { at: Date.now(), t: T("✓ Added: " + text + " · " + ap(t) + " – " + ap(t + len), "✓ اتضاف: " + text + " · " + ap(t) + " – " + ap(t + len)) };
    save(); render();
    var li = host.querySelector('.week-row[data-id="' + x.id + '"]'); if (li) li.classList.add("is-new");
  }
  /* (2026-12-21) a fully planned day: the new block takes the first free-time / rest block (now or later)
     that has room, and that block gets shorter (split around it when it starts later). No such block: an
     untimed "📥 Inbox" item at the top of the day, with Plan it. Either way the line under the field says what happened. */
  var FREEC = /^(rest|wife|family|friends|me)$/;
  function qaSqueeze(text, len) {
    var dow = sel, n = new Date(), nowR = viewOff === 0 ? Math.ceil((n.getHours() * 60 + n.getMinutes()) / 5) * 5 : 0;
    var rows = mdRows().filter(function (x) { return onDay(x, dow) && !x._z && x.from && x.to; }).concat(work().filter(function (x) { return !x._z && x.from && x.to; }));
    var hard = prayers(dow).concat(meetings(dow)).map(function (p) { return [p.from, p.to]; })
      .concat(rows.filter(function (x) { return !FREEC.test(catOf(x)); }).map(function (x) { return [mins(x.from), mins(x.to)]; }));
    var ok = function (a, b) { return hard.every(function (q) { return b <= q[0] || a >= q[1]; }); };
    var cand = rows.filter(function (x) { return FREEC.test(catOf(x)) && mins(x.to) - Math.max(mins(x.from), nowR) >= len; }).sort(function (a, b) { return mins(a.from) - mins(b.from); });
    for (var i = 0; i < cand.length; i++) {
      var f = cand[i], a0 = mins(f.from), b0 = mins(f.to);
      for (var t = Math.ceil(Math.max(a0, nowR) / 5) * 5; t + len <= b0; t += 5) {
        if (!ok(t, t + len)) continue;
        ensureOv(); var fx = find(f.id); if (!fx) break;
        unanchor(fx);
        if (t <= a0) { fx.from = hhmm(t + len); if (b0 - (t + len) < 5) drop1(fx.id); }
        else { fx.to = hhmm(t); if (b0 - (t + len) >= 15) { var rest = JSON.parse(JSON.stringify(fx)); rest.id = uid(); rest.from = hhmm(t + len); rest.to = hhmm(b0); (work().indexOf(fx) > -1 ? work() : mdRows()).push(rest); } }
        var sec = t < 420 ? "m" : t < workEnd(dow) ? "w" : "f", x = { id: uid(), sec: sec, from: hhmm(t), to: hhmm(t + len), text: text.slice(0, 140) };
        (sec === "w" ? work() : mdRows()).push(x);
        qaMsg = { at: Date.now(), t: T("✓ Added: " + text + " · " + ap(t) + " – " + ap(t + len) + " (taken from " + (f.text || f.en) + ")", "✓ اتضاف: " + text + " · " + ap(t) + " – " + ap(t + len) + " (من وقت " + (f.text || f.ar || f.en) + ")") };
        save(); render();
        var li = host.querySelector('.week-row[data-id="' + x.id + '"]'); if (li) li.classList.add("is-new");
        return;
      }
    }
    ensureOv();
    mdRows().push({ id: uid(), sec: "f", inbox: 1, text: text.slice(0, 140) });
    qaMsg = { at: Date.now(), bad: true, t: T("No free " + howLong(0, len) + " left in this day: it is in 📥 Inbox at the top. Plan it when there is room.", "مفيش " + howLong(0, len) + " فاضية في اليوم ده: اتحطت في 📥 الوارد فوق. خطّطلها لما يبقى فيه وقت.") };
    save(); render();
  }
  // the day's untimed Inbox items (from a quick add with no room), each with Plan it
  function inboxBox(P) {
    var its = mdRows().filter(function (x) { return x.inbox && !x.from; });
    if (!its.length) return "";
    return '<div class="tdy-inbox"><b>📥 ' + esc(T("Inbox · not planned yet", "الوارد · لسه ما اتخططش")) + '</b><ol class="week-list">' + its.map(function (x) {
      if (editing === x.id) return row(x, P);
      return '<li class="week-row tdy-inbox__row" data-id="' + esc(x.id) + '"><span>' + esc(x.text || "") + '</span><span class="week-row__acts"><button type="button" class="btn btn--ghost btn--sm" data-edit>🗓 ' + esc(T("Plan it", "خطّطلها")) + "</button>" +
        '<button type="button" class="iconbtn" data-del aria-label="' + esc(T("Delete", "امسح")) + '" title="' + esc(T("Delete", "امسح")) + '">✕</button></span></li>';
    }).join("") + "</ol></div>";
  }
  /* Today tab (owner, 2026-11-27): the same day squares as My week, for the week of the day on screen
     (Sat → Fri), each with its date; today's has a "Today" arrow above it. A square, the calendar and
     the ← → arrows all set the same thing (viewOff, days from today), so they never disagree. */
  var OFF_MIN = -120, OFF_MAX = 60;
  function noon(d) { var x = new Date(d); x.setHours(12, 0, 0, 0); return x; }
  function offOf(d) { return Math.round((noon(d) - noon(new Date())) / 864e5); }
  /* Simple Today (owner, 2026-12-21: "it feels so complicated"): one compact day line instead of the
     ← date → row, the Today / Tomorrow buttons and the seven big day squares. Line 1: the date (opens the
     calendar), Plan tomorrow / Back to today, the save status and ⋯ (everything else). Line 2: ← seven
     small day pills (Sat → Fri, today ringed) →. The pills, the calendar, the arrows, a swipe on the plan
     and the ← → keys all set the same thing (viewOff), so they never disagree. */
  var DAY_SHORT_AR = ["حد", "اتنين", "تلات", "أربع", "خميس", "جمعة", "سبت"];
  function dayLine(vd, dayName, asTag) {
    var start = noon(vd); start.setDate(start.getDate() - ((start.getDay() + 1) % 7));
    var mon = function (d) { return d.toLocaleString(I18N_AR() ? "ar-EG" : "en", { month: "short" }); };
    var pills = [0, 1, 2, 3, 4, 5, 6].map(function (i) {
      var d = new Date(start); d.setDate(start.getDate() + i);
      var n = d.getDay(), off = offOf(d), x = DAY[asOf(d)], on = off === viewOff, out = off < OFF_MIN || off > OFF_MAX, k = iso(d);
      var what = before(k) ? T("No plans", "مفيش خطة") : k < PLAN_START ? T("Planning only", "تخطيط بس") : x.ico + " " + T(x.fen, x.far);
      return '<button type="button" role="tab" class="tdy-d' + (on ? " is-on" : "") + (off === 0 ? " is-today" : "") + (before(k) ? " is-noplan" : "") + (ownDay(k) ? " has-own" : "") +
        '" data-daygo="' + off + '" aria-selected="' + on + '"' + (out ? " disabled" : "") + ' title="' + esc(T(DAY[n].en, DAY[n].ar) + " " + d.getDate() + " " + mon(d) + " · " + what) + '">' +
        "<small>" + esc(I18N_AR() ? DAY_SHORT_AR[n] : DAY[n].en.slice(0, 2)) + "</small><b>" + d.getDate() + "</b></button>";
    }).join("");
    var ar = I18N_AR(), jump = viewOff !== 0
      ? '<button type="button" class="tdy-jump" data-view="0" aria-label="' + esc(T("Back to today", "ارجع للنهارده")) + '">☀️<span> ' + esc(T("Back to today", "ارجع للنهارده")) + "</span></button>"
      : '<button type="button" class="tdy-jump" data-view="1" aria-label="' + esc(planOff() > 1 ? T("Plan the first day", "خطّط أول يوم") : T("Plan tomorrow", "خطّط بكرة")) + '">🌙<span> ' + esc(planOff() > 1 ? T("Plan the first day", "خطّط أول يوم") : T("Plan tomorrow", "خطّط بكرة")) + "</span></button>";
    return '<div class="tdy-top"><div class="tdy-line">' +
      '<span class="dpk-wrap"><button type="button" class="dpk-btn tdy-date' + (CALP.open ? " is-on" : "") + '" data-cal-toggle aria-expanded="' + CALP.open + '" aria-label="' + esc(T("Open any day", "افتح أي يوم")) + '">' +
        esc(dayName) + ' <span class="tdy-date__d">· ' + esc((Math.abs(viewOff) > 1 ? "" : T(DAY[vd.getDay()].en.slice(0, 3), DAY[vd.getDay()].ar) + " ") + vd.getDate() + " " + mon(vd) + (vd.getFullYear() !== new Date().getFullYear() ? " " + vd.getFullYear() : "")) + '</span> <i aria-hidden="true">▾</i></button>' + (CALP.open ? calPop(vd) : "") + "</span>" +
      jump + '<span class="muted week__status" role="status">' + esc(status) + "</span>" +
      '<button type="button" class="tdy-more' + (TPAN === "menu" ? " is-on" : "") + '" data-tpanel="menu" aria-expanded="' + (TPAN === "menu") + '" aria-controls="tdyPanel" aria-label="' + esc(T("More: edit the week, calendars, settings", "أكتر: عدّل الأسبوع، الكالندر، الإعدادات")) + '" title="' + esc(T("More", "أكتر")) + '">⋯</button></div>' +
      (asTag || tzAway() ? '<div class="tdy-as">' + (asTag || "") + tzTag() + "</div>" : "") +
      // (2027-01-01) a day with its own changes no longer follows My week: say so, with the way back (ticks stay)
      (ownDay(todayKey()) && viewOff >= 0 ? '<div class="tdy-own"><span>✎ ' + esc(T("This day has its own changes, so edits in My week don't reach it.", "اليوم ده ليه تعديلاته، فتعديلات «أسبوعي» مش بتوصله.")) + '</span> <button type="button" class="linkbtn" data-reset-today>↺ ' + esc(T("Take it from the week again", "رجّعه زي الأسبوع")) + "</button></div>" : "") +
      '<div class="tdy-days" role="tablist" aria-label="' + esc(T("The days of this week", "أيام الأسبوع ده")) + '">' +
        '<button type="button" class="tdy-arrow" data-dayjump="-1" aria-label="' + esc(T("Previous day", "اليوم اللي قبله")) + '">' + (ar ? "→" : "←") + "</button>" + pills +
        '<button type="button" class="tdy-arrow" data-dayjump="1" aria-label="' + esc(T("Next day", "اليوم اللي بعده")) + '">' + (ar ? "←" : "→") + "</button></div></div>";
  }
  /* The one line of chips under quick add: each opens its full panel under the line (one at a time, all
     closed on every load; nothing is remembered). ⋯ on the day line opens the rest the same way. */
  var TPAN = "", SUMON = {};
  function progCount(groups) {
    var done = planOf(todayKey()).done, n = 0, d = 0;
    ["m", "w", "f"].forEach(function (k) { groups[k].forEach(function (g) {
      var id = g.p ? (g.p.kind === "pray" ? "pray:" + g.p.k : null) : g.x.from && g.x.to ? g.x.id : null;
      if (id) { n++; if (done[id]) d++; }
    }); });
    return { done: d, all: n };
  }
  // the calendar: a month at a time, weeks from Saturday; a dot on days that were changed or ticked
  var CALP = { open: false, ym: "" };
  function calPop(vd) {
    var ym = CALP.ym || iso(vd).slice(0, 7), y = +ym.slice(0, 4), m = +ym.slice(5, 7) - 1;
    var first = new Date(y, m, 1, 12), lead = (first.getDay() + 1) % 7, days = new Date(y, m + 1, 0).getDate(), cells = "";
    var title = first.toLocaleString(I18N_AR() ? "ar-EG" : "en", { month: "long", year: "numeric" });
    for (var i = 0; i < lead; i++) cells += "<span></span>";
    for (var dd = 1; dd <= days; dd++) {
      var d = new Date(y, m, dd, 12), off = offOf(d), k = iso(d), out = off < OFF_MIN || off > OFF_MAX;
      cells += '<button type="button" class="dpk-day' + (off === 0 ? " is-today" : "") + (off === viewOff ? " is-on" : "") + (tpl(d.getDay()) === 0 ? " dpk-off" : "") + (ownDay(k) ? " has-own" : "") +
        '" data-daygo="' + off + '"' + (out ? " disabled" : "") + ' aria-label="' + esc(T(DAY[d.getDay()].en, DAY[d.getDay()].ar) + " " + dd + " " + title) + '">' + dd + "</button>";
    }
    return '<div class="dpk-pop" role="dialog" aria-label="' + esc(T("Pick a day", "اختار يوم")) + '">' +
      '<div class="dpk-pop__head"><button type="button" class="iconbtn" data-cal-nav="-1" aria-label="' + esc(T("Previous month", "الشهر اللي قبله")) + '">' + (I18N_AR() ? "›" : "‹") + "</button><b>" + esc(title) + '</b>' +
      '<button type="button" class="iconbtn" data-cal-nav="1" aria-label="' + esc(T("Next month", "الشهر اللي بعده")) + '">' + (I18N_AR() ? "‹" : "›") + "</button></div>" +
      '<div class="dpk-pop__grid dpk-pop__dow">' + ORDER.map(function (n) { return "<i>" + esc(T(DAY[n].en, DAY[n].ar).slice(0, I18N_AR() ? 6 : 2)) + "</i>"; }).join("") + "</div>" +
      '<div class="dpk-pop__grid">' + cells + "</div>" +
      '<div class="dpk-pop__foot"><button type="button" class="btn btn--ghost btn--sm" data-daygo="0">☀️ ' + esc(T("Today", "النهارده")) + '</button><span class="muted"><i class="dpk-dot"></i> ' + esc(T("changed or ticked", "متعدّل أو متعلّم عليه")) + "</span></div></div>";
  }
  function renderDay() {
    if (mode === "today") { sel = viewDow(); var vk = todayKey(); if (GEVR && (vk < GEVR.from || vk > GEVR.to)) gcEvents(); }
    var got = timesNow(iso(dateOf(sel))), d = { en: DAY[sel].en, ar: DAY[sel].ar, len: DAY[mode === "today" ? asOf(dateOf(sel)) : tpl(sel)].len, lar: DAY[mode === "today" ? asOf(dateOf(sel)) : tpl(sel)].lar }, PR = prayers(sel), P = PR.concat(meetings(sel)), now = new Date(), nowM = now.getHours() * 60 + now.getMinutes(), hm = hhmm(nowM);
    var fri = sel === 5, isToday = sel === todayDow();
    var wEndM = workEnd(sel), secOf = function (m) { return m < 420 ? "m" : m < wEndM ? "w" : "f"; };
    var groups = { m: [], w: [], f: [] };
    var free = tpl(sel) === 0;
    anchorRows(mdRows(), sel, mode === "today" ? todayKey() : null); anchorRows(work(), sel, mode === "today" ? todayKey() : null);
    var shown = function (x) { return onDay(x, sel) && !x._z && (!essOnly() || ESS_CATS[catOf(x)]); };
    /* The three parts (owner, 2026-11-27): Morning routine and Free time never hold work. A block whose
       category is work (part-time, business, planning, job hunt, clients, learning) is always in Work,
       whatever part it was added to; the day off has no Work rows at all. */
    var isWorkRow = function (x) { return WORK_PART.test(catOf(x)); };
    var put = function (k, x) { groups[k].push({ x: x }); };
    mdRows().filter(function (x) { return shown(x) && !(x.inbox && !x.from); }).forEach(function (x) { put(x.zk === "masaa" ? (free ? "f" : secOf(mins(x.from))) : isWorkRow(x) || x.sec === "w" ? "w" : x.sec === "m" ? "m" : "f", x); });
    work().forEach(function (x) {
      if (x._z) return;
      if (essOnly() && !ESS_CATS[catOf(x)]) return; // 3+ days ahead: the essentials only
      if (isWorkRow(x)) put("w", x);
      else if (x.sec === "m" || x.sec === "f") put(x.sec, x);
      else if (free) put(x.from && mins(x.from) < 570 ? "m" : "f", x);
      else put("w", x);
    });
    ["m", "w", "f"].forEach(function (k) { groups[k].sort(function (a, b) { return mins(a.x.from || "00:00") - mins(b.x.from || "00:00"); }); });
    // where the morning ends: 7 AM, later on a gym morning or the day off
    var mEndM = groups.m.reduce(function (n, g) { return g.x.to ? Math.max(n, mins(g.x.to)) : n; }, 420);
    secOf = function (m) { return m < mEndM ? "m" : free ? "f" : m < wEndM ? "w" : "f"; };
    // each prayer and meeting goes into its part of the day, before the first row that starts after it;
    // a client meeting or its prep is work, so it is always in the Work part
    P.slice().sort(function (a, b) { return a.from - b.from; }).forEach(function (p) {
      var g = groups[p.kind !== "pray" && isWorkRow(p) ? "w" : secOf(p.from)], i = 0;
      while (i < g.length && ((g[i].p ? g[i].p.from : mins(g[i].x.from)) <= p.from)) i++;
      g.splice(i, 0, { p: p });
    });
    // the gaps between blocks (15 min or more): open business time, or free hours on Sunday
    var have = [];
    ["m", "w", "f"].forEach(function (k) { groups[k].forEach(function (g) {
      if (g.p) have.push([g.p.from, g.p.to]); else if (g.x.from && g.x.to) have.push([mins(g.x.from), mins(g.x.to)]);
    }); });
    if (essOnly()) {
      var sk = iso(dayAt(viewOff));
      sleepWins(sk).forEach(function (w) {
        var sp = { kind: "gap", cat: "sleep", from: w[0], to: w[1], en: "😴 Sleep: 6:30, up for Fajr", ar: "😴 نوم: 6:30، وتصحى للفجر" };
        var g = groups[w[0] < 600 ? "m" : "f"], i = 0;
        while (i < g.length && ((g[i].p ? g[i].p.from : mins(g[i].x.from)) <= sp.from)) i++;
        g.splice(i, 0, { p: sp }); have.push([w[0], w[1]]);
      });
    }
    have.sort(function (a, b) { return a[0] - b[0]; });
    var cur = have.length ? have[0][0] : 0, gaps = [];
    have.forEach(function (h) { if (h[0] - cur >= 15) gaps.push({ kind: "gap", cat: free || essOnly() || secOf(cur) !== "w" ? "rest" : dayFocus(sel), from: cur, to: h[0] }); cur = Math.max(cur, h[1]); });
    gaps.forEach(function (gp) {
      var fr = gp.cat === "rest"; // an empty stretch outside work time is free, never business
      gp.en = essOnly() && !free ? "Open: not planned yet (clients can book it)" : fr ? "Free: rest, family, an outing" : "Open time → " + CAT[gp.cat].en + ": the next task from the desk";
      gp.ar = essOnly() && !free ? "مفتوح: لسه ما اتخططش (العملاء يقدروا يحجزوه)" : fr ? "حر: راحة والعيلة وخروجة" : "وقت مفتوح ← " + CAT[gp.cat].ar + ": المهمة الجاية من الـdesk";
      var g = groups[secOf(gp.from)], i = 0;
      while (i < g.length && ((g[i].p ? g[i].p.from : mins(g[i].x.from)) <= gp.from)) i++;
      g.splice(i, 0, { p: gp });
    });
    var nextP = isToday ? PR.filter(function (p) { return p.iq > nowM; })[0] : null;
    var bed = mdRows().filter(function (x) { return x.sec === "f" && shown(x); }).map(function (x) { return mins(x.to); }).sort(function (a, b) { return b - a; })[0] || 1320;
    var sleep = (prayers((sel + 1) % 7)[0].from + 1440 - bed) % 1440;
    var j = jobs();
    // every block of the day, by time, for the strip and the totals
    var blocks = [];
    ["m", "w", "f"].forEach(function (k) { groups[k].forEach(function (g) {
      if (g.p) blocks.push({ from: g.p.from, to: g.p.to, cat: catOf(g.p), name: T(g.p.en, g.p.ar) });
      else if (g.x.from && g.x.to) blocks.push({ from: mins(g.x.from), to: mins(g.x.to), cat: catOf(g.x), name: g.x.text || T(g.x.en, g.x.ar) });
    }); });
    blocks.sort(function (a, b) { return a.from - b.from; });
    var d0 = blocks.length ? blocks[0].from : 300, d1 = blocks.length ? Math.max.apply(null, blocks.map(function (b) { return b.to; })) : 1320, span = Math.max(60, d1 - d0);
    var tot = {}; blocks.forEach(function (b) {
      // a prayer or meeting on top of a block counts once: only the part not covered by an earlier block
      tot[b.cat] = (tot[b.cat] || 0) + (b.to - b.from);
    });
    var hours = []; for (var hh = Math.ceil(d0 / 60) * 60; hh <= d1; hh += 120) hours.push(hh);
    var strip = '<div class="day-strip" aria-hidden="true"><div class="day-strip__bar">' +
      blocks.map(function (b) { return '<i style="--cat:' + CAT[b.cat].c + ";left:" + ((b.from - d0) / span * 100).toFixed(2) + "%;width:" + ((b.to - b.from) / span * 100).toFixed(2) + '%" title="' + esc(ap(b.from) + " – " + ap(b.to) + " · " + b.name) + '"></i>'; }).join("") +
      (isToday && nowM >= d0 && nowM <= d1 ? '<b class="day-strip__now" style="left:' + ((nowM - d0) / span * 100).toFixed(2) + '%"><span>' + esc(ap(nowM)) + "</span></b>" : "") +
      '</div><div class="day-strip__hours">' + hours.map(function (h) { return '<span style="left:' + ((h - d0) / span * 100).toFixed(2) + '%">' + esc(ap(h).replace(":00", "")) + "</span>"; }).join("") + "</div></div>";
    // one part's summary: its hours per category (business as one), prayers and meetings on top of the blocks
    var secSum = function (k) {
      var map = {}, lo = 1440, hi = 0, got = {}, all = 0;
      var fill = function (a, b, c, over) { lo = Math.min(lo, a); hi = Math.max(hi, b); for (var m = a; m < b; m++) if (over || !map[m]) map[m] = c; };
      groups[k].forEach(function (g) { if (!g.p && g.x.from && g.x.to) fill(mins(g.x.from), mins(g.x.to), catOf(g.x), false); });
      groups[k].forEach(function (g) { if (g.p) fill(g.p.from, g.p.to, catOf(g.p), g.p.kind !== "gap"); });
      for (var m in map) { var c = map[m], grp = GROUPS[0].cats.indexOf(c) > -1 ? "g:biz" : /^buf/.test(c) ? "g:spare" : c; got[grp] = (got[grp] || 0) + 1; all++; }
      if (!all) return { range: "", html: "" };
      var lbl = function (c) { var g = c === "g:biz" ? GROUPS[0] : c === "g:spare" ? GROUPS[3] : null, cc = g ? null : CAT[c]; return { c: g ? CAT[g.cats[0]].c : cc.c, t: g ? g.ico + " " + T(g.en, g.ar) : cc.ico + " " + T(cc.en, cc.ar).replace(/ · .*/, "") }; };
      return { range: " · " + ap(lo) + " – " + ap(hi) + " · " + howLong(0, all),
        html: '<p class="day-sec__sum">' + Object.keys(got).sort(function (a, b) { return got[b] - got[a]; }).map(function (c) { var l = lbl(c);
          return '<i class="day-cat" style="--cat:' + l.c + '">' + esc(l.t) + " <b>" + esc(howLong(0, got[c])) + "</b> <small>" + Math.round(got[c] / all * 100) + "%</small></i>"; }).join("") + "</p>" };
    };
    /* Simple mode (Today, 2026-12-21): a part's heading is its name and length only; its hours by
       category (and the office split) come with the small "i" beside it. The heading itself still folds the
       part (remembered, as before); the "i" is in memory only, closed on every load. */
    var sec = function (k, title, more) {
      var shut = !!SECSHUT[k], n = groups[k].filter(function (g) { return !g.p; }).length, sm = secSum(k), simple = mode === "today", info = simple && !!SUMON[k];
      var len = sm.range ? sm.range.split(" · ").pop() : "";
      var allIds = groups[k].map(function (g) { return g.p ? (g.p.kind === "pray" ? "pray:" + g.p.k : "") : g.x.from && g.x.to ? g.x.id : ""; }).filter(Boolean);
      return '<h3 class="day-sec' + (simple ? " day-sec--simple" : "") + '"><button type="button" class="day-sec__btn" data-sec-fold="' + k + '" aria-expanded="' + !shut + '"><em aria-hidden="true">' + (shut ? "▸" : "▾") + "</em> " + esc(simple ? title + (len ? " · " + len : "") : title + (more || "") + sm.range) +
        (shut ? ' <small>· ' + n + " " + esc(T("blocks", "بلوك")) + "</small>" : "") + "</button>" +
        (simple && canTick() && allIds.length ? '<button type="button" class="day-sec__all" data-sec-all="' + esc(allIds.join(",")) + '" title="' + esc(T("Mark every block of this part done", "علّم على كل بلوكات الجزء ده")) + '">✓ ' + esc(T("all", "الكل")) + "</button>" : "") +
        (simple && sm.html ? '<button type="button" class="day-sec__info' + (info ? " is-on" : "") + '" data-sec-info="' + k + '" aria-expanded="' + info + '" aria-label="' + esc(T("Hours by category", "الساعات حسب النوع")) + '" title="' + esc(T("Hours by category", "الساعات حسب النوع")) + '">i</button>' : "") + "</h3>" +
        (!simple ? sm.html : info ? '<div class="day-sec__more"><small class="muted">' + esc((more ? more.trim().replace(/^·\s*/, "") + " · " : "") + sm.range.replace(/^ · /, "")) + "</small>" + sm.html + "</div>" : "") +
        '<div class="day-sec__body"' + (shut ? " hidden" : "") + '><ol class="week-list" data-sec="' + k + '">' + groups[k].map(function (g) { return g.p ? fixedRow(g.p) : row(g.x, P); }).join("") + "</ol>" +
        '<div class="week__foot"><button type="button" class="btn btn--ghost btn--sm" data-add="' + k + '">+ ' + esc(T("Add a time", "ضيف وقت")) + "</button>" +
        (k === "w" ? '<button type="button" class="btn btn--ghost btn--sm" data-meet>🤝 ' + esc(T("Client meeting", "ميعاد عميل")) + "</button>" : "") + "</div></div>";
    };
    var tday = mode === "today", ov = curOv();
    var doneN = ov && ov.done ? Object.keys(ov.done).length : 0;
    var vd = dayAt(viewOff);
    var fd0 = new Date(PLAN_START + "T12:00:00"), firstDay = { en: DAY[fd0.getDay()].en, ar: DAY[fd0.getDay()].ar, d: fd0.getDate() + " " + fd0.toLocaleString(I18N_AR() ? "ar-EG" : "en", { month: "short" }) };
    var dayName = viewOff > 1 && viewOff === planOff() ? "🚀 " + T("First day of the plan", "أول يوم في الخطة") : viewOff === 0 ? "☀️ " + T("Today", "النهارده") : viewOff === 1 ? "🌙 " + T("Tomorrow", "بكرة") : viewOff === -1 ? "⏪ " + T("Yesterday", "امبارح") : (viewOff < 0 ? "📜 " : "📅 ") + T(DAY[sel].en, DAY[sel].ar);
    var asD = asOf(vd), asTag = iso(vd) < PLAN_START && !before(iso(vd)) ? ' <b class="day-as">🧭 ' + esc(T("Planning only · the full plan starts " + firstDay.en + " " + firstDay.d, "تخطيط بس · الخطة كلها تبدأ " + firstDay.ar + " " + firstDay.d)) + "</b>" : asD !== tpl(vd.getDay()) ? ' <b class="day-as">' + DAY[asD].ico + " " + esc(T("runs as " + DAY[asD].en + " (" + DAY[asD].fen + ")", "زي يوم " + DAY[asD].ar + " (" + DAY[asD].far + ")")) + "</b>" : "";
    // what the old "From My week…" bar said; it lives in ⋯ now, with Edit the week and the calendars
    var barTxt = essOnly() ? T("Only the essentials: plan this day when it is 2 days away", "الأساسيات بس: خطّط اليوم ده لما يبقى فاضل عليه يومين") : (viewOff < 0
        ? (ov ? T("✎ This day had its own changes · ✓ " + doneN + " done", "✎ اليوم ده كان متعدّل · ✓ " + doneN + " خلص") : T("This day as it was in My week (nothing ticked)", "اليوم ده زي ما كان في أسبوعي (مفيش حاجة متعلّم عليها)"))
        : viewOff > 1 ? (ov ? T("✎ This day is planned, the week is as it was", "✎ اليوم ده متخطط، والأسبوع زي ما هو") : T("From My week. Change anything: it changes this day only", "من أسبوعي. عدّل أي حاجة: بتتغير اليوم ده بس"))
        : viewOff
        ? (ov ? T("✎ Tomorrow is planned, the week is as it was", "✎ بكرة متخطط، والأسبوع زي ما هو") : T("Tomorrow from My week. Change anything: it changes tomorrow only", "بكرة من أسبوعي. عدّل أي حاجة: بتتغير بكرة بس"))
        : (ov ? T("✎ Changed for today only, the week is as it was", "✎ متعدّل للنهارده بس، والأسبوع زي ما هو") : T("From My week. Change anything: it changes today only", "من أسبوعي. عدّل أي حاجة: بتتغير النهارده بس"))) + (doneN && viewOff === 0 ? " · ✓ " + doneN : "");
    var dayFor = '<p class="week__for"><b>' + esc(T(d.en, d.ar)) + " " + dateOf(sel).getDate() + ":</b> " + (cardPills(sel) || esc(T(d.len, d.lar))) +
        (nextP ? ' · <b>🕌 ' + esc(T(nextP.en + " iqama " + ap(nextP.iq), "إقامة " + nextP.ar + " " + ap(nextP.iq))) + "</b>" : "") +
        " · " + gymNote() + " · 😴 " + esc(T("sleep ", "نوم ") + howLong(0, sleep)) + "</p>";
    var menuPanel = function () {
      return '<div class="tdy-menu">' + dayFor +
        '<div class="today-bar"><span>' + esc(barTxt) + "</span>" +
          (ov ? '<button type="button" class="btn btn--ghost btn--sm" data-reset-today>↺ ' + esc(T("Back to the week", "رجّعه زي الأسبوع")) + "</button>" : "") +
          '<button type="button" class="btn btn--ghost btn--sm" data-to-week>🗓️ ' + esc(T("Edit the week", "عدّل الأسبوع")) + "</button></div>" +
        (viewOff < 0 ? "" : gcBar()) +
        '<div class="tdy-menu__go"><button type="button" class="btn btn--ghost btn--sm" data-tpanel="rg">📈 ' + esc(T("Plan vs real: weeks or any dates", "الخطة والحقيقة: أسابيع أو أي تواريخ")) + "</button>" +
          (viewOff === 0 ? '<button type="button" class="btn btn--ghost btn--sm" data-tpanel="al">⚙ ' + esc(T("Prayer & adhan settings", "إعدادات الصلاة والأذان")) + "</button>" : "") + "</div>" +
        '<div class="tdy-opts">' +
          '<label><input type="checkbox" data-opt="auto"' + (opt("auto") ? " checked" : "") + "> " + esc(T("Past blocks count as done unless I mark them missed (tap ✓ → ✗)", "البلوكات اللي وقتها خلص تتحسب خلصت إلا لو علّمت إنها فاتتني (دوس ✓ ← ✗)")) + "</label>" +
          '<label><input type="checkbox" data-opt="isha"' + (opt("isha") ? " checked" : "") + "> " + esc(T("Warn me about work after Isha", "نبّهني لو فيه شغل بعد العشا")) + "</label></div>" +
        '<p class="tdy-kbd muted">⌨ ' + esc(T("Shortcuts: N add · Space done · ← → days · T today · F focus · 1–4 tabs", "اختصارات: N ضيف · Space خلصت · ← → الأيام · T النهارده · F ركّز · 1–4 التابات")) + "</p></div>";
    };
    var panelBox = function (body) {
      return body ? '<div class="tdy-panel" id="tdyPanel" data-tpanel-box="' + TPAN + '">' + body + '<button type="button" class="tdy-panel__x" data-tpanel="' + TPAN + '">✕ ' + esc(T("Close", "اقفل")) + "</button></div>" : "";
    };
    // the chips (progress, clashes, jobs, Top 3, plan vs real) and the one panel that is open
    var tdyChips = function () {
      var j = jobs(), pc = viewOff <= 0 ? progCount(groups) : null, cl = viewOff >= 0 ? clashes(sel) : null;
      var ncl = cl ? cl.rows.length + cl.two.length + cl.rules.length : 0, pvr = viewOff <= 0 ? realPanel(nowM) : "";
      var list = [];
      if (pc && pc.all) list.push({ k: "pg", t: "✓ " + pc.done + "/" + pc.all, l: T("Progress and plan vs real: " + pc.done + " of " + pc.all + " blocks done", "التقدّم والخطة والحقيقة: " + pc.done + " من " + pc.all + " بلوك خلصوا"), c: pc.done >= pc.all ? " is-good" : "" });
      if (ncl) list.push({ k: "clash", t: "⚠ " + ncl, l: T(ncl + " clash" + (ncl > 1 ? "es" : "") + " on this day", "فيه " + ncl + " تعارض في اليوم ده"), c: " is-warn" });
      if (!j.rest) list.push({ k: "jobs", t: "🎯 " + T("Jobs", "وظايف") + " " + j.today + "/" + j.quota, l: T("Job applications today: " + j.today + " of " + j.quota, "التقديم النهارده: " + j.today + " من " + j.quota), c: j.today >= j.quota ? " is-good" : "" });
      list.push({ k: "t3", t: "⭐ " + T("Top 3", "أهم 3"), l: T("Top 3", "أهم 3"), c: "" });
      // owner, 2026-12-22: "I can't find the calendar": Google sits in the chips, not only in ⋯
      if (!LOCAL && viewOff >= 0) list.push({ k: "gc", t: "📅 " + (GC.connected ? T("Google ✓", "جوجل ✓") : T("Connect Google", "اربط جوجل")), l: GC.connected ? T("Google Calendar is connected", "جوجل كالندر مربوط") : T("Connect Google Calendar", "اربط جوجل كالندر"), c: GC.connected ? " is-good" : "" });
      var ok = list.map(function (x) { return x.k; }).concat(["menu", "rg"], viewOff === 0 ? ["al"] : []);
      if (TPAN && ok.indexOf(TPAN) < 0) TPAN = "";
      var body = "";
      // progress and plan vs real are one panel: how the day is going
      if (TPAN === "pg") body = progressPanel(groups, viewOff < 0 ? 1440 : nowM) + pvr;
      else if (TPAN === "clash") body = clashBar();
      else if (TPAN === "jobs") body = jobsCard();
      else if (TPAN === "t3") body = top3Panel();
      else if (TPAN === "gc") body = gcBar();
      else if (TPAN === "menu") body = menuPanel();
      else if (TPAN === "rg") { var rgo = RG.open; RG.open = true; body = rangePanel(); RG.open = rgo; }
      else if (TPAN === "al") body = '<div class="tdy-al"><b>⚙ ' + esc(T("Prayer & adhan settings", "إعدادات الصلاة والأذان")) + "</b>" + alertBar() + "</div>";
      return '<div class="tdy-chips" role="group" aria-label="' + esc(T("This day at a glance", "اليوم ده في سطر")) + '">' + list.map(function (x) {
        return '<button type="button" class="tdy-chip' + x.c + (TPAN === x.k ? " is-on" : "") + '" data-tpanel="' + x.k + '" aria-expanded="' + (TPAN === x.k) + '" aria-controls="tdyPanel" aria-label="' + esc(x.l) + '" title="' + esc(x.l) + '">' + esc(x.t) + "</button>";
      }).join("") + "</div>" + panelBox(body);
    };
    var headToday = dayLine(vd, dayName, asTag) + (viewOff === 0 ? nowBar(groups, nowM) : "") + (viewOff >= 0 ? qaForm() : "");
    // before the plan's first day (Mon 7 Dec; Sat 5 Dec is planning only): Today says so; Tomorrow on Wednesday shows Thursday
    if (tday && viewOff < 0 && before(iso(vd))) {
      var startD = new Date(PLAN_START + "T12:00:00");
      // a day with no plan: a small sleeping moon, and the way to the first day
      // no plan yet, but client meetings and accepted Google events still happen that day (owner, 2026-12-02)
      var waitMeet = meetings(sel).filter(function (p) { return p.kind === "meet"; }).sort(function (x, y) { return x.from - y.from; });
      var meetList = waitMeet.length ? '<div class="plan-meets"><b>' + esc(T("Still on this day", "عندك برضه اليوم ده")) + "</b>" + waitMeet.map(function (p) {
        return '<div class="plan-meets__row"><span class="plan-meets__t" dir="ltr">' + esc(ap(p.from)) + "</span><span><b>" + esc(T(p.en, p.ar)) + "</b><small>" + esc(T(p.sub[0], p.sub[1])) + "</small></span>" +
          (p.link ? '<a class="btn btn--primary btn--sm" href="' + esc(p.link) + '" target="_blank" rel="noopener">' + esc(T("Join", "ادخل")) + "</a>" : "") + "</div>";
      }).join("") + "</div>" : "";
      host.innerHTML = headToday + (TPAN === "menu" ? panelBox(menuPanel()) : "") + meetList + '<div class="plan-wait"><div class="nop" aria-hidden="true"><i class="nop__star nop__star--1">✦</i><i class="nop__star nop__star--2">✦</i><i class="nop__star nop__star--3">✧</i>' +
        '<div class="nop__moon"><span class="nop__eye nop__eye--l"></span><span class="nop__eye nop__eye--r"></span><span class="nop__mouth"></span><span class="nop__cheek nop__cheek--l"></span><span class="nop__cheek nop__cheek--r"></span></div>' +
        '<b class="nop__z nop__z--1">z</b><b class="nop__z nop__z--2">z</b><b class="nop__z nop__z--3">Z</b><div class="nop__cloud"></div></div>' +
        "<b>" + esc(viewOff === 0 ? T("No plans today", "مفيش خطة النهارده") : T("No plans this day", "مفيش خطة اليوم ده")) + "</b><span>" +
        esc(T("Rest easy. Your plan starts on " + firstDay.en + " " + firstDay.d + ".", "ارتاح. خطتك بتبدأ " + firstDay.ar + " " + firstDay.d + ".")) + "</span>" +
        '<button type="button" class="btn btn--primary btn--sm" data-view="1">🌙 ' + esc(T("Plan " + firstDay.en + " now", "خطّط " + firstDay.ar + " دلوقتي")) + "</button></div>";
      return;
    }
    var secs = sec("m", T(SEC.m.en, SEC.m.ar)) +
      sec("w", free ? T("🌿 " + DAY[sel].en + ": free day, no office, no business", "🌿 " + DAY[sel].ar + ": يوم حر، مفيش مكتب ولا بيزنس") : essOnly() ? T("☀️ The day: only the essentials", "☀️ اليوم: الأساسيات بس") : T(SEC.w.en, SEC.w.ar), free || essOnly() ? "" : officeSplit()) +
      sec("f", T(SEC.f.en, SEC.f.ar));
    host.innerHTML = (tday
      // Today (2026-12-21): the day line, Now, quick add, one line of chips, then straight to the plan;
      // the analytics stay under the day. Plan vs real for weeks and the adhan settings are in ⋯.
      ? headToday + tdyChips() + planToday() + inboxBox(P) + '<div class="tdy-plan">' + strip + secs + "</div>" + timePanel()
      : '<div class="card__head week__head"><h2>🗓️ ' + esc(T("My week", "أسبوعي")) + '</h2><span class="muted week__status">' + esc(status) + "</span></div>" +
      modeSwitch() + weekendSwitch() + restTable() +
      dayFor + clashBar() + top3Panel() + timePanel() + strip + secs + jobsCard() + rangePanel()) +
      '<p class="muted day-note">' + esc(T("Prayers: " + (got.place.name || "Dubai") + (got.src === "device" ? ", worked out on this device" : ", times from AlAdhan") + ". Each prayer is 30 min at most, from about 10 min before the iqama, on quarter hours (Jumu'ah is longer, for the khutba); change your mosque's wait on the Time page. Client meetings come from Clients by themselves, each with 15 min of prep before (when that time is free). Morning and evening are the same every day; the work part is this day's own. Every block = the work + 25% buffer (the bar under it). 🍅 = 25 min focus, 5 min break; the clock stops for prayer and meetings. Drag ⠿ to reorder.",
        "الصلاة: " + (got.place.name || "دبي") + (got.src === "device" ? "، محسوبة على الجهاز" : "، المواعيد من AlAdhan") + ". كل صلاة 30 دقيقة بالكتير، من قبل الإقامة بحوالي 10 دقايق، على أرباع الساعة (الجمعة أطول عشان الخطبة)؛ غيّر انتظار مسجدك من صفحة Time. مواعيد العملاء بتيجي من Clients لوحدها، وقبل كل واحد ربع ساعة تحضير (لو الوقت ده فاضي). الصبح والليل نفسهم كل يوم؛ جزء الشغل خاص باليوم ده. كل بلوك = الشغل + 25% وقت احتياطي (الشريط اللي تحته). 🍅 = 25 دقيقة تركيز و5 بريك؛ العداد بيقف للصلاة والمواعيد. اسحب ⠿ عشان ترتّب.")) + "</p>" +
      (tday ? "" : '<div class="week-post"><span class="week-chip week-chip--uae">🇦🇪 ' + esc(T("Post, UAE time: LinkedIn Wed Thu Fri 4 PM · Instagram Tue Wed Thu 9 AM", "النشر بتوقيت الإمارات: LinkedIn الأربعاء والخميس والجمعة 4 العصر · Instagram الثلاثاء والأربعاء والخميس 9 الصبح")) + "</span>" +
        '<span class="week-chip week-chip--egy">🇪🇬 ' + esc(T("Post, Egypt time: TikTok Sat 1 PM · Sun 9 AM · Mon 1 PM", "النشر بتوقيت مصر: TikTok السبت 1 الضهر · الأحد 9 الصبح · الاثنين 1 الضهر")) + "</span></div>" +
      '<details class="week-pic"><summary>🖼️ ' + esc(T("The whole week as one picture", "الأسبوع كله في صورة واحدة")) + "</summary>" +
        '<a href="/assets/week/routine-waterfall-v2-k7q2.png" target="_blank" rel="noopener"><img loading="lazy" src="/assets/week/routine-waterfall-v2-k7q2.png" alt="' + esc(T("Weekly routine waterfall", "شلال الروتين الأسبوعي")) + '"></a>' +
        '<div class="week-pic__acts">' +
          '<a class="btn btn--primary btn--sm" href="/assets/week/routine-waterfall-v2-k7q2.png" download="my-week.png">⬇ ' + esc(T("Download the week", "نزّل صورة الأسبوع")) + "</a>" +
        "</div></details>");
    // sounds (only for today): 3 notes when a prayer comes in; 2 when focus starts, 1 when a break starts
    if (!isToday) return;
    var TP = P;
    PR.forEach(function (p) { var key = ymd(now) + p.k; if ((hm === hhmm(p.at) || hm === hhmm(p.from)) && !alerted[key + hm]) { alerted[key + hm] = 1; if (!AL.on) beep(3); } });   // with the adhan sound on, no tones
    var liveRow = mdRows().filter(shown).concat(work()).filter(function (x) { return x.pomo && hm >= x.from && hm < x.to; })[0], ph = "";
    if (liveRow) { var pm = pomo(liveRow, TP, nowM); ph = liveRow.id + (pm.pray ? "p" : pm.focus ? "f" + pm.cycle : "b" + pm.cycle); }
    if (lastPhase && ph && ph !== lastPhase) beep(ph.indexOf("f") > -1 ? 2 : 1);
    lastPhase = ph;
  }

  /* Before-the-adhan reminder (owner, 2026-11-24): a sound N minutes before every adhan of today
     (default 10), from where you are. The sound is chosen: three tones, a bell, beeps, or your own
     file (an adhan recording you pick; kept in this browser only). Settings live in this browser.
     A browser only plays sound after you have clicked on the page once. */
  var AL = (function () { try { return JSON.parse(localStorage.getItem("week.alert") || "null") || {}; } catch (e) { return {}; } })();
  if (AL.on == null) AL.on = true;
  if (!(AL.before >= 0)) AL.before = 10;
  /* owner, 2026-11-27: no music. At the adhan time the adhan itself plays (Makkah or Madinah, or his own
     file); the reminder N minutes before is the first takbir of that adhan, then it fades. */
  if (AL.sound === "custom") AL.adhan = "custom";                          // his own file was the reminder: now it is the adhan
  if (["takbir", "none"].indexOf(AL.sound) < 0) AL.sound = "takbir";       // the old tones, bell and beeps are gone
  if (["makkah", "madinah", "custom", "off"].indexOf(AL.adhan) < 0) AL.adhan = "makkah";
  var alFired = {};
  function alSave() { try { localStorage.setItem("week.alert", JSON.stringify(AL)); } catch (e) {} }
  function tone(seq) {
    try {
      var A = window.AudioContext || window.webkitAudioContext; if (!A) return;
      var ac = beep.ac || (beep.ac = new A()); if (ac.state === "suspended") ac.resume();
      seq.forEach(function (n) {
        var o = ac.createOscillator(), g = ac.createGain(), t0 = ac.currentTime + n.t;
        o.type = n.type || "sine"; o.frequency.value = n.f;
        g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(n.v || 0.3, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + n.d);
        o.connect(g); g.connect(ac.destination); o.start(t0); o.stop(t0 + n.d + 0.05);
      });
    } catch (e) {}
  }
  // little sound effects on /now: a soft 3D click, coins for money, a pop for a new note (mute with 🔊)
  var SFX = (function () { try { return localStorage.getItem("now.sfx") !== "off"; } catch (e) { return true; } })(), sndOpen = false;
  function sfx(k) {
    if (!SFX) return;
    if (k === "click") tone([{ f: 2200, d: 0.03, t: 0, v: 0.035, type: "triangle" }, { f: 150, d: 0.07, t: 0, v: 0.09 }]);
    else if (k === "coin") tone([{ f: 988, d: 0.12, t: 0, v: 0.12, type: "square" }, { f: 1319, d: 0.5, t: 0.09, v: 0.1, type: "square" }, { f: 2637, d: 0.4, t: 0.09, v: 0.03 }]);
    else if (k === "spend") tone([{ f: 1319, d: 0.1, t: 0, v: 0.08, type: "triangle" }, { f: 880, d: 0.12, t: 0.07, v: 0.08, type: "triangle" }, { f: 220, d: 0.18, t: 0.12, v: 0.1 }]);
    else if (k === "pop") tone([{ f: 420, d: 0.07, t: 0, v: 0.1 }, { f: 840, d: 0.12, t: 0.04, v: 0.08 }]);
    else if (k === "page") tone([{ f: 600, d: 0.08, t: 0, v: 0.05, type: "triangle" }, { f: 900, d: 0.1, t: 0.05, v: 0.05, type: "triangle" }]);
  }
  var adhanAud = null, adhanFade = null;
  function adhanStop() { clearInterval(adhanFade); adhanFade = null; if (adhanAud) { try { adhanAud.pause(); } catch (e) {} adhanAud = null; } alRefresh(); }
  function adhanSrc() {
    if (AL.adhan === "custom") { var src = ""; try { src = localStorage.getItem("week.alert.file") || ""; } catch (e) {} if (src) return src; }
    return "/assets/adhan/" + (AL.adhan === "madinah" ? "madinah" : "makkah") + ".mp3?v=1";
  }
  // the whole adhan, or only its first takbir (about 10 seconds, then it fades out)
  function playAdhan(whole) {
    adhanStop();
    try {
      // owner, 2026-11-27: the reminder is always the first 10 seconds of the second adhan (Madinah)
      var a = new Audio(whole ? adhanSrc() : "/assets/adhan/madinah.mp3?v=1"); adhanAud = a; a.volume = 1;
      a.addEventListener("ended", function () { if (adhanAud === a) adhanStop(); });
      a.play().then(alRefresh).catch(function () { if (adhanAud === a) { adhanAud = null; alRefresh(); } note(T("Tap the page once so the browser lets the adhan play.", "دوس على الصفحة مرة عشان المتصفح يسمح بتشغيل الأذان.")); });
      if (!whole) setTimeout(function () {
        if (adhanAud !== a) return;
        adhanFade = setInterval(function () { if (adhanAud !== a) return clearInterval(adhanFade); if (a.volume > 0.08) a.volume = Math.max(0, a.volume - 0.07); else adhanStop(); }, 150);
      }, 9000);
    } catch (e) {}
  }
  function playAlert() { if (AL.sound !== "none") playAdhan(false); }
  // the Stop button comes and goes with the sound, without waiting for the next redraw
  function alRefresh() { var on = !!adhanAud; [host, nowHost].forEach(function (h) { if (!h) return; var b = h.querySelectorAll("[data-al-stop]"); for (var i = 0; i < b.length; i++) b[i].hidden = !on; }); }
  // the buttons of the sound bar, the same on Time and on Now
  function alClick(t) {
    if (t.closest("[data-al-stop]")) { adhanStop(); return true; }
    if (t.closest("[data-al-test-adhan]")) { playAdhan(true); return true; }
    if (t.closest("[data-al-test]")) { playAlert(); try { if (window.Notification && Notification.permission === "default") Notification.requestPermission(); } catch (e) {} return true; }
    return false;
  }
  /* One adhan for all the open tabs of this browser (/time and /now): the first tab to reach it writes
     alFired:<date><prayer> and plays; the others see the key and stay quiet. Keys of other days are dropped. */
  function alClaim(k) {
    try {
      var name = "alFired:" + k, mine = Math.random().toString(36).slice(2);
      if (localStorage.getItem(name)) return false;
      localStorage.setItem(name, mine);
      for (var i = localStorage.length - 1; i >= 0; i--) { var n = localStorage.key(i); if (n && n.indexOf("alFired:") === 0 && n.slice(8, 18) !== k.slice(0, 10)) localStorage.removeItem(n); }
      return localStorage.getItem(name) === mine;
    } catch (e) { return true; }
  }
  function checkAlert() {
    if (!AL.on || !W) return;
    var now = new Date(), nowM = now.getHours() * 60 + now.getMinutes(), day = ymd(now);
    prayers(todayDow()).forEach(function (p) {
      var at = p.at - (+AL.before || 0), key = day + p.k;
      // the adhan itself, when its time comes
      if (AL.adhan !== "off" && nowM >= p.at && nowM < p.at + 2 && !alFired[key + "A"]) {
        alFired[key + "A"] = 1;
        if (!alClaim(key + "A")) return;   // another open tab (Time and Now) already plays it
        playAdhan(true);
        var am = T(p.en + " adhan now · iqama " + ap(p.iq), "أذان " + p.ar + " دلوقتي · الإقامة " + ap(p.iq));
        try { if (window.Notification && Notification.permission === "granted") new Notification("🕌 " + T(p.en, p.ar), { body: am, tag: key + "A" }); } catch (e) {}
        note("🕌 " + am); return;
      }
      if ((+AL.before || 0) > 0 && nowM >= at && nowM < at + 2 && !alFired[key]) {
        alFired[key] = 1;
        if (!alClaim(key)) return;
        playAlert();
        var msg = T(p.en + " adhan in " + (AL.before || 0) + " min (" + ap(p.at) + ") · iqama " + ap(p.iq), "أذان " + p.ar + " بعد " + (AL.before || 0) + " دقيقة (" + ap(p.at) + ") · الإقامة " + ap(p.iq));
        try { if (window.Notification && Notification.permission === "granted") new Notification("🕌 " + T(p.en, p.ar), { body: msg, tag: key }); } catch (e) {}
        note("🕌 " + msg);
      }
    });
  }
  function alertBar() {
    var o = function (cur, v, l) { return '<option value="' + v + '"' + (cur === v ? " selected" : "") + ">" + esc(l) + "</option>"; };
    var has = false; try { has = !!localStorage.getItem("week.alert.file"); } catch (e) {}
    return '<div class="al-bar"><label class="al-on"><input type="checkbox" data-al-on' + (AL.on ? " checked" : "") + "> 🕌 " + esc(T("Adhan sound", "صوت الأذان")) + "</label>" +
      '<label>' + esc(T("At the adhan", "وقت الأذان")) + ' <select data-al-adhan aria-label="' + esc(T("The adhan", "الأذان")) + '">' + o(AL.adhan, "makkah", T("🕋 Makkah", "🕋 مكة")) + o(AL.adhan, "madinah", T("🕌 Madinah", "🕌 المدينة")) + o(AL.adhan, "custom", T("📁 My own file", "📁 ملف من عندي")) + o(AL.adhan, "off", T("🔕 No sound", "🔕 من غير صوت")) + "</select></label>" +
      (AL.adhan === "custom" ? '<label class="btn btn--ghost btn--sm al-file">' + esc(has ? T("Change the file", "غيّر الملف") : T("Choose a file", "اختار ملف")) + '<input type="file" accept="audio/*" data-al-file hidden></label>' : "") +
      '<button type="button" class="btn btn--ghost btn--sm" data-al-test-adhan>▶ ' + esc(T("Hear it", "اسمعه")) + "</button>" +
      '<label><input type="number" min="0" max="60" step="1" value="' + (+AL.before || 0) + '" data-al-before aria-label="' + esc(T("Minutes before", "دقايق قبل")) + '"> ' + esc(T("min before:", "دقيقة قبله:")) +
      ' <select data-al-sound aria-label="' + esc(T("Reminder before the adhan", "تنبيه قبل الأذان")) + '">' + o(AL.sound, "takbir", T("Takbir, Madinah (10 sec)", "تكبير المدينة (10 ثواني)")) + o(AL.sound, "none", T("Message only", "رسالة بس")) + "</select></label>" +
      '<button type="button" class="btn btn--ghost btn--sm" data-al-test>▶ ' + esc(T("Hear it", "اسمعه")) + "</button>" +
      '<button type="button" class="btn btn--primary btn--sm" data-al-stop' + (adhanAud ? "" : " hidden") + ">⏹ " + esc(T("Stop", "وقّف")) + "</button></div>";
  }

  // "2:30 PM", "2:30 م", "14:30", "2 pm" → minutes; null if it cannot be read
  function parseTime(v) {
    var m = String(v || "").trim().toLowerCase().match(/^(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|ص|م)?$/); if (!m) return null;
    var h = +m[1], mm = +(m[2] || 0); if (h > 23 || mm > 59) return null;
    if (m[3] === "pm" || m[3] === "م") { if (h < 12) h += 12; } else if ((m[3] === "am" || m[3] === "ص") && h === 12) h = 0;
    return h * 60 + mm;
  }

  /* What the Today tab takes from the week (js/tools/time.js prayerPlan): that date's breakfast,
     gym or sport, and sleep from bedtime to the next Fajr. null until the week has loaded. */
  window.MyWeek = {
    // for the Days tab (owner, 2026-11-27): the plan's first day, a day's done / planned minutes from its
    // ticks (null before the plan or after today), and a jump to that day in the Today tab
    start: PLAN_START,
    offDay: function () { return W ? offDay() : null; },   // 0 = Sunday is the day off, 5 = Friday
    loaded: function () { return !!W; },
    pct: function (date) {
      if (!W || before(date) || date > iso(new Date())) return null;
      var t = tally(planOf(date), 1440), plan = 0, done = 0; for (var c in t) { plan += t[c].plan; done += t[c].done; }
      return plan ? { done: done, total: plan } : null;
    },
    // the quarter's Logged hours (time.js weekLogged): a day's {cat: {plan, due, done}} minutes, same tally as pct
    byCat: function (date) { if (!W || before(date) || date > iso(new Date())) return null; return tally(planOf(date), 1440); },
    // a weekday's minutes per category as the day page counts them (owner, 2026-12-22: "real timing same as my week hours")
    dayMins: function (dow) { return W ? dayMinutes(+dow) : null; },
    dayRows: function (dow) { return W ? rowsOf(+dow).filter(function (x) { return x.from && x.to && !x._z; }).map(function (x) { return [x.from, x.to, catOf(x), x.life || "", (x.en || "").slice(0, 30)]; }) : null; },
    open: function (date) {
      var tt = document.querySelector('#tabbar [data-tab="today"]'); if (tt) tt.click();
      setTimeout(function () { viewOff = Math.max(OFF_MIN, Math.min(OFF_MAX, offOf(new Date(date + "T12:00:00")))); editing = null; render(); host.scrollIntoView({ behavior: "smooth", block: "start" }); }, 60);
    },
    life: function (date) {
      if (!W) return null;
      if (date < PLAN_START) return { none: true };
      var dow = new Date(date + "T12:00:00").getDay(), rows = anchorRows(rowsOf(dow), dow, date).filter(live0);
      var bf = rows.filter(function (x) { return catOf(x) === "food" && /breakfast|فطار/i.test(x.en || ""); })[0];
      var gym = rows.filter(function (x) { return catOf(x) === "fitness"; })[0];
      var ends = rows.filter(function (x) { return x.sec === "f" && x.to; }).map(function (x) { return mins(x.to); });
      var bed = ends.length ? Math.max.apply(null, ends) : 1350, wake = prayers((dow + 1) % 7)[0].from, len = (wake + 1440 - bed) % 1440;
      return {
        breakfast: bf ? { from: bf.from, to: bf.to } : null,
        gym: gym ? { from: gym.from, to: gym.to, note: T(/sport/i.test(gym.en) ? "Sport · from My week" : "Gym · from My week", /sport/i.test(gym.en) ? "رياضة · من أسبوعي" : "جيم · من أسبوعي") } : null,
        sleep: { from: hhmm(bed), to: hhmm(wake), note: T(howLong(0, len) + " · wake for Fajr", howLong(0, len) + " · اصحى للفجر") }
      };
    }
  };
  // every block of My week on that date, as tasks for the Today tab (prayers, meetings and the
  // free-time fillers are not rows; the morning azkar is already Today's own)
  /* (2027-01-01) My week is the one place prayers and azkar are ticked; goals.js follows: the keys ticked done on a
     date, as "pray:<prayer>", "az:sabah" (the morning azkar) and "az:masaa" (the evening azkar) */
  window.MyWeek.linked = function (date) {
    if (!W || !W.dates || !W.dates[date]) return [];
    var dn = W.dates[date].done || {}, out = [];
    Object.keys(dn).forEach(function (id) { if (dn[id] && /^pray:/.test(id)) out.push(id); });
    dayRowsOf(new Date(date + "T12:00:00").getDay(), date).forEach(function (x) {
      if (!x || !dn[x.id]) return;
      var s = (x.en || "") + " " + (x.ar || "") + " " + (x.text || "");
      if (x.zk === "masaa" || MASAA_RE.test(s)) out.push("az:masaa");
      else if (AZ_RE.test(s) && ((x.anc && x.anc.after === "fajr") || /morning|sabah|صباح/i.test(s))) out.push("az:sabah");
    });
    return out;
  };
  window.MyWeek.today = function (date) {
    if (!W) return null;
    if (before(date)) return [];
    var dow = new Date(date + "T12:00:00").getDay(), own = ownDay(date);
    return anchorRows(own ? own.myday.concat(own.work) : rowsOf(dow), dow, date).filter(function (x) { return x.from && x.to && !x._z && !/^📿 Morning azkar/.test(x.en || ""); }).map(function (x) {
      var cat = catOf(x), name = x.text || T(x.en, x.ar), m = name.match(/^(\S+)\s+(.*)$/);
      var lead = m && !/[A-Za-z0-9\u0600-\u06FF]/.test(m[1]) ? m[1] : "";
      var its = Array.isArray(x.items) ? x.items.map(function (y) { return T(y.en, y.ar); }) : [];
      var note = (CAT[cat] ? T(CAT[cat].en, CAT[cat].ar) : "") + (its.length ? " · " + its.join(" · ") : "");
      return { key: "week:" + x.id, title: (lead ? m[2] : name).slice(0, 140), icon: lead || (CAT[cat] ? CAT[cat].ico : "🗓️"),
        from: x.from, to: x.to, note: note.slice(0, 118) };
    });
  };
  // a "see the whole day" link anywhere on the page opens the My week tab
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("[data-goto-week]"); if (!a) return;
    e.preventDefault(); var tab = document.querySelector('#tabbar [data-tab="week"]'); if (tab) tab.click();
  });

  /* ---------- actions ---------- */
  // the Now bar's title: to that row of the day (its part unfolded if it was folded), lit for a moment
  function nowGo(v) {
    var q = (v.indexOf("id:") === 0 ? '.week-row[data-id="' : '.week-row[data-fx="') + v.slice(3).replace(/["\\]/g, "\\$&") + '"]', el = host.querySelector(q);
    var body = el && el.closest(".day-sec__body"), ol = body && body.querySelector("[data-sec]");
    if (body && body.hidden && ol) { delete SECSHUT[ol.getAttribute("data-sec")]; try { localStorage.setItem("week.secs", JSON.stringify(SECSHUT)); } catch (x) {} render(); el = host.querySelector(q); }
    if (!el) return;
    var still = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "center" });
    el.classList.add("is-flash"); setTimeout(function () { el.classList.remove("is-flash"); }, 1600);
  }
  /* ▶ Focus in the Now bar. The contract with time.js (it opens its Focus timer):
     window "time:focus", detail { title: the block's name, minutesLeft: whole minutes to its end (≥ 1),
     id: the block's id (a fixed row: its address, like "gap:930" or "meet:abc") }. */
  /* a small message at the bottom for 5 s, with Undo when there is one */
  var toastEl = null, toastT = 0;
  function toast(msg, undo) {
    clearTimeout(toastT); if (toastEl) toastEl.remove();
    toastEl = document.createElement("div"); toastEl.className = "tdy-toast"; toastEl.setAttribute("role", "status");
    toastEl.setAttribute("dir", document.documentElement.getAttribute("dir") || (I18N_AR() ? "rtl" : "ltr"));
    toastEl.innerHTML = "<span>" + esc(msg) + "</span>" + (undo ? '<button type="button">↺ ' + esc(T("Undo", "رجّع")) + "</button>" : "");
    var el = toastEl, bt = el.querySelector("button");
    if (bt) bt.addEventListener("click", function () { clearTimeout(toastT); el.remove(); if (toastEl === el) toastEl = null; undo(); });
    document.body.appendChild(el);
    toastT = setTimeout(function () { el.remove(); if (toastEl === el) toastEl = null; }, 5000);
  }
  function focusNow(b) {
    var d = { title: b.getAttribute("data-focus-title") || "", minutesLeft: +b.getAttribute("data-focus-left") || 25, id: b.getAttribute("data-now-focus") || "" };
    try { window.dispatchEvent(new CustomEvent("time:focus", { detail: d })); } catch (x) {}
  }
  /* Another day, from a swipe or a key: the same viewOff as the arrows, the plan slides in from that side
     (no slide with reduced motion). dir: +1 = later, −1 = earlier. */
  function goDay(off, dir) {
    var nv = Math.max(OFF_MIN, Math.min(OFF_MAX, off)); if (nv === viewOff) return;
    viewOff = nv; editing = null; CALP.open = false; CALP.ym = ""; render();
    var still = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches, pl = host.querySelector(".tdy-plan");
    if (!still && pl && dir) { var rtl = getComputedStyle(host).direction === "rtl"; pl.classList.add((dir > 0) !== rtl ? "is-from-r" : "is-from-l"); setTimeout(function () { pl.classList.remove("is-from-r", "is-from-l"); }, 320); }
  }
  /* Long-press a block (about half a second, finger still) → a small sheet: Done, Move to the next day,
     Edit, Delete. Every button runs the row's own button, so the same paths and the same confirms. */
  var sheetEl = null;
  function sheetClose() { if (sheetEl) { sheetEl.remove(); sheetEl = null; } }
  function sheetOpen(id) {
    sheetClose();
    var li = host.querySelector('.week-row[data-id="' + id.replace(/["\\]/g, "\\$&") + '"]'), x = find(id); if (!li || !x) return;
    var tick = li.querySelector("[data-done]"), dn = tick && tick.getAttribute("aria-pressed") === "true";
    var nd = dayAt(viewOff + 1), nxt = viewOff === 0 ? T("Move to tomorrow", "أجّلها لبكرة") : T("Move to " + DAY[nd.getDay()].en + " " + nd.getDate(), "أجّلها لـ" + DAY[nd.getDay()].ar + " " + nd.getDate());
    sheetEl = document.createElement("div");
    sheetEl.className = "tdy-sheet";
    sheetEl.setAttribute("dir", document.documentElement.getAttribute("dir") || (I18N_AR() ? "rtl" : "ltr"));
    sheetEl.innerHTML = '<div class="tdy-sheet__bg" data-sh="x"></div><div class="tdy-sheet__box" role="dialog" aria-modal="true" aria-label="' + esc(x.text || T(x.en, x.ar)) + '">' +
      "<b>" + esc(x.text || T(x.en, x.ar)) + (x.from ? ' <small dir="ltr">' + esc(ap(mins(x.from)) + (x.to ? " – " + ap(mins(x.to)) : "")) + "</small>" : "") + "</b>" +
      (tick ? '<button type="button" data-sh="done">' + (dn ? "↺ " + esc(T("Not done", "لسه ما خلصتش")) : "✓ " + esc(T("Done", "خلصت"))) + "</button>" : "") +
      // a block he added himself moves to the next day; a block of the weekly plan is skipped for this day only
      (mode === "today" && !fromWeek(id) && viewOff >= 0 && viewOff < OFF_MAX ? '<button type="button" data-sh="next">↪ ' + esc(nxt) + "</button>" : "") +
      (mode === "today" && fromWeek(id) ? '<button type="button" data-sh="skip">⤼ ' + esc(viewOff === 0 ? T("Skip today", "شيلها النهارده") : T("Skip this day", "شيلها اليوم ده")) + "</button>" : "") +
      '<button type="button" data-sh="edit">✎ ' + esc(T("Edit", "عدّل")) + "</button>" +
      '<button type="button" class="is-bad" data-sh="del">🗑 ' + esc(T("Delete", "امسح")) + "</button>" +
      '<button type="button" class="tdy-sheet__cancel" data-sh="x">' + esc(T("Cancel", "إلغاء")) + "</button></div>";
    document.body.appendChild(sheetEl);
    sheetEl.addEventListener("click", function (e) {
      var a = e.target.closest("[data-sh]"); if (!a) return;
      var k = a.getAttribute("data-sh"); sheetClose();
      var row = host.querySelector('.week-row[data-id="' + id.replace(/["\\]/g, "\\$&") + '"]'); if (!row && k !== "x") return;
      if (k === "done") { var tb = row.querySelector("[data-done]"); if (tb) tb.click(); }
      else if (k === "edit") { var eb = row.querySelector("[data-edit]"); if (eb) eb.click(); }
      else if (k === "del") { var db = row.querySelector("[data-del]"); if (db) db.click(); }
      else if (k === "next") moveNext(id);
      else if (k === "skip") skipDay(id);
    });
    var f = sheetEl.querySelector(".tdy-sheet__box button"); if (f) try { f.focus({ preventScroll: true }); } catch (x2) {}
  }
  /* 🤝 Client meeting on /time (audit G11): the same client picker and booking as /now's Quick meeting
     (bookMeeting: hours, Google, the client's page, reminders). "Other (not a client)" keeps the old local-only
     event in W.meetings (shown with its prep, never counted as taught hours). Nothing goes in prayer time. */
  var MS = { busy: false };
  function meetSheet(dateKey) {
    sheetClose();
    sheetEl = document.createElement("div");
    sheetEl.className = "tdy-sheet";
    sheetEl.setAttribute("dir", document.documentElement.getAttribute("dir") || (I18N_AR() ? "rtl" : "ltr"));
    var opts = function () {
      return '<option value="">' + esc(CLI ? T("Client…", "العميل…") : T("Loading clients…", "بحمّل العملاء…")) + "</option>" +
        (CLI || []).map(function (c) { return '<option value="' + (+c.id) + '">' + esc(cliLabel(c)) + "</option>"; }).join("") +
        '<option value="other">' + esc(T("Other (not a client)", "حاجة تانية (مش عميل)")) + "</option>";
    };
    sheetEl.innerHTML = '<div class="tdy-sheet__bg" data-ms="x"></div><div class="tdy-sheet__box" role="dialog" aria-modal="true" aria-labelledby="msTitle">' +
      '<b id="msTitle">🤝 ' + esc(T("Client meeting", "ميعاد عميل")) + "<small>" + esc(T("Goes to the client's page, their hours, reminders and Google Calendar.", "بيروح لصفحة العميل وساعاته والتذكيرات وجوجل كالندر.")) + "</small></b>" +
      '<form class="nw__form" data-ms-form><select name="client" required aria-label="' + esc(T("Client", "العميل")) + '">' + opts() + "</select>" +
      '<input name="who" type="text" maxlength="60" hidden placeholder="' + esc(T("What / who?", "إيه / مين؟")) + '" aria-label="' + esc(T("What / who?", "إيه / مين؟")) + '">' +
      '<input name="date" type="date" required value="' + esc(dateKey) + '" aria-label="' + esc(T("Date", "التاريخ")) + '"><input name="time" type="time" required aria-label="' + esc(T("Start time", "الساعة")) + '">' +
      '<select name="dur" aria-label="' + esc(T("Length", "المدة")) + '"><option value="30">30 min</option><option value="45">45 min</option><option value="60" selected>1 h</option><option value="90">1 h 30</option><option value="120">2 h</option></select>' +
      '<input name="topic" type="text" maxlength="120" placeholder="' + esc(T("Topic (optional)", "الموضوع (اختياري)")) + '" aria-label="' + esc(T("Topic (optional)", "الموضوع (اختياري)")) + '">' +
      '<button type="submit" class="btn btn--primary btn--sm" data-ms-go>' + esc(T("Add meeting", "ضيف الميعاد")) + "</button></form>" +
      (tzAway() ? '<small class="muted">' + tzTag() + "</small>" : "") +
      '<button type="button" class="tdy-sheet__cancel" data-ms="x">' + esc(T("Cancel", "إلغاء")) + "</button></div>";
    document.body.appendChild(sheetEl);
    var box = sheetEl, f = box.querySelector("[data-ms-form]"), sl = f.elements.client;
    var syncOther = function () { var o = sl.value === "other"; f.elements.who.hidden = !o; f.elements.who.required = o; f.elements.topic.hidden = o; };
    // the list is read again when the picker opens: a client archived or new since the page loaded
    loadClients(true).then(function () { if (sheetEl !== box) return; var v = sl.value; sl.innerHTML = opts(); sl.value = v; syncOther(); });
    sl.addEventListener("change", syncOther);
    box.addEventListener("click", function (e) { if (e.target.closest("[data-ms]") && !MS.busy) sheetClose(); });
    f.addEventListener("submit", function (e) {
      e.preventDefault(); if (MS.busy) return;
      var date = f.elements.date.value, tm = parseTime(f.elements.time.value), du = +f.elements.dur.value || 60;
      if (!date || tm == null) return;
      var dow0 = new Date(date + "T12:00:00").getDay();
      // never in prayer time (owner, 2026-12-15): offer the first start after the prayer instead
      var PRm = prayers(dow0, date), hit = function (st) { return PRm.filter(function (p) { return st < p.to && st + du > p.from; })[0]; }, hp = hit(tm);
      if (hp) {
        var nx = tm, guard = 0; while (hit(nx) && guard++ < 20) nx = Math.ceil(hit(nx).to / 5) * 5;
        if (!window.confirm(T(ap(tm) + " for " + du + " min is in " + hp.en + " prayer time (" + ap(hp.from) + "–" + ap(hp.to) + "). Nothing goes in prayer time.\n\nStart it at " + ap(nx) + " instead?",
          ap(tm) + " لمدة " + du + " دقيقة في وقت صلاة " + hp.ar + " (" + ap(hp.from) + "–" + ap(hp.to) + "). مفيش حاجة في وقت الصلاة.\n\nتخليه يبدأ " + ap(nx) + "؟"))) return;
        tm = nx;
      }
      if (sl.value === "other") {
        var who = f.elements.who.value.trim(); if (!who) return;
        if (!W.meetings) W.meetings = [];
        W.meetings.push({ id: uid(), date: date, from: hhmm(tm), dur: Math.max(15, Math.min(480, du)), client: who.slice(0, 60), other: true });
        sheetClose(); save(); return render();
      }
      if (!+sl.value) return;
      MS.busy = true; var go = f.querySelector("[data-ms-go]"); go.disabled = true; go.setAttribute("aria-busy", "true"); go.textContent = T("Adding…", "بضيف…");
      bookMeeting({ client_id: +sl.value, date: date, time: hhmm(tm), dur: du, topic: f.elements.topic.value }).then(function (ok) {
        MS.busy = false;
        if (ok) { sheetClose(); note(T("Meeting added ✓", "الميعاد اتضاف ✓")); return; }
        go.disabled = false; go.removeAttribute("aria-busy"); go.textContent = T("Add meeting", "ضيف الميعاد");
      }).catch(function () {
        MS.busy = false; go.disabled = false; go.removeAttribute("aria-busy"); go.textContent = T("Add meeting", "ضيف الميعاد");
        window.alert(T("No connection", "مفيش نت"));
      });
    });
    try { sl.focus({ preventScroll: true }); } catch (x) {}
  }
  /* ↪ to the next day: out of this day's own copy and into the next day's own copy (the same W.dates
     copies any change to a day makes), same times, a new id so it never twins a row already there. */
  // a block of the weekly plan (its id is in the week), not one added to this day by hand
  function fromWeek(id) { return W.myday.some(function (x) { return x.id === id; }) || Object.keys(W.days || {}).some(function (k) { return (W.days[k] || []).some(function (x) { return x.id === id; }); }); }
  // undo for a change to one or two days: put their own copies back as they were
  function daySnap(keys) {
    var was = {}; keys.forEach(function (k) { was[k] = W.dates && W.dates[k] ? JSON.stringify(W.dates[k]) : null; });
    return function () { if (!W.dates) W.dates = {}; keys.forEach(function (k) { if (was[k] == null) delete W.dates[k]; else W.dates[k] = JSON.parse(was[k]); }); save(); render(); };
  }
  function skipDay(id) {
    if (mode !== "today") return;
    var undo = daySnap([todayKey()]); ensureOv(); var x = find(id); if (!x) return;
    drop1(id); save(); render();
    toast(T("⤼ Skipped this day: ", "⤼ اتشالت اليوم ده: ") + (x.text || T(x.en, x.ar)), undo);
  }
  function moveNext(id) {
    if (mode !== "today") return;
    var undo = daySnap([todayKey(), iso(dayAt(viewOff + 1))]);
    ensureOv(); var x = find(id); if (!x) return;
    var inWork = work().indexOf(x) > -1, ov = curOv();
    drop1(id); if (ov && ov.done) delete ov.done[id];
    var nk = iso(dayAt(viewOff + 1)), no = ovFor(nk), y = JSON.parse(JSON.stringify(x));
    y.id = uid(); delete y.on; delete y.eve; delete y.noeve;
    (inWork ? no.work : no.myday).push(y);
    var nd = dayAt(viewOff + 1);
    save(); render(); toast(T("↪ Moved to " + DAY[nd.getDay()].en + " " + nd.getDate() + ": " + (y.text || y.en), "↪ اتأجّلت لـ" + DAY[nd.getDay()].ar + " " + nd.getDate() + ": " + (y.text || y.ar || y.en)), undo);
  }
  // swipe and long-press on the plan (touch only; a mouse keeps its clicks and the ⠿ drag)
  var tch = null, lpT = 0, lpFired = false, lpDone = 0;
  function noGesture(el) {
    for (var n = el; n && n !== host; n = n.parentNode) {
      if (n.nodeType !== 1) continue;
      if (/^(INPUT|TEXTAREA|SELECT|OPTION|LABEL)$/.test(n.tagName) || n.isContentEditable || n.hasAttribute("data-drag") || n.classList.contains("week-form")) return true;
      var cs = getComputedStyle(n); if (/(auto|scroll)/.test(cs.overflowX) && n.scrollWidth > n.clientWidth + 2) return true;
    }
    return false;
  }
  host.addEventListener("touchstart", function (e) {
    clearTimeout(lpT); tch = null;
    if (mode !== "today" || e.touches.length !== 1) return;
    // only on the list of blocks (not the timeline strip or the tables), and not from the screen's edges (the OS back swipe)
    var t = e.target, plan = t.closest && t.closest(".tdy-plan .week-list"); if (!plan || noGesture(t)) return;
    var p = e.touches[0], vw = window.innerWidth || document.documentElement.clientWidth;
    var edge = p.clientX < 24 || p.clientX > vw - 24;
    tch = { x: p.clientX, y: p.clientY, at: Date.now(), moved: false, edge: edge };
    var li = t.closest(".week-row[data-id]");
    if (li && !li.classList.contains("is-edit")) lpT = setTimeout(function () {
      if (!tch || tch.moved) return;
      lpFired = true; tch = null;
      try { if (navigator.vibrate) navigator.vibrate(12); } catch (x) {}
      sheetOpen(li.getAttribute("data-id"));
    }, 450);
  }, { passive: true });
  host.addEventListener("touchmove", function (e) {
    if (!tch) return;
    var p = e.touches[0]; if (Math.abs(p.clientX - tch.x) > 10 || Math.abs(p.clientY - tch.y) > 10) { tch.moved = true; clearTimeout(lpT); }
  }, { passive: true });
  host.addEventListener("touchend", function (e) {
    clearTimeout(lpT);
    if (lpFired) { lpFired = false; lpDone = Date.now(); if (e.cancelable) e.preventDefault(); return; }   // no click from the finger that opened the sheet
    var s = tch; tch = null; if (!s) return;
    var p = e.changedTouches[0], dx = p.clientX - s.x, dy = p.clientY - s.y;
    if (s.edge || Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.8 || Date.now() - s.at > 900) return;
    var rtl = getComputedStyle(host).direction === "rtl", later = rtl ? dx > 0 : dx < 0;
    goDay(viewOff + (later ? 1 : -1), later ? 1 : -1);
  });
  host.addEventListener("touchcancel", function () { clearTimeout(lpT); tch = null; if (lpFired) { lpFired = false; lpDone = Date.now(); } });
  host.addEventListener("contextmenu", function (e) { if ((tch || lpFired || Date.now() - lpDone < 800) && e.target.closest && e.target.closest(".tdy-plan .week-row")) e.preventDefault(); });
  /* Keys on Today (desktop; not while typing, no Ctrl/Alt/⌘): N quick add · Space done on Now ·
     ← → another day · T today. F and 1–4 are time.js's. */
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && sheetEl) { sheetClose(); return; }
    if (e.key === "Escape" && TPAN && !CALP.open && mode === "today") { var tk = TPAN; TPAN = ""; render(); var cb = host.querySelector('[data-tpanel="' + tk + '"]'); if (cb) try { cb.focus({ preventScroll: true }); } catch (x) {} return; }
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || mode !== "today" || !W || sheetEl) return;
    var tp = document.querySelector('.tabpanel[data-tabpanel="today"]'); if (!tp || tp.hidden || !host.offsetParent) return;
    var t = e.target;
    if (t && t.closest && (t.closest("input, textarea, select, [contenteditable=''], [contenteditable='true'], [role='tablist'], [role='slider'], [role='listbox'], [role='menu'], dialog") || t.isContentEditable)) return;
    if (document.querySelector("dialog[open], [aria-modal='true']:not([hidden])")) return;
    var code = e.code || "", key = e.key;
    if (code === "KeyN" || key === "n" || key === "N") {
      var qi = host.querySelector("[data-qa] input"); if (!qi) return;
      e.preventDefault(); try { qi.focus({ preventScroll: true }); } catch (x) { qi.focus(); }
      qi.scrollIntoView({ block: "center", behavior: "auto" }); return;
    }
    if (code === "KeyT" || key === "t" || key === "T") { if (viewOff !== 0) { e.preventDefault(); goDay(0, viewOff > 0 ? -1 : 1); } return; }
    if (key === "ArrowLeft" || key === "ArrowRight") {
      e.preventDefault();
      var rtl = getComputedStyle(host).direction === "rtl", later = (key === "ArrowRight") !== rtl;
      goDay(viewOff + (later ? 1 : -1), later ? 1 : -1); return;
    }
    if (code === "Space" || key === " ") {
      if (t && t.closest && t.closest("button, a, summary, [role='button'], [role='tab']")) return;   // Space still presses the focused button
      var nb = host.querySelector(".now-bar .now-bar__tick"); if (!nb) return;
      e.preventDefault();
      var nid = nb.getAttribute("data-done"), was = nb.classList.contains("is-on"), nk = todayKey(), ttl = ((host.querySelector(".now-bar__go") || {}).textContent || "").trim();
      // never a prayer from the keyboard: it is ticked on purpose, with the ○
      if (/^pray:/.test(nid)) { toast(T("Tap ○ to mark prayed", "دوس على ○ عشان تعلّم إنك صليت")); return; }
      var was0 = was ? ((W.dates && W.dates[nk] && W.dates[nk].done) || {})[nid] : null;
      nb.click();
      toast((was ? T("↺ Not done: ", "↺ لسه ما خلصش: ") : T("✓ Done: ", "✓ خلص: ")) + ttl, function () {
        var o = W.dates && W.dates[nk]; if (!o) return; if (!o.done) o.done = {};
        if (was) o.done[nid] = was0 || 1; else delete o.done[nid];
        save(); render();
      });
    }
  });
  window.addEventListener("scroll", function () { clearTimeout(lpT); }, { passive: true });
  host.addEventListener("click", function (e) {
    var t = e.target, b;
    if (Date.now() - lpDone < 400) { lpDone = 0; e.preventDefault(); return; }
    if (t.closest("[data-reload]")) { location.reload(); return; }
    if ((b = t.closest("[data-now-go]"))) { nowGo(b.getAttribute("data-now-go")); return; }
    if ((b = t.closest("[data-now-focus]"))) { focusNow(b); return; }
    if ((b = t.closest("[data-tpanel]"))) { var tk0 = b.getAttribute("data-tpanel"); TPAN = TPAN === tk0 ? "" : tk0; CALP.open = false; render(); var pf = host.querySelector(TPAN ? '[data-tpanel="' + TPAN + '"]:not(.tdy-panel__x)' : '[data-tpanel="' + tk0 + '"]'); if (pf && b.isConnected === false) try { pf.focus({ preventScroll: true }); } catch (x) {} return; }
    if ((b = t.closest("[data-sec-info]"))) { var sik = b.getAttribute("data-sec-info"); if (SUMON[sik]) delete SUMON[sik]; else SUMON[sik] = 1; render(); var sib = host.querySelector('[data-sec-info="' + sik + '"]'); if (sib) try { sib.focus({ preventScroll: true }); } catch (x) {} return; }
    if ((b = t.closest("[data-top3]"))) {
      var tk = b.getAttribute("data-top3"), k3 = b.getAttribute("data-top3-key") || todayKey(), pl3 = planOf(k3), ids = pl3.items.filter(function (x) { return x.top === tk; }).map(function (x) { return x.id; });
      var ov3 = tickDay(mode === "today" ? todayKey() : k3);
      var eff3 = pl3.done, allOn = ids.length && ids.every(function (id) { return eff3[id]; }), nw3 = new Date(), at = nw3.getHours() * 60 + nw3.getMinutes() || 1;
      // off: the ticks go, and a block that only counted by itself (ended) is marked missed
      ids.forEach(function (id) { if (allOn) { delete ov3.done[id]; if (eff3[id] === "auto") { if (!ov3.miss) ov3.miss = {}; ov3.miss[id] = 1; } } else { if (ov3.miss) delete ov3.miss[id]; if (!ov3.done[id]) ov3.done[id] = at; } });
      save(); return render();
    }
    if ((b = t.closest("[data-done]"))) {
      // ○ → ✓; an ended block: auto ✓ → ✗ missed → ✓ done → auto ✓ again
      var did = b.getAttribute("data-done"), de = b.getAttribute("data-end"), st0 = tickState(did, de ? +de : null);
      var ov = tickDay(mode === "today" ? todayKey() : iso(new Date()));
      var nw = new Date(), at0 = nw.getHours() * 60 + nw.getMinutes() || 1;
      if (st0 === "done") delete ov.done[did];
      else if (st0 === "auto") { if (!ov.miss) ov.miss = {}; ov.miss[did] = 1; }
      else { if (ov.miss) delete ov.miss[did]; ov.done[did] = at0; }
      save(); return render();
    }
    if ((b = t.closest("[data-sec-all]"))) {
      var ova = tickDay(todayKey());
      var snapD = JSON.stringify(ova.done), snapM = JSON.stringify(ova.miss || {}), kA = todayKey(), nA = 0, nwA = new Date(), atA = nwA.getHours() * 60 + nwA.getMinutes() || 1;
      b.getAttribute("data-sec-all").split(",").forEach(function (id) { if (!id) return; if (ova.miss) delete ova.miss[id]; if (!ova.done[id]) { ova.done[id] = atA; nA++; } });
      save(); render();
      toast(nA ? T("✓ " + nA + " marked done", "✓ اتعلّم على " + nA) : T("All of it was already done", "كله كان خلصان"), nA ? function () {
        var o2 = W.dates && W.dates[kA]; if (!o2) return; o2.done = JSON.parse(snapD); o2.miss = JSON.parse(snapM); save(); render();
      } : null);
      return;
    }
    if (t.closest("[data-gc-now]")) { gcSync(); gcEvents(); return; }
    if (t.closest("[data-clash-auto]")) { afOpen(); return; }
    if ((b = t.closest("[data-clash]"))) {
      ensureOv(); var cx = find(b.getAttribute("data-cid")); if (!cx) return;
      var how = b.getAttribute("data-clash"), ca = mins(cx.from), cb = mins(cx.to), pa = +b.getAttribute("data-pa"), pb = +b.getAttribute("data-pb");
      if (how !== "drop") unanchor(cx);
      if (how === "drop") drop1(cx.id);
      else if (how === "move") { var len = cb - ca, st = pb, en = Math.min(1439, pb + len); cx.from = hhmm(st); cx.to = hhmm(en); }
      else if (how === "end") cx.to = hhmm(+b.getAttribute("data-at"));
      else if (how === "trim") { if (pa - ca >= cb - pb) cx.to = hhmm(pa); else cx.from = hhmm(pb); }
      sfx && sfx("pop"); save(); return render();
    }
    if ((b = t.closest("[data-sec-fold]"))) { var sk = b.getAttribute("data-sec-fold"); if (SECSHUT[sk]) delete SECSHUT[sk]; else SECSHUT[sk] = 1; try { localStorage.setItem("week.secs", JSON.stringify(SECSHUT)); } catch (x) {} return render(); }
    if ((b = t.closest("[data-rg]"))) { var rr = b.getAttribute("data-rg").split("|"); rgSet(rr[0], rr[1]); return render(); }
    if ((b = t.closest("[data-rg-day]"))) {
      var tdy = new Date(); tdy.setHours(12, 0, 0, 0);
      var go = function () { viewOff = Math.round((new Date(b.getAttribute("data-rg-day") + "T12:00:00") - tdy) / 864e5); editing = null; render(); host.scrollIntoView({ behavior: "smooth", block: "start" }); };
      if (mode !== "today") { var tt = document.querySelector('#tabbar [data-tab="today"]'); if (tt) tt.click(); setTimeout(go, 50); } else go();
      return;
    }
    if (t.closest("[data-feed-add]")) { GC.addOpen = !GC.addOpen; GC.addErr = ""; render(); var fi = host.querySelector("[data-feed-url]"); if (fi) fi.focus(); return; }
    if (t.closest("[data-feed-save]")) {
      var fu = (host.querySelector("[data-feed-url]") || {}).value || "", fnm = (host.querySelector("[data-feed-name]") || {}).value || "";
      if (!/^(https|webcal):\/\//i.test(fu.trim())) { GC.addErr = T("Paste the secret address that starts with https://calendar.google.com/calendar/ical/", "الزق العنوان السري اللي بيبدأ بـ https://calendar.google.com/calendar/ical/"); render(); return; }
      var btn = t.closest("[data-feed-save]"); btn.disabled = true; btn.textContent = "…";
      feedsLoad("POST", { url: fu.trim(), name: fnm.trim() || (/preply/i.test(fnm + fu) ? "Preply" : "Google") })
        .then(function () { GC.addOpen = false; GC.addErr = ""; note(T("Calendar added ✓", "الكالندر اتضاف ✓")); render(); })
        .catch(function (x) { GC.addErr = x.message; render(); });
      return;
    }
    if ((b = t.closest("[data-feed-del]"))) { if (!window.confirm(T("Stop showing this calendar here?", "توقّف عرض الكالندر ده هنا؟"))) return; feedsLoad("DELETE", null, b.getAttribute("data-feed-del")).catch(function (x) { window.alert(x.message); }); return; }
    if (t.closest("[data-gc-off]")) {
      if (!window.confirm(T("Disconnect Google Calendar? The 'My day' calendar stays in Google; nothing is written to it any more.", "تفصل جوجل كالندر؟ كالندر 'My day' هيفضل في جوجل، بس مش هيتكتب فيه حاجة تاني."))) return;
      fetch("/api/ideas?gcal=disconnect", { method: "POST" }).then(function () { GC.connected = false; GEV = []; render(); });
      return;
    }
    if (alClick(t)) return;
    if ((b = t.closest("[data-view]"))) { viewOff = +b.getAttribute("data-view") ? planOff() : 0; editing = null; return render(); }
    if ((b = t.closest("[data-cal-toggle]"))) { CALP.open = !CALP.open; CALP.ym = ""; return render(); }
    if ((b = t.closest("[data-cal-nav]"))) {
      var cy = CALP.ym || iso(dayAt(viewOff)).slice(0, 7), cd = new Date(+cy.slice(0, 4), +cy.slice(5, 7) - 1 + +b.getAttribute("data-cal-nav"), 1, 12);
      CALP.ym = iso(cd).slice(0, 7); return render();
    }
    if ((b = t.closest("[data-daygo]"))) { viewOff = Math.max(OFF_MIN, Math.min(OFF_MAX, +b.getAttribute("data-daygo"))); CALP.open = false; CALP.ym = ""; editing = null; return render(); }
    if (CALP.open && !t.closest(".dpk-pop")) { CALP.open = false; CALP.ym = ""; render(); }
    if ((b = t.closest("[data-dayjump]"))) { viewOff = Math.max(-120, Math.min(60, viewOff + +b.getAttribute("data-dayjump"))); editing = null; return render(); }
    if (t.closest("[data-reset-today]")) { if (!window.confirm(T("Undo this day's changes and take it from the week again? Your ticks stay.", "ترجع اليوم ده زي الأسبوع وتلغي تعديلاته؟ العلامات اللي علّمتها هتفضل."))) return; if (todayKey() === "2026-12-05") W.x1205off = 1; var rk = todayKey(), ro = W.dates[rk], keepT = ro && (ro.done || ro.miss) ? { done: ro.done || {}, miss: ro.miss } : null; if (keepT && !keepT.miss) delete keepT.miss; if (keepT) W.dates[rk] = keepT; else delete W.dates[rk]; save(); return render(); }
    if ((b = t.closest("[data-gc-cal]")) && b.tagName === "INPUT") {
      var picked = [].slice.call(host.querySelectorAll("[data-gc-cal]")).filter(function (x) { return x.checked; }).map(function (x) { return x.getAttribute("data-gc-cal"); });
      (GC.cals || []).forEach(function (c) { c.on = picked.indexOf(c.id) > -1; });
      gcCals(picked); return;
    }
    if (t.closest("[data-gc-setup]")) { GC.setupOpen = !GC.setupOpen; return render(); }
    if (t.closest("[data-ess-edit]")) { ESSEDIT = !ESSEDIT; return render(); }
    if (t.closest("[data-cards-edit]")) { CARDEDIT = !CARDEDIT; return render(); }
    if ((b = t.closest("[data-ess]"))) {
      var ep = b.getAttribute("data-ess").split("|"), ek = ep[0], L = ESS_LIM[ek]; if (!L) return;
      var nv = Math.max(L[0], Math.min(L[1], E(ek) + (+ep[1]) * L[2]));
      W.essSet = W.essSet || {}; if (nv === ESS_DEF[ek]) delete W.essSet[ek]; else W.essSet[ek] = nv;
      save(); return render();
    }
    if ((b = t.closest("[data-cardadj]"))) {
      var cp = b.getAttribute("data-cardadj").split("|"), cn = +cp[0], ck = cp[1], dir = +cp[2], S0 = SHARED[modeOf()], d0 = S0 && S0.by[cn]; if (!d0) return;
      var o = { job: d0.job, learn: d0.learn, biz: d0.biz, brand: d0.brand };
      // the day's total stays: what one line gets, another line gives (the day's focus first, then the biggest)
      var others = ["brand", "biz", "learn", "job"].filter(function (k) { return k !== ck; });
      var focus = d0.kind === "biz" ? "biz" : "brand";
      if (dir > 0) {
        var from = [focus].concat(others.slice().sort(function (a, b2) { return o[b2] - o[a]; })).filter(function (k) { return k !== ck && o[k] >= 30; })[0];
        if (!from) return; o[from] -= 30; o[ck] += 30;
      } else {
        if (o[ck] < 30) return;
        var to = ck === focus ? (ck === "brand" ? "biz" : "brand") : focus; o[ck] -= 30; o[to] += 30;
      }
      W.cardOv = W.cardOv || {}; W.cardOv[modeOf()] = W.cardOv[modeOf()] || {}; W.cardOv[modeOf()][cn] = o;
      save(); return render();
    }
    if (t.closest("[data-ess-default]")) {
      if (!window.confirm(T("Go back to the default?\n\nSleep 6:30, each prayer 30 min, each meal 30 min, gym/sport 1:30, free time from Isha + 1:30, and the cards' own hours. Your own changes to these go.", "ترجع للافتراضي؟\n\nنوم 6:30، كل صلاة نص ساعة، كل وجبة نص ساعة، جيم/رياضة ساعة ونص، الوقت الحر من بعد العشا بساعة ونص، وساعات الكروت الأصلية. تعديلاتك على دول هتتلغي."))) return;
      delete W.essSet; if (W.cardOv) delete W.cardOv[modeOf()];
      save(); toast(T("✓ Back to the default", "✓ رجع للافتراضي")); return render();
    }
    if ((b = t.closest("[data-cardview]"))) { cardView = b.getAttribute("data-cardview"); return render(); }
    if (t.closest("[data-cards-build]")) {
      if (!window.confirm(T("Build your week from these cards?\n\nOn every work day, the job, learning and the day's focus replace the work blocks. Prayers, sleep, food, sport, the morning and the free time stay. Days you planned on their own stay as they are. You can undo it.", "تبني أسبوعك من الكروت دي؟\n\nفي كل يوم شغل، الوظيفة والتعلّم وتركيز اليوم هيبقوا مكان بلوكات الشغل. الصلاة والنوم والأكل والرياضة والصبح والوقت الحر زي ما هما. الأيام اللي خططتها لوحدها زي ما هي. وتقدر ترجّع."))) return;
      var nb = buildFromCards(); save(); render(); toast(T("✓ Week built from the cards: " + nb + " days", "✓ الأسبوع اتبنى من الكروت: " + nb + " أيام")); return;
    }
    if (t.closest("[data-cards-undo]")) {
      if (!W.cardsBak || !window.confirm(T("Put back the week you had before building it from the cards?", "ترجّع الأسبوع اللي كان قبل ما يتبني من الكروت؟"))) return;
      W.days = W.cardsBak.days; W.myday = W.cardsBak.myday; W.lbl = W.cardsBak.lbl; delete W.cardsBak; if (W.cardsAt) delete W.cardsAt[modeOf()]; applyLbl(); save(); return render();
    }
    if (t.closest("[data-to-week]")) { var wt = document.querySelector('#tabbar [data-tab="week"]'); if (wt) wt.click(); return; }
    if ((b = t.closest("[data-wmode]"))) { wzOpen(b.getAttribute("data-wmode")); return; }
    if ((b = t.closest("[data-weekend]"))) { var v = b.getAttribute("data-weekend"); if (v === "auto") delete W.weekend; else W.weekend = v; editing = null; save(); return render(); }
    if (t.closest("[data-tp-open]")) { TP.open = !TP.open; tpSave(); return render(); }
    if ((b = t.closest("[data-tp-group]"))) { var gid = b.getAttribute("data-tp-group"); if (TP.shut[gid]) delete TP.shut[gid]; else TP.shut[gid] = 1; tpSave(); return render(); }
    if ((b = t.closest("[data-tp-foldall]"))) { var shutAll = b.getAttribute("data-tp-foldall") === "shut"; TP.shut = {}; if (shutAll) GROUPS.forEach(function (g) { TP.shut[g.id] = 1; }); tpSave(); return render(); }
    if (t.closest("[data-tp-sort]")) { TP.sort = { high: "low", low: "type", type: "high" }[TP.sort]; tpSave(); return render(); }
    if ((b = t.closest("[data-tp-scope]"))) { TP.scope = b.getAttribute("data-tp-scope"); tpSave(); return render(); }
    if ((b = t.closest("[data-day]"))) { sel = +b.getAttribute("data-day"); editing = null; return render(); }
    if ((b = t.closest("[data-jobs]"))) {
      var jj = jobs(); W.jobs.log[jj.key] = Math.max(0, jj.today + (+b.getAttribute("data-jobs"))); save(); return render();
    }
    if (t.closest("[data-jobs-target]")) {
      var v = window.prompt(T("How many job applications a day?", "كام تقديم وظيفة في اليوم؟"), String(jobs().daily)), nn = Math.round(+v);
      if (v !== null && nn >= 1 && nn <= 200) { W.jobs.daily = nn; save(); render(); }
      return;
    }
    if (t.closest("[data-meet]")) { meetSheet(iso(dateOf(sel))); return; }
    if ((b = t.closest("[data-meet-del]"))) {
      if (!window.confirm(T("Delete this meeting and its prep?", "تمسح الميعاد ده والتحضير بتاعه؟"))) return;
      var mid = b.getAttribute("data-meet-del"); W.meetings = (W.meetings || []).filter(function (m) { return m.id !== mid; }); save(); return render();
    }
    if ((b = t.closest("[data-add]"))) {
      ensureOv();
      var sec = b.getAttribute("data-add"), arr = sec === "w" ? work() : mdRows();
      var mine = arr.filter(function (y) { return (y.sec || "w") === sec; });
      var last = mine[mine.length - 1], from = last && last.to ? last.to : { m: "06:00", w: "10:00", f: "19:35" }[sec];
      var h = Math.min(23, +from.slice(0, 2) + 1), x = { id: uid(), sec: sec, from: from, to: ("0" + h).slice(-2) + from.slice(2), text: "" };
      arr.push(x); editing = x.id; render();
      var inp = host.querySelector('.week-form input[name="text"]'); if (inp) inp.focus();
      return;
    }
    var li = t.closest(".week-row"); if (!li) return;
    var id = li.getAttribute("data-id"); if (!id) return;
    if (t.closest("[data-edit]") || t.closest("[data-del]")) ensureOv();
    if (t.closest("[data-edit]")) { editing = id; render(); var i2 = host.querySelector('.week-form input[name="text"]'); if (i2) i2.focus(); return; }
    if (t.closest("[data-cancel]")) {
      var cur = find(id);
      if (cur && !cur.text && !cur.en) drop1(id);   // a new row never filled in
      editing = null; return render();
    }
    if (t.closest("[data-del]")) {
      if (!window.confirm(T("Delete this time from your day?", "تمسح الوقت ده من يومك؟"))) return;
      drop1(id); save(); render();
    }
  });
  host.addEventListener("change", alChange);
  host.addEventListener("change", function (e) { var el = e.target; if (!el.matches || !el.matches("[data-opt]")) return; setOpt(el.getAttribute("data-opt"), el.checked); render(); });
  host.addEventListener("change", function (e) {
    var el = e.target; if (!el.matches || !el.matches("[data-t3pick]")) return;
    var id = el.getAttribute("data-t3pick"), v = el.value, x = find(id); if (!x) return;
    var set = function (r) { if (v === "auto") delete r.top; else r.top = v; };
    if (mode === "today") { ensureOv(); x = find(id) || x; set(x); }
    else {
      // My week: the same block on every day of the week gets it, so it stays the same every day
      var name = x.text || x.en, all = W.myday.slice(); Object.keys(W.days).forEach(function (k) { all = all.concat(W.days[k] || []); });
      all.forEach(function (r) { if (r === x || ((r.text || r.en) === name && catOf(r) === catOf(x))) set(r); });
      var tk = iso(new Date()); if (W.dates && W.dates[tk]) ["myday", "work"].forEach(function (p) { (W.dates[tk][p] || []).forEach(function (r) { if ((r.text || r.en) === name && catOf(r) === catOf(x)) set(r); }); });
    }
    save(); render();
  });
  function alChange(e) {
    var el = e.target;
    if (el.matches("[data-al-on]")) { AL.on = el.checked; alSave(); if (AL.on) { try { if (window.Notification && Notification.permission === "default") Notification.requestPermission(); } catch (x) {} } return render(); }
    if (el.matches("[data-al-before]")) { AL.before = Math.max(0, Math.min(60, Math.round(+el.value) || 0)); alSave(); return; }
    if (el.matches("[data-al-sound]")) { AL.sound = el.value; alSave(); return render(); }
    if (el.matches("[data-al-adhan]")) { AL.adhan = el.value; alSave(); adhanStop(); return render(); }
    if (el.matches("[data-al-file]") && el.files && el.files[0]) {
      var f = el.files[0];
      if (f.size > 3 * 1024 * 1024) { window.alert(T("Please choose a file under 3 MB.", "اختار ملف أقل من 3 ميجا.")); return; }
      var rd = new FileReader();
      rd.onload = function () { try { localStorage.setItem("week.alert.file", rd.result); note(T("Saved: your adhan sound", "اتحفظ صوت الأذان بتاعك")); playAdhan(true); } catch (x) { window.alert(T("This browser could not keep the file; try a shorter one.", "المتصفح ما قدرش يحفظ الملف؛ جرّب واحد أقصر.")); } render(); if (nowHost) renderNow(); };
      rd.readAsDataURL(f);
    }
  }
  host.addEventListener("submit", function (e) {
    var qf = e.target.closest && e.target.closest("[data-qa]");
    if (qf) { e.preventDefault(); var qi = qf.querySelector("input"), qt = qi.value.trim(); if (!qt) { qi.focus(); return; } qi.value = ""; qaAdd(qt); return; }
    var f = e.target.closest(".week-form"); if (!f) return;
    e.preventDefault(); ensureOv();
    var x = find(f.closest(".week-row").getAttribute("data-id"));
    if (!x) return;
    var text = f.elements.text.value.trim();
    if (!text) { f.elements.text.focus(); return; }
    if (x.from !== f.elements.from.value || x.to !== f.elements.to.value) unanchor(x);
    x.from = f.elements.from.value; x.to = f.elements.to.value;
    if (x.inbox && x.from && x.to) { delete x.inbox; x.sec = mins(x.from) < 420 ? "m" : mins(x.from) < workEnd(sel) ? "w" : "f"; }
    if (f.elements.pomo.checked) x.pomo = 1; else delete x.pomo;
    var pick = f.elements.cat && f.elements.cat.value; delete x.cat; if (pick && pick !== catOf(x)) x.cat = pick;
    var tp = f.elements.top ? f.elements.top.value : "auto"; delete x.top; if (tp !== "auto") x.top = tp;
    if (text !== T(x.en, x.ar)) x.text = text;
    editing = null; save(); render();
  });

  host.addEventListener("toggle", function (e) { if (e.target.matches && e.target.matches("[data-al-fold]")) { AL.fold = e.target.open; alSave(); } }, true);
  host.addEventListener("toggle", function (e) { if (e.target.matches && e.target.matches("[data-rg-box]")) { RG.open = e.target.open; try { localStorage.setItem("week.rg", JSON.stringify(RG)); } catch (x) {} } }, true);
  host.addEventListener("change", function (e) {
    var rf = e.target.closest && e.target.closest("[data-rg-from],[data-rg-to]");
    if (rf) { var f0 = host.querySelector("[data-rg-from]").value, t0 = host.querySelector("[data-rg-to]").value; if (f0 && t0) { rgSet(f0 <= t0 ? f0 : t0, f0 <= t0 ? t0 : f0); render(); } return; }
    var dp = e.target.closest && e.target.closest("[data-daypick]"); if (!dp || !dp.value) return;
    var a = new Date(dp.value + "T12:00:00"), b = new Date(); b.setHours(12, 0, 0, 0);
    viewOff = Math.max(-120, Math.min(60, Math.round((a - b) / 864e5))); editing = null; render();
  });
  // the calendar closes on Escape and on a click anywhere outside the card
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && CALP.open) { CALP.open = false; CALP.ym = ""; render(); } });
  document.addEventListener("click", function (e) { if (CALP.open && (e.composedPath ? e.composedPath().indexOf(host) < 0 : !host.contains(e.target))) { CALP.open = false; CALP.ym = ""; render(); } });
  host.addEventListener("keydown", function (e) {
    var g = e.target.closest && e.target.closest("[data-tp-group]");
    if (g && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); g.click(); }
  });
  // the panel's tips: over a slice or a row, say what it is, its group, hours and share
  function lit(k, on) {
    [].forEach.call(host.querySelectorAll('.tp [data-k="' + k + '"]'), function (el) { el.classList.toggle("is-lit", on); });
    var svg = host.querySelector(".tp__chart svg"); if (svg) svg.classList.toggle("has-lit", on);
  }
  var tipOn = null;
  host.addEventListener("pointermove", function (e) {
    var el = e.target.closest && e.target.closest(".tp [data-tip]"), tip = host.querySelector(".tp__tip");
    if (!tip) return;
    if (!el) { if (tipOn) { lit(tipOn, false); tipOn = null; } tip.hidden = true; return; }
    var k = el.getAttribute("data-k");
    if (k !== tipOn) { if (tipOn) lit(tipOn, false); if (k) lit(k, true); tipOn = k; }
    tip.textContent = el.getAttribute("data-tip"); tip.hidden = false;
    var box = tip.parentNode.getBoundingClientRect(), x = e.clientX - box.left + 14, y = e.clientY - box.top + 14;
    if (x + tip.offsetWidth > box.width) x = e.clientX - box.left - tip.offsetWidth - 14;
    tip.style.left = Math.max(0, x) + "px"; tip.style.top = y + "px";
  });
  host.addEventListener("pointerleave", function () { var tip = host.querySelector(".tp__tip"); if (tip) tip.hidden = true; if (tipOn) { lit(tipOn, false); tipOn = null; } });

  // drag a row by its handle (mouse, pen or finger), inside its own part of the day
  host.addEventListener("pointerdown", function (e) {
    var g = e.target.closest("[data-drag]"); if (!g) return;
    var li = g.closest(".week-row"); if (!li) return;
    drag = { li: li, ol: li.parentNode }; li.classList.add("is-drag");
    try { g.setPointerCapture(e.pointerId); } catch (err) {}
    e.preventDefault();
  });
  function tileAt(e) { var o = document.elementFromPoint(e.clientX, e.clientY), t = o && o.closest(".week-day[data-day]"); return t && host.contains(t) ? t : null; }
  function tileLit(t) { [].forEach.call(host.querySelectorAll(".week-day.is-drop"), function (x) { if (x !== t) x.classList.remove("is-drop"); }); if (t) t.classList.add("is-drop"); }
  /* swap two days of the week in use: their work and their labels (the day off stays where it is) */
  function swapDays(a, b) {
    var ka = tpl(a), kb = tpl(b); if (ka === kb || ka === 0 || kb === 0) return false;
    var x = W.days[ka]; W.days[ka] = W.days[kb] || []; W.days[kb] = x || [];
    if (!W.lbl) W.lbl = lblNow();
    var l = W.lbl[ka]; W.lbl[ka] = W.lbl[kb]; W.lbl[kb] = l; applyLbl();
    return true;
  }
  /* a block dropped on another day: it moves there, same times (the clash list shows any overlap) */
  function moveRow(id, to) {
    var kt = tpl(to), ks = tpl(sel); if (kt === ks) return false;
    var src = W.days[ks] || [], x = src.filter(function (r) { return r.id === id; })[0]; if (!x) return false;
    W.days[ks] = src.filter(function (r) { return r.id !== id; });
    (W.days[kt] = W.days[kt] || []).push(x);
    return true;
  }
  var tdrag = null;
  host.addEventListener("pointerdown", function (e) {
    if (mode === "today" || e.target.closest("[data-drag]")) return;
    var t = e.target.closest(".week-day.is-movable[data-day]"); if (!t) return;
    tdrag = { el: t, n: +t.getAttribute("data-day"), sx: e.clientX, sy: e.clientY, on: false };
  });
  host.addEventListener("pointermove", function (e) {
    if (tdrag) {
      if (!tdrag.on && Math.hypot(e.clientX - tdrag.sx, e.clientY - tdrag.sy) > 8) { tdrag.on = true; tdrag.el.classList.add("is-drag"); try { tdrag.el.setPointerCapture(e.pointerId); } catch (x) {} }
      if (tdrag.on) { var tt = tileAt(e); tileLit(tt && tt !== tdrag.el && tt.classList.contains("is-movable") ? tt : null); }
      return;
    }
    if (!drag) return;
    if (mode !== "today") { var tl = tileAt(e); tileLit(tl); if (tl) return; }
    var over = document.elementFromPoint(e.clientX, e.clientY), t = over && over.closest(".week-row");
    if (!t || t === drag.li || t.parentNode !== drag.ol) return;
    var r = t.getBoundingClientRect();
    drag.ol.insertBefore(drag.li, e.clientY > r.top + r.height / 2 ? t.nextSibling : t);
  });
  var tileDropped = 0;
  function drop(e) {
    if (tdrag) {
      var td = tdrag; tdrag = null; td.el.classList.remove("is-drag"); tileLit(null);
      if (!td.on) return;
      tileDropped = Date.now();
      var to = e && e.clientX != null ? tileAt(e) : null;
      if (to && to !== td.el && swapDays(td.n, +to.getAttribute("data-day"))) { sel = +to.getAttribute("data-day"); save(); render(); }
      return;
    }
    if (!drag) return;
    var onTile = mode !== "today" && e && e.clientX != null ? tileAt(e) : null;
    if (onTile) {
      tileLit(null); var id = drag.li.getAttribute("data-id"); drag = null;
      if (id && drag === null && moveRow(id, +onTile.getAttribute("data-day"))) { save(); return render(); }
      return render();
    }
    var sec = drag.ol.getAttribute("data-sec"), by = {};
    var ids = [].map.call(drag.ol.querySelectorAll(".week-row[data-id]"), function (li) { return li.getAttribute("data-id"); });
    ensureOv();
    var arr = sec === "w" ? work() : mdRows();
    arr.forEach(function (x) { by[x.id] = x; });
    var moved2 = ids.map(function (id) { return by[id]; }).filter(Boolean);
    if (sec === "w") setWork(moved2.concat(arr.filter(function (x) { return ids.indexOf(x.id) < 0; })));
    else setMd(mdRows().filter(function (x) { return ids.indexOf(x.id) < 0; }).concat(moved2));
    drag = null; save(); render();
  }
  host.addEventListener("pointerup", drop);
  host.addEventListener("pointercancel", drop);

  /* ================= ⏱️ Now (owner, 2026-11-24) =================
     One screen while working (/now). Its code is in js/tools/now-extra.js, loaded by now.html only (before this
     file): it gets this file's helpers and live values through the object below. On /time NOW stays null. */
  var NOW = typeof window.WeekNow === "function" && document.getElementById("nowCard") ? window.WeekNow({
    get W() { return W; }, get status() { return status; }, set status(v) { status = v; }, get SFX() { return SFX; }, set SFX(v) { SFX = v; },
    get sndOpen() { return sndOpen; }, set sndOpen(v) { sndOpen = v; }, T: T, I18N_AR: I18N_AR, LOCAL: LOCAL, todayDow: todayDow, uid: uid, iso: iso,
    mins: mins, ap: ap, howLong: howLong, CAT: CAT, catOf: catOf, prayers: prayers, before: before, gcSync: gcSync, loadMeetings: loadMeetings,
    meetings: meetings, esc: esc, onDay: onDay, tpl: tpl, bsave: bsave, save: save, note: note, tone: tone, sfx: sfx, alClick: alClick, alertBar: alertBar,
    alChange: alChange, anchorRows: anchorRows, dayAt: dayAt, reload: reload, PREP: PREP,
    // the shared client-meeting path (audit G3 / G11): the picker's clients, the booking, the zone label
    get clients() { return CLI; }, loadClients: loadClients, bookMeeting: bookMeeting, cliLabel: cliLabel, tzAway: tzAway, tzTag: tzTag
  }) : null;
  var nowHost = NOW ? NOW.nowHost : null;
  function renderNow() { if (NOW) NOW.renderNow(); }
  function tickNow() { if (NOW) NOW.tickNow(); }
  function finLoad() { if (NOW) NOW.finLoad(); }
  function clientsLoad() { if (NOW) NOW.clientsLoad(); }

  function placeCard() {
    var tp = document.querySelector('.tabpanel[data-tabpanel="today"]'), wp = document.querySelector('.tabpanel[data-tabpanel="week"]');
    var want = tp && !tp.hidden ? "today" : "week", box = want === "today" ? tp : wp;
    if (!box) return;
    // in Today: under the prayer times, above everything else
    if (want === "today" && host.parentNode !== box) { var pr = box.querySelector(".today-prayers"); box.insertBefore(host, pr ? pr.nextSibling : box.firstChild); }
    if (want === "week" && host.parentNode !== box) box.appendChild(host);
    if (want !== mode) { mode = want; viewOff = homeOff(); editing = null; TPAN = ""; SUMON = {}; sheetClose(); if (W) render(); }
  }
  ["today", "week"].forEach(function (n) {
    var el = document.querySelector('.tabpanel[data-tabpanel="' + n + '"]');
    if (el && window.MutationObserver) new MutationObserver(placeCard).observe(el, { attributes: true, attributeFilter: ["hidden"] });
  });
  placeCard();

  load(function () {
    if (moved) { moved = false; save(); }
    render(); loadMeetings(); loadQWeekend(); hoursAsk();
    setTimeout(syncEss, 3000); // the essentials clients book around (docs/time-booking-logic.md)
    window.MyWeek.ready = true;
    try { window.dispatchEvent(new CustomEvent("myweek:ready")); } catch (e) {}
    setInterval(function () { if (!editing && !drag && !GC.addOpen && !(nowHost && host.hidden)) render(); checkAlert(); }, 20000);
    gcStatus();
    if (nowHost) {
      renderNow(); finLoad(); clientsLoad();
      setInterval(tickNow, 1000);
      setInterval(finLoad, 5 * 60000);
    }
    setInterval(function () { gcEvents(); gcSync(); }, 10 * 60000);
    try {
      var gq = new URLSearchParams(location.search).get("gcal");
      if (gq) { note(gq === "ok" ? T("Google Calendar connected ✓", "جوجل كالندر اتربط ✓") : T("Google Calendar was not connected (" + gq + ")", "جوجل كالندر ما اتربطش (" + gq + ")")); history.replaceState(null, "", location.pathname); }
    } catch (e) {}
    checkAlert();
    setInterval(function () { if (!document.hidden) loadMeetings(); }, 60000);
    // back on the page: the clients too (one archived or added meanwhile), not only the meetings
    document.addEventListener("visibilitychange", function () { if (!document.hidden) { loadMeetings(true); hoursAsk(); } });
    window.addEventListener("focus", function () { loadMeetings(); });
  });
})();
