/* 📞 A phone number with its country code from a drop-down (owner, 2026-12-03: "who wants money from me
   has to have their number with a country-code drop-down"). Used by Floosy's debt contacts (📇) and the
   estate panel's trusted people. Stored as "+20 1001234567".
   window.PhoneCC = { select(attrs, code), split(phone, fallback) -> { cc, num }, join(cc, num) } */
(function () {
  "use strict";
  var LIST = [
    ["+20", "🇪🇬", "مصر"], ["+971", "🇦🇪", "الإمارات"], ["+966", "🇸🇦", "السعودية"], ["+965", "🇰🇼", "الكويت"],
    ["+974", "🇶🇦", "قطر"], ["+973", "🇧🇭", "البحرين"], ["+968", "🇴🇲", "عُمان"], ["+962", "🇯🇴", "الأردن"],
    ["+961", "🇱🇧", "لبنان"], ["+964", "🇮🇶", "العراق"], ["+963", "🇸🇾", "سوريا"], ["+970", "🇵🇸", "فلسطين"],
    ["+249", "🇸🇩", "السودان"], ["+218", "🇱🇾", "ليبيا"], ["+216", "🇹🇳", "تونس"], ["+213", "🇩🇿", "الجزائر"],
    ["+212", "🇲🇦", "المغرب"], ["+90", "🇹🇷", "تركيا"], ["+44", "🇬🇧", "بريطانيا"], ["+1", "🇺🇸", "أمريكا / كندا"],
    ["+49", "🇩🇪", "ألمانيا"], ["+33", "🇫🇷", "فرنسا"], ["+39", "🇮🇹", "إيطاليا"], ["+91", "🇮🇳", "الهند"],
    ["+92", "🇵🇰", "باكستان"], ["+63", "🇵🇭", "الفلبين"], ["+60", "🇲🇾", "ماليزيا"], ["+61", "🇦🇺", "أستراليا"],
  ];
  var BY_LEN = LIST.map(function (x) { return x[0]; }).sort(function (a, b) { return b.length - a.length; });
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

  /** "+20 100 123" / "0020100123" / "+20100123" -> { cc: "+20", num: "100123" } */
  function split(phone, fallback) {
    var p = String(phone || "").trim().replace(/^00/, "+");
    var digits = p.replace(/[^\d+]/g, "");
    if (digits.charAt(0) === "+") {
      for (var i = 0; i < BY_LEN.length; i++) if (digits.indexOf(BY_LEN[i]) === 0) return { cc: BY_LEN[i], num: digits.slice(BY_LEN[i].length) };
      return { cc: fallback || "+20", num: digits.slice(1) };
    }
    return { cc: fallback || "+20", num: digits };
  }
  /** the country code and the local number -> "+20 1001234567" (a leading 0 of the local number goes) */
  function join(cc, num) {
    var n = String(num || "").replace(/\D/g, "").replace(/^0+/, "");
    return n ? (cc || "+20") + " " + n : "";
  }
  function select(attrs, code) {
    return '<select ' + (attrs || "") + ' aria-label="كود الدولة" dir="ltr">' + LIST.map(function (x) {
      return '<option value="' + x[0] + '"' + (x[0] === code ? " selected" : "") + ">" + x[1] + " " + x[0] + " " + esc(x[2]) + "</option>";
    }).join("") + "</select>";
  }
  window.PhoneCC = { list: LIST, split: split, join: join, select: select };
})();
