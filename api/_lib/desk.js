// Product desk — the private bug/request inbox at /desk.
//
// Like the finance planner, the page keeps its whole state as one JSON
// document, so the server only hands it back, takes a new one, and refuses to
// let one open tab overwrite a newer save from another device.
//
// It lives behind api/ideas.js because api/ is at the 12-function limit (see
// README, "Things that have bitten us").
//
//   GET /api/ideas?desk=data  -> the document (raw JSON body), X-Rev header;
//                                404 + {} before the first save
//   PUT /api/ideas?desk=data  -> save; needs If-Match: <rev>, else 409 + the
//                                current document so the tab can adopt it
//   GET /api/ideas?desk=defaults -> the default week My week is built from
//                                (week-default.js); kept here, not in the page
//
// The contract with the page (js/tools/desk.js) and /time (js/tools/week.js):
//   products[].statsUrl  non-empty -> read from there; "" or null -> disconnected,
//                        never read; key missing -> an older save: the owner's
//                        default address for that id (OWN_ADDRESS), if any
//   products[].statsKey  never sent to the page; GET gives hasKey: true instead.
//                        A PUT without the field keeps the stored key, "" clears
//                        it, a new value is stored sealed (util.js seal)
//   PUT errors           400 { error: "bad_doc", why }, 413 { error: "too_big" },
//                        409 + the current document (statsKey stripped)
//   pull                 502 { error } when the product sends neither number
//
// The table is created here, lazily, the same way finance does it.
import { createHash, timingSafeEqual } from "node:crypto";
import dns from "node:dns/promises";
import { isIP } from "node:net";
import { json, seal, unseal } from "./util.js";
import { weekDefaults } from "./week-default.js";

// Tickets can carry screenshots, shrunk in the browser. The ceiling stays under
// the 4.5 MB a single request to a function may carry.
const MAX_BYTES = 4_000_000;

let _ready = null;
function ensure(sql) {
  if (!_ready) {
    _ready = (async () => {
      await sql`CREATE TABLE IF NOT EXISTS desk_state (
        id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
        data JSONB NOT NULL,
        rev BIGINT NOT NULL DEFAULT 1,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`;
    })().catch((err) => { _ready = null; throw err; });
  }
  return _ready;
}

// A product's statsKey never leaves the server: the page gets hasKey: true in its place.
// The rest of the document goes back exactly as saved.
function forPage(data) {
  if (!data || typeof data !== "object" || !Array.isArray(data.products)) return data;
  return {
    ...data,
    products: data.products.map((p) => {
      if (!p || typeof p !== "object") return p;
      const { statsKey, hasKey, ...rest } = p;
      return statsKey ? { ...rest, hasKey: true } : rest;
    }),
  };
}

function sendDoc(res, status, row) {
  res.setHeader("X-Rev", String(row.rev));
  res.setHeader("Cache-Control", "private, no-store");
  return res.status(status).json(forPage(row.data));
}

/**
 * Keys on an incoming save, against what is stored (the page never has them):
 *   no statsKey field   -> the stored key for that product id is kept (week.js and the page send docs without one)
 *   statsKey "" or null -> cleared
 *   a new value         -> stored sealed (when TOKEN_KEY is set; as given otherwise)
 * hasKey is the server's to say and is never stored.
 */
function mergeKeys(data, stored) {
  if (!Array.isArray(data.products)) return;
  const old = new Map((stored && Array.isArray(stored.products) ? stored.products : [])
    .filter((p) => p && typeof p === "object" && p.statsKey).map((p) => [String(p.id), p.statsKey]));
  for (const p of data.products) {
    delete p.hasKey;
    if (!("statsKey" in p) || p.statsKey === undefined) {
      if (old.has(String(p.id))) p.statsKey = seal(old.get(String(p.id)));
      else delete p.statsKey;
    } else if (p.statsKey === "" || p.statsKey === null) {
      delete p.statsKey;
    } else {
      p.statsKey = seal(String(p.statsKey));
    }
  }
}

const ID = /^[\w-]{1,40}$/;
const okId = (v) => (typeof v === "string" || (typeof v === "number" && Number.isFinite(v))) && ID.test(String(v));
/**
 * Why a document cannot be saved, or "" when it can. Checks only the fields the
 * desk and the weekly capture rely on; fields it does not know are left alone.
 * Numeric strings in requests/effort are turned into numbers (older saves).
 */
function badDoc(d) {
  if (!d || typeof d !== "object" || Array.isArray(d)) return "the document must be an object";
  if (d.items !== undefined) {
    if (!Array.isArray(d.items)) return "items must be a list";
    for (let i = 0; i < d.items.length; i++) {
      const it = d.items[i];
      if (!it || typeof it !== "object" || Array.isArray(it)) return `items[${i}] must be an object`;
      if (!okId(it.id)) return `items[${i}].id must be 1-40 letters, digits, _ or -`;
      for (const k of ["requests", "effort"]) {
        const v = it[k];
        if (v === undefined || v === null) continue;
        if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) { it[k] = Number(v); continue; }
        if (typeof v !== "number" || !Number.isFinite(v)) return `items[${i}].${k} must be a number`;
      }
      if (it.title !== undefined && it.title !== null && (typeof it.title !== "string" || it.title.length > 300)) return `items[${i}].title must be text of at most 300 characters`;
    }
  }
  if (d.week && typeof d.week === "object" && !Array.isArray(d.week) && d.week.board !== undefined && d.week.board !== null) {
    const why = badBoard(d.week.board);
    if (why) return "week.board: " + why;
  }
  if (d.products !== undefined) {
    if (!Array.isArray(d.products)) return "products must be a list";
    const seen = new Set();
    for (let i = 0; i < d.products.length; i++) {
      const p = d.products[i];
      if (!p || typeof p !== "object" || Array.isArray(p)) return `products[${i}] must be an object`;
      if (!okId(p.id)) return `products[${i}].id must be 1-40 letters, digits, _ or -`;
      if (seen.has(String(p.id))) return `products[${i}].id is used twice`;
      seen.add(String(p.id));
      if (p.statsUrl !== undefined && p.statsUrl !== null && (typeof p.statsUrl !== "string" || p.statsUrl.length > 500)) return `products[${i}].statsUrl must be text`;
      if (p.statsKey !== undefined && p.statsKey !== null && (typeof p.statsKey !== "string" || p.statsKey.length > 500)) return `products[${i}].statsKey must be text`;
    }
  }
  return "";
}

/* The /now board (week.board, written by js/tools/now-extra.js and carried whole by every save of /time and /desk):
 *   { cur, widgetsV, widgets: { <card>: { x, y, w, z, hidden, locked } }, tabs: [{ id, name, items: [item] }] }
 *   item: { id, type, x, y, z, w, h, dx, dy, size, color, text, pts: [[x, y, pressure?]], pen, locked, mode, len, left,
 *           running, endAt, sound, cycles }   (an older save may still have items on the board itself)
 * Only what would be unsafe to draw is refused: an id that is not 1-40 letters, digits, _ or -; a number field that is
 * not a number; a colour that is not a #hex colour and holds anything but letters, digits and ( ) , . % #. Numeric
 * text becomes a number and a harmless odd colour is dropped (the page then uses its default), so a board the page
 * made always passes. */
const NUM_FIELDS = ["x", "y", "z", "w", "h", "dx", "dy", "size", "left", "endAt", "cycles"];
const HEX = /^#[0-9a-f]{3,8}$/i;
function fixNum(o, k) {
  const v = o[k];
  if (v === undefined || v === null) return true;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) { o[k] = Number(v); return true; }
  return typeof v === "number" && Number.isFinite(v);
}
function fixColor(o) {
  const c = o.color;
  if (c === undefined || c === null || (typeof c === "string" && HEX.test(c))) return true;
  if (typeof c === "string" && c.length <= 40 && /^[\w#(),.% -]*$/.test(c)) { delete o.color; return true; }
  return false;
}
function badItem(it, at) {
  if (!it || typeof it !== "object" || Array.isArray(it)) return `${at} must be an object`;
  if (!okId(it.id)) return `${at}.id must be 1-40 letters, digits, _ or -`;
  if (it.type !== undefined && typeof it.type !== "string") return `${at}.type must be text`;
  for (const k of NUM_FIELDS) if (!fixNum(it, k)) return `${at}.${k} must be a number`;
  if (!fixColor(it)) return `${at}.color must be a #hex colour`;
  if (it.text !== undefined && it.text !== null && typeof it.text !== "string") return `${at}.text must be text`;   // any length: the whole document has its own size cap
  if (it.pts !== undefined && it.pts !== null) {
    if (!Array.isArray(it.pts)) return `${at}.pts must be a list`;
    for (const q of it.pts) if (!Array.isArray(q) || q.length > 3 || !q.every((v, i) => fixNum(q, i))) return `${at}.pts must be lists of numbers`;
  }
  if (it.len !== undefined && it.len !== null) {
    if (typeof it.len !== "object" || Array.isArray(it.len)) return `${at}.len must be an object`;
    for (const k of Object.keys(it.len)) if (!fixNum(it.len, k)) return `${at}.len.${k} must be a number`;
  }
  for (const k of ["pen", "mode"]) if (it[k] !== undefined && it[k] !== null && (typeof it[k] !== "string" || !/^[\w-]{0,20}$/.test(it[k]))) return `${at}.${k} must be a short word`;
  return "";
}
function badItems(list, at) {
  if (list === undefined || list === null) return "";
  if (!Array.isArray(list)) return `${at} must be a list`;
  for (let i = 0; i < list.length; i++) { const why = badItem(list[i], `${at}[${i}]`); if (why) return why; }
  return "";
}
function badBoard(b) {
  if (typeof b !== "object" || Array.isArray(b)) return "must be an object";
  if (b.cur !== undefined && b.cur !== null && !okId(b.cur)) return "cur must be a page id";
  if (b.tabs !== undefined && b.tabs !== null) {
    if (!Array.isArray(b.tabs)) return "tabs must be a list";
    for (let i = 0; i < b.tabs.length; i++) {
      const t = b.tabs[i];
      if (!t || typeof t !== "object" || Array.isArray(t)) return `tabs[${i}] must be an object`;
      if (!okId(t.id)) return `tabs[${i}].id must be 1-40 letters, digits, _ or -`;
      if (t.name !== undefined && t.name !== null && (typeof t.name !== "string" || t.name.length > 200)) return `tabs[${i}].name must be text`;
      const why = badItems(t.items, `tabs[${i}].items`); if (why) return why;
    }
  }
  const why = badItems(b.items, "items"); if (why) return why;
  if (b.widgets !== undefined && b.widgets !== null) {
    if (typeof b.widgets !== "object" || Array.isArray(b.widgets)) return "widgets must be an object";
    for (const [k, g] of Object.entries(b.widgets)) {
      if (!/^[\w-]{1,40}$/.test(k)) return "widgets: a card name must be 1-40 letters, digits, _ or -";
      if (g === null) continue;
      if (typeof g !== "object" || Array.isArray(g)) return `widgets.${k} must be an object`;
      for (const f of ["x", "y", "w", "z"]) if (!fixNum(g, f)) return `widgets.${k}.${f} must be a number`;
    }
  }
  return "";
}

// Addresses the function will not fetch: this machine and private networks.
// The address comes from the owner's own saved document, but a function that
// fetches whatever it is handed is still not something to leave unguarded.
// Two passes: the name itself (sync), then every address it resolves to.

/** True for an IPv4 address in a range that must never be fetched. */
function privateV4(ip) {
  const p = ip.split(".").map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = p;
  return a === 0 || a === 10 || a === 127 || a >= 224 ||                 // this-network, private, loopback, multicast/reserved
    (a === 100 && b >= 64 && b <= 127) ||                                 // carrier-grade NAT 100.64/10
    (a === 169 && b === 254) ||                                           // link-local (cloud metadata)
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) ||
    (a === 192 && b === 0 && p[2] === 0) || (a === 198 && (b === 18 || b === 19));
}
/** True for an IPv6 address in a range that must never be fetched (v4 inside it is checked as v4). */
function privateV6(ip) {
  let h = ip.toLowerCase().replace(/^\[|\]$/g, "").split("%")[0];
  const v4 = h.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (v4) { if (privateV4(v4[1])) return true; h = h.slice(0, -v4[1].length) + "0:0"; }
  // expand to eight groups
  const [l, r] = h.split("::");
  const L = l ? l.split(":") : [], R = r !== undefined ? (r ? r.split(":") : []) : null;
  const g = R === null ? L : [...L, ...Array(Math.max(0, 8 - L.length - R.length)).fill("0"), ...R];
  if (g.length !== 8) return true;
  const n = g.map((x) => parseInt(x || "0", 16));
  if (n.some((x) => !Number.isFinite(x))) return true;
  if (n.every((x) => x === 0)) return true;                                // ::
  if (n.slice(0, 7).every((x) => x === 0) && n[7] === 1) return true;      // ::1
  if ((n[0] & 0xfe00) === 0xfc00) return true;                             // fc00::/7 unique local
  if ((n[0] & 0xffc0) === 0xfe80) return true;                             // fe80::/10 link-local
  if ((n[0] & 0xffc0) === 0xfec0) return true;                             // fec0::/10 old site-local
  if ((n[0] & 0xff00) === 0xff00) return true;                             // multicast
  const v4of = (hi, lo) => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
  if (n.slice(0, 5).every((x) => x === 0) && (n[5] === 0xffff || n[5] === 0)) return privateV4(v4of(n[6], n[7])); // mapped / compatible
  if (n[0] === 0x64 && n[1] === 0xff9b) return privateV4(v4of(n[6], n[7]));   // NAT64
  if (n[0] === 0x2002) return privateV4(v4of(n[1], n[2]));                     // 6to4
  return false;
}
function privateIp(ip) { const v = isIP(ip); return v === 4 ? privateV4(ip) : v === 6 ? privateV6(ip) : true; }

const BLOCKED_NAMES = /(^|\.)(localhost|localdomain|local|internal|intranet|lan|home\.arpa|localtest\.me|lvh\.me)$/;

/** The URL when its form is fetchable (https, a public-looking name), else null. No network. */
function checkUrl(raw) {
  let u;
  try { u = new URL(String(raw)); } catch { return null; }
  if (u.protocol !== "https:" || u.username || u.password) return null;
  const h = u.hostname.toLowerCase().replace(/\.+$/, "");          // "localhost." is localhost
  if (!h) return null;
  if (h.startsWith("[") || isIP(h)) return privateIp(h.replace(/^\[|\]$/g, "")) ? null : u;
  if (!h.includes(".") || BLOCKED_NAMES.test(h) || h === "metadata.google.internal" || h === "metadata") return null;
  if (/^[\d.]+$/.test(h)) return null;                                // a number-only name that is not an address
  return u;
}

/**
 * The URL when it is fetchable: its form passes checkUrl() and every address
 * its name resolves to is public. { url } or { error: "blocked" | "unresolved" }.
 * dns.lookup is called through the module object so a test can stand in for it.
 */
async function fetchable(raw) {
  const u = checkUrl(raw);
  if (!u) return { error: "blocked" };
  const h = u.hostname.replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  if (isIP(h)) return { url: u };
  let addrs;
  try { addrs = await dns.lookup(h, { all: true, verbatim: true }); } catch { return { error: "unresolved" }; }
  if (!Array.isArray(addrs) || !addrs.length) return { error: "unresolved" };
  if (addrs.some((a) => privateIp(String(a && a.address)))) return { error: "blocked" };
  return { url: u };
}

//   GET /api/ideas?desk=pull&id=<product id> -> { users, paying } read from the
//       address saved on that product, with its key if it has one
const OWN_ADDRESS = {
  gobachaloria: "https://gobachaloria.com/api/desk/stats",
  ashrhly: "https://ashrhly.com/api/desk/stats",
  techmakerz: "https://techmakerz.com/api/desk/stats",
  elhsab: "https://elhsab.com/api/desk/stats",
};
const OWN_HOSTS = Object.values(OWN_ADDRESS).map((a) => new URL(a).hostname);
const isOwnHost = (u) => { const h = u.hostname.replace(/\.+$/, ""); return OWN_HOSTS.includes(h) || OWN_HOSTS.includes(h.replace(/^www\./, "")); };

/**
 * The address a product is read from, by the contract with the page:
 *   statsUrl a non-empty string -> that address
 *   statsUrl "" or null         -> disconnected: nothing is read
 *   statsUrl missing            -> a desk saved before addresses: the owner's default, if it has one
 */
function addressOf(product) {
  if (!product || typeof product !== "object") return "";
  if (!("statsUrl" in product) || product.statsUrl === undefined) return OWN_ADDRESS[product.id] || "";
  return typeof product.statsUrl === "string" ? product.statsUrl.trim() : "";
}
/** The bearer to send: the product's own key (unsealed), else the shared secret for the owner's own hosts. */
function keyFor(product, url) {
  const own = product && product.statsKey ? unseal(product.statsKey) : null;
  if (own) return String(own);
  return (isOwnHost(url) ? process.env.DESK_STATS_SECRET : "") || "";
}
const findProduct = (data, id) => (data && Array.isArray(data.products) ? data.products.find((p) => p && String(p.id) === id) : null) || null;
const num = (v) => (typeof v === "number" || (typeof v === "string" && v.trim() !== "")) && Number.isFinite(Number(v)) ? Number(v) : null;

/**
 * The product a pull/users request is about, and the address to read. Before the
 * desk has ever been saved the owner's own products are known by id (the first
 * visit asks for numbers at once); once it is saved, only products in it count.
 * -> { product, raw } or { status, error }
 */
async function productFor(sql, id) {
  const [row] = await sql`SELECT data FROM desk_state WHERE id = 1`;
  const saved = row && row.data && Array.isArray(row.data.products);
  const product = saved ? findProduct(row.data, id) : { id };
  if (!product) return { status: 404, error: "no such product" };
  const raw = addressOf(product);
  if (!raw) return { status: 400, error: "this product is not connected" };
  return { product, raw };
}

// Reads one address: { users, paying }, or { error, status } when it cannot.
// "Nothing usable" (neither figure a number) is a failure too, as it is for the weekly capture.
async function readStats(url, key) {
  let body;
  try {
    const r = await fetch(url, {
      headers: { Accept: "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}) },
      redirect: "error", signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) return { error: `the product answered ${r.status}` };
    const text = await r.text();
    if (Buffer.byteLength(text) > 20_000) return { error: "answer too large" };
    body = JSON.parse(text);
  } catch {
    return { error: "could not read the product's numbers" };
  }
  const b = body && typeof body === "object" ? body : {};
  const users = num(b.users), paying = num(b.paying);
  if (users === null && paying === null) return { error: "the product sent no numbers" };
  return { users, paying };
}

async function pull(req, res, sql) {
  if (req.method !== "GET") return json(res, 405, { error: "Method not allowed" });
  const found = await productFor(sql, String(req.query.id));
  if (found.error) return json(res, found.status, { error: found.error });
  const f = await fetchable(found.raw);
  if (!f.url) return json(res, f.error === "unresolved" ? 502 : 400, { error: f.error === "unresolved" ? "could not find that address" : "no usable address on that product" });
  // A key saved on the product wins. Otherwise the owner's own products share
  // one secret, kept in this project's environment so it never sits in the
  // saved document or reaches the page; it is only ever sent to those hosts.
  const st = await readStats(f.url, keyFor(found.product, f.url));
  res.setHeader("Cache-Control", "private, no-store");
  if (st.error) return json(res, 502, { error: st.error });
  // Only the two figures leave here, whatever else the product sent.
  return json(res, 200, { users: st.users, paying: st.paying });
}

function sameSecret(got, want) {
  const a = createHash("sha256").update(String(got)).digest();
  const b = createHash("sha256").update(String(want)).digest();
  return timingSafeEqual(a, b);
}

/**
 * The weekly capture, run by Vercel Cron every Thursday (see vercel.json):
 * reads every connected product and writes that week's figures into the saved
 * desk, so the graph gains a point whether or not the desk was opened.
 *
 *   GET /api/ideas?desk=cron     Authorization: Bearer <CRON_SECRET>
 *
 * It is called before the session check, so the secret is its only guard:
 * with none configured it refuses everything.
 */
export async function deskCron(req, res, sql) {
  if (req.method !== "GET") return json(res, 405, { error: "Method not allowed" });
  const secret = process.env.CRON_SECRET;
  if (!secret) return json(res, 503, { error: "not configured" });
  if (!sameSecret(req.headers.authorization || "", `Bearer ${secret}`)) return json(res, 401, { error: "unauthorised" });
  await ensure(sql);

  // Weeks are named by their Thursday, on the owner's clock (Dubai, UTC+4), as the page does.
  const d = new Date(Date.now() + 4 * 3600 * 1000);
  while (d.getUTCDay() !== 4) d.setUTCDate(d.getUTCDate() + 1);
  const week = d.toISOString().slice(0, 10);

  // Only products in the saved desk that are connected (see addressOf) are read:
  // a deleted or disconnected product is never read and never gets a number.
  let [row] = await sql`SELECT data, rev FROM desk_state WHERE id = 1`;
  if (!row) return json(res, 200, { ok: true, week, taken: {}, skipped: "no desk saved yet" });
  const connected = (data) => (Array.isArray(data && data.products) ? data.products : [])
    .filter((p) => p && typeof p === "object" && typeof p.id === "string" && addressOf(p));
  const list = connected(row.data);
  if (!list.length) return json(res, 200, { ok: true, week, taken: {}, skipped: "no product is connected" });

  const taken = {};
  for (const product of list) {
    const f = await fetchable(addressOf(product));
    if (!f.url) continue;
    const st = await readStats(f.url, keyFor(product, f.url));
    if (st.error) continue;
    taken[product.id] = { users: st.users, paying: st.paying };
  }
  if (!Object.keys(taken).length) return json(res, 502, { error: "no product could be read", week });

  // Folds what was read into a document. Returns false when nothing in it would change,
  // so a second run in the same week with the same figures writes nothing (not even `captured`).
  const fold = (data) => {
    const live = new Map(connected(data).map((p) => [p.id, p]));
    const ids = Object.keys(taken).filter((id) => live.has(id)); // deleted meanwhile: dropped
    if (!ids.length) return null;
    const stats = (data.stats && typeof data.stats === "object" && !Array.isArray(data.stats)) ? data.stats : {};
    const numbers = (data.numbers && typeof data.numbers === "object" && !Array.isArray(data.numbers)) ? data.numbers : {};
    const sw = { ...(stats[week] || {}) }, nw = { ...(numbers[week] || {}) };
    let changed = false;
    for (const id of ids) {
      const t = taken[id], old = sw[id];
      const fresh = !old || old.users !== t.users || old.paying !== t.paying;
      if (fresh) { sw[id] = { ...t, at: Date.now() }; changed = true; }
      // the week's number follows new figures; with the same figures as last run it is left alone
      // (a number the owner corrected by hand stays), unless the week has none yet
      const v = live.get(id).statsUse === "users" ? t.users : t.paying;
      if (v !== null && (fresh ? nw[id] !== v : nw[id] == null)) { nw[id] = v; changed = true; }
    }
    if (!changed) return false;
    data.stats = { ...stats, [week]: sw };
    data.numbers = { ...numbers, [week]: nw };
    data.captured = { week, at: Date.now(), ids };
    return ids;
  };

  // If a tab saved in between, read its version and fold the figures into that, once.
  for (let attempt = 0; attempt < 2; attempt++) {
    const data = row.data && typeof row.data === "object" ? row.data : {};
    const ids = fold(data);
    if (ids === null) return json(res, 200, { ok: true, week, taken: {}, skipped: "no product is connected" });
    if (ids === false) return json(res, 200, { ok: true, week, taken, unchanged: true });
    const text = JSON.stringify(data);
    if (Buffer.byteLength(text) > MAX_BYTES) return json(res, 413, { error: "too_big" });
    const [done] = await sql`UPDATE desk_state SET data = ${text}::jsonb, rev = rev + 1, updated_at = now()
      WHERE id = 1 AND rev = ${row.rev} RETURNING rev`;
    if (done) return json(res, 200, { ok: true, week, taken: Object.fromEntries(ids.map((id) => [id, taken[id]])) });
    [row] = await sql`SELECT data, rev FROM desk_state WHERE id = 1`;
    if (!row) break;
  }
  return json(res, 409, { error: "the desk was saved meanwhile; nothing written", week });
}

//   GET /api/ideas?desk=users&id=<product>&filter=all|paying|free&page=n&q=…
//       -> that product's users, read from it live and passed through. Needs
//          the owner's session like the rest; nothing is stored here.
async function users(req, res, sql) {
  if (req.method !== "GET") return json(res, 405, { error: "Method not allowed" });
  const found = await productFor(sql, String(req.query.id));
  if (found.error) return json(res, found.status === 404 ? 404 : 400, { error: found.status === 404 ? found.error : "this product has no users list" });
  const f = await fetchable(found.raw);
  if (!f.url) return json(res, f.error === "unresolved" ? 502 : 400, { error: f.error === "unresolved" ? "could not find that address" : "this product has no users list" });
  const url = f.url;
  // the list lives beside the numbers: …/desk/stats -> …/desk/users
  if (!/\/stats\/?$/.test(url.pathname)) return json(res, 400, { error: "this product has no users list" });
  url.pathname = url.pathname.replace(/\/stats\/?$/, "/users");
  url.search = "";
  const filter = ["all", "paying", "free"].includes(String(req.query.filter)) ? String(req.query.filter) : "all";
  url.searchParams.set("filter", filter);
  url.searchParams.set("page", String(Math.min(10000, Math.max(1, parseInt(req.query.page, 10) || 1))));
  url.searchParams.set("limit", "50");
  const q = String(req.query.q || "").trim().slice(0, 60);
  if (q.length >= 2) url.searchParams.set("q", q);
  const key = keyFor(found.product, url);
  let body;
  try {
    const r = await fetch(url, {
      headers: { Accept: "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}) },
      redirect: "error", signal: AbortSignal.timeout(12000),
    });
    if (!r.ok) return json(res, 502, { error: `the product answered ${r.status}` });
    const text = await r.text();
    if (Buffer.byteLength(text) > 600_000) return json(res, 502, { error: "answer too large" });
    body = JSON.parse(text);
  } catch {
    return json(res, 502, { error: "could not read the product's users" });
  }
  body = body && typeof body === "object" && !Array.isArray(body) ? body : {};
  // Only the agreed fields go on to the page, trimmed, whatever else was sent.
  const str = (v, n) => (v === null || v === undefined || v === "" ? null : String(v).slice(0, n));
  const list = (Array.isArray(body.users) ? body.users : []).slice(0, 100).filter((u) => u && typeof u === "object").map((u) => ({
    id: str(u.id, 80), name: str(u.name, 120), avatar: /^https:\/\//.test(String(u.avatar || "")) ? String(u.avatar).slice(0, 500) : null,
    email: str(u.email, 160), phone: str(u.phone, 40), joined: str(u.joined, 40), lastSeen: str(u.lastSeen, 40),
    paying: u.paying === true, plan: str(u.plan, 60), until: str(u.until, 40),
    extra: (Array.isArray(u.extra) ? u.extra : []).slice(0, 4).filter((e) => Array.isArray(e)).map((e) => [String(e[0] ?? "").slice(0, 30), String(e[1] ?? "").slice(0, 60)]),
  }));
  const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const c = body.counts && typeof body.counts === "object" ? body.counts : {};
  res.setHeader("Cache-Control", "private, no-store");
  return json(res, 200, { total: n(body.total), page: n(body.page) || 1, pages: n(body.pages) || 1, counts: { all: n(c.all), paying: n(c.paying), free: n(c.free) }, users: list });
}

/** Handles every ?desk=… request. The caller has already checked auth. */
export async function desk(req, res, sql) {
  await ensure(sql);
  if (String(req.query.desk) === "pull") return pull(req, res, sql);
  if (String(req.query.desk) === "users") return users(req, res, sql);
  // The owner's default week (wake-up, masjid, gym, job hours…): behind the same session as the
  // document, never in the public js/tools/week.js. Read-only and the same for every request.
  if (String(req.query.desk) === "defaults") {
    if (req.method !== "GET") return json(res, 405, { error: "Method not allowed" });
    res.setHeader("Cache-Control", "private, no-store");
    return json(res, 200, weekDefaults());
  }
  if (String(req.query.desk) !== "data") return json(res, 400, { error: "unknown desk resource" });

  if (req.method === "GET") {
    const [row] = await sql`SELECT data, rev FROM desk_state WHERE id = 1`;
    if (!row) return json(res, 404, {});
    return sendDoc(res, 200, row);
  }

  if (req.method === "PUT") {
    const data = req.body;
    if (!data || typeof data !== "object" || Array.isArray(data) || Buffer.isBuffer(data)) return json(res, 400, { error: "bad_doc", why: "the body must be a JSON object" });
    if (Buffer.byteLength(JSON.stringify(data)) > MAX_BYTES) return json(res, 413, { error: "too_big" });
    const why = badDoc(data);
    if (why) return json(res, 400, { error: "bad_doc", why });
    const want = String(req.headers["if-match"] || "");

    const [cur] = await sql`SELECT data, rev FROM desk_state WHERE id = 1`;
    if (cur && want !== String(cur.rev)) return sendDoc(res, 409, cur);
    mergeKeys(data, cur && cur.data);
    const text = JSON.stringify(data);
    if (Buffer.byteLength(text) > MAX_BYTES) return json(res, 413, { error: "too_big" });
    if (!cur) {
      // First save. ON CONFLICT covers two tabs racing to create the row.
      const [made] = await sql`INSERT INTO desk_state (id, data, rev) VALUES (1, ${text}::jsonb, 1)
        ON CONFLICT (id) DO NOTHING RETURNING rev`;
      if (made) { res.setHeader("X-Rev", String(made.rev)); return json(res, 200, { ok: true }); }
      const [now] = await sql`SELECT data, rev FROM desk_state WHERE id = 1`;
      return sendDoc(res, 409, now);
    }
    // The rev in the WHERE is what makes this safe against a save that landed
    // between the SELECT above and here.
    const [saved] = await sql`UPDATE desk_state SET data = ${text}::jsonb, rev = rev + 1, updated_at = now()
      WHERE id = 1 AND rev = ${cur.rev} RETURNING rev`;
    if (!saved) {
      const [now] = await sql`SELECT data, rev FROM desk_state WHERE id = 1`;
      return sendDoc(res, 409, now);
    }
    res.setHeader("X-Rev", String(saved.rev));
    return json(res, 200, { ok: true });
  }

  return json(res, 405, { error: "Method not allowed" });
}
