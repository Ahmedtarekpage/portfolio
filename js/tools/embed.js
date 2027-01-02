/* (owner, 2027-01-02) /time is the 18 Nov 2026 page again, and its Now and My week tabs show today's pages inside it
   (/now and /time2#week). Opened with ?embed=1 a page drops its own frame (side bar, header, tabs), so only the
   part itself shows. Loaded in the head, before the page draws. */
(function () {
  if (!/[?&]embed=1\b/.test(location.search) || window.top === window) return;
  document.documentElement.classList.add("is-embed");
  var st = document.createElement("style");
  st.textContent = ".is-embed .t-side, .is-embed .t-side__shade, .is-embed .t-side__open, .is-embed .topbar, .is-embed #tabbar, .is-embed .g-fab," +
    " .is-embed .skip-link, .is-embed .chat-fab { display: none !important; }" +
    " .is-embed body, .is-embed .wrap { padding-top: 0 !important; margin-top: 0 !important; }" +
    " .is-embed .wrap { display: block !important; max-width: none !important; } .is-embed .wrap > * { grid-column: auto !important; }";
  document.head.appendChild(st);
  // links that leave the part open in the whole window, not inside the tab
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("a[href]");
    if (a && !a.target && a.origin === location.origin && !/^#/.test(a.getAttribute("href"))) { e.preventDefault(); window.top.location.href = a.href; }
  }, true);
})();
