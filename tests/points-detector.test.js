import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import http from 'node:http';
import express from 'express';
import { Server } from 'socket.io';
import { io as ioc } from 'socket.io-client';
import W from '../src/watine-logic.js';
import DET from '../src/live-detector.js';
import L from '../src/logic.js';
import watineMod from '../src/watine.js';

describe('Points — règles pures', () => {
  it('horloge d’activité vérifiée côté serveur : pas de crédit avant 55 s, 1 minute ensuite, reset après une pause', () => {
    let t = 0; const c = new W.ActivityClock(() => t);
    expect(c.beat('u1')).toMatchObject({ credited: false, reason: 'start' });
    t = 5000; expect(c.beat('u1')).toMatchObject({ credited: false, reason: 'too_soon' });
    t = 20000; expect(c.beat('u1').credited).toBe(false); // ticks rapides refusés
    t = 60000; expect(c.beat('u1')).toMatchObject({ credited: true, minutes: 1, pts: W.POINTS.minute });
    t = 61000; expect(c.beat('u1').credited).toBe(false);
    t = 120000; expect(c.beat('u1').credited).toBe(true);
    t = 120000 + W.ACTIVE_GAP_MS + 1; expect(c.beat('u1')).toMatchObject({ credited: false, reason: 'start' });
  });
  it('récompenses des jeux en direct : participation + score + bonus gagnant, Watine IA exclue', () => {
    const a = W.liveGameAwards([{ uid: 1, pts: 40 }, { uid: 2, pts: 10 }, { uid: 0, pts: 99 }]);
    expect(a).toEqual([{ uid: 1, win: true, pts: 5 + 20 + 25 }, { uid: 2, win: false, pts: 5 + 5 }]);
    expect(W.liveGameAwards([{ uid: 3, pts: 0 }])).toEqual([{ uid: 3, win: false, pts: 5 }]);
    expect(W.liveGameAwards([{ uid: 1, pts: 1000 }])[0].pts).toBe(5 + 30 + 25);
  });
  it('catalogue moderne : fleurs, skins, avatars + classiques ; clés inconnues/prototype refusées', () => {
    const cat = W.giftCatalog();
    for (const c of ['flowers', 'skins', 'avatars', 'classic']) expect(cat.filter((g) => g.cat === c).length).toBeGreaterThanOrEqual(4);
    expect(cat.find((g) => g.id === 'skin_neon')).toMatchObject({ skin: 'neon', cat: 'skins' });
    expect(cat.find((g) => g.id === 'frame_crown')).toMatchObject({ frame: 'crown', cat: 'avatars' });
    expect(cat.every((g) => g.fr && g.ar && g.cost > 0)).toBe(true);
    expect(W.giftTransfer('__proto__')).toBeNull();
    expect(W.giftTransfer('neon_lotus')).toMatchObject({ cost: 250, toCoins: 125, cat: 'flowers' });
  });
  it('schéma : ajouts idempotents uniquement', () => {
    const sql = fs.readFileSync(new URL('../src/schema.sql', import.meta.url), 'utf8');
    for (const col of ['active_minutes', 'points_earned', 'avatar_frame', 'live_skin', 'skin_until']) expect(sql).toMatch(new RegExp('ADD COLUMN IF NOT EXISTS ' + col));
    expect(sql).not.toMatch(/DROP |TRUNCATE /i);
  });
  it('détecteur : nombre de questions identique client / serveur, bouton présent dans le salon', () => {
    const src = fs.readFileSync(new URL('../public/live-detect.js', import.meta.url), 'utf8');
    const block = src.slice(src.indexOf('const DET_QUESTIONS = ['), src.indexOf('];', src.indexOf('const DET_QUESTIONS = [')));
    expect((block.match(/fr:/g) || []).length).toBe(DET.DET_QUESTIONS_N);
    const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
    for (const id of ['lrDet', 'lrDetPanel', 'lrGames', 'lrGift', 'liveBanner', 'giftTabs', 'dlgPoints']) expect(html).toContain('id="' + id + '"');
    expect(html).toContain('/boot-loader.js');
    expect(fs.readFileSync(new URL('../public/boot-loader.js', import.meta.url), 'utf8')).toContain('/lazy-features.js');
    expect(fs.readFileSync(new URL('../public/lazy-features.js', import.meta.url), 'utf8')).toContain('/live-detect.js');
  });
  it('détecteur : verdict caché pendant le scan, révélé à la fin ; jauge caméra prise en compte', () => {
    const by = { uid: 1, sid: 'a', user: { pseudo: 'A' } }; const target = { uid: 2, sid: 'b', user: { pseudo: 'B' } };
    expect(DET.createScan({ by, target, question: '  ' }).error).toBe('det_question');
    const s = DET.createScan({ by, target, question: 'Tu m’aimes ?', now: 0, ms: 1000, lieScore: 82 }).scan;
    expect(DET.publicScan(s, 500)).toMatchObject({ phase: 'scan', result: null, targetUid: 2 });
    expect(JSON.stringify(DET.publicScan(s, 500))).not.toContain('verdict');
    expect(DET.publicScan(s, 1000).result).toMatchObject({ verdict: 'lie', pct: 82 });
    const t2 = DET.createScan({ by, target, qIdx: 3, now: 0, rand: () => 0.9 }).scan;
    expect(t2).toMatchObject({ verdict: 'truth', qIdx: 3 });
  });
});

// Faux Postgres en mémoire : reproduit les requêtes utilisées (débit atomique « coins>=$2 », gains, cadres).
function fakeDb() {
  const users = new Map();
  for (const [id, pseudo] of [[1, 'le watine'], [2, 'abdoulaye'], [3, 'albadawiya']]) users.set(id, { id, pseudo, role: 'user', coins: 100, xp: 0, active_minutes: 0, points_earned: 0, avatar_frame: null, live_skin: null, skin_until: null });
  const log = [];
  const q = async (sql, p = []) => {
    log.push(sql);
    const u = users.get(Number(p[0]));
    if (/set coins=coins-\$2 where id=\$1 and coins>=\$2/.test(sql)) { if (!u || u.coins < p[1]) return { rows: [] }; u.coins -= p[1]; return { rows: [{ ...u }] }; }
    if (/set coins=greatest\(0, coins\+\$2\), xp=greatest\(0, xp\+\$3\)/.test(sql)) { if (!u) return { rows: [] }; u.coins = Math.max(0, u.coins + p[1]); u.xp += p[2]; return { rows: [{ ...u }] }; }
    if (/points_earned=points_earned\+\$2/.test(sql)) { if (!u) return { rows: [] }; u.coins += p[1]; u.points_earned += p[1]; u.xp += p[2]; if (/active_minutes/.test(sql)) u.active_minutes += 1; return { rows: [{ ...u }] }; }
    if (/set live_skin=\$2/.test(sql)) { u.live_skin = p[1]; u.skin_until = new Date(Date.now() + 864e5); return { rows: [{ ...u }] }; }
    if (/set avatar_frame=\$2/.test(sql)) { u.avatar_frame = p[1]; return { rows: [{ ...u }] }; }
    return { rows: [] };
  };
  return { users, q, log };
}

describe('Salon Direct — détecteur en direct, points et cadeaux modernes (Socket.IO)', () => {
  let server, base, db, nowMs = 1e9;
  beforeAll(async () => {
    db = fakeDb();
    const app = express(); app.use(express.json());
    server = http.createServer(app);
    const io = new Server(server);
    const presence = { isOnline: () => true };
    const w = watineMod.attachWatine({ app, io, q: db.q, auth: (req, res, next) => next(), wrap: (f) => f, fail: (res, s, e) => res.status(s).json({ error: e }), L, presence, pool: null,
      opts: { detectorMs: 120, detectorCooldownMs: 50, rand: () => 0.2, now: () => nowMs } });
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

  it('détecteur en direct : scan diffusé à tout le salon, verdict + annonce chat, retardataire synchronisé', async () => {
    const a = await sock('1'); const b = await sock('2');
    const st = await emit(a, 'live:start', { title: 'Détecteur' }); const id = st.live.id;
    const jb = await emit(b, 'live:join', { id });
    expect(jb.det).toBeNull();
    const bSid = jb.self;
    const scanB = next(b, 'live:det', (m) => m.det && m.det.phase === 'scan');
    const resA = next(a, 'live:det', (m) => m.det && m.det.phase === 'result');
    const chatB = next(b, 'live:chat', (m) => m.system === 'detector');
    expect((await emit(a, 'live:det:start', { id, target: bSid, question: '   ' })).error).toBe('det_question');
    const r = await emit(a, 'live:det:start', { id, target: bSid, question: 'As-tu mangé le gâteau ?' });
    expect(r.ok).toBe(true);
    const sb = (await scanB).det;
    expect(sb).toMatchObject({ targetSid: bSid, targetUid: 2, question: 'As-tu mangé le gâteau ?', result: null });
    expect((await emit(b, 'live:det:start', { id, question: 'x' })).error).toBe('det_busy');
    const c = await sock('3');
    expect((await emit(c, 'live:join', { id })).det).toMatchObject({ phase: 'scan', targetUid: 2 });
    const res = (await resA).det;
    expect(res.result).toMatchObject({ verdict: 'lie' });
    expect(res.result.pct).toBeGreaterThanOrEqual(55);
    expect(await chatB).toMatchObject({ verdict: 'lie', target: expect.objectContaining({ pseudo: 'abdoulaye' }) });
    const closed = next(c, 'live:det', (m) => m.det === null);
    expect((await emit(b, 'live:det:close', { id })).ok).toBe(true); // terminé → tout le monde peut fermer
    await closed;
    await emit(a, 'live:end', { id }); a.close(); b.close(); c.close();
  }, 10000);

  it('points : réactions et commentaires (+cooldown serveur), temps actif (anti-spoof), persistés', async () => {
    const a = await sock('1'); const b = await sock('2');
    const st = await emit(a, 'live:start', { title: 'Points' }); const id = st.live.id;
    await emit(b, 'live:join', { id });
    const before = db.users.get(2).coins;
    const earnB = next(b, 'watine:earn', (m) => m.source === 'reaction');
    expect((await emit(b, 'live:react', { id, emoji: '🔥' })).earned).toBe(W.POINTS.reaction);
    expect(await earnB).toMatchObject({ pts: 2 });
    expect((await emit(b, 'live:react', { id, emoji: '❤️' })).earned).toBe(0); // cooldown
    expect((await emit(b, 'live:chat', { id, text: 'salam !' })).earned).toBe(W.POINTS.comment);
    expect((await emit(b, 'live:chat', { id, text: 'encore' })).earned).toBe(0);
    nowMs += 11000;
    expect((await emit(b, 'live:chat', { id, text: 'après 11 s' })).earned).toBe(3);
    expect(db.users.get(2).coins).toBe(before + 2 + 3 + 3);
    // temps passé
    expect((await emit(b, 'watine:heartbeat', {})).credited).toBe(0);
    nowMs += 10000; expect((await emit(b, 'watine:heartbeat', {})).credited).toBe(0);
    nowMs += 50000; const hb = await emit(b, 'watine:heartbeat', {});
    expect(hb.credited).toBe(W.POINTS.minute);
    expect(hb.stats).toMatchObject({ activeMinutes: 1 });
    expect(db.users.get(2).active_minutes).toBe(1);
    await emit(a, 'live:end', { id }); a.close(); b.close();
  }, 10000);

  it('jeux en direct : fin de partie → points réels persistés pour les joueurs (bonus gagnant)', async () => {
    const a = await sock('1'); const b = await sock('2');
    const st = await emit(a, 'live:start', { title: 'Jeux' }); const id = st.live.id;
    await emit(b, 'live:join', { id });
    const c0 = db.users.get(1).coins; const b0 = db.users.get(2).coins;
    await emit(a, 'live:game:start', { id, game: 'rps' });
    const awards = next(a, 'live:game:awards');
    for (let round = 0; round < 5; round++) {
      await emit(a, 'live:game:act', { id, action: 'answer', choice: 1 });
      await emit(b, 'live:game:act', { id, action: 'answer', choice: 0 });
      await emit(a, 'live:game:act', { id, action: 'next' });
    }
    const aw = (await awards).awards;
    expect(aw.find((x) => x.uid === 1)).toMatchObject({ win: true, pts: 5 + 25 + 25 });
    expect(aw.find((x) => x.uid === 2)).toMatchObject({ win: false, pts: 5 });
    await new Promise((r) => setTimeout(r, 50));
    expect(db.users.get(1).coins).toBe(c0 + 55);
    expect(db.users.get(2).coins).toBe(b0 + 5);
    await emit(a, 'live:end', { id }); a.close(); b.close();
  }, 10000);

  it('cadeaux modernes : débit atomique, refus si points insuffisants, skin et cadre appliqués au destinataire', async () => {
    const a = await sock('1'); const b = await sock('2');
    const st = await emit(a, 'live:start', { title: 'Cadeaux' }); const id = st.live.id;
    const jb = await emit(b, 'live:join', { id });
    db.users.get(2).coins = 400; const host0 = db.users.get(1).coins;
    const seen = next(a, 'live:gift', (m) => m.gift === 'skin_neon');
    const g1 = await emit(b, 'live:gift', { id, gift: 'skin_neon' }); // vers l'hôte par défaut
    expect(g1.ok).toBe(true);
    expect(g1.stats.coins).toBe(250);
    expect(await seen).toMatchObject({ cat: 'skins', skin: 'neon', to: expect.objectContaining({ skin: 'neon' }) });
    expect(db.users.get(1).live_skin).toBe('neon');
    expect(db.users.get(1).coins).toBe(host0 + 75);
    const mem = next(b, 'live:members', (m) => m.members.some((x) => x.host && x.user.frame === 'crown'));
    expect((await emit(b, 'live:gift', { id, gift: 'frame_crown' })).ok).toBe(true);
    await mem;
    expect(db.users.get(2).coins).toBe(50);
    const poor = await emit(b, 'live:gift', { id, gift: 'neon_lotus' });
    expect(poor.error).toBe('no_coins');
    expect(db.users.get(2).coins).toBe(50); // jamais négatif
    expect((await emit(b, 'live:gift', { id, gift: 'nope' })).error).toBe('bad_gift');
    expect((await emit(a, 'live:gift', { id, gift: 'crystal_rose', to: jb.self })).ok).toBe(true);
    expect((await emit(a, 'live:gift', { id, gift: 'crystal_rose', to: st.self })).error).toBe('self_gift');
    await emit(a, 'live:end', { id }); a.close(); b.close();
  }, 10000);
});
