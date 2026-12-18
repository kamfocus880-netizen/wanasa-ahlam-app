// Watine — service worker : coque hors-ligne (réseau d'abord) + notifications push hors application
// (messages, appels vocaux / vidéo, directs, nouvelles) + renouvellement automatique de l'abonnement push.
const CACHE = 'watine-v22';
const SHELL = ['/', '/style.css', '/app.js', '/voice-fx.js', '/chat-media.js', '/live-cam.js', '/salon.js', '/watine.js', '/live-games.js', '/live-detect.js', '/heart-gesture.js', '/heart-vision.js', '/live-heart-ar.js', '/live-record.js', '/push-client.js', '/calls.js', '/live-fx.js', '/i18n.js', '/icons/icon.svg', '/icons/icon-192.png', '/manifest.webmanifest', '/install-prompt.js', '/icons/apple-touch-icon.png'];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  // Seuls les anciens caches sont supprimés : l'abonnement push n'est jamais touché par une mise à jour.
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
const VIBRATE = {
  call: [600, 250, 600, 250, 600, 250, 600, 250, 600],
  'call-missed': [200, 100, 200],
  message: [200, 100, 200],
  live: [150, 80, 150, 80, 300],
};
async function visibleClient() {
  const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  return wins.find((c) => c.visibilityState === 'visible' && c.focused) || null;
}
self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { d = { body: event.data ? event.data.text() : '' }; }
  const kind = d.kind || 'info';
  const title = d.title || 'Watine';
  const opts = {
    body: d.body || '',
    icon: d.icon || '/icons/icon-192.png',
    badge: d.badge || '/icons/icon-192.png',
    tag: d.tag || 'watine',
    renotify: true,          // son + vibration à chaque nouvelle notification, même tag
    silent: false,
    requireInteraction: kind === 'call', // l'appel reste affiché jusqu'à la réponse
    timestamp: Date.now(),
    data: { url: d.url || '/', kind },
    vibrate: VIBRATE[kind] || [120, 60, 120],
  };
  if (kind === 'call') opts.actions = [{ action: 'answer', title: '📞 Répondre / رد' }];
  event.waitUntil((async () => {
    // Application ouverte et au premier plan : la sonnerie / le son in-app prennent le relais.
    const vis = await visibleClient();
    if (vis && (kind === 'message' || kind === 'call')) { vis.postMessage({ type: 'watine:push', kind, url: opts.data.url }); return; }
    await self.registration.showNotification(title, opts);
    if (self.navigator && self.navigator.setAppBadge && (kind === 'message' || kind === 'call' || kind === 'call-missed')) self.navigator.setAppBadge().catch(() => {});
  })());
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

// Le navigateur a renouvelé / expiré l'abonnement : on se réabonne tout seul, sans rien demander.
function b64ToBytes(b64) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i); return out;
}
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil((async () => {
    const old = event.oldSubscription || null;
    let sub = event.newSubscription || null;
    if (!sub) {
      let key = old && old.options && old.options.applicationServerKey;
      if (!key) { const r = await fetch('/api/push/vapid-key', { cache: 'no-store' }).then((x) => x.json()).catch(() => ({})); if (!r.publicKey) return; key = b64ToBytes(r.publicKey); }
      sub = await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    }
    if (!old || !old.endpoint) return; // l'application resynchronisera à la prochaine ouverture
    await fetch('/api/push/resubscribe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ oldEndpoint: old.endpoint, subscription: sub.toJSON() }) }).catch(() => {});
  })());
});
