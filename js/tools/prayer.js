/* prayer.js — prayer times worked out in the browser from where you are
   (owner, 2026-11-21: "get real time of salah depending on my location now").
   No outside service: the sun's position for the day and place gives each time,
   the same sums prayer apps use (praytimes.org method). Accurate to a minute or two.

   Method by country (from the device's time zone, which tracks where you are):
     UAE   (Asia/Dubai)   Fajr 18.2°, Isha 18.2°, Dhuhr +3 min, Maghrib +3 min (Awqaf / "Dubai")
     Egypt (Africa/Cairo) Fajr 19.5°, Isha 17.5°                (Egyptian General Authority)
     else                 Fajr 18°,   Isha 17°                  (Muslim World League)
   Asr: shadow = object + its noon shadow (Shafi'i / the majority).

   window.Prayer.times(date "YYYY-MM-DD", lat, lng, region?) ->
     { region, fajr, sunrise, dhuhr, asr, maghrib, isha }   each "HH:MM" in the device's local time */
(function () {
  "use strict";
  var RAD = Math.PI / 180, DEG = 180 / Math.PI;
  var sin = function (d) { return Math.sin(d * RAD); }, cos = function (d) { return Math.cos(d * RAD); }, tan = function (d) { return Math.tan(d * RAD); };
  var asin = function (x) { return Math.asin(x) * DEG; }, acos = function (x) { return Math.acos(Math.max(-1, Math.min(1, x))) * DEG; };
  var atan2 = function (y, x) { return Math.atan2(y, x) * DEG; }, acot = function (x) { return Math.atan(1 / x) * DEG; };
  var fix = function (a, b) { a = a - b * Math.floor(a / b); return a < 0 ? a + b : a; };

  var METHODS = {
    uae: { fajr: 18.2, isha: 18.2, adj: { dhuhr: 3, maghrib: 3 } },
    egypt: { fajr: 19.5, isha: 17.5, adj: {} },
    mwl: { fajr: 18, isha: 17, adj: {} },
  };

  function regionOf() {
    var tz = "";
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) {}
    if (tz === "Asia/Dubai") return "uae";
    if (tz === "Africa/Cairo") return "egypt";
    return "mwl";
  }

  function julian(y, m, d) {
    if (m <= 2) { y -= 1; m += 12; }
    var A = Math.floor(y / 100), B = 2 - A + Math.floor(A / 4);
    return Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + d + B - 1524.5;
  }

  function sun(jd) {
    var D = jd - 2451545.0;
    var g = fix(357.529 + 0.98560028 * D, 360), q = fix(280.459 + 0.98564736 * D, 360);
    var L = fix(q + 1.915 * sin(g) + 0.020 * sin(2 * g), 360), e = 23.439 - 0.00000036 * D;
    var RA = fix(atan2(cos(e) * sin(L), cos(L)) / 15, 24);
    return { decl: asin(sin(e) * sin(L)), eqt: q / 15 - RA };
  }

  function times(date, lat, lng, region) {
    region = region || regionOf();
    var M = METHODS[region] || METHODS.mwl;
    var p = String(date).split("-").map(Number);
    var jd = julian(p[0], p[1], p[2]) - lng / (15 * 24);
    var noon = function (t) { return fix(12 - sun(jd + t).eqt, 24); };
    var angleTime = function (angle, t, before) {
      var s = sun(jd + t), n = noon(t);
      var x = acos((-sin(angle) - sin(s.decl) * sin(lat)) / (cos(s.decl) * cos(lat))) / 15;
      return n + (before ? -x : x);
    };
    var asrTime = function (t) {
      var s = sun(jd + t);
      return angleTime(-acot(1 + tan(Math.abs(lat - s.decl))), t);
    };
    // two passes: a first guess of each time, then again using that guess
    var t = { fajr: 5, sunrise: 6, dhuhr: 12, asr: 13, maghrib: 18, isha: 18 };
    for (var i = 0; i < 2; i++) {
      var d = {}; for (var k in t) d[k] = t[k] / 24;
      t = {
        fajr: angleTime(M.fajr, d.fajr, true),
        sunrise: angleTime(0.833, d.sunrise, true),
        dhuhr: noon(d.dhuhr),
        asr: asrTime(d.asr),
        maghrib: angleTime(0.833, d.maghrib),
        isha: angleTime(M.isha, d.isha),
      };
    }
    // apparent sun time -> the clock on this device for that day
    var tz = -new Date(p[0], p[1] - 1, p[2], 12).getTimezoneOffset() / 60;
    var out = { region: region };
    for (var key in t) {
      var h = t[key] + tz - lng / 15 + (M.adj[key] || 0) / 60;
      // rounded up (never call a prayer before its time), except sunrise: the end of Fajr, rounded down
      var m = fix(h, 24) * 60, mins = (key === "sunrise" ? Math.floor(m) : Math.ceil(m - 0.05)) % 1440;
      out[key] = String(Math.floor(mins / 60)).padStart(2, "0") + ":" + String(mins % 60).padStart(2, "0");
    }
    return out;
  }

  /* ---------- shared by /time (time.js), My week and /now (week.js) ----------
     One place, one iqama rule and one set of times for every page, so two open tabs show the same day.

     Prayer.place()             the place to pray by, right now, without asking the phone: the saved one
                                ("time-prayer-loc") when it was found in the region this device's clock is in,
                                else that region's capital. time.js asks the phone for a fresh one on top.
     Prayer.settings()          the iqama waits: the saved ones for the place's country, else that country's usual
     Prayer.cached(date, place) that day's times from AlAdhan when this device already has them, else null
     Prayer.timesFor(date, place) -> Promise of { fajr … isha "HH:MM", source, method }: AlAdhan asked for this
                                device's own time zone (so its times are on the same clock as Prayer.times),
                                kept per day, place and zone; no network → Prayer.times. */
  var CAPITAL = { uae: { lat: 25.2048, lng: 55.2708, name: "Dubai", cc: "AE" }, egypt: { lat: 30.0444, lng: 31.2357, name: "Cairo", cc: "EG" }, mwl: { lat: 21.4225, lng: 39.8262, name: "Makkah", cc: "SA" } };
  var REGION_CC = { uae: "AE", egypt: "EG", mwl: "*" };
  // each country's usual wait from adhan to iqama (by country code); "" = Jumu'ah at Dhuhr's adhan
  var IQAMA_DEFAULT = {
    AE: { fajr: 20, dhuhr: 20, asr: 20, maghrib: 5, isha: 20, jumuah: "12:45" },
    EG: { fajr: 20, dhuhr: 10, asr: 10, maghrib: 7, isha: 10, jumuah: "" },
    SA: { fajr: 25, dhuhr: 20, asr: 20, maghrib: 10, isha: 20, jumuah: "" },
    "*": { fajr: 20, dhuhr: 15, asr: 15, maghrib: 10, isha: 15, jumuah: "" },
  };
  var TIMES_KEY = "time-prayer-times";
  function lsGet(k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function deviceZone() { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) { return ""; } }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function isoOf(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  // two decimals (about a kilometre): all prayer times need, never an address
  function coarse(x) { return Math.round(Number(x) * 100) / 100; }

  // a place saved by an older version (4 decimals, the street address in `full`): kept as 2 decimals and the city only
  (function scrub() {
    var s = lsGet("time-prayer-loc"); if (!s || typeof s !== "object") return;
    var ch = false;
    if (s.full != null) { delete s.full; ch = true; if (typeof s.name === "string") { var parts = s.name.split(/\s*[,،]\s*/).filter(Boolean); if (parts.length > 1) s.name = parts[parts.length - 1]; } }
    ["lat", "lng"].forEach(function (k) { if (isFinite(+s[k]) && s[k] !== null && coarse(s[k]) !== +s[k]) { s[k] = coarse(s[k]); ch = true; } });
    if (ch) lsSet("time-prayer-loc", s);
  })();
  function capitalOf(region) { return Object.assign({ region: region, guess: true }, CAPITAL[region] || CAPITAL.uae); }
  function place() {
    var saved = lsGet("time-prayer-loc"), region = regionOf();
    var ok = saved && saved.region === region && isFinite(+saved.lat) && isFinite(+saved.lng) && saved.lat !== null && saved.lng !== null;
    return ok ? saved : capitalOf(region);
  }
  // the country the iqama rule follows: the place found (when it is the one in use: same region as the clock), else
  // your clock's country
  function placeCC() {
    var loc = lsGet("time-prayer-loc");
    if (loc && loc.cc && loc.region === regionOf()) return loc.cc;
    return REGION_CC[regionOf()] || "*";
  }
  function settings() {
    var region = placeCC();
    var saved = lsGet("time-prayer") || {};
    var d = IQAMA_DEFAULT[region] || IQAMA_DEFAULT["*"];
    var mine = saved[region] || {};
    var out = { region: region, on: saved.on !== false, azkar: saved.azkar > 0 ? saved.azkar : 15 };
    ["fajr", "dhuhr", "asr", "maghrib", "isha"].forEach(function (k) { out[k] = mine[k] != null ? mine[k] : d[k]; });
    out.jumuah = mine.jumuah != null ? mine.jumuah : d.jumuah;
    return out;
  }

  // "HH:MM" on the clock of time zone `zone` on `date` → the same moment on this device's clock
  function zoneOffset(zone, ms) {
    var f = new Intl.DateTimeFormat("en-GB", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
    var o = {}; f.formatToParts(new Date(ms)).forEach(function (p) { o[p.type] = p.value; });
    return Date.UTC(+o.year, +o.month - 1, +o.day, +o.hour % 24, +o.minute) - Math.floor(ms / 60000) * 60000;
  }
  function toDevice(date, hm, zone) {
    var p = String(date).split("-").map(Number), h = String(hm).split(":").map(Number);
    var guess = Date.UTC(p[0], p[1] - 1, p[2], h[0], h[1]), at = guess - zoneOffset(zone, guess);
    at = guess - zoneOffset(zone, at);
    var d = new Date(at);
    return pad(d.getHours()) + ":" + pad(d.getMinutes());
  }

  function cacheId(date, pl) { return date + "|" + (+pl.lat).toFixed(2) + "," + (+pl.lng).toFixed(2) + "|" + deviceZone(); }
  function cached(date, pl) { var c = lsGet(TIMES_KEY) || {}; return (pl && c[cacheId(date, pl)]) || null; }
  function getJSON(url, ms) {
    var ctl = window.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctl) ctl.abort(); }, ms || 6000);
    return fetch(url, ctl ? { signal: ctl.signal } : {}).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .finally(function () { clearTimeout(timer); });
  }
  var asking = {};
  function timesFor(date, pl) {
    pl = pl || place();
    var id = cacheId(date, pl), hit = cached(date, pl);
    if (hit) return Promise.resolve(hit);
    if (asking[id]) return asking[id];
    var zone = deviceZone(), d = String(date).split("-");
    asking[id] = getJSON("https://api.aladhan.com/v1/timings/" + d[2] + "-" + d[1] + "-" + d[0] + "?latitude=" + coarse(pl.lat) + "&longitude=" + coarse(pl.lng) +
      (zone ? "&timezonestring=" + encodeURIComponent(zone) : ""))
      .then(function (r) {
        var t = r.data.timings, meta = r.data.meta || {}, hm = function (x) { return String(x).slice(0, 5); };
        // AlAdhan answers on the clock of the zone it used; anything else is moved onto this device's clock
        var mv = zone && meta.timezone && meta.timezone !== zone ? function (x) { return toDevice(date, hm(x), meta.timezone); } : hm;
        var out = { fajr: mv(t.Fajr), sunrise: mv(t.Sunrise), dhuhr: mv(t.Dhuhr), asr: mv(t.Asr), maghrib: mv(t.Maghrib), isha: mv(t.Isha),
          source: "AlAdhan", method: ((meta.method && meta.method.name) || "").replace(/\s*\(experimental\)/i, "").replace(/^Dubai$/, "UAE") };
        if (!/^\d\d:\d\d$/.test(out.fajr)) throw new Error("bad times");
        var cache = lsGet(TIMES_KEY) || {}, cut = new Date(); cut.setHours(12, 0, 0, 0); cut.setDate(cut.getDate() - 2); cut = isoOf(cut);
        Object.keys(cache).forEach(function (k) { if (k.slice(0, 10) < cut) delete cache[k]; });
        cache[id] = out; lsSet(TIMES_KEY, cache);
        return out;
      })
      .catch(function () {
        var pt = times(date, pl.lat, pl.lng);
        pt.source = "device"; pt.method = "";
        return pt;
      })
      .finally(function () { delete asking[id]; });
    return asking[id];
  }

  window.Prayer = { times: times, regionOf: regionOf, METHODS: METHODS, CAPITAL: CAPITAL, REGION_CC: REGION_CC, IQAMA_DEFAULT: IQAMA_DEFAULT,
    place: place, settings: settings, placeCC: placeCC, cached: cached, timesFor: timesFor, coarse: coarse, toDevice: toDevice };
})();
