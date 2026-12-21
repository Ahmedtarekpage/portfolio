// The plan page, served at /plan (a rewrite onto /api/tasks?plan=page) and
// shown inside the Plan tab of /time. It is a function response rather than a
// static file so that it sits behind the passkey like everything else the
// owner keeps here. The owner wrote the page itself (2026-10-21,
// "khatet-ahmed.html"); the only changes are the Chart.js copy under /vendor,
// the shared theme, and saving to the server instead of the browser alone.
import { json } from "./util.js";

const MAX_STATE_CHARS = 20_000;

export async function handlePlan(req, res, sql) {
  if (req.query.plan === "page") {
    if (req.method !== "GET") return json(res, 405, { error: "Method not allowed" });
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "private, no-store");
    return res.status(200).send(PLAN_HTML);
  }
  if (req.query.plan === "state") {
    if (req.method === "GET") {
      const [row] = await sql`SELECT value FROM app_settings WHERE key = 'plan_state'`;
      let state = null;
      if (row) { try { state = JSON.parse(row.value); } catch { state = null; } }
      return json(res, 200, { state });
    }
    if (req.method === "PUT" || req.method === "POST") {
      const b = req.body;
      if (!b || typeof b !== "object" || Array.isArray(b)) return json(res, 400, { error: "The plan state has to be an object." });
      const value = JSON.stringify(b);
      if (value.length > MAX_STATE_CHARS) return json(res, 400, { error: "The plan state is too large." });
      await sql`INSERT INTO app_settings (key, value) VALUES ('plan_state', ${value})
        ON CONFLICT (key) DO UPDATE SET value = ${value}`;
      return json(res, 200, { ok: true });
    }
    return json(res, 405, { error: "Method not allowed" });
  }
  return json(res, 400, { error: "plan must be page or state" });
}

export const PLAN_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Ahmed's plan</title>
<meta name="robots" content="noindex, nofollow">
<script>
// the same theme as the tool it sits inside — set before the CSS applies
(function(){ try{ var t=localStorage.getItem("tools-theme"); if(t) document.documentElement.setAttribute("data-theme",t); }catch(e){}
  // English unless this device chose Arabic (owner, 2026-10-21: "translate to english")
  var lang="en"; try{ lang=localStorage.getItem("plan-lang")==="ar"?"ar":"en"; }catch(e){}
  document.documentElement.lang=lang; document.documentElement.dir=lang==="ar"?"rtl":"ltr";
  if(window.self!==window.top) document.documentElement.className+=" embedded"; })();
</script>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;600&display=swap">
<style>
/* layout: one column of cards, charts first, then the checklist and the dials side by side on wide screens */
:root{
  --bg:#f6f7f9; --card:#ffffff; --fg:#141a26; --muted:#5e6878; --line:#dfe3ea;
  --accent:#1f5fbf; --accent-soft:#e4edfb;
  --biz:#e0652f; --brand:#15966b; --job:#2a78d6; --learn:#d99a00; --goal:#c93b3b; --done:#15966b;
  --font:"IBM Plex Sans Arabic",system-ui,-apple-system,"Segoe UI",Tahoma,sans-serif;
}
@media (prefers-color-scheme:dark){ :root:not([data-theme="light"]){
  --bg:#12151b; --card:#1a1f28; --fg:#eef1f5; --muted:#a3acb9; --line:#2b3240;
  --accent:#6ea2f0; --accent-soft:#1d2b45; --biz:#f08358; --brand:#3cc191; --job:#5a9cf0; --learn:#f0b73a; --goal:#ef6b6b; --done:#3cc191;
  color-scheme:dark } }
:root[data-theme="dark"]{
  --bg:#12151b; --card:#1a1f28; --fg:#eef1f5; --muted:#a3acb9; --line:#2b3240;
  --accent:#6ea2f0; --accent-soft:#1d2b45; --biz:#f08358; --brand:#3cc191; --job:#5a9cf0; --learn:#f0b73a; --goal:#ef6b6b; --done:#3cc191;
  color-scheme:dark }
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font-family:var(--font);font-size:15px;line-height:1.6;
  padding-block:20px 48px;padding-left:max(16px,env(safe-area-inset-left,0px));padding-right:max(16px,env(safe-area-inset-right,0px))}
main{max-width:980px;margin:0 auto;display:grid;gap:16px}
h1{font-size:22px;font-weight:600;margin:0;text-wrap:balance}
h2{font-size:15px;font-weight:600;margin:0 0 10px;color:var(--muted)}
.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:16px;min-width:0}
.head{display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between}
.status{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.pill{display:inline-flex;align-items:center;gap:6px;padding:6px 12px;border-radius:999px;font-weight:500;font-size:14px;background:var(--accent-soft);color:var(--accent)}
.pill b{font-weight:600}
.pill.quiet{background:transparent;border:1px solid var(--line);color:var(--muted);font-weight:400}
.legend{display:flex;flex-wrap:wrap;gap:14px;font-size:13px;color:var(--muted);margin:0 0 8px}
.legend span{display:inline-flex;align-items:center;gap:6px}
.sw{width:14px;height:3px;border-radius:2px;display:inline-block}
.sw.dash{height:0;border-top:2px dashed currentColor;color:inherit}
.chart{position:relative;width:100%;height:280px}
.chart.short{height:230px}
.two{display:grid;grid-template-columns:1fr 1fr;gap:16px}
@media (max-width:720px){.two{grid-template-columns:1fr}}
ol.ms{list-style:none;margin:0;padding:0;display:grid;gap:6px}
ol.ms li{display:grid;grid-template-columns:auto 1fr auto;gap:10px;align-items:center;padding:8px 10px;border-radius:10px;border:1px solid var(--line)}
ol.ms li.cur{border-color:var(--accent);background:var(--accent-soft)}
ol.ms li.ok{opacity:.85}
ol.ms li.ok .t{text-decoration:line-through;text-decoration-color:var(--done)}
ol.ms input[type=checkbox]{width:20px;height:20px;accent-color:var(--done);margin:0}
ol.ms .t{font-weight:500}
ol.ms .m{font-size:13px;color:var(--muted);font-variant-numeric:tabular-nums;white-space:nowrap}
ol.ms input[type=date]{font:inherit;font-size:12px;border:1px solid var(--line);border-radius:8px;padding:2px 6px;background:var(--card);color:var(--fg);max-width:140px}
.dials{display:grid;grid-template-columns:1fr 1fr;gap:10px 14px}
@media (max-width:420px){.dials{grid-template-columns:1fr}}
label.f{display:grid;gap:4px;font-size:13px;color:var(--muted)}
label.f input{font:inherit;font-size:15px;color:var(--fg);background:var(--bg);border:1px solid var(--line);border-radius:10px;padding:8px 10px;width:100%;font-variant-numeric:tabular-nums}
input:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
.tbl{overflow-x:auto}
.pm{display:block;font-size:11px;color:var(--muted);margin-top:3px;white-space:nowrap}
.btn.tiny{padding:2px 9px;font-size:12px}
td .btn.tiny{margin-inline-start:6px;vertical-align:middle}
dialog{border:1px solid var(--line);border-radius:14px;background:var(--card);color:var(--fg);padding:18px;width:min(560px,calc(100% - 32px));max-height:calc(100% - 32px);overflow:auto;font-family:var(--font)}
dialog::backdrop{background:rgba(10,14,22,.5)}
.days{display:flex;flex-wrap:wrap;gap:6px;margin-top:4px}
.days label{display:inline-flex;align-items:center;gap:5px;font-size:13px;color:var(--fg);padding:4px 10px;border:1px solid var(--line);border-radius:999px;cursor:pointer}
.days label:has(input:checked){background:var(--accent-soft);border-color:var(--accent);color:var(--accent)}
.days input{margin:0}
.hrs{display:grid;grid-template-columns:1fr 1fr;gap:8px 12px;margin-top:4px}
.hrs label{display:flex;align-items:center;gap:6px;font-size:13px;color:var(--fg)}
.hrs label span{flex:1}
.hrs label input{width:70px;font:inherit;text-align:center;background:var(--bg);color:var(--fg);border:1px solid var(--line);border-radius:8px;padding:5px 4px}
.sr-sum{font-size:13px;color:var(--muted);margin:0 0 8px}
.sr-blocks{list-style:none;margin:0;padding:0;display:grid;gap:6px}
.sr-blocks li{display:grid;grid-template-columns:auto 1fr;gap:4px 10px;align-items:baseline;padding:8px 10px;border:1px solid var(--line);border-radius:10px;font-size:14px}
.sr-blocks li .dot{position:relative;top:1px}
.sr-blocks li .when{font-weight:600}
.sr-blocks li .meta{grid-column:2;font-size:12.5px;color:var(--muted)}
.sr-phase{margin-top:14px;padding-top:12px;border-top:1px solid var(--line)}
.sr-phase h3{font-size:14px;font-weight:600;margin:0 0 6px;display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center}
.sr-phase h3 .muted{font-weight:400;color:var(--muted);font-size:13px}
table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums;min-width:520px}
th,td{padding:8px 6px;text-align:center;border-bottom:1px solid var(--line)}
th{font-weight:500;color:var(--muted);font-size:13px}
td:first-child,th:first-child{text-align:start;white-space:nowrap}
td input{width:64px;font:inherit;text-align:center;background:var(--bg);color:var(--fg);border:1px solid var(--line);border-radius:8px;padding:6px 4px}
td.sum{font-weight:600}
td.sum.bad{color:var(--goal)}
tr.cur td{background:var(--accent-soft)}
.dot{display:inline-block;width:10px;height:10px;border-radius:3px;margin-inline-start:6px;vertical-align:middle}
.note{font-size:13px;color:var(--muted);margin:8px 0 0}
.save{font-size:12px;color:var(--muted)}
.btn{font:inherit;font-size:13px;padding:6px 12px;border-radius:999px;border:1px solid var(--line);background:var(--card);color:var(--fg);cursor:pointer}
.btn:hover{border-color:var(--accent)}
.btn.lang{font-weight:600}
/* which stretch of the plan the charts show: all of it, a year around now, or the current phase */
.seg{display:inline-flex;gap:2px;padding:3px;border-radius:999px;border:1px solid var(--line);background:var(--bg)}
.seg__btn{font:inherit;font-size:12.5px;font-weight:500;padding:5px 11px;border-radius:999px;border:0;background:transparent;color:var(--muted);cursor:pointer}
.seg__btn:hover{color:var(--fg)}
.seg__btn[aria-pressed=true]{background:var(--card);color:var(--accent);font-weight:600;box-shadow:0 1px 2px rgba(0,0,0,.08)}
@media (prefers-reduced-motion:no-preference){.pill{transition:background .2s}}
/* inside the /time Plan tab the page has no chrome of its own: the card it sits in is the frame */
html.embedded body{background:transparent;padding:0}
</style>
</head><body>

<main>
  <section class="card head">
    <div>
      <h1 data-t="title"></h1>
      <div class="note" id="sub" data-t="sub"></div>
      <div class="note" id="ladderNote"></div>
    </div>
    <div class="status">
      <span class="pill" id="phasePill"></span>
      <span class="pill quiet" id="monthPill"></span>
      <span class="pill quiet" id="nextPill"></span>
      <button class="btn lang" type="button" id="langBtn"></button>
    </div>
  </section>

  <section class="card">
    <div class="head" style="margin-bottom:6px">
      <h2 data-t="hoursTitle" style="margin:0"></h2>
      <div class="seg" id="rangeSeg" role="group">
        <button type="button" class="seg__btn" data-range="all" data-t="rangeAll"></button>
        <button type="button" class="seg__btn" data-range="now" data-t="rangeNow"></button>
        <button type="button" class="seg__btn" data-range="phase" data-t="rangePhase"></button>
      </div>
    </div>
    <div class="legend">
      <span><i class="sw" style="background:var(--biz)"></i><span data-t="biz"></span></span>
      <span><i class="sw" style="background:var(--brand)"></i><span data-t="brand"></span></span>
      <span><i class="sw" style="background:var(--job)"></i><span data-t="job"></span></span>
      <span style="color:var(--learn)"><i class="sw dash"></i><span data-t="learn"></span></span>
    </div>
    <div class="chart short"><canvas id="hoursChart" role="img"></canvas></div>
  </section>

  <div class="two">
    <section class="card">
      <h2 data-t="msTitle"></h2>
      <ol class="ms" id="msList"></ol>
      <p class="note" data-t="msNote"></p>
    </section>

    <section class="card">
      <div class="head" style="margin-bottom:10px"><h2 style="margin:0" data-t="numbers"></h2><button class="btn reset" type="button" data-t="reset"></button></div>
      <div class="dials">
        <label class="f"><span data-t="d_startDate"></span><input type="date" id="s_startDate"></label>
        <label class="f"><span data-t="d_birthDate"></span><input type="date" id="s_birthDate"></label>
        <label class="f"><span data-t="d_egpPerUsd"></span><input type="number" id="s_egpPerUsd" min="1" step="1"></label>
        <label class="f"><span data-t="d_salaryUsd"></span><input type="number" id="s_salaryUsd" min="0" step="50"></label>
        <label class="f"><span data-t="d_partMonth"></span><input type="number" id="s_partMonth" min="1" step="1"></label>
        <label class="f"><span data-t="d_offerMonth"></span><input type="number" id="s_offerMonth" min="1" step="1"></label>
        <label class="f"><span data-t="d_startRevenueK"></span><input type="number" id="s_startRevenueK" min="0" step="1"></label>
        <label class="f"><span data-t="d_growthPct"></span><input type="number" id="s_growthPct" min="0" step="0.5"></label>
        <label class="f"><span data-t="d_goalYearlyUsd"></span><input type="number" id="s_goalYearlyUsd" min="0" step="10000"></label>
      </div>
      <p class="note" id="growthNote"></p>
    </section>
  </div>

  <section class="card">
    <h2 data-t="tableTitle"></h2>
    <div class="tbl"><table id="hoursTable">
      <thead><tr><th data-t="phase"></th><th><i class="dot" style="background:var(--biz)"></i><span data-t="biz"></span></th><th><i class="dot" style="background:var(--brand)"></i><span data-t="brand"></span></th><th><i class="dot" style="background:var(--job)"></i><span data-t="job"></span></th><th><i class="dot" style="background:var(--learn)"></i><span data-t="learn"></span></th><th data-t="total"></th></tr></thead>
      <tbody></tbody>
    </table></div>
    <p class="note" id="pomoNote"></p>
    <div id="seriesOut"></div>
    <div class="head" style="margin-top:10px">
      <span class="save" id="saveState"></span>
      <button class="btn reset" type="button" data-t="reset"></button>
    </div>
  </section>
</main>

<dialog id="seriesDialog" aria-labelledby="seriesTitle">
  <form method="dialog">
    <div class="head"><h2 id="seriesTitle" style="margin:0"></h2><button class="btn" type="submit" data-t="close"></button></div>
    <p class="note" data-t="seriesIntro"></p>
    <div class="dials" style="margin-top:12px">
      <label class="f"><span data-t="from"></span><input type="date" id="sr_from"></label>
      <label class="f"><span data-t="to"></span><input type="date" id="sr_to"></label>
    </div>
    <div class="f" style="margin-top:10px"><span data-t="weekend"></span><div class="days" id="sr_weekend"></div></div>
    <div class="f" style="margin-top:10px"><span data-t="hoursDay"></span>
      <div class="hrs">
        <label><i class="dot" style="background:var(--biz)"></i><span data-t="biz"></span><input type="number" step="0.5" min="0" max="24" id="sr_biz"></label>
        <label><i class="dot" style="background:var(--brand)"></i><span data-t="brand"></span><input type="number" step="0.5" min="0" max="24" id="sr_brand"></label>
        <label><i class="dot" style="background:var(--job)"></i><span data-t="job"></span><input type="number" step="0.5" min="0" max="24" id="sr_job"></label>
        <label><i class="dot" style="background:var(--learn)"></i><span data-t="learn"></span><input type="number" step="0.5" min="0" max="24" id="sr_learn"></label>
      </div>
      <button class="btn tiny" type="button" id="sr_useRow" data-t="useRow" style="margin-top:8px"></button>
    </div>
    <div id="sr_out" style="margin-top:14px"></div>
  </form>
</dialog>
<script src="/vendor/chart-4.4.1.umd.min.js"></script>
<script>
(function(){
  var DEFAULT = {
    settings:{startDate:'2026-10-21', birthDate:'1998-05-15', egpPerUsd:50, salaryUsd:2000, partMonth:1, offerMonth:6, startRevenueK:7, growthPct:12, expensesK:20, goalYearlyUsd:200000, longRunUsd:500000, longRunAge:34},   // owner, 2026-12-07: the goal after the last phase is $200K a year
    /* longRunUsd / longRunAge (owner, 2026-12-21): the ONE long-run target, edited in Time → Goals. This plan's
       goal (goalYearlyUsd) is a nearer horizon and a rung of that ladder, so the title says so. */
    /* v2 (owner, 2026-12-07): three phases, not four. 1: part-time job (UAE) 4 · media 4 · business 3 · learning 1.
       2: full-time job (UAE) 8 · media + hiring 2 · business + hiring 2 · learning 0.5. 3: business 6 · media 4 · learning 2.
       v4 (owner, 2026-12-10): 11 h a day, not 12 (8:30 AM to 9:45 PM, less prayers, lunch and the drive),
       six days, one day off. Same balance: 1: job 4 · media 3.5 · business 2.5 · learning 1.
       2: job 8 · media 1.5 · business 1 · learning 0.5. 3: business 5.5 · media 3.5 · learning 2.
       v5 (owner, 2026-12-15): 9.5 h a day, not 11 (8:30 AM to Isha, less prayers and lunch, no drive, no work after Isha).
       Same balance, in half hours: 1: job 3.5 · media 3 · business 2 · learning 1. 2: job 7 · media 1 · business 1 · learning 0.5.
       3: business 5 · media 3 · learning 1.5. */
    v:5,
    hours:{p1:{biz:2,brand:3,job:3.5,learn:1}, p2:{biz:1,brand:1,job:7,learn:0.5}, p3:{biz:5,brand:3,job:0,learn:1.5}},
    /* the goals (owner, 2026-12-07): part-time job (UAE) → full-time job → business beats the salary and I leave → $100K → $150K → $200K a year */
    milestones:{part:{done:false,date:''}, full:{done:false,date:''}, spare:{done:false,date:''}, bizSpare:{done:false,date:''}, left:{done:false,date:''}, g100:{done:false,date:''}, g150:{done:false,date:''}, goal:{done:false,date:''}},
    /* "in series": a stretch of dates for a phase, worked one thing at a time (owner, 2026-10-21) */
    series:{p1:{from:'',to:'',weekend:[5,6],hours:null}, p2:{from:'',to:'',weekend:[5,6],hours:null}, p3:{from:'',to:'',weekend:[5,6],hours:null}}
  };
  /* Every word on the page, in both languages. English is the default; the
     button in the corner flips it, and the choice stays on this device. */
  var L = {
    en: {
      title:"Ahmed's plan: from a job to $200K a year", titleOf:function(k){ return "Ahmed's plan: from a job to $"+k+"K a year"; },
      ladder:function(k,big,a){ return "$"+k+"K a year is one rung of the long-run ladder: $"+big+"K a year by age "+a+" (set in Time → Goals)."; }, sub:"9.5 hours a day, six days a week, in three phases. Tick what's done, change the numbers, and the chart moves.",
      incomeTitle:"Income per month (thousand EGP, log scale)", hoursTitle:"The 9.5 hours a day",
      job:"Job (UAE)", bizRevenue:"Business revenue", expenses:"Expenses", goal:"Goal", biz:"Business", brand:"Media", learn:"Learning",
      msTitle:"Milestones: tick what's done", msNote:"The milestone after the last tick is the phase you're in. The date fills itself in the day you tick, and you can change it. Tick one early and everything after it moves earlier by the same amount, late and it moves back.",
      numbers:"Numbers", reset:"The numbers we agreed on", tableTitle:"Hours a day in each phase (half-hour steps, must total 9.5)", phase:"Phase", total:"Total",
      d_startDate:"Plan start", d_birthDate:"Your birthday", d_egpPerUsd:"Dollar rate (EGP)", d_salaryUsd:"Full-time job salary (USD a month)", d_partMonth:"Expected part-time job month", d_offerMonth:"Expected full-time job month",
      d_startRevenueK:"Business revenue now (thousand EGP)", d_growthPct:"Business growth a month (%)", d_expensesK:"Your expenses a month (thousand EGP)", d_goalYearlyUsd:"Goal (USD a year)",
      ms:{part:"Part-time job (UAE)", full:"Full-time job (UAE)", spare:"5 months of spare money saved", bizSpare:"3 months of spare money for the business", left:"Business makes more than the full-time job, and I leave it", g100:"$100K a year", g150:"$150K a year", goal:"The goal"},
      phases:["","Part-time job (UAE) and building the business","Full-time job (UAE), hiring for media and the business","Business full-time","Arrived"],
      phaseN:function(n,name){ return "Phase <b>"+n+"</b> · "+name; }, monthOfPlan:function(n,a){ return "Month "+n+" of the plan · age "+a; },
      next:function(t,n){ return "Next: "+t+" · month "+n; }, allDone:"All milestones done", month:function(n){ return "month "+n; },
      growth:function(m,y,a){ return "At this growth the goal lands around month "+m+", about "+y+" years, when you're "+a+". Every extra 1% of growth brings it a few months closer."; },
      goalMs:function(k){ return "The goal: $"+k+"K a year"; }, tooltip:function(m,p,d,a){ return d+" · month "+m+" · Phase "+p+" · age "+a; }, here:"You are here",
      million:" million", thousand:" thousand", hours:function(v){ var m={0:"0h",0.5:"30 min",1:"1h",1.5:"1.5h",2:"2h",2.5:"2.5h"}; return m[v]!==undefined?m[v]:v+" hours"; },
      notTwelve:function(t){ return " ≠ "+t; }, saving:"Saving…", saved:"Saved", signIn:"Sign in first so it saves", notSaved:"Not saved — will try again on the next change", local:"Saved on this device only for now",
      resetDone:"Back to the numbers we agreed on", langBtn:"عربي", locale:"en-US", dateLocale:"en-GB", sep:",",
      rangeAll:"All", rangeNow:"Around now", rangePhase:"This phase", monthDate:function(n,d,a){ return "month "+n+" · "+d+" · age "+a; },
      pomos:function(n){ return n+" pomodoros"; }, pomoCell:function(n){ return n+" 🍅"; }, weekCell:function(n){ return n+" h/week"; },
      seriesBtn:"📅 In series", seriesTitle:function(n){ return "Phase "+n+", one thing at a time"; },
      seriesIntro:"Instead of all four every day, give each its own stretch of days. The hours a day decide how long each stretch is: 5 hours of business out of 12 is 5⁄12 of the days.",
      from:"From", to:"To", weekend:"Weekend", hoursDay:"Hours a day", useRow:"Take the hours from the table", close:"Done",
      working:function(w,t,off,h,tot){ return w+" working days of "+t+" ("+off+" weekend) · "+h+" h a day · "+tot+" h in all"; },
      block:function(d,h,p){ return d+" days · "+h+" h · "+p+" 🍅"; }, shared:function(day,ha,a,hb,b){ return day+" is shared: "+ha+" h "+a+", then "+hb+" h "+b; },
      noDates:"Pick the dates and the stretches appear here.", seriesOut:"In series", dayOf:function(d){ return d; }, arrow:" → ",
      pomoNote:function(w,s,l,r){ return "🍅 is how many pomodoros fit in those hours the way your timer runs them: "+w+" min focus, a "+s+"-min break, and a "+l+"-min break after every "+r+". Change the timer on the Focus tab and these follow. The line under it is the hours a week: six working days, one day off."; },
      age:function(a){ return "age "+a; }, ages:function(a,b){ return a===b ? "age "+a : "age "+a+"–"+b; }, birthday:function(a){ return "🎂 "+a; }
    },
    ar: {
      title:"خطة أحمد: من الوظيفة للـ ٢٠٠ ألف دولار في السنة", titleOf:function(k){ return "خطة أحمد: من الوظيفة لـ "+k+" ألف دولار في السنة"; },
      ladder:function(k,big,a){ return k+" ألف دولار في السنة درجة في سلّم الهدف البعيد: "+big+" ألف دولار في السنة عند سن "+a+" (بيتظبط من الوقت ← أهدافي)."; }, sub:"٩٫٥ ساعة في اليوم، ٦ أيام في الأسبوع، على ٣ مراحل. علّم على اللي خلص، وغيّر الأرقام، والرسمة بتتحرك.",
      incomeTitle:"الدخل في الشهر (ألف جنيه، المحور بيتضاعف)", hoursTitle:"الـ ٩٫٥ ساعة في اليوم",
      job:"الوظيفة (الإمارات)", bizRevenue:"إيراد البيزنس", expenses:"المصاريف", goal:"الهدف", biz:"البيزنس", brand:"الميديا", learn:"التعلم",
      msTitle:"المحطات: علّم على اللي خلص", msNote:"المحطة اللي بعد آخر علامة هي المرحلة اللي أنت فيها. التاريخ بيتحط لوحده يوم ما تعلّم، وتقدر تغيّره. لو خلّصت محطة بدري، كل اللي بعدها بيتقدّم بنفس المدة، ولو اتأخرت بتتأخر.",
      numbers:"الأرقام", reset:"الأرقام اللي اتفقنا عليها", tableTitle:"الساعات في اليوم في كل مرحلة (بالنص ساعة، المجموع لازم ٩٫٥)", phase:"المرحلة", total:"المجموع",
      d_startDate:"بداية الخطة", d_birthDate:"عيد ميلادك", d_egpPerUsd:"سعر الدولار بالجنيه", d_salaryUsd:"مرتب الوظيفة الفول تايم (دولار في الشهر)", d_partMonth:"شهر البارت تايم المتوقع", d_offerMonth:"شهر الوظيفة الفول تايم المتوقع",
      d_startRevenueK:"إيراد البيزنس دلوقتي (ألف جنيه)", d_growthPct:"نمو البيزنس في الشهر (٪)", d_expensesK:"مصاريفك في الشهر (ألف جنيه)", d_goalYearlyUsd:"الهدف (دولار في السنة)",
      ms:{part:"بارت تايم (الإمارات)", full:"وظيفة فول تايم (الإمارات)", spare:"احتياطي ٥ شهور متحوّش", bizSpare:"احتياطي ٣ شهور للبيزنس", left:"البيزنس بيجيب أكتر من الوظيفة الفول تايم، وأسيبها", g100:"١٠٠ ألف دولار في السنة", g150:"١٥٠ ألف دولار في السنة", goal:"الهدف"},
      phases:["","بارت تايم (الإمارات) وبناء البيزنس","وظيفة فول تايم (الإمارات)، وتعيين فريق للميديا والبيزنس","البيزنس فول تايم","وصلت"],
      phaseN:function(n,name){ return "المرحلة <b>"+n+"</b> · "+name; }, monthOfPlan:function(n,a){ return "شهر "+n+" من الخطة · عندك "+a+" سنة"; },
      next:function(t,n){ return "الجاية: "+t+" · شهر "+n; }, allDone:"كل المحطات خلصت", month:function(n){ return "شهر "+n; },
      growth:function(m,y,a){ return "بالنمو ده الهدف بييجي شهر "+m+" تقريبًا، يعني "+y+" سنة، وأنت عندك "+a+" سنة. كل ١٪ زيادة في النمو بتقرّبه كذا شهر."; },
      goalMs:function(k){ return "الهدف: "+k+" ألف دولار في السنة"; }, tooltip:function(m,p,d,a){ return d+" · شهر "+m+" · المرحلة "+p+" · عندك "+a+" سنة"; }, here:"أنت هنا",
      million:" مليون", thousand:" ألف", hours:function(v){ var m={0:"صفر",0.5:"نص ساعة",1:"ساعة",1.5:"ساعة ونص",2:"ساعتين",2.5:"ساعتين ونص"}; return m[v]!==undefined?m[v]:v.toLocaleString("ar-EG")+" ساعات"; },
      notTwelve:function(t){ return " ≠ "+t; }, saving:"بيتحفظ…", saved:"اتحفظ", signIn:"سجّل دخولك الأول عشان يتحفظ", notSaved:"ما اتحفظش، هنجرّب تاني مع أول تغيير", local:"محفوظ على الجهاز ده بس دلوقتي",
      resetDone:"رجعت الأرقام اللي اتفقنا عليها", langBtn:"English", locale:"ar-EG", dateLocale:"ar-EG", sep:"،",
      rangeAll:"الكل", rangeNow:"حوالين دلوقتي", rangePhase:"المرحلة دي", monthDate:function(n,d,a){ return "شهر "+n+" · "+d+" · عندك "+a+" سنة"; },
      pomos:function(n){ return n+" بومودورو"; }, pomoCell:function(n){ return n+" 🍅"; }, weekCell:function(n){ return n+" ساعة/أسبوع"; },
      seriesBtn:"📅 بالتتابع", seriesTitle:function(n){ return "المرحلة "+n+"، حاجة واحدة في المرة"; },
      seriesIntro:"بدل الأربعة كل يوم، كل واحدة تاخد أيامها ورا بعض. الساعات في اليوم هي اللي بتحدد طول كل فترة: ٥ ساعات بيزنس من ١٢ يعني ٥ من ١٢ من الأيام.",
      from:"من", to:"إلى", weekend:"الويك إند", hoursDay:"ساعات في اليوم", useRow:"خد الساعات من الجدول", close:"تمام",
      working:function(w,t,off,h,tot){ return w+" يوم شغل من "+t+" ("+off+" ويك إند) · "+h+" ساعة في اليوم · "+tot+" ساعة كلهم"; },
      block:function(d,h,p){ return d+" يوم · "+h+" ساعة · "+p+" 🍅"; }, shared:function(day,ha,a,hb,b){ return day+" مقسوم: "+ha+" ساعة "+a+"، وبعدين "+hb+" ساعة "+b; },
      noDates:"اختار التواريخ والفترات بتظهر هنا.", seriesOut:"بالتتابع", dayOf:function(d){ return d; }, arrow:" ← ",
      pomoNote:function(w,s,l,r){ return "🍅 هي عدد البومودورو اللي بتلحق في الساعات دي زي ما التايمر بتاعك شغال: "+w+" دقيقة تركيز، وبريك "+s+" دقايق، وبريك "+l+" دقيقة بعد كل "+r+". غيّر التايمر في تاب Focus وهي بتتغيّر معاه. والسطر اللي تحتها هو الساعات في الأسبوع: ٦ أيام شغل ويوم أجازة."; },
      age:function(a){ return "عندك "+a+" سنة"; }, ages:function(a,b){ return a===b ? "عندك "+a : "عندك "+a+"–"+b; }, birthday:function(a){ return "🎂 "+a; }
    }
  };
  var lang = document.documentElement.lang === "ar" ? "ar" : "en";
  var T = L[lang];
  var MS = [
    {k:'part',   phaseAfter:1},
    {k:'full',   phaseAfter:2},
    {k:'spare',  phaseAfter:2},
    {k:'bizSpare',phaseAfter:2},
    {k:'left',   phaseAfter:3},
    {k:'g100',   phaseAfter:3},
    {k:'g150',   phaseAfter:3},
    {k:'goal',   phaseAfter:4}
  ];
  var TRACKS = [['biz','biz'],['brand','brand'],['job','job'],['learn','learn']];
  function msTitle(x){ return T.ms[x.k]; }
  function msShort(x){ return T.ms[x.k].split(T.sep)[0]; }
  function applyLang(){
    document.documentElement.lang = lang; document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    Array.prototype.forEach.call(document.querySelectorAll("[data-t]"), function(el){ el.textContent = T[el.getAttribute("data-t")]; });
    document.getElementById("langBtn").textContent = T.langBtn;
    document.title = T.title.split(":")[0];
        document.getElementById("hoursChart").setAttribute("aria-label", T.hoursTitle);
  }
  var lastSave = "";

  var state = clone(DEFAULT), charts = {}, dbDoc = null, saveTimer = null, writing = false, dirty = false;
  function clone(o){ return JSON.parse(JSON.stringify(o)); }
  function merge(base, over){ var r = clone(base); if(!over) return r;
    Object.keys(r).forEach(function(k){ if(over[k] && typeof over[k]==='object' && !Array.isArray(over[k])) r[k] = merge(r[k], over[k]); else if(over[k]!==undefined) r[k] = over[k]; }); return r; }
  function css(n){ return getComputedStyle(document.documentElement).getPropertyValue(n).trim(); }
  function fmtK(v){ return v>=1000 ? ar(Math.round(v/100)/10)+T.million : ar(Math.round(v))+T.thousand; }
  function fmtH(v){ return T.hours(v); }
  /* Pomodoros the way the Focus tab's timer runs them (its saved durations, else 25/5/15,
     a long break after every 4): how many focus rounds really fit in a block of hours,
     breaks included — not hours × 60 ÷ 25. */
  function pomoDurations(){ var d={work:25,short:5,long:15,rounds:4}; try{ var raw=JSON.parse(localStorage.getItem('time-pomodoro-durations')||'{}');
    if(raw.work>0) d.work=+raw.work; if(raw.short>0) d.short=+raw.short; if(raw.long>0) d.long=+raw.long; }catch(e){} return d; }
  function pomosIn(hours){ var d=pomoDurations(), left=hours*60, n=0; while(left>=d.work){ n++; left-=d.work; left-=(n%d.rounds===0?d.long:d.short); } return n; }
  function fmtHP(v){ return T.hours(v)+' · '+T.pomos(ar(pomosIn(v))); }
  function ar(n){ return Number(n).toLocaleString(T.locale); }
  function today(){ var d=new Date(); return d.toISOString().slice(0,10); }
  /* the calendar month a plan month falls in: month 1 is the month the plan starts */
  function monthDate(m){ var p=String(state.settings.startDate).split('-'); return new Date(+p[0], +p[1]-1+(m-1), 1); }
  function monthLabel(m){ return new Intl.DateTimeFormat(T.locale,{month:'short',year:'numeric'}).format(monthDate(m)); }
  function yearLabel(m){ return new Intl.DateTimeFormat(T.locale,{year:'numeric'}).format(monthDate(m)); }
  /* how old the owner is on the day a plan month starts (the start date's day, one month on each time) */
  function monthDay(m){ var p=String(state.settings.startDate).split('-'); return new Date(+p[0], +p[1]-1+(m-1), +p[2]); }
  function ageOn(d){ var b=String(state.settings.birthDate||'').split('-'); if(b.length<3) return null;
    var a=d.getFullYear()-(+b[0]); if(d.getMonth()+1<+b[1] || (d.getMonth()+1===+b[1] && d.getDate()<+b[2])) a--; return a; }
  function ageAt(m){ return ageOn(monthDay(m)); }
  function isBirthdayMonth(m){ var b=String(state.settings.birthDate||'').split('-'); return b.length===3 && monthDate(m).getMonth()+1===+b[1]; }
  /* "2027 · age 28–29": the ages he is during that calendar year */
  function yearAges(m){ var y=monthDate(m).getFullYear(); var a=ageOn(new Date(y,0,1)), b=ageOn(new Date(y,11,31)); return a==null?'':T.ages(ar(a),ar(b)); }

  /* which stretch the charts show — a view choice, kept on this device, not part of the plan */
  var range='all'; try{ range=localStorage.getItem('plan-range')||'all'; }catch(e){}
  if(['all','now','phase'].indexOf(range)===-1) range='all';
  function window_(M){
    if(range==='now'){ var a=Math.max(1,M.cur-6), b=Math.min(M.N,a+12); a=Math.max(1,b-12); return [a,b]; }
    if(range==='phase'){ var p=M.phaseAt(M.cur), a2=p===1?1:p===2?M.mm.full:M.mm.left, b2=p===1?M.mm.full-1:p===2?M.mm.left-1:M.N;
      a2=Math.min(a2,M.cur); b2=Math.max(b2,M.cur); if(b2-a2<5){ b2=Math.min(M.N,a2+5); a2=Math.max(1,b2-5); } return [Math.max(1,a2),Math.min(M.N,b2)]; }
    return [1,M.N];
  }
  Array.prototype.forEach.call(document.querySelectorAll('#rangeSeg .seg__btn'),function(b){ b.addEventListener('click',function(){
    range=b.getAttribute('data-range'); try{ localStorage.setItem('plan-range',range); }catch(e){} render(); }); });
  function renderRange(){ Array.prototype.forEach.call(document.querySelectorAll('#rangeSeg .seg__btn'),function(b){ b.setAttribute('aria-pressed', b.getAttribute('data-range')===range?'true':'false'); }); }

  /* the plan month a date falls in, by the calendar: month 1 runs from the start date to the day before the same day next month */
  function monthOf(dateStr){ var a=String(state.settings.startDate).split('-'), b=String(dateStr).split('-'); if(a.length<3||b.length<3) return 1;
    var n=(+b[0]-(+a[0]))*12+(+b[1]-(+a[1])); if(+b[2]<+a[2]) n--; return Math.max(1, n+1); }

  function model(){
    var s=state.settings, g=1+s.growthPct/100, salaryK=s.salaryUsd*s.egpPerUsd/1000;
    var goalK=s.goalYearlyUsd*s.egpPerUsd/12000, g100K=100000*s.egpPerUsd/12000, g150K=150000*s.egpPerUsd/12000;
    var rev=[], N=120; for(var m=1;m<=N;m++) rev.push(s.startRevenueK*Math.pow(g,m-1));
    function firstAtLeast(v, consecutive){ var run=0; for(var m=1;m<=N;m++){ if(rev[m-1]>=v){ run++; if(run>=(consecutive||1)) return m; } else run=0; } return null; }
    var mm={};
    mm.part = Math.max(1, Math.round(s.partMonth||1));
    mm.full = Math.max(mm.part, Math.round(s.offerMonth));
    mm.spare = mm.full + 5;          // saving a month's spare each month of the full-time job (an estimate: tick it when it's done)
    mm.bizSpare = mm.spare + 3;
    mm.left = Math.max(mm.bizSpare, firstAtLeast(salaryK)||N);
    mm.g100 = Math.max(mm.left, firstAtLeast(g100K)||N);
    mm.g150 = Math.max(mm.g100, firstAtLeast(g150K)||N);
    mm.goal = Math.max(mm.g150, firstAtLeast(goalK)||N);
    var cur = monthOf(today());
    /* A ticked milestone sits on the day it was ticked, and everything after it
       keeps its planned distance from that day: finish early and the rest comes
       earlier by as much; finish late and it moves back. What's not done yet can't
       be in the past, nor before the milestone ahead of it. */
    var prev=0, shift=0;
    MS.forEach(function(x){ var ms=state.milestones[x.k], planned=mm[x.k];
      if(ms.done && ms.date){ mm[x.k]=monthOf(ms.date); shift=mm[x.k]-planned; }
      else mm[x.k]=Math.max(planned+shift, cur, prev);
      mm[x.k]=Math.max(mm[x.k], prev); prev=mm[x.k]; });
    var N2=Math.min(N, mm.goal+3);
    var phase=1; MS.forEach(function(x){ if(state.milestones[x.k].done) phase=Math.max(phase,x.phaseAfter); });
    if(phase<4 && cur>=mm.goal && state.milestones.goal.done) phase=4;
    function phaseAt(m){ if(m<mm.full) return 1; if(m<mm.left) return 2; return 3; }
    return {rev:rev.slice(0,N2), N:N2, mm:mm, salaryK:salaryK, goalK:goalK, cur:cur, phase:phase, phaseAt:phaseAt};
  }

  function destroy(id){ if(charts[id]){ charts[id].destroy(); delete charts[id]; } }
  function markerPlugin(M){
    return {id:'marks', beforeDatasetsDraw:function(c){
      var x=c.scales.x, ctx=c.ctx, top=c.chartArea.top, bot=c.chartArea.bottom;
      var w=window_(M);
      var p=M.phase; if(p>=1&&p<=3){ var a=p===1?1:p===2?M.mm.full:M.mm.left; var b=p===1?M.mm.full-1:p===2?M.mm.left-1:M.N;
        a=Math.max(w[0],a); b=Math.min(w[1],b); if(b>=a){ var x0=x.getPixelForValue(a), x1=x.getPixelForValue(b); ctx.save(); ctx.fillStyle=css('--accent-soft'); ctx.globalAlpha=.55; ctx.fillRect(Math.min(x0,x1),top,Math.abs(x1-x0),bot-top); ctx.restore(); } }
    }, afterDraw:function(c){
      var x=c.scales.x, ctx=c.ctx, top=c.chartArea.top, bot=c.chartArea.bottom, muted=css('--muted');
      var w=window_(M), rows=[-1e9,-1e9]; /* the right edge of the last label on each of the two rows */
      var i=0; MS.forEach(function(ms){ var m=M.mm[ms.k]; if(m>M.N||m<w[0]||m>w[1]) return; var px=x.getPixelForValue(m); var done=state.milestones[ms.k].done; var isGoal=ms.k==='goal';
        ctx.save(); ctx.strokeStyle=done?css('--done'):isGoal?css('--goal'):muted; ctx.setLineDash(done?[]:[3,3]); ctx.lineWidth=done?1.5:1; ctx.beginPath(); ctx.moveTo(px,top); ctx.lineTo(px,bot); ctx.stroke();
        /* a label is kept inside the chart: the goal sits at the right edge, and a zoomed window can end on a milestone */
        var label=(done?'✓ ':'')+msShort(ms), left=c.chartArea.left, right=c.chartArea.right;
        ctx.fillStyle=done?css('--done'):isGoal?css('--goal'):muted; ctx.font='11px '+css('--font'); ctx.textAlign='center'; ctx.direction=lang==='ar'?'rtl':'ltr';
        var tw=ctx.measureText(label).width, lx=isGoal?px-4-tw/2:px; lx=Math.min(Math.max(lx,left+tw/2),right-tw/2);
        /* two rows of names; one that would land on another is left out (its line stays), which is what a phone needs */
        var row=i%2; if(lx-tw/2<rows[row]+8) row=1-row;
        if(lx-tw/2>=rows[row]+8){ ctx.fillText(label, lx, top-6-row*13); rows[row]=lx+tw/2; }
        ctx.restore(); i++; });
      if(M.cur>=w[0] && M.cur<=w[1]){ var cx=x.getPixelForValue(M.cur); ctx.save(); ctx.strokeStyle=css('--accent'); ctx.lineWidth=2; ctx.beginPath(); ctx.moveTo(cx,top); ctx.lineTo(cx,bot); ctx.stroke();
        ctx.fillStyle=css('--accent'); ctx.font='600 12px '+css('--font'); ctx.textAlign='center';
        var hw=ctx.measureText(T.here).width/2; ctx.fillText(T.here, Math.min(Math.max(cx,c.chartArea.left+hw),c.chartArea.right-hw), bot-6); ctx.restore(); }
    }};
  }
  function baseOpts(M, yScale, fmt){
    var muted=css('--muted'), grid=css('--line'), w=window_(M), span=w[1]-w[0]+1;
    return {responsive:true, maintainAspectRatio:false, animation:false, interaction:{mode:'index',intersect:false}, layout:{padding:{top:34}},
      plugins:{legend:{display:false}, tooltip:{rtl:lang==='ar', textDirection:lang==='ar'?'rtl':'ltr', callbacks:{title:function(c){ var m=+c[0].label; return T.tooltip(ar(m), ar(M.phaseAt(m)), monthLabel(m), ar(ageAt(m))); }, label:function(c){ return c.parsed.y==null?null:c.dataset.label+': '+fmt(c.parsed.y); }}}},
      /* the axis reads as dates: every month when zoomed in, every January (the year) plus the start when the whole plan is shown */
      scales:{x:{min:w[0], max:w[1], grid:{display:false}, ticks:{color:muted, maxRotation:0, autoSkip:true, autoSkipPadding:12, font:{family:css('--font'),size:11},
        callback:function(v){ var m=Number(this.getLabelForValue(v)); if(!m) return '';
          var a=ageAt(m), cake=isBirthdayMonth(m)&&a!=null ? [monthLabel(m), T.birthday(ar(a))] : null;
          if(span<=18) return cake || monthLabel(m);
          if(span<=36) return cake || ((monthDate(m).getMonth()%3===0 || m===w[0]) ? monthLabel(m) : null);
          /* the start tick keeps its age line only when the first January (which carries the ages) is not right beside it */
          if(m===w[0]) return (a==null || (12-monthDate(m).getMonth())%12<4) ? monthLabel(m) : [monthLabel(m), T.age(ar(a))];
          return monthDate(m).getMonth()===0 ? [yearLabel(m), yearAges(m)] : null; }}}, y:yScale}};
  }
  function line(l,d,c,dash){ return {label:l,data:d,borderColor:c,backgroundColor:c,borderWidth:2,borderDash:dash||[],pointRadius:0,pointHoverRadius:5,tension:.3,spanGaps:false}; }

  function renderCharts(M){
    var labels=[]; for(var i=1;i<=M.N;i++) labels.push(i);
    var muted=css('--muted'), grid=css('--line');
    var h=state.hours; function row(k){ return labels.map(function(m){ return h['p'+M.phaseAt(m)][k]; }); }
    destroy('hours');
    charts.hours=new Chart(document.getElementById('hoursChart'),{type:'line', plugins:[markerPlugin(M)],
      data:{labels:labels, datasets:[line(T.biz,row('biz'),css('--biz')), line(T.brand,row('brand'),css('--brand')), line(T.job,row('job'),css('--job')), line(T.learn,row('learn'),css('--learn'),[2,3])]},
      options:baseOpts(M,{min:0,max:10,grid:{color:grid},ticks:{color:muted,stepSize:1,font:{family:css('--font'),size:11},callback:function(v){return ar(v);}}}, fmtHP)});
  }

  function renderStatus(M){
    document.getElementById('phasePill').innerHTML=T.phaseN(ar(Math.min(M.phase,3)), T.phases[M.phase]);
    document.getElementById('monthPill').textContent=T.monthOfPlan(ar(M.cur), ar(ageOn(new Date())));
    var next=null; for(var i=0;i<MS.length;i++){ if(!state.milestones[MS[i].k].done){ next=MS[i]; break; } }
    document.getElementById('nextPill').textContent = next ? T.next(msShort(next), ar(M.mm[next.k])+' · '+monthLabel(M.mm[next.k])+' · '+T.age(ar(ageAt(M.mm[next.k])))) : T.allDone;
    var yrs=Math.round(M.mm.goal/12*10)/10;
    document.getElementById('growthNote').textContent=T.growth(ar(M.mm.goal), ar(yrs), ar(ageAt(M.mm.goal)));
  }
  function renderMilestones(M){
    var ol=document.getElementById('msList'); ol.innerHTML='';
    var nextIdx=-1; for(var i=0;i<MS.length;i++){ if(!state.milestones[MS[i].k].done){ nextIdx=i; break; } }
    MS.forEach(function(x,i){ var ms=state.milestones[x.k]; var li=document.createElement('li'); li.className=(ms.done?'ok':'')+(i===nextIdx?' cur':'');
      var t=x.k==='goal' ? T.goalMs(ar(state.settings.goalYearlyUsd/1000)) : msTitle(x);
      li.innerHTML='<input type="checkbox" id="ms_'+x.k+'"'+(ms.done?' checked':'')+'><label class="t" for="ms_'+x.k+'">'+t+'</label>'+
        (ms.done?'<input type="date" id="msd_'+x.k+'" value="'+ms.date+'">':'<span class="m">'+T.monthDate(ar(M.mm[x.k]), monthLabel(M.mm[x.k]), ar(ageAt(M.mm[x.k])))+'</span>');
      ol.appendChild(li);
      li.querySelector('input[type=checkbox]').addEventListener('change',function(e){ ms.done=e.target.checked; ms.date=ms.done?(ms.date||today()):''; if(!ms.done){ for(var j=i+1;j<MS.length;j++){ state.milestones[MS[j].k].done=false; state.milestones[MS[j].k].date=''; } } changed(); });
      var d=li.querySelector('input[type=date]'); if(d) d.addEventListener('change',function(e){ ms.date=e.target.value; changed(); });
    });
  }
  function renderSettings(){
    Object.keys(state.settings).forEach(function(k){ var el=document.getElementById('s_'+k); if(el && document.activeElement!==el) el.value=state.settings[k]; });
  }
  /* Six working days a week: one day off. The line under each cell is the hours a day times six. */
  var WORKDAYS=6;
  /* the hours a day every phase adds up to (owner, 2026-12-10: 11, not 12) */
  var TARGET={p1:9.5, p2:9.5, p3:9.5};   // owner, 2026-12-15: 9.5
  function renderHoursTable(M){
    var tb=document.querySelector('#hoursTable tbody'); tb.innerHTML='';
    var names={p1:ar(1)+': '+T.phases[1], p2:ar(2)+': '+T.phases[2], p3:ar(3)+': '+T.phases[3]};
    ['p1','p2','p3'].forEach(function(p,i){ var tr=document.createElement('tr'); if(M.phase===i+1) tr.className='cur';
      var sum=0, pomos=0; var html='<td>'+names[p]+'<button type="button" class="btn tiny" data-series="'+p+'">'+T.seriesBtn+'</button></td>';
      TRACKS.forEach(function(t){ var v=state.hours[p][t[0]]; sum+=v; html+='<td><input type="number" step="0.5" min="0" max="12" id="h_'+p+'_'+t[0]+'" value="'+v+'" aria-label="'+T[t[1]]+'"><small class="pm">'+T.pomoCell(ar(pomosIn(v)))+'</small><small class="pm">'+T.weekCell(ar(v*WORKDAYS))+'</small></td>'; pomos+=pomosIn(v); });
      var tg=TARGET[p], off=Math.abs(sum-tg)>0.01; html+='<td class="sum'+(off?' bad':'')+'">'+ar(Math.round(sum*2)/2)+(off?T.notTwelve(ar(tg)):'')+'<small class="pm">'+T.pomoCell(ar(pomos))+'</small><small class="pm">'+T.weekCell(ar(Math.round(sum*2)/2*WORKDAYS))+'</small></td>';
      tr.innerHTML=html; tb.appendChild(tr);
      TRACKS.forEach(function(t){ tr.querySelector('#h_'+p+'_'+t[0]).addEventListener('change',function(e){ var v=Math.max(0,Math.min(12,Math.round(parseFloat(e.target.value||0)*2)/2)); state.hours[p][t[0]]=v; e.target.value=v; changed(); }); });
    });
    var d=pomoDurations(); document.getElementById('pomoNote').textContent=T.pomoNote(ar(d.work), ar(d.short), ar(d.long), ar(d.rounds));
    Array.prototype.forEach.call(tb.querySelectorAll('[data-series]'),function(b){ b.addEventListener('click',function(){ openSeries(b.getAttribute('data-series')); }); });
  }
  /* ---- in series: a phase's hours as consecutive stretches of dates ----
     Working days between the two dates (weekend out), the hours a day summed,
     and each category gets its share of the days in the table's order. A day
     where one stretch ends and the next begins is shared between them. */
  function dateOf(str){ var p=String(str||'').split('-'); if(p.length<3) return null; var d=new Date(+p[0],+p[1]-1,+p[2]); return isNaN(d)?null:d; }
  function iso(d){ return d.getFullYear()+'-'+('0'+(d.getMonth()+1)).slice(-2)+'-'+('0'+d.getDate()).slice(-2); }
  /* day first ("21 Oct"), as the owner reads dates */
  function fmtD(d){ return new Intl.DateTimeFormat(T.dateLocale,{day:'numeric',month:'short'}).format(d); }
  function fmtDY(d){ return new Intl.DateTimeFormat(T.dateLocale,{day:'numeric',month:'short',year:'numeric'}).format(d); }
  function q(v){ return ar(Math.round(v*4)/4); }
  function seriesHours(p){ var c=state.series[p]; return c.hours || state.hours[p]; }
  function seriesPlan(p){
    var c=state.series[p], a=dateOf(c.from), b=dateOf(c.to); if(!a||!b||b<a) return null;
    var days=[], off=0, wk=c.weekend||[]; for(var d=new Date(a); d<=b; d.setDate(d.getDate()+1)){ if(wk.indexOf(d.getDay())>=0) off++; else days.push(new Date(d)); }
    var h=seriesHours(p), perDay=0; TRACKS.forEach(function(t){ perDay+=(+h[t[0]]||0); });
    var W=days.length; if(!W||!perDay) return {days:days, off:off, W:W, perDay:perDay, blocks:[], total:days.length+off};
    var blocks=[], cur=0;
    TRACKS.forEach(function(t){ var hv=+h[t[0]]||0; if(!hv) return; var span=W*hv/perDay, end=cur+span;
      var si=Math.floor(cur+1e-9), ei=Math.min(W-1, Math.ceil(end-1e-9)-1);
      blocks.push({k:t[0], from:days[si], to:days[ei], days:span, hours:hv*W, pomos:Math.round(pomosIn(perDay)*span), endAt:end}); cur=end; });
    var shared=[]; for(var i=0;i<blocks.length-1;i++){ var e=blocks[i].endAt, f=e-Math.floor(e); if(f>1e-6 && f<1-1e-6 && Math.floor(e)<W){
      shared.push({day:days[Math.floor(e)], a:blocks[i].k, ha:f*perDay, b:blocks[i+1].k, hb:(1-f)*perDay}); } }
    return {days:days, off:off, W:W, perDay:perDay, blocks:blocks, shared:shared, total:days.length+off};
  }
  function seriesHtml(p, S){
    if(!S) return '<p class="sr-sum" data-empty>'+T.noDates+'</p>';
    var html='<p class="sr-sum">'+T.working(ar(S.W), ar(S.total), ar(S.off), ar(S.perDay), ar(Math.round(S.perDay*S.W)))+'</p>';
    if(!S.blocks.length) return html;
    html+='<ul class="sr-blocks">'+S.blocks.map(function(bk){ var same=bk.from.getTime()===bk.to.getTime();
      return '<li><i class="dot" style="background:var(--'+bk.k+')"></i><span><b>'+T[bk.k]+'</b> · <span class="when">'+fmtD(bk.from)+(same?'':T.arrow+fmtD(bk.to))+'</span></span>'+
        '<span class="meta">'+T.block(q(bk.days), ar(Math.round(bk.hours*2)/2), ar(bk.pomos))+'</span></li>'; }).join('')+'</ul>';
    if(S.shared.length) html+='<p class="note">'+S.shared.map(function(x){ return T.shared(fmtD(x.day), q(x.ha), T[x.a], q(x.hb), T[x.b]); }).join(' · ')+'</p>';
    return html;
  }
  function renderSeriesOut(){
    var out=document.getElementById('seriesOut'), html='';
    ['p1','p2','p3'].forEach(function(p,i){ var S=seriesPlan(p); if(!S) return; var c=state.series[p];
      html+='<div class="sr-phase" data-phase="'+p+'"><h3>'+T.seriesOut+' · '+T.phaseN(ar(i+1), T.phases[i+1])+' <span class="muted">'+fmtDY(dateOf(c.from))+T.arrow+fmtDY(dateOf(c.to))+'</span></h3>'+seriesHtml(p,S)+'</div>'; });
    out.innerHTML=html;
  }
  var seriesP='p1', srDialog=document.getElementById('seriesDialog');
  var WEEK=[6,0,1,2,3,4,5]; /* the week as Egypt reads it: Saturday first */
  function renderSeriesDialog(){
    var c=state.series[seriesP], h=seriesHours(seriesP);
    document.getElementById('seriesTitle').textContent=T.seriesTitle(ar(seriesP.slice(1)));
    document.getElementById('sr_from').value=c.from||''; document.getElementById('sr_to').value=c.to||'';
    var wk=document.getElementById('sr_weekend'); wk.innerHTML=WEEK.map(function(d){ var name=new Intl.DateTimeFormat(T.locale,{weekday:'short'}).format(new Date(2026,10,1+d));
      return '<label><input type="checkbox" value="'+d+'"'+((c.weekend||[]).indexOf(d)>=0?' checked':'')+'>'+name+'</label>'; }).join('');
    TRACKS.forEach(function(t){ var el=document.getElementById('sr_'+t[0]); if(document.activeElement!==el) el.value=h[t[0]]; });
    document.getElementById('sr_out').innerHTML=seriesHtml(seriesP, seriesPlan(seriesP));
  }
  function openSeries(p){ seriesP=p; var c=state.series[p];
    if(!c.from){ var a=new Date(); c.from=iso(a); var b=new Date(a); b.setDate(b.getDate()+20); c.to=iso(b); changed(); }
    renderSeriesDialog(); if(typeof srDialog.showModal==='function') srDialog.showModal(); else srDialog.setAttribute('open',''); }
  function seriesChanged(){ var c=state.series[seriesP];
    c.from=document.getElementById('sr_from').value; c.to=document.getElementById('sr_to').value;
    c.weekend=Array.prototype.map.call(document.querySelectorAll('#sr_weekend input:checked'),function(i){ return +i.value; });
    var h={}; TRACKS.forEach(function(t){ var v=Math.max(0,Math.min(24,Math.round(parseFloat(document.getElementById('sr_'+t[0]).value||0)*2)/2)); h[t[0]]=v; });
    c.hours=h; changed(); renderSeriesDialog(); }
  ['sr_from','sr_to','sr_biz','sr_brand','sr_job','sr_learn'].forEach(function(id){ document.getElementById(id).addEventListener('change', seriesChanged); });
  document.getElementById('sr_weekend').addEventListener('change', seriesChanged);
  document.getElementById('sr_useRow').addEventListener('click', function(){ state.series[seriesP].hours=null; changed(); renderSeriesDialog(); });

  // the title and the line under it follow the numbers: this plan's goal, and the long-run target it is a rung of
  function renderGoalLine(){ var g=state.settings, h=document.querySelector('h1[data-t="title"]'), n=document.getElementById('ladderNote');
    var k=Math.round((+g.goalYearlyUsd||0)/1000), big=Math.round((+g.longRunUsd||500000)/1000);
    if(h) h.textContent=T.titleOf(ar(k));
    if(n) n.textContent=big>k ? T.ladder(ar(k),ar(big),ar(+g.longRunAge||34)) : ''; }
  function render(){ applyLang(); renderGoalLine(); renderRange(); var M=model(); renderStatus(M); renderCharts(M); renderMilestones(M); renderSettings(); renderHoursTable(M); renderSeriesOut(); if(srDialog.open) renderSeriesDialog(); setSave(lastSave); }
  document.getElementById('langBtn').addEventListener('click', function(){
    lang = lang === 'ar' ? 'en' : 'ar'; T = L[lang];
    try{ localStorage.setItem('plan-lang', lang); }catch(e){}
    render();
  });

  Object.keys(DEFAULT.settings).forEach(function(k){ var el=document.getElementById('s_'+k); if(!el) return;
    el.addEventListener('change',function(){ var v=el.type==='date'?el.value:parseFloat(el.value); if(el.type!=='date'&&(isNaN(v)||v<0)) v=DEFAULT.settings[k]; if(el.type==='date'&&!v) v=DEFAULT.settings[k]; state.settings[k]=v; changed(); }); });
  Array.prototype.forEach.call(document.querySelectorAll('.btn.reset'),function(b){ b.addEventListener('click',function(){ var ms=clone(state.milestones), lr=[state.settings.longRunUsd,state.settings.longRunAge]; state=clone(DEFAULT); state.milestones=ms; state.settings.longRunUsd=lr[0]; state.settings.longRunAge=lr[1]; changed(); setSave('resetDone'); }); });

  // save messages are kept by key, so a language flip re-says the same thing
  function setSave(key){ lastSave=key; document.getElementById('saveState').textContent=key?T[key]:''; }
  function changed(){ render(); dirty=true; try{ localStorage.setItem('khatet',JSON.stringify(state)); }catch(e){}
    setSave('saving'); clearTimeout(saveTimer); saveTimer=setTimeout(flush,700); }

  /* Saved on the server, behind the same passkey as the rest of /time, so the
     plan reads the same on the phone and the laptop. localStorage is only the
     copy that paints before the server answers. */
  var API='/api/tasks?plan=state';
  function flush(){ if(writing||!dirty) return; writing=true; dirty=false; var body=clone(state);
    fetch(API,{method:'PUT',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify(body)})
      .then(function(r){ if(!r.ok) throw new Error(r.status===401?'auth':'bad'); writing=false; setSave('saved'); if(dirty) flush(); })
      .catch(function(e){ writing=false; dirty=true; setSave(e.message==='auth'?'signIn':'notSaved'); }); }

  /* a plan saved before v2 (four phases) takes the three phases' hours once, and is saved back */
  var upgraded=false;
  function adopt(raw){ var s=merge(DEFAULT, raw);
    /* v3/v4 → v5: the hours become the 9.5-hour ones; milestones, numbers and "in series" are kept */
    if(raw && (raw.v===3 || raw.v===4)){ s.hours=clone(DEFAULT.hours); s.v=DEFAULT.v; upgraded=true; return s; }
    if(!raw || raw.v!==DEFAULT.v){ s.hours=clone(DEFAULT.hours); s.series=clone(DEFAULT.series); s.settings.goalYearlyUsd=DEFAULT.settings.goalYearlyUsd;
    var om=raw && raw.milestones; if(om && om.offer && om.offer.done){ s.milestones.part={done:true,date:om.offer.date||''}; }
    if(raw && raw.settings && raw.v!==2 && raw.v!==3){ s.settings.partMonth=Math.max(1,Math.round(raw.settings.offerMonth||1)); s.settings.offerMonth=DEFAULT.settings.offerMonth; }
    s.v=DEFAULT.v; upgraded=true; } return s; }
  try{ var saved=localStorage.getItem('khatet'); if(saved) state=adopt(JSON.parse(saved)); }catch(e){}
  render();
  window.replan=render; // the page around this one calls it when the theme changes

  fetch(API,{credentials:'same-origin'}).then(function(r){ if(!r.ok) throw new Error(r.status===401?'auth':'bad'); return r.json(); })
    .then(function(d){ if(d.state){ upgraded=false; state=adopt(d.state); try{ localStorage.setItem('khatet',JSON.stringify(state)); }catch(e){} render(); setSave('saved'); if(upgraded){ dirty=true; flush(); } }
      else { dirty=true; flush(); } })
    .catch(function(e){ setSave(e.message==='auth'?'signIn':'local'); });
})();
</script>
</body></html>`;
