/* Notifications with the page closed (owner, 2026-12-02): the client portal (/c/<token>) and the admin
   both subscribe through this worker. It only shows pushes and opens the page they point to — it does
   not cache anything, so the site always loads fresh. */
self.addEventListener("install", function () { self.skipWaiting(); });
self.addEventListener("activate", function (e) { e.waitUntil(self.clients.claim()); });

self.addEventListener("push", function (e) {
  var d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { title: "New message", body: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.registration.showNotification(d.title || "Ahmed Tarek", {
    body: d.body || "",
    icon: "/assets/ahmed-logo-192.png",
    badge: "/logo/icon-96.png",
    tag: d.tag || "note",
    renotify: true,
    data: { url: d.url || "/" },
  }));
});

self.addEventListener("notificationclick", function (e) {
  e.notification.close();
  var url = (e.notification.data && e.notification.data.url) || "/";
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (c.url.indexOf(url.split("#")[0]) !== -1 && "focus" in c) { c.navigate(url).catch(function () {}); return c.focus(); }
    }
    return self.clients.openWindow(url);
  }));
});
