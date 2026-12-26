// Watine — service worker : coque cache-first (ouverture instantanée même en 2G) + notifications push
// hors application (messages, appels vocaux / vidéo, directs, nouvelles) + renouvellement automatique
// de l'abonnement push. Les pages HTML restent « réseau d'abord, délai court » pour prendre les mises à jour.
const CACHE = 'watine-v23';
const SHELL = ['/', '/index.html', '/style.css', '/app.js', '/voice-fx.js', '/chat-media.js', '/live-cam.js', '/salon.js', '/watine.js', '/live-games.js', '/live-detect.js', '/heart-gesture.js', '/heart-vision.js', '/live-heart-ar.js', '/live-record.js', '/push-client.js', '/calls.js', '/live-fx.js', '/i18n.js', '/icons/icon.svg', '/icons/icon-192.png', '/manifest.webmanifest', '/install-prompt.js', '/icons/apple-touch-icon.png', '/socket.io/socket.io.js', '/lazy-features.js', '/boot-loader.js'];
const NET_TIMEOUT_MS = 2800;

self.addEventListener('install', (e) => {
  // skipWaiting tout de suite : un fichier manquant ou un réseau coupé ne doit jamais bloquer l'activation.
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(SHELL.map((url) => cache.add(url).catch(() => {})));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', (e) => {
  // Seuls les anciens caches sont supprimés : l'abonnement push n'est jamais touché par une mise à jour.
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

function isSocketIoAsset(pathname) {
  return pathname === '/socket.io/socket.io.js';
}
function isShellPath(pathname) {
  return SHELL.includes(pathname) || pathname === '/index.html';
}
function fetchWithTimeout(request, ms) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  return fetch(request, { signal: ctrl.signal }).finally(() => clearTimeout(timer));
}
async function putOk(request, res) {
  if (!res || !res.ok) return;
  const copy = res.clone();
  const cache = await caches.open(CACHE);
  await cache.put(request, copy);
}
async function matchShell(request) {
  const hit = await caches.match(request);
  if (hit) return hit;
  const url = new URL(request.url);
  if (url.pathname === '/' || url.pathname === '/index.html') return (await caches.match('/')) || (await caches.match('/index.html'));
  return caches.match(url.pathname);
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.startsWith('/api') || url.pathname.startsWith('/media')) return;
  if (url.pathname.startsWith('/socket.io') && !isSocketIoAsset(url.pathname)) return;

  const navigate = e.request.mode === 'navigate' || (e.request.headers.get('accept') || '').includes('text/html');

  // Navigation : on tente le réseau un court instant ; si ça traîne ou coupe, on ouvre la coque en cache.
  if (navigate) {
    e.respondWith((async () => {
      const cached = await matchShell(e.request);
      try {
        const res = await (cached ? fetchWithTimeout(e.request, NET_TIMEOUT_MS) : fetch(e.request));
        if (res && res.ok) putOk('/', res.clone()).catch(() => {});
        return res;
      } catch {
        return cached || caches.match('/') || Response.error();
      }
    })());
    return;
  }

  // Coque (CSS / JS / icônes / socket.io.js) : cache d'abord, mise à jour en arrière-plan.
  if (isShellPath(url.pathname) || isSocketIoAsset(url.pathname)) {
    e.respondWith((async () => {
      const cached = await matchShell(e.request);
      const refresh = fetch(e.request).then((res) => { if (res && res.ok) putOk(e.request, res).catch(() => {}); return res; }).catch(() => null);
      if (cached) { refresh; return cached; }
      const res = await refresh;
      return res || Response.error();
    })());
    return;
  }

  // Autres GET même origine : réseau avec repli cache, sans bloquer indéfiniment.
  e.respondWith((async () => {
    const cached = await caches.match(e.request);
    try {
      const res = await (cached ? fetchWithTimeout(e.request, NET_TIMEOUT_MS) : fetch(e.request));
      if (res && res.ok) putOk(e.request, res).catch(() => {});
      return res;
    } catch {
      return cached || Response.error();
    }
  })());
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
