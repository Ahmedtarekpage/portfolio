/* My year — the year plan inside /time (owner, 2026-12-30: first its own page /goals, then "time and goals has to be
   in the same page"): Time → Goals → My year, and today's habit cards under the day in Time's Today.
   Data: GET /api/goals?life=year&year=Y, writes through /api/goals?life=… (api/_lib/life.js).
   The 3D scene is js/tools/goals-3d.js, loaded only when the dashboard is on screen; without WebGL the same
   numbers are drawn flat. */
(function () {
  "use strict";

  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const T = (en, ar) => (window.T ? window.T(en, ar) : en);
  const AR = () => !!(window.I18N && window.I18N.ar);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const num = (v) => (v === null || v === undefined || v === "" ? null : Number(v));
  const clamp01 = (x) => Math.max(0, Math.min(1, x));
  const pctTxt = (x) => (x == null ? "—" : Math.round(x * 100) + "%");
  const fmtN = (n) => (n == null ? "—" : Number.isInteger(+n) ? String(+n) : (+n).toFixed(1));
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const PLAN_START = "2027-01-01";
  const BORN = { y: 1998, m: 5 }; // owner's memory: born May 1998 — ages next to years

  function iso(d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  const todayISO = () => iso(new Date());
  function addDays(s, n) { const d = new Date(s + "T12:00:00"); d.setDate(d.getDate() + n); return iso(d); }
  const dow = (s) => new Date(s + "T12:00:00").getDay();
  const daysBetween = (a, b) => Math.round((new Date(b + "T12:00:00") - new Date(a + "T12:00:00")) / 864e5);
  function fmtDay(s, long) {
    return new Date(s + "T12:00:00").toLocaleDateString(AR() ? "ar-EG" : "en-GB", long ? { weekday: "short", day: "numeric", month: "short", year: "numeric" } : { day: "numeric", month: "short", year: "numeric" });
  }
  function ageAt(s) { const y = +s.slice(0, 4), m = +s.slice(5, 7); return y - BORN.y - (m < BORN.m ? 1 : 0); }
  const nameKey = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, " ").trim();
  const hm2m = (hm) => { const p = String(hm || "").split(":"); return p.length < 2 ? null : +p[0] * 60 + +p[1]; };
  function clock(m) {
    if (m == null) return "";
    m = ((Math.round(m) % 1440) + 1440) % 1440;
    const h = Math.floor(m / 60), mm = String(m % 60).padStart(2, "0");
    return (h % 12 || 12) + ":" + mm + (AR() ? (h < 12 ? " ص" : " م") : h < 12 ? " AM" : " PM");
  }

  function api(path, opts) {
    opts = opts || {};
    return fetch(path, { method: opts.method || "GET", headers: { "Content-Type": "application/json" }, credentials: "same-origin",
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body) })
      .then((r) => r.json().catch(() => ({})).then((d) => {
        if (r.status === 401) throw new Error("Sign in");
        if (!r.ok) throw new Error(d.error || T("Request failed", "الطلب فشل") + " (" + r.status + ")");
        return d;
      }));
  }
  const life = (q) => "/api/goals?life=" + q;

  let toastT;
  function toast(msg, bad) {
    const t = $("#toast");
    t.textContent = msg; t.className = "toast" + (bad ? " toast--error" : ""); t.hidden = false;
    clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 2600);
  }

  /* ---------------- the look: 3D icons, colours, shapes ---------------- */
  const ICONS = ["🕌", "📿", "📖", "🤲", "🌙", "🕋", "💪", "🏃", "🚶", "🏋️", "🧘", "🥗", "🍎", "💧", "😴", "⚖️", "🫀", "🦷",
    "🏢", "💼", "💰", "💵", "🪙", "📈", "🚀", "🎯", "🧠", "📚", "🎓", "✍️", "📝", "🎥", "🎬", "📱", "🎙️", "💻", "🛠️", "🤝", "📞", "📧",
    "🏠", "🚗", "✈️", "👨‍👩‍👧", "❤️", "🌱", "🎨", "🎵", "⏰", "✅", "⭐", "🔥", "🧹", "🛒", "🧾", "🗣️", "🧪", "🌍", "☀️", "🌅"];
  const COLORS = ["#2bb673", "#ff7a59", "#6c8cff", "#f5b700", "#9b6bff", "#ff4d8d", "#22b8cf", "#8bc34a", "#ff9f43", "#a0aec0"];
  const SHAPES = [["orb", "●", "Orb", "كرة"], ["cube", "■", "Cube", "مكعب"], ["gem", "◆", "Gem", "جوهرة"], ["capsule", "⬮", "Capsule", "كبسولة"], ["jar", "⚱", "Jar", "برطمان"], ["star", "★", "Star", "نجمة"]];
  // a 3D-looking tile: the icon on a glossy clay shape in its colour
  function tile(icon, color, shape, size, extra) {
    return '<span class="g3d g3d--' + esc(shape || "orb") + (size ? " g3d--" + size : "") + ' no-icons" style="--c:' + esc(color || "#6c8cff") + '"' + (extra || "") + ">" +
      '<span class="g3d__ico">' + esc(icon || "⭐") + "</span></span>";
  }

  /* ---------------- vessels: each habit is a glass thing that fills as you do it (owner, 2026-12-30: "water has to see
     3d cup that water loading inside"). Water is a glass of water, the masjid a dome, steps a shoe, the gym a dumbbell…
     [outline, top y, bottom y, liquid colour, extra lines drawn on top] in a 64 × 64 box. */
  const VESSELS = {
    cup: ["M14 8H50L45.5 56Q45 60 41 60H23Q19 60 18.5 56Z", 10, 60, "#3fa9f5", '<ellipse cx="32" cy="8" rx="18" ry="2.6" class="gv__ln"/>'],
    dome: ["M14 60V36Q14 18 32 12Q50 18 50 36V60Z", 14, 60, "#f2b84b", '<path d="M32 12V5" class="gv__ln"/><circle cx="32" cy="4" r="2.2" class="gv__dot"/><path d="M27 60V51Q32 45 37 51V60" class="gv__ln"/>'],
    beads: ["M12 30a20 20 0 1 0 40 0a20 20 0 1 0-40 0Z", 10, 50, "#36c08e", '<path d="M32 50V60M28 60H36" class="gv__ln"/><circle cx="32" cy="30" r="9" class="gv__ln"/>'],
    moon: ["M38 6A26 26 0 1 0 58 46A21 21 0 1 1 38 6Z", 6, 58, "#8b7cf6", '<path d="M50 10l1.5 3 3 1.5-3 1.5-1.5 3-1.5-3-3-1.5 3-1.5z" class="gv__dot"/>'],
    book: ["M10 12Q10 8 14 8H50Q54 8 54 12V52Q54 56 50 56H14Q10 56 10 52Z", 8, 56, "#ff9a62", '<path d="M18 8V56M26 20H46M26 28H46" class="gv__ln"/>'],
    shoe: ["M6 50V26Q6 18 14 20L26 24Q32 32 42 33L54 35Q60 37 60 45V50Q60 54 56 54H10Q6 54 6 50Z", 19, 54, "#ff6b8a", '<path d="M6 47H60M18 26l4 4M24 28l4 4" class="gv__ln"/>'],
    bowl: ["M6 30H58Q58 54 36 57H28Q6 54 6 30Z", 30, 57, "#7cc96b", '<ellipse cx="32" cy="30" rx="26" ry="3" class="gv__ln"/><path d="M24 22q-3-4 0-8M32 22q-3-4 0-8M40 22q-3-4 0-8" class="gv__ln gv__steam"/>'],
    dumbbell: ["M4 22Q4 18 8 18H14Q18 18 18 22V28H46V22Q46 18 50 18H56Q60 18 60 22V42Q60 46 56 46H50Q46 46 46 42V36H18V42Q18 46 14 46H8Q4 46 4 42Z", 18, 46, "#ff7a59", ""],
    bottle: ["M22 4H42V12L46 18V56Q46 60 42 60H22Q18 60 18 56V18L22 12Z", 12, 60, "#d9a066", '<path d="M22 12H42" class="gv__ln"/>'],
    hourglass: ["M14 4H50V10Q50 24 36 32Q50 40 50 54V60H14V54Q14 40 28 32Q14 24 14 10Z", 4, 60, "#f5b700", '<path d="M12 4H52M12 60H52" class="gv__ln"/>'],
    bubble: ["M10 10H54Q58 10 58 14V40Q58 44 54 44H26L16 54V44H10Q6 44 6 40V14Q6 10 10 10Z", 10, 44, "#4fa3ff", '<circle cx="22" cy="27" r="2.5" class="gv__dot"/><circle cx="32" cy="27" r="2.5" class="gv__dot"/><circle cx="42" cy="27" r="2.5" class="gv__dot"/>'],
    bulb: ["M32 4A20 20 0 0 1 44 40V48H20V40A20 20 0 0 1 32 4Z", 4, 48, "#ffcc33", '<path d="M22 53H42M25 58H39" class="gv__ln"/>'],
    envelope: ["M10 14H54Q58 14 58 18V48Q58 52 54 52H10Q6 52 6 48V18Q6 14 10 14Z", 14, 52, "#ff8fb1", '<path d="M7 16L32 36L57 16" class="gv__ln"/>'],
    phone: ["M20 4H44Q48 4 48 8V56Q48 60 44 60H20Q16 60 16 56V8Q16 4 20 4Z", 4, 60, "#7c8cff", '<path d="M28 9H36" class="gv__ln"/><path d="M28 26L39 32L28 38Z" class="gv__dot"/>'],
    briefcase: ["M8 20H56Q60 20 60 24V54Q60 58 56 58H8Q4 58 4 54V24Q4 20 8 20Z", 20, 58, "#c08a55", '<path d="M24 20V14Q24 11 27 11H37Q40 11 40 14V20M4 34H60" class="gv__ln"/>'],
    play: ["M8 14H56Q62 14 62 20V44Q62 50 56 50H8Q2 50 2 44V20Q2 14 8 14Z", 14, 50, "#ff4d4d", '<path d="M27 23L41 32L27 41Z" class="gv__dot"/>'],
    flask: ["M26 4H38V20Q54 28 54 42A22 18 0 0 1 10 42Q10 28 26 20Z", 20, 60, null, '<path d="M24 4H40" class="gv__ln"/>'],
  };
  const VESSEL_OF_ICON = { "💧": "cup", "🥤": "cup", "☕": "cup", "🕌": "dome", "🕋": "dome", "📿": "beads", "🤲": "beads", "🌙": "moon", "😴": "moon",
    "📖": "book", "📚": "book", "🎓": "book", "📝": "book", "✍️": "book", "🚶": "shoe", "🏃": "shoe", "🥗": "bowl", "🍎": "bowl", "🍗": "bottle",
    "🏋️": "dumbbell", "💪": "dumbbell", "⏱️": "hourglass", "⏳": "hourglass", "⏰": "hourglass", "🗣️": "bubble", "🐦": "bubble", "📞": "phone",
    "🤖": "bulb", "🧠": "bulb", "💡": "bulb", "📧": "envelope", "📱": "phone", "💼": "briefcase", "🏢": "briefcase", "🎥": "play", "🎬": "play" };
  const VESSEL_WORDS = [[/water|مي[اه]ه?/i, "cup"], [/masjid|pray|مسجد|صلا/i, "dome"], [/azkar|اذكار|أذكار/i, "beads"], [/fast|sleep|bed|صيام|نوم/i, "moon"],
    [/quran|قرآن|book|course|learn|كتاب|كورس/i, "book"], [/step|walk|run|خطو|مشي/i, "shoe"], [/food|meal|اكل|أكل/i, "bowl"], [/gym|hiit|workout|جيم/i, "dumbbell"],
    [/protein|بروتين/i, "bottle"], [/hour|ساع/i, "hourglass"], [/youtube|video|فيديو/i, "play"], [/short/i, "phone"], [/linkedin|job|شغل/i, "briefcase"],
    [/ x |x post|tweet|sales|بيع/i, "bubble"], [/appl|follow|تقديم/i, "envelope"], [/\bai\b|idea|فكر/i, "bulb"]];
  function vesselKind(h) {
    if (h.icon && VESSEL_OF_ICON[h.icon]) return VESSEL_OF_ICON[h.icon];
    const n = " " + (h.name || "") + " ";
    for (const [re, k] of VESSEL_WORDS) if (re.test(n)) return k;
    return "flask";
  }
  let vesselN = 0;
  const lastLevel = new Map(); // where each vessel's liquid was last drawn, so a tick rises from there
  function vessel(h, f, color, key) {
    const k = vesselKind(h), [d, y0, y1, liq0, extra] = VESSELS[k], liq = liq0 || color || "#6c8cff";
    const ff = Math.max(0, Math.min(1, f || 0));
    const lvl = ff >= 1 ? y0 - 4 : y1 - ff * (y1 - y0); // the top of the liquid; full goes past the rim so the wave is out of sight
    const from = lastLevel.has(key) ? lastLevel.get(key) : lvl;
    lastLevel.set(key, lvl);
    const u = "gv" + ++vesselN;
    // the wave is wider than the box and slides sideways; the liquid is shaded darker at the sides so it reads round
    const wave = "M-64 0q8-3.5 16 0t16 0t16 0t16 0t16 0t16 0t16 0t16 0t16 0t16 0t16 0t16 0V80H-64Z";
    return '<span class="gv gv--' + k + (ff >= 1 ? " is-full" + (from !== lvl ? " is-pop" : "") : ff > 0 ? " is-part" : "") + '" aria-hidden="true">' +
      '<svg viewBox="-2 -2 68 68" width="100%" height="100%" focusable="false"><defs>' +
      '<clipPath id="' + u + 'c"><path d="' + d + '"/></clipPath>' +
      '<linearGradient id="' + u + 'l" x1="0" x2="1"><stop offset="0" stop-color="' + liq + '" stop-opacity=".95"/><stop offset=".45" stop-color="' + liq + '" stop-opacity=".62"/><stop offset="1" stop-color="' + liq + '" stop-opacity="1"/></linearGradient>' +
      '<linearGradient id="' + u + 'g" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity=".7"/><stop offset=".55" stop-color="#fff" stop-opacity=".18"/><stop offset="1" stop-color="#fff" stop-opacity=".5"/></linearGradient>' +
      '</defs>' +
      '<path d="' + d + '" class="gv__edge"/>' +
      '<path d="' + d + '" fill="url(#' + u + 'g)"/>' +
      '<g clip-path="url(#' + u + 'c)"><g class="gv__lvl" style="--from:' + from.toFixed(1) + 'px;--to:' + lvl.toFixed(1) + 'px;transform:translateY(' + lvl.toFixed(1) + 'px)">' +
      '<path class="gv__wave gv__wave--b" d="' + wave + '" fill="' + liq + '" opacity=".45"/>' +
      '<path class="gv__wave" d="' + wave + '" fill="url(#' + u + 'l)"/>' +
      (ff > 0 ? '<circle class="gv__bub" cx="26" cy="14" r="1.6"/><circle class="gv__bub gv__bub--2" cx="38" cy="20" r="1.2"/>' : "") +
      '</g><path d="M17 14Q15 34 18 54" class="gv__shine"/></g>' +
      '<path d="' + d + '" class="gv__rim"/>' + (extra || "") + "</svg></span>";
  }

  /* ---------------- state ---------------- */
  const S = {
    year: null, data: null, day: null, mode: "today", filter: "all", tab: "today", times: null, three: null, threeTried: false,
    cat: new Map(), yg: new Map(), habit: new Map(), logs: new Map(), // "hid|day" -> log
  };
  function defaultYear() { const t = todayISO(); return t < PLAN_START ? 2027 : +t.slice(0, 4); }
  function defaultDay() { const t = todayISO(); return t < PLAN_START && S.year === 2027 ? PLAN_START : t.slice(0, 4) === String(S.year) ? t : S.year + "-01-01"; }

  function index() {
    const d = S.data;
    S.cat = new Map(d.cats.map((c) => [c.id, c]));
    S.yg = new Map(d.year_goals.map((g) => [g.id, g]));
    S.habit = new Map(d.habits.map((h) => [h.id, h]));
    S.logs = new Map(d.logs.map((l) => [l.habit_id + "|" + l.day, l]));
  }

  function load() {
    return api(life("year&year=" + S.year)).then((d) => { S.data = d; index(); render(); weekSync(); });
  }

  /* ---------------- My week is the one place prayers and azkar are ticked (2027-01-01 audit) ----------------
     A habit that is the same thing as a row of My week (a prayer in the masjid, the morning or evening azkar) follows
     that row's ✓ on the Today card: ticked there, it is ticked here. Today and yesterday only. A tick made on another
     page (/now) is picked up the next time this page opens; a habit ticked here by hand is never unticked by the week
     unless its row is unticked there. */
  const AZ_RE = /azkar|adhkar|أذكار|اذكار/i;
  function linkOf(h) {
    if (!h || h.input === "value" || h.freq === "per_week" || h.follow_habit_id) return null;
    const s = h.name || "";
    if (AZ_RE.test(s)) return /masaa|evening|مسا/i.test(s) ? "az:masaa" : /sabah|morning|صباح/i.test(s) ? "az:sabah" : null;
    if (h.timing === "prayer" && h.prayer && /masjid|mosque|مسجد|جماعة/i.test(s)) return "pray:" + h.prayer;
    return null;
  }
  const wkPrev = new Map();
  function weekSync() {
    if (!S.data || !window.MyWeek || !window.MyWeek.linked || !(window.MyWeek.loaded && window.MyWeek.loaded())) return;
    const t = todayISO();
    [addDays(t, -1), t].forEach((day) => {
      const now = new Set(window.MyWeek.linked(day)), prev = wkPrev.get(day);
      wkPrev.set(day, now);
      S.data.habits.forEach((h) => {
        const L = linkOf(h); if (!L || !isActive(h, day) || !isDue(h, day)) return;
        const on = now.has(L), isOn = frac(h, logOf(h, day)) >= 1;
        if (prev ? on !== prev.has(L) && on !== isOn : on && !isOn) setLog(h, day, on ? perDay(h, day) : 0, null);
      });
    });
  }
  window.addEventListener("myweek:change", () => setTimeout(weekSync, 0));
  window.addEventListener("myweek:ready", () => setTimeout(weekSync, 0));

  /* ---------------- the numbers ---------------- */
  const logOf = (h, day) => S.logs.get(h.id + "|" + day) || null;
  // a habit is on between its dates, and (when set) until its year goal is reached — the day it was reached it still shows
  // the weeks between the plan's cycles are rest weeks: a habit marked "pauses" waits for the next cycle
  function isRest(day) {
    const c = CYCLES.slice(1).map((x) => x[0].split("|"));
    if (!c.length || day < c[0][0] || day > c[c.length - 1][1].slice(0, 4) + "-12-31") return false;
    return !c.some(([a, b]) => a <= day && day <= b);
  }
  function isActive(h, day) {
    if (h.rest_pause && isRest(day)) return false;
    if (h.active_from && day < String(h.active_from).slice(0, 10)) return false;
    if (h.active_to && day > String(h.active_to).slice(0, 10)) return false;
    const until = h.until_goal_id && S.yg.get(h.until_goal_id);
    // (2027-01-01 audit) a sum goal has no "reached on" day: once reached, the habit stops from the next day on, and
    // today too unless today's tick is the one that reached it
    if (until && ygPct(until) >= 1 && (until.kind === "measure" ? day > reachedOn(until) : day > todayISO() || (day === todayISO() && !((logOf(h, day) || {}).count > 0 || (logOf(h, day) || {}).value > 0)))) return false;
    return true;
  }
  // the day a measure goal first hit its target (its readings), or today for a sum goal
  function reachedOn(g) {
    if (g.kind === "measure") { const t = num(g.target), st = num(g.start_value) ?? 0, up = t >= st; const r = readings(g).find((x) => (up ? x.v >= t : x.v <= t)); return r ? r.day : todayISO(); }
    return todayISO();
  }
  // a follow-up habit: asked as many times as its habit was done follow_days before
  function followNeed(h, day) {
    const src = S.habit.get(h.follow_habit_id); if (!src) return 0;
    const l = logOf(src, addDays(day, -(h.follow_days || 7)));
    return l ? (src.input === "value" ? (frac(src, l) >= 1 ? 1 : 0) : l.count) : 0;
  }
  const perDay = (h, day) => (h.follow_habit_id && day ? Math.max(followNeed(h, day), 1) : h.timing === "each_prayer" ? Math.max(h.per_day || 5, 1) : Math.max(h.per_day || 1, 1));
  function weekStart(day) { const k = (dow(day) + 6) % 7; return addDays(day, -k); } // weeks start on Monday
  function weekCount(h, day, skipDay) {
    const a = weekStart(day); let n = 0;
    for (let i = 0; i < 7; i++) { const x = addDays(a, i); if (x === skipDay) continue; const l = logOf(h, x); if (l) n += h.input === "value" ? (frac(h, l) >= 1 ? 1 : 0) : l.count; }
    return n;
  }
  // a number habit's target that day: its own number, or its category's weekly hours in that day's quarter (Time)
  // shared over the days it is due in a week
  function targetOf(h, day) {
    if (h.target_from !== "quarter_hours") return num(h.value_target);
    const q = quarterOf(day), c = S.cat.get(h.cat_id);
    const qc = q && c && (S.data.quarter_cats || []).find((x) => x.quarter_id === q.id && nameKey(x.name) === nameKey(c.name));
    const wk = qc ? num(qc.weekly_hours) : null;
    if (!wk) return num(h.value_target);
    const perWeek = h.freq === "days" ? (h.days || []).length || 7 : h.freq === "per_week" ? h.per_week || 1 : 7;
    return Math.round((wk / perWeek) * 10) / 10;
  }
  function frac(h, l) {
    if (!l) return 0;
    if (h.input === "value") { const v = num(l.value) || 0, t = targetOf(h, l.day); return t ? clamp01(v / t) : v > 0 ? 1 : 0; }
    if (h.freq === "per_week" && !h.follow_habit_id) return l.count > 0 ? 1 : 0;
    return clamp01(l.count / perDay(h, l.day));
  }
  // how full a habit is, as a number anyone reads at a glance: "1.5 / 3 L", "3 / 6", "2 / 3 this week" (owner,
  // 2026-12-30: "easy numerical visualization of loading"). A habit for some days a week fills over the week.
  function progressOf(h, day) {
    const l = logOf(h, day);
    if (h.input === "value") {
      const v = l && l.value != null ? num(l.value) : 0, t = targetOf(h, day);
      return { f: frac(h, l), a: fmtN(v), b: t ? fmtN(t) : "", unit: h.value_unit || "" };
    }
    if (h.freq === "per_week" && !h.follow_habit_id) {
      const n = h.per_week || 1, w = weekCount(h, day, day) + (l ? l.count : 0);
      return { f: clamp01(w / n), a: String(w), b: String(n), unit: T("this week", "الأسبوع ده") };
    }
    const n = perDay(h, day), c = l ? l.count : 0;
    return { f: clamp01(c / n), a: String(Math.min(c, n)), b: String(n), unit: "" };
  }
  function isDue(h, day) {
    if (!isActive(h, day)) return false;
    if (h.follow_habit_id) return followNeed(h, day) > 0 || !!(logOf(h, day) && logOf(h, day).count > 0);
    if (h.freq === "days") return (h.days || []).includes(dow(day));
    if (h.freq === "per_week") return weekCount(h, day, day) < (h.per_week || 1) || !!(logOf(h, day) && logOf(h, day).count > 0);
    return true;
  }
  function catHabits(c) { return S.data.habits.filter((h) => h.cat_id === c.id); }
  function catToday(c, day) {
    const hs = catHabits(c).filter((h) => isDue(h, day));
    if (!hs.length) return null;
    return hs.reduce((s, h) => s + frac(h, logOf(h, day)), 0) / hs.length;
  }
  function quarterOf(day) { return (S.data.quarters || []).find((q) => q.start_date <= day && q.end_date >= day) || null; }
  function catQuarterGoals(c, day) {
    const q = quarterOf(day); if (!q) return [];
    const mine = new Set(S.data.year_goals.filter((g) => g.cat_id === c.id).map((g) => g.id));
    return S.data.quarter_goals.filter((g) => g.quarter_id === q.id && (mine.has(g.year_goal_id) || (!g.year_goal_id && nameKey(g.category) === nameKey(c.name))));
  }
  function catQuarter(c, day) {
    const gs = catQuarterGoals(c, day).filter((g) => num(g.target) > 0);
    if (!gs.length) return null;
    return gs.reduce((s, g) => s + clamp01(num(g.current) / num(g.target)), 0) / gs.length;
  }
  function ygPct(g) {
    const cur = num(g.current), t = num(g.target), st = num(g.start_value);
    if (g.kind === "measure") { if (cur == null || t == null || st == null || st === t) return null; return clamp01((st - cur) / (st - t)); }
    return t > 0 ? clamp01((cur || 0) / t) : null;
  }
  function catYear(c) {
    const ps = S.data.year_goals.filter((g) => g.cat_id === c.id).map(ygPct).filter((x) => x != null);
    return ps.length ? ps.reduce((a, b) => a + b, 0) / ps.length : null;
  }
  const modePct = (c, day) => (S.mode === "today" ? catToday(c, day) : S.mode === "quarter" ? catQuarter(c, day) : catYear(c));

  /* ---------------- equations: a small safe calculator (no eval) ----------------
     + − × ÷ ^, brackets, numbers, your variables, and min max abs round sqrt. */
  function calc(src, vars) {
    const s = String(src || ""); let i = 0;
    const ws = () => { while (/\s/.test(s[i] || "")) i++; };
    const fail = (m) => { throw new Error(m || T("Can't read the equation", "المعادلة مش مفهومة")); };
    const FN = { min: Math.min, max: Math.max, abs: Math.abs, round: Math.round, sqrt: Math.sqrt };
    function prim() {
      ws(); const ch = s[i];
      if (ch === "(") { i++; const v = add(); ws(); if (s[i++] !== ")") fail(); return v; }
      if (ch === "-") { i++; return -pow(); }
      if (ch === "+") { i++; return pow(); }
      const m = /^(\d+(\.\d+)?|\.\d+)/.exec(s.slice(i)); if (m) { i += m[0].length; return +m[0]; }
      const id = /^[a-zA-Z_][a-zA-Z0-9_]*/.exec(s.slice(i));
      if (id) {
        i += id[0].length; ws();
        if (s[i] === "(" && FN[id[0]]) { i++; const args = [add()]; ws(); while (s[i] === ",") { i++; args.push(add()); ws(); } if (s[i++] !== ")") fail(); return FN[id[0]].apply(null, args); }
        if (!(id[0] in vars)) fail(T("Unknown: ", "مش معروف: ") + id[0]);
        return +vars[id[0]];
      }
      return fail();
    }
    function pow() { const b = prim(); ws(); if (s[i] === "^") { i++; return Math.pow(b, pow()); } return b; }
    function mul() { let v = pow(); for (;;) { ws(); const c = s[i]; if (c === "*" || c === "×") { i++; v *= pow(); } else if (c === "/" || c === "÷") { i++; v /= pow(); } else return v; } }
    function add() { let v = mul(); for (;;) { ws(); const c = s[i]; if (c === "+") { i++; v += mul(); } else if (c === "-" || c === "−") { i++; v -= mul(); } else return v; } }
    const v = add(); ws(); if (i < s.length) fail(); if (!Number.isFinite(v)) fail(T("The result is not a number", "النتيجة مش رقم"));
    return v;
  }

  /* ---------------- predictions ----------------
     How fast a year goal moves (per day, toward its target) and the day it gets there:
       trend   — from your own numbers: the readings' straight line (a measure), or the pace since 1 Jan (a sum)
       rate    — a fixed change a week you set
       formula — your equation, giving the change a week; it can use your variables and
                 current, target, start, left, days (since 1 Jan), trend (the trend a week) */
  function readings(g) { return S.data.measures.filter((m) => m.year_goal_id === g.id).map((m) => ({ day: m.day, v: +m.value })); }
  function trendPerDay(g) {
    if (g.kind === "measure") {
      const r = readings(g);
      if (r.length < 2) return null;
      const x0 = r[0].day, xs = r.map((p) => daysBetween(x0, p.day)), ys = r.map((p) => p.v);
      const mx = xs.reduce((a, b) => a + b) / xs.length, my = ys.reduce((a, b) => a + b) / ys.length;
      let sxy = 0, sxx = 0; xs.forEach((x, k) => { sxy += (x - mx) * (ys[k] - my); sxx += (x - mx) * (x - mx); });
      return sxx ? sxy / sxx : null;
    }
    const start = S.year + "-01-01", t = todayISO();
    if (t < start) return null;
    return (num(g.current) || 0) / Math.max(1, daysBetween(start, t) + 1);
  }
  function predict(g) {
    const cur = num(g.current), target = num(g.target);
    if (cur == null || target == null) return { text: g.kind === "measure" ? T("Add a first reading to see a prediction.", "سجّل أول قراءة علشان يبان التوقّع.") : "" };
    const left = target - cur, dir = Math.sign(left) || 1;
    if (Math.abs(left) < 1e-9) return { done: true, text: T("Reached 🎉", "وصلت 🎉") };
    let perDay = null, err = null;
    const tr = trendPerDay(g);
    if (g.predict === "rate") perDay = num(g.rate) == null ? null : (Math.abs(num(g.rate)) / 7) * dir;
    else if (g.predict === "formula") {
      try {
        const vars = Object.assign({}, g.vars || {}, { current: cur, target: target, start: num(g.start_value) ?? 0, left: Math.abs(left),
          days: Math.max(0, daysBetween(S.year + "-01-01", todayISO())), trend: tr == null ? 0 : Math.abs(tr * 7) });
        perDay = (Math.abs(calc(g.formula, vars)) / 7) * dir;
      } catch (e) { err = e.message; }
    } else perDay = tr;
    const deadline = g.deadline ? String(g.deadline).slice(0, 10) : S.year + "-12-31";
    const from = todayISO() < S.year + "-01-01" ? S.year + "-01-01" : todayISO();
    const weeksLeft = Math.max(1 / 7, daysBetween(from, deadline) / 7);
    const need = Math.abs(left) / weeksLeft;
    const unit = g.unit ? " " + g.unit : "";
    const needTxt = T("You need " + fmtN(need) + unit + " a week to make it by " + fmtDay(deadline) + ".", "محتاج " + fmtN(need) + unit + " في الأسبوع علشان توصل قبل " + fmtDay(deadline) + ".");
    if (err) return { text: "⚠️ " + err, need };
    if (perDay == null) return { text: g.kind === "measure" ? T("Two readings or more and the line shows. ", "قراءتين أو أكتر والخط يبان. ") + needTxt : needTxt, need };
    if (perDay * dir <= 0) return { text: T("At this pace it moves away from the target. ", "على المعدّل ده بتبعد عن الهدف. ") + needTxt, need, perDay };
    const days = Math.ceil(Math.abs(left) / Math.abs(perDay));
    const eta = addDays(from, days);
    const late = eta > deadline;
    return {
      eta, perDay, need, late,
      text: T("At " + fmtN(Math.abs(perDay * 7)) + unit + " a week you reach " + fmtN(target) + unit + " on " + fmtDay(eta) + " (age " + ageAt(eta) + ")" + (late ? ", after " + fmtDay(deadline) + ". " + needTxt : "."),
        "بمعدّل " + fmtN(Math.abs(perDay * 7)) + unit + " في الأسبوع هتوصل " + fmtN(target) + unit + " يوم " + fmtDay(eta) + " (سنك " + ageAt(eta) + ")" + (late ? "، بعد " + fmtDay(deadline) + ". " + needTxt : ".")),
    };
  }

  /* ---------------- prayer times of the day on screen ---------------- */
  const PRAYER_KEYS = ["fajr", "dhuhr", "asr", "maghrib", "isha"];
  const PRAYER_NAME = { fajr: ["Fajr", "الفجر"], sunrise: ["Sunrise", "الشروق"], dhuhr: ["Dhuhr", "الظهر"], asr: ["Asr", "العصر"], maghrib: ["Maghrib", "المغرب"], isha: ["Isha", "العشاء"] };
  const pName = (k, day) => (k === "dhuhr" && day && dow(day) === 5 ? T("Jumu'ah", "الجمعة") : T(PRAYER_NAME[k][0], PRAYER_NAME[k][1]));
  function loadTimes(day) {
    S.times = null;
    if (!window.Prayer) return Promise.resolve();
    return window.Prayer.timesFor(day, window.Prayer.place()).then((t) => { if (S.day === day) S.times = t; }).catch(() => {});
  }
  function habitStart(h) {
    if (h.timing === "fixed") return hm2m(h.at_time);
    if (h.timing !== "prayer" || !h.prayer) return null;
    const base = S.times ? hm2m(S.times[h.prayer]) : null;
    if (base == null) return null;
    return h.rel === "before" ? base - (h.offset_min || 0) - (h.duration_min || 10) : base + (h.offset_min ?? 15);
  }
  function whenText(h) {
    const dur = h.duration_min ? " · " + h.duration_min + T(" min", " د") : "";
    if (h.timing === "prayer" && h.prayer) {
      const off = h.offset_min ? " " + h.offset_min + T(" min", " د") : "";
      return (h.rel === "before" ? T("Before ", "قبل ") + pName(h.prayer) + off : T("After ", "بعد ") + pName(h.prayer) + off) + dur;
    }
    if (h.timing === "fixed") return T("At ", "الساعة ") + clock(hm2m(h.at_time)) + dur;
    if (h.timing === "each_prayer") return T("With every prayer", "مع كل صلاة");
    if (h.follow_habit_id) { const src = S.habit.get(h.follow_habit_id); return T((h.follow_days || 7) + " days after: ", "بعد " + (h.follow_days || 7) + " أيام من: ") + (src ? src.name : ""); }
    return T("Any time", "في أي وقت");
  }
  const DOW = () => (AR() ? ["ح", "ن", "ث", "ر", "خ", "ج", "س"] : ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"]);
  function freqText(h) {
    const pd = perDay(h) > 1 && h.freq !== "per_week" ? " · " + perDay(h) + T("× a day", " مرات في اليوم") : "";
    if (h.freq === "days") return (h.days || []).map((d) => DOW()[d]).join(" ") + pd;
    if (h.freq === "per_week") return (h.per_week || 1) + T("× a week", " مرات في الأسبوع");
    return T("Every day", "كل يوم") + pd;
  }
  function addsText(h) {
    const g = h.year_goal_id ? S.yg.get(h.year_goal_id) : null;
    const qg = h.goal_id ? S.data.quarter_goals.find((x) => x.id === h.goal_id) : null;
    const what = qg ? qg.title : g ? g.title : null;
    if (!what) return "";
    const amt = h.input === "value" && h.counts !== "day" ? T("each " + (h.value_unit || "unit"), "كل " + (h.value_unit || "وحدة")) : (h.counts === "day" ? T("a full day", "يوم كامل") : T("each tick", "كل علامة"));
    return "→ " + what + " (" + amt + " +" + fmtN(h.amount) + ")";
  }

  /* ---------------- render ---------------- */
  function render() {
    if (!S.data) return;
    renderDash();
    renderTimeline();
    renderTree();
  }

  function dayLabel() {
    const t = todayISO();
    if (S.day === t) return T("Today", "النهارده");
    return new Date(S.day + "T12:00:00").toLocaleDateString(AR() ? "ar-EG" : "en-GB", { weekday: "short", day: "numeric", month: "short" });
  }

  function renderDash() {
    const day = S.day, t = todayISO();
    $("#gDay").textContent = dayLabel();
    const note = $("#gNote");
    note.hidden = !(day > t);
    if (day > t) note.textContent = day === PLAN_START && t < PLAN_START
      ? T("🚀 A look at the first day of the plan. Ticks open on the day itself.", "🚀 نظرة على أول يوم في الخطة. التعليم بيفتح في اليوم نفسه.")
      : T("A day still to come: you can look, ticks open on the day.", "يوم لسه ماجاش: تقدر تشوفه، والتعليم بيفتح في يومه.");
    $$("#gMode button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.mode === S.mode)));
    const cats = S.data.cats;
    const items = cats.map((c) => ({ id: c.id, label: c.name, icon: c.icon || "⭐", color: c.color || "#6c8cff", shape: c.shape || "orb",
      fill: modePct(c, day), ring: S.mode === "year" ? catQuarter(c, day) : catYear(c), today: catToday(c, day), quarter: catQuarter(c, day), year: catYear(c) }));
    // today: every habit due counts the same (as "Your day" below); quarter and year: each category the same
    let total;
    if (S.mode === "today") {
      const due = S.data.habits.filter((h) => S.cat.has(h.cat_id) && isDue(h, day));
      total = due.length ? due.reduce((s, h) => s + frac(h, logOf(h, day)), 0) / due.length : null;
    } else {
      const vals = items.map((x) => x.fill).filter((x) => x != null);
      total = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
    }
    const modeName = { today: T("of today", "من النهارده"), quarter: T("of the quarter", "من الربع"), year: T("of the year", "من السنة") }[S.mode];
    $("#gTotal").innerHTML = cats.length ? '<b>' + pctTxt(total) + "</b><span>" + esc(modeName) + "</span>" : "";
    // the legend is also the table of the numbers (and the whole dashboard without 3D)
    $("#gLegend").innerHTML = cats.length ? items.map((x) =>
      '<button type="button" class="g-leg" data-cat="' + x.id + '" style="--c:' + esc(x.color) + '">' + tile(x.icon, x.color, x.shape, "sm") +
      '<span class="g-leg__name">' + esc(x.label) + "</span>" +
      '<span class="g-leg__nums"><span title="' + esc(T("Today", "النهارده")) + '">☀️ ' + pctTxt(x.today) + '</span><span title="' + esc(T("Quarter", "الربع")) + '">◔ ' + pctTxt(x.quarter) + '</span><span title="' + esc(T("Year", "السنة")) + '">🎯 ' + pctTxt(x.year) + "</span></span>" +
      '<span class="g-leg__bar"><i style="width:' + Math.round((x.fill || 0) * 100) + '%"></i></span></button>').join("")
      : '<p class="muted g-empty">' + esc(T("Nothing yet. Open “My year” to add your categories, or start from your Notion plan.", "لسه مفيش حاجة. افتح «السنة» وضيف تصنيفاتك، أو ابدأ من خطة نوشن.")) + "</p>";
    S.items = items;
    draw3d(items, total);
  }

  // the 3D scene, loaded once; a flat drawing when there is no WebGL or the module can't load
  function draw3d(items, total) {
    const stage = $("#gStage");
    stage.classList.toggle("g-stage--empty", !items.length);
    if (!items.length) { if (S.three) S.three.set([], null); return; }
    if (S.three) { S.three.set(items, total); return; }
    if (!S.threeTried) {
      S.threeTried = true;
      const gl = (() => { try { const c = document.createElement("canvas"); return !!(c.getContext("webgl2") || c.getContext("webgl")); } catch (e) { return false; } })();
      if (gl) {
        import("/js/tools/goals-3d.js?v=2").then((m) => {
          S.three = m.mount(stage, { onPick: openDetail, reduce });
          if (S.stageOn === false) S.three.pause(true);
          S.three.set(S.items, S.lastTotal);
          stage.classList.remove("g-stage--flat");
          $$(".g-flat", stage).forEach((n) => n.remove());
        }).catch(() => { S.threeFailed = true; drawFlat(S.items); });
      } else S.threeFailed = true;
    }
    S.lastTotal = total;
    if (!S.three) drawFlat(items);
  }
  function drawFlat(items) {
    const stage = $("#gStage");
    stage.classList.add("g-stage--flat");
    let box = $(".g-flat", stage);
    if (!box) { box = document.createElement("div"); box.className = "g-flat"; stage.appendChild(box); }
    box.innerHTML = items.map((x) => '<button type="button" class="g-flat__item" data-cat="' + x.id + '" style="--c:' + esc(x.color) + ";--p:" + Math.round((x.fill || 0) * 100) + ";--r:" + Math.round((x.ring || 0) * 100) + '">' +
      '<span class="g-flat__ring"></span>' + tile(x.icon, x.color, x.shape, "lg") + '<span class="g-flat__pct">' + pctTxt(x.fill) + '</span><span class="g-flat__name">' + esc(x.label) + "</span></button>").join("");
  }

  /* ---------------- the day: habits in time order, prayers as the markers ---------------- */
  /* ---------------- the day's numbers: done, streaks, points ---------------- */
  function dueOn(day) { return S.data.habits.filter((h) => S.cat.has(h.cat_id) && isDue(h, day)); }
  function dayPct(day) { const d = dueOn(day); return d.length ? d.reduce((s, h) => s + frac(h, logOf(h, day)), 0) / d.length : null; }
  // the days in a row (back from the day on screen; the day itself counts once it is reached) at 70% or more
  function dayStreak(day) {
    let n = 0;
    for (let d = day, k = 0; k < 400; k++, d = addDays(d, -1)) {
      if (d < S.year + "-01-01") break;
      const p = dayPct(d);
      if (p == null) continue;
      if (p >= 0.7) n++; else if (d !== day) break;
    }
    return n;
  }
  function habitStreak(h, day) {
    let n = 0;
    for (let d = day, k = 0; k < 400; k++, d = addDays(d, -1)) {
      if (d < S.year + "-01-01") break;
      if (!isDue(h, d)) continue;
      if (frac(h, logOf(h, d)) >= 1) n++; else if (d !== day) break;
    }
    return n;
  }
  // 10 points a tick (a number habit: 10 for a day it reached); a level every 1,000
  function points() {
    let p = 0;
    S.data.logs.forEach((l) => { const h = S.habit.get(l.habit_id); if (!h) return; p += h.input === "value" ? (frac(h, l) >= 1 ? 10 : 0) : 10 * (l.count || 0); });
    return p;
  }

  /* ---------------- the scene: a painted valley, the climber goes up with the day's % ----------------
     Drawn here (an SVG of its own), coloured by the hour: dawn, day, golden afternoon, sunset, night. */
  function partOfDay() {
    const now = new Date(), m = now.getHours() * 60 + now.getMinutes(), t = S.times;
    const at = (k, d) => (t && hm2m(t[k]) != null ? hm2m(t[k]) : d);
    if (m < at("fajr", 330) - 20 || m > at("isha", 1170) + 30) return "night";
    if (m < at("sunrise", 400) + 40) return "dawn";
    if (m < at("asr", 930)) return "day";
    if (m < at("maghrib", 1050) - 30) return "gold";
    if (m < at("maghrib", 1050) + 25) return "sunset";
    return "night";
  }
  const SKY = { dawn: ["#c9c6ea", "#f9d3c9", "#ffe7d1"], day: ["#b9cff0", "#dde7f6", "#f6efe6"], gold: ["#c7cdee", "#f7dcc0", "#fde8cf"],
    sunset: ["#8f8fcf", "#f2a9a3", "#ffd0a8"], night: ["#202a55", "#3b4682", "#6f6ea8"] };
  function sceneSVG(pct, tod) {
    const [s1, s2, s3] = SKY[tod], night = tod === "night";
    const sun = night ? '<circle cx="820" cy="80" r="26" fill="#f4f1e6"/><circle cx="832" cy="72" r="24" fill="' + s1 + '"/>' : '<circle cx="' + (tod === "sunset" ? 860 : 790) + '" cy="' + (tod === "sunset" ? 190 : 90) + '" r="34" fill="#fff6dd" opacity=".95"/><circle cx="' + (tod === "sunset" ? 860 : 790) + '" cy="' + (tod === "sunset" ? 190 : 90) + '" r="70" fill="#fff6dd" opacity=".25"/>';
    const stars = night ? Array.from({ length: 26 }, (_, i) => '<circle cx="' + ((i * 137) % 1000) + '" cy="' + (12 + ((i * 59) % 150)) + '" r="' + (i % 3 ? 1.2 : 2) + '" fill="#fff" opacity=".8"/>').join("") : "";
    const cloud = (x, y, k) => '<g opacity="' + (night ? 0.18 : 0.85) + '" transform="translate(' + x + " " + y + ") scale(" + k + ')"><ellipse cx="0" cy="0" rx="46" ry="15" fill="#fff"/><ellipse cx="-18" cy="-10" rx="22" ry="15" fill="#fff"/><ellipse cx="14" cy="-14" rx="26" ry="18" fill="#fff"/></g>';
    const tree = (x, y, k) => '<g transform="translate(' + x + " " + y + ") scale(" + k + ')"><rect x="-3" y="0" width="6" height="12" fill="#6b5545"/><path d="M0-46 L16-14 L8-14 L20 4 L-20 4 L-8-14 L-16-14Z" fill="' + (night ? "#2c4a44" : "#3f7a62") + '"/><path d="M0-46 L16-14 L8-14 L20 4 L0 4Z" fill="#000" opacity=".12"/></g>';
    const fog = night ? 0.15 : 0.55, m1 = night ? "#56609a" : "#a9addd", m2 = night ? "#6a74ad" : "#c3c3ea", m3 = night ? "#47528a" : "#9aa6d6";
    return '<svg viewBox="0 0 1000 420" preserveAspectRatio="xMidYMax slice" class="g-scene"><defs>' +
      '<linearGradient id="gsk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + s1 + '"/><stop offset=".6" stop-color="' + s2 + '"/><stop offset="1" stop-color="' + s3 + '"/></linearGradient>' +
      '<linearGradient id="gmd" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + (night ? "#3e6a5a" : "#b9dca6") + '"/><stop offset="1" stop-color="' + (night ? "#2d5145" : "#8fc58d") + '"/></linearGradient>' +
      '<linearGradient id="gfg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#fff" stop-opacity="' + fog + '"/></linearGradient></defs>' +
      '<rect width="1000" height="420" fill="url(#gsk)"/>' + stars + sun + cloud(250, 70, 1) + cloud(640, 48, 0.8) + cloud(930, 120, 0.7) +
      '<path d="M-20 300 L90 190 L170 250 L260 160 L360 260 L420 230 L480 290 L-20 330Z" fill="' + m2 + '"/>' +
      '<path d="M600 290 L700 180 L770 230 L860 150 L960 240 L1020 210 L1020 320 L600 320Z" fill="' + m2 + '"/>' +
      // the big mountain and its snow
      '<path d="M250 330 L430 150 L470 175 L560 70 L650 175 L700 150 L860 330Z" fill="' + m1 + '"/>' +
      '<path d="M560 70 L650 175 L560 330Z" fill="#000" opacity=".08"/>' +
      '<path d="M560 70 L600 118 L585 112 L572 130 L560 112 L546 128 L535 112 L520 118Z" fill="#fff" opacity=".95"/>' +
      '<path d="M430 150 L452 170 L440 168 L430 178 L420 166Z" fill="#fff" opacity=".85"/>' +
      '<rect y="230" width="1000" height="100" fill="url(#gfg)"/>' +
      '<path d="M-20 330 Q200 300 400 318 T800 312 T1020 322 L1020 430 L-20 430Z" fill="' + m3 + '" opacity=".5"/>' +
      '<path d="M-20 350 Q220 318 470 336 T1020 330 L1020 430 L-20 430Z" fill="url(#gmd)"/>' +
      // the trail to the top, and the flag
      '<path id="gTrail" d="M330 372 C390 352 420 340 455 316 C500 288 470 262 505 236 C540 210 520 170 540 140 C552 118 556 96 560 74" fill="none" stroke="#fff" stroke-width="3" stroke-dasharray="2 9" stroke-linecap="round" opacity=".85"/>' +
      '<g transform="translate(560 70)"><rect x="-1.5" y="-30" width="3" height="32" fill="#5a4a3f"/><path d="M1.5-30 L24-23 L1.5-16Z" fill="' + (pct >= 1 ? "#ffb62e" : "#e9716a") + '"/></g>' +
      // the cabin and its smoke
      '<g transform="translate(760 348)"><rect x="-26" y="-26" width="52" height="30" fill="#b9805e"/><path d="M-34-24 L0-50 L34-24Z" fill="#8c4f3d"/><rect x="-7" y="-14" width="14" height="18" fill="#6b3d2e"/><rect x="12" y="-18" width="9" height="9" fill="' + (night ? "#ffd77a" : "#f4e3c7") + '"/><rect x="14" y="-58" width="8" height="18" fill="#7a4a3a"/>' +
      '<g fill="#fff" opacity=".7"><circle cx="20" cy="-66" r="6"/><circle cx="26" cy="-80" r="8"/><circle cx="36" cy="-96" r="10"/></g></g>' +
      tree(120, 372, 1.1) + tree(160, 382, 0.9) + tree(240, 360, 0.8) + tree(640, 360, 0.9) + tree(690, 372, 1.15) + tree(880, 366, 1) + tree(930, 380, 1.2) + tree(40, 380, 1.3) +
      // the climber: placed on the trail by the day's %
      '<g id="gClimber"><ellipse cx="0" cy="2" rx="12" ry="3" fill="#000" opacity=".18"/><rect x="-7" y="-26" width="14" height="20" rx="6" fill="#2c3a66"/><rect x="-10" y="-25" width="7" height="14" rx="3" fill="#e9716a"/>' +
      '<rect x="-5" y="-8" width="4" height="10" rx="2" fill="#2c3a66"/><rect x="1" y="-8" width="4" height="10" rx="2" fill="#2c3a66"/><circle cx="0" cy="-34" r="8" fill="#f2d0b6"/><path d="M-8-35 A8 8 0 0 1 8-35 L8-37 A8 7 0 0 0-8-37Z" fill="#2c3a66"/><circle cx="0" cy="-44" r="3" fill="#fff"/></g>' +
      "</svg>";
  }
  let sceneKey = "";
  function renderHero() {
    const day = S.day, t = todayISO(), now = new Date();
    const p = dayPct(day) ?? 0, tod = day === t ? partOfDay() : "day";
    const key = tod + "|" + Math.round(p * 100);
    if (key !== sceneKey) {
      const box = $("#gScene"), first = !sceneKey;
      sceneKey = key;
      if (first || !$("#gClimber")) box.innerHTML = sceneSVG(p, tod);
      else if (box.dataset.tod !== tod) box.innerHTML = sceneSVG(p, tod);
      box.dataset.tod = tod;
      $("#gHero").classList.toggle("is-night", tod === "night");
      const trail = $("#gTrail"), cl = $("#gClimber");
      if (trail && cl) {
        const L = trail.getTotalLength(), pt = trail.getPointAtLength(L * Math.min(1, p));
        cl.style.transform = "translate(" + pt.x + "px," + pt.y + "px)";
        const flag = trail.nextElementSibling; if (flag) flag.lastElementChild.setAttribute("fill", p >= 1 ? "#ffb62e" : "#e9716a");
      }
    }
    const h = now.getHours();
    $("#gHi").innerHTML = esc(day !== t ? (day > t ? T("Coming up,", "جاي،") : T("Looking back,", "بص لورا،")) : h < 12 ? T("Good morning,", "صباح الخير،") : h < 17 ? T("Good afternoon,", "مساء الخير،") : T("Good evening,", "مساء النور،")) + "<br>" + esc(T("Ahmed", "أحمد"));
    $("#gDate").textContent = new Date(day + "T12:00:00").toLocaleDateString(AR() ? "ar-EG" : "en-GB", { weekday: "long", day: "numeric", month: "long" }).toUpperCase() + (day === t ? "  |  " + clock(now.getHours() * 60 + now.getMinutes()) : "");
    $("#gWordYear").textContent = S.year;
    const w = word();
    $("#gWord").textContent = w || T("pick one", "اختار كلمة");
    if (window.SideBar) SideBar.paintYear();
    $("#gWord").classList.toggle("is-empty", !w);
    const st = dayStreak(day), pts = points();
    $("#gStreak").innerHTML = '<span class="no-icons">🔥</span> <b>' + st + "</b> " + esc(T("day streak", "يوم ورا بعض"));
    $("#gPoints").innerHTML = '<span class="no-icons">⭐</span> <b>' + pts.toLocaleString() + "</b> " + esc(T("points", "نقطة")) + " · " + esc(T("level ", "مستوى ")) + (Math.floor(pts / 1000) + 1);
    const due = dueOn(day), done = due.filter((x) => frac(x, logOf(x, day)) >= 1).length;
    $("#gDoneRing").style.setProperty("--p", due.length ? Math.round((done / due.length) * 100) : 0);
    $("#gDoneRing").textContent = done;
    $("#gDoneTxt").textContent = T(done + " of " + due.length + " done", done + " من " + due.length + " خلصوا");
  }
  // the word of the year: kept on this device
  const word = () => { try { return localStorage.getItem("goals-word-" + S.year) || ""; } catch (e) { return ""; } };
  function askWord() {
    const w = prompt(T("Your word for " + S.year + " (one word that sums the year up):", "كلمتك لسنة " + S.year + " (كلمة واحدة تلخّص السنة):"), word());
    if (w === null) return;
    try { localStorage.setItem("goals-word-" + S.year, w.trim().slice(0, 24)); } catch (e) {}
    renderHero();
  }
  $("#gWord").addEventListener("click", askWord);
  window.__askWord = askWord; // the word under the year in the side bar (side.js) asks here on /time

  /* ---------------- the day: habit cards in time order, the prayers between them ---------------- */
  function renderTimeline() {
    const day = S.day, t = todayISO(), canTick = day <= t;
    const all = S.data.habits.filter((h) => isActive(h, day) && S.cat.has(h.cat_id));
    const due = all.filter((h) => isDue(h, day));
    const rest = all.filter((h) => !isDue(h, day));
    const doneN = due.filter((h) => frac(h, logOf(h, day)) >= 1).length;
    $("#gDaySum").textContent = due.length ? T(doneN + " of " + due.length + " done", doneN + " من " + due.length + " خلصوا") : "";
    $$("#gFilter button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.f === S.filter)));
    const show = (h) => S.filter === "all" || (S.filter === "done") === (frac(h, logOf(h, day)) >= 1);
    // one grid in the order of the day: the timed ones by their time (a prayer's habits follow the prayer), then
    // those with every prayer, then any time. The one happening now, or next, wears a badge.
    const timed = [], each = [], any = [];
    due.filter(show).forEach((h) => { if (h.timing === "each_prayer") each.push(h); else if (h.timing === "any") any.push(h); else timed.push(h); });
    timed.sort((x, y) => (habitStart(x) ?? 1e9) - (habitStart(y) ?? 1e9));
    const nowM = day === t ? new Date().getHours() * 60 + new Date().getMinutes() : null;
    let badge = null;
    if (nowM != null) for (const h of timed) {
      const st = habitStart(h); if (st == null) continue;
      const en = st + (h.duration_min || 10);
      if (st <= nowM && nowM <= en) { badge = { id: h.id, txt: T("Now", "دلوقتي") }; break; }
      if (st > nowM) { badge = { id: h.id, txt: T("Next", "اللي جاي") }; break; }
    }
    let html = timed.map((h) => habitCard(h, day, canTick, habitStart(h), badge && badge.id === h.id ? badge.txt : "")).join("") +
      each.map((h) => habitCard(h, day, canTick)).join("") + any.map((h) => habitCard(h, day, canTick)).join("");
    if (!S.times && timed.some((h) => h.timing === "prayer")) html += '<p class="muted g-hint g-empty">' + esc(T("Prayer times are loading; the times show when they arrive.", "مواقيت الصلاة بتحمّل، والمواعيد هتظهر لما توصل.")) + "</p>";
    if (rest.length && S.filter === "all") html += '<details class="g-rest"><summary>' + esc(T("Not due today", "مش عليك النهارده")) + " (" + rest.length + ')</summary><div class="g-cards">' + rest.map((h) => habitCard(h, day, canTick)).join("") + "</div></details>";
    if (!html) html = '<p class="muted g-empty">' + esc(!all.length ? (S.data.habits.length ? T("No habits on this day.", "مفيش عادات في اليوم ده.") : T("No habits yet. Add them in “My year”: after Fajr, with every prayer, or any time.", "لسه مفيش عادات. ضيفها من «السنة»: بعد الفجر، مع كل صلاة، أو في أي وقت."))
      : S.filter === "done" ? T("Nothing done yet. The first tick starts the climb.", "لسه ماخلصتش حاجة. أول علامة بتبدأ الطلعة.") : T("All done for today 🎉", "خلصت كل حاجة النهارده 🎉")) + "</p>";
    const op = oldPrayer();
    if (op && day === t && !splitNo()) html = '<div class="g-split"><p>🕌 ' + esc(T("“" + op.name + "” is one habit for all 5 prayers, so a tick can't say which prayer it was. Make it 5 habits, one per prayer? The old one stops (nothing is deleted, its history stays), and each prayer's ✓ in My week ticks its habit.", "«" + op.name + "» عادة واحدة للخمس صلوات، فالعلامة مش بتقول أنهي صلاة. أخليها 5 عادات، عادة لكل صلاة؟ القديمة تقف (مفيش حاجة بتتمسح وتاريخها بيفضل)، وعلامة كل صلاة في «أسبوعي» بتعلّم على عادتها.")) +
      '</p><div class="g-split__acts"><button type="button" class="btn btn--primary btn--sm" data-split="' + op.id + '">' + esc(T("Make 5 habits", "اعملهم 5 عادات")) + '</button><button type="button" class="btn btn--ghost btn--sm" data-split-no>' + esc(T("Not now", "مش دلوقتي")) + "</button></div></div>" + html;
    if (isRest(day)) html = '<p class="g-rest-note">🌿 ' + esc(T("Rest week between cycles: only worship and health today. The rest come back when the next cycle starts.", "أسبوع راحة بين الدورات: العبادة والصحة بس النهارده. الباقي يرجع مع أول الدورة الجاية.")) + "</p>" + html;
    $("#gTimeline").innerHTML = html;
    renderHero();
    renderMini();
  }

  /* Time's Today: today's habits under the day, in the same order, ticked the same way */
  function renderMini() {
    const box = $("#gMini"); if (!box) return;
    const day = todayISO();
    const due0 = S.data.habits.filter((h) => isActive(h, day) && S.cat.has(h.cat_id) && isDue(h, day));
    // the prayers and azkar are ticked on the day above (My week): not shown twice
    const due = due0.filter((h) => !linkOf(h)), linked = due0.length - due.length;
    box.hidden = !due.length;
    if (!due.length) return;
    due.sort((x, y) => { const r = (h) => h.timing === "any" ? 2e9 : h.timing === "each_prayer" ? 1e9 : (habitStart(h) ?? 1e9); return r(x) - r(y); });
    const todo = due.filter((h) => frac(h, logOf(h, day)) < 1), done = due.length - todo.length;
    $("#gMiniSum").textContent = T(done + " of " + due.length + " done", done + " من " + due.length + " خلصوا");
    const show = todo.length ? todo : due;
    $("#gMiniCards").innerHTML = show.map((h) => habitCard(h, day, true, h.timing === "prayer" || h.timing === "fixed" ? habitStart(h) : null)).join("") +
      (todo.length && done ? '<p class="muted g-hint g-empty">' + esc(T(done + " done today are in My year.", done + " خلصوا النهارده، تلاقيهم في سنتي.")) + "</p>" : "") +
      (linked ? '<p class="muted g-hint g-empty">🕌 ' + esc(T("Prayers and azkar are ticked on the day above; their habits follow.", "الصلاة والأذكار بتتعلّم في اليوم اللي فوق، وعاداتها بتمشي معاها.")) + "</p>" : "");
  }

  function habitCard(h, day, canTick, startM, badge) {
    const c = S.cat.get(h.cat_id) || {}, l = logOf(h, day), f = frac(h, l), done = f >= 1, pr = progressOf(h, day);
    const pct = Math.round(pr.f * 100);
    const tm = startM != null ? clock(startM) + (h.duration_min ? " – " + clock(startM + h.duration_min) : "") : "";
    const dis = canTick ? "" : " disabled";
    let top = "", ctl = "";
    if (h.input === "value") {
      ctl = '<label class="g-val"><input type="number" inputmode="decimal" min="0" step="any" data-val="' + h.id + '" value="' + esc(l && l.value != null ? +l.value : "") + '"' + dis +
        ' placeholder="0" aria-label="' + esc(h.name) + '"><span>' + esc(h.value_unit || "") + (targetOf(h, day) ? " / " + fmtN(targetOf(h, day)) : "") + "</span></label>";
      top = '<span class="g-check' + (done ? " is-on" : "") + '" aria-hidden="true">✓</span>';
    } else if (h.freq === "per_week" && !h.follow_habit_id) {
      const cnt = l ? l.count : 0;
      ctl = '<span class="g-step"><button type="button" data-step="-1" data-h="' + h.id + '"' + (canTick && cnt > 0 ? "" : " disabled") + ' aria-label="−1">−</button><b>' + cnt + '</b><button type="button" data-step="1" data-h="' + h.id + '"' + dis + ' aria-label="+1">+</button></span>' +
        '<small class="g-wk">' + esc(T("today", "النهارده")) + "</small>";
      top = '<span class="g-check' + (done ? " is-on" : "") + '" aria-hidden="true">✓</span>';
    } else if (perDay(h, day) > 1) {
      const n = perDay(h, day), mk = maskOf(h, l);
      const lab = h.timing === "each_prayer" ? PRAYER_KEYS.map((k) => pName(k, day)) : [];
      ctl = '<span class="g-dots">' + Array.from({ length: n }, (_, i) => '<button type="button" class="g-dot' + ((mk >> i) & 1 ? " is-on" : "") + '" data-dot="' + i + '" data-h="' + h.id + '"' + dis +
        ' title="' + esc(lab[i] || "+") + '" aria-label="' + esc((lab[i] || T("Extra", "زيادة")) + " " + (i + 1)) + '" aria-pressed="' + !!((mk >> i) & 1) + '">' + esc(lab[i] ? lab[i].slice(0, 1) : "+") + "</button>").join("") + "</span>";
      top = '<span class="g-check' + (done ? " is-on" : "") + '" aria-hidden="true">✓</span>';
    } else {
      top = '<button type="button" class="g-check' + (done ? " is-on" : "") + '" data-tick="' + h.id + '"' + dis + ' aria-pressed="' + done + '" aria-label="' + esc(T("Done: ", "خلصت: ") + h.name) + '">✓</button>';
    }
    // the last 7 days: done, part done, missed, or not due
    const week = Array.from({ length: 7 }, (_, i) => { const d = addDays(day, i - 6), ff = frac(h, logOf(h, d)); return '<i class="' + (!isDue(h, d) ? "is-off" : ff >= 1 ? "is-on" : ff > 0 ? "is-half" : "") + '"></i>'; }).join("");
    const st = habitStreak(h, day);
    return '<article class="g-card' + (done ? " is-done" : "") + (badge ? " is-now" : "") + '" style="--c:' + esc(c.color || "#6c8cff") + '">' +
      '<div class="g-card__top">' + vessel(h, pr.f, c.color, "c" + h.id) + (badge ? '<span class="g-badge">' + esc(badge) + "</span>" : "") + top + "</div>" +
      '<b class="g-card__name">' + esc(h.name) + "</b>" +
      '<small class="g-card__when">' + (tm ? "<b>" + tm + "</b> · " : "") + esc(whenText(h)) + "</small>" +
      '<div class="g-prog" role="img" aria-label="' + esc(pr.a + (pr.b ? " / " + pr.b : "") + " " + pr.unit + " · " + pct + "%") + '"><span class="g-prog__n"><b>' + esc(pr.a) + "</b>" + (pr.b ? "<i>/ " + esc(pr.b) + "</i>" : "") +
      (pr.unit ? " <small>" + esc(pr.unit) + "</small>" : "") + '</span><span class="g-prog__pct">' + pct + '%</span><span class="g-prog__bar"><i style="width:' + pct + '%"></i></span></div>' +
      (ctl ? '<div class="g-card__ctl">' + ctl + "</div>" : "") +
      '<div class="g-card__foot"><span><span class="no-icons">🔥</span> ' + st + " " + esc(T(st === 1 ? "day" : "days", "يوم")) + '</span><span class="g-week" title="' + esc(T("The last 7 days", "آخر 7 أيام")) + '">' + week + "</span></div></article>";
  }

  /* ticking: the page moves at once; the server is asked in order, one at a time per habit */
  const queue = new Map();
  function setLog(h, day, count, value) {
    const key = h.id + "|" + day, old = S.logs.get(key);
    const next = Object.assign({ habit_id: h.id, day, goal_id: old ? old.goal_id : null }, { count, value });
    S.logs.set(key, next);
    if (old) Object.assign(old, next); else S.data.logs.push(next);
    if (!reduce && frac(h, next) >= 1 && !(old && frac(h, old) >= 1) && S.three) S.three.cheer(h.cat_id);
    renderDash(); renderTimeline();
    const run = () => api(life("tick"), { method: "POST", body: { habit_id: h.id, day, count, value } }).then((r) => {
      const l = S.logs.get(key); if (l) l.goal_id = r.log.goal_id;
      if (r.delta) {
        const qg = r.goal_id ? S.data.quarter_goals.find((g) => g.id === r.goal_id) : null;
        if (qg) { qg.current = num(qg.current) + r.delta; const yg = qg.year_goal_id && S.yg.get(qg.year_goal_id); if (yg && yg.kind !== "measure") yg.current = num(yg.current) + r.delta; }
        else if (!r.goal_id && h.year_goal_id) { const yg = S.yg.get(h.year_goal_id); if (yg && yg.kind !== "measure") yg.current = num(yg.current) + r.delta; }
        renderDash(); renderTree();
      }
    }).catch((e) => { toast(e.message, true); load(); });
    const p = (queue.get(h.id) || Promise.resolve()).then(run, run);
    queue.set(h.id, p);
  }
  $("#gFilter").addEventListener("click", (ev) => { const b = ev.target.closest("[data-f]"); if (b) { S.filter = b.dataset.f; renderTimeline(); } });
  // which dots are on: a habit with every prayer keeps them as bits (value), so Asr can be ticked without Fajr;
  // a count from before that shows as the first dots
  function maskOf(h, l) {
    if (!l) return 0;
    if (h.timing === "each_prayer" && h.input !== "value" && l.value != null) return +l.value || 0;
    return (1 << Math.min(l.count || 0, 30)) - 1;
  }
  const bits = (m) => { let n = 0; for (; m; m &= m - 1) n++; return n; };
  function onTick(ev, day) {
    const b = ev.target.closest("button"); if (!b || b.disabled) return;
    if (b.dataset.tick) { const h = S.habit.get(+b.dataset.tick), l = logOf(h, day); setLog(h, day, l && l.count >= 1 ? 0 : 1, null); }
    else if (b.dataset.dot) {
      const h = S.habit.get(+b.dataset.h), i = +b.dataset.dot, l = logOf(h, day), cnt = (l || { count: 0 }).count;
      // (2027-01-01 audit) a dot is its own prayer: tapping Asr ticks Asr only, not Fajr and Dhuhr with it
      if (h.timing === "each_prayer") { const m = maskOf(h, l) ^ (1 << i); setLog(h, day, bits(m), m); }
      else setLog(h, day, cnt === i + 1 ? i : i + 1, null);
    }
    else if (b.dataset.step) { const h = S.habit.get(+b.dataset.h), cnt = (logOf(h, day) || { count: 0 }).count; setLog(h, day, Math.max(0, cnt + +b.dataset.step), null); }
  }
  function onValue(ev, day) {
    const inp = ev.target.closest("[data-val]"); if (!inp) return;
    const h = S.habit.get(+inp.dataset.val), v = inp.value === "" ? null : Math.max(0, +inp.value);
    setLog(h, day, 0, v);
  }
  // the old "Pray in the masjid" (one habit, every prayer) that is still on
  function oldPrayer() {
    const t = todayISO();
    return (S.data.habits || []).find((h) => h.timing === "each_prayer" && h.input !== "value" && /masjid|mosque|مسجد/i.test(h.name || "") && !(h.active_to && String(h.active_to).slice(0, 10) <= t)) || null;
  }
  const splitNo = () => { try { return localStorage.getItem("goals-split-no") === todayISO(); } catch (e) { return false; } };
  function splitPrayer(h, btn) {
    const t = todayISO(), l = logOf(h, t), from = l && l.count > 0 ? addDays(t, 1) : t; // a day already ticked finishes on the old one
    const af = h.active_from && String(h.active_from).slice(0, 10) > from ? String(h.active_from).slice(0, 10) : from;
    const have = new Set(S.data.habits.map((x) => nameKey(x.name)));
    if (btn) btn.disabled = true;
    let p = Promise.resolve();
    PRAYER5.forEach(([k, en]) => {
      const name = en + " in the masjid"; if (have.has(nameKey(name))) return;
      p = p.then(() => api(life("habit"), { method: "POST", body: { cat_id: h.cat_id, year_goal_id: h.year_goal_id || null, goal_id: h.goal_id || null, name, icon: h.icon || "🕌",
        timing: "prayer", prayer: k, rel: "after", offset_min: 0, duration_min: 30, freq: h.freq === "days" ? "days" : "daily", days: h.days || null, per_day: 1, input: "tick",
        counts: "each", amount: num(h.amount ?? 1) || 1, active_from: af, active_to: h.active_to || null, rest_pause: !!h.rest_pause } }));
    });
    p.then(() => api(life("habit&id=" + h.id), { method: "PATCH", body: { active_to: addDays(af, -1) } }))
      .then(() => { toast(T("Done: 5 habits, one per prayer", "تمام: 5 عادات، عادة لكل صلاة")); return load(); })
      .catch((e) => { toast(e.message, true); load(); });
  }
  $("#gTimeline").addEventListener("click", (ev) => {
    const sb = ev.target.closest("[data-split]"), sn = ev.target.closest("[data-split-no]");
    if (sb) { const h = S.habit.get(+sb.dataset.split); if (h) splitPrayer(h, sb); return; }
    if (sn) { try { localStorage.setItem("goals-split-no", todayISO()); } catch (e) {} renderTimeline(); return; }
    onTick(ev, S.day);
  });
  $("#gTimeline").addEventListener("change", (ev) => onValue(ev, S.day));
  if ($("#gMiniCards")) {
    $("#gMiniCards").addEventListener("click", (ev) => onTick(ev, todayISO()));
    $("#gMiniCards").addEventListener("change", (ev) => onValue(ev, todayISO()));
  }

  /* ---------------- My year: the tree ---------------- */
  function renderTree() {
    const box = $("#gTree"), cats = S.data.cats;
    if (!cats.length) {
      box.innerHTML = '<div class="card g-empty-card"><p>' + esc(T("Your year starts here. Every category gets its big goals for the year, the quarter goals under them, and the habits that move them.", "سنتك بتبدأ من هنا. كل تصنيف ليه أهداف السنة الكبيرة، وتحتها أهداف الربع، والعادات اللي بتحرّكها.")) + "</p></div>";
      return;
    }
    box.innerHTML = cats.map((c) => {
      const goals = S.data.year_goals.filter((g) => g.cat_id === c.id), habits = catHabits(c);
      const yp = catYear(c);
      return '<article class="card g-cat" style="--c:' + esc(c.color || "#6c8cff") + '" data-cat-id="' + c.id + '">' +
        '<header class="g-cat__head"><button type="button" class="g-cat__look" data-pick-cat="' + c.id + '" title="' + esc(T("Change the look", "غيّر الشكل")) + '">' + tile(c.icon, c.color, c.shape, "md") + "</button>" +
        '<div class="g-cat__title"><h2>' + esc(c.name) + '</h2><span class="g-ring" style="--p:' + Math.round((yp || 0) * 100) + '"><b>' + pctTxt(yp) + "</b></span></div>" +
        '<button type="button" class="btn btn--ghost btn--sm" data-edit-cat="' + c.id + '" aria-label="' + esc(T("Edit category", "عدّل التصنيف")) + '">✏️</button></header>' +
        '<h3 class="g-h3">🎯 ' + esc(T("Goals of the year", "أهداف السنة")) + "</h3>" +
        (goals.length ? goals.map(goalRow).join("") : '<p class="muted g-hint">' + esc(T("No year goal yet.", "لسه مفيش هدف للسنة.")) + "</p>") +
        '<h3 class="g-h3">🔁 ' + esc(T("Habits", "العادات")) + "</h3>" +
        (habits.length ? habits.map(habitDef).join("") : '<p class="muted g-hint">' + esc(T("No habit yet.", "لسه مفيش عادة.")) + "</p>") +
        '<div class="g-cat__add"><button type="button" class="btn btn--ghost btn--sm" data-add-goal="' + c.id + '">+ ' + esc(T("Year goal", "هدف للسنة")) + "</button>" +
        '<button type="button" class="btn btn--ghost btn--sm" data-add-habit="' + c.id + '">+ ' + esc(T("Habit", "عادة")) + "</button>" +
        '<button type="button" class="btn btn--ghost btn--sm" data-detail="' + c.id + '">📈 ' + esc(T("Progress", "التقدّم")) + "</button></div></article>";
    }).join("");
  }
  function goalRow(g) {
    const c = S.cat.get(g.cat_id) || {}, p = ygPct(g), pr = predict(g);
    const linked = S.data.quarter_goals.filter((q) => q.year_goal_id === g.id);
    const nums = g.kind === "measure"
      ? fmtN(g.start_value) + " → " + '<b>' + fmtN(g.current) + "</b> → " + fmtN(g.target) + " " + esc(g.unit || "")
      : "<b>" + fmtN(g.current) + "</b> / " + fmtN(g.target) + " " + esc(g.unit || "");
    return '<div class="g-goal">' + tile(g.icon || c.icon, c.color, c.shape, "sm") +
      '<div class="g-goal__main"><div class="g-goal__top"><b>' + esc(g.title) + '</b><span class="g-chip">' + esc(g.kind === "measure" ? T("measure", "قياس") : T("sum", "مجموع")) + "</span></div>" +
      '<div class="g-bar"><i style="width:' + Math.round((p || 0) * 100) + '%"></i></div>' +
      '<div class="g-goal__nums">' + nums + " · " + pctTxt(p) + "</div>" +
      (pr.text ? '<p class="g-pred' + (pr.late ? " is-late" : "") + '">📈 ' + esc(pr.text) + "</p>" : "") +
      (linked.length ? '<ul class="g-linked">' + linked.map((q) => "<li>◔ " + esc(q.quarter) + " · " + esc(q.title) + " <b>" + fmtN(q.current) + "/" + fmtN(q.target) + "</b></li>").join("") + "</ul>" : "") +
      "</div>" +
      '<div class="g-goal__btns">' + (g.kind === "measure" ? '<button type="button" class="btn btn--ghost btn--sm" data-measure="' + g.id + '" title="' + esc(T("Add a reading", "سجّل قراءة")) + '">📏</button>' : "") +
      '<button type="button" class="btn btn--ghost btn--sm" data-link="' + g.id + '" title="' + esc(T("Quarter goals under it", "أهداف الربع اللي تحته")) + '">🔗</button>' +
      '<button type="button" class="btn btn--ghost btn--sm" data-edit-goal="' + g.id + '" aria-label="' + esc(T("Edit", "عدّل")) + '">✏️</button></div></div>';
  }
  function habitDef(h) {
    const c = S.cat.get(h.cat_id) || {};
    const span = h.active_from || h.active_to ? (h.active_from ? fmtDay(String(h.active_from).slice(0, 10)) : "…") + " → " + (h.active_to ? fmtDay(String(h.active_to).slice(0, 10)) : "…") : "";
    return '<div class="g-hdef">' + vessel(h, progressOf(h, S.day).f, c.color, "t" + h.id) +
      '<div class="g-hdef__main"><b>' + esc(h.name) + '</b><div class="g-chips"><span class="g-chip">⏰ ' + esc(whenText(h)) + '</span><span class="g-chip">🔁 ' + esc(freqText(h)) + "</span>" +
      (h.input === "value" ? '<span class="g-chip">🔢 ' + esc(h.target_from === "quarter_hours" ? T("the quarter's hours", "ساعات الربع") + " " + (h.value_unit || "") : (h.value_target ? fmtN(h.value_target) + " " : "") + (h.value_unit || "")) + "</span>" : "") +
      (span ? '<span class="g-chip">📆 ' + esc(span) + "</span>" : "") + "</div>" +
      (addsText(h) ? '<small class="muted">' + esc(addsText(h)) + "</small>" : "") + "</div>" +
      '<button type="button" class="btn btn--ghost btn--sm" data-edit-habit="' + h.id + '" aria-label="' + esc(T("Edit", "عدّل")) + '">✏️</button></div>';
  }
  $("#gTree").addEventListener("click", (ev) => {
    const b = ev.target.closest("button"); if (!b) return;
    const d = b.dataset;
    if (d.pickCat) { const c = S.cat.get(+d.pickCat); pickLook({ icon: c.icon, color: c.color, shape: c.shape, shapes: true }).then((v) => v && save("cat", c.id, v)); }
    else if (d.editCat) catForm(S.cat.get(+d.editCat));
    else if (d.addGoal) goalForm(null, +d.addGoal);
    else if (d.editGoal) goalForm(S.yg.get(+d.editGoal));
    else if (d.addHabit) habitForm(null, +d.addHabit);
    else if (d.editHabit) habitForm(S.habit.get(+d.editHabit));
    else if (d.measure) measureForm(S.yg.get(+d.measure));
    else if (d.link) linkForm(S.yg.get(+d.link));
    else if (d.detail) openDetail(+d.detail);
  });
  $("#gAddCat").addEventListener("click", () => catForm(null));

  function save(kind, id, body) {
    return api(life(kind + (id ? "&id=" + id : "")), { method: id ? "PATCH" : "POST", body: id ? body : Object.assign({ year: S.year }, body) })
      .then((r) => load().then(() => r));
  }

  /* ---------------- one dialog for every form ----------------
     fields: { k, label, type: text|number|select|date|time|days|look|textarea|note, options, show(values), hint } */
  let FORM = null;
  function openForm(spec) {
    FORM = spec;
    $("#gDlgTitle").textContent = spec.title;
    $("#gDlgErr").hidden = true;
    $("#gDlgDel").hidden = !spec.onDelete;
    const v = spec.values;
    $("#gDlgBody").innerHTML = spec.fields.map((f) => {
      const val = v[f.k];
      let inp;
      if (f.type === "select") inp = '<select data-k="' + f.k + '">' + f.options.map((o) => o.group
        ? '<optgroup label="' + esc(o.group) + '">' + o.items.map((x) => '<option value="' + esc(x[0]) + '"' + (String(val ?? "") === String(x[0]) ? " selected" : "") + ">" + esc(x[1]) + "</option>").join("") + "</optgroup>"
        : '<option value="' + esc(o[0]) + '"' + (String(val ?? "") === String(o[0]) ? " selected" : "") + ">" + esc(o[1]) + "</option>").join("") + "</select>";
      else if (f.type === "days") inp = '<span class="g-days">' + DOW().map((n, i) => '<label><input type="checkbox" data-day="' + i + '"' + ((val || []).includes(i) ? " checked" : "") + "><span>" + n + "</span></label>").join("") + "</span>";
      else if (f.type === "look") inp = '<button type="button" class="g-lookbtn" data-look>' + tile(v.icon, v.color, v.shape, "md") + "<span>" + esc(T("Change the icon", "غيّر الأيقونة")) + "</span></button>";
      else if (f.type === "textarea") inp = '<textarea data-k="' + f.k + '" rows="3">' + esc(val ?? "") + "</textarea>";
      else if (f.type === "note") inp = '<p class="g-formnote" data-note="' + f.k + '"></p>';
      else inp = '<input data-k="' + f.k + '" type="' + f.type + '"' + (f.type === "number" ? ' step="any" inputmode="decimal"' : "") + ' value="' + esc(val ?? "") + '"' + (f.ph ? ' placeholder="' + esc(f.ph) + '"' : "") + ">";
      return '<div class="g-field" data-f="' + f.k + '">' + (f.label ? '<label class="g-lbl">' + esc(f.label) + "</label>" : "") + inp + (f.hint ? '<small class="muted">' + esc(f.hint) + "</small>" : "") + "</div>";
    }).join("");
    syncForm();
    const dlg = $("#gDlg");
    if (!dlg.open) dlg.showModal();
    const first = $("#gDlgBody input[data-k], #gDlgBody select"); if (first && spec.focus !== false) first.focus();
  }
  function formValues() {
    const v = Object.assign({}, FORM.values);
    $$("#gDlgBody [data-k]").forEach((el) => { v[el.dataset.k] = el.value; });
    const days = $$("#gDlgBody [data-day]"); if (days.length) v.days = days.filter((x) => x.checked).map((x) => +x.dataset.day);
    return v;
  }
  function syncForm() {
    if (!FORM) return;
    const v = formValues();
    FORM.fields.forEach((f) => { const box = $('#gDlgBody [data-f="' + f.k + '"]'); if (box) box.hidden = !!(f.show && !f.show(v)); });
    if (FORM.onSync) FORM.onSync(v);
  }
  $("#gDlgBody").addEventListener("input", syncForm);
  $("#gDlgBody").addEventListener("change", (ev) => { if (FORM && FORM.onChange) FORM.onChange(ev.target, formValues()); syncForm(); });
  $("#gDlgBody").addEventListener("click", (ev) => {
    if (!ev.target.closest("[data-look]")) return;
    const v = formValues();
    pickLook({ icon: v.icon, color: v.color, shape: v.shape, shapes: !!FORM.shapes }).then((r) => { if (r) { Object.assign(FORM.values, formValues(), r); openForm(FORM); } });
  });
  $("#gDlgCancel").addEventListener("click", () => $("#gDlg").close());
  $("#gForm").addEventListener("submit", (ev) => {
    ev.preventDefault();
    const btn = $("#gDlgOk"); btn.disabled = true;
    Promise.resolve().then(() => FORM.onSave(formValues())).then(() => { $("#gDlg").close(); toast(T("Saved", "اتحفظ")); })
      .catch((e) => { $("#gDlgErr").textContent = e.message; $("#gDlgErr").hidden = false; })
      .finally(() => { btn.disabled = false; });
  });
  $("#gDlgDel").addEventListener("click", () => {
    if (!FORM.onDelete || !confirm(FORM.deleteAsk)) return;
    FORM.onDelete().then(() => { $("#gDlg").close(); toast(T("Deleted", "اتمسح")); }).catch((e) => toast(e.message, true));
  });

  const orNull = (x) => (x === "" || x == null ? null : x);
  const catOptions = () => S.data.cats.map((c) => [c.id, c.name]);

  function catForm(c) {
    openForm({
      title: c ? T("Edit category", "عدّل التصنيف") : T("New category", "تصنيف جديد"), shapes: true,
      values: c ? Object.assign({}, c) : { icon: "⭐", color: COLORS[S.data.cats.length % COLORS.length], shape: "orb" },
      fields: [{ k: "look", type: "look" }, { k: "name", label: T("Name", "الاسم"), type: "text", ph: T("Health", "الصحة") }],
      onSave: (v) => { if (!v.name) throw new Error(T("Write a name", "اكتب اسم")); return save("cat", c && c.id, { name: v.name, icon: v.icon, color: v.color, shape: v.shape }); },
      onDelete: c && (() => api(life("cat&id=" + c.id), { method: "DELETE" }).then(load)),
      deleteAsk: T("Delete this category with its year goals and habits (and their ticks)?", "تمسح التصنيف ده بأهداف السنة والعادات اللي فيه (وعلاماتها)؟"),
    });
  }

  const CYCLES = [["", "—"], ["2027-01-01|2027-02-11", "C1 · 1 Jan – 11 Feb"], ["2027-02-12|2027-03-25", "C2 · 12 Feb – 25 Mar"], ["2027-04-02|2027-05-13", "C3 · 2 Apr – 13 May"],
    ["2027-05-14|2027-06-24", "C4 · 14 May – 24 Jun"], ["2027-07-02|2027-08-12", "C5 · 2 Jul – 12 Aug"], ["2027-08-13|2027-09-23", "C6 · 13 Aug – 23 Sep"],
    ["2027-10-01|2027-11-11", "C7 · 1 Oct – 11 Nov"], ["2027-11-12|2027-12-23", "C8 · 12 Nov – 23 Dec"]];

  function goalForm(g, catId) {
    const v = g ? Object.assign({}, g, { vars: Object.entries(g.vars || {}).map(([k, x]) => k + " = " + x).join("\n"), deadline: g.deadline ? String(g.deadline).slice(0, 10) : "" })
      : { cat_id: catId, kind: "sum", predict: "trend", icon: "", color: (S.cat.get(catId) || {}).color };
    v.color = (S.cat.get(v.cat_id) || {}).color; v.shape = (S.cat.get(v.cat_id) || {}).shape;
    const isM = (x) => x.kind === "measure";
    openForm({
      title: g ? T("Edit year goal", "عدّل هدف السنة") : T("New year goal", "هدف جديد للسنة"), values: v,
      fields: [
        { k: "look", type: "look" },
        { k: "title", label: T("The goal", "الهدف"), type: "text", ph: T("Lose weight", "أنزل في الوزن") },
        { k: "cat_id", label: T("Category", "التصنيف"), type: "select", options: catOptions() },
        { k: "kind", label: T("How it is counted", "بيتحسب إزاي"), type: "select", options: [["sum", T("Sum: adds up ticks and quarter goals (105 prayers)", "مجموع: بيجمع العلامات وأهداف الربع (105 صلاة)")], ["measure", T("Measure: a reading you log (weight 90 → 78)", "قياس: رقم بتسجّله (وزن 90 ← 78)")]] },
        { k: "start_value", label: T("Start", "البداية"), type: "number", show: isM, ph: "90" },
        { k: "target", label: T("Target", "الهدف"), type: "number", ph: "78" },
        { k: "unit", label: T("Unit", "الوحدة"), type: "text", ph: T("kg, prayers, videos…", "كيلو، صلاة، فيديو…") },
        { k: "deadline", label: T("By (empty = end of the year)", "قبل (فاضي = آخر السنة)"), type: "date" },
        { k: "predict", label: T("Prediction", "التوقّع"), type: "select", options: [["trend", T("From my real numbers (trend)", "من أرقامي الحقيقية (الاتجاه)")], ["rate", T("A fixed rate a week", "معدّل ثابت في الأسبوع")], ["formula", T("My own equation", "معادلتي")]] },
        { k: "rate", label: T("Change a week", "التغيير في الأسبوع"), type: "number", show: (x) => x.predict === "rate", ph: "0.5" },
        { k: "formula", label: T("Equation: the change a week", "المعادلة: التغيير في الأسبوع"), type: "text", show: (x) => x.predict === "formula", ph: "deficit * 7 / 7700",
          hint: T("Use + − × ÷ ^ ( ), min max abs round sqrt, your variables, and current, target, start, left, days, trend.", "استخدم + − × ÷ ^ ( ) و min max abs round sqrt ومتغيراتك، و current, target, start, left, days, trend.") },
        { k: "vars", label: T("Your variables (one per line)", "متغيراتك (واحد في كل سطر)"), type: "textarea", show: (x) => x.predict === "formula", ph: "deficit = 500" },
        { k: "preview", type: "note", show: (x) => x.predict === "formula" },
      ],
      onSync: (x) => {
        const n = $('[data-note="preview"]'); if (!n || x.predict !== "formula") return;
        try {
          const vars = parseVars(x.vars); const cur = num(g && g.current) ?? num(x.start_value) ?? 0, t = num(x.target) ?? 0;
          const r = calc(x.formula, Object.assign(vars, { current: cur, target: t, start: num(x.start_value) ?? 0, left: Math.abs(t - cur), days: Math.max(0, daysBetween(S.year + "-01-01", todayISO())), trend: 0 }));
          n.textContent = "= " + fmtN(r) + " " + (x.unit || "") + T(" a week", " في الأسبوع");
          n.classList.remove("is-bad");
        } catch (e) { n.textContent = x.formula ? "⚠️ " + e.message : ""; n.classList.add("is-bad"); }
      },
      onSave: (x) => {
        if (!x.title) throw new Error(T("Write the goal", "اكتب الهدف"));
        if (x.predict === "formula") calc(x.formula, Object.assign(parseVars(x.vars), { current: 1, target: 1, start: 1, left: 1, days: 1, trend: 1 }));
        return save("ygoal", g && g.id, { cat_id: +x.cat_id, title: x.title, icon: orNull(x.icon), kind: x.kind, start_value: x.kind === "measure" ? orNull(x.start_value) : null,
          target: orNull(x.target), unit: orNull(x.unit), deadline: orNull(x.deadline), predict: x.predict, rate: orNull(x.rate), formula: orNull(x.formula), vars: parseVars(x.vars) });
      },
      onDelete: g && (() => api(life("ygoal&id=" + g.id), { method: "DELETE" }).then(load)),
      deleteAsk: T("Delete this year goal? Its quarter goals and habits stay; they just stop pointing at it.", "تمسح هدف السنة ده؟ أهداف الربع والعادات بتفضل، بس مش هتبقى تحته."),
    });
  }
  function parseVars(txt) {
    const out = {};
    String(txt || "").split(/\n|;|,/).forEach((line) => {
      const m = /^\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*(-?[\d.]+)\s*$/.exec(line);
      if (m) out[m[1]] = +m[2];
      else if (line.trim()) throw new Error(T("Write each variable as name = number", "اكتب كل متغير كده: الاسم = رقم"));
    });
    return out;
  }

  function habitForm(h, catId) {
    const v = h ? Object.assign({}, h, { active_from: h.active_from ? String(h.active_from).slice(0, 10) : "", active_to: h.active_to ? String(h.active_to).slice(0, 10) : "" })
      : { cat_id: catId, timing: "any", prayer: "fajr", rel: "after", freq: "daily", per_day: 1, input: "tick", counts: "each", amount: 1, days: [] };
    const c0 = S.cat.get(v.cat_id) || {}; v.color = c0.color; v.shape = c0.shape;
    v.goal_id = v.goal_id || ""; v.year_goal_id = v.year_goal_id || ""; v.target_from = v.target_from || ""; v.follow_habit_id = v.follow_habit_id || ""; v.until_goal_id = v.until_goal_id || ""; v.rest_pause = v.rest_pause ? "1" : "";
    const ygOpts = [["", T("— nothing —", "— ولا حاجة —")]].concat(S.data.cats.map((c) => ({ group: c.name, items: S.data.year_goals.filter((g) => g.cat_id === c.id).map((g) => [g.id, g.title]) })).filter((o) => o.items.length));
    const qOpts = [["", T("Automatic: this quarter's goal under the year goal", "تلقائي: هدف الربع اللي تحت هدف السنة")]].concat(
      (S.data.quarters || []).map((q) => ({ group: q.name, items: S.data.quarter_goals.filter((x) => x.quarter_id === q.id).map((x) => [x.id, x.title]) })).filter((o) => o.items.length));
    openForm({
      title: h ? T("Edit habit", "عدّل العادة") : T("New habit", "عادة جديدة"), values: v,
      fields: [
        { k: "look", type: "look" },
        { k: "name", label: T("The habit", "العادة"), type: "text", ph: T("Azkar El-Sabah", "أذكار الصباح") },
        { k: "cat_id", label: T("Category", "التصنيف"), type: "select", options: catOptions() },
        { k: "timing", label: T("When", "إمتى"), type: "select", options: [["prayer", T("Tied to a prayer (before / after)", "مربوطة بصلاة (قبل / بعد)")], ["each_prayer", T("With every prayer", "مع كل صلاة")], ["fixed", T("At a fixed time", "في وقت ثابت")], ["any", T("Any time (no time)", "في أي وقت (من غير وقت)")]] },
        { k: "rel", label: T("Before or after", "قبل ولا بعد"), type: "select", show: (x) => x.timing === "prayer", options: [["after", T("After", "بعد")], ["before", T("Before", "قبل")]] },
        { k: "prayer", label: T("Prayer", "الصلاة"), type: "select", show: (x) => x.timing === "prayer", options: PRAYER_KEYS.map((k) => [k, pName(k)]) },
        { k: "offset_min", label: T("Minutes from the prayer (after: 15 if empty)", "دقايق من الصلاة (بعد: 15 لو فاضي)"), type: "number", show: (x) => x.timing === "prayer" },
        { k: "at_time", label: T("Time", "الوقت"), type: "time", show: (x) => x.timing === "fixed" },
        { k: "duration_min", label: T("How long (minutes)", "مدتها (دقايق)"), type: "number", show: (x) => x.timing === "prayer" || x.timing === "fixed" },
        { k: "freq", label: T("How often", "بتتكرر إزاي"), type: "select", options: [["daily", T("Every day", "كل يوم")], ["days", T("Some days of the week", "أيام معينة")], ["per_week", T("A number of times a week", "عدد مرات في الأسبوع")]] },
        { k: "days", label: T("Days", "الأيام"), type: "days", show: (x) => x.freq === "days" },
        { k: "per_week", label: T("Times a week", "مرات في الأسبوع"), type: "number", show: (x) => x.freq === "per_week" },
        { k: "input", label: T("How you mark it", "بتعلّم عليها إزاي"), type: "select", options: [["tick", T("A tick ✓", "علامة ✓")], ["value", T("A number (steps, litres, pages…)", "رقم (خطوات، لترات، صفحات…)")]] },
        { k: "per_day", label: T("Times a day", "مرات في اليوم"), type: "number", show: (x) => x.input === "tick" && x.freq !== "per_week", hint: T("With every prayer: 5 (or 6 for one more).", "مع كل صلاة: 5 (أو 6 لمرة زيادة).") },
        { k: "value_unit", label: T("Unit", "الوحدة"), type: "text", show: (x) => x.input === "value", ph: T("steps", "خطوة") },
        { k: "target_from", label: T("The day's number", "رقم اليوم"), type: "select", show: (x) => x.input === "value", options: [["", T("A fixed number", "رقم ثابت")], ["quarter_hours", T("From the quarter's weekly hours in Time", "من ساعات الربع في الأسبوع في الوقت")]] },
        { k: "value_target", label: T("A day is done at", "اليوم بيخلص عند"), type: "number", show: (x) => x.input === "value" && x.target_from !== "quarter_hours", ph: "8000" },
        { k: "year_goal_id", label: T("Moves which year goal", "بتحرّك أنهي هدف للسنة"), type: "select", options: ygOpts },
        { k: "goal_id", label: T("Into which quarter goal", "في أنهي هدف ربع"), type: "select", options: qOpts, show: (x) => !!x.year_goal_id || !!x.goal_id },
        { k: "counts", label: T("What adds to the goal", "إيه اللي بيزوّد الهدف"), type: "select", show: (x) => !!x.year_goal_id || !!x.goal_id, options: [["each", T("Every tick (or every unit of the number)", "كل علامة (أو كل وحدة من الرقم)")], ["day", T("A full day done", "يوم كامل خلص")]] },
        { k: "amount", label: T("Adds", "بتزوّد"), type: "number", show: (x) => !!x.year_goal_id || !!x.goal_id },
        { k: "follow_habit_id", label: T("A follow-up of (asked as many times as it was done)", "متابعة لـ (بيطلب على قد ما اتعمل)"), type: "select", options: [["", T("— no —", "— لأ —")]].concat(S.data.habits.filter((x) => !h || x.id !== h.id).map((x) => [x.id, x.name])) },
        { k: "follow_days", label: T("…how many days after", "…بعد كام يوم"), type: "number", show: (x) => !!x.follow_habit_id, ph: "7" },
        { k: "until_goal_id", label: T("Stop when this year goal is reached", "وقّفها لما هدف السنة ده يتحقق"), type: "select", options: ygOpts },
        { k: "rest_pause", label: T("In the rest weeks between cycles", "في أسابيع الراحة بين الدورات"), type: "select", options: [["", T("Keeps going", "تفضل شغالة")], ["1", T("Pauses", "تقف")]] },
        { k: "cycle", label: T("Only in a cycle (fills the dates)", "في دورة معينة بس (بتملا التواريخ)"), type: "select", options: CYCLES },
        { k: "active_from", label: T("From (empty = always)", "من (فاضي = دايماً)"), type: "date" },
        { k: "active_to", label: T("To", "لحد"), type: "date" },
      ],
      onChange: (el, x) => {
        if (el.dataset.k === "cycle" && x.cycle) { const [a, b] = x.cycle.split("|"); $('[data-k="active_from"]').value = a; $('[data-k="active_to"]').value = b; }
        if (el.dataset.k === "timing" && x.timing === "each_prayer" && (+x.per_day || 1) < 5) $('[data-k="per_day"]').value = 5;
        if (el.dataset.k === "cat_id") { FORM.values = Object.assign(formValues(), { color: (S.cat.get(+x.cat_id) || {}).color, shape: (S.cat.get(+x.cat_id) || {}).shape }); openForm(FORM); }
      },
      onSave: (x) => {
        if (!x.name) throw new Error(T("Write the habit", "اكتب العادة"));
        if (x.freq === "days" && !(x.days || []).length) throw new Error(T("Pick the days", "اختار الأيام"));
        if (x.timing === "fixed" && !x.at_time) throw new Error(T("Pick the time", "اختار الوقت"));
        return save("habit", h && h.id, { cat_id: +x.cat_id, name: x.name, icon: orNull(x.icon), timing: x.timing, prayer: x.prayer, rel: x.rel,
          offset_min: orNull(x.offset_min), duration_min: orNull(x.duration_min), at_time: orNull(x.at_time), freq: x.freq, days: x.days, per_week: orNull(x.per_week),
          per_day: orNull(x.per_day) || 1, input: x.input, value_unit: orNull(x.value_unit), value_target: orNull(x.value_target), target_from: orNull(x.target_from), follow_habit_id: orNull(x.follow_habit_id), follow_days: orNull(x.follow_days), until_goal_id: orNull(x.until_goal_id), rest_pause: x.rest_pause === "1",
          year_goal_id: orNull(x.year_goal_id), goal_id: orNull(x.goal_id), counts: x.counts, amount: orNull(x.amount) ?? 1,
          active_from: orNull(x.active_from), active_to: orNull(x.active_to) });
      },
      onDelete: h && (() => api(life("habit&id=" + h.id), { method: "DELETE" }).then(load)),
      deleteAsk: T("Delete this habit and its ticks? What it already added to its goals stays.", "تمسح العادة دي وعلاماتها؟ اللي زوّدته في الأهداف بيفضل."),
    });
  }

  function measureForm(g) {
    const r = readings(g).slice().reverse();
    openForm({
      title: "📏 " + g.title, values: { day: todayISO() < S.year + "-01-01" ? S.year + "-01-01" : todayISO(), value: "" },
      fields: [{ k: "day", label: T("Day", "اليوم"), type: "date" }, { k: "value", label: T("Reading", "القراءة") + (g.unit ? " (" + g.unit + ")" : ""), type: "number", ph: fmtN(g.current) },
        { k: "list", type: "note" }],
      onSync: () => {
        const n = $('[data-note="list"]');
        if (n) n.innerHTML = r.length ? '<span class="g-lbl">' + esc(T("Your readings", "قراءاتك")) + "</span>" + r.slice(0, 12).map((x) => '<span class="g-read">' + esc(fmtDay(x.day)) + " · <b>" + fmtN(x.v) + '</b> <button type="button" class="linklike" data-unread="' + x.day + '">' + esc(T("remove", "امسح")) + "</button></span>").join("") : "";
      },
      onSave: (x) => {
        if (x.value === "" || !x.day) throw new Error(T("Write the reading", "اكتب القراءة"));
        return api(life("measure"), { method: "POST", body: { year_goal_id: g.id, day: x.day, value: +x.value } }).then(load);
      },
    });
    $('[data-note="list"]').onclick = (ev) => {
      const b = ev.target.closest("[data-unread]"); if (!b) return;
      api(life("measure"), { method: "POST", body: { year_goal_id: g.id, day: b.dataset.unread, value: null } }).then(load).then(() => { $("#gDlg").close(); measureForm(S.yg.get(g.id)); });
    };
  }

  function linkForm(g) {
    const qs = S.data.quarter_goals;
    openForm({
      title: "🔗 " + g.title, values: {}, focus: false,
      fields: [{ k: "list", type: "note" }],
      onSync: () => {
        const n = $('[data-note="list"]'); if (!n || n.dataset.done) return; n.dataset.done = 1;
        n.innerHTML = qs.length ? '<span class="muted">' + esc(T("Tick the quarter goals that count toward this year goal.", "علّم على أهداف الربع اللي بتتحسب في هدف السنة ده.")) + "</span>" +
          qs.map((q) => { const other = q.year_goal_id && q.year_goal_id !== g.id ? S.yg.get(q.year_goal_id) : null;
            return '<label class="g-linkrow"><input type="checkbox" data-q="' + q.id + '"' + (q.year_goal_id === g.id ? " checked" : "") + "><span><b>" + esc(q.title) + "</b><small>" + esc(q.quarter + " · " + q.category) + (other ? " · " + T("now under: ", "دلوقتي تحت: ") + other.title : "") + "</small></span></label>"; }).join("")
          : '<span class="muted">' + esc(T("No quarter goals in this year yet. Add them in Time → Goals.", "لسه مفيش أهداف ربع في السنة دي. ضيفها من الوقت ← أهدافي.")) + "</span>";
      },
      onSave: () => {
        const jobs = $$("#gDlgBody [data-q]").map((cb) => { const q = qs.find((x) => x.id === +cb.dataset.q); const want = cb.checked ? g.id : q.year_goal_id === g.id ? null : q.year_goal_id;
          return want === q.year_goal_id ? null : () => api(life("link"), { method: "PATCH", body: { goal_id: q.id, year_goal_id: want } }); }).filter(Boolean);
        return jobs.reduce((p, j) => p.then(j), Promise.resolve()).then(load);
      },
    });
  }

  /* ---------------- the 3D look picker ---------------- */
  let PICK = null;
  function pickLook(o) {
    return new Promise((resolve) => {
      PICK = { icon: o.icon || "⭐", color: o.color || COLORS[2], shape: o.shape || "orb", resolve };
      $("#gPickShapeBox").hidden = !o.shapes;
      $("#gPickGrid").innerHTML = ICONS.map((i) => '<button type="button" data-ico="' + esc(i) + '" aria-label="' + esc(i) + '">' + tile(i, PICK.color, "cube", "sm") + "</button>").join("");
      $("#gPickColors").innerHTML = COLORS.map((c) => '<button type="button" data-col="' + c + '" style="--c:' + c + '" aria-label="' + c + '"></button>').join("") +
        '<label class="g-pick__custom" title="' + esc(T("Any colour", "أي لون")) + '"><input type="color" id="gPickCol" value="' + esc(PICK.color) + '"></label>';
      $("#gPickShapes").innerHTML = SHAPES.map((s) => '<button type="button" data-shape="' + s[0] + '">' + tile(PICK.icon, PICK.color, s[0], "sm") + "<span>" + esc(T(s[2], s[3])) + "</span></button>").join("");
      $("#gPickOwn").value = "";
      paintPick();
      $("#gPick").showModal();
    });
  }
  function paintPick() {
    $("#gPickPreview").innerHTML = tile(PICK.icon, PICK.color, PICK.shape, "xl");
    $$("#gPickGrid [data-ico]").forEach((b) => { b.setAttribute("aria-pressed", String(b.dataset.ico === PICK.icon)); b.firstChild.style.setProperty("--c", PICK.color); });
    $$("#gPickColors [data-col]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.col === PICK.color)));
    $$("#gPickShapes [data-shape]").forEach((b) => { b.setAttribute("aria-pressed", String(b.dataset.shape === PICK.shape)); const t = b.firstChild; t.style.setProperty("--c", PICK.color); t.firstChild.textContent = PICK.icon; });
  }
  $("#gPick").addEventListener("click", (ev) => {
    const b = ev.target.closest("button"); if (!b || !PICK) return;
    if (b.dataset.ico) PICK.icon = b.dataset.ico; else if (b.dataset.col) PICK.color = b.dataset.col; else if (b.dataset.shape) PICK.shape = b.dataset.shape; else return;
    paintPick();
  });
  $("#gPickOwn").addEventListener("input", (ev) => { const v = ev.target.value.trim(); if (v) { PICK.icon = Array.from(v).slice(0, 2).join(""); paintPick(); } });
  $("#gPick").addEventListener("input", (ev) => { if (ev.target.id === "gPickCol") { PICK.color = ev.target.value; paintPick(); } });
  function endPick(ok) { const p = PICK; PICK = null; $("#gPick").close(); if (p) p.resolve(ok ? { icon: p.icon, color: p.color, shape: p.shape } : null); }
  $("#gPickOk").addEventListener("click", () => endPick(true));
  $("#gPickCancel").addEventListener("click", () => endPick(false));
  $("#gPick").addEventListener("cancel", () => { const p = PICK; PICK = null; if (p) p.resolve(null); });

  /* ---------------- a category up close ---------------- */
  function chartSVG(g) {
    // readings as dots, the straight line of the trend out to the target day, the target as a dashed line
    const r = readings(g); if (!r.length) return "";
    const pr = predict(g), target = num(g.target);
    const x0 = r[0].day, end = pr.eta && pr.eta > r[r.length - 1].day ? pr.eta : addDays(r[r.length - 1].day, 14);
    const W = 320, H = 150, P = 28, span = Math.max(1, daysBetween(x0, end));
    const ys = r.map((p) => p.v).concat(target != null ? [target] : []);
    let lo = Math.min.apply(null, ys), hi = Math.max.apply(null, ys); if (hi === lo) { hi += 1; lo -= 1; }
    const X = (d) => P + (daysBetween(x0, d) / span) * (W - P - 8), Y = (v) => 8 + (1 - (v - lo) / (hi - lo)) * (H - P - 8);
    let s = '<svg class="g-chart" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(g.title) + '">';
    if (target != null) s += '<line class="g-chart__target" x1="' + P + '" x2="' + (W - 8) + '" y1="' + Y(target) + '" y2="' + Y(target) + '"/><text class="g-chart__lbl" x="' + (W - 10) + '" y="' + (Y(target) - 4) + '" text-anchor="end">' + esc(T("target ", "الهدف ") + fmtN(target)) + "</text>";
    if (pr.perDay && pr.eta) s += '<line class="g-chart__trend" x1="' + X(todayISO() < x0 ? x0 : r[r.length - 1].day) + '" y1="' + Y(r[r.length - 1].v) + '" x2="' + X(pr.eta) + '" y2="' + Y(target) + '"/>';
    s += '<polyline class="g-chart__line" points="' + r.map((p) => X(p.day) + "," + Y(p.v)).join(" ") + '"/>';
    s += r.map((p) => '<circle class="g-chart__dot" cx="' + X(p.day) + '" cy="' + Y(p.v) + '" r="4"><title>' + esc(fmtDay(p.day) + " · " + fmtN(p.v) + " " + (g.unit || "")) + "</title></circle>").join("");
    s += '<text class="g-chart__lbl" x="' + P + '" y="' + (H - 6) + '">' + esc(fmtDay(x0)) + '</text><text class="g-chart__lbl" x="' + (W - 8) + '" y="' + (H - 6) + '" text-anchor="end">' + esc(fmtDay(end)) + "</text></svg>";
    return s;
  }
  function openDetail(catId) {
    const c = S.cat.get(catId); if (!c) return;
    const goals = S.data.year_goals.filter((g) => g.cat_id === c.id), day = S.day;
    const hs = catHabits(c).filter((h) => isActive(h, day));
    // the streak: days in a row (to yesterday, or today when done) with every due habit of the category done
    let streak = 0;
    for (let d = day, k = 0; k < 400; k++, d = addDays(d, -1)) {
      const due = catHabits(c).filter((h) => isDue(h, d)); if (!due.length) { if (d < S.year + "-01-01") break; continue; }
      const ok = due.every((h) => frac(h, logOf(h, d)) >= 1);
      if (ok) streak++; else if (d !== day) break;
    }
    $("#gDetailBody").innerHTML = '<div class="g-detail__head">' + tile(c.icon, c.color, c.shape, "lg") + "<div><h3>" + esc(c.name) + "</h3><p class=\"muted\">☀️ " + pctTxt(catToday(c, day)) + " · ◔ " + pctTxt(catQuarter(c, day)) + " · 🎯 " + pctTxt(catYear(c)) +
      (streak ? " · 🔥 " + streak + T(" days in a row", " يوم ورا بعض") : "") + "</p></div></div>" +
      goals.map((g) => '<section class="g-detail__goal"><b>' + esc(g.title) + "</b>" + '<div class="g-bar"><i style="width:' + Math.round((ygPct(g) || 0) * 100) + '%"></i></div>' +
        '<p class="g-goal__nums">' + (g.kind === "measure" ? fmtN(g.start_value) + " → <b>" + fmtN(g.current) + "</b> → " + fmtN(g.target) : "<b>" + fmtN(g.current) + "</b> / " + fmtN(g.target)) + " " + esc(g.unit || "") + " · " + pctTxt(ygPct(g)) + "</p>" +
        (g.kind === "measure" ? chartSVG(g) : "") + '<p class="g-pred' + (predict(g).late ? " is-late" : "") + '">📈 ' + esc(predict(g).text) + "</p></section>").join("") +
      (hs.length ? '<h4 class="g-h3">🔁 ' + esc(T("Habits", "العادات")) + "</h4>" + hs.map((h) => {
        let n = 0, done = 0; for (let k = 0; k < 7; k++) { const d = addDays(day, -k); if (isDue(h, d)) { n++; done += frac(h, logOf(h, d)); } }
        return '<div class="g-detail__hab">' + esc(h.name) + " <small>" + esc(T("last 7 days: ", "آخر 7 أيام: ")) + pctTxt(n ? done / n : null) + "</small></div>"; }).join("") : "");
    $("#gDetail").showModal();
  }
  $("#gDetailClose").addEventListener("click", () => $("#gDetail").close());
  $("#gLegend").addEventListener("click", (ev) => { const b = ev.target.closest("[data-cat]"); if (b) openDetail(+b.dataset.cat); });
  $("#gStage").addEventListener("click", (ev) => { const b = ev.target.closest(".g-flat__item"); if (b) openDetail(+b.dataset.cat); });

  /* ---------------- starting from the Notion plan ----------------
     From the "Ahmed's Life Freedom System" page in Notion (read 2026-12-30): Cycle 1 · Q1's focus table and the
     2027 cycles (gym 3 days from C2, 5 days from C4, fasting Mon/Thu from C5, Quran from C6). Year targets keep
     Q1's pace for the year (5 a week × 48 weeks of the 8 cycles); each one can be changed after. Nothing is
     added before the popup is approved, and a name already there is left alone. */
  const PRAYER5 = [["fajr", "Fajr", "الفجر"], ["dhuhr", "Dhuhr", "الظهر"], ["asr", "Asr", "العصر"], ["maghrib", "Maghrib", "المغرب"], ["isha", "Isha", "العشاء"]];
  const SEED = [
    { name: "🕌 Religion", icon: "🕌", color: "#2bb673", shape: "gem", goals: [
      { ref: "r1", title: "Prayers in the masjid", kind: "sum", target: 1825, unit: "prayers", quarter_titles: ["Prayers in the masjid (5 a day)"] },
      { ref: "r2", title: "Azkar El-Sabah every day", kind: "sum", target: 365, unit: "days", quarter_titles: ["Azkar El-Sabah"] },
      { ref: "r3", title: "Azkar El-Masaa every day", kind: "sum", target: 365, unit: "days", quarter_titles: ["Azkar El-Masaa"] },
      { ref: "r4", title: "Fasting Monday and Thursday (from C5)", kind: "sum", target: 52, unit: "fasts" },
      { ref: "r5", title: "Quran, 20 minutes a day (from C6)", kind: "sum", target: 141, unit: "days" }],
      habits: [
        // (2027-01-01 audit) one habit per prayer, at its own time, so each is ticked on its own (and by My week's ✓)
        ...PRAYER5.map(([k, en]) => ({ name: en + " in the masjid", icon: "🕌", timing: "prayer", prayer: k, rel: "after", offset_min: 0, duration_min: 30, counts: "each", amount: 1, goal_ref: "r1" })),
        { name: "Azkar El-Sabah", icon: "📿", timing: "prayer", prayer: "fajr", rel: "after", duration_min: 10, counts: "day", goal_ref: "r2" },
        { name: "Azkar El-Masaa", icon: "📿", timing: "prayer", prayer: "asr", rel: "after", duration_min: 10, counts: "day", goal_ref: "r3" },
        { name: "Fasting Monday and Thursday", icon: "🌙", freq: "days", days: [1, 4], active_from: "2027-07-02", counts: "day", goal_ref: "r4" },
        { name: "Quran", icon: "📖", timing: "prayer", prayer: "fajr", rel: "after", offset_min: 25, duration_min: 20, active_from: "2027-08-13", counts: "day", goal_ref: "r5" }] },
    { name: "💪 Health", icon: "💪", color: "#ff7a59", shape: "orb", goals: [
      { ref: "h1", title: "Days with 8,000 steps", kind: "sum", target: 365, unit: "days", quarter_titles: ["Days with 8,000 steps"] },
      { ref: "h2", title: "Days of natural food (Friday free)", kind: "sum", target: 313, unit: "days", quarter_titles: ["Days of natural food (Friday free)"] },
      { ref: "h3", title: "Days with 3 L water", kind: "sum", target: 365, unit: "days", quarter_titles: ["Days with 3 L water (0.5 L each prayer)"] },
      { ref: "h4", title: "My weight: 132 → 80 kg", kind: "measure", start_value: 132, target: 80, unit: "kg", predict: "trend", deadline: "2027-12-31" },
      { ref: "h5", title: "Workouts: gym, then HIIT / Zone 2", kind: "sum", target: 214, unit: "workouts" },
      { ref: "h6", title: "Nights in bed on time (from C2)", kind: "sum", target: 323, unit: "nights" },
      { ref: "h7", title: "Days with my protein (from C6)", kind: "sum", target: 141, unit: "days" }],
      habits: [
        { name: "8,000 steps", icon: "🚶", input: "value", value_unit: "steps", value_target: 8000, counts: "day", goal_ref: "h1" },
        { name: "Natural food (Friday free)", icon: "🥗", freq: "days", days: [0, 1, 2, 3, 4, 6], counts: "day", goal_ref: "h2" },
        { name: "0.5 L water after each prayer (+1 more)", icon: "💧", timing: "each_prayer", per_day: 6, counts: "day", goal_ref: "h3" },
        { name: "Gym", icon: "🏋️", freq: "per_week", per_week: 3, active_from: "2027-02-12", active_to: "2027-05-13", goal_ref: "h5" },
        { name: "Gym (5 days)", icon: "🏋️", freq: "per_week", per_week: 5, active_from: "2027-05-14", goal_ref: "h5" },
        { name: "HIIT / Zone 2", icon: "🏃", freq: "per_week", per_week: 2, active_from: "2027-10-01", goal_ref: "h5" },
        { name: "In bed 30 min after Isha", icon: "😴", timing: "prayer", prayer: "isha", rel: "after", offset_min: 30, active_from: "2027-02-12", counts: "day", goal_ref: "h6" },
        { name: "Protein", icon: "🍗", input: "value", value_unit: "g", value_target: 130, counts: "day", active_from: "2027-08-13", goal_ref: "h7" }] },
    { name: "🏢 Business", icon: "🏢", color: "#6c8cff", shape: "cube", goals: [
      { ref: "b1", title: "GoBachaloria ready: product, operations, marketing", kind: "sum", target: 3, unit: "done",
        quarter_titles: ["GoBachaloria: product and content finished", "GoBachaloria: operations system ready", "GoBachaloria: marketing plan ready to launch 22 Jan"] },
      { ref: "b2", title: "GoBachaloria: 30,000 paying students", kind: "measure", start_value: 38, target: 30000, unit: "students", deadline: "2027-12-31", predict: "trend" },
      { ref: "b3", title: "TechMakerz: 500 students (from C3)", kind: "measure", start_value: 0, target: 500, unit: "students", deadline: "2027-12-31", predict: "trend" }],
      habits: [
        { name: "Business hours", icon: "⏱️", input: "value", value_unit: "h", target_from: "quarter_hours", value_target: 5, freq: "days", days: [0, 1, 2, 3, 4, 6] },
        { name: "Sales practice (C5)", icon: "🗣️", freq: "per_week", per_week: 3, active_from: "2027-07-02", active_to: "2027-08-12" },
        { name: "AI + Money (C7)", icon: "🤖", freq: "per_week", per_week: 3, active_from: "2027-10-01", active_to: "2027-11-11" }] },
    { name: "💰 Cashflow", icon: "💰", color: "#f5b700", shape: "capsule", goals: [
      { ref: "c1", title: "A job at 2,500 USD a month (by end of C2)", kind: "measure", start_value: 0, target: 2500, unit: "USD/month", deadline: "2027-03-25", predict: "trend" },
      { ref: "c2", title: "Tailored job applications", kind: "sum", target: 240, unit: "applications", quarter_titles: ["Tailored job applications, PM first then ICT Teacher (goal: a job at 2,500 USD/month)"] },
      { ref: "c3", title: "Follow-ups 7 days after applying", kind: "sum", target: 240, unit: "follow-ups", quarter_titles: ["Follow-ups 7 days after applying"] }],
      habits: [
        { name: "Send a tailored job application", icon: "📧", freq: "per_week", per_week: 5, goal_ref: "c2", until_ref: "c1" },
        { name: "Follow up an application", icon: "📞", follow_ref: "Send a tailored job application", follow_days: 7, goal_ref: "c3", until_ref: "c1" }] },
    { name: "📚 Learning", icon: "📚", color: "#9b6bff", shape: "jar", goals: [
      { ref: "l1", title: "Content course, applied on my videos (C1–C2)", kind: "sum", target: 24, unit: "videos", quarter_titles: ["Content creation course, applied on every video"] },
      { ref: "l2", title: "PM learning sessions (C3)", kind: "sum", target: 24, unit: "sessions" },
      { ref: "l3", title: "AI learning sessions (C7)", kind: "sum", target: 24, unit: "sessions" }],
      habits: [
        { name: "Learning hours", icon: "⏳", input: "value", value_unit: "h", target_from: "quarter_hours", value_target: 1.25, freq: "days", days: [0, 1, 2, 3, 4, 6] },
        { name: "Apply the content course on a video", icon: "🎓", freq: "per_week", per_week: 2, active_from: "2027-01-01", active_to: "2027-03-25", goal_ref: "l1" },
        { name: "PM learning session", icon: "🧠", freq: "per_week", per_week: 4, active_from: "2027-04-02", active_to: "2027-05-13", goal_ref: "l2" },
        { name: "AI learning session", icon: "🤖", freq: "per_week", per_week: 4, active_from: "2027-10-01", active_to: "2027-11-11", goal_ref: "l3" }] },
    { name: "🎥 Personal Branding", icon: "🎥", color: "#ff4d8d", shape: "star", goals: [
      { ref: "p1", title: "Personal: YouTube videos", kind: "sum", target: 104, unit: "videos", quarter_titles: ["YouTube videos, Arabic personal channel"] },
      { ref: "p2", title: "Personal: Shorts", kind: "sum", target: 312, unit: "shorts", quarter_titles: ["Shorts"] },
      { ref: "p3", title: "Personal: LinkedIn posts", kind: "sum", target: 312, unit: "posts" },
      { ref: "p4", title: "Personal: X (Twitter) posts", kind: "sum", target: 312, unit: "posts" },
      { ref: "g1", title: "GoBachaloria: YouTube videos", kind: "sum", target: 104, unit: "videos" },
      { ref: "g2", title: "GoBachaloria: Shorts", kind: "sum", target: 312, unit: "shorts" },
      { ref: "g3", title: "GoBachaloria: LinkedIn posts", kind: "sum", target: 312, unit: "posts" },
      { ref: "g4", title: "GoBachaloria: X (Twitter) posts", kind: "sum", target: 312, unit: "posts" },
      { ref: "t1", title: "TechMakerz: YouTube videos", kind: "sum", target: 78, unit: "videos" },
      { ref: "t2", title: "TechMakerz: Shorts", kind: "sum", target: 234, unit: "shorts" },
      { ref: "t3", title: "TechMakerz: LinkedIn posts", kind: "sum", target: 234, unit: "posts" },
      { ref: "t4", title: "TechMakerz: X (Twitter) posts", kind: "sum", target: 234, unit: "posts" }],
      habits: [
        { name: "Personal: YouTube video", icon: "🎥", freq: "days", days: [1, 4], goal_ref: "p1" },
        { name: "Personal: Short", icon: "📱", freq: "days", days: [0, 1, 2, 3, 4, 6], goal_ref: "p2" },
        { name: "Personal: LinkedIn post", icon: "💼", freq: "days", days: [0, 1, 2, 3, 4, 6], goal_ref: "p3" },
        { name: "Personal: X post", icon: "🐦", freq: "days", days: [0, 1, 2, 3, 4, 6], goal_ref: "p4" },
        { name: "GoBachaloria: YouTube video", icon: "🎥", freq: "days", days: [0, 3], goal_ref: "g1" },
        { name: "GoBachaloria: Short", icon: "📱", freq: "days", days: [0, 1, 2, 3, 4, 6], goal_ref: "g2" },
        { name: "GoBachaloria: LinkedIn post", icon: "💼", freq: "days", days: [0, 1, 2, 3, 4, 6], goal_ref: "g3" },
        { name: "GoBachaloria: X post", icon: "🐦", freq: "days", days: [0, 1, 2, 3, 4, 6], goal_ref: "g4" },
        { name: "TechMakerz: YouTube video", icon: "🎥", freq: "days", days: [2, 6], goal_ref: "t1", active_from: "2027-04-02" },
        { name: "TechMakerz: Short", icon: "📱", freq: "days", days: [0, 1, 2, 3, 4, 6], goal_ref: "t2", active_from: "2027-04-02" },
        { name: "TechMakerz: LinkedIn post", icon: "💼", freq: "days", days: [0, 1, 2, 3, 4, 6], goal_ref: "t3", active_from: "2027-04-02" },
        { name: "TechMakerz: X post", icon: "🐦", freq: "days", days: [0, 1, 2, 3, 4, 6], goal_ref: "t4", active_from: "2027-04-02" }] },
  ];
  function seedPlan() {
    const have = new Map(S.data.cats.map((c) => [nameKey(c.name), c]));
    return SEED.map((c) => {
      const ex = have.get(nameKey(c.name));
      const gT = new Set(ex ? S.data.year_goals.filter((g) => g.cat_id === ex.id).map((g) => nameKey(g.title)) : []);
      const hT = new Set(ex ? catHabits(ex).map((h) => nameKey(h.name)) : []);
      return { c, ex, goals: c.goals.filter((g) => !gT.has(nameKey(g.title))), habits: c.habits.filter((h) => !hT.has(nameKey(h.name))) };
    });
  }
  function seedLinks() {
    const titles = new Set(SEED.flatMap((c) => c.goals.flatMap((g) => g.quarter_titles || [])).map(nameKey));
    return S.data.quarter_goals.filter((q) => !q.year_goal_id && titles.has(nameKey(q.title)));
  }
  $("#gSeedBtn").addEventListener("click", () => {
    $("#gSeed").dataset.mode = "plan";
    $("#gSeedTitle").textContent = T("Your 2027 plan from Notion", "خطة 2027 من نوشن");
    $("#gSeedNote").textContent = T("This is what will be added. Anything with the same name stays as it is. You can change every number afterwards.", "ده اللي هيتضاف. اللي موجود بنفس الاسم بيفضل زي ما هو. كل الأرقام تقدر تعدّلها بعد كده.");
    const plan = seedPlan(), links = seedLinks(), n = plan.reduce((s, x) => s + (x.ex ? 0 : 1) + x.goals.length + x.habits.length, 0) + links.length;
    $("#gSeedList").innerHTML = plan.map((x) => '<div class="g-seed__cat' + (x.ex && !x.goals.length && !x.habits.length ? " is-done" : "") + '">' + tile(x.c.icon, x.c.color, x.c.shape, "sm") +
      "<div><b>" + esc(x.c.name) + "</b> <small>" + esc(x.ex ? T("already there", "موجود") : T("new", "جديد")) + "</small>" +
      (x.goals.length ? "<ul>" + x.goals.map((g) => "<li>🎯 " + esc(g.title) + (g.target != null ? " <b>" + fmtN(g.target) + "</b> " + esc(g.unit || "") : " · " + esc(T("set your numbers", "حط أرقامك"))) + "</li>").join("") + "</ul>" : "") +
      (x.habits.length ? "<ul>" + x.habits.map((h) => "<li>" + esc(h.icon) + " " + esc(h.name) + "</li>").join("") + "</ul>" : "") +
      (!x.goals.length && !x.habits.length ? '<p class="muted">✓ ' + esc(T("Nothing new", "مفيش جديد")) + "</p>" : "") + "</div></div>").join("") +
      (links.length ? '<p class="g-seed__links">🔗 ' + esc(T(links.length + " goals of your quarters in Time go under their year goals.", links.length + " هدف من أرباعك في الوقت هيبقوا تحت أهداف السنة بتاعتهم.")) + "</p>" : "");
    $("#gSeedYes").disabled = !n;
    $("#gSeedYes").textContent = n ? T("Approve", "ضيف") : T("Nothing new to add", "مفيش جديد يتضاف");
    $("#gSeed").showModal();
  });
  $("#gSeedNo").addEventListener("click", () => $("#gSeed").close());
  $("#gSeedYes").addEventListener("click", () => {
    const b = $("#gSeedYes"); b.disabled = true;
    if ($("#gSeed").dataset.mode === "cycles") return makeCycles(b);
    api(life("seed"), { method: "POST", body: { year: S.year, cats: seedBody() } }).then((r) => {
      $("#gSeed").close();
      toast(T("Added: ", "اتضاف: ") + r.added.cats + T(" categories, ", " تصنيف، ") + r.added.goals + T(" goals, ", " هدف، ") + r.added.habits + T(" habits", " عادة"));
      return load();
    }).catch((e) => toast(e.message, true)).finally(() => { b.disabled = false; });
  });

  // in the rest weeks only worship and health go on, and not the gym (owner, 2026-12-30)
  function seedBody() {
    // the old one-habit "Pray in the masjid" still there: its split (the card on the day) makes the five, not the seed
    const old = oldPrayer();
    return SEED.map((c) => {
      const keep = /religion|health/i.test(c.name);
      return Object.assign({}, c, { habits: c.habits.filter((h) => !(old && h.timing === "prayer" && /in the masjid$/.test(h.name))).map((h) => Object.assign({ rest_pause: !keep || /gym|hiit/i.test(h.name) }, h)) });
    });
  }

  /* ---------------- Time's quarters from the cycles: each 6-week cycle is two quarters of 3 weeks (owner, 2026-12-30).
     Each quarter gets the plan's categories with the hours of the first quarter, and for every year goal moved by
     habits, a goal of what those habits add up to in those 3 weeks. Shown first; made only on Approve. */
  function cycleQuarters() {
    const list = [], first = (S.data.quarters || [])[0];
    const firstCats = first ? (S.data.quarter_cats || []).filter((c) => c.quarter_id === first.id) : [];
    CYCLES.slice(1).forEach(([r], i) => {
      const [a, b] = r.split("|"), mid = addDays(a, 20);
      [[a, mid, 1], [addDays(mid, 1), b, 2]].forEach(([s, e, n]) => {
        const taken = (S.data.quarters || []).find((q) => q.start_date.slice(0, 10) <= e && q.end_date.slice(0, 10) >= s);
        const cats = S.data.cats.map((c) => {
          const fc = firstCats.find((x) => nameKey(x.name) === nameKey(c.name));
          const goals = S.data.year_goals.filter((g) => g.cat_id === c.id && g.kind !== "measure").map((g) => {
            let t = 0;
            S.data.habits.filter((h) => h.year_goal_id === g.id).forEach((h) => { for (let d = s; d <= e; d = addDays(d, 1)) t += expectOn(h, d); });
            return { title: g.title, target: Math.round(t), unit: g.unit || "", year_goal_id: g.id };
          }).filter((g) => g.target > 0);
          return { name: c.name, weekly_hours: fc ? fc.weekly_hours : null, track: fc ? fc.track : null, goals };
        });
        list.push({ name: "Y1 · Cycle " + (i + 1) + " · Q" + n, start_date: s, end_date: e, cats, taken });
      });
    });
    return list;
  }
  // what a habit is planned to add on a day (a habit for some days a week counts a share of its week)
  function expectOn(h, d) {
    if (h.follow_habit_id) return 0;
    if (h.active_from && d < String(h.active_from).slice(0, 10)) return 0;
    if (h.active_to && d > String(h.active_to).slice(0, 10)) return 0;
    if (h.rest_pause && isRest(d)) return 0;
    const amount = num(h.amount ?? 1) || 1;
    if (h.freq === "per_week") return (h.per_week || 1) / 7 * amount;
    if (h.freq === "days" && !(h.days || []).includes(dow(d))) return 0;
    if (h.input === "value") return h.counts === "day" ? amount : (targetOf(h, d) || 0) * amount;
    return h.counts === "day" ? amount : perDay(h, d) * amount;
  }
  $("#gCyclesBtn").addEventListener("click", () => {
    const qs = cycleQuarters(), news = qs.filter((q) => !q.taken);
    const dl = $("#gSeed"); dl.dataset.mode = "cycles";
    $("#gSeedTitle").textContent = T("Quarters from your cycles", "الأرباع من دوراتك");
    $("#gSeedNote").textContent = T("Every cycle of 6 weeks becomes two quarters of 3 weeks in Time, with each goal's share of those weeks. A quarter already there stays as it is. You can change every number afterwards.",
      "كل دورة 6 أسابيع بتبقى ربعين، كل ربع 3 أسابيع في Time، وفيه نصيب كل هدف من الأسابيع دي. الربع اللي موجود بيفضل زي ما هو. كل الأرقام تقدر تعدّلها بعد كده.");
    $("#gSeedList").innerHTML = qs.map((q) => '<div class="g-seed__cat' + (q.taken ? " is-done" : "") + '"><div><b>' + esc(q.name) + "</b> <small>" + esc(fmtDay(q.start_date) + " → " + fmtDay(q.end_date)) + " · " +
      esc(q.taken ? T("already there: ", "موجود: ") + q.taken.name : T("new", "جديد")) + "</small>" +
      (q.taken ? "" : "<ul>" + q.cats.filter((c) => c.goals.length).map((c) => "<li>" + esc(c.name) + ": " + c.goals.map((g) => esc(g.title) + " <b>" + fmtN(g.target) + "</b>").join(" · ") + "</li>").join("") + "</ul>") + "</div></div>").join("");
    $("#gSeedYes").disabled = !news.length;
    $("#gSeedYes").textContent = news.length ? T("Approve " + news.length + " quarters", "ضيف " + news.length + " ربع") : T("Nothing new to add", "مفيش جديد يتضاف");
    dl.showModal();
  });
  function makeCycles(b) {
    const qs = cycleQuarters().filter((q) => !q.taken).map((q) => ({ name: q.name, start_date: q.start_date, end_date: q.end_date, cats: q.cats }));
    return api(life("cycles"), { method: "POST", body: { quarters: qs } }).then((r) => {
      $("#gSeed").close();
      toast(T(r.added + " quarters added to Time", "اتضاف " + r.added + " ربع في Time"));
      return load();
    }).catch((e) => toast(e.message, true)).finally(() => { b.disabled = false; });
  }

  /* ---------------- My year's two views, day, mode, year ---------------- */
  function showView(name) {
    S.tab = name;
    $$("#gView [data-gv]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.gv === name)));
    $$("[data-gview]").forEach((p) => { p.hidden = p.dataset.gview !== name; });
    try { localStorage.setItem("goals-tab", name); } catch (e) {}
  }
  $("#gView").addEventListener("click", (ev) => { const b = ev.target.closest("[data-gv]"); if (b) showView(b.dataset.gv); });
  function goDay(day) { S.day = day; renderDash(); renderTimeline(); loadTimes(day).then(() => { if (S.day === day) renderTimeline(); }); }
  $("#gPrev").addEventListener("click", () => goDay(addDays(S.day, -1)));
  $("#gNext").addEventListener("click", () => goDay(addDays(S.day, 1)));
  $("#gDay").addEventListener("click", () => goDay(defaultDay()));
  $("#gMode").addEventListener("click", (ev) => { const b = ev.target.closest("[data-mode]"); if (!b) return; S.mode = b.dataset.mode; try { localStorage.setItem("goals-mode", S.mode); } catch (e) {} renderDash(); });
  $("#gYear").addEventListener("change", (ev) => { S.year = +ev.target.value; S.day = defaultDay(); load().then(() => goDay(S.day)); });
  // the 3D turns only while it is on screen
  if (window.IntersectionObserver) new IntersectionObserver((es) => { es.forEach((e) => { S.stageOn = e.isIntersecting; if (S.three) S.three.pause(!e.isIntersecting); }); }).observe($("#gStage"));

  /* ---------------- start ---------------- */
  S.year = defaultYear();
  const yNow = S.year;
  $("#gYear").innerHTML = [yNow - 1, yNow, yNow + 1, yNow + 2, yNow + 3].map((y) => '<option value="' + y + '"' + (y === yNow ? " selected" : "") + ">" + y + "</option>").join("");
  try { S.mode = localStorage.getItem("goals-mode") || "today"; } catch (e) {}
  if (!["today", "quarter", "year"].includes(S.mode)) S.mode = "today";
  S.day = defaultDay();
  // Time signs in first: try now, and again each time Time's app shows itself
  let started = false;
  function start() {
    if (started) return;
    api(life("year&year=" + S.year)).then((d) => {
      if (started) return;
      started = true;
      S.data = d; index();
      let v = "today"; try { v = localStorage.getItem("goals-tab") || "today"; } catch (e) {}
      showView(v === "year" ? "year" : "today");
      render();
      loadTimes(S.day).then(() => renderTimeline());
      // the times and today's numbers move on by themselves
      setInterval(() => { if (!document.hidden) renderTimeline(); }, 60000);
    }).catch(() => {});
  }
  start();
  const app = document.getElementById("view-app");
  if (app && window.MutationObserver) new MutationObserver(() => { if (!app.hidden) start(); }).observe(app, { attributes: true, attributeFilter: ["hidden"] });
})();
