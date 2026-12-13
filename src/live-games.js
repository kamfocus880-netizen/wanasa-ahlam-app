'use strict';
// Watine — Jeux en direct dans le Salon Direct : état partagé, arbitré par le serveur. Aucune I/O ici.
// Le client affiche les textes (questions, défis…) à partir des index envoyés ; seules les clés de
// réponse vivent ici, pour que personne ne puisse tricher en lisant le code du navigateur.

const LIVE_GAMES = ['quiz', 'tol', 'rps', 'tod', 'wheel'];
// Doivent correspondre, dans l'ordre, aux tableaux QUIZ (champ c) et TOL (champ lie) de public/watine.js.
const QUIZ_KEY = [0, 0, 1, 2, 1, 1, 1, 2, 2, 1, 1, 0];
const TOL_KEY = [2, 1, 1, 2, 0, 1];
const TRUTHS_N = 7;
const DARES_N = 8;
const COMPLIMENTS_N = 3;
// Roue en direct : mêmes cases que la Roue des Cadeaux, mais en points de partie (pas de pièces).
const WHEEL_IDS = ['c10', 'c25', 'dare', 'c50', 'compliment', 'c100', 'xp', 'c200'];
const WHEEL_POINTS = [10, 25, 5, 50, 5, 100, 40, 200];
const ROUNDS = { quiz: 6, tol: 4, rps: 5, tod: 0, wheel: 0 };
const CHOICES = { quiz: 4, tol: 3, rps: 3 };
const ANSWER_MS = { quiz: 15000, tol: 20000, rps: 15000 };
const REVEAL_MS = 4000;
const SPIN_COOLDOWN_MS = 2500;
const ROUND_POINTS = 10;
const AI_UID = 0;

const isRound = (kind) => kind === 'quiz' || kind === 'tol' || kind === 'rps';

function shuffle(n, rand) {
  const a = [...Array(n).keys()];
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
const randInt = (n, rand) => Math.min(n - 1, Math.floor(rand() * n));

function addPoints(g, p, pts) {
  const k = Number(p.uid);
  const cur = g.scores.get(k) || { uid: k, user: p.user, pts: 0 };
  cur.user = p.user || cur.user; cur.pts += pts;
  g.scores.set(k, cur);
}

// by = { uid, sid, user }
function createLiveGame(kind, by, opts = {}) {
  if (!LIVE_GAMES.includes(kind)) return { error: 'bad_game' };
  const rand = opts.rand || Math.random;
  const now = opts.now || Date.now();
  const g = {
    kind, seq: 1, by: { uid: Number(by.uid), sid: by.sid, user: by.user }, startedAt: now,
    phase: isRound(kind) ? 'play' : 'idle', round: 0, rounds: ROUNDS[kind], order: [],
    picks: new Map(), scores: new Map(), result: null, last: null, deadline: 0, spunAt: 0, rand,
  };
  if (kind === 'quiz') g.order = shuffle(QUIZ_KEY.length, rand).slice(0, g.rounds);
  if (kind === 'tol') g.order = shuffle(TOL_KEY.length, rand).slice(0, g.rounds);
  if (isRound(kind)) g.deadline = now + ANSWER_MS[kind];
  return { ok: true, game: g };
}

const rpsBeats = (a, b) => (a - b + 3) % 3 === 1; // 0 ✊, 1 ✋, 2 ✌️

function reveal(g, now) {
  const picks = [...g.picks.entries()].map(([uid, p]) => ({ uid, user: p.user, choice: p.choice }));
  if (g.kind === 'rps') {
    let ai = null;
    if (picks.length === 1) { ai = randInt(3, g.rand); picks.push({ uid: AI_UID, user: { pseudo: 'Watine IA' }, choice: ai, ai: true }); }
    for (const p of picks) {
      p.beats = picks.filter((o) => o !== p && rpsBeats(p.choice, o.choice)).length;
      p.ok = p.beats > 0;
      if (!p.ai && p.beats) addPoints(g, p, ROUND_POINTS * p.beats);
    }
    g.result = { picks };
  } else {
    const correct = (g.kind === 'quiz' ? QUIZ_KEY : TOL_KEY)[g.order[g.round]];
    for (const p of picks) { p.ok = p.choice === correct; if (p.ok) addPoints(g, p, ROUND_POINTS); }
    g.result = { correct, picks };
  }
  g.phase = 'reveal';
  g.deadline = now + REVEAL_MS;
  g.seq++;
}

function nextRound(g, now) {
  g.round++;
  g.picks.clear();
  g.result = null;
  if (g.round >= g.rounds) { g.phase = 'done'; g.deadline = 0; g.round = g.rounds; }
  else { g.phase = 'play'; g.deadline = now + ANSWER_MS[g.kind]; }
  g.seq++;
}

// Après une réponse ou un départ : si tous les joueurs présents ont répondu, on révèle.
function settle(g, players, now = Date.now()) {
  if (!g || !isRound(g.kind) || g.phase !== 'play') return false;
  const uids = [...new Set(players.map((p) => Number(p.uid)))];
  if (uids.length && uids.every((u) => g.picks.has(u))) { reveal(g, now); return true; }
  return false;
}

// Horloge serveur : fin du temps de réponse → révélation ; fin de la révélation → manche suivante.
function tick(g, players, now = Date.now()) {
  if (!g || !g.deadline || now < g.deadline) return false;
  if (g.phase === 'play') { if (g.picks.size) reveal(g, now); else nextRound(g, now); return true; }
  if (g.phase === 'reveal') { nextRound(g, now); return true; }
  return false;
}

// actor = { uid, sid, user, controller }
function act(g, actor, action, data = {}, players = [], now = Date.now()) {
  if (!g) return { error: 'no_game' };
  const uid = Number(actor.uid);
  if (action === 'answer') {
    if (!isRound(g.kind)) return { error: 'bad_action' };
    if (g.phase !== 'play') return { error: 'too_late' };
    const choice = Number(data.choice);
    if (!Number.isInteger(choice) || choice < 0 || choice >= CHOICES[g.kind]) return { error: 'bad_choice' };
    if (g.picks.has(uid)) return { error: 'already_answered' };
    g.picks.set(uid, { choice, user: actor.user, at: now });
    if (!g.scores.has(uid)) g.scores.set(uid, { uid, user: actor.user, pts: 0 });
    g.seq++;
    settle(g, players, now);
    return { ok: true };
  }
  if (action === 'reveal') {
    if (!actor.controller) return { error: 'not_allowed' };
    if (!isRound(g.kind) || g.phase !== 'play') return { error: 'bad_action' };
    if (!g.picks.size) return { error: 'no_answers' };
    reveal(g, now);
    return { ok: true };
  }
  if (action === 'next') {
    if (!actor.controller) return { error: 'not_allowed' };
    if (!isRound(g.kind) || g.phase !== 'reveal') return { error: 'bad_action' };
    nextRound(g, now);
    return { ok: true };
  }
  if (action === 'spin') {
    if (isRound(g.kind)) return { error: 'bad_action' };
    if (now - g.spunAt < SPIN_COOLDOWN_MS) return { error: 'cooldown' };
    g.spunAt = now; g.round++; g.phase = 'spun';
    if (g.kind === 'tod') {
      const pool = players.length ? players : [actor];
      const target = pool[randInt(pool.length, g.rand)];
      const mode = data.mode === 'd' ? 'd' : 't';
      g.last = { by: actor.user, byUid: uid, target: target.user, targetUid: Number(target.uid), mode, idx: randInt(mode === 'd' ? DARES_N : TRUTHS_N, g.rand), done: false, at: now };
    } else {
      const index = randInt(WHEEL_IDS.length, g.rand);
      const id = WHEEL_IDS[index];
      const extra = id === 'dare' ? randInt(DARES_N, g.rand) : id === 'compliment' ? randInt(COMPLIMENTS_N, g.rand) : null;
      addPoints(g, actor, WHEEL_POINTS[index]);
      g.last = { by: actor.user, byUid: uid, index, id, pts: WHEEL_POINTS[index], extra, at: now };
    }
    g.seq++;
    return { ok: true };
  }
  if (action === 'done') {
    if (g.kind !== 'tod' || !g.last || g.last.done) return { error: 'bad_action' };
    if (g.last.targetUid !== uid) return { error: 'not_allowed' };
    g.last.done = true;
    addPoints(g, actor, ROUND_POINTS);
    g.seq++;
    return { ok: true };
  }
  return { error: 'bad_action' };
}

function publicState(g, now = Date.now()) {
  if (!g) return null;
  const showResult = g.phase === 'reveal' || g.phase === 'done';
  return {
    kind: g.kind, seq: g.seq, by: g.by.user, byUid: g.by.uid, bySid: g.by.sid, startedAt: g.startedAt,
    phase: g.phase, round: g.round, rounds: g.rounds,
    item: (g.kind === 'quiz' || g.kind === 'tol') && g.round < g.rounds ? g.order[g.round] : null,
    deadline: g.deadline || 0,
    answered: [...g.picks.keys()],
    result: showResult && g.result ? g.result : null,
    last: g.last,
    scores: [...g.scores.values()].sort((a, b) => b.pts - a.pts).slice(0, 12),
    now,
  };
}

module.exports = {
  LIVE_GAMES, QUIZ_KEY, TOL_KEY, TRUTHS_N, DARES_N, COMPLIMENTS_N, WHEEL_IDS, WHEEL_POINTS, ROUNDS, CHOICES,
  ANSWER_MS, REVEAL_MS, SPIN_COOLDOWN_MS, ROUND_POINTS, AI_UID,
  createLiveGame, act, settle, tick, publicState,
};
