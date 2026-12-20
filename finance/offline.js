// offline.js — "works without internet" (owner, 2026-12-20). Off by default: with it on, this device keeps a copy of the
// data (readable by whoever can open this browser), so the page opens without internet and entries wait here until it is back.
const ON = 'floosy.offline', COPY = 'floosy.copy';
const read = () => { try { return JSON.parse(localStorage.getItem(COPY) || 'null'); } catch { return null; } };
export const offline = {
  on: () => { try { return localStorage.getItem(ON) === '1'; } catch { return false; } },
  set(v, S, FILE) { try { if (v) { localStorage.setItem(ON, '1'); this.keep(S, FILE, false); } else { localStorage.removeItem(ON); localStorage.removeItem(COPY); } } catch {} },
  /** dirty = saved here but not on the site yet. `ids` = the entries the site already had, so new ones can be told apart */
  keep(S, FILE, dirty) {
    if (!this.on() || !FILE.ok) return;
    const old = read(), ids = dirty && old ? old.ids : S.tx.map(t => t.id);
    try { localStorage.setItem(COPY, JSON.stringify({ rev: FILE.rev, dirty, ids, data: S })); } catch {}
  },
  dirty: () => !!(offline.on() && read()?.dirty),
  /** what to open with: null = the site's own copy is fine */
  boot({ S, FILE }) {
    if (!this.on()) return null;
    const c = read(); if (!c || !Array.isArray(c.data?.tx)) return null;
    if (!FILE.ok) return FILE.net === false ? { data: c.data, rev: c.rev, push: false } : null;
    if (!c.dirty) return null;
    if (c.rev === FILE.rev) return { data: c.data, push: true };
    const m = this.merge(S, c.data); return m ? { data: m.data, push: true } : null;
  },
  /** the site moved on while we were away: its version + the entries made here */
  merge(site, mine) {
    const c = read(); if (!this.on() || !c?.dirty || !Array.isArray(site?.tx)) return null;
    const there = new Set(site.tx.map(t => t.id)), had = new Set(c.ids || []), add = mine.tx.filter(t => !there.has(t.id) && !had.has(t.id));
    return add.length ? { data: { ...site, tx: [...site.tx, ...add] }, n: add.length } : null;
  },
};
