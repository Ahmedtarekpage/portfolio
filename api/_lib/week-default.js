// The owner's default week for /time (My week · Today), moved here from js/tools/week.js so the
// routine (wake-up, masjid, gym, the job hours, evenings) is not in a public static file (audit item 29).
//
//   GET /api/ideas?desk=defaults -> { v, day, modeLbl, modes: { part, full, biz } }
//
// Served by _lib/desk.js behind the same admin session as ?desk=data. Rows carry no id: the page gives
// each one its own id when it builds a week from them (seed / seedMode in week.js). Bump WEEK_V here and
// in week.js together: a saved week with another v is rebuilt from these rows (the job log is kept).
export const WEEK_V = 36;

/* v36 (2026-12-21): a block next to a prayer is anchored to it, so it follows the prayer every day and
   all year (Dubai and Cairo): anc = { after?: prayer, before?: prayer, gap?: min after the prayer (or before
   it, when the block has only before), gb?: min before the `before` prayer, len?: min, from?: "HH:MM" (fixed start, or the earliest one with after), to?: "HH:MM"
   (fixed end, or the latest one with before / len) }. The page works out from / to for each day from that
   day's prayer windows (week.js anchorRows); from / to here stay the Dubai-winter times as a fallback. */
const A = (o) => ({ anc: o });
function it(from, to, en, ar, more) {
  const o = { from, to, en, ar };
  if (more) for (const k in more) o[k] = more[k];
  return o;
}

// what each day is for (the day squares and the line under them)
const DAY = {
  1: { en: "Mon", ar: "الاثنين", ico: "🛠️", fen: "Product: fix · features", far: "المنتج: أخطاء · ميزات", len: "Part-time 4 h · learning 1 h · Product: fix 3 h 35, features 2 h 25", lar: "البارت تايم 4 ساعات · تعلّم ساعة · المنتج: أخطاء 3 س 35 د، ميزات 2 س 25 د" },
  2: { en: "Tue", ar: "الثلاثاء", ico: "🎥", fen: "Script · Shoot", far: "سكريبت · تصوير", len: "Part-time 4 h · learning 1 h · Media: script 3 h 35, shoot 2 h 25", lar: "البارت تايم 4 ساعات · تعلّم ساعة · ميديا: سكريبت 3 س 35 د، تصوير 2 س 25 د" },
  3: { en: "Wed", ar: "الأربعاء", ico: "⚙️", fen: "System: add systems", far: "السيستم: سيستمات جديدة", len: "Part-time 4 h · learning 1 h · Business System: operations 3 h 35, automation 2 h 25", lar: "البارت تايم 4 ساعات · تعلّم ساعة · سيستم البيزنس: التشغيل 3 س 35 د، الأتمتة 2 س 25 د" },
  4: { en: "Thu", ar: "الخميس", ico: "🎬", fen: "Edit", far: "مونتاج", len: "Part-time 4 h · learning 1 h · Media: edit 6 h", lar: "البارت تايم 4 ساعات · تعلّم ساعة · ميديا: مونتاج 6 ساعات" },
  5: { en: "Fri", ar: "الجمعة", ico: "📊", fen: "Analysis · Script", far: "تحليل · سكريبت", len: "Part-time 4 h · learning 1 h · Product: analysis 3 h · Media: script next week 3 h", lar: "البارت تايم 4 ساعات · تعلّم ساعة · المنتج: تحليل 3 ساعات · ميديا: سكريبت الأسبوع الجاي 3 ساعات" },
  6: { en: "Sat", ar: "السبت", ico: "📣", fen: "Edit · Schedule · Distribute", far: "مونتاج · جدولة · توزيع", len: "Part-time 4 h · learning 1 h · Media: edit 3 h 35, schedule 1 h, distribute 1 h 25", lar: "البارت تايم 4 ساعات · تعلّم ساعة · ميديا: مونتاج 3 س 35 د، جدولة ساعة، توزيع ساعة و25 د" },
  0: { en: "Sun", ar: "الأحد", ico: "🌿", fen: "Day off", far: "إجازة", len: "Full day off: no office, no business. Gym in the morning, rest, and free time with my wife after Isha", lar: "إجازة كاملة: مفيش مكتب ولا بيزنس. جيم الصبح، وراحة، ووقت حر مع مراتي بعد العشا" }
};

/* v33 (owner, 2026-12-07, the day's rules): every prayer 15 min with the iqama in it (Jumu'ah keeps the
   khutba) · free time only between Isha and sleep · sleep 7 h · fitness 1 h 30 every day · food 2 × 30 min.
   What is left is work: part-time 4 h + learning 1 h + about 3 h 35 of business, Monday to Saturday;
   Sunday off. Dubai winter: Fajr 5:40, Isha ends 7:20 PM, so sleep 10:35 PM – 5:35 AM leaves 3 h 15 free.
   v35 (owner, 2026-12-10): 11 h a day, the same as the plan page (khatet, Phase 1): part-time 4 · media 3.5 ·
   business 2.5 · learning 1. Work runs to 9:45 PM (a second focus block after Isha; Friday to 10:05 PM for
   the Jumu'ah), and every day has one focus: Mon product (fix · features) · Tue script · shoot ·
   Wed system (add systems) · Thu edit · Fri product analysis + script next week · Sat edit · schedule · distribute.
   Week: part-time 24 · learning 6 · media 21 · business 15 (product 9 · system 6) = 66 h. */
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
  var B = function (x, f, t, anc) { var o = b(f, t, x[0], x[1], x[2]); if (anc) o.anc = anc; return o; };
  // the afternoon between the prayers: to Asr, Asr → Maghrib, Maghrib → the drive before Isha, after Isha → 9:45 PM
  var A1 = { from: "14:45", before: "asr" }, A2 = { after: "asr", before: "maghrib" }, A3 = { after: "maghrib", before: "isha", gb: 15 }, A4 = { after: "isha", to: "21:45" };
  var LUNCH = { after: "dhuhr", len: 30, from: "12:40" }, EVE = { after: "isha", from: "21:45", to: "22:35" };
  // a normal work day: the office around Dhuhr and lunch, then business blocks between Asr, Maghrib and the drive home
  var day = function (rows) {
    return [
      d("w", "10:00", "12:25", "🏢 Part-time job: the urgent things first, then the day's work", "🏢 البارت تايم: المستعجل الأول وبعدين شغل اليوم", { cat: "office", pomo: 1, anc: { from: "10:00", before: "dhuhr" } }),
      d("w", "12:40", "13:10", "🍽️ Lunch (30 min)", "🍽️ غدا (30 دقيقة)", { cat: "food", anc: LUNCH }),
      d("w", "13:10", "14:45", "🏢 Part-time job work, then wrap up", "🏢 شغل البارت تايم وبعدين قفّل", { cat: "office", pomo: 1, anc: { after: "dhuhr", gap: 30, from: "13:10", before: "asr", to: "14:45" } })
    ].concat(rows);
  };
  return { v: WEEK_V, jobs: { daily: 5, log: {} }, meetings: [],
    myday: [
      d("m", "05:35", "05:40", "⏰ Wake up: water, wudu, walk to the masjid", "⏰ صحيان: مية، وضوء، والمشي للمسجد", { on: ALL, cat: "life", anc: { before: "fajr", len: 5 } }),
      d("m", "05:55", "06:15", "📿 Morning azkar and Quran", "📿 أذكار الصباح وقرآن", { on: ALL, anc: { after: "fajr", len: 20 } }),
      d("f", "15:40", "15:50", "📿 Evening azkar", "📿 أذكار المسا", { on: ALL, cat: "deen", zk: "masaa", anc: { after: "asr", len: 10 } }),
      // owner, 2026-12-07: gym 3 mornings (the day off and two work days), sport 2 nights inside the free time; the other mornings rest
      // owner, 2026-12-22: gym 3 mornings, sport 1 night (the day off, after Isha); no block on the other days
      d("m", "06:15", "07:45", "🏋️ Gym (1 h 30)", "🏋️ جيم (ساعة ونص)", { cat: "fitness", on: [0, 1, 3], life: "gym" }),
      d("f", "19:30", "21:00", "⚽ Sport: padel, football or swimming (1 h 30)", "⚽ رياضة: بادل أو كورة أو سباحة (ساعة ونص)", { cat: "fitness", on: [5], life: "sport", anc: { after: "isha", len: 90 } }),
      d("m", "07:45", "08:00", "🚿 Shower and get dressed", "🚿 دش واِلبس", { on: ALL }),
      d("m", "08:00", "08:30", "🍳 Breakfast (30 min)", "🍳 فطار (30 دقيقة)", { cat: "food", on: ALL }),
      d("w", "08:30", "09:30", "🧠 Learning (1 h)", "🧠 تعلّم (ساعة)", { cat: "learn", pomo: 1, on: W6 }),
      d("w", "09:30", "10:00", "🚗 Get ready and drive to the office", "🚗 اجهز وروح المكتب", { cat: "life", on: W6 }),
      d("w", "18:50", "19:05", "🚗 Drive home, to the masjid for Isha", "🚗 روّح، وعلى المسجد للعشا", { cat: "life", on: W6, anc: { before: "isha", len: 15 } }),
      // free time: after the evening focus block, 9:45 PM to sleep (Friday 10:05 PM); Sunday keeps the whole evening.
      // Lights off 10:35 PM for 7 h of sleep
      d("f", "19:20", "22:35", "💑 Free time with my wife, phone away", "💑 وقت حر مع مراتي، والموبايل بعيد", { cat: "wife", on: [0], anc: { free: 1 } }),
      d("f", "21:45", "22:35", "💑 Free time with my wife, phone away", "💑 وقت حر مع مراتي، والموبايل بعيد", { cat: "wife", on: [1, 3, 6], anc: { free: 1 } }),
      d("f", "21:45", "22:35", "🤝 Free time with friends", "🤝 وقت حر مع الصحاب", { cat: "friends", on: [4], anc: { free: 1 } }),
      d("f", "21:45", "22:35", "👨‍👩‍👧 Free time with the family", "👨‍👩‍👧 وقت حر مع العيلة", { cat: "family", on: [2], anc: { free: 1 } }),
      d("f", "22:05", "22:35", "👨‍👩‍👧 Free time with the family", "👨‍👩‍👧 وقت حر مع العيلة", { cat: "family", on: [5], anc: { free: 1 } })
    ],
    days: {
      // block 1: 14:45 – 18:50 (3 h 35, Asr and Maghrib out) · block 2 after Isha: 19:20 – 21:45 (2 h 25)
      1: day([B(BUG, "14:45", "15:25", A1), B(BUG, "15:40", "17:30", A2), B(BUG, "17:45", "18:50", A3), B(FEAT, "19:20", "21:45", A4)]),
      2: day([B(SCRIPT, "14:45", "15:25", A1), B(SCRIPT, "15:40", "17:30", A2), B(SCRIPT, "17:45", "18:50", A3), B(SHOOT, "19:20", "21:45", A4)]),
      3: day([B(SYS, "14:45", "15:25", A1), B(SYS, "15:40", "17:30", A2), B(SYS, "17:45", "18:50", A3), B(AUTO, "19:20", "21:45", A4)]),
      4: day([B(EDIT, "14:45", "15:25", A1), B(EDIT, "15:40", "17:30", A2), B(EDIT, "17:45", "18:50", A3), B(EDIT, "19:20", "21:45", A4)]),
      // Friday: the Jumu'ah moves the office to 15:05, so block 2 runs to 22:05; analysis 3 h, script 3 h
      5: [
        d("w", "10:00", "12:40", "🏢 Part-time job: the urgent things first, then the day's work", "🏢 البارت تايم: المستعجل الأول وبعدين شغل اليوم", { cat: "office", pomo: 1, anc: { from: "10:00", before: "dhuhr" } }),
        d("w", "13:15", "13:45", "🍽️ Lunch (30 min)", "🍽️ غدا (30 دقيقة)", { cat: "food", anc: { after: "dhuhr", len: 30, from: "13:15" } }),
        d("w", "13:45", "15:05", "🏢 Part-time job work, then wrap up", "🏢 شغل البارت تايم وبعدين قفّل", { cat: "office", pomo: 1, anc: { after: "dhuhr", gap: 30, from: "13:45", before: "asr", to: "15:05" } }),
        B(ANALYSIS, "15:05", "15:25", { from: "15:05", before: "asr" }), B(ANALYSIS, "15:40", "17:30", A2), B(ANALYSIS, "17:45", "18:35", { after: "maghrib", before: "isha", gb: 30 }), B(NEXT, "18:35", "18:50", { before: "isha", gb: 15, len: 15 }),
        B(NEXT, "19:20", "22:05", { after: "isha", to: "22:05" })
      ],
      6: day([B(EDIT, "14:45", "15:25", A1), B(EDIT, "15:40", "17:30", A2), B(EDIT, "17:45", "18:50", A3), B(SCHED, "19:20", "20:20", { after: "isha", len: 60, to: "21:45" }), B(DIST, "20:20", "21:45", { after: "isha", gap: 60, to: "21:45" })]),
      // Sunday: full day off, no work at all; the people are in the evening, like every day
      0: [
        d("f", "08:30", "12:25", "🌿 Day off: rest, errands, the house", "🌿 إجازة: راحة ومشاوير والبيت", { cat: "rest", anc: { from: "08:30", before: "dhuhr", to: "12:25" } }),
        d("f", "12:40", "13:10", "🍽️ Lunch (30 min)", "🍽️ غدا (30 دقيقة)", { cat: "food", anc: LUNCH }),
        d("f", "13:10", "15:25", "🌿 Day off: rest", "🌿 إجازة: راحة", { cat: "rest", anc: { after: "dhuhr", gap: 30, from: "13:10", before: "asr" } }),
        d("f", "15:40", "17:30", "🌿 Day off: rest", "🌿 إجازة: راحة", { cat: "rest", anc: A2 }),
        d("f", "17:45", "18:50", "🌿 Rest", "🌿 راحة", { cat: "rest", anc: A3 }),
        d("f", "18:50", "19:05", "📋 Plan Monday: open Tomorrow in the Today tab", "📋 خطّط للاثنين: افتح بكرة في تاب النهارده", { cat: "life", anc: { before: "isha", len: 15 } })
      ]
    } };
}

/* The full-time and business weeks, built the same way as the part-time one (prayers go in by themselves).
   Full-time (phase 2): learning 30 min · job 9:30–18:50 (≈ 8 h after Dhuhr, Asr, Maghrib) · after Isha one
   focus block, 19:20–21:45, the day's own (media + hiring or business + hiring).
   Business (phase 3): learning 2 h · business 10:30–16:30 + wrap up (≈ 5.5 h) · media 16:30–20:45 (≈ 3.5 h). */
const MODE_LBL = {
  full: {
    1: { ico: "🛠️", fen: "Job · Product", far: "الوظيفة · المنتج", len: "Job 8 h · learning 30 min · after Isha: Product + hiring 2 h 25", lar: "الوظيفة 8 ساعات · تعلّم نص ساعة · بعد العشا: المنتج + تعيين ساعتين و25 د" },
    2: { ico: "🎥", fen: "Job · Script · Shoot", far: "الوظيفة · سكريبت · تصوير", len: "Job 8 h · learning 30 min · after Isha: Media script and shoot 2 h 25", lar: "الوظيفة 8 ساعات · تعلّم نص ساعة · بعد العشا: ميديا سكريبت وتصوير ساعتين و25 د" },
    3: { ico: "⚙️", fen: "Job · System", far: "الوظيفة · السيستم", len: "Job 8 h · learning 30 min · after Isha: Business System + hiring 2 h 25", lar: "الوظيفة 8 ساعات · تعلّم نص ساعة · بعد العشا: سيستم البيزنس + تعيين ساعتين و25 د" },
    4: { ico: "🎬", fen: "Job · Edit", far: "الوظيفة · مونتاج", len: "Job 8 h · learning 30 min · after Isha: Media edit 2 h 25", lar: "الوظيفة 8 ساعات · تعلّم نص ساعة · بعد العشا: ميديا مونتاج ساعتين و25 د" },
    5: { ico: "📊", fen: "Job · Analysis · Script", far: "الوظيفة · تحليل · سكريبت", len: "Job 8 h · learning 30 min · after Isha: Product analysis 1 h 15, script next week 1 h 10", lar: "الوظيفة 8 ساعات · تعلّم نص ساعة · بعد العشا: تحليل المنتج ساعة و15 د، سكريبت الأسبوع الجاي ساعة و10 د" },
    6: { ico: "📣", fen: "Job · Schedule · Distribute", far: "الوظيفة · جدولة · توزيع", len: "Job 8 h · learning 30 min · after Isha: Media schedule and distribute 2 h 25", lar: "الوظيفة 8 ساعات · تعلّم نص ساعة · بعد العشا: ميديا جدولة وتوزيع ساعتين و25 د" },
    0: DAY[0]
  },
  biz: {
    1: { ico: "🛠️", fen: "Product · Script", far: "المنتج · سكريبت", len: "Learning 2 h · Product: bugs and features 5 h 30 · Media: script 3 h 30", lar: "تعلّم ساعتين · المنتج: أخطاء وميزات 5 س 30 د · ميديا: سكريبت 3 س 30 د" },
    2: { ico: "⚙️", fen: "System · Shoot", far: "السيستم · تصوير", len: "Learning 2 h · Business System 5 h 30 · Media: shoot 3 h 30", lar: "تعلّم ساعتين · سيستم البيزنس 5 س 30 د · ميديا: تصوير 3 س 30 د" },
    3: { ico: "🛠️", fen: "Product · Edit", far: "المنتج · مونتاج", len: "Learning 2 h · Product: features 5 h 30 · Media: edit 3 h 30", lar: "تعلّم ساعتين · المنتج: ميزات 5 س 30 د · ميديا: مونتاج 3 س 30 د" },
    4: { ico: "🤖", fen: "Automation · Edit", far: "الأتمتة · مونتاج", len: "Learning 2 h · Business System: automation 5 h 30 · Media: edit 3 h 30", lar: "تعلّم ساعتين · سيستم البيزنس: الأتمتة 5 س 30 د · ميديا: مونتاج 3 س 30 د" },
    5: { ico: "📊", fen: "Analysis · Script", far: "تحليل · سكريبت", len: "Learning 2 h · Product: analysis 5 h 30 · Media: script next week 3 h 30", lar: "تعلّم ساعتين · المنتج: تحليل 5 س 30 د · ميديا: سكريبت الأسبوع الجاي 3 س 30 د" },
    6: { ico: "📣", fen: "Team · Distribute", far: "الفريق · توزيع", len: "Learning 2 h · Business: team and hiring 5 h 30 · Media: schedule and distribute 3 h 30", lar: "تعلّم ساعتين · البيزنس: الفريق والتعيين 5 س 30 د · ميديا: جدولة وتوزيع 3 س 30 د" },
    0: DAY[0]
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
  var days = { 0: base.days[0] }, lunch = function () { return d("w", "12:40", "13:10", "🍽️ Lunch (30 min)", "🍽️ غدا (30 دقيقة)", { cat: "food", anc: { after: "dhuhr", len: 30, from: "12:40" } }); };
  var after = function (o, anc) { o.anc = anc; return o; }, PM = { after: "isha", to: "21:45" };
  if (m === "full") {
    md = md.concat([
      d("w", "08:30", "09:00", "🧠 Learning (30 min)", "🧠 تعلّم (نص ساعة)", { cat: "learn", pomo: 1, on: W6 }),
      d("w", "09:00", "09:30", "🚗 Get ready and drive to work", "🚗 اجهز وروح الشغل", { cat: "life", on: W6 }),
      d("w", "18:50", "19:05", "🚗 Drive home, to the masjid for Isha", "🚗 روّح، وعلى المسجد للعشا", { cat: "life", on: W6 })
    ]);
    var job = function () { return [
      d("w", "09:30", "12:40", "💼 Full-time job: the day's work", "💼 الوظيفة: شغل اليوم", { cat: "fulljob", pomo: 1 }), lunch(),
      d("w", "13:10", "18:50", "💼 Full-time job work, then wrap up", "💼 شغل الوظيفة وبعدين قفّل", { cat: "fulljob", pomo: 1, anc: { after: "dhuhr", gap: 30, from: "13:10", to: "18:50" } })]; };
    var E = {
      1: [["product", "🛠️ Product + hiring: bugs, features, the developer", "🛠️ المنتج + التعيين: أخطاء وميزات والمطوّر"]],
      2: [["content", "🎥 Media + hiring: script and shoot", "🎥 ميديا + التعيين: سكريبت وتصوير"]],
      3: [["system", "⚙️ Business System + hiring: operations", "⚙️ سيستم البيزنس + التعيين: التشغيل"]],
      4: [["content", "🎬 Media: edit (or review the editor's cut)", "🎬 ميديا: مونتاج (أو راجع شغل المونتير)"]],
      6: [["content", "📣 Media: schedule and distribute", "📣 ميديا: جدولة وتوزيع"]]
    };
    [1, 2, 3, 4, 6].forEach(function (k) { days[k] = job().concat([after(b(E[k][0], "19:20", "21:45"), PM)]); });
    days[5] = job().concat([after(b(["product", "📊 Product: analysis", "📊 المنتج: تحليل"], "19:20", "20:35"), { after: "isha", len: 75, to: "21:45" }), after(b(["content", "✍️ Media: script next week's videos", "✍️ ميديا: سكريبت فيديوهات الأسبوع الجاي"], "20:35", "21:45"), { after: "isha", gap: 75, to: "21:45" })]);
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
      days[k] = [b(BZ[k][0], "10:30", "12:40"), lunch(), after(b(BZ[k][0], "13:10", "16:30"), { after: "dhuhr", gap: 30, from: "13:10", to: "16:30" }), b(BZ[k][1], "16:30", "18:50"), after(b(BZ[k][1], "19:20", "20:45"), { after: "isha", len: 85 }),
        d("w", "20:45", "21:15", "📋 Wrap up: tick the day, plan tomorrow", "📋 قفّل اليوم وخطّط لبكرة", { cat: "plan", pomo: 1, anc: { after: "isha", gap: 85, len: 30 } })];
    });
  }
  return { days: days, myday: md, lbl: JSON.parse(JSON.stringify(MODE_LBL[m])) };
}

// the owner's own names for some categories (2026-12-21, audit /now item 28): the public js/tools/week.js only has
// neutral ones and takes these from here (cat), behind the sign-in
const CAT_LBL = {
  office: { en: "Part-time · 4 h a day", ar: "البارت تايم · 4 ساعات في اليوم" },
  fulljob: { en: "Full-time job · 8 h a day", ar: "الوظيفة الفول تايم · 8 ساعات في اليوم" },
  job: { en: "Job search", ar: "البحث عن وظيفة" },
  udacity: { en: "Udacity", ar: "يوداسيتي" },
  wife: { en: "Wife", ar: "مراتي" }
};

export function weekDefaults() {
  return { v: WEEK_V, day: DAY, modeLbl: MODE_LBL, cat: CAT_LBL, modes: { part: seedMode("part"), full: seedMode("full"), biz: seedMode("biz") } };
}
