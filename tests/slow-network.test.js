import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import zlib from 'node:zlib';
import appMod from '../src/app.js';

const read = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');

describe('Chargement Watine sur réseau très faible', () => {
  const html = read('public/index.html');
  const sw = read('public/sw.js');
  const app = read('public/app.js');
  const css = read('public/style.css');
  const i18n = read('public/i18n.js');
  const server = read('src/app.js');

  it('coque visible tout de suite : splash inline, scripts defer, préchargement CSS/JS', () => {
    expect(html).toContain('id="boot"');
    expect(html).toContain('id="bootCss"');
    expect(html).toContain('Chargement');
    expect(html).toContain('rel="preload" href="/style.css"');
    expect(html).toContain('<script src="/boot-loader.js"></script>');
    const boot = read('public/boot-loader.js');
    expect(boot.indexOf('/socket.io/socket.io.js')).toBeLessThan(boot.indexOf('/i18n.js'));
    expect(boot.indexOf('/i18n.js')).toBeLessThan(boot.indexOf('/app.js'));
    expect(boot).toContain('/calls.js');
    expect(boot).toContain('/install-prompt.js');
    expect(boot).toContain('/lazy-features.js');
    expect(html).not.toContain('<script defer src="/live-cam.js"></script>');
    expect(read('public/lazy-features.js')).toContain('/salon.js');
    expect(css).toContain('#boot.boot');
    expect(server).toContain("style-src 'self' 'sha256-72f2h3T1bgZUB4dRv4SMKmsjFJq8BrhFEX8LsjOy/JM='");
  });

  it('service worker v23 : cache-first pour la coque, délai réseau court, socket.io.js précaché, install résiliente', () => {
    expect(sw).toContain("const CACHE = 'watine-v23'");
    expect(sw).toContain("'/socket.io/socket.io.js'");
    expect(sw).toContain('NET_TIMEOUT_MS');
    expect(sw).toContain('cache.add(url).catch');
    expect(sw).toContain('skipWaiting');
    expect(sw).not.toContain('c.addAll(SHELL)');
    expect(sw).toContain("e.request.mode === 'navigate'");
    expect(sw).toContain('if (cached) { refresh; return cached; }');
    expect(sw).toContain("self.addEventListener('push'");
    expect(sw).toContain('self.registration.showNotification');
  });

  it('le client ne déconnecte plus sur une micro-coupure, timeout fetch, reconnexion Socket.io infinie', () => {
    expect(app).toContain('AbortController');
    expect(app).toContain('25000');
    expect(app).toContain("localStorage.setItem('wa_me'");
    expect(app).toContain('reconnectionAttempts: Infinity');
    expect(app).toContain("updateViaCache: 'none'");
    expect(app).toContain("showBoot(t('retryOpen'))");
    expect(app).toContain("document.addEventListener('watine:ready'");
    expect(read('public/watine.js')).toContain('WA().S.me');
    expect(read('public/watine.js')).toContain("watine:ready");
    expect(app).not.toMatch(/catch \(err\) \{ if \(err\.code === 'network'\) \{ toast\(errText\('network'\)\); \} logout\(\); \}/);
    expect(i18n).toContain('offlineNow');
    expect(i18n).toContain('reconnecting');
    expect(server).toContain('pingTimeout: 60000');
    expect(server).toContain('gzipMiddleware');
  });
});

describe('HTTP : gzip + en-têtes de cache', () => {
  let server, base;
  beforeAll(async () => {
    const pool = { query: async () => ({ rows: [{ n: 0 }], rowCount: 0 }), connect: async () => ({ query: async () => ({ rows: [] }), release() {} }) };
    const a = appMod.createApp({ pool, jwtSecret: 'x'.repeat(40), log: { info() {}, warn() {}, error() {} } });
    server = a.server;
    await new Promise((r) => server.listen(0, r));
    base = 'http://127.0.0.1:' + server.address().port;
  });
  afterAll(() => { server && server.close(); });

  it('compresse style.css et app.js en gzip, sans compresser une réponse déjà petite hors texte utile', async () => {
    const css = await fetch(base + '/style.css', { headers: { 'Accept-Encoding': 'gzip' } });
    expect(css.headers.get('content-encoding')).toBe('gzip');
    const cssBuf = Buffer.from(await css.arrayBuffer());
    // fetch Node décompresse tout seul : on vérifie aussi la taille brute via http
    expect(cssBuf.length).toBeGreaterThan(1000);
    const raw = await new Promise((resolve, reject) => {
      const http = require('node:http');
      http.get(base + '/style.css', { headers: { 'Accept-Encoding': 'gzip' } }, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ headers: res.headers, body: Buffer.concat(chunks) }));
      }).on('error', reject);
    });
    expect(raw.headers['content-encoding']).toBe('gzip');
    expect(raw.body.length).toBeLessThan(fs.statSync(new URL('../public/style.css', import.meta.url)).size);
    const inflated = zlib.gunzipSync(raw.body).toString('utf8');
    expect(inflated).toContain('#boot.boot');
  });

  it('HTML en no-cache, JS/CSS réutilisables quelques minutes, SW jamais mis en cache long', async () => {
    const home = await fetch(base + '/');
    expect(home.headers.get('cache-control')).toBe('no-cache');
    const js = await fetch(base + '/app.js');
    expect(js.headers.get('cache-control')).toMatch(/max-age=120/);
    const sw = await fetch(base + '/sw.js');
    expect(sw.headers.get('cache-control')).toBe('no-cache');
    const icon = await fetch(base + '/icons/icon.svg');
    expect(icon.headers.get('cache-control')).toMatch(/max-age=86400/);
  });
});
