// sw.js — lets Floosy open without internet. It keeps only the page's own files (no numbers: the data is never cached here,
// see offline.js). Always asks the site first, so a new version shows up on the next open; the kept copy is for no signal.
const C = 'floosy-shell-15';
const SHELL = ['/finance', 'styles.css?v=tide22', 'ui2.css?v=16', 'app.js', 'i18n.js', 'rules.js', 'content.js', 'sfx.js', 'analytics.js', 'flow.js', 'goals.js', 'logpage.js', 'shark-mode.js', 'shark3d.js', 'voice.js', 'invest.js',
  'ui2.js', 'ui2-pages.js', 'ui2-flow.js', 'ui2-mm.js', 'ui2-life.js', 'light.js', 'offline.js', 'suggest.js', 'ess-wizard.js', 'xfer-wizard.js', 'split-wizard.js', 'tx-edit.js', 'logo-192.png', 'logo.svg', 'brand/tabby.png', 'brand/tamara.png', '/js/tools/icons.js?v=3'].map(p => p[0] === '/' ? p : '/finance/' + p);
self.addEventListener('install', e => { e.waitUntil(caches.open(C).then(c => Promise.all(SHELL.map(u => c.add(u).catch(() => {})))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('floosy-shell-') && k !== C).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.pathname.startsWith('/api/')) return;
  const font = u.host === 'fonts.googleapis.com' || u.host === 'fonts.gstatic.com';
  if (u.origin !== location.origin && !font) return;
  const key = e.request.mode === 'navigate' ? '/finance' : e.request;
  e.respondWith((async () => {
    const c = await caches.open(C);
    if (font) { const hit = await c.match(key); if (hit) return hit; }
    try {
      const r = await fetch(e.request);
      if (r.ok && !r.redirected || r.type === 'opaque') c.put(key, r.clone()).catch(() => {});
      return r;
    } catch (err) { const hit = await c.match(key); if (hit) return hit; throw err; }
  })());
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(l => { const c = l.find(x => x.url.includes('/finance')); return c ? c.focus() : self.clients.openWindow('/finance'); }));
});
