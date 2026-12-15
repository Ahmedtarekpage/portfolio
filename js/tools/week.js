/* My week, on /time.

   The weekly routine used to sit in the product desk as "Today's blocks". It is
   a plan for the owner's whole life, not for one product, so it lives here:

     - a strip of seven days, each labelled with what that day is FOR
     - click a day: its whole schedule, morning to bed. Morning and free time
       are the same every day; the work part (office 10:00–19:00) is that
       day's own work. Prayers are worked out for that date in Dubai and put
       in between; no work runs inside them (Pomodoro pauses).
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
  var todayDow = new Date().getDay(), sel = todayDow, editing = null, drag = null;

  // the calendar grid stays Saturday first; the day tabs and the hours table run Monday to Sunday (owner, 2026-12-07)
  var ORDER = [6, 0, 1, 2, 3, 4, 5], WK = [1, 2, 3, 4, 5, 6, 0];
  var DAY = {
    1: { en: "Mon", ar: "الاثنين", ico: "🛠️", fen: "Product: fix · features", far: "المنتج: أخطاء · ميزات", len: "Part-time 4 h · learning 1 h · Product: fix 3 h 35, features 2 h 25", lar: "البارت تايم 4 ساعات · تعلّم ساعة · المنتج: أخطاء 3 س 35 د، ميزات 2 س 25 د" },
    2: { en: "Tue", ar: "الثلاثاء", ico: "🎥", fen: "Script · Shoot", far: "سكريبت · تصوير", len: "Part-time 4 h · learning 1 h · Media: script 3 h 35, shoot 2 h 25", lar: "البارت تايم 4 ساعات · تعلّم ساعة · ميديا: سكريبت 3 س 35 د، تصوير 2 س 25 د" },
    3: { en: "Wed", ar: "الأربعاء", ico: "⚙️", fen: "System: add systems", far: "السيستم: سيستمات جديدة", len: "Part-time 4 h · learning 1 h · Business System: operations 3 h 35, automation 2 h 25", lar: "البارت تايم 4 ساعات · تعلّم ساعة · سيستم البيزنس: التشغيل 3 س 35 د، الأتمتة 2 س 25 د" },
    4: { en: "Thu", ar: "الخميس", ico: "🎬", fen: "Edit", far: "مونتاج", len: "Part-time 4 h · learning 1 h · Media: edit 6 h", lar: "البارت تايم 4 ساعات · تعلّم ساعة · ميديا: مونتاج 6 ساعات" },
    5: { en: "Fri", ar: "الجمعة", ico: "📊", fen: "Analysis · Script", far: "تحليل · سكريبت", len: "Part-time 4 h · learning 1 h · Product: analysis 3 h · Media: script next week 3 h", lar: "البارت تايم 4 ساعات · تعلّم ساعة · المنتج: تحليل 3 ساعات · ميديا: سكريبت الأسبوع الجاي 3 ساعات" },
    6: { en: "Sat", ar: "السبت", ico: "📣", fen: "Edit · Schedule · Distribute", far: "مونتاج · جدولة · توزيع", len: "Part-time 4 h · learning 1 h · Media: edit 3 h 35, schedule 1 h, distribute 1 h 25", lar: "البارت تايم 4 ساعات · تعلّم ساعة · ميديا: مونتاج 3 س 35 د، جدولة ساعة، توزيع ساعة و25 د" },
    0: { en: "Sun", ar: "الأحد", ico: "🌿", fen: "Day off", far: "إجازة", len: "Full day off: no office, no business. Gym in the morning, rest, and free time with my wife after Isha", lar: "إجازة كاملة: مفيش مكتب ولا بيزنس. جيم الصبح، وراحة، ووقت حر مع مراتي بعد العشا" }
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
    W.days = nx.days; W.myday = nx.myday; W.lbl = nx.lbl; W.mode = m;
    delete W.modes[m];
    applyLbl();
  }
  /* the hours a day of each phase, from the plan page when this browser has it (khatet), else the agreed ones */
  function phaseHours(p) {
    var D = { p1: { biz: 2.5, brand: 3, job: 4, learn: 1 }, p2: { biz: 1, brand: 1, job: 8, learn: 0.5 }, p3: { biz: 5, brand: 3.5, job: 0, learn: 2 } };   // owner, 2026-12-15: 10.5 h a day (an hour after Isha); the job stays 4 / 8, the rest keeps its balance
    try { var k = JSON.parse(localStorage.getItem("khatet") || "null"); if (k && k.v >= 7 && k.hours && k.hours[p]) return k.hours[p]; /* an older plan copy (11 h) waits for the plan page */ } catch (e) {}
    return D[p];
  }
  function uid() { return "w" + Math.random().toString(36).slice(2, 9); }
  function it(from, to, en, ar, more) {
    var o = { id: uid(), from: from, to: to, en: en, ar: ar };
    if (more) for (var k in more) o[k] = more[k];
    return o;
  }
  /* v33 (owner, 2026-12-07, the day's rules): every prayer 15 min with the iqama in it (Jumu'ah keeps the
     khutba) · free time only between Isha and sleep · sleep 7 h · fitness 1 h 30 every day · food 2 × 30 min.
     What is left is work: part-time 4 h + learning 1 h + about 3 h 35 of business, Monday to Saturday;
     Sunday off. Dubai winter: Fajr 5:40, Isha ends 7:20 PM, so sleep 10:35 PM – 5:35 AM leaves 3 h 15 free.
     v35 (owner, 2026-12-10): 11 h a day, the same as the plan page (khatet, Phase 1): part-time 4 · media 3.5 ·
     business 2.5 · learning 1. Work runs to 9:45 PM (a second focus block after Isha; Friday to 10:05 PM for
     the Jumu'ah), and every day has one focus: Mon product (fix · features) · Tue script · shoot ·
     Wed system (add systems) · Thu edit · Fri product analysis + script next week · Sat edit · schedule · distribute.
     Week: part-time 24 · learning 6 · media 21 · business 15 (product 9 · system 6) = 66 h. */
  var WEEK_V = 35;
  function seed() {
    var d = function (sec, from, to, en, ar, more) { var o = it(from, to, en, ar, more); o.sec = sec; return o; };
    var ALL = [0, 1, 2, 3, 4, 5, 6], W6 = [6, 1, 2, 3, 4, 5], NOFRI = [6, 1, 2, 3, 4];
    var b = function (from, to, cat, en, ar) { return d("w", from, to, en, ar, { cat: cat, pomo: 1 }); };
    var BUG = ["product", "🛠️ Product: bugs, top of the list first", "🛠️ المنتج: الأخطاء، من أول القايمة"];
    var FEAT = ["product", "🛠️ Product: features", "🛠️ المنتج: الميزات الجديدة"];
    var SYS = ["system", "⚙️ Business System: add systems (operations)", "⚙️ سيستم البيزنس: سيستمات جديدة (التشغيل)"];
    var AUTO = ["system", "🤖 Business System: add systems (automation)", "🤖 سيستم البيزنس: سيستمات جديدة (الأتمتة)"];
    var ANALYSIS = ["product", "📊 Product: analysis (numbers, users, what to build next)", "📊 المنتج: تحليل (الأرقام، المستخدمين، نبني إيه بعد كده)"];
    var NEXT = ["content", "✍️ Media: script next week's videos", "✍️ ميديا: سكريبت فيديوهات الأسبوع الجاي"];
    var SCRIPT = ["content", "✍️ Media: script", "✍️ ميديا: سكريبت"];
    var SHOOT = ["content", "🎥 Media: shoot", "🎥 ميديا: تصوير"];
    var EDIT = ["content", "🎬 Media: edit", "🎬 ميديا: مونتاج"];
    var SCHED = ["content", "🗓️ Media: schedule", "🗓️ ميديا: جدولة"];
    var DIST = ["content", "📣 Media: distribute", "📣 ميديا: توزيع"];
    var B = function (x, f, t) { return b(f, t, x[0], x[1], x[2]); };
    // a normal work day: the office around Dhuhr and lunch, then business blocks between Asr, Maghrib and the drive home
    var day = function (rows) {
      return [
        d("w", "10:00", "12:25", "🏢 Part-time job: the urgent things first, then the day's work", "🏢 البارت تايم: المستعجل الأول وبعدين شغل اليوم", { cat: "office", pomo: 1 }),
        d("w", "12:40", "13:10", "🍽️ Lunch (30 min)", "🍽️ غدا (30 دقيقة)", { cat: "food" }),
        d("w", "13:10", "14:45", "🏢 Part-time job work, then wrap up", "🏢 شغل البارت تايم وبعدين قفّل", { cat: "office", pomo: 1 })
      ].concat(rows);
    };
    return { v: WEEK_V, jobs: { daily: 5, log: {} }, meetings: [],
      myday: [
        d("m", "05:35", "05:40", "⏰ Wake up: water, wudu, walk to the masjid", "⏰ صحيان: مية، وضوء، والمشي للمسجد", { on: ALL }),
        d("m", "05:55", "06:15", "📿 Morning azkar and Quran", "📿 أذكار الصباح وقرآن", { on: ALL }),
        // owner, 2026-12-07: gym 3 mornings (the day off and two work days), sport 2 nights inside the free time; the other mornings rest
        d("m", "06:15", "07:45", "🏋️ Gym (1 h 30)", "🏋️ جيم (ساعة ونص)", { cat: "fitness", on: [0, 1, 3] }),
        d("m", "06:15", "07:45", "⚽ Sport: padel, football or swimming (1 h 30)", "⚽ رياضة: بادل أو كورة أو سباحة (ساعة ونص)", { cat: "fitness", on: [2, 5] }),
        d("m", "06:15", "07:45", "🌿 Rest morning: no training", "🌿 صباح راحة: من غير تمرين", { cat: "rest", on: [4, 6] }),
        d("m", "07:45", "08:00", "🚿 Shower and get dressed", "🚿 دش واِلبس", { on: ALL }),
        d("m", "08:00", "08:30", "🍳 Breakfast (30 min)", "🍳 فطار (30 دقيقة)", { cat: "food", on: ALL }),
        d("w", "08:30", "09:30", "🧠 Learning (1 h)", "🧠 تعلّم (ساعة)", { cat: "learn", pomo: 1, on: W6 }),
        d("w", "09:30", "10:00", "🚗 Get ready and drive to the office", "🚗 اجهز وروح المكتب", { cat: "life", on: W6 }),
        d("w", "18:50", "19:05", "🚗 Drive home, to the masjid for Isha", "🚗 روّح، وعلى المسجد للعشا", { cat: "life", on: W6 }),
        // free time: after the evening focus block, 9:45 PM to sleep (Friday 10:05 PM); Sunday keeps the whole evening.
        // Lights off 10:35 PM for 7 h of sleep
        d("f", "19:20", "22:35", "💑 Free time with my wife, phone away", "💑 وقت حر مع مراتي، والموبايل بعيد", { cat: "wife", on: [0] }),
        d("f", "21:45", "22:35", "💑 Free time with my wife, phone away", "💑 وقت حر مع مراتي، والموبايل بعيد", { cat: "wife", on: [1, 3, 6] }),
        d("f", "21:45", "22:35", "🤝 Free time with friends", "🤝 وقت حر مع الصحاب", { cat: "friends", on: [4] }),
        d("f", "21:45", "22:35", "👨‍👩‍👧 Free time with the family", "👨‍👩‍👧 وقت حر مع العيلة", { cat: "family", on: [2] }),
        d("f", "22:05", "22:35", "👨‍👩‍👧 Free time with the family", "👨‍👩‍👧 وقت حر مع العيلة", { cat: "family", on: [5] })
      ],
      days: {
        // block 1: 14:45 – 18:50 (3 h 35, Asr and Maghrib out) · block 2 after Isha: 19:20 – 21:45 (2 h 25)
        1: day([B(BUG, "14:45", "15:25"), B(BUG, "15:40", "17:30"), B(BUG, "17:45", "18:50"), B(FEAT, "19:20", "21:45")]),
        2: day([B(SCRIPT, "14:45", "15:25"), B(SCRIPT, "15:40", "17:30"), B(SCRIPT, "17:45", "18:50"), B(SHOOT, "19:20", "21:45")]),
        3: day([B(SYS, "14:45", "15:25"), B(SYS, "15:40", "17:30"), B(SYS, "17:45", "18:50"), B(AUTO, "19:20", "21:45")]),
        4: day([B(EDIT, "14:45", "15:25"), B(EDIT, "15:40", "17:30"), B(EDIT, "17:45", "18:50"), B(EDIT, "19:20", "21:45")]),
        // Friday: the Jumu'ah moves the office to 15:05, so block 2 runs to 22:05; analysis 3 h, script 3 h
        5: [
          d("w", "10:00", "12:40", "🏢 Part-time job: the urgent things first, then the day's work", "🏢 البارت تايم: المستعجل الأول وبعدين شغل اليوم", { cat: "office", pomo: 1 }),
          d("w", "13:15", "13:45", "🍽️ Lunch (30 min)", "🍽️ غدا (30 دقيقة)", { cat: "food" }),
          d("w", "13:45", "15:05", "🏢 Part-time job work, then wrap up", "🏢 شغل البارت تايم وبعدين قفّل", { cat: "office", pomo: 1 }),
          B(ANALYSIS, "15:05", "15:25"), B(ANALYSIS, "15:40", "17:30"), B(ANALYSIS, "17:45", "18:35"), B(NEXT, "18:35", "18:50"),
          B(NEXT, "19:20", "22:05")
        ],
        6: day([B(EDIT, "14:45", "15:25"), B(EDIT, "15:40", "17:30"), B(EDIT, "17:45", "18:50"), B(SCHED, "19:20", "20:20"), B(DIST, "20:20", "21:45")]),
        // Sunday: full day off, no work at all; the people are in the evening, like every day
        0: [
          d("f", "08:30", "12:25", "🌿 Day off: rest, errands, the house", "🌿 إجازة: راحة ومشاوير والبيت", { cat: "rest" }),
          d("f", "12:40", "13:10", "🍽️ Lunch (30 min)", "🍽️ غدا (30 دقيقة)", { cat: "food" }),
          d("f", "13:10", "15:25", "🌿 Day off: rest", "🌿 إجازة: راحة", { cat: "rest" }),
          d("f", "15:40", "17:30", "🌿 Day off: rest", "🌿 إجازة: راحة", { cat: "rest" }),
          d("f", "17:45", "18:50", "🌿 Rest", "🌿 راحة", { cat: "rest" }),
          d("f", "18:50", "19:05", "📋 Plan Monday: open Tomorrow in the Today tab", "📋 خطّط للاثنين: افتح بكرة في تاب النهارده", { cat: "life" })
        ]
      } };
  }

  /* The full-time and business weeks, built the same way as the part-time one (prayers go in by themselves).
     Full-time (phase 2): learning 30 min · job 9:30–18:50 (≈ 8 h after Dhuhr, Asr, Maghrib) · after Isha one
     focus block, 19:20–21:45, the day's own (media + hiring or business + hiring).
     Business (phase 3): learning 2 h · business 10:30–16:30 + wrap up (≈ 5.5 h) · media 16:30–20:45 (≈ 3.5 h). */
  var MODE_LBL = {
    full: {
      1: { ico: "🛠️", fen: "Job · Product", far: "الوظيفة · المنتج", len: "Job 8 h · learning 30 min · after Isha: Product + hiring 2 h 25", lar: "الوظيفة 8 ساعات · تعلّم نص ساعة · بعد العشا: المنتج + تعيين ساعتين و25 د" },
      2: { ico: "🎥", fen: "Job · Script · Shoot", far: "الوظيفة · سكريبت · تصوير", len: "Job 8 h · learning 30 min · after Isha: Media script and shoot 2 h 25", lar: "الوظيفة 8 ساعات · تعلّم نص ساعة · بعد العشا: ميديا سكريبت وتصوير ساعتين و25 د" },
      3: { ico: "⚙️", fen: "Job · System", far: "الوظيفة · السيستم", len: "Job 8 h · learning 30 min · after Isha: Business System + hiring 2 h 25", lar: "الوظيفة 8 ساعات · تعلّم نص ساعة · بعد العشا: سيستم البيزنس + تعيين ساعتين و25 د" },
      4: { ico: "🎬", fen: "Job · Edit", far: "الوظيفة · مونتاج", len: "Job 8 h · learning 30 min · after Isha: Media edit 2 h 25", lar: "الوظيفة 8 ساعات · تعلّم نص ساعة · بعد العشا: ميديا مونتاج ساعتين و25 د" },
      5: { ico: "📊", fen: "Job · Analysis · Script", far: "الوظيفة · تحليل · سكريبت", len: "Job 8 h · learning 30 min · after Isha: Product analysis 1 h 15, script next week 1 h 10", lar: "الوظيفة 8 ساعات · تعلّم نص ساعة · بعد العشا: تحليل المنتج ساعة و15 د، سكريبت الأسبوع الجاي ساعة و10 د" },
      6: { ico: "📣", fen: "Job · Schedule · Distribute", far: "الوظيفة · جدولة · توزيع", len: "Job 8 h · learning 30 min · after Isha: Media schedule and distribute 2 h 25", lar: "الوظيفة 8 ساعات · تعلّم نص ساعة · بعد العشا: ميديا جدولة وتوزيع ساعتين و25 د" },
      0: DAY0[0]
    },
    biz: {
      1: { ico: "🛠️", fen: "Product · Script", far: "المنتج · سكريبت", len: "Learning 2 h · Product: bugs and features 5 h 30 · Media: script 3 h 30", lar: "تعلّم ساعتين · المنتج: أخطاء وميزات 5 س 30 د · ميديا: سكريبت 3 س 30 د" },
      2: { ico: "⚙️", fen: "System · Shoot", far: "السيستم · تصوير", len: "Learning 2 h · Business System 5 h 30 · Media: shoot 3 h 30", lar: "تعلّم ساعتين · سيستم البيزنس 5 س 30 د · ميديا: تصوير 3 س 30 د" },
      3: { ico: "🛠️", fen: "Product · Edit", far: "المنتج · مونتاج", len: "Learning 2 h · Product: features 5 h 30 · Media: edit 3 h 30", lar: "تعلّم ساعتين · المنتج: ميزات 5 س 30 د · ميديا: مونتاج 3 س 30 د" },
      4: { ico: "🤖", fen: "Automation · Edit", far: "الأتمتة · مونتاج", len: "Learning 2 h · Business System: automation 5 h 30 · Media: edit 3 h 30", lar: "تعلّم ساعتين · سيستم البيزنس: الأتمتة 5 س 30 د · ميديا: مونتاج 3 س 30 د" },
      5: { ico: "📊", fen: "Analysis · Script", far: "تحليل · سكريبت", len: "Learning 2 h · Product: analysis 5 h 30 · Media: script next week 3 h 30", lar: "تعلّم ساعتين · المنتج: تحليل 5 س 30 د · ميديا: سكريبت الأسبوع الجاي 3 س 30 د" },
      6: { ico: "📣", fen: "Team · Distribute", far: "الفريق · توزيع", len: "Learning 2 h · Business: team and hiring 5 h 30 · Media: schedule and distribute 3 h 30", lar: "تعلّم ساعتين · البيزنس: الفريق والتعيين 5 س 30 د · ميديا: جدولة وتوزيع 3 س 30 د" },
      0: DAY0[0]
    }
  };
  function seedMode(m) {
    var base = seed();
    if (m === "part") return { days: base.days, myday: base.myday, lbl: null };
    var d = function (sec, from, to, en, ar, more) { var o = it(from, to, en, ar, more); o.sec = sec; return o; };
    var W6 = [6, 1, 2, 3, 4, 5];
    var b = function (x, from, to) { return d("w", from, to, x[1], x[2], { cat: x[0], pomo: 1 }); };
    // the morning, the free time and sleep stay as they are; learning and the drive change with the mode
    var md = base.myday.filter(function (x) { return !(x.on && x.on.join() === W6.join() && /learn|life/.test(x.cat || "")); });
    var days = { 0: base.days[0] }, lunch = function () { return d("w", "12:40", "13:10", "🍽️ Lunch (30 min)", "🍽️ غدا (30 دقيقة)", { cat: "food" }); };
    if (m === "full") {
      md = md.concat([
        d("w", "08:30", "09:00", "🧠 Learning (30 min)", "🧠 تعلّم (نص ساعة)", { cat: "learn", pomo: 1, on: W6 }),
        d("w", "09:00", "09:30", "🚗 Get ready and drive to work", "🚗 اجهز وروح الشغل", { cat: "life", on: W6 }),
        d("w", "18:50", "19:05", "🚗 Drive home, to the masjid for Isha", "🚗 روّح، وعلى المسجد للعشا", { cat: "life", on: W6 })
      ]);
      var job = function () { return [
        d("w", "09:30", "12:40", "💼 Full-time job: the day's work", "💼 الوظيفة: شغل اليوم", { cat: "fulljob", pomo: 1 }), lunch(),
        d("w", "13:10", "18:50", "💼 Full-time job work, then wrap up", "💼 شغل الوظيفة وبعدين قفّل", { cat: "fulljob", pomo: 1 })]; };
      var E = {
        1: [["product", "🛠️ Product + hiring: bugs, features, the developer", "🛠️ المنتج + التعيين: أخطاء وميزات والمطوّر"]],
        2: [["content", "🎥 Media + hiring: script and shoot", "🎥 ميديا + التعيين: سكريبت وتصوير"]],
        3: [["system", "⚙️ Business System + hiring: operations", "⚙️ سيستم البيزنس + التعيين: التشغيل"]],
        4: [["content", "🎬 Media: edit (or review the editor's cut)", "🎬 ميديا: مونتاج (أو راجع شغل المونتير)"]],
        6: [["content", "📣 Media: schedule and distribute", "📣 ميديا: جدولة وتوزيع"]]
      };
      [1, 2, 3, 4, 6].forEach(function (k) { days[k] = job().concat([b(E[k][0], "19:20", "21:45")]); });
      days[5] = job().concat([b(["product", "📊 Product: analysis", "📊 المنتج: تحليل"], "19:20", "20:35"), b(["content", "✍️ Media: script next week's videos", "✍️ ميديا: سكريبت فيديوهات الأسبوع الجاي"], "20:35", "21:45")]);
    } else {
      md = md.concat([d("w", "08:30", "10:30", "🧠 Learning (2 h)", "🧠 تعلّم (ساعتين)", { cat: "learn", pomo: 1, on: W6 })]);
      var BZ = {
        1: [["product", "🛠️ Product: bugs, then features", "🛠️ المنتج: الأخطاء وبعدين الميزات"], ["content", "✍️ Media: script", "✍️ ميديا: سكريبت"]],
        2: [["system", "⚙️ Business System: operations", "⚙️ سيستم البيزنس: التشغيل"], ["content", "🎥 Media: shoot", "🎥 ميديا: تصوير"]],
        3: [["product", "🛠️ Product: features", "🛠️ المنتج: الميزات"], ["content", "🎬 Media: edit", "🎬 ميديا: مونتاج"]],
        4: [["system", "🤖 Business System: automation", "🤖 سيستم البيزنس: الأتمتة"], ["content", "🎬 Media: edit", "🎬 ميديا: مونتاج"]],
        5: [["product", "📊 Product: analysis (numbers, users, what to build next)", "📊 المنتج: تحليل (الأرقام، المستخدمين، نبني إيه بعد كده)"], ["content", "✍️ Media: script next week's videos", "✍️ ميديا: سكريبت فيديوهات الأسبوع الجاي"]],
        6: [["biz", "👥 Business: the team, hiring, partners", "👥 البيزنس: الفريق والتعيين والشركا"], ["content", "📣 Media: schedule and distribute", "📣 ميديا: جدولة وتوزيع"]]
      };
      [1, 2, 3, 4, 5, 6].forEach(function (k) {
        days[k] = [b(BZ[k][0], "10:30", "12:40"), lunch(), b(BZ[k][0], "13:10", "16:30"), b(BZ[k][1], "16:30", "18:50"), b(BZ[k][1], "19:20", "20:45"),
          d("w", "20:45", "21:15", "📋 Wrap up: tick the day, plan tomorrow", "📋 قفّل اليوم وخطّط لبكرة", { cat: "plan", pomo: 1 })];
      });
    }
    return { days: days, myday: md, lbl: JSON.parse(JSON.stringify(MODE_LBL[m])) };
  }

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
  var PNOTE = { fajr: ["wake up 10 min before", "اصحى قبلها بـ10 دقايق"], dhuhr: ["", ""], asr: ["", ""], maghrib: ["right at the adhan", "على الأذان على طول"], isha: ["then leave the office", "وبعدها امشي من المكتب"] };
  var IQ_DEFAULT = { AE: { fajr: 20, dhuhr: 20, asr: 20, maghrib: 5, isha: 20, jumuah: "12:45" }, EG: { fajr: 20, dhuhr: 10, asr: 10, maghrib: 7, isha: 10, jumuah: "" },
    SA: { fajr: 25, dhuhr: 20, asr: 20, maghrib: 10, isha: 20, jumuah: "" }, "*": { fajr: 20, dhuhr: 15, asr: 15, maghrib: 10, isha: 15, jumuah: "" } };
  var PT = {}, ptAsk = {};
  function lsGet(k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function place() { return lsGet("time-prayer-loc") || { lat: 25.2048, lng: 55.2708, name: "Dubai", cc: "AE", guess: true }; }
  function iqamaSet() {
    if (window.TimePrayer && TimePrayer.settings) return TimePrayer.settings();
    var cc = place().cc || "AE", saved = (lsGet("time-prayer") || {})[cc] || {}, d = IQ_DEFAULT[cc] || IQ_DEFAULT["*"], out = {};
    for (var k in d) out[k] = saved[k] != null ? saved[k] : d[k];
    return out;
  }
  function iso(d) { return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
  // right now, without waiting: the cached times, else worked out on this device
  function timesNow(date) {
    if (PT[date]) return PT[date];
    var pl = place(), c = (lsGet("time-prayer-times") || {})[date + "|" + pl.lat.toFixed(2) + "," + pl.lng.toFixed(2)];
    if (c) return (PT[date] = { t: c, place: pl, src: c.source || "AlAdhan" });
    var t = window.Prayer ? window.Prayer.times(date, pl.lat, pl.lng) : dubaiTimes(new Date(date + "T12:00:00"));
    return { t: t, place: pl, src: "device" };
  }
  // then the real thing, and draw again when it comes
  function askTimes(date) {
    if (PT[date] || ptAsk[date]) return;
    ptAsk[date] = 1;
    var got = function (t, pl) { PT[date] = { t: t, place: pl, src: t.source || "AlAdhan" }; render(); };
    if (window.TimePrayer && TimePrayer.place) {
      TimePrayer.place().then(function (pl) { return TimePrayer.timesFor(date, pl).then(function (t) { got(t, pl); }); }).catch(function () {});
      return;
    }
    var pl = place(), dd = date.split("-");
    fetch("https://api.aladhan.com/v1/timings/" + dd[2] + "-" + dd[1] + "-" + dd[0] + "?latitude=" + pl.lat + "&longitude=" + pl.lng)
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (r) {
        if (!r || !r.data) return;
        var x = r.data.timings, hm = function (v) { return String(v).slice(0, 5); };
        var t = { fajr: hm(x.Fajr), sunrise: hm(x.Sunrise), dhuhr: hm(x.Dhuhr), asr: hm(x.Asr), maghrib: hm(x.Maghrib), isha: hm(x.Isha), source: "AlAdhan" };
        var cache = lsGet("time-prayer-times") || {}; cache[date + "|" + pl.lat.toFixed(2) + "," + pl.lng.toFixed(2)] = t; lsSet("time-prayer-times", cache);
        got(t, pl);
      }).catch(function () {});
  }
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
    office:  { c: "#C9B79C", ico: "🏢", en: "Part-time · 4 h a day", ar: "البارت تايم · 4 ساعات في اليوم" },
    fulljob: { c: "#B9A27E", ico: "💼", en: "Full-time job · 8 h a day", ar: "الوظيفة الفول تايم · 8 ساعات في اليوم" },
    bizall:  { c: "#7F94C2", ico: "💼", en: "Business (product · system · team)", ar: "البيزنس (المنتج · السيستم · الفريق)" },
    job:     { c: "#FF6B5B", ico: "🎯", en: "Job search", ar: "البحث عن وظيفة" },
    client:  { c: "#E86A92", ico: "🤝", en: "Client meetings", ar: "مواعيد العملاء" },
    udacity: { c: "#F28C6B", ico: "🎓", en: "Udacity", ar: "يوداسيتي" },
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
    wife:    { c: "#FF8FB1", ico: "💑", en: "Wife", ar: "مراتي" },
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
    ["client", /client meeting|prep for|meeting with|ميعاد عميل|تحضير لـ/i],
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
  function dateOf(dow) { if (mode === "today" && dow === viewDow()) { var v = new Date(Date.now() + viewOff * 864e5); v.setHours(12, 0, 0, 0); return v; } var d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + ((dow - d.getDay() + 7) % 7)); return d; }
  function prayers(dow) {
    var date = iso(dateOf(dow)), got = timesNow(date), t = got.t, set = iqamaSet(), fri = dow === 5;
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
      // owner, 2026-12-07: every prayer is 15 minutes, the iqama inside it (from 5 min before it, on 5 minutes)
      var from = Math.floor((iq - 5) / 5) * 5;
      var to = from + 15;
      return { kind: "pray", k: k, at: adhan, iq: iq, from: from, to: to, en: n[0], ar: n[1], note: note,
        sub: ["adhan " + ap(adhan) + " · iqama " + ap(iq), "الأذان " + ap(adhan) + " · الإقامة " + ap(iq)] };
    });
  }

  /* Client meetings: from the Clients page on the site (/api/clients, every meeting
     still to come), plus any added here by hand. Each one takes its half hours and
     gets a 30-minute prep right before it. */
  var MEET = [];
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
      if (GC.connected) gcSync();
      if (W) render();
    }).catch(function () {});
  }
  function dayEvents(off) {
    var dow = (todayDow + off) % 7, d = new Date(Date.now() + off * 864e5), key = iso(d);
    var o = W.dates && W.dates[key], rows = o ? o.myday.concat(o.work) : W.myday.filter(function (x) { return onDay(x, dow); }).concat(W.days[tpl(dow)] || []);
    var done = (o && o.done) || {}, ev = [];
    rows.forEach(function (x) {
      if (!x.from || !x.to) return;
      var its = Array.isArray(x.items) ? x.items.map(function (y) { return "• " + T(y.en, y.ar); }).join("\n") : "";
      ev.push({ key: "r" + x.id, title: (done[x.id] ? "✓ " : "") + (x.text || T(x.en, x.ar)), from: x.from, to: x.to, desc: (its ? its + "\n\n" : "") + (CAT[catOf(x)] ? T(CAT[catOf(x)].en, CAT[catOf(x)].ar) : "") });
    });
    prayers(dow).forEach(function (p) {
      ev.push({ key: "p" + p.k, title: (done["pray:" + p.k] ? "✓ " : "") + "🕌 " + T(p.en, p.ar) + " · " + T("iqama ", "الإقامة ") + ap(p.iq), from: hhmm(p.from), to: hhmm(p.to), desc: T("Adhan ", "الأذان ") + ap(p.at) });
    });
    return { date: key, events: ev };
  }
  // the new plan starts on Thursday 26 Nov 2026 (owner, 2026-11-24): nothing from it goes to Google
  // Calendar or into the Today tab for an earlier day
  // owner, 2026-11-27: the plan starts on Monday 30 Nov. Before it a day has no plan; as the one exception the
  // "Tomorrow" button opens that first day, so it can be planned ahead as if it were tomorrow.
  var PLAN_START = "2026-12-21";   // (owner, 2026-12-15: "delete all data and make me start from next Monday") Mon 21 Dec
  // (before: Mon 14 Dec, owner 2026-12-07; Mon 7 Dec and Fri 4 Dec before that)
  // days before the start that still run something: Sat 5 Dec is planning only (owner, 2026-12-04: "plan only, the exception")
  var PRE = {};
  function before(k) { return k < PLAN_START && !(PRE[k] && W && W.dates && W.dates[k] && W.dates[k].plan); }
  // "Tomorrow: plan it" goes to the first day from tomorrow that has a plan (a planning-only day counts)
  function planOff() { for (var i = 1; i < 14; i++) if (!before(iso(new Date(Date.now() + i * 864e5)))) return i; return 1; }
  function gcSync() {
    if (LOCAL || !GC.connected || !W) return;
    clearTimeout(gcTimer);
    gcTimer = setTimeout(function () {
      var tz = ""; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) {}
      fetch("/api/ideas?gcal=sync", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tz: tz, days: [0, 1].filter(function (off) { return !before(iso(new Date(Date.now() + off * 864e5))); }).map(dayEvents) }) })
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
    var c = Date.now() + (mode === "today" ? viewOff : 0) * 864e5, from = iso(new Date(c - 7 * 864e5)), to = iso(new Date(c + 31 * 864e5));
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
  function gcBar() {
    if (LOCAL) return '<div class="gc-bar muted">📅 ' + esc(T("Your calendars show on the live site", "الكالندر بتاعك بيظهر على الموقع نفسه")) + "</div>";
    var feeds = GC.feeds || [];
    var chips = feeds.map(function (f) { return '<span class="gc-chip">' + esc(f.name) + ' <button type="button" class="iconbtn" data-feed-del="' + f.id + '" aria-label="' + esc(T("Remove", "شيل")) + '">✕</button></span>'; }).join("");
    var diag = (GC.seen && GC.seen.length) || GC.evErr ? '<details class="gc-diag"><summary>' + esc(T("What is read", "بيقرا إيه")) + " (" + GEV.length + ")</summary><ul>" +
      (GC.seen || []).map(function (c) { return "<li>" + esc(c.name) + " · " + (c.err ? "⚠️ " + esc(c.err) : c.n + " " + esc(T("events", "حدث"))) + "</li>"; }).join("") + "</ul>" +
      (GC.evErr ? "<small>⚠️ " + esc(GC.evErr) + "</small>" : "") + "</details>" : "";
    var google = GC.configured && GC.connected && GC.reconnect ? '<a class="btn btn--ghost btn--sm" href="/api/ideas?gcal=connect">' + esc(T("Connect Google again", "اربط جوجل تاني")) + "</a>"
      : GC.configured && !GC.connected ? '<a class="btn btn--ghost btn--sm" href="/api/ideas?gcal=connect">' + esc(T("Write my day to Google", "اكتب يومي في جوجل")) + "</a>" : "";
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
  function loadMeetings() {
    if (LOCAL) return;
    fetch("/api/clients", { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) { if (d && Array.isArray(d.meetings)) { MEET = d.meetings; render(); } }).catch(function () {});
  }
  function meetings(dow) {
    var date = iso(dateOf(dow)), out = [];
    var add = function (start, dur, who, topic, id, mine) {
      var f0 = Math.floor(start / 30) * 30, t0 = Math.ceil((start + (dur || 60)) / 30) * 30;
      out.push({ kind: "prep", from: f0 - 30, to: f0, en: "Prep for " + who, ar: "تحضير لـ" + who, sub: [topic || "", topic || ""], id: id, mine: mine });
      out.push({ kind: "meet", from: f0, to: t0, en: "Client: " + who, ar: "عميل: " + who, sub: [ap(start) + " · " + (dur || 60) + " min" + (topic ? " · " + topic : ""), ap(start) + " · " + (dur || 60) + " دقيقة" + (topic ? " · " + topic : "")], id: id, mine: mine });
    };
    MEET.forEach(function (m) {
      var s = new Date(m.starts_at); if (isNaN(s) || iso(s) !== date) return;
      add(s.getHours() * 60 + s.getMinutes(), m.duration_min, m.client_name || T("client", "عميل"), m.topic, "api" + m.id, false);
    });
    (W.meetings || []).forEach(function (m) { if (m.date === date) add(mins(m.from), m.dur, m.client, m.topic, m.id, true); });
    // from Google Calendar: meetings and interviews accepted from email (not all-day ones)
    GEV.forEach(function (e) {
      if (e.allDay || !e.start) return;
      var s0 = new Date(e.start), s1 = e.end ? new Date(e.end) : null; if (isNaN(s0) || iso(s0) !== date) return;
      var st = s0.getHours() * 60 + s0.getMinutes(), dur = s1 && !isNaN(s1) ? Math.max(15, Math.round((s1 - s0) / 60000)) : 60;
      var job = /interview|hiring|recruit|screen|مقابلة|انترفيو/i.test(e.title), cat = job ? "job" : "client";
      var f0 = Math.floor(st / 30) * 30, t0 = Math.ceil((st + dur) / 30) * 30, lbl = (job ? "🎯 " : "📅 ") + e.title;
      out.push({ kind: "prep", cat: cat, from: f0 - 30, to: f0, en: "Prep for " + e.title, ar: "تحضير لـ" + e.title, sub: ["", ""], id: "g" + e.id });
      out.push({ kind: "meet", cat: cat, from: f0, to: t0, en: lbl, ar: lbl, sub: [ap(st) + " · " + dur + " min · " + (e.calendar || "Google"), ap(st) + " · " + dur + " دقيقة · " + (e.calendar || "Google")], id: "g" + e.id, link: /^https:\/\//.test(e.link || "") ? e.link : "" });
    });
    return out;
  }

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
  function jobs() {
    if (!W.jobs || typeof W.jobs !== "object") W.jobs = { daily: 5, log: {} };
    if (!W.jobs.log) W.jobs.log = {};
    var now = new Date(), key = ymd(now), month = key.slice(0, 7), daily = +W.jobs.daily || 5;
    var done = 0, today = +W.jobs.log[key] || 0;
    for (var k in W.jobs.log) if (k.slice(0, 7) === month) done += +W.jobs.log[k] || 0;
    // working days: every day but Friday
    var d = new Date(now.getFullYear(), now.getMonth(), now.getDate()), left = 0, all = 0;
    for (var x = new Date(d); x.getMonth() === d.getMonth(); x.setDate(x.getDate() + 1)) if (x.getDay() !== 5) left++;
    for (var y = new Date(d.getFullYear(), d.getMonth(), 1); y.getMonth() === d.getMonth(); y.setDate(y.getDate() + 1)) if (y.getDay() !== 5) all++;
    var rest = now.getDay() === 5;
    return { key: key, daily: daily, target: daily * all, done: done, today: today, quota: rest ? 0 : daily, left: left, rest: rest };
  }
  function jobsCard() {
    var j = jobs(), pct = Math.min(100, Math.round(j.done / j.target * 100)), ok = !j.rest && j.today >= j.quota;
    return '<div class="week-jobs' + (ok ? " is-done" : "") + '">' +
      '<div class="week-jobs__top"><b>🎯 ' + esc(T("Job applications", "التقديم على الوظائف")) + '</b>' +
        '<button type="button" class="week-jobs__target" data-jobs-target title="' + esc(T("Change the daily number", "غيّر رقم اليوم")) + '">' + j.daily + " " + esc(T("a day", "في اليوم")) + " ✎</button></div>" +
      '<div class="week-jobs__nums">' +
        '<div><small>' + esc(T("Today's number", "رقم النهارده")) + "</small><strong>" + (j.rest ? "0" : j.quota) + "</strong><em>" + esc(j.rest ? T("Friday: rest", "الجمعة: راحة") : T("every working day", "كل يوم شغل")) + "</em></div>" +
        '<div><small>' + esc(T("Done today", "اتعمل النهارده")) + "</small><strong>" + j.today + '</strong><span class="week-jobs__btns"><button type="button" data-jobs="-1" aria-label="' + esc(T("One less", "واحد أقل")) + '">−</button><button type="button" data-jobs="1">+1</button><button type="button" data-jobs="5">+5</button></span></div>' +
        '<div><small>' + esc(T("This month", "الشهر ده")) + "</small><strong>" + j.done + '<i> / ' + j.target + "</i></strong><em>" + esc(T(j.left + " working days left", "فاضل " + j.left + " يوم شغل")) + "</em></div>" +
      "</div>" +
      '<div class="week-jobs__bar"><i style="width:' + pct + '%"></i></div>' +
      '<p class="muted week-jobs__note">' + esc(T(j.daily + " a day, Friday off, makes " + j.target + " this month. Five good ones beat fifty rushed ones.", j.daily + " في اليوم والجمعة راحة يعني " + j.target + " الشهر ده. خمسة متعوب عليهم أحسن من خمسين على السريع.")) + "</p></div>";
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
  function onDay(x, d) { return (!x.on || x.on.indexOf(tpl(d)) > -1) && (!x.eve || isEve(d)) && (!x.noeve || !isEve(d)); }
  /** the weekday a date follows: its own, unless that day was set to run another one (W.dates[date].as) */
  function asOf(dt) { var o = W && W.dates && W.dates[iso(dt)]; return o && o.as != null ? o.as : tpl(dt.getDay()); }
  function tpl(d) { if (offDay() === 5) { if (d === 5) return 0; if (d === 0) return 5; } return d; }
  /* Two views of one card (owner, 2026-11-24: "today is the day I am in from this week, but I can
     add, remove, rearrange, change times"). In the Today tab ("today"), the card shows today from
     the week, and the first change makes today's own copy (W.dates[date]: myday + work + done), so
     the week itself is never touched. In the My week tab ("week") the card edits the week. */
  var mode = "week", viewOff = 0;   // in the Today tab: 0 = today, 1 = tomorrow
  function viewDow() { return (((todayDow + viewOff) % 7) + 7) % 7; }
  function todayKey() { return iso(new Date(Date.now() + viewOff * 864e5)); }
  function curOv() { return mode === "today" && W.dates ? W.dates[todayKey()] || null : null; }
  function ensureOv() {
    if (mode !== "today") return null;
    if (!W.dates) W.dates = {};
    var k = todayKey();
    if (!W.dates[k]) {
      var copy = function (x) { var o = JSON.parse(JSON.stringify(x)); delete o.on; delete o.eve; delete o.noeve; return o; };
      W.dates[k] = { myday: W.myday.filter(function (x) { return onDay(x, viewDow()); }).map(copy),
        work: (W.days[tpl(viewDow())] || []).map(copy), done: {} };
      // keep two weeks of days
      var cut = iso(new Date(Date.now() - 120 * 864e5)); Object.keys(W.dates).forEach(function (d) { if (d < cut) delete W.dates[d]; });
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
  function canTick() { return mode === "today" ? viewOff <= 0 : weekToday(); }
  function isDone(id) { var o = curOv() || (weekToday() && W.dates ? W.dates[iso(new Date())] : null); return !!(o && o.done && o.done[id]); }

  /* ---------- storage ---------- */
  function adopt(d) {
    doc = d && typeof d === "object" && !Array.isArray(d) ? d : {};
    // a first visit saves the new week straight away, so its rows keep the same ids
    if (doc.week && doc.week.days) W = doc.week; else { W = seed(); moved = true; }
    /* (owner, 2026-12-15) a clean start from Mon 21 Dec: everything the week card saved (week, modes, ticks, job log,
       meetings, reminders, board) goes, once. The old week is kept whole in doc.weekBackup20261215 first. */
    if (!W.fresh1221) {
      if (doc.week && doc.week.days && !doc.weekBackup20261215) doc.weekBackup20261215 = JSON.parse(JSON.stringify(doc.week));
      W = seed(); W.fresh1221 = true; moved = true;
    }
    // an older week is replaced by the new one; the job log is kept, and so is the old week (prev)
    if (W.v !== WEEK_V) {
      var fresh = seed();
      if (W.jobs) fresh.jobs = W.jobs;
      if (Array.isArray(W.meetings)) fresh.meetings = W.meetings;
      if (W.weekend) fresh.weekend = W.weekend;
      if (W.modes) fresh.modes = W.modes;
      if (W.fresh1221) fresh.fresh1221 = true;
      // past days keep what happened; today and later follow the new week (prayer ticks kept)
      if (W.dates) { var tk = iso(new Date()); fresh.dates = {}; Object.keys(W.dates).forEach(function (k) {
        if (k < tk) fresh.dates[k] = W.dates[k];
        else { var dn = (W.dates[k] && W.dates[k].done) || {}, keep = {}; Object.keys(dn).forEach(function (id) { if (/^pray:/.test(id)) keep[id] = dn[id]; }); if (Object.keys(keep).length) fresh.pendDone = Object.assign(fresh.pendDone || {}, k === tk ? keep : {}); }
      }); }
      if (W.days && W.v) fresh.prev = { v: W.v, days: W.days };
      W = fresh; moved = true;
    }
    if (!Array.isArray(W.myday)) { W.myday = seed().myday; moved = true; }
    applyLbl();
    if (W.pendDone) { // today's prayer ticks carried into the new week
      var pk = iso(new Date()), pw = tpl(new Date().getDay()), cp = function (x) { var o = JSON.parse(JSON.stringify(x)); delete o.on; delete o.eve; delete o.noeve; return o; };
      W.dates = W.dates || {};
      W.dates[pk] = { myday: W.myday.filter(function (x) { return onDay(x, new Date().getDay()); }).map(cp), work: (W.days[pw] || []).map(cp), done: W.pendDone };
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
  function load(done) {
    if (LOCAL) {
      try { adopt(JSON.parse(localStorage.getItem(KEY) || "null")); } catch (e) { adopt(null); }
      return done();
    }
    fetch(API, { cache: "no-store" }).then(function (r) {
      if (r.status === 401) { host.innerHTML = '<div class="week-err"><b>🔒 ' + esc(T("Your sign-in ended, so your day could not load.", "الدخول بتاعك خلص، فاليوم ما اتحمّلش.")) + '</b><div class="week-err__acts"><button type="button" class="btn btn--sm" onclick="location.reload()">⟳ ' + esc(T("Sign in again", "ادخل تاني")) + "</button></div></div>"; return null; } // the page's own sign-in takes over
      rev = r.headers.get("X-Rev") || "";
      return r.status === 404 ? {} : r.json();
    }).then(function (d) { if (d === null) return; adopt(d); done(); })
      .catch(function () { adopt(null); rev = "offline"; status = T("Could not load your week. Changes will not be saved.", "الأسبوع ما اتحمّلش. التعديلات مش هتتحفظ."); done(); });
  }
  var saveQuiet = false;
  function bsave() { saveQuiet = true; try { save(); } finally { saveQuiet = false; } }   // the board: keep the data, skip the redraw
  function save() {
    doc.week = W;
    if (!saveQuiet) { gcSync(); if (nowHost) setTimeout(renderNow, 0); }
    if (LOCAL) { try { localStorage.setItem(KEY, JSON.stringify(doc)); status = T("Saved", "اتحفظ"); } catch (e) { status = T("Could not save in this browser.", "ما اتحفظش في المتصفح ده."); } return; }
    if (rev === "offline") return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () { put(true); }, 400);
  }
  function put(retry) {
    fetch(API, { method: "PUT", headers: { "Content-Type": "application/json", "If-Match": rev }, body: JSON.stringify(doc) })
      .then(function (r) {
        var next = r.headers.get("X-Rev");
        if (r.status === 409) {
          // the desk (or another device) saved first: keep its document, put this week on top, try once more
          return r.json().then(function (d) {
            if (next) rev = next;
            var mine = W, bk = doc.weekBackup20261215; doc = d && typeof d === "object" ? d : {}; doc.week = mine;
            if (bk && !doc.weekBackup20261215) doc.weekBackup20261215 = bk;
            if (retry) return put(false);
            throw new Error("conflict");
          });
        }
        if (!r.ok) throw new Error("save " + r.status);
        if (next) rev = next;
        note(T("Saved", "اتحفظ"));
      })
      .catch(function () { note(T("Not saved. Check the connection.", "ما اتحفظش. شوف النت.")); });
  }
  function note(t) { status = t; var el = host.querySelector(".week__status"); if (el) el.textContent = t; }

  /* ---------- drawing ---------- */
  function row(x, P) {
    var now = new Date(), hm = ("0" + now.getHours()).slice(-2) + ":" + ("0" + now.getMinutes()).slice(-2), nowM = now.getHours() * 60 + now.getMinutes();
    var isToday = sel === todayDow;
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
    var dn = canTick() && isDone(x.id);
    return '<li class="week-row has-cat' + (live ? " is-now" : "") + (past ? " is-past" : "") + (dn ? " is-done" : "") + '" data-id="' + x.id + '" style="--cat:' + CAT[cat].c + '">' +
      '<button type="button" class="week-row__grip" data-drag aria-label="' + esc(T("Drag to move", "اسحب عشان تنقل")) + '" title="' + esc(T("Drag to move", "اسحب عشان تنقل")) + '">⠿</button>' +
      (x.from ? stub(x.from, x.to, cat, "", ownIco(x)) : '<b dir="ltr" class="cat-stub" style="--cat:' + CAT[cat].c + '" data-ico="' + CAT[cat].ico + '"><span class="cat-stub__ico">' + CAT[cat].ico + "</span><strong>--:--</strong></b>") +
      '<span><b class="day-title">' + esc(x.text || T(x.en, x.ar)) + "</b>" + extra + body + "</span>" +
      (live ? '<i class="badge">' + esc(T("now", "دلوقتي")) + "</i>" : "") +
      '<span class="week-row__acts">' + t3Pick(x) + (canTick() ? '<button type="button" class="iconbtn day-tick' + (dn ? " is-on" : "") + '" data-done="' + x.id + '" aria-pressed="' + dn + '" title="' + esc(T("Done", "خلصت")) + '">' + (dn ? "✓" : "○") + "</button>" : "") + '<button type="button" class="iconbtn" data-edit aria-label="' + esc(T("Edit", "عدّل")) + '" title="' + esc(T("Edit", "عدّل")) + '">✎</button>' +
      '<button type="button" class="iconbtn" data-del aria-label="' + esc(T("Delete", "امسح")) + '" title="' + esc(T("Delete", "امسح")) + '">✕</button></span></li>';
  }

  function fixedRow(p) {
    var now = new Date(), nowM = now.getHours() * 60 + now.getMinutes(), isToday = sel === todayDow && (mode !== "today" || viewOff === 0);
    var live = isToday && nowM >= p.from && nowM < p.to, past = isToday && nowM >= p.to;
    var cls = { pray: "is-pray", meet: "is-meet", prep: "is-prep", gap: "is-gap" }[p.kind], ico = { pray: "🕌 ", meet: "🤝 ", prep: "📝 ", gap: p.cat === "rest" ? "🌿 " : "✦ " }[p.kind];
    var title = p.kind === "pray" ? T(p.en + " in the masjid" + (p.note && p.note[0] ? ": " + p.note[0] : ""), p.ar + " في المسجد" + (p.note && p.note[1] ? ": " + p.note[1] : "")) : T(p.en, p.ar);
    var cat = catOf(p);
    return '<li class="week-row has-cat ' + cls + (live ? " is-now" : "") + (past ? " is-past" : "") + '" style="--cat:' + CAT[cat].c + '">' +
      (p.kind === "gap" ? '<span class="week-row__grip day-lock" title="' + esc(T("Fills itself: any time with no block", "بيتملا لوحده: أي وقت من غير بلوك")) + '">✦</span>' :
      '<span class="week-row__grip day-lock" title="' + esc(p.kind === "pray" ? T("Prayer is fixed: it follows the iqama", "الصلاة ثابتة: ماشية مع الإقامة") : T("Set by the client meeting", "متحدد بميعاد العميل")) + '">🔒</span>') +
      stub(p.from, p.to, cat, p.kind === "prep" ? " is-soft" : "") +
      "<span>" + ico + esc(title) + (p.sub && p.sub[0] ? ' <i class="day-tag' + (p.kind === "pray" ? " day-tag--pray" : "") + '">' + esc(T(p.sub[0], p.sub[1])) + "</i>" : "") +
        (p.kind === "pray" ? ' <i class="day-tag">' + esc(T("no work", "مفيش شغل")) + "</i>" : "") + "</span>" +
      (live ? '<i class="badge">' + esc(T("now", "دلوقتي")) + "</i>" : "") +
      (p.kind === "meet" && p.link ? '<a class="btn btn--ghost btn--sm" href="' + esc(p.link) + '" target="_blank" rel="noopener">🔗 ' + esc(T("Join", "ادخل")) + "</a>" : "") +
      (canTick() && p.kind === "pray" ? '<span class="week-row__acts"><button type="button" class="iconbtn day-tick' + (isDone("pray:" + p.k) ? " is-on" : "") + '" data-done="pray:' + p.k + '" title="' + esc(T("Prayed", "صليت")) + '">' + (isDone("pray:" + p.k) ? "✓" : "○") + "</button></span>" : "") +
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
  function rowsOf(dow) {
    var o = mode === "today" && dow === viewDow() ? curOv() : null;
    if (o) return o.myday.concat(o.work);
    return W.myday.filter(function (x) { return onDay(x, dow); }).concat(W.days[tpl(dow)] || []);
  }
  // minutes per category over the 24 hours of a day: the rows, prayers and meetings on top, sleep around them
  function dayMinutes(dow) {
    var map = new Array(1440), out = {};
    var fill = function (a, b, cat, over) { for (var m = Math.max(0, a); m < Math.min(1440, b); m++) if (over || !map[m]) map[m] = cat; };
    var rows = rowsOf(dow);
    // a block with an estimate: its work first, the rest of it is buffer
    rows.forEach(function (x) {
      if (!x.from || !x.to) return;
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
    var gapCat = tpl(dow) === 0 ? "rest" : dayFocus(dow), wEnd = workEnd(dow);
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
    var d = new Date(key + "T12:00:00"), dow = d.getDay(), o = W.dates && W.dates[key];
    var rows = o ? o.myday.concat(o.work) : W.myday.filter(function (x) { return onDay(x, dow); }).concat(W.days[tpl(dow)] || []);
    var items = [];
    rows.forEach(function (x) { if (x.from && x.to && mins(x.to) > mins(x.from)) items.push({ id: x.id, cat: catOf(x), top: topOf(x), a: mins(x.from), b: mins(x.to) }); });
    prayers(dow).forEach(function (p) { items.push({ id: "pray:" + p.k, cat: "deen", top: "deen", a: p.from, b: p.to }); });
    return { items: items, done: (o && o.done) || {}, own: !!o };
  }
  function tally(pl, upto, into) {
    var t = into || {};
    pl.items.forEach(function (x) {
      var c = t[x.cat] || (t[x.cat] = { plan: 0, due: 0, done: 0 }), len = x.b - x.a;
      c.plan += len; c.due += Math.max(0, Math.min(upto, x.b) - x.a); if (pl.done[x.id]) c.done += len;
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
    if (!RG.from || !RG.to) { RG.from = iso(new Date(Date.now() - 6 * 864e5)); RG.to = today; }
    var from = RG.from < PLAN_START ? PLAN_START : RG.from, to = RG.to > today ? today : RG.to, t = {}, days = [];
    for (var d = new Date(from + "T12:00:00"); iso(d) <= to && days.length < 120; d.setDate(d.getDate() + 1)) {
      var k = iso(d), pl = planOf(k), upto = k === today ? (new Date().getHours() * 60 + new Date().getMinutes()) : 1440, one = tally(pl, upto);
      tally(pl, upto, t); // today counts only what was due by now
      var p = 0, dn = 0, du = 0; for (var c in one) { p += one[c].plan; dn += one[c].done; du += one[c].due; }
      days.push({ k: k, plan: p, due: du, done: dn, own: pl.own });
    }
    var q = function (lbl, a, b) { return '<button type="button" class="btn btn--ghost btn--sm' + (RG.from === a && RG.to === b ? " is-on" : "") + '" data-rg="' + a + "|" + b + '">' + esc(lbl) + "</button>"; };
    var now = new Date(), wd = (now.getDay() + 1) % 7; // weeks start on Saturday
    var ws = iso(new Date(Date.now() - wd * 864e5)), lws = iso(new Date(Date.now() - (wd + 7) * 864e5)), lwe = iso(new Date(Date.now() - (wd + 1) * 864e5));
    var ms = today.slice(0, 8) + "01";
    var list = days.slice().reverse().map(function (x) {
      var base = x.k === today ? x.due : x.plan, pct = base ? Math.round(x.done / base * 100) : 0, dd = new Date(x.k + "T12:00:00");
      return '<li><button type="button" class="pvr-day" data-rg-day="' + x.k + '"><span>' + esc(T(DAY[dd.getDay()].en, DAY[dd.getDay()].ar) + " " + dd.getDate() + "/" + (dd.getMonth() + 1)) + (x.k === today ? " · " + esc(T("so far", "لحد دلوقتي")) : "") + "</span>" +
        '<i class="pvr-bar"><b style="width:' + Math.min(100, pct) + '%"></b></i><em>' + hm2(x.done) + " / " + hm2(base) + " · " + pct + "%</em></button></li>";
    }).join("");
    return '<details class="pvr-box pvr-range"' + (RG.open ? " open" : "") + ' data-rg-box><summary>📈 ' + esc(T("Plan vs real: weeks or any dates", "الخطة والحقيقة: أسابيع أو أي تواريخ")) + "</summary>" +
      '<div class="pvr-range__bar">' + q(T("This week", "الأسبوع ده"), ws, today) + q(T("Last week", "الأسبوع اللي فات"), lws, lwe) + q(T("Last 7 days", "آخر 7 أيام"), iso(new Date(Date.now() - 6 * 864e5)), today) + q(T("This month", "الشهر ده"), ms, today) +
      '<label>' + esc(T("From", "من")) + ' <input type="date" data-rg-from value="' + RG.from + '"></label><label>' + esc(T("To", "لـ")) + ' <input type="date" data-rg-to value="' + RG.to + '"></label></div>' +
      (days.length ? pvrTable(t, true) + '<p class="muted pvr__note">' + esc(T(days.length + (days.length === 1 ? " day" : " days") + ". Today counts what was due by now. Tap a day to open it.", days.length + " يوم. النهارده محسوب لحد دلوقتي. دوس على أي يوم تفتحه.")) + '</p><ul class="pvr-days">' + list + "</ul>"
        : '<p class="muted">' + esc(T("Nothing to compare yet: the plan starts on 26 Nov.", "مفيش حاجة تتقارن لسه: الخطة بدأت 26 نوفمبر.")) + "</p>") + "</details>";
  }
  // clashes: a block of the day under a meeting or lesson (with its prep), or two meetings at once
  // work stops when the Isha block starts (7 PM in a Dubai winter, later in summer)
  // what counts as work for the three parts of the day: it never sits in Morning routine or Free time
  var WORK_PART = /^(office|fulljob|job|client|udacity|product|system|content|agents|biz|plan|learn)$/;
    function workEnd(dow) { var p = prayers(dow)[4]; return p ? p.to + 60 : 1200; }   // owner, 2026-12-15: work goes on one hour after Isha, then free time until sleep
  function clashes(dow) {
    var M = meetings(dow).filter(function (p) { return p.kind === "meet"; }), out = [];
    rowsOf(dow).forEach(function (x) {
      if (!x.from || !x.to) return;
      var a = mins(x.from), b = mins(x.to);
      M.forEach(function (p) { var pa = p.from - 30; if (a < p.to && b > pa) out.push({ x: x, p: p, a: a, b: b, pa: pa }); });
    });
    // the day's rules (owner, 2026-11-26): the morning routine ends before work at 7 AM; work is 7 AM – 7 PM; no work after 7 PM
    var WORKC = /^(office|job|client|udacity|product|system|content|agents|biz|plan)$/, rules = [];
    // owner, 2026-11-27: work is 7 AM until Isha, and never after it; a morning with the gym in it runs to 8:30
    var mIds = {}, mEnd = 510, wEnd = workEnd(dow); mdRows().forEach(function (x) { if (x.sec === "m") mIds[x.id] = 1; });
    rowsOf(dow).forEach(function (x) { if (mIds[x.id] && catOf(x) === "fitness") mEnd = 510; });
    rowsOf(dow).forEach(function (x) {
      if (!x.from || !x.to) return;
      var a = mins(x.from), b = mins(x.to);
      if (mIds[x.id] && b > mEnd) rules.push({ x: x, a: a, b: b, at: mEnd, morn: 1, why: T("Morning routine runs past " + ap(mEnd) + ", when work starts", "روتين الصبح داخل في وقت الشغل (بعد " + ap(mEnd) + ")") });
      else if (WORKC.test(catOf(x)) && b > wEnd) rules.push({ x: x, a: a, b: b, at: wEnd, why: T("Work later than an hour after Isha (" + ap(wEnd) + ")", "شغل بعد العشا بأكتر من ساعة (" + ap(wEnd) + ")") });
    });
    M.forEach(function (p) { if (p.to > wEnd && WORKC.test(catOf(p))) rules.push({ p: p, a: p.from, b: p.to, why: T("A meeting after Isha", "ميعاد بعد العشا") }); });
    /* owner, 2026-12-15: "in masjid times no work or anything, even client work". A block may hold a prayer whole
       (it pauses for it, and its hours already leave it out), but nothing may start or end inside one, and no meeting
       may touch one. Islamic, sleep and masjid blocks are the prayer's own. */
    var PR = prayers(dow), OWN = /^(deen|sleep|bufSleep)$/;
    rowsOf(dow).forEach(function (x) {
      if (!x.from || !x.to || OWN.test(catOf(x)) || /masjid|mosque|مسجد|جامع/i.test((x.text || "") + (x.en || "") + (x.ar || ""))) return;
      var a = mins(x.from), b = mins(x.to);
      PR.forEach(function (p) { if (a < p.to && b > p.from && !(a < p.from && b > p.to)) out.push({ x: x, p: p, a: a, b: b, pa: p.from, pray: 1 }); });
    });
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
        if (op.kind === "drop") drop1(x.id); else { x.from = hhmm(op.from); x.to = hhmm(op.to); }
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
      if (o.kind === "drop") drop1(o.id); else { x.from = hhmm(o.from); x.to = hhmm(o.to); }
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
        var due = Math.max(0, Math.min(upto, x.b) - x.a), dn = pl.done[x.id] ? x.b - x.a : 0;
        if (!due && !dn) return;
        all.due += due; all.done += dn;
        if (x.top && per[x.top]) { per[x.top].due += due; per[x.top].done += dn; }
      });
    }
    return { all: all, per: per };
  }
  /* the day's own copy for any date (the Top 3 toggle in My week ticks today's real day) */
  function ovFor(k) {
    if (!W.dates) W.dates = {};
    if (!W.dates[k]) {
      var dow = new Date(k + "T12:00:00").getDay(), copy = function (x) { var o = JSON.parse(JSON.stringify(x)); delete o.on; delete o.eve; delete o.noeve; return o; };
      W.dates[k] = { myday: W.myday.filter(function (x) { return onDay(x, dow); }).map(copy), work: (W.days[tpl(dow)] || []).map(copy), done: {} };
    }
    return W.dates[k];
  }
  function top3Panel() {
    var key = mode === "today" ? todayKey() : iso(dateOf(sel)), isT = key === iso(new Date());
    var pl = planOf(key), can = mode === "today" ? viewOff <= 0 : isT, q = quarterTally();
    var dd = new Date(key + "T12:00:00"), dname = T(DAY[dd.getDay()].en, DAY[dd.getDay()].ar) + " " + dd.getDate();
    var pc = function (a, b) { return b ? Math.min(100, Math.round(a / b * 100)) : 0; };
    var cards = TOP3.map(function (t) {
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
      '<div class="t3-grid">' + cards + "</div>" +
      (!can && mode !== "today" ? '<p class="muted t3-note">🕒 ' + esc(T("You can tick these on the day itself (today here, or any day in the Today tab).", "تقدر تعلّم عليهم في اليوم نفسه (النهارده هنا، أو أي يوم من تاب النهارده).")) + "</p>" : "") +
      '<p class="muted t3-note">' + esc(T("Turn one on and all its blocks below get ticked; tick them all below and it turns on. To put a block in a Top 3 (or take it out), edit it ✎.", "شغّل واحد وكل بلوكاته تحت تتعلّم؛ علّم عليهم كلهم تحت وهو يشتغل لوحده. عشان تحط بلوك في أهم 3 (أو تشيله)، عدّله ✎.")) + "</p></section>";
  }
  function progressPanel(groups, nowM) {
    var ov = curOv(), done = (ov && ov.done) || {}, items = [];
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
  function htNow() {
    var m = modeOf(), md = MODES.filter(function (x) { return x.k === m; })[0];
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
        if (!x.from || !x.to) return; var c = rowKey(catOf(x)); if (!c) return;
        for (var m = mins(x.from); m < mins(x.to); m++) if (!P.some(function (p) { return m >= p.from && m < p.to; })) map[m] = c;
      });
      per[n] = {}; dayTot[n] = 0;
      for (var k in map) { per[n][map[k]] = (per[n][map[k]] || 0) + 1; tot[map[k]] = (tot[map[k]] || 0) + 1; dayTot[n]++; }
    });
    var all = WK.reduce(function (a, n) { return a + dayTot[n]; }, 0), goal = HT.reduce(function (a, r) { return a + r[1]; }, 0);
    var mark = function (got, want) { return Math.abs(got - want * 60) <= 6 ? " is-ok" : " is-off"; };
    return '<section class="wkh"><h3>📅 ' + esc(T("The week in hours", "الأسبوع بالساعات")) + '</h3><div class="wkh__scroll"><table><thead><tr><th></th>' +
      WK.map(function (n) { return '<th class="' + (n === todayDow ? "is-today" : "") + '">' + esc(T(DAY[n].en, DAY[n].ar)) + "</th>"; }).join("") +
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
    try { renderDay(); }
    catch (err) {
      try { console.error("My week:", err); } catch (x) {}
      host.innerHTML = '<div class="week-err"><b>⚠️ ' + esc(T("This part could not be drawn", "الجزء ده ما اتعرضش")) + '</b><code dir="ltr">' + esc(String(err && err.message || err)) + "</code>" +
        '<div class="week-err__acts"><button type="button" class="btn btn--ghost btn--sm" data-view="0">☀️ ' + esc(T("Back to today", "ارجع للنهارده")) + "</button>" +
        (W && W.dates && W.dates[todayKey()] ? '<button type="button" class="btn btn--ghost btn--sm" data-reset-today>↺ ' + esc(T("Take this day from the week again", "رجّع اليوم ده زي الأسبوع")) + "</button>" : "") +
        '<button type="button" class="btn btn--ghost btn--sm" onclick="location.reload()">⟳ ' + esc(T("Reload", "اعمل ريفريش")) + "</button></div></div>";
    }
  }
  /* Today tab (owner, 2026-11-27): the same day squares as My week, for the week of the day on screen
     (Sat → Fri), each with its date; today's has a "Today" arrow above it. A square, the calendar and
     the ← → arrows all set the same thing (viewOff, days from today), so they never disagree. */
  var OFF_MIN = -120, OFF_MAX = 60;
  function noon(d) { var x = new Date(d); x.setHours(12, 0, 0, 0); return x; }
  function offOf(d) { return Math.round((noon(d) - noon(new Date())) / 864e5); }
  function dayTiles(vd) {
    var start = noon(vd); start.setDate(start.getDate() - ((start.getDay() + 1) % 7));
    var mon = function (d) { return d.toLocaleString(I18N_AR() ? "ar-EG" : "en", { month: "short" }); };
    return '<div class="week-days week-days--today" role="tablist" aria-label="' + esc(T("The days of this week", "أيام الأسبوع ده")) + '">' + [0, 1, 2, 3, 4, 5, 6].map(function (i) {
      var d = new Date(start); d.setDate(start.getDate() + i);
      var n = d.getDay(), off = offOf(d), x = DAY[asOf(d)], on = off === viewOff, out = off < OFF_MIN || off > OFF_MAX;
      return '<button type="button" role="tab" class="week-day' + (on ? " is-on" : "") + (off === 0 ? " is-today" : "") + (before(iso(d)) ? " is-noplan" : "") + '" data-daygo="' + off + '" aria-selected="' + on + '"' + (out ? " disabled" : "") + ">" +
        (off === 0 ? '<span class="week-day__now">' + esc(T("Today", "النهارده")) + ' <i aria-hidden="true">▼</i></span>' : "") +
        "<small>" + esc(T(DAY[n].en, DAY[n].ar)) + "</small><strong>" + d.getDate() + " <span>" + esc(mon(d)) + "</span></strong>" +
        (before(iso(d)) ? "<em>💤</em><b>" + esc(T("No plans", "مفيش خطة")) + "</b>" : iso(d) < PLAN_START ? "<em>🧭</em><b>" + esc(T("Planning only", "تخطيط بس")) + "</b>" : "<em>" + x.ico + "</em><b>" + esc(T(x.fen, x.far)) + "</b>") + "</button>";
    }).join("") + "</div>";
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
      cells += '<button type="button" class="dpk-day' + (off === 0 ? " is-today" : "") + (off === viewOff ? " is-on" : "") + (tpl(d.getDay()) === 0 ? " dpk-off" : "") + (W.dates && W.dates[k] ? " has-own" : "") +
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
    var fri = sel === 5, isToday = sel === todayDow;
    var wEndM = workEnd(sel), secOf = function (m) { return m < 420 ? "m" : m < wEndM ? "w" : "f"; };
    var groups = { m: [], w: [], f: [] };
    var free = tpl(sel) === 0;
    var shown = function (x) { return onDay(x, sel); };
    /* The three parts (owner, 2026-11-27): Morning routine and Free time never hold work. A block whose
       category is work (part-time, business, planning, job hunt, clients, learning) is always in Work,
       whatever part it was added to; the day off has no Work rows at all. */
    var isWorkRow = function (x) { return WORK_PART.test(catOf(x)); };
    var put = function (k, x) { groups[k].push({ x: x }); };
    mdRows().filter(shown).forEach(function (x) { put(isWorkRow(x) || x.sec === "w" ? "w" : x.sec === "m" ? "m" : "f", x); });
    work().forEach(function (x) {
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
    have.sort(function (a, b) { return a[0] - b[0]; });
    var cur = have.length ? have[0][0] : 0, gaps = [];
    have.forEach(function (h) { if (h[0] - cur >= 15) gaps.push({ kind: "gap", cat: free || secOf(cur) !== "w" ? "rest" : dayFocus(sel), from: cur, to: h[0] }); cur = Math.max(cur, h[1]); });
    gaps.forEach(function (gp) {
      var fr = gp.cat === "rest"; // an empty stretch outside work time is free, never business
      gp.en = fr ? "Free: rest, wife, family, an outing" : "Open time → " + CAT[gp.cat].en + ": the next task from the desk";
      gp.ar = fr ? "حر: راحة ومراتي والعيلة وخروجة" : "وقت مفتوح ← " + CAT[gp.cat].ar + ": المهمة الجاية من الـdesk";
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
    var sec = function (k, title) {
      var shut = !!SECSHUT[k], n = groups[k].filter(function (g) { return !g.p; }).length, sm = secSum(k);
      return '<h3 class="day-sec"><button type="button" class="day-sec__btn" data-sec-fold="' + k + '" aria-expanded="' + !shut + '"><em aria-hidden="true">' + (shut ? "▸" : "▾") + "</em> " + esc(title + sm.range) +
        (shut ? ' <small>· ' + n + " " + esc(T("blocks", "بلوك")) + "</small>" : "") + "</button></h3>" + sm.html +
        '<div class="day-sec__body"' + (shut ? " hidden" : "") + '><ol class="week-list" data-sec="' + k + '">' + groups[k].map(function (g) { return g.p ? fixedRow(g.p) : row(g.x, P); }).join("") + "</ol>" +
        '<div class="week__foot"><button type="button" class="btn btn--ghost btn--sm" data-add="' + k + '">+ ' + esc(T("Add a time", "ضيف وقت")) + "</button>" +
        (k === "w" ? '<button type="button" class="btn btn--ghost btn--sm" data-meet>🤝 ' + esc(T("Client meeting", "ميعاد عميل")) + "</button>" : "") + "</div></div>";
    };
    var tday = mode === "today", ov = curOv();
    var doneN = ov && ov.done ? Object.keys(ov.done).length : 0;
    var vd = new Date(Date.now() + viewOff * 864e5);
    var fd0 = new Date(PLAN_START + "T12:00:00"), firstDay = { en: DAY[fd0.getDay()].en, ar: DAY[fd0.getDay()].ar, d: fd0.getDate() + " " + fd0.toLocaleString(I18N_AR() ? "ar-EG" : "en", { month: "short" }) };
    var dayName = viewOff > 1 && viewOff === planOff() ? "🌙 " + T("Tomorrow · first day of the plan", "بكرة · أول يوم في الخطة") : viewOff === 0 ? "☀️ " + T("Today", "النهارده") : viewOff === 1 ? "🌙 " + T("Tomorrow", "بكرة") : viewOff === -1 ? "⏪ " + T("Yesterday", "امبارح") : (viewOff < 0 ? "📜 " : "📅 ") + T(DAY[sel].en, DAY[sel].ar);
    var asD = asOf(vd), asTag = iso(vd) < PLAN_START && !before(iso(vd)) ? ' <b class="day-as">🧭 ' + esc(T("Planning only · the full plan starts Mon 7 Dec", "تخطيط بس · الخطة كلها تبدأ الاتنين 7 ديسمبر")) + "</b>" : asD !== tpl(vd.getDay()) ? ' <b class="day-as">' + DAY[asD].ico + " " + esc(T("runs as " + DAY[asD].en + " (" + DAY[asD].fen + ")", "زي يوم " + DAY[asD].ar + " (" + DAY[asD].far + ")")) + "</b>" : "";
    var headToday = '<div class="card__head week__head"><h2>' + esc(dayName) + asTag + ' <small class="muted">' + esc((Math.abs(viewOff) > 1 ? "" : T(DAY[sel].en, DAY[sel].ar) + " ") + vd.getDate() + " " + vd.toLocaleString(I18N_AR() ? "ar-EG" : "en", { month: "short" })) + '</small></h2><span class="muted week__status">' + esc(status) + "</span></div>" +
      '<div class="day-nav2"><button type="button" class="iconbtn" data-dayjump="-1" aria-label="' + esc(T("Previous day", "اليوم اللي قبله")) + '">' + (I18N_AR() ? "→" : "←") + '</button>' +
      '<span class="dpk-wrap"><button type="button" class="dpk-btn' + (CALP.open ? " is-on" : "") + '" data-cal-toggle aria-expanded="' + CALP.open + '" aria-label="' + esc(T("Open any day", "افتح أي يوم")) + '">📅 ' +
        esc(T(DAY[sel].en, DAY[sel].ar) + " " + vd.getDate() + " " + vd.toLocaleString(I18N_AR() ? "ar-EG" : "en", { month: "short" }) + " " + vd.getFullYear()) + ' <i aria-hidden="true">▾</i></button>' + (CALP.open ? calPop(vd) : "") + "</span>" +
      '<button type="button" class="iconbtn" data-dayjump="1" aria-label="' + esc(T("Next day", "اليوم اللي بعده")) + '">' + (I18N_AR() ? "←" : "→") + '</button>' +
      '<div class="tp__tabs day-view" role="tablist"><button type="button" data-view="0" class="' + (viewOff === 0 ? "is-on" : "") + '" aria-selected="' + (viewOff === 0) + '">☀️ ' + esc(T("Today", "النهارده")) + '</button><button type="button" data-view="1" class="' + (viewOff === planOff() ? "is-on" : "") + '" aria-selected="' + (viewOff === planOff()) + '">🌙 ' + esc(planOff() > 1 ? T("Tomorrow (" + firstDay.en + " " + firstDay.d + "): plan it", "بكرة (" + firstDay.ar + " " + firstDay.d + "): خطّطله") : T("Tomorrow: plan it", "بكرة: خطّطله")) + "</button></div></div>" +
      dayTiles(vd) +
      (viewOff ? "" : alertBar()) + (viewOff < 0 ? "" : gcBar()) +
      '<div class="today-bar"><span>' + esc(viewOff < 0
        ? (ov ? T("✎ This day had its own changes · ✓ " + doneN + " done", "✎ اليوم ده كان متعدّل · ✓ " + doneN + " خلص") : T("This day as it was in My week (nothing ticked)", "اليوم ده زي ما كان في أسبوعي (مفيش حاجة متعلّم عليها)"))
        : viewOff > 1 ? (ov ? T("✎ This day is planned, the week is as it was", "✎ اليوم ده متخطط، والأسبوع زي ما هو") : T("From My week. Change anything: it changes this day only", "من أسبوعي. عدّل أي حاجة: بتتغير اليوم ده بس"))
        : viewOff
        ? (ov ? T("✎ Tomorrow is planned, the week is as it was", "✎ بكرة متخطط، والأسبوع زي ما هو") : T("Tomorrow from My week. Change anything: it changes tomorrow only", "بكرة من أسبوعي. عدّل أي حاجة: بتتغير بكرة بس"))
        : (ov ? T("✎ Changed for today only, the week is as it was", "✎ متعدّل للنهارده بس، والأسبوع زي ما هو") : T("From My week. Change anything: it changes today only", "من أسبوعي. عدّل أي حاجة: بتتغير النهارده بس"))) + (doneN && viewOff === 0 ? " · ✓ " + doneN : "") + "</span>" +
      (ov ? '<button type="button" class="btn btn--ghost btn--sm" data-reset-today>↺ ' + esc(T("Back to the week", "رجّعه زي الأسبوع")) + "</button>" : "") +
      '<button type="button" class="btn btn--ghost btn--sm" data-to-week>🗓️ ' + esc(T("Edit the week", "عدّل الأسبوع")) + "</button></div>";
    // before the plan's first day (Mon 7 Dec; Sat 5 Dec is planning only): Today says so; Tomorrow on Wednesday shows Thursday
    if (tday && before(todayKey())) {
      var startD = new Date(PLAN_START + "T12:00:00");
      // a day with no plan: a small sleeping moon, and the way to the first day
      // no plan yet, but client meetings and accepted Google events still happen that day (owner, 2026-12-02)
      var waitMeet = meetings(sel).filter(function (p) { return p.kind === "meet"; }).sort(function (x, y) { return x.from - y.from; });
      var meetList = waitMeet.length ? '<div class="plan-meets"><b>' + esc(T("Still on this day", "عندك برضه اليوم ده")) + "</b>" + waitMeet.map(function (p) {
        return '<div class="plan-meets__row"><span class="plan-meets__t" dir="ltr">' + esc(ap(p.from)) + "</span><span><b>" + esc(T(p.en, p.ar)) + "</b><small>" + esc(T(p.sub[0], p.sub[1])) + "</small></span>" +
          (p.link ? '<a class="btn btn--primary btn--sm" href="' + esc(p.link) + '" target="_blank" rel="noopener">' + esc(T("Join", "ادخل")) + "</a>" : "") + "</div>";
      }).join("") + "</div>" : "";
      host.innerHTML = headToday + meetList + '<div class="plan-wait"><div class="nop" aria-hidden="true"><i class="nop__star nop__star--1">✦</i><i class="nop__star nop__star--2">✦</i><i class="nop__star nop__star--3">✧</i>' +
        '<div class="nop__moon"><span class="nop__eye nop__eye--l"></span><span class="nop__eye nop__eye--r"></span><span class="nop__mouth"></span><span class="nop__cheek nop__cheek--l"></span><span class="nop__cheek nop__cheek--r"></span></div>' +
        '<b class="nop__z nop__z--1">z</b><b class="nop__z nop__z--2">z</b><b class="nop__z nop__z--3">Z</b><div class="nop__cloud"></div></div>' +
        "<b>" + esc(viewOff === 0 ? T("No plans today", "مفيش خطة النهارده") : T("No plans this day", "مفيش خطة اليوم ده")) + "</b><span>" +
        esc(T("Rest easy. Your plan starts on " + firstDay.en + " " + firstDay.d + ".", "ارتاح. خطتك بتبدأ " + firstDay.ar + " " + firstDay.d + ".")) + "</span>" +
        '<button type="button" class="btn btn--primary btn--sm" data-view="1">🌙 ' + esc(T("Plan " + firstDay.en + " now", "خطّط " + firstDay.ar + " دلوقتي")) + "</button></div>";
      return;
    }
    host.innerHTML = (tday ? headToday :
      '<div class="card__head week__head"><h2>🗓️ ' + esc(T("My week", "أسبوعي")) + '</h2><span class="muted week__status">' + esc(status) + "</span></div>" +
      modeSwitch() + weekendSwitch() + hoursTable()) +
      jobsCard() +
      // (owner, 2026-12-07) the job-hunt numbers line is gone: the 72 h week has no job-hunt block
      (tday ? "" : '<p class="week__kicker">' + esc(T("Click a day to see its whole schedule", "دوس على أي يوم تشوف جدوله كله")) + "</p>" +
      '<div class="week-days" role="tablist">' + WK.map(function (n) {
        var x = { en: DAY[n].en, ar: DAY[n].ar, ico: DAY[tpl(n)].ico, fen: DAY[tpl(n)].fen, far: DAY[tpl(n)].far };
        return '<button type="button" role="tab" class="week-day' + (n === sel ? " is-on" : "") + (n === todayDow ? " is-today" : "") + (tpl(n) !== 0 ? " is-movable" : "") + '" data-day="' + n + '" aria-selected="' + (n === sel) + '">' +
          "<small>" + esc(T(x.en, x.ar)) + "</small><em>" + x.ico + "</em><b>" + esc(T(x.fen, x.far)) + "</b></button>";
      }).join("") + "</div>") +
      '<p class="week__for"><b>' + esc(T(d.en, d.ar)) + " " + dateOf(sel).getDate() + ":</b> " + esc(T(d.len, d.lar)) +
        (nextP ? ' · <b>🕌 ' + esc(T(nextP.en + " iqama " + ap(nextP.iq), "إقامة " + nextP.ar + " " + ap(nextP.iq))) + "</b>" : "") +
        " · " + gymNote() + " · 😴 " + esc(T("sleep ", "نوم ") + howLong(0, sleep)) + "</p>" + (tday && viewOff >= 0 ? clashBar() : tday ? "" : clashBar()) + (tday ? top3Panel() + (viewOff > 0 ? "" : progressPanel(groups, viewOff < 0 ? 1440 : nowM) + realPanel(nowM)) : top3Panel() + timePanel()) + strip +
      sec("m", T(SEC.m.en, SEC.m.ar)) +
      sec("w", free ? T("🌿 " + DAY[sel].en + ": free day, no office, no business", "🌿 " + DAY[sel].ar + ": يوم حر، مفيش مكتب ولا بيزنس") : T(SEC.w.en, SEC.w.ar) + officeSplit()) +
      sec("f", T(SEC.f.en, SEC.f.ar)) +
      // in Today the plan comes first, then live progress, then the analytics
      (tday ? timePanel() : "") + rangePanel() +
      '<p class="muted day-note">' + esc(T("Prayers: " + (got.place.name || "Dubai") + (got.src === "device" ? ", worked out on this device" : ", times from AlAdhan") + ". Each prayer is 30 min at most, from about 10 min before the iqama, on quarter hours (Jumu'ah is longer, for the khutba); change your mosque's wait on the Time page. Client meetings come from Clients by themselves, each with 30 min of prep before. Morning and evening are the same every day; the work part is this day's own. Every block = the work + 25% buffer (the bar under it). 🍅 = 25 min focus, 5 min break; the clock stops for prayer and meetings. Drag ⠿ to reorder.",
        "الصلاة: " + (got.place.name || "دبي") + (got.src === "device" ? "، محسوبة على الجهاز" : "، المواعيد من AlAdhan") + ". كل صلاة 30 دقيقة بالكتير، من قبل الإقامة بحوالي 10 دقايق، على أرباع الساعة (الجمعة أطول عشان الخطبة)؛ غيّر انتظار مسجدك من صفحة Time. مواعيد العملاء بتيجي من Clients لوحدها، وقبل كل واحد نص ساعة تحضير. الصبح والليل نفسهم كل يوم؛ جزء الشغل خاص باليوم ده. كل بلوك = الشغل + 25% وقت احتياطي (الشريط اللي تحته). 🍅 = 25 دقيقة تركيز و5 بريك؛ العداد بيقف للصلاة والمواعيد. اسحب ⠿ عشان ترتّب.")) + "</p>" +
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
  function checkAlert() {
    if (!AL.on || !W) return;
    var now = new Date(), nowM = now.getHours() * 60 + now.getMinutes(), day = ymd(now);
    prayers(todayDow).forEach(function (p) {
      var at = p.at - (+AL.before || 0), key = day + p.k;
      // the adhan itself, when its time comes
      if (AL.adhan !== "off" && nowM >= p.at && nowM < p.at + 2 && !alFired[key + "A"]) {
        alFired[key + "A"] = 1; playAdhan(true);
        var am = T(p.en + " adhan now · iqama " + ap(p.iq), "أذان " + p.ar + " دلوقتي · الإقامة " + ap(p.iq));
        try { if (window.Notification && Notification.permission === "granted") new Notification("🕌 " + T(p.en, p.ar), { body: am, tag: key + "A" }); } catch (e) {}
        note("🕌 " + am); return;
      }
      if ((+AL.before || 0) > 0 && nowM >= at && nowM < at + 2 && !alFired[key]) {
        alFired[key] = 1; playAlert();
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
    open: function (date) {
      var tt = document.querySelector('#tabbar [data-tab="today"]'); if (tt) tt.click();
      setTimeout(function () { viewOff = Math.max(OFF_MIN, Math.min(OFF_MAX, offOf(new Date(date + "T12:00:00")))); editing = null; render(); host.scrollIntoView({ behavior: "smooth", block: "start" }); }, 60);
    },
    life: function (date) {
      if (!W) return null;
      if (date < PLAN_START) return { none: true };
      var dow = new Date(date + "T12:00:00").getDay(), rows = rowsOf(dow);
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
  window.MyWeek.today = function (date) {
    if (!W) return null;
    if (before(date)) return [];
    var dow = new Date(date + "T12:00:00").getDay(), own = W.dates && W.dates[date];
    return (own ? own.myday.concat(own.work) : rowsOf(dow)).filter(function (x) { return x.from && x.to && !/^📿 Morning azkar/.test(x.en || ""); }).map(function (x) {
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
  host.addEventListener("click", function (e) {
    var t = e.target, b;
    if ((b = t.closest("[data-top3]"))) {
      var tk = b.getAttribute("data-top3"), k3 = b.getAttribute("data-top3-key") || todayKey(), pl3 = planOf(k3), ids = pl3.items.filter(function (x) { return x.top === tk; }).map(function (x) { return x.id; });
      var ov3 = mode === "today" ? ensureOv() : ovFor(k3); if (!ov3.done) ov3.done = {};
      var allOn = ids.length && ids.every(function (id) { return ov3.done[id]; }), nw3 = new Date(), at = nw3.getHours() * 60 + nw3.getMinutes() || 1;
      ids.forEach(function (id) { if (allOn) delete ov3.done[id]; else if (!ov3.done[id]) ov3.done[id] = at; });
      save(); return render();
    }
    if ((b = t.closest("[data-done]"))) { var ov = mode === "today" ? ensureOv() : ovFor(iso(new Date())); if (!ov.done) ov.done = {}; var did = b.getAttribute("data-done"); if (ov.done[did]) delete ov.done[did]; else { var nw = new Date(); ov.done[did] = nw.getHours() * 60 + nw.getMinutes() || 1; } save(); return render(); }
    if (t.closest("[data-gc-now]")) { gcSync(); gcEvents(); return; }
    if (t.closest("[data-clash-auto]")) { afOpen(); return; }
    if ((b = t.closest("[data-clash]"))) {
      ensureOv(); var cx = find(b.getAttribute("data-cid")); if (!cx) return;
      var how = b.getAttribute("data-clash"), ca = mins(cx.from), cb = mins(cx.to), pa = +b.getAttribute("data-pa"), pb = +b.getAttribute("data-pb");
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
      var cy = CALP.ym || iso(new Date(Date.now() + viewOff * 864e5)).slice(0, 7), cd = new Date(+cy.slice(0, 4), +cy.slice(5, 7) - 1 + +b.getAttribute("data-cal-nav"), 1, 12);
      CALP.ym = iso(cd).slice(0, 7); return render();
    }
    if ((b = t.closest("[data-daygo]"))) { viewOff = Math.max(OFF_MIN, Math.min(OFF_MAX, +b.getAttribute("data-daygo"))); CALP.open = false; CALP.ym = ""; editing = null; return render(); }
    if (CALP.open && !t.closest(".dpk-pop")) { CALP.open = false; CALP.ym = ""; render(); }
    if ((b = t.closest("[data-dayjump]"))) { viewOff = Math.max(-120, Math.min(60, viewOff + +b.getAttribute("data-dayjump"))); editing = null; return render(); }
    if (t.closest("[data-reset-today]")) { if (!window.confirm(T("Undo this day's changes and take it from the week again?", "ترجع اليوم ده زي الأسبوع وتلغي تعديلاته؟"))) return; if (todayKey() === "2026-12-05") W.x1205off = 1; delete W.dates[todayKey()]; save(); return render(); }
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
    if (t.closest("[data-meet]")) {
      var who = window.prompt(T("Client name?", "اسم العميل؟")); if (!who || !who.trim()) return;
      var at = window.prompt(T("Start time? (like 2:30 PM or 14:30)", "الساعة كام؟ (زي 2:30 م أو 14:30)"), "14:00"), tm = parseTime(at); if (tm == null) return;
      var du = Math.round(+window.prompt(T("How many minutes?", "كام دقيقة؟"), "60")) || 60;
      du = Math.max(15, Math.min(480, du));
      // never in prayer time (owner, 2026-12-15): offer the first start after the prayer instead
      var PRm = prayers(sel), hit = function (st) { return PRm.filter(function (p) { return st < p.to && st + du > p.from; })[0]; }, hp = hit(tm);
      if (hp) {
        var nx = tm, guard = 0; while (hit(nx) && guard++ < 20) nx = Math.ceil(hit(nx).to / 5) * 5;
        if (!window.confirm(T(ap(tm) + " for " + du + " min is in " + hp.en + " prayer time (" + ap(hp.from) + "–" + ap(hp.to) + "). Nothing goes in prayer time.\n\nStart it at " + ap(nx) + " instead?",
          ap(tm) + " لمدة " + du + " دقيقة في وقت صلاة " + hp.ar + " (" + ap(hp.from) + "–" + ap(hp.to) + "). مفيش حاجة في وقت الصلاة.\n\nتخليه يبدأ " + ap(nx) + "؟"))) return;
        tm = nx;
      }
      if (!W.meetings) W.meetings = [];
      W.meetings.push({ id: uid(), date: iso(dateOf(sel)), from: hhmm(tm), dur: du, client: who.trim().slice(0, 60) });
      save(); return render();
    }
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
    var f = e.target.closest(".week-form"); if (!f) return;
    e.preventDefault(); ensureOv();
    var x = find(f.closest(".week-row").getAttribute("data-id"));
    if (!x) return;
    var text = f.elements.text.value.trim();
    if (!text) { f.elements.text.focus(); return; }
    x.from = f.elements.from.value; x.to = f.elements.to.value;
    if (f.elements.pomo.checked) x.pomo = 1; else delete x.pomo;
    var pick = f.elements.cat && f.elements.cat.value; delete x.cat; if (pick && pick !== catOf(x)) x.cat = pick;
    var tp = f.elements.top ? f.elements.top.value : "auto"; delete x.top; if (tp !== "auto") x.top = tp;
    if (text !== T(x.en, x.ar)) x.text = text;
    editing = null; save(); render();
  });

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
     One screen while working: the next prayer, what to do right now and the next 2 hours (from
     Today, with its own changes), money in one tap (adds straight to Floosy, no need to open it)
     with what is left to spend today, a quick client meeting, and sticky notes. */
  var nowHost = document.getElementById("nowCard");
  var FIN = { S: null, rev: "", err: "", RL: null, last: null }, CLIENTS = null, noteDrag = null, noteTimer = null;
  var NOTE_COLORS = ["#FFE58F", "#FFB3C7", "#B8F2C9", "#B3D4FF", "#FFC78F", "#D9C2FF"];
  function finLoad() {
    if (LOCAL || !nowHost) return;
    Promise.all([
      FIN.RL ? Promise.resolve(FIN.RL) : import("/finance/rules.js").then(function (m) { FIN.RL = m; return m; }),
      fetch("/api/ideas?finance=data", { cache: "no-store" }).then(function (r) { FIN.rev = r.headers.get("X-Rev") || ""; return r.ok ? r.json() : null; })
    ]).then(function (x) { FIN.S = x[1]; FIN.err = x[1] ? "" : T("Floosy has no data yet", "مفيش داتا في فلوسي لسه"); renderNow(); })
      .catch(function () { FIN.err = T("Could not read Floosy", "ما قدرتش أقرا فلوسي"); renderNow(); });
  }
  // Floosy's own daily rule: (this cycle's Essentials budget − spent before today) ÷ days left in the cycle.
  // Spend more today and every coming day's number drops by itself.
  function money() {
    var S = FIN.S, RL = FIN.RL; if (!S || !RL || !Array.isArray(S.tx)) return null;
    try {
      var rate = function (c) { return (S.rates && S.rates[c] != null) ? S.rates[c] : 1; };
      var aed = function (x) { return x.amount * (x.rate || rate(x.cur || "AED")); };
      var today = iso(new Date()), pd = RL.paydayOf(S), k = RL.periodOf(today, pd), first = RL.periodOf(RL.sinceOf(S), pd);
      var f = k < first ? 0 : RL.cycleInfo(S, k).f, R = RL.replay(S, rate);
      var end = new Date(+k.slice(0, 4), +k.slice(5, 7), pd), D = new Date(today + "T00:00:00");
      var daysLeft = Math.max(1, Math.round((end - D) / 864e5));
      var ess = S.tx.filter(function (x) { return x.type === "expense" && x.bucket === "essentials"; });
      var before = ess.filter(function (x) { return RL.periodOf(x.date, pd) === k && x.date < today; }).reduce(function (n, x) { return n + aed(x); }, 0);
      var spent = ess.filter(function (x) { return x.date === today; }).reduce(function (n, x) { return n + aed(x); }, 0);
      var pool = R.E * f - before, max = Math.max(0, pool / daysLeft), left = max - spent;
      var tomorrow = daysLeft > 1 ? Math.max(0, (pool - spent) / (daysLeft - 1)) : 0;
      var income = S.tx.filter(function (x) { return x.type === "income" && x.date === today; }).reduce(function (n, x) { return n + aed(x); }, 0);
      return { max: max, spent: spent, left: left, tomorrow: tomorrow, daysLeft: daysLeft, income: income, rate: rate };
    } catch (e) { return null; }
  }
  function finAdd(type, amount, cur, note, bucket) {
    var S = FIN.S; if (!S) return;
    var rate = function (c) { return (S.rates && S.rates[c] != null) ? S.rates[c] : 1; };
    var tx = { id: Math.random().toString(36).slice(2, 10), date: iso(new Date()), amount: amount, cur: cur, rate: rate(cur), note: note || "" };
    if (type === "expense") { tx.type = "expense"; tx.bucket = bucket || "essentials"; }
    else {
      tx.type = "income"; tx.kind = "side"; tx.cat = note || T("Side income", "دخل جانبي"); tx.sub = ""; tx.done = {}; tx.sad = +S.sadaqa || 0;
      tx.Efix = (S.essentials || []).filter(function (e) { return (e.cur || "AED") === cur && !(FIN.RL && FIN.RL.isDynamic(e)); }).reduce(function (n, e) { return n + (+e.amount || 0); }, 0);
    }
    var put = function (retry) {
      S.tx.push(tx);
      return fetch("/api/ideas?finance=data", { method: "PUT", headers: { "Content-Type": "application/json", "If-Match": FIN.rev }, body: JSON.stringify(S) }).then(function (r) {
        if (r.status === 409) return r.json().then(function (d) { FIN.rev = r.headers.get("X-Rev") || FIN.rev; FIN.S = S = d; if (retry) return put(false); throw new Error("conflict"); });
        if (!r.ok) { S.tx.pop(); throw new Error("save " + r.status); }
        FIN.rev = r.headers.get("X-Rev") || FIN.rev; FIN.last = tx.id;
      });
    };
    put(true).then(function () { note(type === "expense" ? T("Expense added to Floosy ✓", "المصروف اتضاف لفلوسي ✓") : T("Income added to Floosy ✓", "الدخل اتضاف لفلوسي ✓")); renderNow(); })
      .catch(function () { window.alert(T("Not saved in Floosy. Check the connection.", "ما اتحفظش في فلوسي. شوف النت.")); renderNow(); });
  }
  function finUndo() {
    var S = FIN.S, id = FIN.last; if (!S || !id) return;
    var keep = S.tx; S.tx = S.tx.filter(function (x) { return x.id !== id; });
    fetch("/api/ideas?finance=data", { method: "PUT", headers: { "Content-Type": "application/json", "If-Match": FIN.rev }, body: JSON.stringify(S) }).then(function (r) {
      if (!r.ok) { S.tx = keep; throw new Error("x"); } FIN.rev = r.headers.get("X-Rev") || FIN.rev; FIN.last = null; note(T("Undone", "اتلغى")); renderNow();
    }).catch(function () { finLoad(); });
  }
  function clientsLoad() {
    if (LOCAL || CLIENTS) return;
    fetch("/api/clients", { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) { CLIENTS = d && Array.isArray(d.clients) ? d.clients.map(function (c) { return { id: c.id, name: c.name }; }) : []; renderNow(); }).catch(function () {});
  }
  // what is on now and in the next 2 hours, from Today (with today's own changes), prayers and meetings
  function nowItems() {
    var dow = todayDow, o = W.dates && W.dates[iso(new Date())], rows = o ? o.myday.concat(o.work) : W.myday.filter(function (x) { return onDay(x, dow); }).concat(W.days[tpl(dow)] || []);
    if (before(iso(new Date()))) rows = [];   // before the plan starts: only prayers and meetings
    var list = rows.filter(function (x) { return x.from && x.to; }).map(function (x) { return { from: mins(x.from), to: mins(x.to), title: x.text || T(x.en, x.ar), cat: catOf(x), items: x.items, id: x.id }; });
    prayers(dow).forEach(function (p) { list.push({ from: p.from, to: p.to, title: "🕌 " + T(p.en, p.ar) + " · " + T("iqama ", "الإقامة ") + ap(p.iq), cat: "deen", pray: p }); });
    meetings(dow).forEach(function (m) { list.push({ from: m.from, to: m.to, title: (m.kind === "prep" ? "📝 " : "🤝 ") + T(m.en, m.ar), cat: catOf(m) }); });
    list.sort(function (a, b) { return a.from - b.from; });
    return list;
  }
  /* Drawn art for the Now cards: a masjid under the sky of the hour, and a coin stack with a note */
  function masjidArt(phase) {
    var stars = phase === "night" || phase === "dusk" ? [[18, 14], [44, 26], [70, 10], [128, 18], [150, 34], [104, 30], [30, 40]].map(function (s, i) { return '<circle cx="' + s[0] + '" cy="' + s[1] + '" r="' + (i % 3 ? 0.9 : 1.4) + '" class="ms__star" style="animation-delay:' + (i * 0.4) + 's"/>'; }).join("") : "";
    var orb = phase === "night" ? '<circle cx="140" cy="22" r="9" fill="#F4EDE0"/><circle cx="144" cy="19" r="8" fill="url(#msSky)"/>' : phase === "dusk" || phase === "dawn" ? '<circle cx="' + (phase === "dawn" ? 22 : 140) + '" cy="78" r="14" fill="url(#msSun)" opacity=".95"/>' : '<circle cx="' + (phase === "gold" ? 130 : 84) + '" cy="' + (phase === "gold" ? 34 : 18) + '" r="10" fill="url(#msSun)"/>';
    return '<svg class="ms ms--' + phase + '" viewBox="0 0 170 100" aria-hidden="true"><defs>' +
      '<linearGradient id="msSky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="ms__s1"/><stop offset="1" class="ms__s2"/></linearGradient>' +
      '<radialGradient id="msSun"><stop offset="0" stop-color="#FFF3C4"/><stop offset=".6" stop-color="#F9B233"/><stop offset="1" stop-color="#F9B233" stop-opacity="0"/></radialGradient>' +
      '<linearGradient id="msWall" x1="0" x2="1"><stop offset="0" stop-color="#FFFDF7"/><stop offset=".6" stop-color="#EFE6D3"/><stop offset="1" stop-color="#CDBF9F"/></linearGradient>' +
      '<radialGradient id="msDome" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#FFE9A8"/><stop offset=".45" stop-color="#E2A93B"/><stop offset="1" stop-color="#8A5A12"/></radialGradient>' +
      '<radialGradient id="msDome2" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#9FE3CB"/><stop offset=".5" stop-color="#2F9C7A"/><stop offset="1" stop-color="#155744"/></radialGradient>' +
      '<linearGradient id="msGround" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d9c9a3"/><stop offset="1" stop-color="#a99566"/></linearGradient></defs>' +
      '<rect width="170" height="100" fill="url(#msSky)"/>' + stars + orb +
      '<path d="M0 86 Q85 78 170 86 V100 H0Z" fill="url(#msGround)"/>' +
      '<ellipse cx="85" cy="90" rx="62" ry="5" fill="#000" opacity=".22"/>' +
      // minarets
      [30, 140].map(function (x) { return '<g><rect x="' + (x - 5) + '" y="30" width="10" height="58" fill="url(#msWall)"/><rect x="' + (x - 7) + '" y="44" width="14" height="3" rx="1" fill="#CDBF9F"/><rect x="' + (x - 7) + '" y="62" width="14" height="3" rx="1" fill="#CDBF9F"/><path d="M' + (x - 6) + ' 30 Q' + x + ' 14 ' + (x + 6) + ' 30Z" fill="url(#msDome2)"/><line x1="' + x + '" y1="10" x2="' + x + '" y2="17" stroke="#E2A93B" stroke-width="1.2"/><rect x="' + (x - 1.5) + '" y="36" width="3" height="5" rx="1.5" class="ms__win"/></g>'; }).join("") +
      // body, side domes, main dome
      '<rect x="44" y="56" width="82" height="32" rx="2" fill="url(#msWall)"/>' +
      '<path d="M48 56 Q58 40 68 56Z" fill="url(#msDome2)"/><path d="M102 56 Q112 40 122 56Z" fill="url(#msDome2)"/>' +
      '<rect x="60" y="48" width="50" height="10" fill="url(#msWall)"/>' +
      '<path d="M58 49 C58 26 74 18 85 10 C96 18 112 26 112 49Z" fill="url(#msDome)"/>' +
      '<path d="M66 44 C66 30 76 22 83 16" stroke="#FFF6D8" stroke-width="2" fill="none" opacity=".7" stroke-linecap="round"/>' +
      '<path d="M85 2 a4 4 0 1 0 3 7 a3.2 3.2 0 1 1 -3 -7z" fill="#E2A93B"/><line x1="85" y1="9" x2="85" y2="12" stroke="#E2A93B" stroke-width="1.2"/>' +
      // door and windows (lit at night)
      '<path d="M78 88 V74 Q85 64 92 74 V88Z" fill="#6B4A1E"/>' +
      [54, 66, 104, 116].map(function (x) { return '<path d="M' + (x - 3) + ' 80 V70 Q' + x + ' 65 ' + (x + 3) + ' 70 V80Z" class="ms__win"/>'; }).join("") + "</svg>";
  }
  function moneyArt(neg) {
    var coin = function (y, i) { return '<g transform="translate(0 ' + y + ')"><ellipse cx="38" cy="6" rx="26" ry="8" fill="#8A5A12"/><rect x="12" y="0" width="52" height="6" fill="url(#mnEdge)"/><ellipse cx="38" cy="0" rx="26" ry="8" fill="url(#mnFace)"/>' + (i === 0 ? '<ellipse cx="38" cy="0" rx="17" ry="5" fill="none" stroke="#FFF1B8" stroke-width="1.2" opacity=".8"/><text x="38" y="2.6" text-anchor="middle" font-size="7.5" font-weight="800" fill="#8A5A12">Đ</text>' : "") + "</g>"; };
    return '<svg class="mn' + (neg ? " is-neg" : "") + '" viewBox="0 0 110 90" aria-hidden="true"><defs>' +
      '<linearGradient id="mnEdge" x1="0" x2="1"><stop offset="0" stop-color="#B07A1C"/><stop offset=".4" stop-color="#F6CF62"/><stop offset="1" stop-color="#9A6614"/></linearGradient>' +
      '<radialGradient id="mnFace" cx=".35" cy=".3" r=".9"><stop offset="0" stop-color="#FFF4C2"/><stop offset=".5" stop-color="#F4C24A"/><stop offset="1" stop-color="#C08A22"/></radialGradient>' +
      '<linearGradient id="mnNote" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#9BE3C2"/><stop offset="1" stop-color="#2F9C7A"/></linearGradient></defs>' +
      '<ellipse cx="55" cy="84" rx="44" ry="5" fill="#000" opacity=".2"/>' +
      '<g class="mn__note" transform="translate(44 18) rotate(-14)"><rect width="58" height="32" rx="4" fill="url(#mnNote)" stroke="#1d6f56" stroke-width="1"/><rect x="5" y="5" width="48" height="22" rx="3" fill="none" stroke="#E9FFF4" stroke-width="1" opacity=".7"/><circle cx="29" cy="16" r="7" fill="#E9FFF4" opacity=".85"/><text x="29" y="19.5" text-anchor="middle" font-size="9" font-weight="800" fill="#1d6f56">Đ</text></g>' +
      '<g transform="translate(0 30)">' + [42, 34, 26, 18, 10].map(function (y, i) { return coin(y, 4 - i === 0 ? 0 : 1); }).join("") + "</g>" +
      '<g class="mn__coin" transform="translate(64 2)"><ellipse cx="14" cy="14" rx="12" ry="12" fill="url(#mnEdge)"/><ellipse cx="13" cy="13" rx="10.5" ry="10.5" fill="url(#mnFace)"/><text x="13" y="16.5" text-anchor="middle" font-size="10" font-weight="800" fill="#8A5A12">Đ</text></g></svg>';
  }
  /* Reminders: "remind me in X". Kept with the week (so every open device rings), checked every second. */
  function rems() { if (!Array.isArray(W.reminders)) W.reminders = []; return W.reminders; }
  function leftTxt(ms) { var s0 = Math.max(0, Math.round(ms / 1000)), h = Math.floor(s0 / 3600), mm = Math.floor(s0 % 3600 / 60), ss = s0 % 60; return (h ? h + ":" + ("0" + mm).slice(-2) : mm) + ":" + ("0" + ss).slice(-2); }
  function remHtml() {
    var list = rems().slice().sort(function (a, b) { return a.at - b.at; });
    var q = [[5, "5 min", "٥ د"], [15, "15 min", "١٥ د"], [30, "30 min", "٣٠ د"], [60, "1 h", "ساعة"], [120, "2 h", "ساعتين"]];
    return '<section class="nw nw--rem"><div class="nw__k">⏰ ' + esc(T("Remind me", "فكّرني")) + "</div>" +
      '<form class="nw__form rem__form" data-rem><input name="text" type="text" maxlength="120" placeholder="' + esc(T("What? (e.g. call Sara)", "بإيه؟ (مثلاً كلّم سارة)")) + '">' +
      '<div class="rem__q">' + q.map(function (x) { return '<button type="button" class="btn btn--ghost btn--sm" data-rem-in="' + x[0] + '">' + esc(T("in " + x[1], "بعد " + x[2])) + "</button>"; }).join("") + "</div>" +
      '<div class="rem__c"><input name="h" type="number" min="0" max="72" placeholder="' + esc(T("hours", "ساعات")) + '"><input name="m" type="number" min="0" max="59" placeholder="' + esc(T("min", "دقايق")) + '"><button class="btn btn--primary btn--sm" type="submit">' + esc(T("Set", "اضبط")) + "</button></div></form>" +
      (list.length ? '<ul class="rem__list">' + list.map(function (r) {
        var due = r.at <= Date.now(), d = new Date(r.at);
        return '<li class="' + (due ? "is-due" : "") + '"><span>' + esc(r.text || T("Reminder", "تذكير")) + '</span><b data-rem-left="' + r.at + '">' + (due ? "⏰" : leftTxt(r.at - Date.now())) + "</b><small>" + esc(ap(d.getHours() * 60 + d.getMinutes())) + '</small><button type="button" class="nt__x" data-rem-del="' + r.id + '" aria-label="' + esc(T("Delete", "امسح")) + '">✕</button></li>';
      }).join("") + "</ul>" : '<p class="muted nw__hint">' + esc(T("Nothing set.", "مفيش تذكيرات.")) + "</p>") + "</section>";
  }
  function remAdd(text, min) {
    if (!(min > 0)) return;
    rems().push({ id: uid(), text: String(text || "").trim().slice(0, 120), at: Date.now() + Math.round(min * 60000) });
    try { if (window.Notification && Notification.permission === "default") Notification.requestPermission(); } catch (e) {}
    sfx("pop"); save();
    note(T("I will remind you in ", "هفكّرك بعد ") + (min >= 60 ? Math.floor(min / 60) + T(" h", " س") + (min % 60 ? " " + Math.round(min % 60) + T(" min", " د") : "") : Math.round(min) + T(" min", " دقيقة")));
  }
  var remShown = {};
  function remTick() {
    if (!W) return;
    var now = Date.now();
    rems().forEach(function (r) {
      if (r.at > now || remShown[r.id]) return;
      remShown[r.id] = 1;
      tone([{ f: 880, d: 0.25, t: 0, v: 0.2 }, { f: 1175, d: 0.25, t: 0.25, v: 0.2 }, { f: 880, d: 0.25, t: 0.6, v: 0.2 }, { f: 1175, d: 0.5, t: 0.85, v: 0.2 }]);
      try { if (window.Notification && Notification.permission === "granted") new Notification("⏰ " + (r.text || T("Reminder", "تذكير")), { tag: "rem" + r.id, requireInteraction: true }); } catch (e) {}
      var t0 = document.createElement("div"); t0.className = "rem-toast";
      t0.innerHTML = "<b>⏰ " + esc(r.text || T("Reminder", "تذكير")) + '</b><span><button type="button" class="btn btn--ghost btn--sm" data-rem-snooze>' + esc(T("10 min more", "١٠ دقايق كمان")) + '</button><button type="button" class="btn btn--primary btn--sm" data-rem-done>' + esc(T("Done", "تمام")) + "</button></span>";
      t0.addEventListener("click", function (e) {
        var sn = e.target.closest("[data-rem-snooze]"), dn = e.target.closest("[data-rem-done]"); if (!sn && !dn) return;
        var it = rems().filter(function (x) { return x.id === r.id; })[0];
        if (it && sn) { it.at = Date.now() + 10 * 60000; delete remShown[r.id]; }
        if (dn) W.reminders = rems().filter(function (x) { return x.id !== r.id; });
        t0.remove(); save();
      });
      document.body.appendChild(t0);
    });
    if (nowHost) [].forEach.call(nowHost.querySelectorAll("[data-rem-left]"), function (el) { var at = +el.getAttribute("data-rem-left"); el.textContent = at <= now ? "⏰" : leftTxt(at - now); });
  }

  /* Archive: 3D folders of files, stored on the site (api/_lib/archive.js). */
  var ARC = { folders: null, files: [], err: "", open: null, busy: "" };
  var ARC_COLORS = ["#F9B233", "#4F7CFF", "#3AA682", "#FF6B5B", "#B48EE8", "#14213D"];
  var ARC_API = "/api/ideas?archive=";
  function arcLoad() {
    fetch(ARC_API + "list", { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : Promise.reject(r.status); })
      .then(function (d) { ARC.folders = d.folders; ARC.files = d.files; ARC.err = ""; renderNow(); arcModalDraw(); })
      .catch(function () { ARC.err = LOCAL ? T("The archive works on the live site.", "الأرشيف شغال على الموقع نفسه.") : T("Could not load the archive.", "ما قدرتش أحمّل الأرشيف."); ARC.folders = ARC.folders || []; renderNow(); });
  }
  function arcCall(method, what, body) {
    return fetch(ARC_API + what, { method: method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().then(function (d) { if (!r.ok) throw new Error(d.error || r.status); return d; }); });
  }
  function fmtSize(n) { n = +n || 0; return n < 1024 ? n + " B" : n < 1048576 ? Math.round(n / 1024) + " KB" : (n / 1048576).toFixed(1) + " MB"; }
  function fileIco(t, name) {
    t = t || ""; name = name || "";
    if (/^image\//.test(t)) return "🖼️"; if (/pdf/.test(t)) return "📕"; if (/^audio\//.test(t)) return "🎵"; if (/^video\//.test(t)) return "🎬";
    if (/sheet|excel|csv/.test(t) || /\.(xlsx?|csv)$/i.test(name)) return "📊";
    if (/presentation|powerpoint|keynote/.test(t) || /\.(pptx?|key)$/i.test(name)) return "📽️";
    if (/word|document/.test(t) || /\.docx?$/i.test(name)) return "📝";
    if (/zip|compressed/.test(t)) return "🗜️"; if (/^text\//.test(t)) return "📄"; return "📎";
  }
  function folderSvg(c) { return '<span class="af3" style="--fc:' + (c || "#F9B233") + '"><i class="af3__back"></i><i class="af3__paper"></i><i class="af3__paper af3__paper--2"></i><i class="af3__front"></i></span>'; }
  function arcHtml() {
    if (ARC.folders == null) { ARC.folders = []; setTimeout(arcLoad, 0); }
    var F = ARC.folders || [];
    return '<section class="nw nw--arc"><div class="nw__k">🗄️ ' + esc(T("Archive", "الأرشيف")) + '<span class="fl__ctl"><button type="button" class="btn btn--ghost btn--sm" data-arc-new>＋ ' + esc(T("Folder", "فولدر")) + "</button></span></div>" +
      (ARC.err ? '<p class="muted nw__hint">' + esc(ARC.err) + "</p>" : "") +
      '<div class="arc__grid">' + F.map(function (f) {
        return '<button type="button" class="arc__f" data-arc-open="' + f.id + '" data-arc-drop="' + f.id + '" title="' + esc(T("Open · drop files here to upload", "افتح · ارمي ملفات هنا ترفعها")) + '">' + folderSvg(f.color) +
          "<b>" + esc(f.name) + "</b><small>" + f.count + " · " + fmtSize(f.size) + "</small></button>";
      }).join("") + "</div>" + (F.length || ARC.err ? "" : '<p class="muted nw__hint">' + esc(T("Make your first folder, then drop files on it.", "اعمل أول فولدر، وبعدين ارمي الملفات عليه.")) + "</p>") +
      (ARC.busy ? '<p class="arc__busy">⏳ ' + esc(ARC.busy) + "</p>" : "") + "</section>";
  }
  function arcUpload(folderId, files) {
    files = [].slice.call(files || []); if (!files.length || !folderId) return;
    var LIM = 25 * 1048576, big = files.filter(function (f) { return f.size > LIM; });
    if (big.length) { window.alert(T("Too big (max 25 MB): ", "كبير أوي (أقصى حاجة 25 ميجا): ") + big.map(function (f) { return f.name; }).join(", ")); files = files.filter(function (f) { return f.size <= LIM; }); }
    var i = 0, PIECE = 2.5 * 1048576;
    var next = function () {
      if (i >= files.length) { ARC.busy = ""; sfx("coin"); return arcLoad(); }
      var f = files[i++], up = (uid() + uid() + Date.now().toString(36) + "xxxxxxxxxxxxxxxx").replace(/[^\w-]/g, "").slice(0, 40), n = Math.max(1, Math.ceil(f.size / PIECE)), k = 0;
      var piece = function () {
        ARC.busy = T("Uploading ", "برفع ") + f.name + " (" + (k + 1) + "/" + n + ")"; renderNow(); arcModalDraw();
        var rd = new FileReader();
        rd.onload = function () {
          var b64 = String(rd.result).split(",")[1] || "";
          arcCall("POST", "upload", { upload_id: up, index: k, data_base64: b64 }).then(function () {
            k++; if (k < n) return piece();
            return arcCall("POST", "file", { upload_id: up, folder_id: folderId, name: f.name, type: f.type }).then(next);
          }).catch(function (e) { ARC.busy = ""; window.alert(f.name + ": " + e.message); arcLoad(); });
        };
        rd.readAsDataURL(f.slice(k * PIECE, (k + 1) * PIECE));
      };
      piece();
    };
    next();
  }
  function saveBlob(u, name) { var a = document.createElement("a"); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); }
  function arcGet(file, download) {
    var url = ARC_API + "get&id=" + file.id;
    if (file.size <= 4 * 1048576) { if (download) saveBlob(url + "&dl=1", file.name); else window.open(url, "_blank", "noopener"); return; }
    ARC.busy = T("Downloading ", "بنزّل ") + file.name; arcModalDraw();
    fetch(url + "&info=1").then(function (r) { return r.json(); }).then(function (inf) {
      var parts = [], k = 0;
      var step = function () {
        if (k >= inf.parts) {
          var u = URL.createObjectURL(new Blob(parts, { type: inf.type }));
          if (download || !/^(image|application\/pdf|video|audio)/.test(inf.type)) saveBlob(u, file.name); else window.open(u, "_blank", "noopener");
          ARC.busy = ""; arcModalDraw(); setTimeout(function () { URL.revokeObjectURL(u); }, 60000); return;
        }
        fetch(url + "&part=" + k).then(function (r) { return r.arrayBuffer(); }).then(function (b) { parts.push(b); k++; step(); });
      };
      step();
    }).catch(function () { ARC.busy = ""; arcModalDraw(); });
  }
  // the open folder: a window over the page (outside the board, so the board can redraw under it)
  function arcModalDraw() {
    var M = document.getElementById("arcModal");
    var f = ARC.open && (ARC.folders || []).filter(function (x) { return x.id === ARC.open; })[0];
    if (!f) { if (M) M.remove(); return; }
    if (!M) {
      M = document.createElement("div"); M.id = "arcModal"; M.className = "arcm"; document.body.appendChild(M);
      M.addEventListener("click", arcModalClick); M.addEventListener("change", arcModalChange);
      M.addEventListener("dragover", function (e) { e.preventDefault(); M.classList.add("is-drop"); });
      M.addEventListener("dragleave", function (e) { if (e.target === M) M.classList.remove("is-drop"); });
      M.addEventListener("drop", function (e) { e.preventDefault(); M.classList.remove("is-drop"); arcUpload(ARC.open, e.dataTransfer.files); });
    }
    var files = ARC.files.filter(function (x) { return x.folder_id === f.id; });
    M.innerHTML = '<div class="arcm__box" style="--fc:' + (f.color || "#F9B233") + '"><div class="arcm__head">' + folderSvg(f.color) + "<h3>" + esc(f.name) + "</h3><small>" + files.length + " · " + fmtSize(f.size) + "</small>" +
      '<span class="arcm__acts"><span class="arcm__colors">' + ARC_COLORS.map(function (c) { return '<button type="button" class="bt__c' + (c === f.color ? " is-on" : "") + '" style="--c:' + c + '" data-arc-color="' + c + '"></button>'; }).join("") + "</span>" +
      '<button type="button" class="btn btn--ghost btn--sm" data-arc-rename>✏️ ' + esc(T("Rename", "غيّر الاسم")) + '</button><button type="button" class="btn btn--ghost btn--sm" data-arc-delfolder>🗑 ' + esc(T("Delete folder", "امسح الفولدر")) + '</button><button type="button" class="btn btn--ghost btn--sm" data-arc-close>✕</button></span></div>' +
      '<label class="arcm__drop"><input type="file" multiple hidden data-arc-files>⬆️ ' + esc(T("Upload files (or drop them here) · up to 25 MB each", "ارفع ملفات (أو ارميها هنا) · لحد 25 ميجا للملف")) + "</label>" +
      (ARC.busy ? '<p class="arc__busy">⏳ ' + esc(ARC.busy) + "</p>" : "") +
      '<ul class="arcm__list">' + (files.length ? files.map(function (x) {
        return '<li data-arc-file="' + x.id + '"><span class="arcm__ico">' + fileIco(x.type, x.name) + '</span><button type="button" class="arcm__name" data-arc-view title="' + esc(T("Open", "افتح")) + '">' + esc(x.name) + "</button><small>" + fmtSize(x.size) + " · " + esc(new Date(x.created_at).toLocaleDateString()) + "</small>" +
          '<select data-arc-move aria-label="' + esc(T("Move to", "انقل لـ")) + '"><option value="">' + esc(T("Move…", "انقل…")) + "</option>" + ARC.folders.filter(function (o) { return o.id !== f.id; }).map(function (o) { return '<option value="' + o.id + '">' + esc(o.name) + "</option>"; }).join("") + "</select>" +
          '<button type="button" class="btn btn--ghost btn--sm" data-arc-dl title="' + esc(T("Download", "نزّل")) + '">⬇️</button><button type="button" class="btn btn--ghost btn--sm" data-arc-fren title="' + esc(T("Rename", "غيّر الاسم")) + '">✏️</button><button type="button" class="btn btn--ghost btn--sm" data-arc-fdel title="' + esc(T("Delete", "امسح")) + '">🗑</button></li>';
      }).join("") : '<li class="muted">' + esc(T("Empty folder.", "الفولدر فاضي.")) + "</li>") + "</ul></div>";
  }
  function arcModalClick(e) {
    var t = e.target, M = document.getElementById("arcModal"), f = (ARC.folders || []).filter(function (x) { return x.id === ARC.open; })[0]; if (!f) return;
    if (t === M || t.closest("[data-arc-close]")) { ARC.open = null; return arcModalDraw(); }
    var c = t.closest("[data-arc-color]"); if (c) { arcCall("PATCH", "folder&id=" + f.id, { color: c.getAttribute("data-arc-color") }).then(arcLoad); return; }
    if (t.closest("[data-arc-rename]")) { var nm = window.prompt(T("Folder name", "اسم الفولدر"), f.name); if (nm && nm.trim()) arcCall("PATCH", "folder&id=" + f.id, { name: nm.trim() }).then(arcLoad); return; }
    if (t.closest("[data-arc-delfolder]")) {
      if (!window.confirm(T('Delete the folder "' + f.name + '" and its ' + f.count + " files? This cannot be undone.", 'تمسح فولدر "' + f.name + '" و' + f.count + " ملف جواه؟ مش هتقدر ترجّعهم."))) return;
      arcCall("DELETE", "folder&id=" + f.id).then(function () { ARC.open = null; arcModalDraw(); arcLoad(); }); return;
    }
    var li = t.closest("[data-arc-file]"); if (!li) return;
    var file = ARC.files.filter(function (x) { return x.id === +li.getAttribute("data-arc-file"); })[0]; if (!file) return;
    if (t.closest("[data-arc-view]")) return arcGet(file, false);
    if (t.closest("[data-arc-dl]")) return arcGet(file, true);
    if (t.closest("[data-arc-fren]")) { var n2 = window.prompt(T("File name", "اسم الملف"), file.name); if (n2 && n2.trim()) arcCall("PATCH", "file&id=" + file.id, { name: n2.trim() }).then(arcLoad); return; }
    if (t.closest("[data-arc-fdel]")) { if (!window.confirm(T('Delete "' + file.name + '"? This cannot be undone.', 'تمسح "' + file.name + '"؟ مش هتقدر ترجّعه.'))) return; arcCall("DELETE", "file&id=" + file.id).then(arcLoad); }
  }
  function arcModalChange(e) {
    var t = e.target;
    if (t.matches("[data-arc-files]")) { arcUpload(ARC.open, t.files); t.value = ""; return; }
    if (t.matches("[data-arc-move]") && t.value) { var li = t.closest("[data-arc-file]"); arcCall("PATCH", "file&id=" + li.getAttribute("data-arc-file"), { folder_id: +t.value }).then(arcLoad); }
  }
  // drop files from the computer straight onto a folder on the board
  if (nowHost) {
    nowHost.addEventListener("dragover", function (e) { var f = e.target.closest && e.target.closest("[data-arc-drop]"); if (f) { e.preventDefault(); f.classList.add("is-drop"); } });
    nowHost.addEventListener("dragleave", function (e) { var f = e.target.closest && e.target.closest("[data-arc-drop]"); if (f) f.classList.remove("is-drop"); });
    nowHost.addEventListener("drop", function (e) { var f = e.target.closest && e.target.closest("[data-arc-drop]"); if (!f) return; e.preventDefault(); f.classList.remove("is-drop"); arcUpload(+f.getAttribute("data-arc-drop"), e.dataTransfer.files); });
  }
  /* ---------- World clock on /now (owner, 2026-11-27): a 3D clock that shows now in any time zone ----------
     The big clock is one zone; the list under it is the others at the same instant. The arrows move
     that instant (15 minutes or an hour at a time; also ← → ↑ ↓ on the card) to see "what time is it
     there when it is X here"; Now goes back to the live time. Zones are kept in this browser. */
  var CK = (function () { var d = null; try { d = JSON.parse(localStorage.getItem("now.clock") || "null"); } catch (e) {}
    var here = "Asia/Dubai"; try { here = Intl.DateTimeFormat().resolvedOptions().timeZone || here; } catch (e) {}
    // owner, 2026-11-27: three clocks to start with: Dubai, Cairo and Saudi Arabia
    if (!d || d.v !== 2 || !Array.isArray(d.zones)) d = { v: 2, zones: ["Asia/Dubai", "Africa/Cairo", "Asia/Riyadh"] };
    d.zones = d.zones.filter(function (z, i) { return d.zones.indexOf(z) === i; });
    return d; })(), CKOFF = 0, CKF = {}, CKLIST = "";
  function ckSave() { try { localStorage.setItem("now.clock", JSON.stringify(CK)); } catch (e) {} }
  function ckCity(z) { return z.split("/").pop().replace(/_/g, " "); }
  function ckAt() { return new Date(Date.now() + CKOFF * 60000); }
  function ckParts(z, d) {
    var f = CKF[z] || (CKF[z] = new Intl.DateTimeFormat("en-GB", { timeZone: z, hourCycle: "h23", hour: "2-digit", minute: "2-digit", second: "2-digit", timeZoneName: "shortOffset" }));
    var o = {}; f.formatToParts(d).forEach(function (p) { o[p.type] = p.value; });
    return { h: +o.hour % 24, m: +o.minute, s: +o.second, gmt: o.timeZoneName || "" };
  }
  function ckDay(z, d) { return new Intl.DateTimeFormat(I18N_AR() ? "ar-EG" : "en-GB", { timeZone: z, weekday: "short", day: "numeric", month: "short" }).format(d); }
  function ckTime(p, withSec) { var pm = p.h >= 12; return (p.h % 12 || 12) + ":" + ("0" + p.m).slice(-2) + (withSec ? ":" + ("0" + p.s).slice(-2) : "") + " " + T(pm ? "PM" : "AM", pm ? "م" : "ص"); }
  function ckValid(z) { try { new Intl.DateTimeFormat("en-GB", { timeZone: z }); return true; } catch (e) { return false; } }
  function ckAll() { try { return Intl.supportedValuesOf("timeZone"); } catch (e) { return ["Asia/Dubai", "Africa/Cairo", "Asia/Riyadh", "Europe/London", "Europe/Berlin", "Europe/Amsterdam", "America/New_York", "America/Los_Angeles", "Asia/Kolkata", "Asia/Singapore", "Asia/Tokyo", "Australia/Sydney"]; } }
  // a typed city or zone: the exact zone, or the first one whose city starts with / holds those letters
  function ckAdd(v) {
    v = String(v || "").trim(); if (!v) return false;
    var all = ckAll(), q = v.toLowerCase().replace(/ /g, "_");
    var z = all.filter(function (x) { return x.toLowerCase() === q; })[0] || all.filter(function (x) { return x.split("/").pop().toLowerCase() === q; })[0] ||
      all.filter(function (x) { return x.split("/").pop().toLowerCase().indexOf(q) === 0; })[0] || all.filter(function (x) { return x.toLowerCase().indexOf(q) > -1; })[0] || (ckValid(v) ? v : "");
    if (!z || !ckValid(z)) return false;
    if (CK.zones.indexOf(z) < 0) { CK.zones.push(z); ckSave(); }
    return true;
  }
  function ckStep(min) { CKOFF = Math.max(-7 * 1440, Math.min(7 * 1440, CKOFF + min)); clockTick(); }
  function ckOffTxt() {
    if (!CKOFF) return T("live", "مباشر");
    var a = Math.abs(CKOFF), h = Math.floor(a / 60), m = a % 60;
    return (CKOFF > 0 ? "+" : "−") + (h ? h + T(" h", " س") : "") + (h && m ? " " : "") + (m ? m + T(" min", " د") : "") + T(" from now", " من دلوقتي");
  }
  /* Each clock is one real watch for one time zone (owner, 2026-11-27: "many clocks, every one real, an
     Arabic dial with numbers, like a luxury watch"): a fluted gold bezel, a sunburst dial, the hours in
     Eastern Arabic numerals (١ … ١٢), a date window, and three hands that move every second. */
  // the country of a time zone, for the flag on its clock (the common ones; any other zone shows a globe)
  var CK_CC = { "Asia/Dubai": "AE", "Africa/Cairo": "EG", "Asia/Riyadh": "SA", "Asia/Kuwait": "KW", "Asia/Qatar": "QA", "Asia/Bahrain": "BH", "Asia/Muscat": "OM", "Asia/Amman": "JO", "Asia/Beirut": "LB", "Asia/Baghdad": "IQ",
    "Asia/Damascus": "SY", "Asia/Gaza": "PS", "Asia/Hebron": "PS", "Asia/Aden": "YE", "Africa/Tripoli": "LY", "Africa/Tunis": "TN", "Africa/Algiers": "DZ", "Africa/Casablanca": "MA", "Africa/Khartoum": "SD", "Europe/Istanbul": "TR",
    "Asia/Tehran": "IR", "Asia/Karachi": "PK", "Asia/Kolkata": "IN", "Asia/Calcutta": "IN", "Asia/Dhaka": "BD", "Asia/Jakarta": "ID", "Asia/Kuala_Lumpur": "MY", "Asia/Singapore": "SG", "Asia/Bangkok": "TH", "Asia/Manila": "PH",
    "Asia/Hong_Kong": "HK", "Asia/Shanghai": "CN", "Asia/Seoul": "KR", "Asia/Tokyo": "JP", "Australia/Sydney": "AU", "Australia/Melbourne": "AU", "Australia/Perth": "AU", "Pacific/Auckland": "NZ",
    "Europe/London": "GB", "Europe/Dublin": "IE", "Europe/Lisbon": "PT", "Europe/Madrid": "ES", "Europe/Paris": "FR", "Europe/Brussels": "BE", "Europe/Amsterdam": "NL", "Europe/Berlin": "DE", "Europe/Zurich": "CH", "Europe/Rome": "IT",
    "Europe/Vienna": "AT", "Europe/Prague": "CZ", "Europe/Warsaw": "PL", "Europe/Stockholm": "SE", "Europe/Oslo": "NO", "Europe/Copenhagen": "DK", "Europe/Helsinki": "FI", "Europe/Athens": "GR", "Europe/Bucharest": "RO", "Europe/Kyiv": "UA", "Europe/Kiev": "UA", "Europe/Moscow": "RU",
    "Africa/Lagos": "NG", "Africa/Nairobi": "KE", "Africa/Johannesburg": "ZA", "Africa/Addis_Ababa": "ET", "Africa/Accra": "GH",
    "America/New_York": "US", "America/Chicago": "US", "America/Denver": "US", "America/Los_Angeles": "US", "America/Phoenix": "US", "America/Anchorage": "US", "Pacific/Honolulu": "US", "America/Toronto": "CA", "America/Vancouver": "CA",
    "America/Mexico_City": "MX", "America/Bogota": "CO", "America/Lima": "PE", "America/Santiago": "CL", "America/Sao_Paulo": "BR", "America/Argentina/Buenos_Aires": "AR", "America/Buenos_Aires": "AR" };
  function ckFlag(z) { var c = CK_CC[z]; return c ? String.fromCodePoint(0x1F1E6 + c.charCodeAt(0) - 65, 0x1F1E6 + c.charCodeAt(1) - 65) : "🌐"; }
  var CK_NUM = ["١٢", "١", "٢", "٣", "٤", "٥", "٦", "٧", "٨", "٩", "١٠", "١١"];
  var CK_DIAL = [["#1f8a5b", "#0b3d2a"], ["#2a4d8f", "#0e1d3d"], ["#f3e2b4", "#c9a45c"], ["#3a3a3f", "#0c0c0e"], ["#8a2f3a", "#3d0f17"], ["#d9dde3", "#8e96a3"]];
  function ckAng(p) { return { h: (((p.h % 12) + p.m / 60) * 30).toFixed(2), m: ((p.m + p.s / 60) * 6).toFixed(2), s: p.s * 6 }; }
  function ckDom(z, d) { return new Intl.DateTimeFormat("en-GB", { timeZone: z, day: "numeric" }).format(d); }
  function ckArabic(n) { return String(n).replace(/\d/g, function (c) { return "٠١٢٣٤٥٦٧٨٩"[+c]; }); }
  function ckWatch(z, i, d, sfx0) {
    var p = ckParts(z, d), a = ckAng(p), col = CK_DIAL[i % CK_DIAL.length], light = i % CK_DIAL.length === 2 || i % CK_DIAL.length === 5, ink = light ? "#3b2a08" : "#f6e3a1", id = "ckg" + (sfx0 || "") + i, flute = "", track = "", nums = "";
    for (var k = 0; k < 72; k++) { var fa = k * 5 * Math.PI / 180; flute += '<line x1="' + (100 + Math.sin(fa) * 86).toFixed(1) + '" y1="' + (100 - Math.cos(fa) * 86).toFixed(1) + '" x2="' + (100 + Math.sin(fa) * 97).toFixed(1) + '" y2="' + (100 - Math.cos(fa) * 97).toFixed(1) + '"/>'; }
    for (k = 0; k < 60; k++) { var ta = k * 6 * Math.PI / 180, r1 = k % 5 ? 79 : 76; track += '<line x1="' + (100 + Math.sin(ta) * r1).toFixed(1) + '" y1="' + (100 - Math.cos(ta) * r1).toFixed(1) + '" x2="' + (100 + Math.sin(ta) * 82).toFixed(1) + '" y2="' + (100 - Math.cos(ta) * 82).toFixed(1) + '"' + (k % 5 ? "" : ' stroke-width="1.8"') + "/>"; }
    for (k = 0; k < 12; k++) { if (k === 3) continue; var na = k * 30 * Math.PI / 180; nums += '<text x="' + (100 + Math.sin(na) * 62).toFixed(1) + '" y="' + (100 - Math.cos(na) * 62 + 6.5).toFixed(1) + '">' + CK_NUM[k] + "</text>"; }
    return '<li class="ckw"><div class="ckw__stage" data-ck-big title="' + esc(T("Open it big", "افتحها كبيرة")) + '"><svg class="ckw__svg" viewBox="0 0 200 200" role="img" aria-label="' + esc(ckCity(z) + " " + ckTime(p)) + '">' +
      '<defs><radialGradient id="' + id + 'd" cx="38%" cy="30%" r="80%"><stop offset="0" stop-color="' + col[0] + '"/><stop offset="1" stop-color="' + col[1] + '"/></radialGradient>' +
        '<linearGradient id="' + id + 'b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff3c4"/><stop offset="0.45" stop-color="#d9a93c"/><stop offset="0.7" stop-color="#9c6f17"/><stop offset="1" stop-color="#f1d27a"/></linearGradient>' +
        '<linearGradient id="' + id + 'g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.34"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>' +
      '<circle cx="100" cy="100" r="99" fill="url(#' + id + 'b)"/><g stroke="#7a560f" stroke-width="1.3" opacity="0.55">' + flute + "</g>" +
      '<circle cx="100" cy="100" r="85.5" fill="#6b4a0c"/><circle cx="100" cy="100" r="84" fill="url(#' + id + 'd)"/>' +
      '<g stroke="' + ink + '" stroke-width="1" opacity="0.85">' + track + "</g>" +
      '<g class="ckw__nums" fill="' + ink + '">' + nums + "</g>" +
      '<rect x="146" y="91" width="24" height="18" rx="2.5" fill="#fffdf5" stroke="url(#' + id + 'b)" stroke-width="1.6"/><text class="ckw__date" x="158" y="105" data-ck-dom="' + esc(z) + '">' + ckArabic(ckDom(z, d)) + "</text>" +
      '<text class="ckw__flag" x="100" y="82">' + ckFlag(z) + '</text><text class="ckw__city" x="100" y="138" fill="' + ink + '">' + esc(ckCity(z).toUpperCase().slice(0, 14)) + "</text>" +
      '<g class="ckw__hands"><g data-ck-h="' + esc(z) + '" transform="rotate(' + a.h + ' 100 100)"><path d="M97 104 L97 66 a3 3 0 0 1 6 0 L103 104 z" fill="url(#' + id + 'b)" stroke="#5c400a" stroke-width="0.6"/><circle cx="100" cy="64" r="7" fill="url(#' + id + 'b)" stroke="#5c400a" stroke-width="0.6"/><circle cx="100" cy="64" r="4.2" fill="#fffbe8"/></g>' +
        '<g data-ck-m="' + esc(z) + '" transform="rotate(' + a.m + ' 100 100)"><path d="M97.4 106 L97.4 30 L100 24 L102.6 30 L102.6 106 z" fill="url(#' + id + 'b)" stroke="#5c400a" stroke-width="0.6"/><rect x="99" y="34" width="2" height="48" fill="#fffbe8"/></g>' +
        '<g data-ck-s="' + esc(z) + '" transform="rotate(' + a.s + ' 100 100)"><line x1="100" y1="122" x2="100" y2="22" stroke="#f6e3a1" stroke-width="1.2"/><circle cx="100" cy="40" r="3.2" fill="#f6e3a1"/></g></g>' +
      '<circle cx="100" cy="100" r="5" fill="url(#' + id + 'b)" stroke="#5c400a" stroke-width="0.6"/><ellipse cx="100" cy="60" rx="70" ry="44" fill="url(#' + id + 'g)" pointer-events="none"/></svg></div>' +
      '<div class="ckw__cap"><b>' + ckFlag(z) + " " + esc(ckCity(z)) + '</b><strong dir="ltr" data-ck-z="' + esc(z) + '">' + esc(ckTime(p, true)) + '</strong><small><span data-ck-zd="' + esc(z) + '">' + esc(ckDay(z, d)) + '</span> · <span dir="ltr">' + esc(p.gmt) + "</span></small></div>" +
      '<button type="button" class="ckw__del" data-ck-del="' + esc(z) + '" aria-label="' + esc(T("Remove " + ckCity(z), "شيل " + ckCity(z))) + '">✕</button></li>';
  }
  function clockHtml() {
    CK.zones = CK.zones.filter(ckValid);
    var d = ckAt();
    if (!CKLIST) CKLIST = ckAll().map(function (z) { return '<option value="' + esc(z) + '">'; }).join("");
    var arrow = function (n, lbl, ico) { return '<button type="button" class="btn btn--ghost btn--sm" data-ck-step="' + n + '" title="' + esc(lbl) + '" aria-label="' + esc(lbl) + '">' + ico + "</button>"; };
    return '<section class="nw nw--clock" tabindex="0" data-ck-card><div class="nw__k">🕰️ ' + esc(T("World clocks", "ساعات العالم")) + ' <button type="button" class="btn btn--ghost btn--sm ck__bigbtn" data-ck-big>⛶ ' + esc(T("Full screen", "ملء الشاشة")) + "</button></div>" +
      (CK.zones.length ? '<ul class="ckw-grid">' + CK.zones.map(function (z, i) { return ckWatch(z, i, d); }).join("") + "</ul>" : '<p class="muted ck__hint">' + esc(T("No clocks yet: add a city below.", "مفيش ساعات لسه: ضيف مدينة تحت.")) + "</p>") +
      '<div class="ck__set" role="group" aria-label="' + esc(T("Move the time", "حرّك الوقت")) + '">' + arrow(-60, T("One hour back", "ساعة لورا"), "⏪") + arrow(-15, T("15 minutes back", "ربع ساعة لورا"), "◀") +
        '<button type="button" class="btn btn--ghost btn--sm ck__now" data-ck-now>' + esc(T("Now", "دلوقتي")) + "</button>" + arrow(15, T("15 minutes forward", "ربع ساعة لقدام"), "▶") + arrow(60, T("One hour forward", "ساعة لقدام"), "⏩") +
        '<em data-ck-off class="' + (CKOFF ? "is-set" : "") + '">' + esc(ckOffTxt()) + "</em></div>" +
      '<div class="nw__form ck__add"><input type="text" list="ckZones" data-ck-add autocomplete="off" placeholder="' + esc(T("＋ Add a clock: a city or time zone (Tokyo, Europe/Berlin)", "＋ ضيف ساعة: مدينة أو منطقة زمنية (Tokyo، Europe/Berlin)")) + '" aria-label="' + esc(T("Add a clock", "ضيف ساعة")) + '">' +
        '<datalist id="ckZones">' + CKLIST + "</datalist></div>" +
      '<p class="muted ck__hint">' + esc(T("Each clock is one time zone. Arrows move the time on all of them (← → 15 min, ↑ ↓ 1 hour).", "كل ساعة منطقة زمنية واحدة. الأسهم بتحرّك الوقت في كل الساعات (← → ربع ساعة، ↑ ↓ ساعة).")) + "</p></section>";
  }
  /* Full screen (owner, 2026-11-27: "very small to see"): the same clocks, large, over the whole page, with
     the arrows. A click on a clock or on ⛶ opens it; Escape, ✕ or a click on the dark part closes it. */
  var ckBigEl = null;
  function ckBigDraw() {
    if (!ckBigEl) return; var d = ckAt();
    var arrow = function (n, ico) { return '<button type="button" class="btn btn--ghost" data-ck-step="' + n + '">' + ico + "</button>"; };
    ckBigEl.innerHTML = '<div class="ckbig__box" data-ck-card><button type="button" class="ckbig__x" data-ck-close aria-label="' + esc(T("Close", "اقفل")) + '">✕</button>' +
      '<ul class="ckw-grid ckw-grid--big">' + CK.zones.map(function (z, i) { return ckWatch(z, i, d, "B"); }).join("") + "</ul>" +
      '<div class="ck__set">' + arrow(-60, "⏪") + arrow(-15, "◀") + '<button type="button" class="btn btn--ghost ck__now" data-ck-now>' + esc(T("Now", "دلوقتي")) + "</button>" + arrow(15, "▶") + arrow(60, "⏩") +
      '<em data-ck-off class="' + (CKOFF ? "is-set" : "") + '">' + esc(ckOffTxt()) + "</em></div></div>";
  }
  function ckBigOpen() {
    if (ckBigEl) return;
    ckBigEl = document.createElement("div"); ckBigEl.className = "ckbig"; ckBigEl.setAttribute("role", "dialog"); ckBigEl.setAttribute("aria-modal", "true"); ckBigEl.setAttribute("aria-label", T("World clocks", "ساعات العالم"));
    document.body.appendChild(ckBigEl); ckBigDraw();
    ckBigEl.addEventListener("click", function (e) {
      var b; if ((b = e.target.closest("[data-ck-step]"))) return ckStep(+b.getAttribute("data-ck-step"));
      if (e.target.closest("[data-ck-now]")) { CKOFF = 0; return clockTick(); }
      if (e.target === ckBigEl || e.target.closest("[data-ck-close]")) ckBigClose();
    });
    var x = ckBigEl.querySelector("[data-ck-close]"); if (x) x.focus();
  }
  function ckBigClose() { if (ckBigEl) { ckBigEl.remove(); ckBigEl = null; } }
  document.addEventListener("keydown", function (e) {
    if (!ckBigEl) return;
    if (e.key === "Escape") return ckBigClose();
    var n = { ArrowLeft: -15, ArrowRight: 15, ArrowUp: 60, ArrowDown: -60 }[e.key]; if (n) { e.preventDefault(); ckStep(n); }
  });
  // every second: the hands, the time and the date of every clock, without drawing the card again
  function clockTick() {
    if (!nowHost) return;
    [nowHost.querySelector("[data-ck-card]"), ckBigEl].forEach(function (card) { if (card) clockTickIn(card); });
  }
  function clockTickIn(card) {
    var d = ckAt(), set = function (el, v) { if (el && el.textContent !== v) el.textContent = v; }, one = function (k, z) { return card.querySelector("[" + k + '="' + z + '"]'); };
    CK.zones.forEach(function (z) {
      var p = ckParts(z, d), a = ckAng(p), hh = one("data-ck-h", z), mm = one("data-ck-m", z), ss = one("data-ck-s", z);
      if (hh) hh.setAttribute("transform", "rotate(" + a.h + " 100 100)"); if (mm) mm.setAttribute("transform", "rotate(" + a.m + " 100 100)"); if (ss) ss.setAttribute("transform", "rotate(" + a.s + " 100 100)");
      set(one("data-ck-z", z), ckTime(p, true)); set(one("data-ck-zd", z), ckDay(z, d)); set(one("data-ck-dom", z), ckArabic(ckDom(z, d)));
    });
    var off = card.querySelector("[data-ck-off]"); if (off) { set(off, ckOffTxt()); off.classList.toggle("is-set", !!CKOFF); }
  }
  if (nowHost) nowHost.addEventListener("keydown", function (e) {
    var c = e.target.closest && e.target.closest("[data-ck-card]"); if (!c || e.target.matches("input, textarea, select") || e.metaKey || e.ctrlKey || e.altKey) return;
    var n = { ArrowLeft: -15, ArrowRight: 15, ArrowUp: 60, ArrowDown: -60 }[e.key]; if (!n) return;
    e.preventDefault(); e.stopPropagation(); ckStep(I18N_AR() && Math.abs(n) === 15 ? -n : n);
  });
  function renderNow() {
    if (!nowHost || !W) return;
    if (nbDrag || tabDrag || nowHost.querySelector(".nt__text:focus") || nowHost.querySelector(".sndp :focus") || nowHost.querySelector(".nw__form :focus") || nowHost.querySelector("[contenteditable='true']")) return;   // not under a drag or the typing
    var now = new Date(), m = now.getHours() * 60 + now.getMinutes(), sec = now.getSeconds();
    var P = prayers(todayDow), next = P.filter(function (p) { return p.at > m; })[0] || null, inPray = P.filter(function (p) { return m >= p.from && m < p.to; })[0];
    var items = nowItems(), cur = items.filter(function (x) { return m >= x.from && m < x.to; }), soon = items.filter(function (x) { return x.from > m && x.from < m + 120; });
    var mainNow = cur.filter(function (x) { return !x.pray; })[0] || cur[0];
    var leftOf = function (x) { return x.to - m; };
    // 1) prayer
    var cd = next ? next.at * 60 - (m * 60 + sec) : 0, cdh = Math.floor(cd / 3600), cdm = Math.floor(cd % 3600 / 60), cds = cd % 60;
    var lastP = P.filter(function (p) { return p.at <= m; }).pop();
    var phase = !lastP ? "night" : lastP.en === "Fajr" ? (m - lastP.at < 80 ? "dawn" : "day") : lastP.en === "Dhuhr" ? "day" : lastP.en === "Asr" ? "gold" : lastP.en === "Maghrib" ? "dusk" : "night";
    var prayHtml = '<section class="nw nw--pray"><div class="nw__k">🕌 ' + esc(T("Prayer", "الصلاة")) + '</div><div class="nw__scene">' + masjidArt(phase) + "</div>" +
      (inPray ? '<div class="nw__big">' + esc(T(inPray.en + " now: go to the masjid", inPray.ar + " دلوقتي: روح المسجد")) + '</div><div class="nw__sub">' + esc(T("iqama ", "الإقامة ") + ap(inPray.iq)) + "</div>"
        : next ? '<div class="nw__big">' + esc(T(next.en, next.ar)) + ' <span class="nw__cd" dir="ltr">' + (cdh ? cdh + ":" : "") + ("0" + cdm).slice(-2) + ":" + ("0" + cds).slice(-2) + "</span></div>" +
          '<div class="nw__sub">' + esc(T("adhan ", "الأذان ") + ap(next.at) + " · " + T("iqama ", "الإقامة ") + ap(next.iq) + " · " + T("leave at ", "اتحرك ") + ap(next.from)) + "</div>"
        : '<div class="nw__big">' + esc(T("Isha is done. Fajr tomorrow", "خلصت العشا. الفجر بكرة")) + "</div>") +
      '<div class="nw__times">' + P.map(function (p) { return '<span class="' + (p === next ? "is-next" : m >= p.to ? "is-past" : "") + '"><b>' + esc(T(p.en, p.ar)) + "</b> " + esc(ap(p.at)) + "</span>"; }).join("") + "</div></section>";
    // 2) now: the block you are in
    var doHtml = '<section class="nw nw--do"><div class="nw__k">▶️ ' + esc(T("Now", "دلوقتي")) + "</div>" +
      (mainNow ? '<div class="nw__big" style="--cat:' + (CAT[mainNow.cat] || CAT.product).c + '"><i class="nw__dot"></i>' + esc(mainNow.title) + "</div>" +
        '<div class="nw__bar"><i data-now-bar style="width:' + Math.round((m - mainNow.from) / Math.max(1, mainNow.to - mainNow.from) * 100) + '%"></i></div>' +
        '<div class="nw__sub">' + esc(ap(mainNow.from) + " → " + ap(mainNow.to) + " · " + T(leftOf(mainNow) + " min left", "فاضل " + leftOf(mainNow) + " دقيقة")) + "</div>" +
        (Array.isArray(mainNow.items) && mainNow.items.length ? '<ul class="nw__items">' + mainNow.items.map(function (y) { return "<li>" + esc(T(y.en, y.ar)) + (y.est ? " <em>" + esc(howLong(0, y.est)) + "</em>" : "") + "</li>"; }).join("") + "</ul>" : "")
        : '<div class="nw__big">' + esc(T("Nothing planned right now", "مفيش حاجة متخططة دلوقتي")) + "</div>") + "</section>";
    // the day as cards standing on a 3D board: now in the middle, the next 2 hours lit, later dimmed;
    // it moves one card at a time (arrows, wheel, swipe) and comes back to now by itself
    var flowItems = items.filter(function (x) { return x.to > m; });
    var flowHtml = '<section class="nw nw--flow"><div class="nw__k">🧭 ' + esc(T("Now and the next 2 hours", "دلوقتي والساعتين الجايين")) +
      '<span class="fl__ctl"><button type="button" class="btn btn--ghost btn--sm" data-fl-step="-1" aria-label="' + esc(T("Previous", "اللي قبله")) + '">◀</button><button type="button" class="btn btn--ghost btn--sm" data-fl-now>' + esc(T("Now", "دلوقتي")) + '</button><button type="button" class="btn btn--ghost btn--sm" data-fl-step="1" aria-label="' + esc(T("Next", "اللي بعده")) + '">▶</button></span></div>' +
      '<div class="fl"><div class="fl__floor" aria-hidden="true"></div><div class="fl__track" tabindex="0">' + (flowItems.length ? flowItems.map(function (x, i) {
        var c = CAT[x.cat] || CAT.product, isNow = m >= x.from && m < x.to, soon = !isNow && x.from < m + 120, inMin = x.from - m;
        var tag = isNow ? T("NOW", "دلوقتي") : soon ? T("in " + (inMin >= 60 ? Math.floor(inMin / 60) + " h " + (inMin % 60 ? inMin % 60 + " min" : "") : inMin + " min"), "بعد " + (inMin >= 60 ? Math.floor(inMin / 60) + " س " + (inMin % 60 ? inMin % 60 + " د" : "") : inMin + " دقيقة")) : T("later", "بعدين");
        return '<article class="fl__card' + (isNow ? " is-now" : soon ? " is-soon" : " is-later") + '" style="--cat:' + c.c + '" data-fl="' + i + '"' + (isNow ? " data-fl-current" : "") + ">" +
          '<div class="fl__top"><span class="fl__ico">' + c.ico + '</span><span class="fl__tag">' + esc(tag) + "</span></div>" +
          '<div class="fl__time" dir="ltr">' + esc(ap(x.from)) + "<small> → " + esc(ap(x.to)) + "</small></div>" +
          '<div class="fl__title">' + esc(x.title) + "</div>" +
          '<div class="fl__foot"><span>⏱ ' + esc(howLong(x.from, x.to)) + "</span>" + (isNow ? '<i class="fl__prog"><b style="width:' + Math.round((m - x.from) / Math.max(1, x.to - x.from) * 100) + '%"></b></i>' : "") + "</div></article>";
      }).join("") : '<p class="muted">' + esc(T("The day is done.", "اليوم خلص.")) + "</p>") + "</div></div></section>";
    // 3) money
    var mo = money(), cs = function (n) { return (n < 0 ? "−" : "") + Math.round(Math.abs(n)).toLocaleString() + " Đ"; };
    var moneyHtml = '<section class="nw nw--money"><div class="nw__k">💰 ' + esc(T("Money today", "فلوس النهارده")) + ' <a href="/finance" class="nw__link">' + esc(T("Open Floosy ↗", "افتح فلوسي ↗")) + "</a></div>" +
      (LOCAL ? '<div class="nw__left"><span class="nw__money-art">' + moneyArt(false) + '</span><p class="muted">' + esc(T("Floosy works on the live site.", "فلوسي شغالة على الموقع نفسه.")) + "</p></div>" : !mo ? '<p class="muted">' + esc(FIN.err || T("Loading Floosy…", "بحمّل فلوسي…")) + "</p>" :
        '<div class="nw__left ' + (mo.left < 0 ? "is-neg" : mo.left < mo.max * 0.25 ? "is-low" : "") + '"><span class="nw__money-art">' + moneyArt(mo.left < 0) + "</span><small>" + esc(T("Left to spend today", "فاضل تصرف النهارده")) + "</small><strong dir=\"ltr\">" + esc(cs(mo.left)) + "</strong>" +
          "<em>" + esc(T("max today ", "أقصى النهارده ") + cs(mo.max) + " · " + T("spent ", "اتصرف ") + cs(mo.spent) + (mo.income ? " · " + T("in ", "دخل ") + cs(mo.income) : "")) + "</em>" +
          (mo.left < 0 ? '<em class="nw__warn">⚠️ ' + esc(T("Over by " + cs(-mo.left) + ": it comes out of the next " + (mo.daysLeft - 1) + " days. Tomorrow's max is now " + cs(mo.tomorrow) + ".", "زيادة " + cs(-mo.left) + ": هتتخصم من الـ" + (mo.daysLeft - 1) + " يوم الجايين. أقصى بكرة بقى " + cs(mo.tomorrow) + ".")) + "</em>"
            : '<em>' + esc(T("If you stop here, tomorrow's max is ", "لو وقفت هنا، أقصى بكرة ") + cs(mo.tomorrow)) + "</em>") + "</div>" +
        '<form class="nw__form" data-money><div class="tp__tabs"><button type="button" data-mt="expense" class="' + (FIN.mt !== "income" ? "is-on" : "") + '">− ' + esc(T("Expense", "مصروف")) + '</button><button type="button" data-mt="income" class="' + (FIN.mt === "income" ? "is-on" : "") + '">+ ' + esc(T("Income", "دخل")) + "</button></div>" +
          '<input name="amount" type="number" inputmode="decimal" min="0" step="any" placeholder="' + esc(T("Amount", "المبلغ")) + '" required>' +
          '<select name="cur">' + ["AED", "EGP", "USD", "EUR", "SAR"].filter(function (c) { return c === "AED" || (FIN.S.rates && FIN.S.rates[c] != null); }).map(function (c) { return "<option>" + c + "</option>"; }).join("") + "</select>" +
          (FIN.mt !== "income" ? '<select name="bucket"><option value="essentials">' + esc(T("🍞 Daily / essentials", "🍞 يومي / أساسيات")) + '</option><option value="reward">' + esc(T("🎉 Fun money", "🎉 فلوس حرّة")) + "</option></select>" : "") +
          '<input name="note" type="text" maxlength="80" placeholder="' + esc(T("What for? (optional)", "على إيه؟ (اختياري)")) + '">' +
          '<button class="btn btn--primary btn--sm" type="submit">' + esc(FIN.mt === "income" ? T("Add income", "ضيف دخل") : T("Add expense", "ضيف مصروف")) + "</button>" +
          (FIN.last ? '<button type="button" class="btn btn--ghost btn--sm" data-fin-undo>↶ ' + esc(T("Undo", "تراجع")) + "</button>" : "") + "</form>") + "</section>";
    // 4) quick meeting
    var tz = ""; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) {}
    var meetHtml = '<section class="nw nw--meet"><div class="nw__k">🤝 ' + esc(T("Quick meeting", "ميعاد سريع")) + "</div>" +
      (LOCAL ? '<p class="muted">' + esc(T("Meetings are added on the live site.", "المواعيد بتتضاف على الموقع نفسه.")) + "</p>" :
        '<form class="nw__form" data-meetnow><select name="client" required><option value="">' + esc(CLIENTS ? T("Client…", "العميل…") : T("Loading clients…", "بحمّل العملاء…")) + "</option>" + (CLIENTS || []).map(function (c) { return '<option value="' + c.id + '">' + esc(c.name) + "</option>"; }).join("") + "</select>" +
        '<input name="date" type="date" value="' + iso(new Date()) + '" required><input name="time" type="time" required><select name="dur"><option value="30">30 min</option><option value="45">45 min</option><option value="60" selected>1 h</option><option value="90">1 h 30</option></select>' +
        '<input name="topic" type="text" maxlength="120" placeholder="' + esc(T("Topic (optional)", "الموضوع (اختياري)")) + '"><button class="btn btn--primary btn--sm" type="submit">' + esc(T("Add meeting", "ضيف الميعاد")) + "</button></form>" +
        '<p class="muted nw__hint">' + esc(T("It goes to that client's page, into Today/Tomorrow with 30 min of prep, and to Google Calendar.", "بيروح لصفحة العميل، وللنهارده/بكرة ومعاه نص ساعة تحضير، ولجوجل كالندر.")) + "</p>") + "</section>";
    // 5) the board (whiteboard: notes, text, pen, shapes, eraser, Pomodoro timers)
    var page = nowHost.getAttribute("data-layout") === "page";
    var notesHtml = page ? "" : boardHtml(false);
    var calHtml = page ? calDay(items, m) : "";
    var fl = nowHost.querySelector(page ? ".cl" : ".fl__track"), keepScroll = fl ? (page ? fl.scrollTop : fl.scrollLeft) : null;
    if (page) {
      // one full-screen board: the day's cards (prayer, now, today, money, meeting) sit on it with the
      // notes, drawings and Pomodoros; drag a card by its title, zoom and pan like the rest
      var WG = boardWidgets(), wcard = function (k, html) { var g = WG[k]; if (g.hidden) return ""; return '<div class="bw bw--' + k + (g.locked ? " is-locked" : "") + '" data-w="' + k + '" style="left:' + g.x + "px;top:" + g.y + "px;width:" + g.w + "px;z-index:" + (g.z || 0) + '">' + html +
        '<button type="button" class="bw__hide" data-whide="' + k + '" title="' + esc(T("Hide this card (bring it back from 🧩 Cards)", "اخفي الكارت (ترجّعه من 🧩 الكروت)")) + '">✕</button>' +
        '<button type="button" class="bw__lock" data-wlock="' + k + '" title="' + esc(g.locked ? T("Locked: tap to unlock", "مقفول: دوس تفتحه") : T("Lock in place", "اقفله مكانه")) + '">' + (g.locked ? "🔒" : "🔓") + "</button></div>"; };
      var head = '<h2>⏱️ ' + esc(T("Now", "دلوقتي")) + ' <small class="muted" data-now-clock>' + esc(ap(m)) + '</small></h2><span class="nwp__nav"><a class="btn btn--ghost btn--sm" href="/time">⏱ ' + esc(T("Time", "الوقت")) + '</a><a class="btn btn--ghost btn--sm" href="/admin">← ' + esc(T("Home", "الرئيسية")) + "</a></span>";
      var hiddenW = Object.keys(WG).filter(function (k) { return WG[k].hidden; }), WNAMES = { pray: T("🕌 Prayer", "🕌 الصلاة"), rem: T("⏰ Remind me", "⏰ فكّرني"), arc: T("🗄️ Archive", "🗄️ الأرشيف"), do: T("▶️ Now", "▶️ دلوقتي"), cal: T("📅 Today", "📅 النهارده"), money: T("💰 Money", "💰 الفلوس"), meet: T("🤝 Meeting", "🤝 ميعاد"), clock: T("🕰️ World clock", "🕰️ ساعة العالم") };
      if (isMainTab()) head += '<span class="wcards"><button type="button" class="btn btn--ghost btn--sm" data-wcards>🧩 ' + esc(T("Cards", "الكروت")) + (hiddenW.length ? " (" + hiddenW.length + ")" : "") + "</button>" +
        (cardsOpen ? '<span class="wcards__menu">' + (hiddenW.length ? hiddenW.map(function (k) { return '<button type="button" data-wshow="' + k + '">＋ ' + esc(WNAMES[k] || k) + "</button>"; }).join("") : '<em>' + esc(T("All cards are showing.", "كل الكروت ظاهرة.")) + "</em>") + "</span>" : "") + "</span>";
      head += '<a class="btn btn--ghost btn--sm nw__notion" href="https://app.notion.com/p/awasisai/Workstation-75dde5a5cb184f0abc1aab133d9deb59" target="_blank" rel="noopener">📓 Notion</a>' +
        '<button type="button" class="btn btn--ghost btn--sm" data-theme-tg title="' + esc(T("Light / dark", "فاتح / غامق")) + '">' + (document.documentElement.getAttribute("data-theme") === "light" ? "🌙" : "☀️") + "</button>" +
        '<button type="button" class="btn btn--ghost btn--sm" data-snd title="' + esc(T("Sounds", "الأصوات")) + '">' + (SFX ? "🔊" : "🔇") + "</button>" +
        (sndOpen ? '<div class="sndp nw__form"><label class="al-on"><input type="checkbox" data-sfx-on' + (SFX ? " checked" : "") + "> 🔊 " + esc(T("Sound effects (clicks, coins, notes)", "مؤثرات صوتية (كليك، فلوس، نوتس)")) + "</label>" + alertBar() + "</div>" : "");
      nowHost.innerHTML = boardHtml("full", isMainTab() ? wcard("pray", prayHtml) + wcard("rem", remHtml()) + wcard("arc", arcHtml()) + wcard("do", doHtml) + wcard("cal", calHtml) + wcard("money", moneyHtml) + wcard("meet", meetHtml) + wcard("clock", clockHtml()) : "", head);
      setTimeout(selBar, 0);
      return calSetup(keepScroll);
    }
    nowHost.innerHTML = '<div class="card__head week__head"><h2>⏱️ ' + esc(T("Now", "دلوقتي")) + ' <small class="muted" data-now-clock>' + esc(ap(m)) + '</small></h2><span class="muted week__status">' + esc(status) + "</span></div>" +
      '<div class="nw__grid">' + prayHtml + doHtml + "</div>" + flowHtml + '<div class="nw__grid">' + moneyHtml + meetHtml + "</div>" + notesHtml;
    // back to where the cards were, or to now if you have not moved them for a while
    flowSetup(keepScroll);
  }
  var NBS = (function () { try { return JSON.parse(localStorage.getItem("now.board") || "null") || {}; } catch (e) { return {}; } })();
  if (NBS.z > 0) NBS = { main: NBS };   // one view before tabs → the Now tab's view
  var NB = NBS.main || {};
  if (!(NB.z > 0)) NB = { x: 0, y: 0, z: 1 };
  var ZMIN = 0.08, ZMAX = 8;
  function nbSave() { try { NBS[W && W.board && W.board.cur || "main"] = NB; localStorage.setItem("now.board", JSON.stringify(NBS)); } catch (e) {} }
  function nbApply() { var pl = nowHost.querySelector(".nb__plane"); if (pl) pl.style.transform = "translate(" + NB.x + "px," + NB.y + "px) scale(" + NB.z + ")"; var f = nowHost.querySelector("[data-nb-fit]"); if (f) f.textContent = Math.round(NB.z * 100) + "%"; }
  // auto arrange: the day's cards back in their three columns, notes/timers/text in a neat grid to
  // the right, drawings kept together under them; then zoom to fit the screen (undo brings it back)
  function bArrange() {
    var B = board(), R = boardRoot(); bSnap();
    if (isMainTab()) { var old = R.widgets || {}; R.widgets = JSON.parse(JSON.stringify(WDEF)); R.widgetsV = 3; Object.keys(old).forEach(function (k) { if (old[k] && old[k].locked) R.widgets[k] = old[k]; }); }
    var X0 = isMainTab() ? 1210 : 20, COLS = 3, GAP = 24, x = X0, y = 20, rowH = 0, col = 0, maxX = X0;
    var size = function (it) { var el = nowHost.querySelector('.nb__plane [data-item="' + it.id + '"]'); return el ? [el.offsetWidth || 220, el.offsetHeight || 180] : [220, 180]; };
    B.items.filter(function (it) { return !it.locked && /^(note|timer|text)$/.test(it.type); }).sort(function (a, b) { return (a.type === "timer") - (b.type === "timer") || a.y - b.y || a.x - b.x; }).forEach(function (it) {
      var sz = size(it);
      if (col === COLS) { col = 0; x = X0; y += rowH + GAP; rowH = 0; }
      it.x = x; it.y = y; x += Math.max(sz[0], 200) + GAP; maxX = Math.max(maxX, x); rowH = Math.max(rowH, sz[1]); col++;
    });
    var inkTop = y + rowH + (rowH ? GAP * 2 : 0);
    var ink = B.items.filter(function (it) { return !it.locked && /^(path|rect|ellipse|arrow)$/.test(it.type); });
    if (ink.length) {
      var minX = 1e9, minY = 1e9;
      ink.forEach(function (it) {
        var xs = [it.x], ys = [it.y];
        if (it.pts) it.pts.forEach(function (q) { xs.push(it.x + q[0]); ys.push(it.y + q[1]); }); else { xs.push(it.x + (it.dx || 0)); ys.push(it.y + (it.dy || 0)); }
        minX = Math.min(minX, Math.min.apply(null, xs)); minY = Math.min(minY, Math.min.apply(null, ys));
      });
      var sx = X0 - minX, sy = inkTop - minY; ink.forEach(function (it) { it.x += sx; it.y += sy; });
    }
    save(); renderNow(); if (isMainTab()) { stackCol3(); save(); } setTimeout(nbFit, 30);
  }
  /* Export the open page as an image or a PDF: everything on it is drawn onto a canvas from the
     page itself (boxes, colours, every word where it sits, the ink, the drawings), so it looks like
     the board and works in Safari on iPad too. */
  function bExport(fmt) {
    var v = nowHost.querySelector("[data-nb]"), pl = v && v.querySelector(".nb__plane"); if (!pl) return;
    var vr = v.getBoundingClientRect(), toP = function (r) { return { x: (r.left - vr.left - NB.x) / NB.z, y: (r.top - vr.top - NB.y) / NB.z, w: r.width / NB.z, h: r.height / NB.z }; };
    var parts = [].slice.call(pl.children).filter(function (el) { return !el.classList.contains("nb__ink"); });
    var x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, grow = function (b) { if (!b.w && !b.h) return; x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); };
    parts.forEach(function (el) { grow(toP(el.getBoundingClientRect())); });
    [].forEach.call(pl.querySelectorAll(".nb__ink [data-item]"), function (el) { grow(toP(el.getBoundingClientRect())); });
    if (x1 < x0) { note(T("This page is empty.", "الصفحة دي فاضية.")); return; }
    var PAD = 40; x0 -= PAD; y0 -= PAD; x1 += PAD; y1 += PAD;
    var W0 = x1 - x0, H0 = y1 - y0, S = Math.min(3, Math.sqrt(15e6 / (W0 * H0)));
    var cv = document.createElement("canvas"); cv.width = Math.round(W0 * S); cv.height = Math.round(H0 * S);
    var c = cv.getContext("2d");
    // the svg pictures (masjid, coins) as images first
    var arts = [].slice.call(pl.querySelectorAll(".bw svg"));
    Promise.all(arts.map(function (svg) {
      return new Promise(function (ok) {
        var cl = svg.cloneNode(true), src = svg.querySelectorAll("*"), dst = cl.querySelectorAll("*");
        for (var i = 0; i < src.length; i++) { var cs0 = getComputedStyle(src[i]); if (src[i].tagName === "stop") dst[i].setAttribute("stop-color", cs0.stopColor); else if (src[i].getAttribute("class")) { dst[i].setAttribute("fill", cs0.fill); dst[i].setAttribute("opacity", cs0.opacity); } }
        cl.setAttribute("xmlns", "http://www.w3.org/2000/svg"); var b = svg.getBoundingClientRect(); cl.setAttribute("width", b.width); cl.setAttribute("height", b.height);
        var im = new Image(); im.onload = function () { ok({ svg: svg, im: im }); }; im.onerror = function () { ok(null); };
        im.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(cl));
      });
    })).then(function (imgs) {
      var IM = new Map(); imgs.forEach(function (q) { if (q) IM.set(q.svg, q.im); });
      draw(true);
      var done = function (blob) {
        var name = (board().name || "board").replace(/[^\w؀-ۿ -]+/g, "").trim() + " " + iso(new Date());
        if (fmt === "pdf") blob = pdfFromJpeg(cv, W0 * 0.75, H0 * 0.75);
        var a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name + "." + fmt; document.body.appendChild(a); a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000); sfx("page");
      };
      try { cv.toBlob(function (b) { done(b); }, "image/png"); }
      catch (err) { IM = new Map(); draw(false); cv.toBlob(function (b) { done(b); }, "image/png"); }   // a browser that will not mix svg pictures in
      function col(cs, prop) { var v0 = cs[prop]; return v0 && !/rgba\(0, 0, 0, 0\)|transparent/.test(v0) ? v0 : null; }
      function firstGrad(bg) { var m = (bg || "").match(/rgba?\([^)]+\)|#[0-9a-fA-F]{3,8}/g) || []; for (var i = 0; i < m.length; i++) if (!/rgba\([^)]*,\s*0(\.0+)?\)/.test(m[i])) return m[i]; return null; }
      function rr(x, y, w, h, r) { r = Math.min(r, w / 2, h / 2); c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
      function box(el, alpha) {
        var cs = getComputedStyle(el); if (cs.display === "none" || cs.visibility === "hidden") return;
        if (el.matches(".bt, .nb__hint, .nt__bar .nt__c, script")) return;
        alpha *= +cs.opacity || 1;
        if (el.tagName === "svg") { var im = IM.get(el); if (im) { var b0 = toP(el.getBoundingClientRect()); c.globalAlpha = alpha; c.drawImage(im, b0.x, b0.y, b0.w, b0.h); } return; }
        var b = toP(el.getBoundingClientRect()), fill = col(cs, "backgroundColor") || firstGrad(cs.backgroundImage), rad = parseFloat(cs.borderTopLeftRadius) || 0;
        if (fill && b.w > 1 && b.h > 1) {
          c.globalAlpha = alpha; c.save();
          if (cs.boxShadow && cs.boxShadow !== "none" && b.w > 60) { c.shadowColor = "rgba(0,0,0,.35)"; c.shadowBlur = 18 * S; c.shadowOffsetY = 8 * S; }
          c.fillStyle = fill; rr(b.x, b.y, b.w, b.h, rad); c.fill(); c.restore();
        }
        var bl = parseFloat(cs.borderLeftWidth) || 0; if (bl >= 2 && col(cs, "borderLeftColor")) { c.globalAlpha = alpha; c.fillStyle = cs.borderLeftColor; c.fillRect(b.x, b.y, bl, b.h); }
        if (el.tagName === "TEXTAREA" || el.tagName === "INPUT") { textLines(el.value || "", b, cs, alpha); return; }
        var clip = cs.overflowX !== "visible" || cs.overflowY !== "visible";   // a scrolled box shows only what is inside it
        if (clip) { c.save(); rr(b.x, b.y, b.w, b.h, rad); c.clip(); }
        [].forEach.call(el.childNodes, function (n) {
          if (n.nodeType === 3) { if (n.nodeValue.trim()) words(n, cs, alpha); }
          else if (n.nodeType === 1) box(n, alpha);
        });
        if (clip) c.restore();
      }
      function font(cs) { return cs.fontStyle + " " + cs.fontWeight + " " + cs.fontSize + " " + cs.fontFamily; }
      function words(n, cs, alpha) {
        c.globalAlpha = alpha; c.fillStyle = cs.color; c.font = font(cs); c.textBaseline = "alphabetic"; c.direction = cs.direction || "ltr"; c.textAlign = "left";
        var fs = parseFloat(cs.fontSize), txt = n.nodeValue, re = /\S+/g, m, rg = document.createRange();
        if (cs.textTransform === "uppercase") txt = txt.toUpperCase();
        while ((m = re.exec(n.nodeValue))) {
          rg.setStart(n, m.index); rg.setEnd(n, m.index + m[0].length);
          var rs = rg.getClientRects(); if (!rs.length) continue;
          var b = toP(rs[0]); if (b.w < 0.5) continue;
          c.fillText(txt.substr(m.index, m[0].length), b.x, b.y + (b.h - fs) / 2 + fs * 0.82, b.w + 2);
        }
      }
      function textLines(val, b, cs, alpha) {
        c.globalAlpha = alpha; c.fillStyle = cs.color; c.font = font(cs); c.textBaseline = "top";
        var fs = parseFloat(cs.fontSize), lh = parseFloat(cs.lineHeight) || fs * 1.35, padL = parseFloat(cs.paddingLeft) || 0, padT = parseFloat(cs.paddingTop) || 0, maxW = b.w - padL * 2, y = b.y + padT;
        String(val).split("\n").forEach(function (para) {
          var line = ""; para.split(/(\s+)/).forEach(function (w) { var t = line + w; if (c.measureText(t).width > maxW && line) { if (y + lh <= b.y + b.h) c.fillText(line, b.x + padL, y); y += lh; line = w.trimStart(); } else line = t; });
          if (y + lh <= b.y + b.h + 2) c.fillText(line, b.x + padL, y); y += lh;
        });
      }
      function draw(withArt) {
        if (!withArt) IM = new Map();
        c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1;
        var g = c.createLinearGradient(0, 0, 0, cv.height); g.addColorStop(0, "#13203f"); g.addColorStop(1, "#0e1832"); c.fillStyle = g; c.fillRect(0, 0, cv.width, cv.height);
        c.setTransform(S, 0, 0, S, -x0 * S, -y0 * S);
        c.fillStyle = "rgba(244,237,224,.16)"; for (var gx = Math.ceil(x0 / 22) * 22; gx < x1; gx += 22) for (var gy = Math.ceil(y0 / 22) * 22; gy < y1; gy += 22) c.fillRect(gx - 0.75, gy - 0.75, 1.5, 1.5);
        // ink under the cards (highlighter lowest), then cards / notes / text / timers by their z
        var its = board().items.filter(function (x) { return /^(path|rect|ellipse|arrow)$/.test(x.type); }).sort(function (a, b) { return (a.z || 0) - (b.z || 0); });
        its.forEach(function (it) {
          var el = pl.querySelector('.nb__ink [data-item="' + it.id + '"]'); if (!el) return;
          var d = el.getAttribute("d"), cs = getComputedStyle(el); c.save(); c.globalAlpha = +cs.opacity * (parseFloat(cs.strokeOpacity) || 1);
          if (el.tagName === "path") { c.translate(it.x, it.y); var P = new Path2D(d);
            if (el.classList.contains("bi--fill")) { c.fillStyle = it.color; c.fill(P); } else { c.strokeStyle = it.color; c.lineWidth = +el.getAttribute("stroke-width"); c.lineCap = "round"; c.lineJoin = "round"; c.stroke(P); } }
          else { c.strokeStyle = it.color; c.lineWidth = it.w || 3; c.beginPath();
            if (it.type === "rect") rr(Math.min(it.x, it.x + it.dx), Math.min(it.y, it.y + it.dy), Math.abs(it.dx), Math.abs(it.dy), 10);
            else c.ellipse(it.x + it.dx / 2, it.y + it.dy / 2, Math.abs(it.dx / 2), Math.abs(it.dy / 2), 0, 0, Math.PI * 2);
            c.stroke(); }
          c.restore();
        });
        parts.slice().sort(function (a, b) { return (parseInt(a.style.zIndex) || 0) - (parseInt(b.style.zIndex) || 0); }).forEach(function (el) { box(el, 1); });
      }
    });
  }
  // a one-page PDF holding the board as a JPEG (no library needed)
  function pdfFromJpeg(cv, pw, ph) {
    var b64 = cv.toDataURL("image/jpeg", 0.92).split(",")[1], bin = atob(b64), img = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) img[i] = bin.charCodeAt(i);
    var enc = function (t) { var u = new Uint8Array(t.length); for (var k = 0; k < t.length; k++) u[k] = t.charCodeAt(k) & 255; return u; };
    var W = pw.toFixed(2), H = ph.toFixed(2), content = "q " + W + " 0 0 " + H + " 0 0 cm /Im0 Do Q";
    var chunks = [], off = [], len = 0, push = function (u) { chunks.push(u); len += u.length; };
    push(enc("%PDF-1.4\n"));
    var obj = function (n, body) { off[n] = len; push(enc(n + " 0 obj\n" + body + "\nendobj\n")); };
    obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
    obj(2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
    obj(3, "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + W + " " + H + "] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>");
    off[4] = len; push(enc("4 0 obj\n<< /Type /XObject /Subtype /Image /Width " + cv.width + " /Height " + cv.height + " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length " + img.length + " >>\nstream\n")); push(img); push(enc("\nendstream\nendobj\n"));
    obj(5, "<< /Length " + content.length + " >>\nstream\n" + content + "\nendstream");
    var xref = len, x = "xref\n0 6\n0000000000 65535 f \n"; for (var n = 1; n <= 5; n++) x += ("000000000" + off[n]).slice(-10) + " 00000 n \n";
    push(enc(x + "trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n" + xref + "\n%%EOF"));
    return new Blob(chunks, { type: "application/pdf" });
  }
  // fit everything on the board (cards, notes, drawings, timers) to the screen
  function nbFit() {
    var v = nowHost.querySelector("[data-nb]"), pl = v && v.querySelector(".nb__plane"); if (!pl) return;
    var vr = v.getBoundingClientRect(), x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    [].forEach.call(pl.querySelectorAll(".bw, .nt, .btx, .pm3, .nb__ink [data-item]"), function (el) {
      var r = el.getBoundingClientRect(); if (!r.width) return;
      x0 = Math.min(x0, r.left); y0 = Math.min(y0, r.top); x1 = Math.max(x1, r.right); y1 = Math.max(y1, r.bottom);
    });
    if (x1 < x0) { NB = { x: 0, y: 0, z: 1 }; nbApply(); return nbSave(); }
    // back to plane units, then scale to fit with a margin (and room for the toolbar at the bottom)
    var px0 = (x0 - vr.left - NB.x) / NB.z, py0 = (y0 - vr.top - NB.y) / NB.z, pw = (x1 - x0) / NB.z, ph = (y1 - y0) / NB.z;
    var z = Math.max(ZMIN, Math.min(1.2, Math.min((vr.width - 40) / pw, (vr.height - 90) / ph)));
    NB = { z: z, x: Math.round((vr.width - pw * z) / 2 - px0 * z), y: Math.round(20 - py0 * z) };
    nbGlide(); nbApply(); nbSave();
  }
  function nbZoom(f, cx, cy, live) {
    var z = Math.max(ZMIN, Math.min(ZMAX, NB.z * f)), k = z / NB.z;
    NB.x = cx - (cx - NB.x) * k; NB.y = cy - (cy - NB.y) * k; NB.z = z;
    if (!live) nbGlide(); nbApply(); if (!live) nbSave();
  }
  function nbGlide() { var pl = nowHost.querySelector(".nb__plane"); if (!pl) return; pl.classList.add("is-glide"); clearTimeout(nbGlide.t); nbGlide.t = setTimeout(function () { pl.classList.remove("is-glide"); }, 260); }
  /* The day standing in 3D, like a Google Calendar day: blocks by their real time, hours down
     the side, a red line for now, the next 2 hours lit. It moves 30 minutes per wheel notch,
     arrow key or button, and goes back to now by itself after 20 seconds. */
  var CAL_PX = 2.2, calMoved = 0, calLock = 0, calStart = 0;
  function calDay(items, m) {
    var evs = items.filter(function (x) { return x.to > x.from; });
    var d0 = Math.floor(Math.min(evs.length ? evs[0].from : m, m - 60) / 60) * 60, d1 = Math.ceil(Math.max.apply(null, evs.map(function (x) { return x.to; }).concat([m + 180])) / 60) * 60;
    d0 = Math.max(0, d0); d1 = Math.min(1440, d1); calStart = d0;
    var Y = function (t) { return ((t - d0) * CAL_PX).toFixed(1); };
    // side by side when blocks overlap (a prayer inside a work block, a meeting)
    var lanes = [], cluster = [], clEnd = -1, out = [];
    var flush = function () { var n = cluster.reduce(function (a, e) { return Math.max(a, e.lane + 1); }, 1); cluster.forEach(function (e) { e.n = n; }); cluster = []; lanes = []; };
    evs.slice().sort(function (a, b) { return a.from - b.from || b.to - a.to; }).forEach(function (e) {
      if (e.from >= clEnd) { flush(); clEnd = -1; }
      var l = 0; while (lanes[l] > e.from) l++; lanes[l] = e.to;
      var o = { e: e, lane: l }; cluster.push(o); out.push(o); clEnd = Math.max(clEnd, e.to);
    });
    flush();
    var hours = ""; for (var h = d0; h <= d1; h += 60) hours += '<div class="cl__hr" style="top:' + Y(h) + 'px"><span>' + esc(ap(h).replace(":00", "")) + "</span></div>";
    var snaps = ""; for (var t = d0; t < d1; t += 30) snaps += '<i class="cl__snap" style="top:' + Y(t) + 'px"></i>';
    var evHtml = out.map(function (o) {
      var e = o.e, c = CAT[e.cat] || CAT.product, isNow = m >= e.from && m < e.to, past = e.to <= m, soon = !isNow && !past && e.from < m + 120;
      var h = Math.max(22, (e.to - e.from) * CAL_PX - 3), w = 100 / o.n;
      return '<div class="cl__ev ' + (isNow ? "is-now" : past ? "is-past" : soon ? "is-soon" : "is-later") + (h < 44 ? " is-short" : "") + '" style="--cat:' + c.c + ";top:" + Y(e.from) + "px;height:" + h.toFixed(1) + "px;left:calc(" + (o.lane * w) + "% + 2px);width:calc(" + w + '% - 4px)">' +
        '<b dir="ltr">' + esc(ap(e.from)) + " – " + esc(ap(e.to)) + "</b><span>" + (/^[\u0000-\u024F\u0600-\u06FF]/.test(e.title) ? c.ico + " " : "") + esc(e.title) + "</span>" +
        (isNow ? '<i class="cl__prog"><em style="width:' + Math.round((m - e.from) / Math.max(1, e.to - e.from) * 100) + '%"></em></i>' : "") + "</div>";
    }).join("");
    return '<section class="nw nw--cal"><div class="nw__k">📅 ' + esc(T("Today", "النهارده")) + " · " + esc(T("now and the next 2 hours", "دلوقتي والساعتين الجايين")) +
      '<span class="fl__ctl"><button type="button" class="btn btn--ghost btn--sm" data-cl-step="-1" aria-label="' + esc(T("Earlier", "قبل")) + '">▲</button><button type="button" class="btn btn--ghost btn--sm" data-cl-now>' + esc(T("Now", "دلوقتي")) + '</button><button type="button" class="btn btn--ghost btn--sm" data-cl-step="1" aria-label="' + esc(T("Later", "بعد")) + '">▼</button></span></div>' +
      '<div class="cl" tabindex="0"><div class="cl__plane" style="height:' + ((d1 - d0) * CAL_PX).toFixed(0) + 'px">' + hours + snaps +
        '<div class="cl__win" style="top:' + Y(m) + "px;height:" + (120 * CAL_PX).toFixed(0) + 'px"><span>' + esc(T("next 2 h", "الساعتين الجايين")) + "</span></div>" +
        '<div class="cl__lanes">' + evHtml + "</div>" +
        '<div class="cl__now" style="top:' + Y(m) + 'px"><span>' + esc(ap(m)) + "</span></div></div></div>" +
      '<div class="wb__tray" aria-hidden="true"><i style="--mk:#FF6B5B"></i><i style="--mk:#4F7CFF"></i><i style="--mk:#3AA682"></i><b></b></div></section>';
  }
  function calSetup(keep) {
    var cl = nowHost.querySelector(".cl"); if (!cl) return;
    var now = new Date(), m = now.getHours() * 60 + now.getMinutes();
    cl.style.scrollBehavior = "auto";   // a redraw lands in place, no slide up from 5 AM
    if (keep != null && Date.now() - calMoved < 20000) cl.scrollTop = keep;
    else cl.scrollTop = Math.max(0, (m - calStart) * CAL_PX - 50);
    cl.style.scrollBehavior = "";
    // drawn while the page was still hidden: centre on now once it can scroll
    if (keep == null) (function retry(n) {
      var want = Math.max(0, (m - calStart) * CAL_PX - 50);
      if (!cl.isConnected || calMoved || Math.abs(cl.scrollTop - want) < 4 || n > 20) return;
      if (cl.clientHeight) { cl.style.scrollBehavior = "auto"; cl.scrollTop = want; cl.style.scrollBehavior = ""; }
      setTimeout(function () { retry(n + 1); }, 150);
    })(0);
    cl.addEventListener("wheel", function () { calMoved = Date.now(); }, { passive: true });
    cl.addEventListener("keydown", function (e) { if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); calMoved = Date.now(); cl.scrollBy({ top: (e.key === "ArrowDown" ? 1 : -1) * 30 * CAL_PX, behavior: "smooth" }); } });
    cl.addEventListener("pointerdown", function () { calMoved = Date.now(); });
    cl.addEventListener("touchmove", function () { calMoved = Date.now(); }, { passive: true });
  }
  var flowMoved = 0, flowLock = 0;
  function flowApply() {
    var tr = nowHost.querySelector(".fl__track"); if (!tr) return;
    var mid = tr.scrollLeft + tr.clientWidth / 2;
    [].forEach.call(tr.children, function (c) {
      if (!c.classList || !c.classList.contains("fl__card")) return;
      var d = (c.offsetLeft + c.offsetWidth / 2 - mid) / (c.offsetWidth + 16), a = Math.max(-3, Math.min(3, d));
      c.style.transform = "perspective(900px) translateZ(" + (-Math.abs(a) * 70) + "px) rotateY(" + (-a * 28) + "deg) scale(" + (1 - Math.min(0.25, Math.abs(a) * 0.08)) + ")";
      c.style.zIndex = String(10 - Math.round(Math.abs(a)));
      c.style.opacity = String(Math.max(0.35, 1 - Math.abs(a) * 0.18));
    });
  }
  function flowTo(card, smooth) {
    var tr = nowHost.querySelector(".fl__track"); if (!tr || !card) return;
    tr.scrollTo({ left: card.offsetLeft + card.offsetWidth / 2 - tr.clientWidth / 2, behavior: smooth ? "smooth" : "auto" });
  }
  function flowSetup(keep) {
    var tr = nowHost.querySelector(".fl__track"); if (!tr) return;
    if (keep != null && Date.now() - flowMoved < 20000) tr.scrollLeft = keep;
    else flowTo(tr.querySelector("[data-fl-current]") || tr.querySelector(".fl__card"), false);
    flowApply();
    tr.addEventListener("scroll", function () { flowApply(); }, { passive: true });
    // the wheel moves exactly one card per notch
    tr.addEventListener("wheel", function (e) {
      if (Math.abs(e.deltaY) < Math.abs(e.deltaX) && Math.abs(e.deltaX) < 4) return;
      e.preventDefault(); if (Date.now() - flowLock < 320) return; flowLock = Date.now();
      flowStep((e.deltaY || e.deltaX) > 0 ? 1 : -1);
    }, { passive: false });
    tr.addEventListener("keydown", function (e) { if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); flowStep(e.key === "ArrowRight" ? 1 : -1); } });
    tr.addEventListener("pointerdown", function () { flowMoved = Date.now(); });
  }
  function flowStep(dir) {
    var tr = nowHost.querySelector(".fl__track"); if (!tr) return;
    flowMoved = Date.now();
    var mid = tr.scrollLeft + tr.clientWidth / 2, cards = [].slice.call(tr.querySelectorAll(".fl__card")), best = 0, bd = 1e9;
    cards.forEach(function (c, i) { var d = Math.abs(c.offsetLeft + c.offsetWidth / 2 - mid); if (d < bd) { bd = d; best = i; } });
    flowTo(cards[Math.max(0, Math.min(cards.length - 1, best + dir))], true);
  }
  // every second: the clock, the prayer countdown and the progress bars, without redrawing
  var nowMin = -1;
  function tickNow() {
    if (!nowHost || !W) return;
    boardTick(); remTick(); clockTick();
    var now = new Date(), m = now.getHours() * 60 + now.getMinutes();
    if (m !== nowMin) { nowMin = m; return renderNow(); }
    var cdEl = nowHost.querySelector(".nw__cd"); if (!cdEl) return;
    var next = prayers(todayDow).filter(function (p) { return p.at > m; })[0]; if (!next) return;
    var cd = next.at * 60 - (m * 60 + now.getSeconds()), h = Math.floor(cd / 3600), mm = Math.floor(cd % 3600 / 60), ss = cd % 60;
    cdEl.textContent = (h ? h + ":" : "") + ("0" + mm).slice(-2) + ":" + ("0" + ss).slice(-2);
  }
  /* ================= the board (Miro-like whiteboard on /now) =================
     One list of items in W.board.items, saved with the week: sticky notes, text, pen ink, shapes
     (box, circle, arrow) and 3D Pomodoro timers. Every item has x, y on the board; ink points and
     shape sizes are relative to that, so moving is just x, y. Tools: select/move (V), note (N),
     text (T), pen (P), box (R), circle (O), arrow (A), eraser (E), timer; Delete removes what is
     selected, ⌘/Ctrl+Z undoes, drag the empty board to move around, ⌘/Ctrl + wheel to zoom. */
  var BT = { tool: "select", color: "#FF6B5B", width: 3, sel: null, pen: (function () { try { return localStorage.getItem("now.pen") || "fountain"; } catch (e) { return "fountain"; } })() };
  var PENS = [["fountain", "🖋️", "Fountain pen", "قلم حبر"], ["ball", "🖊️", "Ballpoint", "قلم جاف"], ["brush", "🖌️", "Brush pen", "قلم فرشاة"], ["hl", "🖍️", "Highlighter", "هايلايتر"]];
  var BCOLORS = ["#14213D", "#FF6B5B", "#3AA682", "#4F7CFF", "#F9B233", "#B48EE8", "#F4EDE0"];
  var BTOOLS = [["select", "🖐️", "V", "Select and move"], ["note", "🗒️", "N", "Sticky note"], ["text", "🔤", "T", "Text"], ["pen", "✏️", "P", "Pen"],
    ["rect", "▭", "R", "Box"], ["ellipse", "◯", "O", "Circle"], ["arrow", "↗", "A", "Arrow"], ["eraser", "🧽", "E", "Eraser"]];
  var undoStack = [];
  // the board has tabs (pages): the first, "Now", carries the day's cards; the others are blank pages
  function boardRoot() {
    if (!W.board) W.board = {};
    if (!Array.isArray(W.board.tabs)) {
      var items = Array.isArray(W.board.items) ? W.board.items : [];
      if (!Array.isArray(W.board.items)) (W.notes || []).forEach(function (n, i) { items.push({ id: n.id, type: "note", x: n.x != null ? n.x : 24 + (i % 4) * 220, y: n.y != null ? n.y : 24 + Math.floor(i / 4) * 200, color: n.color || NOTE_COLORS[0], text: n.text || "", z: n.z || 1 }); });
      delete W.notes; delete W.board.items;
      W.board.tabs = [{ id: "main", name: "Now", items: items }]; W.board.cur = "main";
    }
    return W.board;
  }
  function board() { var R = boardRoot(); return R.tabs.filter(function (t) { return t.id === R.cur; })[0] || R.tabs[0]; }
  function isMainTab() { return board().id === "main"; }
  // three columns: the masjid | today's whiteboard | now, money, meeting; notes to the right
  var WDEF = { rem: { x: 20, y: 380, w: 340 }, arc: { x: 20, y: 640, w: 340 }, pray: { x: 20, y: 20, w: 340 }, cal: { x: 390, y: 20, w: 380 }, do: { x: 800, y: 20, w: 380 }, money: { x: 800, y: 300, w: 380 }, meet: { x: 800, y: 660, w: 380 }, clock: { x: 1210, y: 20, w: 800 } };
  // stack the third column by the cards' real heights so none covers another
  function stackCol3() {
    var R = boardRoot();
    [["pray", "rem", "arc"], ["do", "money", "meet"]].forEach(function (col) {
      var y = 20;
      col.forEach(function (k) {
        var el = nowHost.querySelector('[data-w="' + k + '"]'), g = R.widgets[k]; if (!el || !g || g.hidden) return;
        if (g.locked) { y = Math.max(y, g.y + el.offsetHeight + 24); return; }
        g.x = WDEF[k].x; g.y = y; el.style.left = g.x + "px"; el.style.top = y + "px"; y += el.offsetHeight + 24;
      });
    });
  }
  function boardWidgets() {
    var B = boardRoot(), mainT = B.tabs.filter(function (t) { return t.id === "main"; })[0] || B.tabs[0];
    if (!B.widgets || B.widgetsV !== 3) {
      var had = B.widgetsV === 2 ? 0 : B.widgets ? 380 : 1210; B.widgets = JSON.parse(JSON.stringify(WDEF)); B.widgetsV = 3;
      mainT.items.forEach(function (it) { it.x = (it.x || 0) + had; });
      setTimeout(function () { if (isMainTab()) { stackCol3(); bsave(); } }, 60);   // keep the notes clear of the cards
      setTimeout(function () { nbFit(); bsave(); }, 80);                 // and show all of it the first time
    }
    var added = false;
    Object.keys(WDEF).forEach(function (k) { if (!B.widgets[k]) { B.widgets[k] = JSON.parse(JSON.stringify(WDEF[k])); added = true; } });
    if (added) setTimeout(function () { if (isMainTab()) { stackCol3(); bsave(); } }, 80);   // a new card: make room for it
    // the clocks were too small to read: the card is wider now, and the board is shown whole once so it is in view
    if (B.widgets.clock && B.widgets.clock.w < WDEF.clock.w) { B.widgets.clock.w = WDEF.clock.w; added = true; }
    if (added) setTimeout(function () { if (isMainTab()) { nbFit(); bsave(); } }, 160);
    return B.widgets;
  }
  function bSnap() { undoStack.push(JSON.stringify(board().items)); if (undoStack.length > 50) undoStack.shift(); }
  function bUndo() { if (!undoStack.length) return; board().items = JSON.parse(undoStack.pop()); BT.sel = null; bsave(); renderNow(); }
  function bTop() { var B = board(), w = isMainTab() ? boardRoot().widgets || {} : {}; return Object.keys(w).reduce(function (a, k) { return Math.max(a, w[k].z || 0); }, B.items.reduce(function (a, x) { return Math.max(a, x.z || 1); }, 1)) + 1; }
  function bItem(id) { return board().items.filter(function (x) { return x.id === id; })[0]; }
  function bDel(id) { board().items = board().items.filter(function (x) { return x.id !== id; }); if (BT.sel === id) BT.sel = null; }
  function arrowD(it) {
    var x2 = it.dx, y2 = it.dy, a = Math.atan2(y2, x2), L = Math.max(10, 4 * (it.w || 3) + 6);
    var p = function (ang) { return (x2 - L * Math.cos(a + ang)).toFixed(1) + " " + (y2 - L * Math.sin(a + ang)).toFixed(1); };
    return "M0 0 L" + x2.toFixed(1) + " " + y2.toFixed(1) + " M" + p(0.45) + " L" + x2.toFixed(1) + " " + y2.toFixed(1) + " L" + p(-0.45);
  }
  function smoothD(pts) {
    if (pts.length < 3) return pts.map(function (q, i) { return (i ? "L" : "M") + q[0] + " " + q[1]; }).join(" ") + (pts.length === 1 ? " l0.01 0" : "");
    var d = "M" + pts[0][0] + " " + pts[0][1];
    for (var i = 1; i < pts.length - 1; i++) d += " Q" + pts[i][0] + " " + pts[i][1] + " " + ((pts[i][0] + pts[i + 1][0]) / 2).toFixed(1) + " " + ((pts[i][1] + pts[i + 1][1]) / 2).toFixed(1);
    var l = pts[pts.length - 1]; return d + " L" + l[0] + " " + l[1];
  }
  function inkOutline(pts, w, k) {
    k = k || 1.3;
    var n = pts.length, L = [], R = [], ps = [];
    for (var i = 0; i < n; i++) {   // ease the pressure so the line does not wobble
      var pr = pts[i][2] != null ? pts[i][2] : 0.5; ps.push(i ? ps[i - 1] * 0.6 + pr * 0.4 : pr);
    }
    for (var j = 0; j < n; j++) {
      var a = pts[Math.max(0, j - 1)], b = pts[Math.min(n - 1, j + 1)], dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
      var taper = Math.min(1, (j + 1) / 4, (n - j) / 3), r = Math.max(0.4, w * (0.35 + k * ps[j]) / 2 * (0.55 + 0.45 * taper));
      L.push([pts[j][0] - dy / len * r, pts[j][1] + dx / len * r]); R.push([pts[j][0] + dy / len * r, pts[j][1] - dx / len * r]);
    }
    var f = function (q) { return q[0].toFixed(1) + " " + q[1].toFixed(1); }, rEnd = Math.max(0.4, w * (0.35 + k * ps[n - 1]) / 4);
    var side = function (P) { var d = ""; for (var k = 1; k < P.length - 1; k++) d += " Q" + f(P[k]) + " " + f([(P[k][0] + P[k + 1][0]) / 2, (P[k][1] + P[k + 1][1]) / 2]); return d + " L" + f(P[P.length - 1]); };
    var Rr = R.slice().reverse();
    return "M" + f(L[0]) + side(L) + " A" + rEnd.toFixed(1) + " " + rEnd.toFixed(1) + " 0 0 1 " + f(Rr[0]) + side(Rr) + " A" + rEnd.toFixed(1) + " " + rEnd.toFixed(1) + " 0 0 1 " + f(L[0]) + "Z";
  }
  function inkSvg(it) {
    var sel = (BT.sel === it.id ? " is-sel" : "") + (it.locked ? " is-locked" : ""), tr = ' transform="translate(' + it.x + " " + it.y + ')"', st = ' stroke="' + it.color + '" stroke-width="' + (it.w || 3) + '"';
    if (it.type === "path") {
      var pts = it.pts || [], pen = it.pen || (pts[0] && pts[0].length > 2 ? "fountain" : "ball");
      if (pen === "hl") return '<path data-item="' + it.id + '" class="bi bi--hl' + sel + '"' + tr + ' stroke="' + it.color + '" stroke-width="' + ((it.w || 3) * 5 + 6) + '" d="' + smoothD(pts) + '"/>';
      if ((pen === "fountain" || pen === "brush") && pts.length > 1) return '<path data-item="' + it.id + '" class="bi bi--fill' + sel + '"' + tr + ' style="fill:' + it.color + '" d="' + inkOutline(pts, (it.w || 3) * (pen === "brush" ? 2.6 : 1), pen === "brush" ? 1.9 : 1.3) + '"/>';
      return '<path data-item="' + it.id + '" class="bi' + sel + '"' + tr + st + ' d="' + smoothD(pts) + '"/>';
    }
    if (it.type === "rect") return '<rect data-item="' + it.id + '" class="bi bi--shape' + sel + '"' + st + ' x="' + Math.min(it.x, it.x + it.dx) + '" y="' + Math.min(it.y, it.y + it.dy) + '" width="' + Math.abs(it.dx) + '" height="' + Math.abs(it.dy) + '" rx="10"/>';
    if (it.type === "ellipse") return '<ellipse data-item="' + it.id + '" class="bi bi--shape' + sel + '"' + st + ' cx="' + (it.x + it.dx / 2) + '" cy="' + (it.y + it.dy / 2) + '" rx="' + Math.abs(it.dx / 2) + '" ry="' + Math.abs(it.dy / 2) + '"/>';
    if (it.type === "arrow") return '<path data-item="' + it.id + '" class="bi' + sel + '"' + tr + st + ' d="' + arrowD(it) + '"/>';
    return "";
  }
  function pmLeft(it) { return it.running ? Math.max(0, Math.round((it.endAt - Date.now()) / 1000)) : (it.left != null ? it.left : it.len[it.mode] * 60); }
  function pmFace(it) {
    var s = pmLeft(it), mm = ("0" + Math.floor(s / 60)).slice(-2), ss = ("0" + (s % 60)).slice(-2), tot = it.len[it.mode] * 60, pct = Math.round((1 - s / tot) * 100);
    var dig = function (str) { return str.split("").map(function (c) { return '<b class="pm3__d">' + c + "</b>"; }).join(""); };
    return '<div class="pm3__ring" style="--p:' + pct + '"><div class="pm3__digits" dir="ltr">' + dig(mm) + '<i class="pm3__colon">:</i>' + dig(ss) + "</div></div>";
  }
  function itemHtml(it) {
    var sel = (BT.sel === it.id ? " is-sel" : "") + (it.locked ? " is-locked" : ""), pos = "left:" + it.x + "px;top:" + it.y + "px;z-index:" + (it.z || 1);
    if (it.type === "note") return '<div class="nt bi-h' + sel + '" data-item="' + it.id + '" style="--nc:' + (it.color || NOTE_COLORS[0]) + ";" + pos + (it.w ? ";width:" + it.w + "px" : "") + (it.h ? ";height:" + it.h + "px" : "") + '"><i class="nt__rs" data-resize aria-label="' + esc(T("Resize", "غيّر المقاس")) + '"></i><div class="nt__bar" data-drag>' +
      NOTE_COLORS.map(function (c) { return '<button type="button" class="nt__c' + (c === it.color ? " is-on" : "") + '" style="--c:' + c + '" data-note-color="' + c + '" aria-label="' + esc(T("Colour", "لون")) + '"></button>'; }).join("") +
      '<button type="button" class="nt__x" data-item-del aria-label="' + esc(T("Delete", "امسح")) + '">✕</button></div><textarea class="nt__text" rows="5" placeholder="' + esc(T("Write…", "اكتب…")) + '">' + esc(it.text || "") + "</textarea></div>";
    if (it.type === "text") return '<div class="btx bi-h' + sel + '" data-item="' + it.id + '" style="' + pos + ";color:" + it.color + ";font-size:" + (it.size || 22) + 'px" spellcheck="false">' + esc(it.text || "") + "</div>";
    if (it.type === "timer") {
      var mode = { focus: T("Focus", "تركيز"), short: T("Short break", "بريك قصير"), long: T("Long break", "بريك طويل") }[it.mode];
      return '<div class="pm3 bi-h' + sel + (it.running ? " is-run" : "") + " is-" + it.mode + '" data-item="' + it.id + '" style="' + pos + '"><div class="pm3__bar" data-drag><span>🍅 ' + esc(mode) + (it.cycles ? " · ✓" + it.cycles : "") + '</span><button type="button" class="nt__x" data-item-del aria-label="' + esc(T("Delete", "امسح")) + '">✕</button></div>' +
        '<div class="pm3__face" data-pm-face>' + pmFace(it) + "</div>" +
        '<div class="pm3__modes">' + ["focus", "short", "long"].map(function (k) { return '<button type="button" data-pm-mode="' + k + '" class="' + (it.mode === k ? "is-on" : "") + '">' + it.len[k] + "</button>"; }).join("") + "</div>" +
        '<div class="pm3__acts"><button type="button" class="pm3__go" data-pm-go>' + (it.running ? "⏸" : "▶") + '</button><button type="button" data-pm-reset aria-label="' + esc(T("Reset", "من الأول")) + '">↺</button><button type="button" data-pm-sound class="' + (it.sound ? "is-on" : "") + '" aria-label="' + esc(T("Sound", "صوت")) + '">' + (it.sound ? "🔔" : "🔕") + "</button></div></div>";
    }
    return "";
  }
  function tabsHtml() {
    var R = boardRoot();
    return '<div class="btabs" data-btabs>' + R.tabs.map(function (t) {
      return '<span class="btab' + (t.id === R.cur ? " is-on" : "") + '" data-tab="' + t.id + '" title="' + esc(T("Tap to open · double tap to rename · drag to move", "دوس تفتح · دوس مرتين تغيّر الاسم · اسحب ترتّب")) + '"><b>' + esc(t.name) + "</b>" + (t.id !== "main" ? '<i data-tab-del aria-label="' + esc(T("Delete page", "امسح الصفحة")) + '">×</i>' : "") + "</span>";
    }).join("") + '<button type="button" class="btab btab--add" data-tab-add aria-label="' + esc(T("New page", "صفحة جديدة")) + '">＋</button></div>';
  }
  var tabDrag = null, tabTap = null, cardsOpen = false;
  function bLockToggle() {
    var it = BT.sel && bItem(BT.sel);
    if (!it) { note(T("Select something first, then press Lock.", "اختار حاجة الأول وبعدين دوس قفل.")); return; }
    it.locked = !it.locked; bsave(); renderNow(); bSelect(it.id);
    note(it.locked ? T("Locked in place 🔒", "اتقفل مكانه 🔒") : T("Unlocked 🔓", "اتفتح 🔓"));
  }
  function tabGo(id) {
    var R = boardRoot(); if (R.cur === id) return;
    nbSave(); R.cur = id; NB = NBS[id] || { x: 0, y: 0, z: 1 }; if (!(NB.z > 0)) NB = { x: 0, y: 0, z: 1 };
    undoStack.length = 0; BT.sel = null; bsave(); renderNow();
  }
  function boardHtml(tall, widgets, head) {
    var B = board(), ink = B.items.filter(function (x) { return /^(path|rect|ellipse|arrow)$/.test(x.type); }), boxes = B.items.filter(function (x) { return /^(note|text|timer)$/.test(x.type); });
    var tools = BTOOLS.map(function (t) { return '<button type="button" class="bt__t' + (BT.tool === t[0] ? " is-on" : "") + '" data-tool="' + t[0] + '" title="' + esc(T(t[3], t[3])) + " (" + t[2] + ')">' + t[1] + "</button>"; }).join("");
    var colors = BCOLORS.map(function (c) { return '<button type="button" class="bt__c' + (BT.color === c ? " is-on" : "") + '" style="--c:' + c + '" data-bcolor="' + c + '" aria-label="' + esc(T("Colour", "لون")) + '"></button>'; }).join("");
    var widths = [2, 4, 8].map(function (w) { return '<button type="button" class="bt__w' + (BT.width === w ? " is-on" : "") + '" data-bwidth="' + w + '" aria-label="' + w + '"><i style="width:' + (w + 4) + "px;height:" + (w + 4) + 'px"></i></button>'; }).join("");
    return '<section class="nw nw--notes' + (tall === "full" ? " nw--full" : "") + '"><div class="nw__k">' + (head || "🗒️ " + esc(T("Board", "البورد"))) +
      '<span class="nb__tools"><button type="button" class="btn btn--ghost btn--sm" data-b-export="png" title="' + esc(T("Save this page as an image", "احفظ الصفحة دي صورة")) + '">🖼️ PNG</button><button type="button" class="btn btn--ghost btn--sm" data-b-export="pdf" title="' + esc(T("Save this page as a PDF", "احفظ الصفحة دي PDF")) + '">📄 PDF</button><button type="button" class="btn btn--ghost btn--sm" data-bclear title="' + esc(T("Delete everything on this page", "امسح كل اللي في الصفحة دي")) + '">🧹 ' + esc(T("Clear page", "امسح الصفحة")) + '</button><button type="button" class="btn btn--ghost btn--sm" data-block title="' + esc(T("Lock / unlock the selected item (L)", "اقفل / افتح الحاجة المختارة (L)")) + '">🔒 ' + esc(T("Lock", "قفل")) + '</button><button type="button" class="btn btn--ghost btn--sm" data-b-arrange title="' + esc(T("Tidy everything and fit it to the screen", "رتّب كل حاجة وخليها على قد الشاشة")) + '">✨ ' + esc(T("Auto arrange", "رتّب")) + '</button><button type="button" class="btn btn--ghost btn--sm" data-pm-add>⏱️ ' + esc(T("Pomodoro", "بومودورو")) + '</button><button type="button" class="btn btn--ghost btn--sm" data-bundo title="⌘/Ctrl+Z">↶</button><button type="button" class="btn btn--ghost btn--sm" data-bdel title="Delete">🗑</button><button type="button" class="btn btn--ghost btn--sm" data-nb-zoom="-1">−</button><button type="button" class="btn btn--ghost btn--sm" data-nb-fit>' + Math.round(NB.z * 100) + '%</button><button type="button" class="btn btn--ghost btn--sm" data-nb-zoom="1">+</button></span></div>' +
      '<div class="nb' + (tall === "full" ? " nb--full" : tall ? " nb--tall" : "") + '" data-nb data-tool="' + BT.tool + '" tabindex="0">' +
        '<div class="bt"><div class="bt__g">' + tools + '</div><div class="bt__g bt__pens">' + PENS.map(function (q) { return '<button type="button" class="bt__t' + (BT.pen === q[0] ? " is-on" : "") + '" data-pen="' + q[0] + '" title="' + esc(T(q[2], q[3])) + '">' + q[1] + "</button>"; }).join("") + '</div><div class="bt__g">' + colors + '</div><div class="bt__g">' + widths + "</div></div>" +
        '<div class="nb__plane" style="transform:translate(' + NB.x + "px," + NB.y + "px) scale(" + NB.z + ')">' +
          (widgets || "") + '<svg class="nb__ink" width="1" height="1" overflow="visible">' + ink.map(inkSvg).join("") + "</svg>" +
          boxes.map(itemHtml).join("") +
        '</div><i class="nb__eraser" hidden></i>' + (tall === "full" ? tabsHtml() : "") + '<p class="nb__hint">' + esc(T("V select · N note · T text · P pen · R box · O circle · A arrow · E eraser · ⌘Z undo · ⌘/Ctrl + wheel zoom", "V تحديد · N نوت · T كلام · P قلم · R مربع · O دايرة · A سهم · E أستيكة · ⌘Z تراجع · ⌘/Ctrl + العجلة زوم")) + "</p></div></section>";
  }
  // every second: the timers' faces; at zero, the sound and the next round
  function boardTick() {
    if (!W || !W.board || !W.board.tabs) return;
    W.board.tabs.forEach(function (tb) { tb.items.forEach(function (it) {
      if (it.type !== "timer") return;
      if (it.running && Date.now() >= it.endAt) {
        it.running = false; it.endAt = null;
        if (it.mode === "focus") { it.cycles = (it.cycles || 0) + 1; it.mode = it.cycles % 4 === 0 ? "long" : "short"; } else it.mode = "focus";
        it.left = it.len[it.mode] * 60;
        if (it.sound) { tone([{ f: 784, d: 0.5, t: 0 }, { f: 988, d: 0.5, t: 0.35 }, { f: 1175, d: 0.9, t: 0.7 }]); }
        try { if (window.Notification && Notification.permission === "granted") new Notification("🍅 " + (it.mode === "focus" ? T("Break is over: focus", "البريك خلص: ركّز") : T("Focus done: take a break", "خلصت التركيز: خد بريك"))); } catch (e) {}
        bsave(); var el0 = nowHost && nowHost.querySelector('[data-item="' + it.id + '"]'); if (el0) el0.outerHTML = itemHtml(it);
        return;
      }
      var el = nowHost && nowHost.querySelector('[data-item="' + it.id + '"] [data-pm-face]'); if (el) el.innerHTML = pmFace(it);
    }); });
  }
  function bPoint(e) { var v = nowHost.querySelector("[data-nb]").getBoundingClientRect(); return [Math.round((e.clientX - v.left - NB.x) / NB.z), Math.round((e.clientY - v.top - NB.y) / NB.z)]; }
  var inkRaf = {};
  function bRedrawSoon(it) { if (inkRaf[it.id]) return; inkRaf[it.id] = requestAnimationFrame(function () { inkRaf[it.id] = 0; bRedrawInk(it); }); }
  function bRedrawInk(it) {
    var el = nowHost.querySelector('.nb__ink [data-item="' + it.id + '"]'), svg = nowHost.querySelector(".nb__ink");
    if (!svg) return;
    var tmp = document.createElementNS("http://www.w3.org/2000/svg", "svg"); tmp.innerHTML = inkSvg(it);
    var fresh = tmp.firstChild; if (!fresh) return;
    if (el) svg.replaceChild(fresh, el); else svg.appendChild(fresh);
  }
  function bSetTool(t) { BT.tool = t; var v = nowHost.querySelector("[data-nb]"); if (v) v.setAttribute("data-tool", t); [].forEach.call(nowHost.querySelectorAll("[data-tool]"), function (b) { if (b.classList.contains("bt__t")) b.classList.toggle("is-on", b.getAttribute("data-tool") === t); }); }
  function bSelect(id) {
    BT.sel = id; [].forEach.call(nowHost.querySelectorAll(".nb [data-item]"), function (el) { el.classList.toggle("is-sel", el.getAttribute("data-item") === id); });
    selBar();
  }
  // a small bar over the selected item: edit, duplicate, lock, delete
  function selBar() {
    var old = nowHost.querySelector(".bsel"); if (old) old.remove();
    var it = BT.sel && bItem(BT.sel), pl = nowHost.querySelector(".nb__plane"), el = it && pl && pl.querySelector('[data-item="' + it.id + '"]'); if (!el) return;
    var v = nowHost.querySelector("[data-nb]").getBoundingClientRect(), r = el.getBoundingClientRect();
    var x = (r.left - v.left - NB.x) / NB.z, y = (r.top - v.top - NB.y) / NB.z;
    var bar = document.createElement("div"); bar.className = "bsel"; bar.style.left = Math.round(x) + "px"; bar.style.top = Math.round(y - 44 / NB.z) + "px"; bar.style.transform = "scale(" + (1 / NB.z) + ")";
    var canEdit = it.type === "note" || it.type === "text";
    bar.innerHTML = (canEdit ? '<button type="button" data-bs="edit" title="' + esc(T("Edit", "عدّل")) + '">✏️</button>' : "") +
      '<button type="button" data-bs="dup" title="' + esc(T("Duplicate", "نسخة")) + '">📄</button>' +
      '<button type="button" data-bs="lock" title="' + esc(it.locked ? T("Unlock", "افتح") : T("Lock", "اقفل")) + '">' + (it.locked ? "🔒" : "🔓") + "</button>" +
      '<button type="button" data-bs="del" title="' + esc(T("Delete", "امسح")) + '">🗑</button>';
    pl.appendChild(bar);
  }
  function selAct(k) {
    var it = BT.sel && bItem(BT.sel); if (!it) return;
    var el = nowHost.querySelector('.nb__plane [data-item="' + it.id + '"]');
    if (k === "edit") { if (it.type === "note" && el) el.querySelector(".nt__text").focus(); else if (it.type === "text" && el) bEditText(el); return; }
    if (k === "dup") { bSnap(); var c = JSON.parse(JSON.stringify(it)); c.id = uid(); c.x += 28; c.y += 28; c.locked = false; c.z = bTop(); if (c.type === "timer") { c.running = false; c.endAt = null; } board().items.push(c); bsave(); sfx("pop"); renderNow(); return bSelect(c.id); }
    if (k === "lock") return bLockToggle();
    if (k === "del") {
      if (it.locked) return note(T("It is locked: unlock it first.", "دي مقفولة: افتحها الأول."));
      bSnap(); bDel(it.id); bsave(); renderNow(); note(T("Deleted · ⌘Z / ↶ brings it back", "اتمسحت · ⌘Z أو ↶ ترجّعها"));
    }
  }
  function bEditText(el) { el.setAttribute("contenteditable", "true"); el.focus(); var r = document.createRange(); r.selectNodeContents(el); r.collapse(false); var s2 = window.getSelection(); s2.removeAllRanges(); s2.addRange(r); }
  var nbDrag = null;
  if (nowHost) {
    nowHost.addEventListener("click", function (e) {
      var t = e.target, b;
      if ((b = t.closest("[data-ck-step]"))) { ckStep(+b.getAttribute("data-ck-step")); return; }
      if (t.closest("[data-ck-now]")) { CKOFF = 0; clockTick(); return; }
      if (t.closest("[data-ck-big]")) { ckBigOpen(); return; }
      if ((b = t.closest("[data-ck-del]"))) { var dz = b.getAttribute("data-ck-del"); CK.zones = CK.zones.filter(function (z) { return z !== dz; }); ckSave(); return renderNow(); }
      if (t.closest("[data-snd]")) { sndOpen = !sndOpen; return renderNow(); }
      if ((b = t.closest("[data-rem-in]"))) { var rf = b.closest("form"); remAdd(rf.elements.text.value, +b.getAttribute("data-rem-in")); rf.reset(); if (document.activeElement) document.activeElement.blur(); return renderNow(); }
      if ((b = t.closest("[data-rem-del]"))) { var rid = b.getAttribute("data-rem-del"); W.reminders = rems().filter(function (x) { return x.id !== rid; }); save(); return; }
      if (t.closest("[data-arc-new]")) { var fn = window.prompt(T("New folder name", "اسم الفولدر الجديد"), ""); if (fn && fn.trim()) arcCall("POST", "folder", { name: fn.trim(), color: ARC_COLORS[(ARC.folders || []).length % ARC_COLORS.length] }).then(function () { sfx("pop"); arcLoad(); }).catch(function (x) { window.alert(x.message); }); return; }
      if ((b = t.closest("[data-arc-open]"))) { ARC.open = +b.getAttribute("data-arc-open"); return arcModalDraw(); }
      if (t.closest("[data-theme-tg]")) {
        var th = document.documentElement.getAttribute("data-theme") === "light" ? "dark" : "light";
        if (window.Theme) Theme.apply(th); else { document.documentElement.setAttribute("data-theme", th); try { localStorage.setItem("tools-theme", th); } catch (x) {} }
        return renderNow();
      }
      if ((b = t.closest("[data-wlock]"))) { var wl = boardWidgets()[b.getAttribute("data-wlock")]; wl.locked = !wl.locked; bsave(); return renderNow(); }
      if (t.closest("[data-block]")) return bLockToggle();
      if ((b = t.closest("[data-bs]"))) return selAct(b.getAttribute("data-bs"));
      if (t.closest("[data-bclear]")) {
        var all = board().items, keep = all.filter(function (x) { return x.locked; }), gone = all.length - keep.length;
        if (!gone) return note(T("Nothing to clear here.", "مفيش حاجة تتمسح هنا."));
        if (!window.confirm(T("Delete all " + gone + " items on \"" + board().name + "\"?" + (keep.length ? " (" + keep.length + " locked stay.)" : "") + " You can undo with ⌘Z / ↶ until you leave the page.", "تمسح كل الـ" + gone + " حاجة في \"" + board().name + "\"؟" + (keep.length ? " (" + keep.length + " مقفولين هيفضلوا.)" : "") + " تقدر ترجّعهم بـ ⌘Z أو ↶ طول ما الصفحة مفتوحة."))) return;
        bSnap(); board().items = keep; BT.sel = null; bsave(); sfx("spend"); return renderNow();
      }
      if ((b = t.closest("[data-whide]"))) { var wh = boardWidgets()[b.getAttribute("data-whide")]; if (wh.locked) return note(T("It is locked: unlock it first.", "دي مقفولة: افتحها الأول.")); wh.hidden = true; bsave(); return renderNow(); }
      if (t.closest("[data-wcards]")) { cardsOpen = !cardsOpen; return renderNow(); }
      if ((b = t.closest("[data-wshow]"))) { boardWidgets()[b.getAttribute("data-wshow")].hidden = false; bsave(); renderNow(); return stackCol3(); }
      if (alClick(t)) return;
      if ((b = t.closest("[data-b-export]"))) return bExport(b.getAttribute("data-b-export"));
      if (t.closest("[data-tab-add]")) {
        var nm = window.prompt(T("Name of the new page", "اسم الصفحة الجديدة"), T("Page ", "صفحة ") + boardRoot().tabs.length); if (nm == null) return;
        var R0 = boardRoot(), nt = { id: uid(), name: (nm.trim() || T("Page", "صفحة")).slice(0, 40), items: [] }; R0.tabs.push(nt); sfx("page"); return tabGo(nt.id);
      }
      if ((b = t.closest("[data-tab-del]"))) {
        var tid = b.closest("[data-tab]").getAttribute("data-tab"), R1 = boardRoot(), tb = R1.tabs.filter(function (x) { return x.id === tid; })[0]; if (!tb) return;
        if (!window.confirm(T("Delete the page \"" + tb.name + "\" and everything on it (" + tb.items.length + " items)? This cannot be undone.", "تمسح صفحة \"" + tb.name + "\" وكل اللي عليها (" + tb.items.length + " حاجة)؟ مش هتقدر ترجّعها."))) return;
        R1.tabs = R1.tabs.filter(function (x) { return x.id !== tid; }); delete NBS[tid];
        if (R1.cur === tid) { R1.cur = "main"; NB = NBS.main || { x: 0, y: 0, z: 1 }; undoStack.length = 0; }
        bsave(); return renderNow();
      }
      if ((b = t.closest("[data-tab]"))) {
        var now0 = Date.now(), id0 = b.getAttribute("data-tab");
        if (tabTap && tabTap.id === id0 && now0 - tabTap.t < 400) {   // double tap / double click: rename
          tabTap = null; var tb2 = boardRoot().tabs.filter(function (x) { return x.id === id0; })[0];
          var nn = window.prompt(T("Rename this page", "غيّر اسم الصفحة"), tb2.name); if (nn != null && nn.trim()) { tb2.name = nn.trim().slice(0, 40); bsave(); renderNow(); }
          return;
        }
        tabTap = { id: id0, t: now0 }; if (id0 !== boardRoot().cur) sfx("page"); return tabGo(id0);
      }
      if ((b = t.closest("[data-mt]"))) { FIN.mt = b.getAttribute("data-mt"); if (document.activeElement) document.activeElement.blur(); return renderNow(); }
      if (t.closest("[data-fin-undo]")) return finUndo();
      if ((b = t.closest("[data-fl-step]"))) return flowStep(+b.getAttribute("data-fl-step"));
      if ((b = t.closest("[data-cl-step]"))) { var clx = nowHost.querySelector(".cl"); calMoved = Date.now(); if (clx) clx.scrollBy({ top: +b.getAttribute("data-cl-step") * 30 * CAL_PX, behavior: "smooth" }); return; }
      if (t.closest("[data-cl-now]")) { var cly = nowHost.querySelector(".cl"), nn = new Date(); calMoved = 0; if (cly) cly.scrollTo({ top: Math.max(0, (nn.getHours() * 60 + nn.getMinutes() - calStart) * CAL_PX - 50), behavior: "smooth" }); return; }
      if (t.closest("[data-fl-now]")) { flowMoved = 0; return flowTo(nowHost.querySelector("[data-fl-current]") || nowHost.querySelector(".fl__card"), true); }
      if ((b = t.closest("[data-nb-zoom]"))) { var v = nowHost.querySelector("[data-nb]").getBoundingClientRect(); return nbZoom(+b.getAttribute("data-nb-zoom") > 0 ? 1.15 : 1 / 1.15, v.width / 2, v.height / 2); }
      if (t.closest("[data-nb-fit]")) return nbFit();
      if (t.closest("[data-b-arrange]")) return bArrange();
      if ((b = t.closest("[data-pen]"))) { BT.pen = b.getAttribute("data-pen"); try { localStorage.setItem("now.pen", BT.pen); } catch (x) {} [].forEach.call(nowHost.querySelectorAll("[data-pen]"), function (x) { x.classList.toggle("is-on", x === b); }); return bSetTool("pen"); }
      if ((b = t.closest(".bt__t"))) return bSetTool(b.getAttribute("data-tool"));
      if ((b = t.closest("[data-bcolor]"))) {
        BT.color = b.getAttribute("data-bcolor"); [].forEach.call(nowHost.querySelectorAll(".bt__c"), function (x) { x.classList.toggle("is-on", x === b); });
        var sc = BT.sel && bItem(BT.sel); if (sc && /^(path|rect|ellipse|arrow|text)$/.test(sc.type)) { bSnap(); sc.color = BT.color; bsave(); renderNow(); }
        return;
      }
      if ((b = t.closest("[data-bwidth]"))) {
        BT.width = +b.getAttribute("data-bwidth"); [].forEach.call(nowHost.querySelectorAll(".bt__w"), function (x) { x.classList.toggle("is-on", x === b); });
        var sw = BT.sel && bItem(BT.sel); if (sw && /^(path|rect|ellipse|arrow)$/.test(sw.type)) { bSnap(); sw.w = BT.width; bsave(); bRedrawInk(sw); }
        if (sw && sw.type === "text") { bSnap(); sw.size = { 2: 16, 4: 22, 8: 34 }[BT.width]; bsave(); renderNow(); }
        return;
      }
      if (t.closest("[data-bundo]")) return bUndo();
      if (t.closest("[data-bdel]")) { var sl = BT.sel && bItem(BT.sel); if (sl && sl.locked) { note(T("It is locked: unlock it first.", "دي مقفولة: افتحها الأول.")); return; } if (BT.sel) { bSnap(); bDel(BT.sel); bsave(); renderNow(); } return; }
      if (t.closest("[data-pm-add]")) {
        var vb = nowHost.querySelector("[data-nb]").getBoundingClientRect(); bSnap();
        sfx("pop"); board().items.push({ id: uid(), type: "timer", x: Math.round((vb.width / 2 - 120 - NB.x) / NB.z), y: Math.round((vb.height / 2 - 130 - NB.y) / NB.z), z: bTop(), mode: "focus", len: { focus: 25, short: 5, long: 15 }, left: null, running: false, sound: true, cycles: 0 });
        bsave(); renderNow();
        try { if (window.Notification && Notification.permission === "default") Notification.requestPermission(); } catch (x) {}
        return;
      }
      var el = t.closest("[data-item]"); if (!el) return;
      var it = bItem(el.getAttribute("data-item")); if (!it) return;
      if (t.closest("[data-item-del]")) { if (it.locked) { note(T("It is locked: unlock it first.", "دي مقفولة: افتحها الأول.")); return; } if (it.type === "note" && it.text && !window.confirm(T("Delete this note?", "تمسح النوت دي؟"))) return; bSnap(); bDel(it.id); bsave(); el.remove(); return; }
      if ((b = t.closest("[data-note-color]"))) { bSnap(); it.color = b.getAttribute("data-note-color"); el.style.setProperty("--nc", it.color); [].forEach.call(el.querySelectorAll(".nt__c"), function (x) { x.classList.toggle("is-on", x === b); }); return bsave(); }
      if (it.type === "timer") {
        if (t.closest("[data-pm-go]")) {
          if (it.running) { it.left = pmLeft(it); it.running = false; it.endAt = null; }
          else { it.endAt = Date.now() + pmLeft(it) * 1000; it.running = true; tone([{ f: 660, d: 0.12, t: 0, v: 0.12 }]); }
          bsave(); el.outerHTML = itemHtml(it); return;
        }
        if (t.closest("[data-pm-reset]")) { it.running = false; it.endAt = null; it.left = it.len[it.mode] * 60; bsave(); el.outerHTML = itemHtml(it); return; }
        if ((b = t.closest("[data-pm-mode]"))) { it.mode = b.getAttribute("data-pm-mode"); it.running = false; it.endAt = null; it.left = it.len[it.mode] * 60; bsave(); el.outerHTML = itemHtml(it); return; }
        if (t.closest("[data-pm-sound]")) { it.sound = !it.sound; bsave(); el.outerHTML = itemHtml(it); return; }
      }
    });
    function boardDouble(e) {
      var v = e.target.closest("[data-nb]"); if (!v) return;
      var tx = e.target.closest(".btx"); if (tx) return bEditText(tx);
      if (e.target.closest("[data-item], .bt, [data-w]")) return;
      var p = bPoint(e); bSnap();
      var n = { id: uid(), type: "note", text: "", color: NOTE_COLORS[board().items.length % NOTE_COLORS.length], x: p[0] - 20, y: p[1] - 20, z: bTop() };
      board().items.push(n); bsave(); sfx("pop"); renderNow();
      var ta = nowHost.querySelector('[data-item="' + n.id + '"] .nt__text'); if (ta) ta.focus();
    }
    nowHost.addEventListener("dblclick", boardDouble);
    nowHost.addEventListener("change", function (e) {
      if (e.target.matches("[data-ck-add]")) { if (ckAdd(e.target.value)) { e.target.value = ""; e.target.blur(); renderNow(); } else if (e.target.value) note(T("No time zone with that name: pick one from the list.", "مفيش منطقة زمنية بالاسم ده: اختار من القايمة.")); return; }
      if (e.target.matches("[data-sfx-on]")) { SFX = e.target.checked; try { localStorage.setItem("now.sfx", SFX ? "on" : "off"); } catch (x) {} sfx("click"); return renderNow(); }
      if (e.target.closest(".sndp")) { alChange(e); renderNow(); }
    });
    // a soft 3D click on every button
    nowHost.addEventListener("pointerdown", function (e) { if (e.target.closest("button, a.btn, [data-tab], select, .pm3 button")) sfx("click"); }, true);
    // drag a tab along the strip to reorder the pages
    nowHost.addEventListener("pointerdown", function (e) {
      var tb = e.target.closest("[data-tab]"); if (!tb || e.target.closest("[data-tab-del]")) return;
      tabDrag = { id: tb.getAttribute("data-tab"), el: tb, sx: e.clientX, on: false };
    });
    window.addEventListener("pointermove", function (e) {
      if (!tabDrag) return;
      if (!tabDrag.on && Math.abs(e.clientX - tabDrag.sx) > 8) { tabDrag.on = true; tabDrag.el.classList.add("is-drag"); try { tabDrag.el.setPointerCapture(e.pointerId); } catch (x) {} }
      if (!tabDrag.on) return;
      tabDrag.el.style.transform = "translateX(" + (e.clientX - tabDrag.sx) + "px)";
      var over = document.elementFromPoint(e.clientX, e.clientY), ot = over && over.closest && over.closest("[data-tab]");
      [].forEach.call(nowHost.querySelectorAll("[data-tab]"), function (x) { x.classList.toggle("is-over", x === ot && x !== tabDrag.el); });
    });
    window.addEventListener("pointerup", function (e) {
      if (!tabDrag) return; var d = tabDrag; tabDrag = null; if (!d.on) return;
      tabTap = null;
      var over = document.elementFromPoint(e.clientX, e.clientY), ot = over && over.closest && over.closest("[data-tab]"), R = boardRoot();
      if (ot && ot.getAttribute("data-tab") !== d.id) {
        var from = R.tabs.findIndex(function (x) { return x.id === d.id; }), to = R.tabs.findIndex(function (x) { return x.id === ot.getAttribute("data-tab"); });
        var mv = R.tabs.splice(from, 1)[0]; R.tabs.splice(to, 0, mv); bsave(); sfx("page");
      }
      renderNow();
      // the click that follows a drag must not open the tab
      setTimeout(function () { tabTap = null; }, 0);
    });
    nowHost.addEventListener("input", function (e) {
      var el = e.target.closest("[data-item]"); if (!el) return;
      var it = bItem(el.getAttribute("data-item")); if (!it) return;
      if (e.target.classList.contains("nt__text")) it.text = e.target.value.slice(0, 2000);
      else if (el.classList.contains("btx")) it.text = el.innerText.slice(0, 2000);
      clearTimeout(noteTimer); noteTimer = setTimeout(save, 600);
    });
    nowHost.addEventListener("focusout", function (e) {
      var tx = e.target.closest && e.target.closest(".btx"); if (!tx) return;
      tx.removeAttribute("contenteditable");
      var it = bItem(tx.getAttribute("data-item")); if (it && !String(it.text || "").trim()) { bDel(it.id); tx.remove(); }
      bsave();
    });
    var wheelZ = { f: 1, x: 0, y: 0, px: 0, py: 0, raf: 0, t: 0 };
    nowHost.addEventListener("wheel", function (e) {
      var v = e.target.closest("[data-nb]"); if (!v) return;
      if (e.target.closest(".nt__text, .cl") && !e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      var r = v.getBoundingClientRect();
      var dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY, dx = e.deltaMode === 1 ? e.deltaX * 16 : e.deltaX;
      if (e.ctrlKey || e.metaKey) { wheelZ.f *= Math.exp(-Math.max(-60, Math.min(60, dy)) * 0.006); wheelZ.x = e.clientX - r.left; wheelZ.y = e.clientY - r.top; }
      else { wheelZ.px -= dx; wheelZ.py -= dy; }
      if (!wheelZ.raf) wheelZ.raf = requestAnimationFrame(function () {
        wheelZ.raf = 0; NB.x += wheelZ.px; NB.y += wheelZ.py; wheelZ.px = wheelZ.py = 0;
        if (wheelZ.f !== 1) { var f0 = wheelZ.f; wheelZ.f = 1; nbZoom(f0, wheelZ.x, wheelZ.y, true); } else nbApply();
        clearTimeout(wheelZ.t); wheelZ.t = setTimeout(nbSave, 300);
      });
    }, { passive: false });
    var ERASE_R = 12;
    function eraseAt(e) {
      var seen = {};
      [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7], [0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]].forEach(function (o) {
        var hit = document.elementFromPoint(e.clientX + o[0] * ERASE_R, e.clientY + o[1] * ERASE_R), el = hit && hit.closest && hit.closest("[data-item]"); if (!el) return;
        var id = el.getAttribute("data-item"); if (seen[id]) return; seen[id] = 1;
        var it = bItem(id); if (!it || it.locked || !/^(path|rect|ellipse|arrow|text)$/.test(it.type)) return;
        bDel(it.id); el.remove(); if (nbDrag) nbDrag.hit = true;
      });
    }
    // the eraser's ring follows the mouse / Pencil
    nowHost.addEventListener("pointermove", function (e) {
      var v = e.target.closest && e.target.closest("[data-nb]"), ring = nowHost.querySelector(".nb__eraser"); if (!ring) return;
      if (!v || BT.tool !== "eraser" || e.pointerType === "touch") { ring.hidden = true; return; }
      var r = v.getBoundingClientRect(); ring.hidden = false; ring.style.transform = "translate(" + (e.clientX - r.left - ERASE_R) + "px," + (e.clientY - r.top - ERASE_R) + "px)";
    });
    nowHost.addEventListener("pointerleave", function () { var ring = nowHost.querySelector(".nb__eraser"); if (ring) ring.hidden = true; });
    /* Pointer input for mouse, finger and Apple Pencil.
       Once a Pencil has touched the board, the Pencil draws (even with the hand tool) and fingers move
       things: one finger pans or drags, two fingers pinch-zoom; a palm resting while the Pencil is down
       is ignored. Without a Pencil, a finger uses the chosen tool like the mouse. Double tap = new note. */
    // on an iPad (a touch screen), only the Pencil writes; a finger only pans, zooms and drags, from the start
    var IPAD = (navigator.maxTouchPoints > 1 && /iPad|Macintosh/.test(navigator.userAgent)) || (window.matchMedia && matchMedia("(pointer: coarse)").matches);
    var TOUCH = {}, penSeen = !!IPAD, penDown = false, pinch = null, lastTap = null;
    function dropDrag() {   // a second finger landed: undo what the first one started
      var d = nbDrag; if (!d) return; nbDrag = null;
      if (d.kind === "pen" || d.kind === "shape") { bDel(d.it.id); var g = nowHost.querySelector('.nb__ink [data-item="' + d.it.id + '"]'); if (g) g.remove(); undoStack.pop(); }
      else if (d.kind === "move") { d.it.x = d.x0; d.it.y = d.y0; d.el.style.left = d.x0 + "px"; d.el.style.top = d.y0 + "px"; if (!/^(note|text|timer)$/.test(d.it.type)) bRedrawInk(d.it); undoStack.pop(); }
      else if (d.kind === "wmove") { d.g.x = d.x0; d.g.y = d.y0; d.el.style.left = d.x0 + "px"; d.el.style.top = d.y0 + "px"; }
      else if (d.kind === "pan" && d.v) d.v.classList.remove("is-pan");
      else if (d.kind === "erase") { if (d.hit) bsave(); else undoStack.pop(); }
    }
    function pinchState(v) {
      var ids = Object.keys(TOUCH), a = TOUCH[ids[0]], b = TOUCH[ids[1]], r = v.getBoundingClientRect();
      return { d: Math.max(10, Math.hypot(a.x - b.x, a.y - b.y)), mx: (a.x + b.x) / 2 - r.left, my: (a.y + b.y) / 2 - r.top };
    }
    nowHost.addEventListener("pointerdown", function (e) {
      var v = e.target.closest("[data-nb]"); if (!v) return;
      var kind = e.pointerType || "mouse", b;
      if (kind === "mouse" && e.button !== 0) return;
      if (kind === "pen") { penSeen = true; penDown = true; }
      if (kind === "touch") {
        if (penDown) { e.preventDefault(); return; }   // palm while writing
        TOUCH[e.pointerId] = { x: e.clientX, y: e.clientY };
        var n = Object.keys(TOUCH).length;
        if (n === 2) { dropDrag(); var ps = pinchState(v); pinch = { v: v, d0: ps.d, mx0: ps.mx, my0: ps.my, z0: NB.z, x0: NB.x, y0: NB.y }; try { v.setPointerCapture(e.pointerId); } catch (x) {} e.preventDefault(); return; }
        if (n > 2) { e.preventDefault(); return; }
      }
      if (e.target.closest("button, input, select, a, label, .bt, .btabs, .sndp, .bsel, [contenteditable='true']")) return;
      if (kind === "pen") e.preventDefault();   // no text selection or callout from the Pencil
      var penWrites = kind === "pen" && /^(select|pen)$/.test(BT.tool);
      var ta = e.target.tagName === "TEXTAREA" ? e.target : null;
      if (penWrites) ta = null;
      if (ta && document.activeElement === ta) return;   // already writing in it
      var wEl = penWrites || /^(eraser|rect|ellipse|arrow)$/.test(BT.tool) && kind !== "touch" ? null : e.target.closest("[data-w]");
      if (wEl) {
        var wg0 = boardWidgets()[wEl.getAttribute("data-w")];
        if (!wg0.locked && !(kind === "touch" && e.target.closest(".cl"))) {
          var wg = wg0;
          wg.z = bTop(); wEl.style.zIndex = wg.z;
          nbDrag = { kind: "wmove", pid: e.pointerId, g: wg, el: wEl, sx: e.clientX, sy: e.clientY, x0: wg.x, y0: wg.y, moved: false };
          try { v.setPointerCapture(e.pointerId); } catch (x) {}
          e.preventDefault(); return;
        }
        // a locked card: the calendar still scrolls, a finger or mouse pans the board
        if (kind === "touch" && e.target.closest(".cl")) return;
        nbDrag = { kind: "pan", pid: e.pointerId, ptype: kind, v: v, sx: e.clientX, sy: e.clientY, x0: NB.x, y0: NB.y, moved: false };
        try { v.setPointerCapture(e.pointerId); } catch (x) {}
        e.preventDefault(); return;
      }
      var tool = BT.tool, p = bPoint(e), el = penWrites ? null : e.target.closest("[data-item]"), it;
      if ((b = e.target.closest("[data-resize]")) && kind !== "pen") {   // resize a note from its corner
        var rit = bItem(b.closest("[data-item]").getAttribute("data-item")), rel = b.closest("[data-item]");
        if (rit && !rit.locked) { bSnap(); nbDrag = { kind: "resize", pid: e.pointerId, it: rit, el: rel, sx: e.clientX, sy: e.clientY, w0: rel.offsetWidth, h0: rel.offsetHeight, moved: true }; try { v.setPointerCapture(e.pointerId); } catch (x) {} e.preventDefault(); return; }
      }
      if (kind === "pen" && tool === "select") tool = "pen";                                        // the Pencil writes
      if (kind === "touch" && penSeen && /^(pen|rect|ellipse|arrow|eraser)$/.test(tool)) tool = "select";   // fingers move
      if (tool === "select") {
        if (el) {
          it = bItem(el.getAttribute("data-item")); if (!it) return;
          bSelect(it.id);
          if (it.locked) nbDrag = { kind: "pan", pid: e.pointerId, ptype: kind, v: v, ta: ta, sx: e.clientX, sy: e.clientY, x0: NB.x, y0: NB.y, moved: false };
          else { bSnap(); it.z = bTop(); el.style.zIndex = it.z; nbDrag = { kind: "move", pid: e.pointerId, ptype: kind, it: it, el: el, ta: ta, sx: e.clientX, sy: e.clientY, x0: it.x, y0: it.y, moved: false }; }
        } else { bSelect(null); nbDrag = { kind: "pan", pid: e.pointerId, ptype: kind, v: v, sx: e.clientX, sy: e.clientY, x0: NB.x, y0: NB.y, moved: false }; v.classList.add("is-pan"); }
      } else if (tool === "note" || tool === "text") {
        bSnap();
        it = tool === "note" ? { id: uid(), type: "note", text: "", color: NOTE_COLORS[board().items.length % NOTE_COLORS.length], x: p[0] - 20, y: p[1] - 20, z: bTop() }
          : { id: uid(), type: "text", text: "", color: BT.color, size: { 2: 16, 4: 22, 8: 34 }[BT.width] || 22, x: p[0], y: p[1] - 14, z: bTop() };
        board().items.push(it); bsave(); sfx("pop"); bSetTool("select"); renderNow(); bSelect(it.id);
        var nel = nowHost.querySelector('[data-item="' + it.id + '"]');
        if (nel) { if (it.type === "note") nel.querySelector(".nt__text").focus(); else bEditText(nel); }
        e.preventDefault(); return;
      } else if (tool === "pen") {
        var pressureOn = BT.pen === "fountain" || BT.pen === "brush";
        bSnap(); it = { id: uid(), type: "path", pen: BT.pen, x: p[0], y: p[1], pts: [pressureOn ? [0, 0, kind === "pen" ? +(e.pressure || 0.5).toFixed(2) : 0.5] : [0, 0]], color: BT.color, w: BT.width, z: BT.pen === "hl" ? 0 : 1 };
        board().items.push(it); bRedrawInk(it); nbDrag = { kind: "pen", pid: e.pointerId, ptype: kind, it: it, pr: pressureOn };
      } else if (/^(rect|ellipse|arrow)$/.test(tool)) {
        bSnap(); it = { id: uid(), type: tool, x: p[0], y: p[1], dx: 0, dy: 0, color: BT.color, w: BT.width, z: 1 };
        board().items.push(it); bRedrawInk(it); nbDrag = { kind: "shape", pid: e.pointerId, it: it };
      } else if (tool === "eraser") { bSnap(); nbDrag = { kind: "erase", pid: e.pointerId, hit: false }; eraseAt(e); }
      try { v.setPointerCapture(e.pointerId); } catch (x) {}
      e.preventDefault();
    });
    nowHost.addEventListener("pointermove", function (e) {
      if (e.pointerType === "touch" && TOUCH[e.pointerId]) {
        TOUCH[e.pointerId] = { x: e.clientX, y: e.clientY };
        if (pinch && Object.keys(TOUCH).length >= 2) {
          var ps = pinchState(pinch.v), z = Math.max(ZMIN, Math.min(ZMAX, pinch.z0 * ps.d / pinch.d0));
          var px = (pinch.mx0 - pinch.x0) / pinch.z0, py = (pinch.my0 - pinch.y0) / pinch.z0;   // the board point under the fingers
          NB.z = z; NB.x = ps.mx - px * z; NB.y = ps.my - py * z; nbApply(); return;
        }
      }
      if (!nbDrag) return;
      var d = nbDrag, it = d.it;
      if (d.pid != null && e.pointerId !== d.pid) return;
      if (d.kind === "resize") {
        it.w = Math.max(140, Math.round(d.w0 + (e.clientX - d.sx) / NB.z)); it.h = Math.max(110, Math.round(d.h0 + (e.clientY - d.sy) / NB.z));
        d.el.style.width = it.w + "px"; d.el.style.height = it.h + "px"; return;
      }
      if (d.kind === "wmove") {
        var wx = (e.clientX - d.sx) / NB.z, wy = (e.clientY - d.sy) / NB.z; if (Math.abs(wx) + Math.abs(wy) > 2) d.moved = true;
        d.g.x = Math.round(d.x0 + wx); d.g.y = Math.round(d.y0 + wy); d.el.style.left = d.g.x + "px"; d.el.style.top = d.g.y + "px"; return;
      }
      if (d.kind === "move") {
        var dx = (e.clientX - d.sx) / NB.z, dy = (e.clientY - d.sy) / NB.z; if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
        if (!d.moved) return;
        it.x = Math.round(d.x0 + dx); it.y = Math.round(d.y0 + dy);
        if (/^(note|text|timer)$/.test(it.type)) { d.el.style.left = it.x + "px"; d.el.style.top = it.y + "px"; } else bRedrawInk(it);
      } else if (d.kind === "pan") { if (Math.abs(e.clientX - d.sx) + Math.abs(e.clientY - d.sy) > 4) d.moved = true; NB.x = d.x0 + e.clientX - d.sx; NB.y = d.y0 + e.clientY - d.sy; nbApply(); }
      else if (d.kind === "pen") {
        // every sample the Pencil gave since the last frame (up to 240 a second), with its pressure
        var evs = e.getCoalescedEvents ? e.getCoalescedEvents() : null; if (!evs || !evs.length) evs = [e];
        var added = false, minGap = d.ptype === "pen" ? 0.8 : 1.5;
        evs.forEach(function (ce) {
          var pp = bPoint(ce), last = it.pts[it.pts.length - 1], q = [pp[0] - it.x, pp[1] - it.y];
          if (Math.hypot(q[0] - last[0], q[1] - last[1]) * NB.z >= minGap) {
            if (d.pr) {   // a mouse has no pressure: speed thins the line a little, like ink
              var sp = d.ptype === "pen" ? null : Math.min(1, Math.hypot(q[0] - last[0], q[1] - last[1]) * NB.z / 30);
              q.push(+(d.ptype === "pen" ? (ce.pressure || 0.5) : 0.62 - sp * 0.3).toFixed(2));
            }
            it.pts.push(q); added = true;
          }
        });
        if (added) bRedrawSoon(it);
      } else if (d.kind === "shape") { var p2 = bPoint(e); it.dx = p2[0] - it.x; it.dy = p2[1] - it.y; bRedrawSoon(it); }
      else if (d.kind === "erase") eraseAt(e);
    });
    var nbUp = function (e) {
      if (e && e.pointerId != null) {
        if (e.pointerType === "pen") penDown = false;
        if (TOUCH[e.pointerId]) { delete TOUCH[e.pointerId]; if (pinch && Object.keys(TOUCH).length < 2) { pinch = null; nbSave(); return; } }
        if (nbDrag && nbDrag.pid != null && e.pointerId !== nbDrag.pid) return;
      } else { TOUCH = {}; pinch = null; penDown = false; }
      if (!nbDrag) return;
      var d = nbDrag; nbDrag = null;
      // a tap that did not move: two quick taps in the same spot = a double click (new note, edit text)
      if (e && e.type === "pointerup" && (d.kind === "pan" || d.kind === "move") && !d.moved && d.ptype && d.ptype !== "mouse") {
        var now = Date.now();
        if (lastTap && now - lastTap.t < 350 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30) {
          lastTap = null; if (d.kind === "pan") d.v.classList.remove("is-pan"); else undoStack.pop();
          var hit = document.elementFromPoint(e.clientX, e.clientY);
          if (hit) boardDouble({ target: hit, clientX: e.clientX, clientY: e.clientY });
          return;
        }
        lastTap = { t: now, x: e.clientX, y: e.clientY };
      }
      if (d.ta && !d.moved) { try { d.ta.focus(); } catch (x) {} }
      if (d.kind === "wmove" || d.kind === "resize") { bsave(); return; }
      if (d.kind === "move") { if (!d.moved) undoStack.pop(); else bsave(); }
      else if (d.kind === "pan") { d.v.classList.remove("is-pan"); nbSave(); }
      else if (d.kind === "pen") { cancelAnimationFrame(inkRaf[d.it.id]); inkRaf[d.it.id] = 0; if (d.it.pts.length >= 2) bRedrawInk(d.it); if (d.it.pts.length < 2) { bDel(d.it.id); var g = nowHost.querySelector('.nb__ink [data-item="' + d.it.id + '"]'); if (g) g.remove(); undoStack.pop(); } else bsave(); }
      else if (d.kind === "shape") { if (Math.abs(d.it.dx) + Math.abs(d.it.dy) < 8) { bDel(d.it.id); var g2 = nowHost.querySelector('.nb__ink [data-item="' + d.it.id + '"]'); if (g2) g2.remove(); undoStack.pop(); } else bsave(); }
      else if (d.kind === "erase") { if (d.hit) bsave(); else undoStack.pop(); }
    };
    nowHost.addEventListener("pointerup", nbUp); nowHost.addEventListener("pointercancel", nbUp);
    window.addEventListener("pointerup", nbUp); window.addEventListener("pointercancel", nbUp); window.addEventListener("blur", function () { nbUp(null); });
    // iPad Safari: no page pinch / long-press menu on the board
    nowHost.addEventListener("gesturestart", function (e) { if (e.target.closest && e.target.closest("[data-nb]")) e.preventDefault(); });
    nowHost.addEventListener("contextmenu", function (e) { if (e.target.closest("[data-nb]") && !e.target.closest("textarea, input, [contenteditable='true']")) e.preventDefault(); });
    // keyboard: tools, delete, undo (not while typing)
    document.addEventListener("keydown", function (e) {
      if (!nowHost.querySelector("[data-nb]")) return;
      var a = document.activeElement, typing = a && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable);
      if (typing) { if (e.key === "Escape") a.blur(); return; }
      if ((e.metaKey || e.ctrlKey) && (e.key === "z" || e.key === "Z")) { e.preventDefault(); return bUndo(); }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (String(e.key).toLowerCase() === "l") return bLockToggle();
      if ((e.key === "Delete" || e.key === "Backspace") && BT.sel) { e.preventDefault(); var lk = bItem(BT.sel); if (lk && lk.locked) return note(T("It is locked: unlock it first.", "دي مقفولة: افتحها الأول.")); bSnap(); bDel(BT.sel); bsave(); return renderNow(); }
      if (e.key === "Escape") { bSelect(null); return bSetTool("select"); }
      var map = { v: "select", n: "note", t: "text", p: "pen", r: "rect", o: "ellipse", a: "arrow", e: "eraser" }, k = map[String(e.key).toLowerCase()];
      if (k) bSetTool(k);
    });
    nowHost.addEventListener("submit", function (e) {
      var f = e.target; e.preventDefault();
      if (f.matches("[data-rem]")) {
        e.preventDefault();
        var mins0 = (+f.elements.h.value || 0) * 60 + (+f.elements.m.value || 0);
        if (!(mins0 > 0)) { note(T("Write hours or minutes.", "اكتب ساعات أو دقايق.")); return; }
        remAdd(f.elements.text.value, mins0); f.reset(); if (document.activeElement) document.activeElement.blur(); return renderNow();
      }
      if (f.matches("[data-money]")) {
        var amt = +String(f.elements.amount.value).replace(",", "."); if (!(amt > 0)) return;
        sfx(FIN.mt === "income" ? "coin" : "spend");
        finAdd(FIN.mt === "income" ? "income" : "expense", amt, f.elements.cur.value, f.elements.note.value.trim(), f.elements.bucket ? f.elements.bucket.value : "essentials");
        return;
      }
      if (f.matches("[data-meetnow]")) {
        var tz2 = ""; try { tz2 = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (x) {}
        var body = { client_id: +f.elements.client.value, local: f.elements.date.value + "T" + f.elements.time.value, timezone: tz2, duration_min: +f.elements.dur.value, topic: f.elements.topic.value.trim() };
        if (!body.client_id || !f.elements.time.value) return;
        fetch("/api/sessions?resource=meetings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
          .then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); })
          .then(function (x) {
            if (!x.ok) { window.alert((x.d && x.d.error) || T("The meeting was not added.", "الميعاد ما اتضافش.")); return; }
            note(T("Meeting added ✓", "الميعاد اتضاف ✓")); f.reset(); loadMeetings(); setTimeout(gcSync, 1500);
          }).catch(function () { window.alert(T("No connection", "مفيش نت")); });
      }
    });
  }

  function placeCard() {
    var tp = document.querySelector('.tabpanel[data-tabpanel="today"]'), wp = document.querySelector('.tabpanel[data-tabpanel="week"]');
    var want = tp && !tp.hidden ? "today" : "week", box = want === "today" ? tp : wp;
    if (!box) return;
    // in Today: under the prayer times, above everything else
    if (want === "today" && host.parentNode !== box) { var pr = box.querySelector(".today-prayers"); box.insertBefore(host, pr ? pr.nextSibling : box.firstChild); }
    if (want === "week" && host.parentNode !== box) box.appendChild(host);
    if (want !== mode) { mode = want; viewOff = 0; editing = null; if (W) render(); }
  }
  ["today", "week"].forEach(function (n) {
    var el = document.querySelector('.tabpanel[data-tabpanel="' + n + '"]');
    if (el && window.MutationObserver) new MutationObserver(placeCard).observe(el, { attributes: true, attributeFilter: ["hidden"] });
  });
  placeCard();

  load(function () {
    if (moved) { moved = false; save(); }
    render(); loadMeetings();
    window.MyWeek.ready = true;
    try { window.dispatchEvent(new CustomEvent("myweek:ready")); } catch (e) {}
    setInterval(function () { if (!editing && !drag && !GC.addOpen) render(); checkAlert(); }, 20000);
    gcStatus();
    if (nowHost) {
      renderNow(); finLoad(); clientsLoad();
      setInterval(function () { var np = document.querySelector('.tabpanel[data-tabpanel="now"]'); if (!np || !np.hidden) tickNow(); }, 1000);
      setInterval(finLoad, 5 * 60000);
    }
    setInterval(function () { gcEvents(); gcSync(); }, 10 * 60000);
    try {
      var gq = new URLSearchParams(location.search).get("gcal");
      if (gq) { note(gq === "ok" ? T("Google Calendar connected ✓", "جوجل كالندر اتربط ✓") : T("Google Calendar was not connected (" + gq + ")", "جوجل كالندر ما اتربطش (" + gq + ")")); history.replaceState(null, "", location.pathname); }
    } catch (e) {}
    checkAlert();
    setInterval(function () { if (!document.hidden) loadMeetings(); }, 60000);
    document.addEventListener("visibilitychange", function () { if (!document.hidden) loadMeetings(); });
    window.addEventListener("focus", loadMeetings);
  });
})();
