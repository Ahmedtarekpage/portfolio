/* Quips — a little animated buddy that pops in with an Egyptian-flavoured joke (in English) that fits where you are.
   Owner, 2026-12-02: "add motion graphics with 50+ random Egyptian comedian lines, depending on where you are, written in English".
   Used on the client page (share.html) and the admin. Quips.init({ who }) then Quips.say("context").
   Calm by design: one at a time, a gap between them, a session cap, never twice the same line in a row, and a "quiet" switch. */
(function () {
  "use strict";
  var LINES = {
    /* ---------- the client page ---------- */
    hello: [
      ["☕", "Ahlan! Grab your tea — two sugars, Egyptian style. No negotiation."],
      ["🫖", "Welcome back! The kettle is on. In Egypt, nothing serious starts before tea."],
      ["👵", "You came! My mother will be proud. She asks about you. She doesn't know you. She still asks."],
      ["🚗", "Good to see you. Cairo traffic is still harder than any bug I've ever fixed."],
      ["⏰", "Running late? Relax — in Egypt, \"five minutes\" can legally mean tomorrow."],
      ["🍽️", "Welcome! Sit, sit. Have you eaten? Doesn't matter. You'll eat."]
    ],
    morning: [
      ["🫘", "Sabah el-fol! Literally \"morning of fava beans\". Yes, we greet people with breakfast."],
      ["🌅", "Good morning! Egyptians need three things to wake up: tea, more tea, and a loud neighbour."]
    ],
    evening: [
      ["🍮", "Masa' el-ishta — \"evening of cream\". Egyptians greet you with dessert. You're welcome."],
      ["🌙", "Evening lessons hit different. Like koshary at midnight — you know it's a good idea."]
    ],
    book: [
      ["📅", "Pick a time. Any time. Except during the big match — then I'm \"having connection issues\"."],
      ["💪", "Booking a lesson? Respect. My uncle has been \"starting on Monday\" since 1998."],
      ["🍲", "Choose 2 or 3 times — like ordering koshary, more options never hurt anyone."],
      ["🏋️", "Weekly lessons are like a gym membership, except you actually show up."],
      ["🌍", "Don't worry about time zones, I do the maths. My old maths teacher is crying with joy somewhere."],
      ["📱", "Send it and I'll confirm faster than an Egyptian mum replies \"where are you?\""]
    ],
    move: [
      ["🛋️", "Moving a lesson? Easy. Much easier than moving a sofa up five floors with no lift."],
      ["🔁", "New time, same energy. Like Cairo: everything moves, nothing ever stops."],
      ["🤝", "Changing the time is fine. In Egypt we call it \"el-zorouf\" — the circumstances. Always the circumstances."]
    ],
    cancel: [
      ["😢", "Cancelling? It's okay. I'll just sit here with my tea. Alone. It's fine. Totally fine."],
      ["🍲", "Tip: moving it beats cancelling — like reheated mahshi, it's still delicious the next day."],
      ["🤷", "Life happens. As my grandma says: \"the plan was perfect, then the day started.\""]
    ],
    chat: [
      ["💬", "Write anything. I reply faster than a family WhatsApp group sharing good-morning roses."],
      ["🎙️", "Voice notes welcome. Egyptians invented the 7-minute voice note that could have been a text."],
      ["📎", "Send the file! I promise not to forward it to 47 relatives."],
      ["🚕", "Questions are free. Like advice from a Cairo taxi driver — except mine is actually correct."]
    ],
    pay: [
      ["🍅", "Buying hours? Smart. My prices don't jump overnight — unlike tomatoes in Cairo."],
      ["👵", "Bigger package, better price. Grandma's first rule of life: always buy in bulk."],
      ["🏺", "No haggling — this isn't Khan el-Khalili. (Promo codes are allowed though. 😉)"],
      ["⭐", "The most popular one is popular for a reason. Even my cat would pick it."]
    ],
    paid: [
      ["💃", "Payment received! I'm doing the happy dance my aunt does at every wedding."],
      ["🎉", "Done! You are now officially more organised than my entire family WhatsApp group."],
      ["🥳", "Mabrouk! That's \"congratulations\". We say it for weddings, babies and new hours."]
    ],
    low: [
      ["🔋", "Your hours are running low — like phone battery at 3% in a Cairo microbus."],
      ["⏳", "Almost out of hours. Top up before it becomes \"we'll see\" — the Egyptian forever."]
    ],
    onboard: [
      ["📸", "Add a photo! I like to know who I'm talking to — my grandma insists."],
      ["💱", "Pick your currency. I'll do the converting; you keep your dignity."]
    ],
    waiting: [
      ["🔍", "Your request is with Ahmed. He's checking his calendar, not his horoscope."],
      ["🫖", "Ahmed has your request. Put the kettle on — it'll be confirmed before the tea brews."]
    ],
    idle: [
      ["🙈", "Still here? Me too. I'm pretending to work. Don't tell anyone."],
      ["🌃", "This page is quiet... too quiet. Like a Cairo street at 4 AM. Which never happens."],
      ["🐢", "Take your time. Egyptian time is very flexible — like elastic, but slower."],
      ["🚪", "Fun fact: Egyptians can talk for two hours at the door while \"just leaving\"."],
      ["🏠", "Egyptian GPS: \"turn left after the shop that used to be a bakery\"."],
      ["📞", "In Egypt, \"I'm downstairs\" means \"I'm about to leave the house\". Just so you know."]
    ],

    /* ---------- the admin ---------- */
    "admin-home": [
      ["😎", "Welcome back, ya basha. The clients are waiting and the tea is cold. You know the drill."],
      ["📋", "Another day, another calendar to save from chaos."],
      ["🗓️", "Reminder: \"bokra\" (tomorrow) is not a deadline. It's a lifestyle. Fight it."],
      ["🐛", "Zero bugs today — said no developer ever. Good luck."],
      ["☕", "Step one: tea. Step two: requests. Step three: pretend step one was not two cups."]
    ],
    "admin-clients": [
      ["📸", "All your clients in one place. Like an Egyptian family photo — but everyone actually showed up."],
      ["👀", "Someone low on hours? Nudge gently — like an aunt asking \"so, when's the wedding?\""],
      ["💼", "Sort them, love them, invoice them."],
      ["🫣", "Who hasn't booked this week? Time for the famous Egyptian guilt-trip... politely."]
    ],
    "admin-client": [
      ["🤗", "Be nice to this one. They might bring their cousin, their neighbour and the neighbour's cousin."],
      ["🔮", "Check their hours before they ask. Mind-reading is a premium feature."],
      ["⚡", "Pro move: reply within the hour. Clients love that more than free koshary."]
    ],
    "admin-requests": [
      ["🏆", "Requests waiting! Confirm fast — that's what Egyptians call being \"gada'\" (a legend)."],
      ["💌", "Someone wants your time. Feels nice, right? Like getting invited to the good wedding."],
      ["🔥", "A clash means two people want you at the same time. Popular, ya basha."]
    ],
    "admin-chat": [
      ["✍️", "Reply like a pro, not like the relative who answers a 3-page message with \"ok\"."],
      ["🎙️", "Voice notes under 7 minutes, please. We're professionals here."],
      ["🚕", "A quick reply beats a perfect reply. Ask any Cairo taxi driver."]
    ],
    late: [
      ["🌙", "It's late! Even the koshary shops are thinking about closing. Go to sleep."],
      ["📞", "Working past midnight? Your mum is going to call. She knows. She always knows."]
    ],
    any: [
      ["🫖", "Life tip: if a plan has no tea break, it's not a plan."],
      ["🤲", "\"Insha'Allah\" from a client means maybe. From an Egyptian mum it means no."],
      ["💧", "Stay hydrated. Or do it the Egyptian way: tea, more tea, then complain you can't sleep."],
      ["🔊", "Egyptians don't whisper. Even our secrets come with surround sound."]
    ]
  };

  var who = "client", count = 0, lastAt = 0, lastLine = "", box = null, hideT = null, typeT = null, idleT = null, bottom = 24;
  var GAP = 22000, CAP = 9;
  function quiet() { try { return localStorage.getItem("quips") === "off"; } catch (e) { return false; } }
  function reduced() { return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

  function pick(ctx) {
    var h = new Date().getHours();
    if (who === "admin" && (h >= 23 || h < 5) && Math.random() < 0.4) ctx = "late";
    if (ctx === "hello" && Math.random() < 0.45) ctx = h < 12 ? "morning" : h >= 17 ? "evening" : ctx;
    var list = (LINES[ctx] || LINES.any).filter(function (l) { return l[1] !== lastLine; });
    if (Math.random() < 0.12) list = list.concat(LINES.any.filter(function (l) { return l[1] !== lastLine; }));
    // not the same line twice in a session for this context, when there are others left
    var seen = {}; try { seen = JSON.parse(sessionStorage.getItem("quips-seen") || "{}"); } catch (e) {}
    var fresh = list.filter(function (l) { return !seen[l[1]]; });
    var l = (fresh.length ? fresh : list)[Math.floor(Math.random() * (fresh.length || list.length))];
    seen[l[1]] = 1; try { sessionStorage.setItem("quips-seen", JSON.stringify(seen)); } catch (e) {}
    return l;
  }

  function css() {
    if (document.getElementById("quips-css")) return;
    var st = document.createElement("style"); st.id = "quips-css";
    st.textContent =
      ".qp{position:fixed;left:20px;bottom:var(--qp-b,24px);z-index:65;display:flex;align-items:flex-end;gap:10px;max-width:min(380px,calc(100vw - 110px));pointer-events:none;font-family:var(--font-ui,system-ui,sans-serif)}" +
      ".qp>*{pointer-events:auto}" +
      ".qp__me{position:relative;flex:none;width:54px;height:54px;border-radius:50%;background:radial-gradient(circle at 30% 25%,var(--qp-hi,#ffe3ee),var(--qp-mid,#ff8fb3) 70%);box-shadow:0 10px 24px -8px var(--qp-glow,rgba(224,69,123,.6));display:grid;place-items:center;transform:translateY(90px) scale(.4) rotate(-25deg);opacity:0;transition:transform .55s cubic-bezier(.2,1.6,.4,1),opacity .2s}" +
      ".qp__me img{width:48px;height:48px;object-fit:contain}" +
      ".qp__emo{position:absolute;right:-8px;top:-10px;font-size:1.35rem;transform:scale(0) rotate(-40deg);transition:transform .45s cubic-bezier(.2,1.8,.4,1) .35s;filter:drop-shadow(0 3px 4px rgba(0,0,0,.25))}" +
      ".qp__b{position:relative;background:var(--qp-bg,#fff);color:var(--qp-tx,#1f1a24);border-radius:20px 20px 20px 6px;padding:12px 34px 12px 14px;font-size:.9rem;line-height:1.45;font-weight:600;box-shadow:0 18px 40px -14px rgba(31,26,36,.45),0 0 0 1.5px var(--qp-ring,rgba(255,92,138,.35));transform-origin:0 100%;transform:scale(.3) translateY(20px);opacity:0;transition:transform .45s cubic-bezier(.2,1.5,.4,1) .12s,opacity .2s .12s;overflow:hidden}" +
      ".qp__b small{display:block;font-size:.66rem;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:var(--qp-ac,#e0457b);margin-bottom:3px}" +
      ".qp__t:after{content:'';display:inline-block;width:2px;height:1em;margin-left:2px;vertical-align:-2px;background:var(--qp-ac,#e0457b);animation:qp-blink .8s steps(1) infinite}" +
      ".qp.is-done .qp__t:after{display:none}" +
      ".qp__x{position:absolute;top:6px;right:6px;width:24px;height:24px;border:0;border-radius:50%;background:transparent;color:var(--qp-mt,#a39aa8);cursor:pointer;font-size:.8rem}" +
      ".qp__x:hover{background:var(--qp-soft,#fbe4ec);color:var(--qp-ac,#e0457b)}" +
      ".qp__q{display:block;margin-top:6px;border:0;background:none;padding:0;color:var(--qp-mt,#a39aa8);font:700 .7rem var(--font-ui,system-ui);cursor:pointer}" +
      ".qp__q:hover{color:var(--qp-ac,#e0457b);text-decoration:underline}" +
      ".qp__bar{position:absolute;left:0;bottom:0;height:3px;background:linear-gradient(90deg,var(--qp-mid,#ff8fb3),var(--qp-ac,#e0457b));width:100%;transform-origin:0 50%}" +
      ".qp.is-on .qp__me{transform:none;opacity:1;animation:qp-bob 2.6s ease-in-out .6s infinite}" +
      ".qp.is-on .qp__emo{transform:none;animation:qp-wig 1.4s ease-in-out .9s 2}" +
      ".qp.is-on .qp__b{transform:none;opacity:1}" +
      ".qp.is-out .qp__b{transform:scale(.6) translateY(10px);opacity:0;transition-delay:0s}" +
      ".qp.is-out .qp__me{transform:translateY(90px) scale(.4) rotate(20deg);opacity:0;animation:none;transition:transform .4s ease-in .1s,opacity .3s .15s}" +
      ".qp__spark{position:absolute;width:7px;height:7px;border-radius:50%;left:27px;top:27px;opacity:0}" +
      ".qp.is-on .qp__spark{animation:qp-spark .9s cubic-bezier(.2,.8,.3,1) .45s forwards}" +
      "@keyframes qp-bob{0%,100%{transform:translateY(0)}50%{transform:translateY(-5px) rotate(-3deg)}}" +
      "@keyframes qp-wig{0%,100%{transform:rotate(0)}25%{transform:rotate(-18deg) scale(1.15)}75%{transform:rotate(14deg) scale(1.1)}}" +
      "@keyframes qp-blink{50%{opacity:0}}" +
      "@keyframes qp-spark{0%{opacity:1;transform:translate(0,0) scale(1)}100%{opacity:0;transform:translate(var(--dx),var(--dy)) scale(.3)}}" +
      "@media (prefers-reduced-motion:reduce){.qp *{animation:none!important;transition:opacity .2s!important;transform:none!important}}" +
      "@media (max-width:760px){.qp{left:12px;max-width:calc(100vw - 24px)}.qp__me{width:44px;height:44px}.qp__me img{width:38px;height:38px}}";
    document.head.appendChild(st);
  }

  function tr(en, ar) { return window.T ? window.T(en, ar) : en; }
  function hide() {
    if (!box) return;
    var b = box; box = null; clearTimeout(hideT); clearInterval(typeT);
    b.classList.add("is-out"); setTimeout(function () { b.remove(); }, 500);
  }

  function show(line) {
    css(); hide();
    var el = document.createElement("div"); el.className = "qp"; el.setAttribute("role", "status");
    el.style.setProperty("--qp-b", bottom + "px");
    var sparks = "", cols = ["#ff8fb3", "#ffd166", "#7dd3fc", "#c4b5fd", "#86efac", "#e0457b"];
    for (var i = 0; i < 8; i++) { var a = i / 8 * Math.PI * 2; sparks += '<i class="qp__spark" style="background:' + cols[i % cols.length] + ";--dx:" + Math.round(Math.cos(a) * 46) + "px;--dy:" + Math.round(Math.sin(a) * 46) + 'px"></i>'; }
    el.innerHTML = '<div class="qp__me">' + sparks + '<img src="/assets/ahmed-logo-192.png" alt="" /><span class="qp__emo">' + line[0] + "</span></div>" +
      '<div class="qp__b"><small>' + (who === "admin" ? "Ya basha" : "Ahmed says") + '</small><span class="qp__t"></span>' +
      '<button type="button" class="qp__q">🤫 ' + tr("Quiet please", "كفاية كده") + '</button><button type="button" class="qp__x" aria-label="' + tr("Close", "اقفل") + '">✕</button><i class="qp__bar"></i></div>';
    document.body.appendChild(el); box = el;
    el.querySelector(".qp__x").onclick = hide;
    el.querySelector(".qp__q").onclick = function () { try { localStorage.setItem("quips", "off"); } catch (e) {} hide(); };
    requestAnimationFrame(function () { requestAnimationFrame(function () { el.classList.add("is-on"); }); });
    // type the line out
    var t = el.querySelector(".qp__t"), text = line[1], n = 0, life = Math.max(6500, text.length * 75);
    if (reduced()) { t.textContent = text; el.classList.add("is-done"); }
    else setTimeout(function () {
      typeT = setInterval(function () { n += 2; t.textContent = text.slice(0, n); if (n >= text.length) { clearInterval(typeT); el.classList.add("is-done"); } }, 28);
    }, 420);
    var bar = el.querySelector(".qp__bar");
    bar.animate ? bar.animate([{ transform: "scaleX(1)" }, { transform: "scaleX(0)" }], { duration: life, easing: "linear", fill: "forwards" }) : null;
    var pause = false;
    el.onmouseenter = function () { pause = true; clearTimeout(hideT); bar.getAnimations && bar.getAnimations().forEach(function (a) { a.pause(); }); };
    el.onmouseleave = function () { pause = false; hideT = setTimeout(hide, 2500); bar.getAnimations && bar.getAnimations().forEach(function (a) { a.play(); }); };
    hideT = setTimeout(function () { if (!pause) hide(); }, life);
  }

  var Quips = {
    LINES: LINES,
    init: function (o) {
      o = o || {}; who = o.who || who; bottom = o.bottom || bottom;
      // after a quiet spell, a line from the idle list
      var arm = function () { clearTimeout(idleT); idleT = setTimeout(function () { if (!document.hidden) Quips.say("idle"); arm(); }, o.idleMs || 150000); };
      // idle: false — a page that wants only the lines it asks for (the admin: one on Home per visit)
      if (o.idle === false) return;
      ["pointerdown", "keydown", "scroll"].forEach(function (e) { window.addEventListener(e, arm, { passive: true }); });
      arm();
    },
    /* say a line for this context; force skips the gap (still respects quiet and the cap) */
    say: function (ctx, force) {
      if (quiet() || document.hidden) return;
      var now = Date.now();
      if (count >= CAP) return;
      if (!force && now - lastAt < GAP) return;
      lastAt = now; count++;
      var l = pick(ctx); lastLine = l[1];
      setTimeout(function () { show(l); }, force ? 250 : 700);
    },
    on: function () { try { localStorage.removeItem("quips"); } catch (e) {} },
    hide: hide
  };
  window.Quips = Quips;
})();
