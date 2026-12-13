// Watine — service worker : coque hors-ligne (réseau d'abord) + notifications push hors application.
const CACHE = 'watine-v16';
const SHELL = ['/', '/style.css', '/app.js', '/voice-fx.js', '/chat-media.js', '/live-cam.js', '/salon.js', '/watine.js', '/live-games.js', '/live-detect.js', '/heart-gesture.js', '/heart-vision.js', '/live-heart-ar.js', '/live-record.js', '/push-client.js', '/live-fx.js', '/i18n.js', '/icons/icon.svg', '/icons/icon-192.png', '/manifest.webmanifest'];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.startsWith('/api') || url.pathname.startsWith('/socket.io') || url.pathname.startsWith('/media')) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok && SHELL.includes(url.pathname)) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
        return res;
      })
      .catch(() => caches.match(e.request).then((r) => r || caches.match('/')))
  );
});

// ---------- notifications push ----------
self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { d = { body: event.data ? event.data.text() : '' }; }
  const title = d.title || 'Watine';
  const opts = {
    body: d.body || '',
    icon: d.icon || '/icons/icon-192.png',
    badge: d.badge || '/icons/icon-192.png',
    tag: d.tag || 'watine',
    renotify: true,
    data: { url: d.url || '/', kind: d.kind || 'info' },
    vibrate: [120, 60, 120],
  };
  event.waitUntil(self.registration.showNotification(title, opts));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin).href;
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const own = wins.filter((c) => new URL(c.url).origin === self.location.origin);
    const win = own.find((c) => c.focused) || own[0];
    if (win) {
      try { await win.focus(); } catch { /* */ }
      win.postMessage({ type: 'watine:navigate', url: target });
      return;
    }
    await self.clients.openWindow(target);
  })());
});
