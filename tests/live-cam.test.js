import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import Cam from '../public/live-cam.js';
import appMod from '../src/app.js';

const err = (name, message) => Object.assign(new Error(message || name), { name });
const fakeStream = (video = 1) => { const tr = []; return { getVideoTracks: () => Array.from({ length: video }), getTracks: () => tr, id: 's' }; };

describe('live-cam : replis getUserMedia', () => {
  it('essaie portrait+micro, puis caméra+micro, puis caméra seule', () => {
    const sets = Cam.constraintSets('user');
    expect(sets[0]).toEqual({ video: { facingMode: 'user', width: { ideal: 720 }, height: { ideal: 1280 } }, audio: true });
    expect(sets[1]).toEqual({ video: true, audio: true });
    expect(sets[2]).toEqual({ video: true, audio: false });
  });
  it('retourne le premier flux disponible sans insister', async () => {
    const calls = []; const s = fakeStream();
    const out = await Cam.openCamera(async (c) => { calls.push(c); return s; }, 'user');
    expect(out).toBe(s); expect(calls).toHaveLength(1);
  });
  it('retombe sur caméra seule quand le micro échoue (OverconstrainedError puis NotAllowedError)', async () => {
    const calls = []; const s = fakeStream();
    const out = await Cam.openCamera(async (c) => { calls.push(c); if (c.audio) throw err(calls.length === 1 ? 'OverconstrainedError' : 'NotAllowedError'); return s; }, 'user');
    expect(out).toBe(s); expect(calls).toHaveLength(3); expect(calls[2]).toEqual({ video: true, audio: false });
  });
  it('mode sans micro (changement de caméra) : ne demande jamais le micro', async () => {
    const calls = [];
    await Cam.openCamera(async (c) => { calls.push(c); if (calls.length === 1) throw err('OverconstrainedError'); return fakeStream(); }, 'environment', { audio: false });
    expect(calls.every((c) => c.audio === false)).toBe(true); expect(calls[0].video.facingMode).toBe('environment');
  });
  it('lève la dernière erreur si tout échoue, et refuse un flux sans piste vidéo', async () => {
    await expect(Cam.openCamera(async () => { throw err('NotFoundError'); }, 'user')).rejects.toMatchObject({ name: 'NotFoundError' });
    await expect(Cam.openCamera(async () => fakeStream(0), 'user')).rejects.toMatchObject({ name: 'NotFoundError' });
    await expect(Cam.openCamera(null, 'user')).rejects.toMatchObject({ name: 'NotSupportedError' });
  });
  it('messages FR/AR précis par type d’erreur', () => {
    for (const n of ['NotAllowedError', 'NotFoundError', 'NotReadableError', 'OverconstrainedError', 'SecurityError']) {
      const i = Cam.errorInfo(err(n)); expect(i.key).toBe(n); expect(i.fr.length).toBeGreaterThan(10); expect(/[\u0600-\u06FF]/.test(i.ar)).toBe(true);
    }
    expect(Cam.errorInfo(err('PermissionDeniedError')).key).toBe('NotAllowedError');
    expect(Cam.errorInfo(err('NotAllowedError')).fr).toMatch(/Permission refus/);
    expect(Cam.errorInfo(err('NotFoundError')).fr).toMatch(/Aucune caméra/);
    expect(Cam.errorInfo(err('NotReadableError')).fr).toMatch(/autre application/);
    expect(Cam.errorInfo(err('Weird', 'boom')).fr).toMatch(/boom/);
  });
});

describe('front : garde-fous caméra', () => {
  const pub = path.join(__dirname, '../public');
  const files = fs.readdirSync(pub).filter((f) => f.endsWith('.js'));
  it('aucun $(…).forEach/map/filter (querySelector renvoie un seul élément : utiliser $$) — régression qui cassait tout le Live', () => {
    for (const f of files) {
      const src = fs.readFileSync(path.join(pub, f), 'utf8');
      const bad = src.split('\n').map((l, i) => [i + 1, l]).filter(([, l]) => /(^|[^$\w.])\$\((?:'[^']*'|"[^"]*"|`[^`]*`)(?:\s*,\s*[^)]*)?\)\.(forEach|map|filter|some|every)\(/.test(l));
      expect(bad.map(([n]) => f + ':' + n)).toEqual([]);
    }
  });
  it('index.html charge live-cam.js avant salon.js, et le service worker le met en cache (version à jour)', () => {
    const html = fs.readFileSync(path.join(pub, 'index.html'), 'utf8');
    const lazy = fs.readFileSync(path.join(pub, 'lazy-features.js'), 'utf8');
    expect(html).toContain('/boot-loader.js');
    expect(fs.readFileSync(path.join(pub, 'boot-loader.js'), 'utf8')).toContain('/lazy-features.js');
    expect(lazy.indexOf('/live-cam.js')).toBeGreaterThan(-1);
    expect(lazy.indexOf('/live-cam.js')).toBeLessThan(lazy.indexOf('/salon.js'));
    const sw = fs.readFileSync(path.join(pub, 'sw.js'), 'utf8');
    expect(sw).toMatch(/live-cam\.js/); expect(sw).toMatch(/watine-v([8-9]|\d{2,})/);
  });
  it('salon.js : plus de getUserMedia direct ; heart-ar réutilise la caméra du Live (aucun getUserMedia)', () => {
    expect(fs.readFileSync(path.join(pub, 'salon.js'), 'utf8')).not.toMatch(/getUserMedia\(\{/);
    const ar = fs.readFileSync(path.join(pub, 'live-heart-ar.js'), 'utf8');
    expect(ar).not.toMatch(/getUserMedia/); expect(ar).toMatch(/ensureCam/);
  });
});

describe('en-têtes HTTP : caméra et micro autorisés', () => {
  it('Permissions-Policy autorise camera/microphone pour l’origine ; CSP sans blocage media', async () => {
    const pool = { query: async () => ({ rows: [] }), connect: async () => ({ query: async () => ({ rows: [] }), release() {} }) };
    const a = appMod.createApp({ pool, jwtSecret: 'x'.repeat(40), log: { info() {}, warn() {}, error() {} } });
    await new Promise((r) => a.server.listen(0, r));
    try {
      const res = await fetch('http://127.0.0.1:' + a.server.address().port + '/');
      const pp = res.headers.get('permissions-policy');
      expect(pp).toMatch(/camera=\(self\)/); expect(pp).toMatch(/microphone=\(self\)/);
      expect(res.headers.get('feature-policy')).toBeNull();
      expect(res.headers.get('cross-origin-embedder-policy')).toBeNull();
      const csp = res.headers.get('content-security-policy');
      expect(csp).toMatch(/media-src 'self' blob: mediastream:/); expect(csp).toMatch(/cdn\.jsdelivr\.net/);
    } finally { a.server.close(); }
  });
});
