/* Motion for the clients pages (owner, 2026-12-21: "a lot of motion graphics in clients").
   Small, shared by the admin page and the client's page. Everything here is decoration:
   with "reduce motion" switched on it does nothing and the page looks the same, only still. */
(function () {
  "use strict";
  var still = function () { return window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches; };

  /* a number that counts up to its value: "12.5h", "1,800 AED", "3" — the text around the number stays */
  function countUp(el, ms) {
    if (!el || still()) return;
    var txt = el.textContent, m = txt.match(/-?[\d,]*\.?\d+/);
    if (!m) return;
    var raw = m[0], end = Number(raw.replace(/,/g, "")), dec = (raw.split(".")[1] || "").length, comma = raw.indexOf(",") >= 0;
    if (!isFinite(end) || end === 0) return;
    var pre = txt.slice(0, m.index), post = txt.slice(m.index + raw.length), t0 = performance.now(), dur = ms || 750;
    var fmt = function (v) { var s = v.toFixed(dec); return comma ? Number(s).toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec }) : s; };
    el.classList.add("mo-counting");
    (function step(now) {
      var k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      el.textContent = pre + fmt(end * e) + post;
      if (k < 1) requestAnimationFrame(step); else { el.textContent = txt; el.classList.remove("mo-counting"); }
    })(t0);
  }

  /* a little burst of colour from a button: a lesson booked, hours added, a request confirmed */
  var COLORS = ["#ff7a59", "#ffc46b", "#5eead4", "#60a5fa", "#c084fc", "#f472b6"];
  function burst(from, n) {
    if (still() || !document.body.animate) return;
    var r = from && from.getBoundingClientRect ? from.getBoundingClientRect() : { left: innerWidth / 2, top: innerHeight / 2, width: 0, height: 0 };
    var x = r.left + r.width / 2, y = r.top + r.height / 2;
    for (var i = 0; i < (n || 22); i++) {
      var d = document.createElement("i"), a = Math.random() * Math.PI * 2, v = 60 + Math.random() * 90, s = 5 + Math.random() * 6;
      d.className = "mo-dot";
      d.style.cssText = "left:" + x + "px;top:" + y + "px;width:" + s + "px;height:" + s + "px;background:" + COLORS[i % COLORS.length] + (i % 3 ? "" : ";border-radius:2px");
      document.body.appendChild(d);
      d.animate([
        { transform: "translate(-50%,-50%) scale(1)", opacity: 1 },
        { transform: "translate(calc(-50% + " + Math.cos(a) * v + "px), calc(-50% + " + (Math.sin(a) * v + 40) + "px)) scale(.4) rotate(" + (Math.random() * 360) + "deg)", opacity: 0 },
      ], { duration: 700 + Math.random() * 400, easing: "cubic-bezier(.2,.7,.3,1)" }).onfinish = (function (el) { return function () { el.remove(); }; })(d);
    }
  }

  /* a ripple where the finger or pointer touched */
  function ripple(ev) {
    var b = ev.target.closest && ev.target.closest(".quick__b, .btn--primary, .btn--hero, .pt-btn--main, .mo-ripple");
    if (!b || still()) return;
    var r = b.getBoundingClientRect(), s = Math.max(r.width, r.height) * 2.2, w = document.createElement("span");
    w.className = "mo-wave";
    w.style.cssText = "width:" + s + "px;height:" + s + "px;left:" + (ev.clientX - r.left - s / 2) + "px;top:" + (ev.clientY - r.top - s / 2) + "px";
    if (getComputedStyle(b).position === "static") b.style.position = "relative";
    b.classList.add("mo-clip");
    b.appendChild(w);
    setTimeout(function () { w.remove(); }, 650);
  }
  document.addEventListener("pointerdown", ripple, { passive: true });

  /* a pill that slides under the chosen tab of a segmented control */
  function pill(seg) {
    if (!seg) return;
    var p = seg.querySelector(".mo-pill");
    if (!p) { p = document.createElement("i"); p.className = "mo-pill"; p.setAttribute("aria-hidden", "true"); seg.insertBefore(p, seg.firstChild); seg.classList.add("mo-seg"); }
    var on = seg.querySelector('[aria-pressed="true"]');
    if (!on || !on.offsetWidth) { p.style.opacity = "0"; return; }
    p.style.opacity = "1";
    p.style.width = on.offsetWidth + "px";
    p.style.transform = "translateX(" + (on.offsetLeft - seg.scrollLeft) + "px)";
  }

  /* run an entrance again on elements that are already on the page (a tab opened, a filter changed) */
  function enter(list, cls) {
    if (still()) return;
    Array.prototype.forEach.call(list || [], function (el, i) {
      el.classList.remove(cls || "mo-in"); void el.offsetWidth;
      el.style.animationDelay = Math.min(i, 10) * 45 + "ms";
      el.classList.add(cls || "mo-in");
    });
  }

  /* things come in as they scroll into view */
  var io = "IntersectionObserver" in window ? new IntersectionObserver(function (es) {
    es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add("mo-seen"); io.unobserve(e.target); } });
  }, { rootMargin: "0px 0px -40px 0px" }) : null;
  function reveal(list) {
    if (!io || still()) return;
    Array.prototype.forEach.call(list || [], function (el) { if (!el.classList.contains("mo-seen")) { el.classList.add("mo-reveal"); io.observe(el); } });
  }

  window.Motion = { countUp: countUp, burst: burst, pill: pill, enter: enter, reveal: reveal, still: still };
})();
