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
  it('main tendue vers la caméra (taille ×1.35) → throw + cooldown respecté, puis relance possible', () => {
    const g = HG.createHeartGesture();
    run(g, [[hand(0.5, 0.72, 0.12), 0], [hand(0.5, 0.72, 0.12), 400]]);
    expect(g.update(hand(0.5, 0.7, 0.13), 600).event).toBeNull(); // petite variation : rien
    const t = g.update(hand(0.5, 0.6, 0.12 * 1.4), 1200);
    expect(t).toMatchObject({ event: 'throw', state: 'thrown' });
    expect(t.intensity).toBeGreaterThanOrEqual(1.3);
    expect(t.from).toBeTruthy();
    // pendant le cooldown : impossible de relancer
    const again = run(g, [[hand(0.5, 0.72, 0.12), 1500], [hand(0.5, 0.72, 0.12), 1950], [hand(0.5, 0.6, 0.2), 2300]]);
    expect(again.some((r) => r.event === 'throw' || r.event === 'grab')).toBe(false);
    expect(g.manualThrow(2400).event).toBeNull();
    // après 2.5 s : nouveau cycle
    const later = run(g, [[hand(0.5, 0.72, 0.12), 3800], [hand(0.5, 0.72, 0.12), 3900], [hand(0.5, 0.72, 0.12), 4300], [hand(0.5, 0.6, 0.18), 4500]]);
    expect(later.map((r) => r.event)).toContain('grab');
    expect(later.at(-1).event).toBe('throw');
  });
  it('poussée rapide vers le haut / le centre → throw ; main perdue → le cœur tombe', () => {
    const g = HG.createHeartGesture();
    run(g, [[hand(0.5, 0.8), 0], [hand(0.5, 0.8), 400]]);
    expect(g.update(hand(0.5, 0.42), 600)).toMatchObject({ event: 'throw', reason: 'push' });
    const g2 = HG.createHeartGesture();
    run(g2, [[hand(0.5, 0.8), 0], [hand(0.5, 0.8), 400]]);
    expect(g2.update(null, 700).state).toBe('holding'); // perte brève tolérée
    expect(g2.update(null, 1100)).toMatchObject({ state: 'idle', event: 'drop' });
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
    expect(html).toContain('/heart-gesture.js'); expect(html).toContain('/live-heart-ar.js');
    expect(html).not.toContain('tasks-vision');
    const js = fs.readFileSync(new URL('../public/live-heart-ar.js', import.meta.url), 'utf8');
    expect(js).toMatch(/await import\(VISION\)/);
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
