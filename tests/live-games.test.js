import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import http from 'node:http';
import express from 'express';
import { Server } from 'socket.io';
import { io as ioc } from 'socket.io-client';
import LG from '../src/live-games.js';
import L from '../src/logic.js';
import watineMod from '../src/watine.js';

const seq = (...v) => { let i = 0; return () => v[i++ % v.length]; };
const A = { uid: 1, sid: 'a', user: { id: 1, pseudo: 'Abdoulaye' } };
const B = { uid: 2, sid: 'b', user: { id: 2, pseudo: 'Albadawiya' } };

describe('Jeux en direct — règles', () => {
  it('les clés de réponse correspondent aux questions du client', () => {
    const src = fs.readFileSync(new URL('../public/watine.js', import.meta.url), 'utf8');
    const block = (name) => src.slice(src.indexOf('const ' + name + ' = ['), src.indexOf('];', src.indexOf('const ' + name + ' = [')));
    expect([...block('QUIZ').matchAll(/\bc: (\d)/g)].map((m) => Number(m[1]))).toEqual(LG.QUIZ_KEY);
    expect([...block('TOL').matchAll(/\blie: (\d)/g)].map((m) => Number(m[1]))).toEqual(LG.TOL_KEY);
    expect((block('DARES').match(/fr:/g) || []).length).toBe(LG.DARES_N);
    expect((block('TRUTHS').match(/fr:/g) || []).length).toBe(LG.TRUTHS_N);
  });
  it('jeu inconnu refusé', () => {
    expect(LG.createLiveGame('poker', A).error).toBe('bad_game');
  });
  it('quiz : réponses cachées jusqu’à la révélation, points, manche suivante, fin', () => {
    const g = LG.createLiveGame('quiz', A, { now: 1000, rand: () => 0.3 }).game;
    const players = [A, B];
    const correct = LG.QUIZ_KEY[g.order[0]];
    expect(LG.act(g, A, 'answer', { choice: correct }, players, 1100).ok).toBe(true);
    let p = LG.publicState(g);
    expect(p.phase).toBe('play');
    expect(p.answered).toEqual([1]);
    expect(p.result).toBeNull();
    expect(JSON.stringify(p)).not.toContain('"choice"');
    expect(LG.act(g, A, 'answer', { choice: 0 }, players, 1200).error).toBe('already_answered');
    expect(LG.act(g, B, 'answer', { choice: 9 }, players, 1200).error).toBe('bad_choice');
    expect(LG.act(g, B, 'answer', { choice: (correct + 1) % 4 }, players, 1300).ok).toBe(true);
    p = LG.publicState(g);
    expect(p.phase).toBe('reveal');
    expect(p.result.correct).toBe(correct);
    expect(p.scores[0]).toMatchObject({ uid: 1, pts: 10 });
    expect(LG.act(g, { ...B, controller: false }, 'next', {}, players, 1400).error).toBe('not_allowed');
    expect(LG.act(g, { ...A, controller: true }, 'next', {}, players, 1400).ok).toBe(true);
    expect(LG.publicState(g)).toMatchObject({ phase: 'play', round: 1, answered: [] });
    // horloge : personne ne répond → manche passée ; révélation → suite automatique
    let t = 1400;
    while (g.phase !== 'done') { t += LG.ANSWER_MS.quiz + 1; LG.tick(g, players, t); }
    expect(LG.publicState(g).round).toBe(g.rounds);
  });
  it('départ d’un joueur : on révèle si tous les présents ont répondu', () => {
    const g = LG.createLiveGame('tol', A, { now: 0 }).game;
    LG.act(g, A, 'answer', { choice: 1 }, [A, B], 10);
    expect(g.phase).toBe('play');
    expect(LG.settle(g, [A], 20)).toBe(true);
    expect(g.phase).toBe('reveal');
  });
  it('pierre-feuille-ciseaux multijoueur et contre Watine IA', () => {
    const g = LG.createLiveGame('rps', A, { now: 0 }).game;
    LG.act(g, A, 'answer', { choice: 1 }, [A, B], 1); // ✋
    LG.act(g, B, 'answer', { choice: 0 }, [A, B], 2); // ✊
    expect(g.result.picks.find((x) => x.uid === 1)).toMatchObject({ beats: 1, ok: true });
    expect(LG.publicState(g).scores[0]).toMatchObject({ uid: 1, pts: 10 });
    const solo = LG.createLiveGame('rps', A, { now: 0, rand: () => 0 }).game;
    LG.act(solo, A, 'answer', { choice: 1 }, [A], 1);
    expect(solo.result.picks.some((x) => x.ai)).toBe(true);
  });
  it('action ou vérité : la bouteille désigne un joueur, seul lui valide', () => {
    const g = LG.createLiveGame('tod', A, { now: 0, rand: seq(0.9, 0.1) }).game;
    expect(LG.act(g, A, 'spin', { mode: 'd' }, [A, B], 5000).ok).toBe(true);
    expect(g.last).toMatchObject({ targetUid: 2, mode: 'd' });
    expect(LG.act(g, A, 'spin', {}, [A, B], 5100).error).toBe('cooldown');
    expect(LG.act(g, A, 'done', {}, [A, B], 5200).error).toBe('not_allowed');
    expect(LG.act(g, B, 'done', {}, [A, B], 5200).ok).toBe(true);
    expect(LG.publicState(g).scores[0]).toMatchObject({ uid: 2, pts: 10 });
  });
  it('roue : points de partie (pas de pièces)', () => {
    const g = LG.createLiveGame('wheel', A, { now: 0, rand: () => 0.99 }).game;
    LG.act(g, B, 'spin', {}, [A, B], 9000);
    expect(g.last).toMatchObject({ id: 'c200', pts: 200 });
    expect(LG.publicState(g).scores[0]).toMatchObject({ uid: 2, pts: 200 });
  });
});

// Temps réel : vrai serveur Socket.IO + module Watine, sans base de données.
describe('Jeux en direct — synchronisation Socket.IO dans le Salon Direct', () => {
  let server, base;
  const users = { t1: { id: 1, pseudo: 'le watine', role: 'user' }, t2: { id: 2, pseudo: 'abdoulaye', role: 'user' }, t3: { id: 3, pseudo: 'albadawiya', role: 'user' } };
  beforeAll(async () => {
    const app = express(); app.use(express.json());
    server = http.createServer(app);
    const io = new Server(server);
    const presence = { isOnline: () => true };
    const q = async () => ({ rows: [] });
    const w = watineMod.attachWatine({ app, io, q, auth: (req, res, next) => next(), wrap: (f) => f, fail: (res, s, e) => res.status(s).json({ error: e }), L, presence, pool: null });
    io.use((s, next) => { const u = users[s.handshake.auth.token]; if (!u) return next(new Error('unauthorized')); s.data.u = u; next(); });
    io.on('connection', (s) => {
      const guard = (fn) => async (data, ack) => { const reply = typeof ack === 'function' ? ack : () => {}; try { await fn(s.data.u, data || {}, reply); } catch (e) { reply({ error: 'server_error' }); } };
      w.onSocket(s, s.data.u.id, guard);
    });
    await new Promise((r) => server.listen(0, r));
    base = 'http://127.0.0.1:' + server.address().port;
  });
  afterAll(() => server && server.close());
  const sock = (tok) => new Promise((res, rej) => { const s = ioc(base, { auth: { token: tok }, transports: ['websocket'], forceNew: true }); s.on('connect', () => res(s)); s.on('connect_error', rej); });
  const emit = (s, ev, data) => new Promise((res) => s.emit(ev, data, res));
  const next = (s, ev, pred = () => true) => new Promise((res) => { const h = (m) => { if (pred(m)) { s.off(ev, h); res(m); } }; s.on(ev, h); });

  it('lancement, réponses, révélation, retardataire, fermeture — diffusés à tout le salon', async () => {
    const a = await sock('t1'); const b = await sock('t2');
    const st = await emit(a, 'live:start', { title: 'Soirée jeux' });
    expect(st.game).toBeNull();
    const id = st.live.id;
    expect((await emit(b, 'live:join', { id })).game).toBeNull();
    expect((await emit(b, 'live:game:start', { id: 'nope', game: 'quiz' })).error).toBe('live_not_found');

    const seenB = next(b, 'live:game', (m) => m.game && m.game.kind === 'quiz');
    const chatB = next(b, 'live:chat', (m) => m.system === 'game');
    const r = await emit(a, 'live:game:start', { id, game: 'quiz' });
    expect(r.ok).toBe(true);
    expect((await seenB).game).toMatchObject({ kind: 'quiz', phase: 'play', round: 0, rounds: 6, byUid: 1 });
    expect((await chatB)).toMatchObject({ game: 'quiz', user: expect.objectContaining({ pseudo: 'le watine' }) });
    expect((await emit(b, 'live:game:start', { id, game: 'rps' })).error).toBe('game_active');

    // A répond : B voit « 1 a répondu » sans voir la réponse
    const ans = next(b, 'live:game', (m) => m.game && m.game.answered.length === 1);
    await emit(a, 'live:game:act', { id, action: 'answer', choice: 0 });
    expect((await ans).game.result).toBeNull();
    // B répond → révélation pour tous
    const revA = next(a, 'live:game', (m) => m.game && m.game.phase === 'reveal');
    await emit(b, 'live:game:act', { id, action: 'answer', choice: 1 });
    const rev = (await revA).game;
    expect(rev.result.picks).toHaveLength(2);
    expect(rev.scores.length).toBe(2);

    // Un spectateur qui arrive pendant la partie reçoit l'état courant
    const c = await sock('t3');
    const jc = await emit(c, 'live:join', { id });
    expect(jc.game).toMatchObject({ kind: 'quiz', phase: 'reveal' });

    // seuls l'hôte / le lanceur passent à la suite ou ferment
    expect((await emit(b, 'live:game:act', { id, action: 'next' })).error).toBe('not_allowed');
    const nextC = next(c, 'live:game', (m) => m.game && m.game.round === 1);
    expect((await emit(a, 'live:game:act', { id, action: 'next' })).ok).toBe(true);
    expect((await nextC).game.phase).toBe('play');
    expect((await emit(b, 'live:game:close', { id })).error).toBe('not_allowed');
    const closed = next(c, 'live:game', (m) => m.game === null);
    expect((await emit(a, 'live:game:close', { id })).ok).toBe(true);
    await closed;

    // un spectateur peut lancer un jeu quand aucun n'est en cours, et le contrôler
    const tod = await emit(b, 'live:game:start', { id, game: 'tod' });
    expect(tod.game.kind).toBe('tod');
    const spun = next(a, 'live:game', (m) => m.game && m.game.last);
    expect((await emit(c, 'live:game:act', { id, action: 'spin', mode: 't' })).ok).toBe(true);
    expect([1, 2, 3]).toContain((await spun).game.last.targetUid);
    expect((await emit(b, 'live:game:close', { id })).ok).toBe(true);

    const ended = next(b, 'live:ended');
    await emit(a, 'live:end', { id });
    await ended;
    a.close(); b.close(); c.close();
  }, 15000);
});
