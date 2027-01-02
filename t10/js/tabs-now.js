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
