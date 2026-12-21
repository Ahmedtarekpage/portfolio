/* Now (/now only), split out of js/tools/week.js (audit item 37, 2026-12-21).

   now.html loads this file BEFORE week.js. It only defines window.WeekNow; week.js calls it at the place
   this code used to sit, with X: its helpers (T, esc, prayers, save …) and, through getters and setters,
   the values it changes over time (W, status, SFX, sndOpen). /time never loads this file (about 200 KB
   that never ran there), and week.js runs without it (NOW stays null).

   Everything below is the code as it was in week.js, unchanged but for W / status / SFX / sndOpen being
   read as X.W, X.status, X.SFX, X.sndOpen. */
window.WeekNow = function (X) {
  "use strict";
  var T = X.T, I18N_AR = X.I18N_AR, LOCAL = X.LOCAL, todayDow = X.todayDow, uid = X.uid, iso = X.iso, mins = X.mins, ap = X.ap, howLong = X.howLong, CAT = X.CAT, catOf = X.catOf, prayers = X.prayers, before = X.before, gcSync = X.gcSync, loadMeetings = X.loadMeetings, meetings = X.meetings, esc = X.esc, onDay = X.onDay, tpl = X.tpl, bsave = X.bsave, save = X.save, note = X.note, tone = X.tone, sfx = X.sfx, alClick = X.alClick, alertBar = X.alertBar, alChange = X.alChange;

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
    var dow = todayDow(), o = X.W.dates && X.W.dates[iso(new Date())], rows = o ? o.myday.concat(o.work) : X.W.myday.filter(function (x) { return onDay(x, dow); }).concat(X.W.days[tpl(dow)] || []);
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
  function rems() { if (!Array.isArray(X.W.reminders)) X.W.reminders = []; return X.W.reminders; }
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
    if (!nowHost || !X.W) return;
    if (nbDrag || tabDrag || nowHost.querySelector(".nt__text:focus") || nowHost.querySelector(".sndp :focus") || nowHost.querySelector(".nw__form :focus") || nowHost.querySelector("[contenteditable='true']")) return;   // not under a drag or the typing
    var now = new Date(), m = now.getHours() * 60 + now.getMinutes(), sec = now.getSeconds();
    var P = prayers(todayDow()), next = P.filter(function (p) { return p.at > m; })[0] || null, inPray = P.filter(function (p) { return m >= p.from && m < p.to; })[0];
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
        '<button type="button" class="btn btn--ghost btn--sm" data-snd title="' + esc(T("Sounds", "الأصوات")) + '">' + (X.SFX ? "🔊" : "🔇") + "</button>" +
        (X.sndOpen ? '<div class="sndp nw__form"><label class="al-on"><input type="checkbox" data-sfx-on' + (X.SFX ? " checked" : "") + "> 🔊 " + esc(T("Sound effects (clicks, coins, notes)", "مؤثرات صوتية (كليك، فلوس، نوتس)")) + "</label>" + alertBar() + "</div>" : "");
      nowHost.innerHTML = boardHtml("full", isMainTab() ? wcard("pray", prayHtml) + wcard("rem", remHtml()) + wcard("arc", arcHtml()) + wcard("do", doHtml) + wcard("cal", calHtml) + wcard("money", moneyHtml) + wcard("meet", meetHtml) + wcard("clock", clockHtml()) : "", head);
      setTimeout(selBar, 0);
      return calSetup(keepScroll);
    }
    nowHost.innerHTML = '<div class="card__head week__head"><h2>⏱️ ' + esc(T("Now", "دلوقتي")) + ' <small class="muted" data-now-clock>' + esc(ap(m)) + '</small></h2><span class="muted week__status">' + esc(X.status) + "</span></div>" +
      '<div class="nw__grid">' + prayHtml + doHtml + "</div>" + flowHtml + '<div class="nw__grid">' + moneyHtml + meetHtml + "</div>" + notesHtml;
    // back to where the cards were, or to now if you have not moved them for a while
    flowSetup(keepScroll);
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
    if (!nowHost || !X.W) return;
    boardTick(); remTick(); clockTick();
    var now = new Date(), m = now.getHours() * 60 + now.getMinutes();
    if (m !== nowMin) { nowMin = m; return renderNow(); }
    var cdEl = nowHost.querySelector(".nw__cd"); if (!cdEl) return;
    var next = prayers(todayDow()).filter(function (p) { return p.at > m; })[0]; if (!next) return;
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
    if (!X.W || !X.W.board || !X.W.board.tabs) return;
    X.W.board.tabs.forEach(function (tb) { tb.items.forEach(function (it) {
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
      if (t.closest("[data-snd]")) { X.sndOpen = !X.sndOpen; return renderNow(); }
      if ((b = t.closest("[data-rem-in]"))) { var rf = b.closest("form"); remAdd(rf.elements.text.value, +b.getAttribute("data-rem-in")); rf.reset(); if (document.activeElement) document.activeElement.blur(); return renderNow(); }
      if ((b = t.closest("[data-rem-del]"))) { var rid = b.getAttribute("data-rem-del"); X.W.reminders = rems().filter(function (x) { return x.id !== rid; }); save(); return; }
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

  return { nowHost: nowHost, renderNow: renderNow, tickNow: tickNow, finLoad: finLoad, clientsLoad: clientsLoad };
};
