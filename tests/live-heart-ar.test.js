import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import http from 'node:http';
import express from 'express';
import { Server } from 'socket.io';
import { io as ioc } from 'socket.io-client';
import HG from '../public/heart-gesture.js';
import W from '../src/watine-logic.js';
import L from '../src/logic.js';
import watineMod from '../src/watine.js';

// Main synthétique (21 points MediaPipe) centrée en (cx, cy), de taille « size ».
function hand(cx, cy, size = 0.12) {
  const pts = [];
  pts[0] = { x: cx, y: cy + size * 0.6, z: 0 }; // poignet
  const mcp = [[1, -0.35, 0.35], [5, -0.3, -0.2], [9, -0.05, -0.28], [13, 0.18, -0.24], [17, 0.38, -0.12]];
  for (const [i, dx, dy] of mcp) pts[i] = { x: cx + dx * size, y: cy + dy * size, z: 0 };
  for (let i = 1; i < 21; i++) if (!pts[i]) { const base = pts[Math.floor((i - 1) / 4) * 4 + 1] || pts[5]; const k = ((i - 1) % 4) + 1; pts[i] = { x: base.x, y: base.y - k * size * 0.18, z: 0 }; }
  return pts;
}
const run = (g, frames) => frames.map(([lm, t]) => g.update(lm, t));

describe('Cœur à la main — machine à états du geste (pure)', () => {
  it('main dans la zone poitrine → idle → charging → holding après le temps de pose', () => {
    const g = HG.createHeartGesture();
    expect(g.update(hand(0.5, 0.3), 0).state).toBe('idle'); // visage / haut du cadre : rien
    expect(g.update(hand(0.5, 0.72), 100).state).toBe('charging');
    const mid = g.update(hand(0.5, 0.72), 300);
    expect(mid.state).toBe('charging');
    expect(mid.progress).toBeGreaterThan(0.5);
    const r = g.update(hand(0.5, 0.72), 460);
    expect(r).toMatchObject({ state: 'holding', event: 'grab' });
    expect(r.heart.x).toBeCloseTo(HG.palmCenter(hand(0.5, 0.72)).x, 5);
  });
  it('sortie de zone pendant la pose ou main absente → retour à idle (pas de cœur)', () => {
    const g = HG.createHeartGesture();
    g.update(hand(0.5, 0.7), 0);
    expect(g.update(hand(0.1, 0.2), 200).state).toBe('idle');
    g.update(hand(0.5, 0.7), 300);
    expect(g.update(null, 600).state).toBe('idle');
    expect(g.heart).toBeNull();
  });
  it('le cœur suit la paume en temps réel pendant holding', () => {
    const g = HG.createHeartGesture({ smooth: 1 });
    run(g, [[hand(0.5, 0.72), 0], [hand(0.5, 0.72), 400]]);
    expect(g.state).toBe('holding');
    const a = g.update(hand(0.62, 0.66), 433);
    expect(a.heart.x).toBeCloseTo(HG.palmCenter(hand(0.62, 0.66)).x, 5);
    expect(a.heart.y).toBeCloseTo(HG.palmCenter(hand(0.62, 0.66)).y, 5);
    const g2 = HG.createHeartGesture(); // lissage par défaut : converge vers la paume
    run(g2, [[hand(0.5, 0.72), 0], [hand(0.5, 0.72), 400]]);
    let s; for (let i = 1; i <= 10; i++) s = g2.update(hand(0.35, 0.6), 400 + i * 33);
    expect(s.heart.x).toBeCloseTo(HG.palmCenter(hand(0.35, 0.6)).x, 2);
    expect(s.state).toBe('holding');
  });
  it('MediaPipe : pose de 900 ms sans lancer possible, puis poussée franche (×1.85, rapide, 2 images) → throw ; cooldown 2,5 s', () => {
    const g = HG.createHeartGesture();
    run(g, [[hand(0.5, 0.72, 0.12), 0], [hand(0.5, 0.72, 0.12), 400]]);
    expect(g.state).toBe('holding');
    // surge pendant la phase de pose (< 900 ms après le cœur) : ignoré
    const early = run(g, [[hand(0.5, 0.7, 0.2), 440], [hand(0.5, 0.7, 0.28), 470], [hand(0.5, 0.7, 0.3), 500]]);
    expect(early.some((r) => r.event === 'throw')).toBe(false);
    for (let t = 530; t <= 1700; t += 33) g.update(hand(0.5, 0.72, 0.12), t); // se repose
    expect(g.state).toBe('holding');
    const f1 = g.update(hand(0.5, 0.68, 0.24), 1733); expect(f1.event).toBeNull(); // 1re image de la poussée : pas encore
    const f2 = g.update(hand(0.5, 0.64, 0.27), 1766); // 2e image consécutive
    expect(f2).toMatchObject({ event: 'throw', reason: 'push', state: 'thrown' }); expect(f2.intensity).toBeGreaterThanOrEqual(1.85);
    const again = run(g, [[hand(0.5, 0.72, 0.12), 2000], [hand(0.5, 0.72, 0.12), 2500], [hand(0.5, 0.6, 0.3), 3000]]);
    expect(again.some((r) => r.event === 'throw')).toBe(false); expect(g.manualThrow(3100).event).toBeNull();
  });
  it('MediaPipe : 60 s à bouger / lever / baisser la main et respirer → toujours holding, 0 lancer, cœur sur la paume', () => {
    const g = HG.createHeartGesture(); run(g, [[hand(0.5, 0.72, 0.12), 0], [hand(0.5, 0.72, 0.12), 400]]);
    let throws = 0, st, maxErr = 0;
    for (let t = 433; t <= 60000; t += 33) {
      const k = t / 1000; const cx = 0.5 + 0.3 * Math.sin(k * 0.9); const cy = 0.55 + 0.3 * Math.sin(k * 0.6 + 1); // traverse tout l'écran, y compris vers le haut
      const size = 0.12 * (1 + 0.1 * Math.sin(k * 1.7) + 0.1 * (k / 60)); // respiration + lente dérive du bras (+10 %)
      const lm = hand(cx, cy, size); st = g.update(lm, t); if (st.event === 'throw') throws++;
      if (t > 3000) maxErr = Math.max(maxErr, Math.hypot(st.heart.x - HG.palmCenter(lm).x, st.heart.y - HG.palmCenter(lm).y));
    }
    expect(throws).toBe(0); expect(st.state).toBe('holding'); expect(maxErr).toBeLessThan(0.15);
    expect(g.update(null, 60400).state).toBe('holding'); expect(g.update(null, 61500).state).toBe('holding'); // ombre brève tolérée (1,8 s)
    expect(g.update(null, 62300)).toMatchObject({ state: 'idle', event: 'drop' });
  });
  it('choix de la main : suit la main déjà suivie, sinon celle sur la poitrine ; entrées invalides ignorées', () => {
    const face = hand(0.5, 0.25); const chest = hand(0.45, 0.75);
    expect(HG.pickHand([face, chest], null)).toBe(chest);
    expect(HG.pickHand([face, chest], HG.palmCenter(face))).toBe(face);
    expect(HG.pickHand([[{ x: NaN, y: 1 }]], null)).toBeNull();
    expect(HG.createHeartGesture().update([{ x: 1 }], 0).state).toBe('idle');
  });
  it('front : bouton 💖 dans le salon, scripts chargés, MediaPipe chargé à la demande seulement', () => {
    const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
    for (const id of ['lrHeartAR', 'lrGames', 'lrDet', 'lrGift']) expect(html).toContain('id="' + id + '"');
    const lazy = fs.readFileSync(new URL('../public/lazy-features.js', import.meta.url), 'utf8');
    expect(html).toContain('/boot-loader.js');
    expect(fs.readFileSync(new URL('../public/boot-loader.js', import.meta.url), 'utf8')).toContain('/lazy-features.js');
    expect(lazy).toContain('/heart-gesture.js'); expect(lazy).toContain('/live-heart-ar.js');
    expect(html).not.toContain('tasks-vision');
    const js = fs.readFileSync(new URL('../public/live-heart-ar.js', import.meta.url), 'utf8');
    expect(js).toMatch(/import\(VISION\)/);
    expect(js).toContain('hand_landmarker.task');
    for (const ev of ['live:heart_throw', 'live:heart_shower', 'salon:close']) expect(js).toContain(ev);
  });
});

function fakeDb() {
  const users = new Map();
  for (const [id, pseudo] of [[1, 'le watine'], [2, 'abdoulaye'], [3, 'albadawiya']]) users.set(id, { id, pseudo, role: 'user', coins: 100, xp: 0, active_minutes: 0, points_earned: 0, avatar_frame: null, live_skin: null, skin_until: null });
  const q = async (sql, p = []) => {
    const u = users.get(Number(p[0]));
    if (/points_earned=points_earned\+\$2/.test(sql)) { if (!u) return { rows: [] }; u.coins += p[1]; u.points_earned += p[1]; u.xp += p[2]; return { rows: [{ ...u }] }; }
    return { rows: [] };
  };
  return { users, q };
}

describe('Cœur à la main — Socket.IO live:heart_throw → live:heart_shower', () => {
  let server, base, db, nowMs = 5e9;
  beforeAll(async () => {
    db = fakeDb();
    const app = express(); app.use(express.json());
    server = http.createServer(app);
    const io = new Server(server);
    const w = watineMod.attachWatine({ app, io, q: db.q, auth: (req, res, next) => next(), wrap: (f) => f, fail: (res, s, e) => res.status(s).json({ error: e }), L, presence: { isOnline: () => true }, pool: null, opts: { now: () => nowMs } });
    io.use((s, next) => { const u = db.users.get(Number(s.handshake.auth.token)); if (!u) return next(new Error('unauthorized')); s.data.uid = u.id; next(); });
    io.on('connection', (s) => {
      s.join('u:' + s.data.uid);
      const guard = (fn) => async (data, ack) => { const reply = typeof ack === 'function' ? ack : () => {}; try { await fn({ ...db.users.get(s.data.uid) }, data || {}, reply); } catch (e) { reply({ error: 'server_error', msg: e.message }); } };
      w.onSocket(s, s.data.uid, guard);
    });
    await new Promise((r) => server.listen(0, r));
    base = 'http://127.0.0.1:' + server.address().port;
  });
  afterAll(() => server && server.close());
  const sock = (tok) => new Promise((res, rej) => { const s = ioc(base, { auth: { token: tok }, transports: ['websocket'], forceNew: true }); s.on('connect', () => res(s)); s.on('connect_error', rej); });
  const emit = (s, ev, data) => new Promise((res) => s.emit(ev, data, res));
  const next = (s, ev, pred = () => true) => new Promise((res) => { const h = (m) => { if (pred(m)) { s.off(ev, h); res(m); } }; s.on(ev, h); });

  it('diffuse la pluie de cœurs à tout le salon, annonce chat, +points réaction, cooldown serveur 2.5 s', async () => {
    expect(watineMod.HEART_COOLDOWN_MS).toBe(2500);
    const a = await sock('1'); const b = await sock('2'); const c = await sock('3'); const out = await sock('3');
    const st = await emit(a, 'live:start', { title: 'Cœurs' }); const id = st.live.id;
    const jb = await emit(b, 'live:join', { id }); await emit(c, 'live:join', { id });
    let leaked = false; out.on('live:heart_shower', () => { leaked = true; });
    expect((await emit(out, 'live:heart_throw', { id })).error).toBe('live_not_found'); // pas membre du salon
    const showerA = next(a, 'live:heart_shower'); const showerC = next(c, 'live:heart_shower');
    const chatA = next(a, 'live:chat', (m) => m.system === 'heart');
    const before = db.users.get(2).coins;
    const r = await emit(b, 'live:heart_throw', { id, intensity: 9, gesture: true });
    expect(r).toMatchObject({ ok: true, earned: W.POINTS.reaction });
    const sa = await showerA;
    expect(sa).toMatchObject({ id, fromSid: jb.self, fromId: 2, fromName: 'abdoulaye', intensity: 2, gesture: true });
    expect(typeof sa.ts).toBe('number');
    expect(sa).toHaveProperty('fromAvatar');
    expect((await showerC).fromId).toBe(2);
    expect((await chatA).user).toMatchObject({ pseudo: 'abdoulaye' });
    expect(db.users.get(2).coins).toBe(before + W.POINTS.reaction);
    expect((await emit(b, 'live:heart_throw', { id })).error).toBe('cooldown');
    nowMs += 1000; expect((await emit(b, 'live:heart_throw', { id })).error).toBe('cooldown');
    nowMs += 1600; expect((await emit(b, 'live:heart_throw', { id })).ok).toBe(true);
    expect((await emit(a, 'live:heart_throw', { id })).ok).toBe(true); // cooldown par utilisateur
    expect((await emit(b, 'live:heart_throw', { id: 'nope' })).error).toBe('live_not_found');
    await new Promise((res) => setTimeout(res, 50));
    expect(leaked).toBe(false);
    await emit(a, 'live:end', { id }); a.close(); b.close(); c.close(); out.close();
  }, 10000);
});

// ---------- Détecteur local zéro téléchargement + CSP + cadeaux dans le Live ----------
import HV from '../public/heart-vision.js';
const VW = 96, VH = 128;
function frame(rects = [], base = 110, noise = 0, seed = 1) {
  const d = new Uint8ClampedArray(VW * VH * 4); let s = seed;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (let i = 0; i < VW * VH; i++) { const v = base + (noise ? (rnd() - 0.5) * noise : 0); d[i * 4] = v; d[i * 4 + 1] = v; d[i * 4 + 2] = v; d[i * 4 + 3] = 255; }
  for (const r of rects) for (let y = r.y; y < r.y + r.s; y++) for (let x = r.x; x < r.x + r.s; x++) { const i = y * VW + x; d[i * 4] = 225; d[i * 4 + 1] = 170; d[i * 4 + 2] = 140; }
  return d;
}
function calibrated() { const v = HV.create(); for (let i = 0; i < 5; i++) v.feed(frame([], 110, 6, i + 1), i * 66); return v; }
const blob = (v, f, t, hold) => { const r = v.feed(f, t, { hold }); return r.obs; };

describe('Détecteur local (96×128, zéro téléchargement)', () => {
  it('calibre le fond en ~5 images puis détecte une main entrant dans la zone poitrine', () => {
    const v = HV.create();
    for (let i = 0; i < 5; i++) { const r = v.feed(frame([], 110, 6, i + 1), i * 66); expect(r.obs).toBeNull(); expect(r.calibrating).toBe(true); }
    expect(v.ready).toBe(true);
    expect(blob(v, frame([], 110, 6, 9), 400)).toBeNull(); // rien devant la caméra
    const o = blob(v, frame([{ x: 40, y: 80, s: 20 }], 110, 6, 10), 466);
    expect(o).toBeTruthy();
    expect(o.x).toBeCloseTo(50 / VW, 1); expect(o.y).toBeCloseTo(90 / VH, 1);
    expect(o.area).toBeGreaterThan(0.03);
  });
  it('mouvement en dehors de la zone poitrine ignoré ; changement global (lumière) → nouvelle référence, pas de faux cœur', () => {
    const v = calibrated();
    expect(blob(v, frame([{ x: 40, y: 10, s: 30 }], 110, 6, 4), 400)).toBeNull(); // visage / haut du cadre
    const r = v.feed(frame([], 200, 6, 5), 500); // flash lumineux global
    expect(r.obs).toBeNull(); expect(r.rebased).toBe(true);
    expect(blob(v, frame([], 200, 6, 6), 566)).toBeNull();
  });
  it('détecteur local : cœur après ~400 ms, 60 s de mouvements sur tout l’écran = 0 lancer, puis poussée franche → throw', () => {
    const v = calibrated(); const g = HG.createHeartGesture(HG.LOCAL_OPTIONS);
    let t = 1000; const ev = []; let st;
    const step = (rects) => { t += 66; const hold = g.state === 'holding' || g.state === 'charging'; st = g.updateBlob(blob(v, frame(rects, 110, 6, t), t, hold), t); if (st.event) ev.push(st.event); return st; };
    expect(step([]).state).toBe('idle');
    for (let i = 0; i < 4; i++) step([{ x: 40, y: 80, s: 20 }]);
    expect(st.state).toBe('charging');
    for (let i = 0; i < 4; i++) step([{ x: 40, y: 80, s: 20 }]);
    expect(st.state).toBe('holding'); expect(ev).toContain('grab');
    // poussée dans la phase de pose (< 900 ms) : ignorée
    step([{ x: 24, y: 66, s: 48 }]); step([{ x: 24, y: 66, s: 48 }]);
    expect(ev.filter((e) => e === 'throw').length).toBe(0);
    for (let i = 0; i < 20; i++) step([{ x: 40, y: 80, s: 20 }]);
    // 60 s à 15 fps : la main (20 px, respiration ±2 px) parcourt tout l'écran, y compris le haut (hors zone poitrine) ; fond gelé
    let maxErr = 0; const frames = Math.round(60000 / 66);
    for (let i = 0; i < frames; i++) {
      const k = (i * 66) / 1000; const x = Math.round(38 + 26 * Math.sin(k * 0.8)); const y = Math.round(70 + 34 * Math.sin(k * 0.55 + 1)); const s = 20 + Math.round(2 * Math.sin(k * 1.9));
      step([{ x, y, s }]);
      if (i > 20) maxErr = Math.max(maxErr, Math.hypot(st.heart.x - (x + s / 2) / VW, st.heart.y - (y + s / 2) / VH));
    }
    expect(ev.filter((e) => e === 'throw').length).toBe(0); expect(ev).not.toContain('drop');
    expect(st.state).toBe('holding'); expect(maxErr).toBeLessThan(0.2);
    // poussée franche vers l'écran : surface ×2.1+ et ≥ 25 % de la zone suivie, 2 images → throw
    for (let i = 0; i < 10; i++) step([{ x: 40, y: 80, s: 20 }]);
    const f1 = step([{ x: 22, y: 62, s: 50 }]); expect(f1.event).toBeNull();
    const f2 = step([{ x: 21, y: 61, s: 52 }]);
    expect(f2).toMatchObject({ event: 'throw', state: 'thrown' }); expect(f2.intensity).toBeGreaterThanOrEqual(1.3);
    for (let i = 0; i < 20; i++) step([{ x: 40, y: 80, s: 20 }]);
    expect(ev.filter((e) => e === 'throw').length).toBe(1); expect(g.manualThrow(t).event).toBeNull();
  }, 20000);
  it('main plus grosse mais pas assez (×1.5, < 25 %) ou une seule image : jamais de lancer', () => {
    const v = calibrated(); const g = HG.createHeartGesture(HG.LOCAL_OPTIONS); let t = 0; let thrown = 0;
    const step = (rects) => { t += 66; const st = g.updateBlob(blob(v, frame(rects, 110, 6, t + 3), t, g.state === 'holding' || g.state === 'charging'), t); if (st.event === 'throw') thrown++; return st; };
    for (let i = 0; i < 25; i++) step([{ x: 40, y: 80, s: 20 }]);
    expect(g.state).toBe('holding');
    for (let i = 0; i < 20; i++) step([{ x: 38, y: 78, s: 28 }]);
    step([{ x: 24, y: 66, s: 50 }]); step([{ x: 40, y: 80, s: 20 }]); // pic isolé d'une seule image
    expect(thrown).toBe(0);
  });
});

describe('💖 instantané, MediaPipe en arrière-plan silencieux', () => {
  const js = fs.readFileSync(new URL('../public/live-heart-ar.js', import.meta.url), 'utf8');
  const enable = js.slice(js.indexOf('async function enable()'), js.indexOf('function startLocal()'));
  it('enable() démarre la boucle locale AVANT tout chargement MediaPipe, sans pastille « chargement »', () => {
    expect(enable.indexOf('startLocal()')).toBeGreaterThan(-1);
    expect(enable.indexOf('requestAnimationFrame(loop)')).toBeLessThan(enable.indexOf('loadMediaPipe(seq)'));
    expect(enable).not.toMatch(/await import\(VISION\)/);
    expect(js).not.toMatch(/hud\('loading'/);
    expect(enable).toContain("hud('hint', 'tap')");
  });
  it('MediaPipe : délai de 8 s par étape, GPU puis repli CPU, échec silencieux (pas de toast ni de repli bloquant)', () => {
    const lm = js.slice(js.indexOf('async function loadMediaPipe'), js.indexOf('function mountFallback'));
    expect(lm).toMatch(/8000/); expect(lm).toContain("mk('GPU')"); expect(lm).toContain("mk('CPU')");
    expect(lm).not.toContain('toast('); expect(lm).not.toContain('H.fallback');
    expect(js).toContain('H.pendingLm'); expect(js).toContain("H.mode = 'mp'");
  });
  it('pastille FR/AR immédiate + petit bouton 💖 ; scripts chargés dans le bon ordre ; cache SW v9', () => {
    expect(js).toContain('✋ Main sur la poitrine → 💖 → Tendez vers l’écran'); expect(js).toContain('✋ ضع يدك على صدرك ← 💖 ← مدّها نحو الشاشة');
    expect(js).toContain("'💖'");
    const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
    const lazySrc = fs.readFileSync(new URL('../public/lazy-features.js', import.meta.url), 'utf8');
    const ix = (f) => lazySrc.indexOf('/' + f + '.js'); expect(ix('heart-gesture')).toBeLessThan(ix('heart-vision')); expect(ix('heart-vision')).toBeLessThan(ix('live-heart-ar'));
    const sw = fs.readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
    expect(sw).toMatch(/watine-v(?:1[0-9]|2[0-3])/); for (const f of ['heart-gesture', 'heart-vision', 'live-heart-ar']) expect(sw).toContain('/' + f + '.js');
  });
  it('CSP : WebAssembly + jsDelivr (script/worker) + Google Storage (modèle) + blob: autorisés pour MediaPipe', () => {
    const src = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
    const csp = src.slice(src.indexOf('const CSP = ['), src.indexOf("].join('; ')"));
    const dir = (n) => (csp.match(new RegExp('"' + n + ' ([^"]*)"')) || [])[1] || '';
    expect(dir('script-src')).toContain("'wasm-unsafe-eval'"); expect(dir('script-src')).toContain('https://cdn.jsdelivr.net');
    expect(dir('connect-src')).toContain('https://cdn.jsdelivr.net'); expect(dir('connect-src')).toContain('https://storage.googleapis.com'); expect(dir('connect-src')).toContain('blob:');
    expect(dir('worker-src')).toContain('blob:'); expect(dir('worker-src')).toContain('https://cdn.jsdelivr.net');
  });
});

describe('🎁 Cadeaux / 🎮 / 🔍 dans le Live', () => {
  const read = (f) => fs.readFileSync(new URL('../public/' + f, import.meta.url), 'utf8');
  it('🎁 seul dans le direct : le catalogue s’ouvre quand même (consultation) au lieu d’un toast caché derrière le Live', () => {
    const salon = read('salon.js'); const sg = salon.slice(salon.indexOf('function sendGift'), salon.indexOf('function giftFx') > 0 ? salon.indexOf('// Effets modernes') : undefined);
    expect(sg).toContain('browse: true'); expect(sg).not.toMatch(/return W\(\)\.toast\(T\('noViewersGift'\)\)/);
    const w = read('watine.js'); expect(w).toContain('opts.browse'); expect(w).toContain("showModal()");
    for (const c of ['flowers', 'skins', 'avatars', 'classic']) expect(w).toContain(c + ': ');
    const html = read('index.html');
    for (const id of ['lrGift', 'dlgGifts', 'giftTabs', 'giftGrid', 'lrGames', 'lrDet', 'lrGamePicker', 'lrDetPanel']) expect(html).toContain('id="' + id + '"');
    expect(html).toMatch(/<dialog id="dlgGifts"[\s\S]*?data-close/);
    expect(w).toMatch(/#dlgGifts \[data-close\]/);
  });
  it('le toast passe au-dessus du Live (z-index) ; les panneaux 🎮 / 🔍 sont dans le Live avec un z-index propre', () => {
    const css = read('style.css');
    const z = (sel) => Number((css.match(new RegExp('\\n' + sel.replace(/[.]/g, '\\.') + ' \\{[^}]*?z-index: (\\d+)')) || [])[1]);
    expect(z('.toast')).toBeGreaterThan(z('.live-room')); expect(z('.lr-game-picker')).toBeGreaterThan(0);
    expect(read('live-games.js')).toContain('lrGames'); expect(read('live-detect.js')).toContain('lrDet');
  });
  it('catalogue serveur : 4 onglets Fleurs / Skins / Avatars / Classiques', () => {
    const cats = new Set(W.giftCatalog().map((g) => g.cat)); expect([...cats].sort()).toEqual(['avatars', 'classic', 'flowers', 'skins']);
  });
});

