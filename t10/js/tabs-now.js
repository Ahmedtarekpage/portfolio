/* (owner, 2027-01-02) the 18 Nov Time page with today's Now and My week: each tab shows that page inside it,
   loaded the first time the tab opens (js/tools/embed.js takes their frame off) */
(function () {
  var SRC = { now: "/now?embed=1", week: "/time2?embed=1#week" };
  function fill(name) {
    var f = document.querySelector('.tabpanel[data-tabpanel="' + name + '"] iframe');
    if (f && !f.getAttribute("src")) f.setAttribute("src", SRC[name]);
  }
  document.getElementById("tabbar").addEventListener("click", function (ev) {
    var b = ev.target.closest(".tab"); if (b && SRC[b.dataset.tab]) fill(b.dataset.tab);
  });
  // a link or the last visit opened on one of them
  var h = (location.hash || "").slice(1), last = ""; try { last = localStorage.getItem("time-tab") || ""; } catch (e) {}
  var go = SRC[h] ? h : SRC[last] ? last : "";
  // after the page has signed in and put back its own last tab
  if (go) { var n = 0, t = setInterval(function () {
    var b = document.querySelector('#tabbar [data-tab="' + go + '"]');
    if (++n > 50 || (b && b.offsetParent)) { clearInterval(t); if (b) setTimeout(function () { b.click(); }, 250); }
  }, 200); }
  // the hash changed on this page (a link to /time#week while here)
  window.addEventListener("hashchange", function () {
    var k = (location.hash || "").slice(1), b = document.querySelector('#tabbar [data-tab="' + k + '"]');
    if (b) b.click();
  });
})();

/* (owner, 2027-01-02) the tabs are put in any order by dragging them (mouse, or a finger held a moment on the phone);
   the order is kept on this device */
(function () {
  var bar = document.getElementById("tabbar"); if (!bar) return;
  var KEY = "time-tab-order";
  try { var saved = JSON.parse(localStorage.getItem(KEY) || "[]"); saved.forEach(function (k) { var b = bar.querySelector('[data-tab="' + k + '"]'); if (b) bar.appendChild(b); }); } catch (e) {}
  // a tab that is new since the order was saved stays where the page put it
  function keep() { try { localStorage.setItem(KEY, JSON.stringify([].map.call(bar.querySelectorAll(".tab"), function (b) { return b.dataset.tab; }))); } catch (e) {} }
  var drag = null, moved = false, hold = null, sx = 0, sy = 0;
  bar.addEventListener("pointerdown", function (e) {
    var b = e.target.closest(".tab"); if (!b || e.button > 0) return;
    sx = e.clientX; sy = e.clientY; moved = false;
    var start = function () { drag = b; b.classList.add("is-drag"); bar.classList.add("is-sorting"); try { b.setPointerCapture(e.pointerId); } catch (x) {} if (navigator.vibrate) try { navigator.vibrate(8); } catch (x) {} };
    if (e.pointerType === "mouse") drag = null, hold = b; else hold = setTimeout(start, 350);
    bar._start = start;
  });
  bar.addEventListener("pointermove", function (e) {
    if (!drag && hold && typeof hold !== "number" && Math.hypot(e.clientX - sx, e.clientY - sy) > 6) { bar._start(); hold = null; }
    if (typeof hold === "number" && Math.hypot(e.clientX - sx, e.clientY - sy) > 10) { clearTimeout(hold); hold = null; }
    if (!drag) return;
    e.preventDefault(); moved = true;
    var over = document.elementFromPoint(e.clientX, e.clientY), t = over && over.closest && over.closest("#tabbar .tab");
    if (!t || t === drag) return;
    var r = t.getBoundingClientRect(), after = r.top + r.height < e.clientY ? true : r.bottom < e.clientY ? true : e.clientY < r.top ? false : e.clientX > r.left + r.width / 2;
    bar.insertBefore(drag, after ? t.nextSibling : t);
  });
  function end() {
    if (typeof hold === "number") clearTimeout(hold); hold = null;
    if (!drag) return;
    drag.classList.remove("is-drag"); bar.classList.remove("is-sorting"); drag = null;
    if (moved) { keep(); bar._justMoved = Date.now(); }
  }
  bar.addEventListener("pointerup", end); bar.addEventListener("pointercancel", end);
  // a drag is not a tap: the tab under the finger does not open
  bar.addEventListener("click", function (e) { if (bar._justMoved && Date.now() - bar._justMoved < 400) { e.stopPropagation(); e.preventDefault(); } }, true);
  bar.addEventListener("contextmenu", function (e) { if (e.target.closest(".tab")) e.preventDefault(); });
})();

/* (owner, 2027-01-02) the 3 parts of the day (morning, work, free time): a tap opens that part of
   today's Today in a popup (/time2 shows only that part; js/tools/embed.js) */
(function () {
  var dlg = document.getElementById("partDialog"); if (!dlg) return;
  var f = dlg.querySelector("iframe"), h = document.getElementById("partDialogTitle");
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest(".t10-part"); if (!b) return;
    h.textContent = b.querySelector(".t10-part__ico").textContent + " " + b.querySelector("b").textContent;
    var src = "/time2?embed=1&part=" + b.dataset.part + "#today";
    if (f.getAttribute("src") !== src) f.setAttribute("src", src);
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute("open", "");
  });
  document.getElementById("partDialogClose").addEventListener("click", function () { dlg.close(); });
  dlg.addEventListener("click", function (e) { if (e.target === dlg) dlg.close(); });   // a tap outside the popup
})();
