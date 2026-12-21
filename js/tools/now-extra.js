/* Now (/now only), split out of js/tools/week.js (audit item 37, 2026-12-21).

   now.html loads this file BEFORE week.js. It only defines window.WeekNow; week.js calls it at the place
   this code used to sit, with X: its helpers (T, esc, prayers, save …) and, through getters and setters,
   the values it changes over time (W, status, SFX, sndOpen). /time never loads this file (about 200 KB
   that never ran there), and week.js runs without it (NOW stays null).

   W / status / SFX / sndOpen are read as X.W, X.status, X.SFX, X.sndOpen.
   Audit fixes (2026-12-21): the next prayer stays on until its iqama; tomorrow's Fajr after Isha; countdowns on real
   dates (DST); money = Floosy's own day number (finance/rules.js dayBudget); the page reloads the week from the server
   when another device saved, and leaves for the sign-in when the session ends; board fields are checked before
   they are drawn; the old flow strip is gone. */
window.WeekNow = function (X) {
  "use strict";
  var T = X.T, I18N_AR = X.I18N_AR, LOCAL = X.LOCAL, todayDow = X.todayDow, uid = X.uid, iso = X.iso, mins = X.mins, ap = X.ap, howLong = X.howLong, CAT = X.CAT, catOf = X.catOf, prayers = X.prayers, before = X.before, anchorRows = X.anchorRows, dayAt = X.dayAt, PREP = X.PREP || 15, gcSync = X.gcSync, loadMeetings = X.loadMeetings, meetings = X.meetings, esc = X.esc, onDay = X.onDay, tpl = X.tpl, bsave = X.bsave, save = X.save, note = X.note, tone = X.tone, sfx = X.sfx, alClick = X.alClick, alertBar = X.alertBar, alChange = X.alChange;

  /* ================= ⏱️ Now (owner, 2026-11-24) =================
     One screen while working: the next prayer, what to do right now and the next 2 hours (from
     Today, with its own changes), money in one tap (adds straight to Floosy, no need to open it)
     with what is left to spend today, a quick client meeting, and sticky notes. */
  var nowHost = document.getElementById("nowCard");
  var FIN = { S: null, rev: "", err: "", RL: null, last: null, busy: false }, CLIENTS = null, noteTimer = null, MEETING = false;
  var NOTE_COLORS = ["#FFE58F", "#FFB3C7", "#B8F2C9", "#B3D4FF", "#FFC78F", "#D9C2FF"];
  /* The board, the folders and the reminders come from the saved document: anything that is not text is checked
     before it goes into the page (a colour is a #hex colour, a number is a number, an id is letters and digits). */
  function col(v, dflt) { return typeof v === "string" && /^#[0-9a-f]{3,8}$/i.test(v) ? v : dflt; }
  function num(v) { v = +v; return isFinite(v) ? v : 0; }
  var PM_MODES = { focus: 1, short: 1, long: 1 };
  /* The sign-in ended (a 401 from the week, Floosy, clients or the archive, or the check below): sign in again and come back */
  var gone = false;
  function signedOut() { if (LOCAL || gone) return; gone = true; location.replace("/admin?next=now"); }
  function finLoad() {
    if (LOCAL || !nowHost) return;
    Promise.all([
      FIN.RL ? Promise.resolve(FIN.RL) : import("/finance/rules.js").then(function (m) { FIN.RL = m; return m; }),
      fetch("/api/ideas?finance=data", { cache: "no-store" }).then(function (r) { if (r.status === 401) { signedOut(); return null; } FIN.rev = r.headers.get("X-Rev") || ""; return r.ok ? r.json() : null; })
    ]).then(function (x) { if (FIN.busy) return; FIN.S = x[1]; FIN.err = x[1] ? "" : T("Floosy has no data yet", "مفيش داتا في فلوسي لسه"); renderNow(); })
      .catch(function () { FIN.err = T("Could not read Floosy", "ما قدرتش أقرا فلوسي"); renderNow(); });
  }
  /* What is left to spend today: Floosy's own number (finance/rules.js dayBudget, a copy of its dailyPlan and the top
     of its page), so the two always agree: essentials and fun money together, bills still to pay set aside, fun money
     spent beyond its jar taken from the day. Kept for the minute: it replays the whole ledger. */
  function money() {
    var S = FIN.S, RL = FIN.RL; if (!S || !RL || !RL.dayBudget || !Array.isArray(S.tx)) return null;
    var key = iso(new Date()) + "|" + Math.floor(Date.now() / 60000) + "|" + S.tx.length;
    if (FIN.mo && FIN.mo.S === S && FIN.mo.key === key) return FIN.mo.v;
    var v = null;
    try {
      var b = RL.dayBudget(S), today = iso(new Date()), rate = function (c) { return (S.rates && S.rates[c] != null) ? S.rates[c] : 1; };
      var income = S.tx.filter(function (x) { return x.type === "income" && x.date === today; }).reduce(function (n, x) { return n + x.amount * (x.rate || rate(x.cur || "AED")); }, 0);
      v = { max: b.allow, spent: b.spent, left: b.left, tomorrow: b.tomorrow, daysLeft: b.daysLeft, income: income };
    } catch (e) { v = null; }
    FIN.mo = { S: S, key: key, v: v };
    return v;
  }
  /* One entry into Floosy, shaped like Floosy's own quick spend (bucket, item, cat, note, the time and zone it was
     logged). It goes into the local copy only once the server took it; a save from another window first (409) is
     taken and the entry sent again once; one tap at a time. */
  function finAdd(type, amount, cur, memo, bucket) {
    var S0 = FIN.S; if (!S0 || FIN.busy) return;
    var rate = function (S, c) { return (S.rates && S.rates[c] != null) ? S.rates[c] : 1; }, tz = "";
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) {}
    var tx = { id: Math.random().toString(36).slice(2, 10), date: iso(new Date()), amount: amount, cur: cur, rate: rate(S0, cur), at: new Date().toISOString(), tz: tz };
    if (type === "expense") {
      var bk = bucket === "reward" ? "reward" : "essentials", cat = bk === "reward" ? T("Fun free money", "الفلوس الحرّة") : T("Essentials", "الأساسيات");
      tx.type = "expense"; tx.bucket = bk; tx.item = null; tx.cat = cat; tx.sub = ""; tx.note = memo || cat;
    } else {
      tx.type = "income"; tx.kind = "side"; tx.cat = memo || T("Side income", "دخل جانبي"); tx.sub = ""; tx.note = memo || ""; tx.done = {}; tx.sad = +S0.sadaqa || 0;
      tx.Efix = (S0.essentials || []).filter(function (e) { return (e.cur || "AED") === cur && !(FIN.RL && FIN.RL.isDynamic(e)); }).reduce(function (n, e) { return n + (+e.amount || 0); }, 0);
    }
    FIN.busy = true; renderNow();
    var put = function (S, retry) {
      var body = {}; Object.keys(S).forEach(function (k) { body[k] = S[k]; }); body.tx = (S.tx || []).concat([tx]);
      return fetch("/api/ideas?finance=data", { method: "PUT", headers: { "Content-Type": "application/json", "If-Match": FIN.rev }, body: JSON.stringify(body) }).then(function (r) {
        if (r.status === 401) { signedOut(); throw new Error("signed out"); }
        if (r.status === 409) return r.json().then(function (d) { FIN.rev = r.headers.get("X-Rev") || FIN.rev; if (d && Array.isArray(d.tx)) FIN.S = d; if (retry && d && Array.isArray(d.tx)) { tx.rate = rate(d, cur); return put(d, false); } throw new Error("conflict"); });
        if (!r.ok) throw new Error("save " + r.status);
        FIN.rev = r.headers.get("X-Rev") || FIN.rev; S.tx = body.tx; FIN.S = S; FIN.last = tx.id;
      });
    };
    put(S0, true).then(function () { FIN.busy = false; note(type === "expense" ? T("Expense added to Floosy ✓", "المصروف اتضاف لفلوسي ✓") : T("Income added to Floosy ✓", "الدخل اتضاف لفلوسي ✓")); renderNow(); })
      .catch(function (e) { FIN.busy = false; if (gone) return; window.alert(T("Not saved in Floosy. Check the connection.", "ما اتحفظش في فلوسي. شوف النت.")); renderNow(); });
  }
  function finUndo() {
    var S = FIN.S, id = FIN.last; if (!S || !id || FIN.busy) return;
    var body = {}; Object.keys(S).forEach(function (k) { body[k] = S[k]; }); body.tx = S.tx.filter(function (x) { return x.id !== id; });
    FIN.busy = true;
    fetch("/api/ideas?finance=data", { method: "PUT", headers: { "Content-Type": "application/json", "If-Match": FIN.rev }, body: JSON.stringify(body) }).then(function (r) {
      if (r.status === 401) { signedOut(); throw new Error("signed out"); }
      if (!r.ok) throw new Error("x"); S.tx = body.tx; FIN.rev = r.headers.get("X-Rev") || FIN.rev; FIN.last = null; FIN.busy = false; note(T("Undone", "اتلغى")); renderNow();
    }).catch(function () { FIN.busy = false; finLoad(); });
  }
  function clientsLoad() {
    if (LOCAL || CLIENTS) return;
    fetch("/api/clients", { cache: "no-store" }).then(function (r) { if (r.status === 401) signedOut(); return r.ok ? r.json() : null; })
      .then(function (d) { CLIENTS = d && Array.isArray(d.clients) ? d.clients.map(function (c) { return { id: c.id, name: c.name }; }) : []; renderNow(); }).catch(function () {});
  }
  /* What is on today, from Today (with today's own changes), prayers and meetings. The blocks tied to a prayer get
     today's times here (anchorRows), not from the week card's last drawing; a block the prayer leaves no room for,
     and one marked missed (✗), are left out; one ticked done is kept, dimmed (done: true). */
  function nowItems(day) {
    var d = day || dayAt(0), dow = d.getDay(), key = iso(d), o = X.W.dates && X.W.dates[key];
    var rows = o ? o.myday.concat(o.work) : X.W.myday.filter(function (x) { return onDay(x, dow); }).concat(X.W.days[tpl(dow)] || []);
    if (before(key)) rows = [];   // before the plan starts: only prayers and meetings
    rows = anchorRows ? anchorRows(rows, dow, key) : rows;
    var done = (o && o.done) || {}, miss = (o && o.miss) || {};
    var list = rows.filter(function (x) { return x.from && x.to && !x._z && !miss[x.id]; }).map(function (x) { return { from: mins(x.from), to: mins(x.to), title: x.text || T(x.en, x.ar), cat: catOf(x), items: x.items, id: x.id, done: !!done[x.id] }; });
    prayers(dow, key).forEach(function (p) { if (miss["pray:" + p.k]) return; list.push({ from: p.from, to: p.to, title: "🕌 " + T(p.en, p.ar) + " · " + T("iqama ", "الإقامة ") + ap(p.iq), cat: "deen", pray: p, done: !!done["pray:" + p.k] }); });
    if (!day) meetings(dow).forEach(function (m) { list.push({ from: m.from, to: m.to, title: (m.kind === "prep" ? "📝 " : "🤝 ") + T(m.en, m.ar), cat: catOf(m) }); });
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
  /* Reminders: "remind me in X". Kept with the week, checked every second; the page takes the week from the server
     again when another device saved it (reload, every minute and when the tab comes back), so a reminder set on the
     phone rings here too. One that rang more than a day ago and was never closed is dropped. */
  function rems() {
    if (!Array.isArray(X.W.reminders)) X.W.reminders = [];
    var cut = Date.now() - 864e5, n = X.W.reminders.length;
    X.W.reminders = X.W.reminders.filter(function (r) { return r && typeof r === "object" && isFinite(+r.at) && +r.at > cut; });
    if (X.W.reminders.length !== n) setTimeout(bsave, 0);
    return X.W.reminders;
  }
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
        return '<li class="' + (due ? "is-due" : "") + '"><span>' + esc(r.text || T("Reminder", "تذكير")) + '</span><b data-rem-left="' + num(r.at) + '">' + (due ? "⏰" : leftTxt(r.at - Date.now())) + "</b><small>" + esc(ap(d.getHours() * 60 + d.getMinutes())) + '</small><button type="button" class="nt__x" data-rem-del="' + esc(r.id) + '" aria-label="' + esc(T("Delete", "امسح")) + '">✕</button></li>';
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
    if (!X.W) return;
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
        if (dn) X.W.reminders = rems().filter(function (x) { return x.id !== r.id; });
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
    fetch(ARC_API + "list", { cache: "no-store" }).then(function (r) { if (r.status === 401) signedOut(); return r.ok ? r.json() : Promise.reject(r.status); })
      .then(function (d) { ARC.folders = d.folders; ARC.files = d.files; ARC.err = ""; renderNow(); arcModalDraw(); })
      .catch(function () { ARC.err = LOCAL ? T("The archive works on the live site.", "الأرشيف شغال على الموقع نفسه.") : T("Could not load the archive.", "ما قدرتش أحمّل الأرشيف."); ARC.folders = ARC.folders || []; renderNow(); });
  }
  function arcCall(method, what, body) {
    return fetch(ARC_API + what, { method: method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { if (r.status === 401) signedOut(); return r.json().then(function (d) { if (!r.ok) throw new Error(d.error || r.status); return d; }); });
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
  function folderSvg(c) { return '<span class="af3" style="--fc:' + col(c, "#F9B233") + '"><i class="af3__back"></i><i class="af3__paper"></i><i class="af3__paper af3__paper--2"></i><i class="af3__front"></i></span>'; }
  function arcHtml() {
    if (ARC.folders == null) { ARC.folders = []; setTimeout(arcLoad, 0); }
    var F = ARC.folders || [];
    return '<section class="nw nw--arc"><div class="nw__k">🗄️ ' + esc(T("Archive", "الأرشيف")) + '<span class="fl__ctl"><button type="button" class="btn btn--ghost btn--sm" data-arc-new>＋ ' + esc(T("Folder", "فولدر")) + "</button></span></div>" +
      (ARC.err ? '<p class="muted nw__hint">' + esc(ARC.err) + "</p>" : "") +
      '<div class="arc__grid">' + F.map(function (f) {
        return '<button type="button" class="arc__f" data-arc-open="' + num(f.id) + '" data-arc-drop="' + num(f.id) + '" title="' + esc(T("Open · drop files here to upload", "افتح · ارمي ملفات هنا ترفعها")) + '">' + folderSvg(f.color) +
          "<b>" + esc(f.name) + "</b><small>" + num(f.count) + " · " + fmtSize(f.size) + "</small></button>";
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
  var arcFrom = null, arcFromId = 0;
  function arcModalDraw() {
    var M = document.getElementById("arcModal");
    var f = ARC.open && (ARC.folders || []).filter(function (x) { return x.id === ARC.open; })[0];
    if (!f) { if (M) { M.remove(); backTo(arcFrom, arcFromId ? '[data-arc-open="' + arcFromId + '"]' : null); arcFrom = null; arcFromId = 0; } return; }
    var fresh = !M, ak = M && M.contains(document.activeElement) ? (function (a) { for (var i = 0; i < a.attributes.length; i++) if (/^data-arc/.test(a.attributes[i].name)) return "[" + a.attributes[i].name + (a.attributes[i].value ? '="' + a.attributes[i].value + '"' : "") + "]"; return null; })(document.activeElement) : null;
    if (!M) {
      M = document.createElement("div"); M.id = "arcModal"; M.className = "arcm"; M.setAttribute("role", "dialog"); M.setAttribute("aria-modal", "true"); M.setAttribute("aria-labelledby", "arcmH"); document.body.appendChild(M);
      M.addEventListener("click", arcModalClick); M.addEventListener("change", arcModalChange);
      M.addEventListener("keydown", function (e) { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); ARC.open = null; arcModalDraw(); } else trapTab(e, M); });
      M.addEventListener("dragover", function (e) { e.preventDefault(); M.classList.add("is-drop"); });
      M.addEventListener("dragleave", function (e) { if (e.target === M) M.classList.remove("is-drop"); });
      M.addEventListener("drop", function (e) { e.preventDefault(); M.classList.remove("is-drop"); arcUpload(ARC.open, e.dataTransfer.files); });
    }
    var files = ARC.files.filter(function (x) { return x.folder_id === f.id; });
    M.innerHTML = '<div class="arcm__box" style="--fc:' + col(f.color, "#F9B233") + '"><div class="arcm__head">' + folderSvg(f.color) + '<h3 id="arcmH">' + esc(f.name) + "</h3><small>" + files.length + " · " + fmtSize(f.size) + "</small>" +
      '<span class="arcm__acts"><span class="arcm__colors">' + ARC_COLORS.map(function (c) { return '<button type="button" class="bt__c' + (c === f.color ? " is-on" : "") + '" style="--c:' + c + '" data-arc-color="' + c + '"></button>'; }).join("") + "</span>" +
      '<button type="button" class="btn btn--ghost btn--sm" data-arc-rename>✏️ ' + esc(T("Rename", "غيّر الاسم")) + '</button><button type="button" class="btn btn--ghost btn--sm" data-arc-delfolder>🗑 ' + esc(T("Delete folder", "امسح الفولدر")) + '</button><button type="button" class="btn btn--ghost btn--sm" data-arc-close aria-label="' + esc(T("Close", "اقفل")) + '">✕</button></span></div>' +
      '<label class="arcm__drop"><input type="file" multiple hidden data-arc-files>⬆️ ' + esc(T("Upload files (or drop them here) · up to 25 MB each", "ارفع ملفات (أو ارميها هنا) · لحد 25 ميجا للملف")) + "</label>" +
      (ARC.busy ? '<p class="arc__busy">⏳ ' + esc(ARC.busy) + "</p>" : "") +
      '<ul class="arcm__list">' + (files.length ? files.map(function (x) {
        return '<li data-arc-file="' + num(x.id) + '"><span class="arcm__ico">' + fileIco(x.type, x.name) + '</span><button type="button" class="arcm__name" data-arc-view title="' + esc(T("Open", "افتح")) + '">' + esc(x.name) + "</button><small>" + fmtSize(x.size) + " · " + esc(new Date(x.created_at).toLocaleDateString()) + "</small>" +
          '<select data-arc-move aria-label="' + esc(T("Move to", "انقل لـ")) + '"><option value="">' + esc(T("Move…", "انقل…")) + "</option>" + ARC.folders.filter(function (o) { return o.id !== f.id; }).map(function (o) { return '<option value="' + num(o.id) + '">' + esc(o.name) + "</option>"; }).join("") + "</select>" +
          '<button type="button" class="btn btn--ghost btn--sm" data-arc-dl title="' + esc(T("Download", "نزّل")) + '">⬇️</button><button type="button" class="btn btn--ghost btn--sm" data-arc-fren title="' + esc(T("Rename", "غيّر الاسم")) + '">✏️</button><button type="button" class="btn btn--ghost btn--sm" data-arc-fdel title="' + esc(T("Delete", "امسح")) + '">🗑</button></li>';
      }).join("") : '<li class="muted">' + esc(T("Empty folder.", "الفولدر فاضي.")) + "</li>") + "</ul></div>";
    // the focus goes into the window when it opens, and stays on the same button when it draws again
    var fb = (ak && M.querySelector(ak)) || (fresh || !M.contains(document.activeElement) ? M.querySelector("[data-arc-close]") : null);
    if (fb && fb !== document.activeElement) try { fb.focus({ preventScroll: true }); } catch (e) {}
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
  var ckBigEl = null, ckFrom = null;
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
    ckFrom = document.activeElement;
    ckBigEl = document.createElement("div"); ckBigEl.className = "ckbig"; ckBigEl.setAttribute("role", "dialog"); ckBigEl.setAttribute("aria-modal", "true"); ckBigEl.setAttribute("aria-label", T("World clocks", "ساعات العالم"));
    document.body.appendChild(ckBigEl); ckBigDraw();
    ckBigEl.addEventListener("click", function (e) {
      var b; if ((b = e.target.closest("[data-ck-step]"))) return ckStep(+b.getAttribute("data-ck-step"));
      if (e.target.closest("[data-ck-now]")) { CKOFF = 0; return clockTick(); }
      if (e.target === ckBigEl || e.target.closest("[data-ck-close]")) ckBigClose();
    });
    ckBigEl.addEventListener("keydown", function (e) { trapTab(e, ckBigEl); });
    var x = ckBigEl.querySelector("[data-ck-close]"); if (x) x.focus();
  }
  function ckBigClose() { if (ckBigEl) { ckBigEl.remove(); ckBigEl = null; backTo(ckFrom, "[data-ck-big]"); ckFrom = null; } }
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
  /* Times on the clock: minutes of a day → the real moment (new Date(y, m, d, 0, min) follows a DST change), and
     a count down to it from now, in seconds (never minutes subtracted on the wall clock). */
  function atMin(day, min) { return new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, min); }
  function cdTxt(ms) { var s0 = Math.max(0, Math.round(ms / 1000)), h = Math.floor(s0 / 3600), mm = Math.floor(s0 % 3600 / 60), ss = s0 % 60; return (h ? h + ":" : "") + ("0" + mm).slice(-2) + ":" + ("0" + ss).slice(-2); }
  function inTxt(min) { return min >= 60 ? T(Math.floor(min / 60) + " h" + (min % 60 ? " " + min % 60 + " min" : ""), Math.floor(min / 60) + " س" + (min % 60 ? " " + min % 60 + " د" : "")) : T(min + " min", min + " دقيقة"); }
  /* Where the prayers stand now (audit 2026-12-21): before a prayer's adhan, the count down to it; from the adhan to
     the time to leave, that prayer stays on ("Dhuhr: iqama in 8 min · leave at 12:35"), not the next one; in its
     window, go to the masjid; after Isha, tomorrow's Fajr and its count down. */
  function prayState(now) {
    var today = dayAt(0), m = now.getHours() * 60 + now.getMinutes(), P = prayers(today.getDay(), iso(today));
    var p = P.filter(function (x) { return m < x.to; })[0] || null, st = { P: P, m: m, pending: p };
    if (!p) {
      var tm = dayAt(1), F = prayers(tm.getDay(), iso(tm))[0];
      st.kind = "tomorrow"; st.p = F; st.target = atMin(tm, F.at).getTime(); return st;
    }
    st.p = p;
    if (m >= p.from) { st.kind = "in"; return st; }
    if (m >= p.at) { st.kind = "wait"; st.target = atMin(today, Math.max(p.iq, m)).getTime(); st.leave = atMin(today, p.from).getTime(); return st; }
    st.kind = "before"; st.target = atMin(today, p.at).getTime(); return st;
  }
  /* The values typed in the cards' forms (meeting, reminder, money, a clock to add) are kept across redraws: the page
     draws again every minute, and a half-filled form must not be wiped. */
  var FORMS = {};
  function formKey(f) { return f.hasAttribute("data-money") ? "money" : f.hasAttribute("data-meetnow") ? "meet" : f.hasAttribute("data-rem") ? "rem" : ""; }
  function formsKeep() {
    [].forEach.call(nowHost.querySelectorAll("form[data-money], form[data-meetnow], form[data-rem]"), function (f) {
      var k = formKey(f); [].forEach.call(f.elements, function (el) { if (el.name && !/^(submit|button)$/.test(el.type)) FORMS[k + "|" + el.name] = el.value; });
    });
    var ck = nowHost.querySelector("[data-ck-add]"); if (ck) FORMS["ck|add"] = ck.value;
  }
  function formsBack() {
    [].forEach.call(nowHost.querySelectorAll("form[data-money], form[data-meetnow], form[data-rem]"), function (f) {
      var k = formKey(f); [].forEach.call(f.elements, function (el) { var v = FORMS[k + "|" + el.name]; if (el.name && v != null && !/^(submit|button)$/.test(el.type)) el.value = v; });
    });
    var ck = nowHost.querySelector("[data-ck-add]"); if (ck && FORMS["ck|add"] != null) ck.value = FORMS["ck|add"];
  }
  function formForget(k, names) { (names || Object.keys(FORMS).filter(function (x) { return x.indexOf(k + "|") === 0; }).map(function (x) { return x.slice(k.length + 1); })).forEach(function (n) { delete FORMS[k + "|" + n]; }); }
  // the Notion button opens the address saved with the week (W.links.notion, set from the 🔊 panel); none set: no button
  function notionUrl() { var u = X.W && X.W.links && X.W.links.notion; return typeof u === "string" && /^https:\/\/[^\s"'<>]+$/.test(u) ? u : ""; }
  function renderNow() {
    if (!nowHost || !X.W) return;
    if (nbDrag || tabDrag || nowHost.querySelector(".nt__text:focus") || nowHost.querySelector(".nw__form input:focus, .nw__form select:focus, .nw__form textarea:focus") || nowHost.querySelector("[contenteditable='true']")) return;   // not under a drag or the typing
    formsKeep();
    var now = new Date(), m = now.getHours() * 60 + now.getMinutes(), today = dayAt(0);
    var PS = prayState(now), P = PS.P, pp = PS.p;
    var items = nowItems(), cur = items.filter(function (x) { return m >= x.from && m < x.to; });
    var mainNow = cur.filter(function (x) { return !x.pray && !x.done; })[0] || cur.filter(function (x) { return !x.done; })[0] || cur[0];
    var leftOf = function (x) { return Math.max(0, Math.round((atMin(today, x.to) - now) / 60000)); };
    // 1) prayer
    var lastP = P.filter(function (p) { return p.at <= m; }).pop();
    var phase = !lastP ? "night" : lastP.k === "fajr" ? (m - lastP.at < 80 ? "dawn" : "day") : lastP.k === "dhuhr" ? "day" : lastP.k === "asr" ? "gold" : lastP.k === "maghrib" ? "dusk" : "night";
    var cdSpan = function (t) { return ' <span class="nw__cd" dir="ltr" data-cd="' + t + '">' + cdTxt(t - now.getTime()) + "</span>"; };
    var prayMain = PS.kind === "in" ? '<div class="nw__big">' + esc(T(pp.en + " now: go to the masjid", pp.ar + " دلوقتي: روح المسجد")) + '</div><div class="nw__sub">' + esc(T("iqama ", "الإقامة ") + ap(pp.iq)) + "</div>"
      : PS.kind === "wait" ? '<div class="nw__big">' + esc(T(pp.en + ": iqama in", pp.ar + ": الإقامة بعد")) + cdSpan(PS.target) + "</div>" +
        '<div class="nw__sub">' + esc(T("adhan ", "الأذان ") + ap(pp.at) + " · " + T("iqama ", "الإقامة ") + ap(pp.iq) + " · " + T("leave at ", "اتحرك ") + ap(pp.from)) + "</div>"
      : PS.kind === "before" ? '<div class="nw__big">' + esc(T(pp.en, pp.ar)) + cdSpan(PS.target) + "</div>" +
        '<div class="nw__sub">' + esc(T("adhan ", "الأذان ") + ap(pp.at) + " · " + T("iqama ", "الإقامة ") + ap(pp.iq) + " · " + T("leave at ", "اتحرك ") + ap(pp.from)) + "</div>"
      : '<div class="nw__big">' + esc(T("Isha is done. Fajr tomorrow", "خلصت العشا. الفجر بكرة")) + cdSpan(PS.target) + "</div>" +
        '<div class="nw__sub">' + esc(T("adhan ", "الأذان ") + ap(pp.at) + " · " + T("iqama ", "الإقامة ") + ap(pp.iq) + " · " + T("leave at ", "اتحرك ") + ap(pp.from)) + "</div>";
    var prayHtml = '<section class="nw nw--pray"><div class="nw__k">🕌 ' + esc(T("Prayer", "الصلاة")) + '</div><div class="nw__scene">' + masjidArt(phase) + "</div>" + prayMain +
      '<div class="nw__times">' + P.map(function (p) { return '<span class="' + (p === PS.pending ? "is-next" : m >= p.to ? "is-past" : "") + '"><b>' + esc(T(p.en, p.ar)) + "</b> " + esc(ap(p.at)) + "</span>"; }).join("") + "</div></section>";
    // 2) now: the block you are in; between blocks, what comes next and when
    var nx = items.filter(function (x) { return x.from > m && !x.done; })[0];
    // the Done / Prayed tick of the block you are in (the same tick as the Now bar on /time: W.dates[today].done)
    var doneId = mainNow ? (mainNow.pray ? "pray:" + mainNow.pray.k : mainNow.id) : "";
    var doneBtn = doneId ? '<button type="button" class="btn btn--sm nw__done' + (mainNow.done ? " is-on" : "") + '" data-now-done="' + esc(doneId) + '" aria-pressed="' + !!mainNow.done + '">' +
      esc(mainNow.done ? T("↺ Not done yet", "↺ لسه ما خلصش") : mainNow.pray ? T("○ Prayed", "○ صليت") : T("○ Done", "○ خلصت")) + "</button>" : "";
    var doHtml = '<section class="nw nw--do"><div class="nw__k">▶️ ' + esc(T("Now", "دلوقتي")) + "</div>" +
      (mainNow ? '<div class="nw__big' + (mainNow.done ? " is-done" : "") + '" style="--cat:' + col((CAT[mainNow.cat] || CAT.product).c, "#7F94C2") + '"><i class="nw__dot"></i>' + (mainNow.done ? "✓ " : "") + esc(mainNow.title) + "</div>" +
        '<div class="nw__bar"><i data-now-bar style="width:' + Math.round((m - mainNow.from) / Math.max(1, mainNow.to - mainNow.from) * 100) + '%"></i></div>' +
        '<div class="nw__row"><div class="nw__sub">' + esc(ap(mainNow.from) + " → " + ap(mainNow.to) + " · " + T(leftOf(mainNow) + " min left", "فاضل " + leftOf(mainNow) + " دقيقة")) + "</div>" + doneBtn + "</div>" +
        (Array.isArray(mainNow.items) && mainNow.items.length ? '<ul class="nw__items">' + mainNow.items.map(function (y) { return "<li>" + esc(T(y.en, y.ar)) + (y.est ? " <em>" + esc(howLong(0, +y.est || 0)) + "</em>" : "") + "</li>"; }).join("") + "</ul>" : "")
        : nx ? '<div class="nw__big">' + esc(T("Next: ", "اللي جاي: ") + nx.title) + '</div><div class="nw__sub">' + esc(ap(nx.from) + " · " + T("in ", "بعد ") + inTxt(Math.max(0, Math.round((atMin(today, nx.from) - now) / 60000)))) + "</div>"
        : '<div class="nw__big">' + esc(T("Nothing planned right now", "مفيش حاجة متخططة دلوقتي")) + "</div>") + "</section>";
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
          '<button class="btn btn--primary btn--sm" type="submit"' + (FIN.busy ? " disabled aria-busy=\"true\"" : "") + ">" + esc(FIN.busy ? T("Saving…", "بحفظ…") : FIN.mt === "income" ? T("Add income", "ضيف دخل") : T("Add expense", "ضيف مصروف")) + "</button>" +
          (FIN.last ? '<button type="button" class="btn btn--ghost btn--sm" data-fin-undo' + (FIN.busy ? " disabled" : "") + ">↶ " + esc(T("Undo", "تراجع")) + "</button>" : "") + "</form>") + "</section>";
    // 4) quick meeting
    var meetHtml = '<section class="nw nw--meet"><div class="nw__k">🤝 ' + esc(T("Quick meeting", "ميعاد سريع")) + "</div>" +
      (LOCAL ? '<p class="muted">' + esc(T("Meetings are added on the live site.", "المواعيد بتتضاف على الموقع نفسه.")) + "</p>" :
        '<form class="nw__form" data-meetnow><select name="client" required><option value="">' + esc(CLIENTS ? T("Client…", "العميل…") : T("Loading clients…", "بحمّل العملاء…")) + "</option>" + (CLIENTS || []).map(function (c) { return '<option value="' + num(c.id) + '">' + esc(c.name) + "</option>"; }).join("") + "</select>" +
        '<input name="date" type="date" value="' + iso(new Date()) + '" required><input name="time" type="time" required><select name="dur"><option value="30">30 min</option><option value="45">45 min</option><option value="60" selected>1 h</option><option value="90">1 h 30</option></select>' +
        '<input name="topic" type="text" maxlength="120" placeholder="' + esc(T("Topic (optional)", "الموضوع (اختياري)")) + '"><button class="btn btn--primary btn--sm" type="submit"' + (MEETING ? " disabled aria-busy=\"true\"" : "") + ">" + esc(MEETING ? T("Adding…", "بضيف…") : T("Add meeting", "ضيف الميعاد")) + "</button></form>" +
        '<p class="muted nw__hint">' + esc(T("It goes to that client's page, into Today/Tomorrow with " + PREP + " min of prep, and to Google Calendar.", "بيروح لصفحة العميل، وللنهارده/بكرة ومعاه " + PREP + " دقيقة تحضير، ولجوجل كالندر.")) + "</p>") + "</section>";
    // 5) the board (whiteboard: notes, text, pen, shapes, eraser, Pomodoro timers); the day's cards sit on it
    // 5) Today: a plain timeline from the block you are in; at night (nothing left today) tomorrow's Fajr and first block
    var calHtml = items.some(function (x) { return x.to > m; }) ? calDay(items, m) : calNight();
    var fl = nowHost.querySelector(".cl"), keepScroll = fl ? fl.scrollTop : null;
    // a phone (audit 2026-12-21): the cards stack in a normal scrolling column, Now first; nothing is dragged and
    // no position from the phone goes into the shared board layout. A bigger screen: the cards sit on the board.
    var STACK = isStack(); document.body.classList.toggle("now-stack", STACK);
    var WG = boardWidgets(), wcard = function (k, html) { var g = WG[k]; if (!g || g.hidden) return ""; return '<div class="bw bw--' + k + (g.locked && !STACK ? " is-locked" : "") + '" data-w="' + k + '"' + (STACK ? "" : ' style="left:' + num(g.x) + "px;top:" + num(g.y) + "px;width:" + (num(g.w) || 340) + "px;z-index:" + num(g.z) + '"') + ">" + html +
      '<button type="button" class="bw__hide" data-whide="' + k + '" title="' + esc(T("Hide this card (bring it back from ⋯ → Cards)", "اخفي الكارت (ترجّعه من ⋯ ← الكروت)")) + '" aria-label="' + esc(T("Hide this card", "اخفي الكارت")) + '">✕</button>' +
      (STACK ? "" : '<button type="button" class="bw__lock" data-wlock="' + k + '" title="' + esc(g.locked ? T("Locked: tap to unlock", "مقفول: دوس تفتحه") : T("Lock in place", "اقفله مكانه")) + '" aria-label="' + esc(g.locked ? T("Unlock this card", "افتح الكارت") : T("Lock this card in place", "اقفل الكارت مكانه")) + '" aria-pressed="' + !!g.locked + '">' + (g.locked ? "🔒" : "🔓") + "</button>") + "</div>"; };
    var hiddenW = Object.keys(WG).filter(function (k) { return WDEF[k] && WG[k].hidden; }), WNAMES = { pray: T("🕌 Prayer", "🕌 الصلاة"), rem: T("⏰ Remind me", "⏰ فكّرني"), arc: T("🗄️ Archive", "🗄️ الأرشيف"), do: T("▶️ Now", "▶️ دلوقتي"), cal: T("📅 Today", "📅 النهارده"), money: T("💰 Money", "💰 الفلوس"), meet: T("🤝 Meeting", "🤝 ميعاد"), clock: T("🕰️ World clock", "🕰️ ساعة العالم") };
    // the header, like /time's: the title, Time, and one ⋯ menu with everything else
    var nu = notionUrl(), light = document.documentElement.getAttribute("data-theme") === "light";
    var mi = function (attrs, ico, txt, extra) { return '<button type="button" role="menuitem" class="nw-more__item" ' + attrs + '><span aria-hidden="true">' + ico + "</span><span>" + esc(txt) + "</span>" + (extra || "") + "</button>"; };
    var menu = '<div class="nw-more__menu" id="nwMoreMenu" role="menu" aria-label="' + esc(T("Menu", "القايمة")) + '"' + (moreOpen ? "" : " hidden") + ">" +
      '<a role="menuitem" class="nw-more__item" href="/admin"><span aria-hidden="true">🏠</span><span>' + esc(T("Home", "الرئيسية")) + "</span></a>" +
      (isMainTab() ? mi('data-wcards aria-expanded="' + cardsOpen + '"', "🧩", T("Cards", "الكروت") + (hiddenW.length ? " (" + hiddenW.length + ")" : ""), "<em>" + (cardsOpen ? "▴" : "▾") + "</em>") +
        (cardsOpen ? '<div class="nw-more__sub">' + (hiddenW.length ? hiddenW.map(function (k) { return mi('data-wshow="' + k + '"', "＋", WNAMES[k] || k); }).join("") : '<em class="nw-more__note">' + esc(T("All cards are showing.", "كل الكروت ظاهرة.")) + "</em>") + "</div>" : "") : "") +
      (nu ? '<a role="menuitem" class="nw-more__item nw__notion" href="' + esc(nu) + '" target="_blank" rel="noopener noreferrer"><span aria-hidden="true">📓</span><span>Notion ↗</span></a>' : "") +
      '<hr class="nw-more__sep">' +
      mi("data-theme-tg", light ? "☀️" : "🌙", light ? T("Theme: light", "الثيم: فاتح") : T("Theme: dark", "الثيم: غامق")) +
      mi('data-snd aria-expanded="' + !!X.sndOpen + '"', X.SFX ? "🔊" : "🔇", T("Sound and adhan…", "الصوت والأذان…")) +
      mi("data-lang", "🌐", I18N_AR() ? "English" : "عربي") +
      '<hr class="nw-more__sep">' +
      mi('data-b-export="png"', "🖼️", T("Save page as PNG", "احفظ الصفحة صورة PNG")) +
      mi('data-b-export="pdf"', "📄", T("Save page as PDF", "احفظ الصفحة PDF")) +
      mi("data-bclear", "🧹", T("Clear page", "امسح الصفحة")) +
      mi("data-block", "🔒", T("Lock / unlock selected", "اقفل / افتح المختار"), "<kbd>L</kbd>") +
      mi("data-b-arrange", "✨", T("Auto arrange", "رتّب")) +
      mi("data-keys", "⌨️", T("Keys", "الاختصارات")) + "</div>";
    var head = '<h2>⏱️ ' + esc(T("Now", "دلوقتي")) + ' <small class="muted" data-now-clock>' + esc(ap(m)) + '</small></h2><span class="nwp__nav"><a class="btn btn--ghost btn--sm" href="/time">⏱ ' + esc(T("Time", "الوقت")) + "</a>" +
      '<span class="nw-more"><button type="button" class="btn btn--ghost btn--sm nw-more__btn" data-more-btn aria-haspopup="menu" aria-expanded="' + moreOpen + '" aria-controls="nwMoreMenu" aria-label="' + esc(T("Menu", "القايمة")) + '" title="' + esc(T("Menu", "القايمة")) + '">⋯</button>' + menu + "</span></span>" +
      (X.sndOpen ? '<div class="sndp nw__form" role="group" aria-label="' + esc(T("Sound and adhan", "الصوت والأذان")) + '"><div class="sndp__top"><label class="al-on"><input type="checkbox" data-sfx-on' + (X.SFX ? " checked" : "") + "> 🔊 " + esc(T("Sound effects (clicks, coins, notes)", "مؤثرات صوتية (كليك، فلوس، نوتس)")) + '</label><button type="button" class="btn btn--ghost btn--sm sndp__x" data-snd aria-label="' + esc(T("Close", "اقفل")) + '">✕</button></div>' + alertBar() +
        '<button type="button" class="btn btn--ghost btn--sm" data-notion-set>📓 ' + esc(nu ? T("Change the Notion link", "غيّر لينك نوشن") : T("Add a Notion link", "ضيف لينك نوشن")) + "</button></div>" : "");
    // the cards in reading order, Now first (Tab reaches them right after the header)
    var cards = isMainTab() ? wcard("do", doHtml) + wcard("pray", prayHtml) + wcard("cal", calHtml) + wcard("rem", remHtml()) + wcard("money", moneyHtml) + wcard("meet", meetHtml) + wcard("clock", clockHtml()) + wcard("arc", arcHtml()) : "";
    var fk = focusKey();
    nowHost.innerHTML = boardHtml("full", STACK ? "" : cards, head, STACK && isMainTab() ? cards : "");
    formsBack();
    focusBack(fk);
    setTimeout(selBar, 0); setTimeout(unOverlap, 0);
    // the first drawing on this device (no view kept for this page yet), or the screen changed size class: fit to the width
    if (!nbFirst) { nbFirst = true; if (nbFresh || !(NBS[board().id] && NBS[board().id].z > 0)) setTimeout(nbFitWidth, 60); nbFresh = false; }
    return calSetup(keepScroll);
  }
  /* After a redraw, the button that had the keyboard focus gets it back (the page draws again every minute and after
     every tap; without this, keyboard users would land back at the top). */
  function focusKey() {
    var a = document.activeElement; if (!a || !nowHost.contains(a) || a === nowHost) return null;
    if (a.matches("[data-nb]")) return "[data-nb]";
    for (var i = 0; i < a.attributes.length; i++) { var n = a.attributes[i].name; if (/^data-/.test(n) && n !== "data-sound") return "[" + n + (a.attributes[i].value ? '="' + a.attributes[i].value.replace(/["\\]/g, "") + '"' : "") + "]"; }
    return null;
  }
  function focusBack(k) {
    if (!k) return; var el = nowHost.querySelector(k);
    if (!el && moreOpen) el = nowHost.querySelector("#nwMoreMenu [data-wcards]") || moreItems()[0];   // a card shown from the list: back to Cards
    if (el && el !== document.activeElement && el.offsetParent !== null) try { el.focus({ preventScroll: true }); } catch (e) {}
  }
  // a phone-sized screen: the stacked column (pointer or not, a window this narrow cannot hold the board of cards)
  var STACK_MQ = window.matchMedia ? matchMedia("(max-width: 700px)") : null;
  function isStack() { return !!(STACK_MQ && STACK_MQ.matches); }
  if (STACK_MQ) { var onMq = function () { nbFirst = false; nbFresh = true; renderNow(); }; if (STACK_MQ.addEventListener) STACK_MQ.addEventListener("change", onMq); else if (STACK_MQ.addListener) STACK_MQ.addListener(onMq); }
  var moreOpen = false, nbFirst = false, nbFresh = false;
  function moreEl() { return nowHost.querySelector("#nwMoreMenu"); }
  function moreItems() { var M = moreEl(); return M ? [].slice.call(M.querySelectorAll(".nw-more__item")) : []; }
  function moreSet(open, refocus) {
    moreOpen = !!open; var M = moreEl(), b = nowHost.querySelector("[data-more-btn]"); if (!M || !b) return;
    M.hidden = !moreOpen; b.setAttribute("aria-expanded", String(moreOpen));
    if (moreOpen) { var f = moreItems()[0]; if (f) try { f.focus({ preventScroll: true }); } catch (e) {} }
    else if (refocus) try { b.focus({ preventScroll: true }); } catch (e) {}
  }
  // the language: i18n.js's own switch (a floating pill on other pages) is pressed from the menu; on /now it is not shown
  function langSwap() { var sw = document.getElementById("langSwitch"); if (sw) return sw.click(); if (window.I18N && I18N.set) I18N.set(I18N_AR() ? "en" : "ar"); }
  /* A window over the page (the open folder, the clocks in full screen, the keys): the focus goes in, Tab stays
     inside, Escape closes it, and the focus goes back to where it was. */
  function trapTab(e, box) {
    if (e.key !== "Tab") return;
    var f = [].filter.call(box.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'), function (x) { return !x.disabled && !x.hidden && x.offsetParent !== null; });
    if (!f.length) { e.preventDefault(); return; }
    var first = f[0], last = f[f.length - 1];
    if (e.shiftKey && (document.activeElement === first || !box.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (document.activeElement === last || !box.contains(document.activeElement))) { e.preventDefault(); first.focus(); }
  }
  function backTo(el, sel) { var t = el && el.isConnected ? el : sel ? document.querySelector(sel) : null; if (t) try { t.focus({ preventScroll: true }); } catch (e) {} }
  var keysEl = null, keysFrom = null;
  function keysOpen() {
    if (keysEl) return;
    keysFrom = document.activeElement;
    var K = [["V", T("Select and move", "حدّد وحرّك")], ["N", T("Sticky note", "نوت لازقة")], ["T", T("Text", "كلام")], ["P", T("Pen", "قلم")], ["R", T("Box", "مربع")], ["O", T("Circle", "دايرة")], ["A", T("Arrow", "سهم")], ["E", T("Eraser", "أستيكة")],
      ["L", T("Lock / unlock the selected item", "اقفل / افتح الحاجة المختارة")], ["Delete", T("Delete the selected item", "امسح الحاجة المختارة")], ["Esc", T("Deselect, back to the hand", "شيل التحديد، ورجّع الإيد")],
      ["⌘/Ctrl Z", T("Undo", "تراجع")], ["⌘/Ctrl + wheel", T("Zoom", "زوم")], [T("Double click", "دبل كليك"), T("New note on the board", "نوت جديدة على البورد")],
      ["← → ↑ ↓", T("On World clocks: move the time (15 min / 1 h)", "في ساعات العالم: حرّك الوقت (ربع ساعة / ساعة)")], ["↑ ↓", T("On Today: earlier / later", "في النهارده: قبل / بعد")]];
    keysEl = document.createElement("div"); keysEl.className = "nw-keys"; keysEl.setAttribute("role", "dialog"); keysEl.setAttribute("aria-modal", "true"); keysEl.setAttribute("aria-labelledby", "nwKeysH");
    keysEl.innerHTML = '<div class="nw-keys__box"><button type="button" class="ckbig__x" data-keys-x aria-label="' + esc(T("Close", "اقفل")) + '">✕</button><h3 id="nwKeysH">⌨️ ' + esc(T("Keys", "الاختصارات")) + "</h3>" +
      '<p class="muted">' + esc(T("The letters work when the board has the focus: click an empty spot on it, or Tab to it.", "الحروف بتشتغل لما البورد يكون عليه الفوكس: دوس على مكان فاضي فيه، أو وصله بـ Tab.")) + "</p>" +
      "<dl>" + K.map(function (k) { return "<dt><kbd>" + esc(k[0]) + "</kbd></dt><dd>" + esc(k[1]) + "</dd>"; }).join("") + "</dl></div>";
    document.body.appendChild(keysEl);
    keysEl.addEventListener("click", function (e) { if (e.target === keysEl || e.target.closest("[data-keys-x]")) keysClose(); });
    keysEl.addEventListener("keydown", function (e) { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); keysClose(); } else trapTab(e, keysEl); });
    var x = keysEl.querySelector("[data-keys-x]"); if (x) x.focus();
  }
  function keysClose() { if (!keysEl) return; keysEl.remove(); keysEl = null; backTo(keysFrom, "[data-more-btn]"); keysFrom = null; }
  function calNight() {
    var tm = dayAt(1), its = nowItems(tm), fj = its.filter(function (x) { return x.pray && x.pray.k === "fajr"; })[0], first = its.filter(function (x) { return !x.pray; })[0];
    var row = function (x, ttl) { var c = CAT[x.cat] || CAT.product; return '<li style="--cat:' + col(c.c, "#7F94C2") + '"><b dir="ltr">' + esc(ap(x.from)) + (x.pray ? "" : " – " + esc(ap(x.to))) + "</b><span>" + esc(ttl || x.title) + "</span></li>"; };
    return '<section class="nw nw--cal is-night"><div class="nw__k">📅 ' + esc(T("Today", "النهارده")) + "</div>" +
      '<div class="cln"><p class="cln__done">🌙 ' + esc(T("Nothing left today. Rest well.", "مفيش حاجة تاني النهارده. نام كويس.")) + "</p>" +
      '<h4 class="cln__h">' + esc(T("Tomorrow", "بكرة")) + "</h4>" +
      ((fj || first) ? '<ul class="cln__list">' + (fj ? row(fj, "🕌 " + T(fj.pray.en, fj.pray.ar) + " · " + T("adhan ", "الأذان ") + ap(fj.pray.at) + " · " + T("iqama ", "الإقامة ") + ap(fj.pray.iq)) : "") + (first ? row(first) : "") + "</ul>"
        : '<p class="muted">' + esc(T("No plan for tomorrow yet.", "مفيش خطة لبكرة لسه.")) + "</p>") +
      "</div>" + '<div class="wb__tray" aria-hidden="true"><i style="--mk:#FF6B5B"></i><i style="--mk:#4F7CFF"></i><i style="--mk:#3AA682"></i><b></b></div></section>';
  }
  var NBS = (function () { try { return JSON.parse(localStorage.getItem("now.board") || "null") || {}; } catch (e) { return {}; } })();
  if (NBS.z > 0) NBS = { main: NBS };   // one view before tabs → the Now tab's view
  var NB = NBS.main || {};
  if (!(NB.z > 0)) NB = { x: 0, y: 0, z: 1 };
  var ZMIN = 0.08, ZMAX = 8;
  function nbSave() { try { NBS[X.W && X.W.board && X.W.board.cur || "main"] = NB; localStorage.setItem("now.board", JSON.stringify(NBS)); } catch (e) {} }
  function nbApply() { var pl = nowHost.querySelector(".nb__plane"); if (pl) pl.style.transform = "translate(" + NB.x + "px," + NB.y + "px) scale(" + NB.z + ")"; var f = nowHost.querySelector("[data-nb-fit]"); if (f) f.textContent = Math.round(NB.z * 100) + "%"; }
  // auto arrange: the day's cards back in their three columns, notes/timers/text in a neat grid to
  // the right, drawings kept together under them; then zoom to fit the screen (undo brings it back)
  function bArrange() {
    var B = board(), R = boardRoot(); bSnap();
    var phone = isStack();
    if (isMainTab() && !phone) { var old = R.widgets || {}; R.widgets = JSON.parse(JSON.stringify(WDEF)); R.widgetsV = 3; Object.keys(old).forEach(function (k) { if (old[k] && old[k].locked) R.widgets[k] = old[k]; }); }
    // the notes start to the right of the cards (the world clock reaches past 2000px), never under one
    var cardsR = 0; if (isMainTab() && !phone) Object.keys(R.widgets).forEach(function (k) { var g = R.widgets[k]; if (!g || g.hidden) return; var el = nowHost.querySelector('.nb__plane [data-w="' + k + '"]'); cardsR = Math.max(cardsR, num(g.x) + (el ? el.offsetWidth : num(g.w) || 340)); });
    var X0 = isMainTab() && !phone ? Math.max(1210, cardsR + 40) : 20, COLS = 3, GAP = 24, x = X0, y = 20, rowH = 0, col = 0, maxX = X0;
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
    save(); renderNow(); if (isMainTab() && !phone) { stackCol3(); save(); } setTimeout(nbFit, 30);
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
        var name = (tabName(board()) || "board").replace(/[^\w؀-ۿ -]+/g, "").trim() + " " + iso(new Date());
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
        var lt = document.documentElement.getAttribute("data-theme") === "light";   // the light board is cream, the dark one navy
        var g = c.createLinearGradient(0, 0, 0, cv.height); g.addColorStop(0, lt ? "#fbf8f1" : "#13203f"); g.addColorStop(1, lt ? "#f1ebdf" : "#0e1832"); c.fillStyle = g; c.fillRect(0, 0, cv.width, cv.height);
        c.setTransform(S, 0, 0, S, -x0 * S, -y0 * S);
        c.fillStyle = lt ? "rgba(20,33,61,.16)" : "rgba(244,237,224,.16)"; for (var gx = Math.ceil(x0 / 22) * 22; gx < x1; gx += 22) for (var gy = Math.ceil(y0 / 22) * 22; gy < y1; gy += 22) c.fillRect(gx - 0.75, gy - 0.75, 1.5, 1.5);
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
  /* The first view on a device (audit 2026-12-21): everything fits the width, the top in view, never zoomed in past
     100%; nothing is cut at either side (in Arabic the titles start at the right edge). */
  function nbFitWidth() {
    var v = nowHost.querySelector("[data-nb]"), pl = v && v.querySelector(".nb__plane"); if (!pl) return;
    var vr = v.getBoundingClientRect(), x0 = 1e9, y0 = 1e9, x1 = -1e9; if (!vr.width) return;
    [].forEach.call(pl.querySelectorAll(".bw, .nt, .btx, .pm3, .nb__ink [data-item]"), function (el) {
      var r = el.getBoundingClientRect(); if (!r.width) return;
      x0 = Math.min(x0, r.left); y0 = Math.min(y0, r.top); x1 = Math.max(x1, r.right);
    });
    if (x1 < x0) { NB = { x: 0, y: 0, z: 1 }; nbApply(); return nbSave(); }
    var px0 = (x0 - vr.left - NB.x) / NB.z, py0 = (y0 - vr.top - NB.y) / NB.z, pw = (x1 - x0) / NB.z;
    var z = Math.max(ZMIN, Math.min(1, (vr.width - 32) / pw));
    NB = { z: z, x: Math.round((vr.width - pw * z) / 2 - px0 * z), y: Math.round(16 - py0 * z) };
    nbApply(); nbSave();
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
  var CAL_PX = 2.2, calMoved = 0, calLock = 0, calStart = 0, calTop = 0;
  function calDay(items, m) {
    var evs = items.filter(function (x) { return x.to > x.from; });
    var d0 = Math.floor(Math.min(evs.length ? evs[0].from : m, m - 60) / 60) * 60, d1 = Math.ceil(Math.max.apply(null, evs.map(function (x) { return x.to; }).concat([m + 180])) / 60) * 60;
    d0 = Math.max(0, d0); d1 = Math.min(1440, d1); calStart = d0;
    /* where the day opens (audit 2026-12-21): at the start of the block you are in, so its title shows (never more
       than 2½ hours above now, so the now line stays in view); between blocks, a little above now */
    var curs = evs.filter(function (e) { return m >= e.from && m < e.to; }), st = curs.length ? Math.min.apply(null, curs.map(function (e) { return e.from; })) : m - 20;
    calTop = Math.max(0, (Math.max(st, m - 150) - d0) * CAL_PX - 6);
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
      return '<div class="cl__ev ' + (isNow ? "is-now" : past ? "is-past" : soon ? "is-soon" : "is-later") + (e.done ? " is-done" : "") + (h < 44 ? " is-short" : "") + '" style="--cat:' + c.c + ";top:" + Y(e.from) + "px;height:" + h.toFixed(1) + "px;left:calc(" + (o.lane * w) + "% + 2px);width:calc(" + w + '% - 4px)">' +
        '<b dir="ltr">' + esc(ap(e.from)) + " – " + esc(ap(e.to)) + "</b><span>" + (e.done ? "✓ " : "") + (/^[\u0000-\u024F\u0600-\u06FF]/.test(e.title) ? c.ico + " " : "") + esc(e.title) + "</span>" +
        (isNow ? '<i class="cl__prog"><em style="width:' + Math.round((m - e.from) / Math.max(1, e.to - e.from) * 100) + '%"></em></i>' : "") + "</div>";
    }).join("");
    return '<section class="nw nw--cal"><div class="nw__k">📅 ' + esc(T("Today", "النهارده")) +
      '<span class="fl__ctl"><button type="button" class="btn btn--ghost btn--sm" data-cl-step="-1" aria-label="' + esc(T("Earlier", "قبل")) + '">▲</button><button type="button" class="btn btn--ghost btn--sm" data-cl-now>' + esc(T("Now", "دلوقتي")) + '</button><button type="button" class="btn btn--ghost btn--sm" data-cl-step="1" aria-label="' + esc(T("Later", "بعد")) + '">▼</button></span></div>' +
      '<div class="cl" tabindex="0"><div class="cl__plane" style="height:' + ((d1 - d0) * CAL_PX).toFixed(0) + 'px">' + hours + snaps +
        '<div class="cl__lanes">' + evHtml + "</div>" +
        '<div class="cl__now" style="top:' + Y(m) + 'px"><span>' + esc(ap(m)) + "</span></div></div></div>" +
      '<div class="wb__tray" aria-hidden="true"><i style="--mk:#FF6B5B"></i><i style="--mk:#4F7CFF"></i><i style="--mk:#3AA682"></i><b></b></div></section>';
  }
  function calSetup(keep) {
    var cl = nowHost.querySelector(".cl"); if (!cl) return;
    var now = new Date(), m = now.getHours() * 60 + now.getMinutes();
    cl.style.scrollBehavior = "auto";   // a redraw lands in place, no slide up from 5 AM
    if (keep != null && Date.now() - calMoved < 20000) cl.scrollTop = keep;
    else cl.scrollTop = calTop;
    cl.style.scrollBehavior = "";
    // drawn while the page was still hidden: centre on now once it can scroll
    if (keep == null) (function retry(n) {
      var want = calTop;
      if (!cl.isConnected || calMoved || Math.abs(cl.scrollTop - want) < 4 || n > 20) return;
      if (cl.clientHeight) { cl.style.scrollBehavior = "auto"; cl.scrollTop = want; cl.style.scrollBehavior = ""; }
      setTimeout(function () { retry(n + 1); }, 150);
    })(0);
    cl.addEventListener("wheel", function () { calMoved = Date.now(); }, { passive: true });
    cl.addEventListener("keydown", function (e) { if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); calMoved = Date.now(); cl.scrollBy({ top: (e.key === "ArrowDown" ? 1 : -1) * 30 * CAL_PX, behavior: "smooth" }); } });
    cl.addEventListener("pointerdown", function () { calMoved = Date.now(); });
    cl.addEventListener("touchmove", function () { calMoved = Date.now(); }, { passive: true });
  }
  // every second: the clock, the count downs (to a real moment, data-cd) and the timers, without redrawing; a new minute draws again
  var nowMin = -1;
  function tickNow() {
    if (!nowHost || !X.W) return;
    boardTick(); remTick(); clockTick();
    var now = new Date(), m = now.getHours() * 60 + now.getMinutes();
    if (m !== nowMin) { nowMin = m; return renderNow(); }
    [].forEach.call(nowHost.querySelectorAll("[data-cd]"), function (el) {
      var t = +el.getAttribute("data-cd"); if (!t) return;
      if (t <= now.getTime()) { nowMin = -1; return; }   // reached: draw again next second (the next state)
      el.textContent = cdTxt(t - now.getTime());
    });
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
    if (!X.W.board) X.W.board = {};
    if (!Array.isArray(X.W.board.tabs)) {
      var items = Array.isArray(X.W.board.items) ? X.W.board.items : [];
      if (!Array.isArray(X.W.board.items)) (X.W.notes || []).forEach(function (n, i) { items.push({ id: n.id, type: "note", x: n.x != null ? n.x : 24 + (i % 4) * 220, y: n.y != null ? n.y : 24 + Math.floor(i / 4) * 200, color: n.color || NOTE_COLORS[0], text: n.text || "", z: n.z || 1 }); });
      delete X.W.notes; delete X.W.board.items;
      X.W.board.tabs = [{ id: "main", name: "Now", items: items }]; X.W.board.cur = "main";
    }
    return X.W.board;
  }
  function board() { var R = boardRoot(); return R.tabs.filter(function (t) { return t.id === R.cur; })[0] || R.tabs[0]; }
  function isMainTab() { return board().id === "main"; }
  // three columns: the masjid | today's whiteboard | now, money, meeting; notes to the right
  var WDEF = { rem: { x: 20, y: 380, w: 340 }, arc: { x: 20, y: 640, w: 340 }, pray: { x: 20, y: 20, w: 340 }, cal: { x: 390, y: 20, w: 380 }, do: { x: 800, y: 20, w: 380 }, money: { x: 800, y: 300, w: 380 }, meet: { x: 800, y: 660, w: 380 }, clock: { x: 1210, y: 20, w: 800 } };
  // stack the third column by the cards' real heights so none covers another
  function stackCol3() {
    if (isStack()) return;   // a phone shows the cards in a column: its heights are never written into the shared layout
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
  /* No card covers another (audit 2026-12-21): a card grows once its data is in (Floosy, the clients, a reminder), and
     the one under it was placed by the old, shorter height. After each drawing on a big screen, a card that runs into
     one above it moves down under it (only then: a layout the owner made by hand is kept). Never on a phone. */
  function unOverlap() {
    if (isStack() || !isMainTab() || nbDrag) return;
    var R = boardRoot(), W0 = R.widgets || {}, moved = false;
    var L = [].map.call(nowHost.querySelectorAll(".nb__plane > [data-w]"), function (el) { var g = W0[el.getAttribute("data-w")]; return g && { g: g, el: el, w: el.offsetWidth, h: el.offsetHeight }; }).filter(Boolean);
    L.sort(function (a, b) { return num(a.g.y) - num(b.g.y) || num(a.g.x) - num(b.g.x); });
    L.forEach(function (c, i) {
      if (c.g.locked) return;
      for (var j = 0; j < i; j++) {
        var u = L[j], ux = num(u.g.x), uy = num(u.g.y), cx = num(c.g.x), cy = num(c.g.y);
        if (cx < ux + u.w && cx + c.w > ux && cy < uy + u.h && cy + c.h > uy && cy >= uy) { c.g.y = uy + u.h + 24; c.el.style.top = c.g.y + "px"; moved = true; }
      }
    });
    if (moved) bsave();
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
  // a board item as it may be drawn: numbers as numbers, a #hex colour, a known pen and timer mode (the saved item is not changed)
  function safeItem(it) {
    var o = {}, k; for (k in it) o[k] = it[k];
    o.id = String(it.id == null ? "" : it.id);
    o.x = num(it.x); o.y = num(it.y); o.z = num(it.z); o.dx = num(it.dx); o.dy = num(it.dy);
    if (it.w != null) o.w = num(it.w); if (it.h != null) o.h = num(it.h); if (it.size != null) o.size = num(it.size);
    o.color = col(it.color, it.type === "note" ? NOTE_COLORS[0] : "#14213D");
    o.pts = Array.isArray(it.pts) ? it.pts.filter(Array.isArray).map(function (q) { return q.length > 2 ? [num(q[0]), num(q[1]), num(q[2])] : [num(q[0]), num(q[1])]; }) : [];
    o.pen = /^(fountain|ball|brush|hl)$/.test(it.pen) ? it.pen : undefined;
    if (it.type === "timer") { var L = it.len || {}; o.mode = PM_MODES[it.mode] ? it.mode : "focus"; o.len = { focus: num(L.focus) || 25, short: num(L.short) || 5, long: num(L.long) || 15 }; o.left = it.left != null ? num(it.left) : null; o.endAt = num(it.endAt); o.cycles = num(it.cycles); }
    return o;
  }
  function inkSvg(it) {
    it = safeItem(it);
    var sel = (BT.sel === it.id ? " is-sel" : "") + (it.locked ? " is-locked" : ""), tr = ' transform="translate(' + it.x + " " + it.y + ')"', st = ' stroke="' + it.color + '" stroke-width="' + (it.w || 3) + '"', di = ' data-item="' + esc(it.id) + '"';
    if (it.type === "path") {
      var pts = it.pts || [], pen = it.pen || (pts[0] && pts[0].length > 2 ? "fountain" : "ball");
      if (pen === "hl") return '<path' + di + ' class="bi bi--hl' + sel + '"' + tr + ' stroke="' + it.color + '" stroke-width="' + ((it.w || 3) * 5 + 6) + '" d="' + smoothD(pts) + '"/>';
      if ((pen === "fountain" || pen === "brush") && pts.length > 1) return '<path' + di + ' class="bi bi--fill' + sel + '"' + tr + ' style="fill:' + it.color + '" d="' + inkOutline(pts, (it.w || 3) * (pen === "brush" ? 2.6 : 1), pen === "brush" ? 1.9 : 1.3) + '"/>';
      return '<path' + di + ' class="bi' + sel + '"' + tr + st + ' d="' + smoothD(pts) + '"/>';
    }
    if (it.type === "rect") return '<rect' + di + ' class="bi bi--shape' + sel + '"' + st + ' x="' + Math.min(it.x, it.x + it.dx) + '" y="' + Math.min(it.y, it.y + it.dy) + '" width="' + Math.abs(it.dx) + '" height="' + Math.abs(it.dy) + '" rx="10"/>';
    if (it.type === "ellipse") return '<ellipse' + di + ' class="bi bi--shape' + sel + '"' + st + ' cx="' + (it.x + it.dx / 2) + '" cy="' + (it.y + it.dy / 2) + '" rx="' + Math.abs(it.dx / 2) + '" ry="' + Math.abs(it.dy / 2) + '"/>';
    if (it.type === "arrow") return '<path' + di + ' class="bi' + sel + '"' + tr + st + ' d="' + arrowD(it) + '"/>';
    return "";
  }
  function pmLeft(it) { return it.running ? Math.max(0, Math.round((it.endAt - Date.now()) / 1000)) : (it.left != null ? it.left : it.len[it.mode] * 60); }
  function pmFace(it) {
    var s = pmLeft(it), mm = ("0" + Math.floor(s / 60)).slice(-2), ss = ("0" + (s % 60)).slice(-2), tot = it.len[it.mode] * 60, pct = Math.round((1 - s / tot) * 100);
    var dig = function (str) { return str.split("").map(function (c) { return '<b class="pm3__d">' + c + "</b>"; }).join(""); };
    return '<div class="pm3__ring" style="--p:' + pct + '"><div class="pm3__digits" dir="ltr">' + dig(mm) + '<i class="pm3__colon">:</i>' + dig(ss) + "</div></div>";
  }
  function itemHtml(it) {
    it = safeItem(it);
    var sel = (BT.sel === it.id ? " is-sel" : "") + (it.locked ? " is-locked" : ""), pos = "left:" + it.x + "px;top:" + it.y + "px;z-index:" + (it.z || 1);
    if (it.type === "note") return '<div class="nt bi-h' + sel + '" data-item="' + esc(it.id) + '" style="--nc:' + (it.color || NOTE_COLORS[0]) + ";" + pos + (it.w ? ";width:" + it.w + "px" : "") + (it.h ? ";height:" + it.h + "px" : "") + '"><i class="nt__rs" data-resize aria-label="' + esc(T("Resize", "غيّر المقاس")) + '"></i><div class="nt__bar" data-drag>' +
      NOTE_COLORS.map(function (c) { return '<button type="button" class="nt__c' + (c === it.color ? " is-on" : "") + '" style="--c:' + c + '" data-note-color="' + c + '" aria-label="' + esc(T("Colour", "لون")) + '"></button>'; }).join("") +
      '<button type="button" class="nt__x" data-item-del aria-label="' + esc(T("Delete", "امسح")) + '">✕</button></div><textarea class="nt__text" rows="5" placeholder="' + esc(T("Write…", "اكتب…")) + '">' + esc(it.text || "") + "</textarea></div>";
    if (it.type === "text") return '<div class="btx bi-h' + sel + '" data-item="' + esc(it.id) + '" style="' + pos + ";color:" + it.color + ";font-size:" + (it.size || 22) + 'px" spellcheck="false">' + esc(it.text || "") + "</div>";
    if (it.type === "timer") {
      var mode = { focus: T("Focus", "تركيز"), short: T("Short break", "بريك قصير"), long: T("Long break", "بريك طويل") }[it.mode];
      return '<div class="pm3 bi-h' + sel + (it.running ? " is-run" : "") + " is-" + it.mode + '" data-item="' + esc(it.id) + '" style="' + pos + '"><div class="pm3__bar" data-drag><span>🍅 ' + esc(mode) + (it.cycles ? " · ✓" + it.cycles : "") + '</span><button type="button" class="nt__x" data-item-del aria-label="' + esc(T("Delete", "امسح")) + '">✕</button></div>' +
        '<div class="pm3__face" data-pm-face>' + pmFace(it) + "</div>" +
        '<div class="pm3__modes">' + ["focus", "short", "long"].map(function (k) { return '<button type="button" data-pm-mode="' + k + '" class="' + (it.mode === k ? "is-on" : "") + '">' + it.len[k] + "</button>"; }).join("") + "</div>" +
        '<div class="pm3__acts"><button type="button" class="pm3__go" data-pm-go>' + (it.running ? "⏸" : "▶") + '</button><button type="button" data-pm-reset aria-label="' + esc(T("Reset", "من الأول")) + '">↺</button><button type="button" data-pm-sound class="' + (it.sound ? "is-on" : "") + '" aria-label="' + esc(T("Sound", "صوت")) + '">' + (it.sound ? "🔔" : "🔕") + "</button></div></div>";
    }
    return "";
  }
  function tabsHtml() {
    var R = boardRoot();
    return '<div class="btabs" data-btabs>' + R.tabs.map(function (t) {
      return '<span class="btab' + (t.id === R.cur ? " is-on" : "") + '" data-tab="' + esc(t.id) + '" title="' + esc(T("Tap to open · double tap to rename · drag to move", "دوس تفتح · دوس مرتين تغيّر الاسم · اسحب ترتّب")) + '"><b>' + esc(tabName(t)) + "</b>" + (t.id !== "main" ? '<i data-tab-del aria-label="' + esc(T("Delete page", "امسح الصفحة")) + '">×</i>' : "") + "</span>";
    }).join("") + '<button type="button" class="btab btab--add" data-tab-add aria-label="' + esc(T("New page", "صفحة جديدة")) + '">＋</button></div>';
  }
  // the first page is "Now" in the saved data; it is shown in the page's language (a renamed page keeps its own name)
  function tabName(t) { return t && t.id === "main" && t.name === "Now" ? T("Now", "دلوقتي") : (t && t.name) || ""; }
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
  function boardHtml(tall, widgets, head, stack) {
    var B = board(), ink = B.items.filter(function (x) { return /^(path|rect|ellipse|arrow)$/.test(x.type); }), boxes = B.items.filter(function (x) { return /^(note|text|timer)$/.test(x.type); });
    var TOOL_AR = { select: "حدّد وحرّك", note: "نوت لازقة", text: "كلام", pen: "قلم", rect: "مربع", ellipse: "دايرة", arrow: "سهم", eraser: "أستيكة" };
    var tools = BTOOLS.map(function (t) { var l = T(t[3], TOOL_AR[t[0]] || t[3]) + " (" + t[2] + ")"; return '<button type="button" class="bt__t' + (BT.tool === t[0] ? " is-on" : "") + '" data-tool="' + t[0] + '" title="' + esc(l) + '" aria-label="' + esc(l) + '" aria-pressed="' + (BT.tool === t[0]) + '">' + t[1] + "</button>"; }).join("");
    var colors = BCOLORS.map(function (c) { return '<button type="button" class="bt__c' + (BT.color === c ? " is-on" : "") + '" style="--c:' + c + '" data-bcolor="' + c + '" aria-label="' + esc(T("Colour ", "لون ") + c) + '" aria-pressed="' + (BT.color === c) + '"></button>'; }).join("");
    var widths = [2, 4, 8].map(function (w) { return '<button type="button" class="bt__w' + (BT.width === w ? " is-on" : "") + '" data-bwidth="' + w + '" aria-label="' + esc(T("Line width ", "سُمك الخط ") + w) + '" aria-pressed="' + (BT.width === w) + '"><i style="width:' + (w + 4) + "px;height:" + (w + 4) + 'px"></i></button>'; }).join("");
    // the actions that used to sit in the header: a Pomodoro, undo, delete, and the zoom (− % +)
    var acts = '<button type="button" class="bt__a" data-pm-add title="' + esc(T("New Pomodoro timer", "بومودورو جديد")) + '" aria-label="' + esc(T("New Pomodoro timer", "بومودورو جديد")) + '">🍅</button>' +
      '<button type="button" class="bt__a" data-bundo title="' + esc(T("Undo (⌘/Ctrl Z)", "تراجع (⌘/Ctrl Z)")) + '" aria-label="' + esc(T("Undo", "تراجع")) + '">↶</button>' +
      '<button type="button" class="bt__a" data-bdel title="' + esc(T("Delete the selected item (Delete)", "امسح الحاجة المختارة (Delete)")) + '" aria-label="' + esc(T("Delete the selected item", "امسح الحاجة المختارة")) + '">🗑</button>';
    var zoom = '<button type="button" class="bt__a" data-nb-zoom="-1" aria-label="' + esc(T("Zoom out", "صغّر")) + '" title="' + esc(T("Zoom out", "صغّر")) + '">−</button>' +
      '<button type="button" class="bt__a bt__fit" data-nb-fit title="' + esc(T("Fit everything to the screen", "خلّي كل حاجة على قد الشاشة")) + '" aria-label="' + esc(T("Zoom: fit to the screen", "الزوم: على قد الشاشة")) + '">' + Math.round(NB.z * 100) + "%</button>" +
      '<button type="button" class="bt__a" data-nb-zoom="1" aria-label="' + esc(T("Zoom in", "كبّر")) + '" title="' + esc(T("Zoom in", "كبّر")) + '">+</button>';
    return '<section class="nw nw--notes' + (tall === "full" ? " nw--full" : "") + '"><div class="nw__k">' + (head || "🗒️ " + esc(T("Board", "البورد"))) + "</div>" +
      (stack ? '<div class="nst">' + stack + '</div><h3 class="nst__h">🗒️ ' + esc(T("Board", "البورد")) + "</h3>" : "") +
      '<div class="nb' + (tall === "full" ? " nb--full" : tall ? " nb--tall" : "") + '" data-nb data-tool="' + BT.tool + '" tabindex="0" role="application" aria-label="' + esc(T("Board: notes, drawings and cards. Keys work here (⋯ → Keys).", "البورد: نوتس ورسم وكروت. الاختصارات بتشتغل هنا (⋯ ← الاختصارات).")) + '">' +
        '<div class="nb__plane" style="transform:translate(' + NB.x + "px," + NB.y + "px) scale(" + NB.z + ')">' +
          (widgets || "") + '<svg class="nb__ink" width="1" height="1" overflow="visible">' + ink.map(inkSvg).join("") + "</svg>" +
          boxes.map(itemHtml).join("") +
        "</div>" +
        // the pages and the toolbar after the cards in the page's order (they float at the bottom): Tab reaches the cards first
        '<div class="nb__dock">' + (tall === "full" ? tabsHtml() : "") + '<div class="bt" role="toolbar" aria-label="' + esc(T("Drawing tools", "أدوات الرسم")) + '"><div class="bt__g">' + tools + '</div><div class="bt__g bt__pens">' + PENS.map(function (q) { return '<button type="button" class="bt__t' + (BT.pen === q[0] ? " is-on" : "") + '" data-pen="' + q[0] + '" title="' + esc(T(q[2], q[3])) + '" aria-label="' + esc(T(q[2], q[3])) + '">' + q[1] + "</button>"; }).join("") + '</div><div class="bt__g">' + colors + '</div><div class="bt__g">' + widths + '</div><div class="bt__g">' + acts + '</div><div class="bt__g">' + zoom + "</div></div></div>" +
        '<i class="nb__eraser" hidden></i><p class="nb__hint">' + esc(T("V select · N note · T text · P pen · R box · O circle · A arrow · E eraser · ⌘Z undo · ⌘/Ctrl + wheel zoom", "V تحديد · N نوت · T كلام · P قلم · R مربع · O دايرة · A سهم · E أستيكة · ⌘Z تراجع · ⌘/Ctrl + العجلة زوم")) + "</p></div></section>";
  }
  // every second: the timers' faces; at zero, the sound and the next round
  function boardTick() {
    if (!X.W || !X.W.board || !X.W.board.tabs) return;
    X.W.board.tabs.forEach(function (tb) { (Array.isArray(tb.items) ? tb.items : []).forEach(function (it) {
      if (!it || it.type !== "timer") return;
      if (!PM_MODES[it.mode]) it.mode = "focus";
      if (!it.len || typeof it.len !== "object") it.len = { focus: 25, short: 5, long: 15 };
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
  function bSetTool(t) { BT.tool = t; var v = nowHost.querySelector("[data-nb]"); if (v) v.setAttribute("data-tool", t); [].forEach.call(nowHost.querySelectorAll("[data-tool]"), function (b) { if (b.classList.contains("bt__t")) { b.classList.toggle("is-on", b.getAttribute("data-tool") === t); b.setAttribute("aria-pressed", String(b.getAttribute("data-tool") === t)); } }); }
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
  /* A new Pomodoro goes where nothing is (audit 2026-12-21): the first free spot in view, scanning from the top;
     nothing free in view: to the right of everything, and the board moves to show it ([x, y, moved]). */
  function freeSpot(w, h) {
    var v = nowHost.querySelector("[data-nb]"), pl = v && v.querySelector(".nb__plane"); if (!pl) return [20, 20];
    var vr = v.getBoundingClientRect(), G = 16;
    var boxes = [].map.call(pl.querySelectorAll(".bw, .nt, .btx, .pm3, .nb__ink [data-item]"), function (el) { var r = el.getBoundingClientRect(); return { x: (r.left - vr.left - NB.x) / NB.z, y: (r.top - vr.top - NB.y) / NB.z, w: r.width / NB.z, h: r.height / NB.z }; }).filter(function (b) { return b.w > 0; });
    var hit = function (x, y) { return boxes.some(function (b) { return x < b.x + b.w + G && x + w + G > b.x && y < b.y + b.h + G && y + h + G > b.y; }); };
    var x0 = (16 - NB.x) / NB.z, y0 = (16 - NB.y) / NB.z, x1 = (vr.width - 16 - NB.x) / NB.z - w, y1 = (vr.height - 90 - NB.y) / NB.z - h, step = 40;
    for (var y = y0; y <= y1; y += step) for (var x = x0; x <= x1; x += step) if (!hit(x, y)) return [Math.round(x), Math.round(y)];
    var mx = boxes.reduce(function (a, b) { return Math.max(a, b.x + b.w); }, x0);
    return [Math.round(mx + 32), Math.round(y0), true];
  }
  /* Done / Prayed on the Now card: the same tick as the Now bar on /time (W.dates[today].done[id], the prayer as
     "pray:<name>"); today's own copy of the day is made first if there is none, like week.js does (ovFor). */
  function nowDone(id) {
    if (!id || !X.W) return;
    var day = dayAt(0), k = iso(day), dow = day.getDay();
    if (!X.W.dates) X.W.dates = {};
    if (!X.W.dates[k]) {
      var copy = function (x) { var o = JSON.parse(JSON.stringify(x)); delete o.on; delete o.eve; delete o.noeve; return o; };
      X.W.dates[k] = { myday: (X.W.myday || []).filter(function (x) { return onDay(x, dow); }).map(copy), work: ((X.W.days || {})[tpl(dow)] || []).map(copy), done: {} };
    }
    var o = X.W.dates[k], nw = new Date(), at = nw.getHours() * 60 + nw.getMinutes() || 1; if (!o.done) o.done = {};
    var was = !!o.done[id];
    if (was) delete o.done[id]; else { if (o.miss) delete o.miss[id]; o.done[id] = at; }
    sfx(was ? "click" : "coin"); save();
    note(was ? T("↺ Not done yet", "↺ لسه ما خلصش") : /^pray:/.test(id) ? T("✓ Prayed", "✓ صليت") : T("✓ Done", "✓ خلصت"));
    renderNow();
  }
  function bEditText(el) { el.setAttribute("contenteditable", "true"); el.focus(); var r = document.createRange(); r.selectNodeContents(el); r.collapse(false); var s2 = window.getSelection(); s2.removeAllRanges(); s2.addRange(r); }
  var nbDrag = null;
  if (nowHost) {
    nowHost.addEventListener("click", function (e) {
      var t = e.target, b;
      // the ⋯ menu: an item closes it (and the focus goes back to ⋯), except Cards, which opens its list in place
      if (t.closest("[data-more-btn]")) { moreSet(!moreOpen); return; }
      if (t.closest("#nwMoreMenu") && !t.closest("[data-wcards], [data-wshow]")) moreSet(false, true);
      if (t.closest("[data-lang]")) return langSwap();
      if (t.closest("[data-keys]")) return keysOpen();
      if ((b = t.closest("[data-now-done]"))) return nowDone(b.getAttribute("data-now-done"));
      if ((b = t.closest("[data-ck-step]"))) { ckStep(+b.getAttribute("data-ck-step")); return; }
      if (t.closest("[data-ck-now]")) { CKOFF = 0; clockTick(); return; }
      if (t.closest("[data-ck-big]")) { ckBigOpen(); return; }
      if ((b = t.closest("[data-ck-del]"))) { var dz = b.getAttribute("data-ck-del"); CK.zones = CK.zones.filter(function (z) { return z !== dz; }); ckSave(); return renderNow(); }
      if (t.closest("[data-snd]")) { X.sndOpen = !X.sndOpen; return renderNow(); }
      if (t.closest("[data-notion-set]")) {
        var nl = window.prompt(T("Your Notion page link (https://…). Empty = no Notion button.", "لينك صفحة نوشن بتاعتك (https://…). فاضي = من غير زرار نوشن."), notionUrl());
        if (nl == null) return;
        nl = nl.trim();
        if (nl && !/^https:\/\/[^\s"'<>]+$/.test(nl)) { note(T("That is not an https:// link.", "ده مش لينك https://.")); return; }
        if (!X.W.links || typeof X.W.links !== "object") X.W.links = {};
        if (nl) X.W.links.notion = nl.slice(0, 500); else delete X.W.links.notion;
        bsave(); return renderNow();
      }
      if ((b = t.closest("[data-rem-in]"))) { var rf = b.closest("form"); remAdd(rf.elements.text.value, +b.getAttribute("data-rem-in")); rf.reset(); if (document.activeElement) document.activeElement.blur(); return renderNow(); }
      if ((b = t.closest("[data-rem-del]"))) { var rid = b.getAttribute("data-rem-del"); X.W.reminders = rems().filter(function (x) { return x.id !== rid; }); save(); return; }
      if (t.closest("[data-arc-new]")) { var fn = window.prompt(T("New folder name", "اسم الفولدر الجديد"), ""); if (fn && fn.trim()) arcCall("POST", "folder", { name: fn.trim(), color: ARC_COLORS[(ARC.folders || []).length % ARC_COLORS.length] }).then(function () { sfx("pop"); arcLoad(); }).catch(function (x) { window.alert(x.message); }); return; }
      if ((b = t.closest("[data-arc-open]"))) { arcFrom = b; arcFromId = +b.getAttribute("data-arc-open"); ARC.open = arcFromId; return arcModalDraw(); }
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
        if (!window.confirm(T("Delete all " + gone + " items on \"" + tabName(board()) + "\"?" + (keep.length ? " (" + keep.length + " locked stay.)" : "") + " You can undo with ⌘Z / ↶ until you leave the page.", "تمسح كل الـ" + gone + " حاجة في \"" + tabName(board()) + "\"؟" + (keep.length ? " (" + keep.length + " مقفولين هيفضلوا.)" : "") + " تقدر ترجّعهم بـ ⌘Z أو ↶ طول ما الصفحة مفتوحة."))) return;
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
          var nn = window.prompt(T("Rename this page", "غيّر اسم الصفحة"), tabName(tb2)); if (nn != null && nn.trim() && nn.trim() !== tabName(tb2)) { tb2.name = nn.trim().slice(0, 40); bsave(); renderNow(); }
          return;
        }
        tabTap = { id: id0, t: now0 }; if (id0 !== boardRoot().cur) sfx("page"); return tabGo(id0);
      }
      if ((b = t.closest("[data-mt]"))) { FIN.mt = b.getAttribute("data-mt"); if (document.activeElement) document.activeElement.blur(); return renderNow(); }
      if (t.closest("[data-fin-undo]")) return finUndo();
      if ((b = t.closest("[data-cl-step]"))) { var clx = nowHost.querySelector(".cl"); calMoved = Date.now(); if (clx) clx.scrollBy({ top: +b.getAttribute("data-cl-step") * 30 * CAL_PX, behavior: "smooth" }); return; }
      if (t.closest("[data-cl-now]")) { var cly = nowHost.querySelector(".cl"), nn = new Date(); calMoved = 0; if (cly) cly.scrollTo({ top: calTop, behavior: "smooth" }); return; }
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
        var spot = freeSpot(250, 330); bSnap();
        sfx("pop"); board().items.push({ id: uid(), type: "timer", x: spot[0], y: spot[1], z: bTop(), mode: "focus", len: { focus: 25, short: 5, long: 15 }, left: null, running: false, sound: true, cycles: 0 });
        bsave(); renderNow();
        if (spot[2]) { var vb2 = nowHost.querySelector("[data-nb]").getBoundingClientRect(); NB.x = Math.round(vb2.width / 2 - (spot[0] + 125) * NB.z); NB.y = Math.round(Math.min(vb2.height / 2 - (spot[1] + 165) * NB.z, 16 - spot[1] * NB.z)); nbGlide(); nbApply(); nbSave(); }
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
      if (e.target.matches("[data-sfx-on]")) { X.SFX = e.target.checked; try { localStorage.setItem("now.sfx", X.SFX ? "on" : "off"); } catch (x) {} sfx("click"); return renderNow(); }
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
      var ae = document.activeElement; if (ae !== v && !(ae && (/^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName) || ae.isContentEditable))) try { v.focus({ preventScroll: true }); } catch (x) {}
      if (kind === "pen") e.preventDefault();   // no text selection or callout from the Pencil
      var penWrites = kind === "pen" && /^(select|pen)$/.test(BT.tool);
      var ta = e.target.tagName === "TEXTAREA" ? e.target : null;
      if (penWrites) ta = null;
      if (ta && document.activeElement === ta) return;   // already writing in it
      var wEl = penWrites || /^(eraser|rect|ellipse|arrow)$/.test(BT.tool) && kind !== "touch" ? null : e.target.closest("[data-w]");
      if (wEl) {
        var wg0 = boardWidgets()[wEl.getAttribute("data-w")];
        if (!wg0.locked && (kind !== "touch" || e.target.closest(".nw__k"))) {   // a finger moves a card by its title bar only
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
    /* keyboard: ⌘/Ctrl Z undoes anywhere (not while typing); the single letters and Delete only when the board itself
       has the focus (a click on an empty spot, or Tab to it), never on a button or a field; nothing under a window */
    document.addEventListener("keydown", function (e) {
      var nbEl = nowHost.querySelector("[data-nb]"); if (!nbEl) return;
      if (e.defaultPrevented || keysEl || ckBigEl || document.getElementById("arcModal") || moreOpen) return;
      var a = document.activeElement, typing = a && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable);
      if (typing) { if (e.key === "Escape") a.blur(); return; }
      if ((e.metaKey || e.ctrlKey) && (e.key === "z" || e.key === "Z")) { e.preventDefault(); return bUndo(); }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "Escape") { if (X.sndOpen) { X.sndOpen = false; renderNow(); var mb = nowHost.querySelector("[data-more-btn]"); if (mb) mb.focus(); return; } bSelect(null); return bSetTool("select"); }
      if (a !== nbEl) return;
      if (String(e.key).toLowerCase() === "l") return bLockToggle();
      if ((e.key === "Delete" || e.key === "Backspace") && BT.sel) { e.preventDefault(); var lk = bItem(BT.sel); if (lk && lk.locked) return note(T("It is locked: unlock it first.", "دي مقفولة: افتحها الأول.")); bSnap(); bDel(BT.sel); bsave(); return renderNow(); }
      var map = { v: "select", n: "note", t: "text", p: "pen", r: "rect", o: "ellipse", a: "arrow", e: "eraser" }, k = map[String(e.key).toLowerCase()];
      if (k) bSetTool(k);
    });
    nowHost.addEventListener("keydown", function (e) {
      var M = e.target.closest && e.target.closest("#nwMoreMenu");
      if (!M) { if (e.key === "Escape" && moreOpen && e.target.closest && e.target.closest(".nw-more")) { e.preventDefault(); moreSet(false, true); } return; }
      var items = moreItems(), i = items.indexOf(document.activeElement);
      if (e.key === "ArrowDown") { e.preventDefault(); items[(i + 1) % items.length].focus(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
      else if (e.key === "Home") { e.preventDefault(); items[0].focus(); }
      else if (e.key === "End") { e.preventDefault(); items[items.length - 1].focus(); }
      else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); moreSet(false, true); }
      else if (e.key === "Tab") moreSet(false);
    });
    document.addEventListener("pointerdown", function (e) { if (moreOpen && !(e.target.closest && e.target.closest(".nw-more"))) moreSet(false); }, true);
    nowHost.addEventListener("submit", function (e) {
      var f = e.target; e.preventDefault();
      if (f.matches("[data-rem]")) {
        var mins0 = (+f.elements.h.value || 0) * 60 + (+f.elements.m.value || 0);
        if (!(mins0 > 0)) { note(T("Write hours or minutes.", "اكتب ساعات أو دقايق.")); return; }
        remAdd(f.elements.text.value, mins0); f.reset(); formForget("rem"); if (document.activeElement) document.activeElement.blur(); return renderNow();
      }
      if (f.matches("[data-money]")) {
        var amt = +String(f.elements.amount.value).replace(",", "."); if (!(amt > 0) || FIN.busy) return;
        var nt = f.elements.note.value.trim();
        // the amount and the note are cleared at once, so a second tap cannot send the same entry again
        f.elements.amount.value = ""; f.elements.note.value = ""; formForget("money", ["amount", "note"]);
        if (document.activeElement) document.activeElement.blur();
        sfx(FIN.mt === "income" ? "coin" : "spend");
        finAdd(FIN.mt === "income" ? "income" : "expense", amt, f.elements.cur.value, nt, f.elements.bucket ? f.elements.bucket.value : "essentials");
        return;
      }
      if (f.matches("[data-meetnow]")) {
        if (MEETING) return;
        var tz2 = ""; try { tz2 = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (x) {}
        var body = { client_id: +f.elements.client.value, local: f.elements.date.value + "T" + f.elements.time.value, timezone: tz2, duration_min: +f.elements.dur.value, topic: f.elements.topic.value.trim() };
        if (!body.client_id || !f.elements.time.value) return;
        if (document.activeElement) document.activeElement.blur();
        MEETING = true; renderNow();
        /* the server asks first when the time overlaps the day (overlap: true → allow_overlap) or the client's hours
           do not cover it (beyond: true → beyond_credit), like the Clients page; each yes sends it again */
        var send = function () {
          return fetch("/api/sessions?resource=meetings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
            .then(function (r) { if (r.status === 401) { signedOut(); throw new Error("signed out"); } return r.json().catch(function () { return {}; }).then(function (d) { return { ok: r.ok, s: r.status, d: d || {} }; }); })
            .then(function (x) {
              if (x.ok) return true;
              if (x.s === 409 && x.d.overlap && !body.allow_overlap) { if (!window.confirm((x.d.error || T("This overlaps your schedule.", "ده متداخل مع جدولك.")) + "\n\n" + T("Book anyway?", "تحجز برضه؟"))) return false; body.allow_overlap = true; return send(); }
              if (x.s === 409 && x.d.beyond && !body.beyond_credit) { if (!window.confirm(T(x.d.error || "The client's hours don't cover this session. Book it anyway?", "ساعات العميل مش مغطية الجلسة دي. لو حجزت، هتظهر \"مش مدفوعة\" لحد ما يشتري. تحجز برضه؟"))) return false; body.beyond_credit = true; return send(); }
              window.alert(x.d.error || T("The meeting was not added.", "الميعاد ما اتضافش.")); return false;
            });
        };
        send().then(function (ok) {
          MEETING = false;
          if (ok) { note(T("Meeting added ✓", "الميعاد اتضاف ✓")); formForget("meet"); f.reset(); loadMeetings(); setTimeout(gcSync, 1500); }
          renderNow();
        }).catch(function () { MEETING = false; if (!gone) window.alert(T("No connection", "مفيش نت")); renderNow(); });
      }
    });
    /* The page stays open all day: every minute and when the tab comes back, the week is taken from the server again
       if another device saved it (reminders set on the phone ring here), and the sign-in is checked; ended → sign in. */
    var busyNow = function () { return nbDrag || tabDrag || nowHost.querySelector(".nt__text:focus, .nw__form :focus, .sndp :focus, [contenteditable='true']"); };
    var refresh = function () {
      if (LOCAL || gone || document.hidden) return;
      fetch("/api/auth?action=me", { cache: "no-store" }).then(function (r) { return r.status === 401 ? { authed: false } : r.ok ? r.json() : null; })
        .then(function (me) { if (me && me.authed === false) signedOut(); }).catch(function () {});
      if (X.reload && !busyNow()) X.reload(function (changed) { if (changed) renderNow(); });
    };
    setInterval(refresh, 60000);
    document.addEventListener("visibilitychange", function () { if (!document.hidden) { refresh(); finLoad(); } });
  }

  return { nowHost: nowHost, renderNow: renderNow, tickNow: tickNow, finLoad: finLoad, clientsLoad: clientsLoad, signedOut: signedOut };
};
