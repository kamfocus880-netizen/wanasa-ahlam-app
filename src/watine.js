'use strict';
// Watine — API jeux / pièces / humeur / moments / cadeaux + Salon Direct (temps réel, signalisation WebRTC).
const express = require('express');
const W = require('./watine-logic');
const LG = require('./live-games');
const DET = require('./live-detector');

const HEART_COOLDOWN_MS = 2500;
const LIVE_FILTERS = ['none', 'glow', 'warm', 'cinema', 'bw', 'neon', 'retro', 'cold']; // filtres d'image du Live (vus par tous) // anti-spam du cœur lancé en direct (par utilisateur)

function attachWatine(ctx) {
  const { app, io, q, auth, wrap, fail, L, presence, pool } = ctx;
  const push = ctx.push || null; // notifications hors application (facultatif)
  const opts = ctx.opts || {};
  const detMs = opts.detectorMs || DET.DET_MS;
  const detRand = opts.rand || Math.random;
  const activity = new W.ActivityClock(opts.now);
  const earnCooldown = { reaction: new W.Cooldown(W.EARN_COOLDOWN_MS.reaction, opts.now), comment: new W.Cooldown(W.EARN_COOLDOWN_MS.comment, opts.now) };
  const gameEarnLimiter = new L.RateLimiter({ max: 40, windowMs: 3600000 });
  const heartCooldown = new W.Cooldown(opts.heartCooldownMs || HEART_COOLDOWN_MS, opts.now);
  const detCooldown = new W.Cooldown(opts.detectorCooldownMs || DET.DET_COOLDOWN_MS, opts.now);
  const rewardLimiter = new L.RateLimiter({ max: 30, windowMs: 3600000 });
  const momentLimiter = new L.RateLimiter({ max: 12, windowMs: 600000 });
  const commentLimiter = new L.RateLimiter({ max: 30, windowMs: 600000 });
  const giftLimiter = new L.RateLimiter({ max: 40, windowMs: 60000 });
  const avLimiter = new L.RateLimiter({ max: 10, windowMs: 600000 });
  const liveChatLimiter = new L.RateLimiter({ max: 8, windowMs: 5000 });
  const reactLimiter = new L.RateLimiter({ max: 25, windowMs: 5000 });
  const gameLimiter = new L.RateLimiter({ max: 20, windowMs: 5000 });

  const pub = (u) => L.publicUser(u, presence);
  const stats = (u) => ({ coins: Number(u.coins || 0), points: Number(u.coins || 0), ...W.levelFor(u.xp), mood: u.mood || null, dailyAvailable: W.dailyAvailable(u.mood_day), wheelCost: W.wheelCost(u.wheel_at),
    activeMinutes: Number(u.active_minutes || 0), pointsEarned: Number(u.points_earned || 0), frame: u.avatar_frame || null, skin: L.activeSkin ? L.activeSkin(u) : null, rates: W.POINTS });
  // Crédite des points réels (persistés) pour l'une des 4 sources : game | time | reaction | comment.
  async function earn(uid, source, pts, xp = 1) {
    pts = Math.max(0, Math.round(Number(pts) || 0));
    if (!uid || !pts) return null;
    if (earnCooldown[source] && !earnCooldown[source].hit(String(uid)).ok) return null;
    if (source === 'game' && !gameEarnLimiter.hit(String(uid)).ok) return null;
    const extra = source === 'time' ? ', active_minutes=active_minutes+1' : '';
    const r = await q('update wanasa.users set coins=coins+$2, points_earned=points_earned+$2, xp=xp+$3' + extra + ' where id=$1 returning *', [uid, pts, xp]);
    const u = r.rows[0];
    if (u) io.to('u:' + uid).emit('watine:stats', stats(u));
    io.to('u:' + uid).emit('watine:earn', { source, pts, coins: u ? Number(u.coins) : undefined });
    return { source, pts, stats: u ? stats(u) : null };
  }
  async function addCoinsXp(uid, coins, xp) {
    const r = await q('update wanasa.users set coins=greatest(0, coins+$2), xp=greatest(0, xp+$3) where id=$1 returning *', [uid, coins, xp]);
    const u = r.rows[0];
    if (u) io.to('u:' + uid).emit('watine:stats', stats(u));
    return u;
  }
  async function spend(uid, cost) {
    const r = await q('update wanasa.users set coins=coins-$2 where id=$1 and coins>=$2 returning *', [uid, cost]);
    return r.rows[0] || null;
  }
  async function giveGift(from, toId, giftId, context, momentId) {
    const g = W.giftTransfer(giftId);
    if (!g) return { error: 'bad_gift' };
    if (Number(toId) === Number(from.id)) return { error: 'self_gift' };
    if (!giftLimiter.hit(String(from.id)).ok) return { error: 'rate_limited' };
    const paid = await spend(from.id, g.cost);
    if (!paid) return { error: 'no_coins' };
    const after = await addCoinsXp(from.id, 0, g.fromXp);
    await addCoinsXp(toId, g.toCoins, g.toXp);
    await q('insert into wanasa.gifts (from_id, to_id, gift, cost, context, moment_id) values ($1,$2,$3,$4,$5,$6)', [from.id, toId, giftId, g.cost, context, momentId || null]);
    let deco = null;
    if (g.skin || g.frame) {
      const d = g.skin
        ? await q("update wanasa.users set live_skin=$2, skin_until=now() + ($3 || ' hours')::interval where id=$1 returning *", [toId, g.skin, String(W.SKIN_HOURS)])
        : await q('update wanasa.users set avatar_frame=$2 where id=$1 returning *', [toId, g.frame]);
      const tu = d.rows[0];
      deco = { uid: Number(toId), skin: g.skin || (tu ? (L.activeSkin ? L.activeSkin(tu) : null) : null), frame: g.frame || (tu ? tu.avatar_frame || null : null) };
      if (tu) io.emit('user:update', pub(tu));
    }
    io.to('u:' + toId).emit('watine:gift-received', { from: pub(from), gift: g.id, emoji: g.emoji, coins: g.toCoins, context });
    return { ok: true, gift: g, stats: after ? stats(after) : null, deco };
  }

  // ---------- profil ludique ----------
  app.get('/api/watine/me', auth, (req, res) => res.json({ stats: stats(req.user) }));
  app.get('/api/watine/gifts', (req, res) => res.json({ categories: W.GIFT_CATEGORIES, gifts: W.giftCatalog(), rates: W.POINTS, skinHours: W.SKIN_HOURS }));

  app.post('/api/watine/mood', auth, wrap(async (req, res) => {
    const mood = String((req.body || {}).mood || '');
    if (!W.MOODS.includes(mood)) return fail(res, 400, 'bad_mood');
    const bonus = W.dailyAvailable(req.user.mood_day);
    const r = await q(
      'update wanasa.users set mood=$2, mood_day=current_date, coins=coins+$3, xp=xp+$4 where id=$1 returning *',
      [req.user.id, mood, bonus ? W.DAILY_BONUS.coins : 0, bonus ? W.DAILY_BONUS.xp : 0]
    );
    res.json({ stats: stats(r.rows[0]), bonus: bonus ? W.DAILY_BONUS : null });
  }));

  app.post('/api/watine/reward', auth, wrap(async (req, res) => {
    const { game, score } = req.body || {};
    const rw = W.rewardFor(String(game || ''), score);
    if (!rw) return fail(res, 400, 'bad_game');
    if (!rewardLimiter.hit(String(req.user.id)).ok) return fail(res, 429, 'rate_limited');
    const u = await q('update wanasa.users set coins=coins+$2, points_earned=points_earned+$2, xp=xp+$3 where id=$1 returning *', [req.user.id, rw.coins, rw.xp]).then((r) => r.rows[0]);
    if (u) io.to('u:' + req.user.id).emit('watine:stats', stats(u));
    if (rw.coins) io.to('u:' + req.user.id).emit('watine:earn', { source: 'game', pts: rw.coins });
    res.json({ reward: rw, stats: u ? stats(u) : stats(req.user) });
  }));

  app.post('/api/watine/wheel', auth, wrap(async (req, res) => {
    const cost = W.wheelCost(req.user.wheel_at);
    if (cost) { const paid = await spend(req.user.id, cost); if (!paid) return fail(res, 400, 'no_coins'); }
    const s = W.spinWheel();
    await q('update wanasa.users set wheel_at=now() where id=$1', [req.user.id]);
    const u = await addCoinsXp(req.user.id, s.coins, s.xp);
    res.json({ spin: s, cost, stats: stats(u) });
  }));

  app.get('/api/watine/leaderboard', auth, wrap(async (req, res) => {
    const r = await q('select id, pseudo, avatar_id, role, xp, coins, last_seen from wanasa.users where not banned order by xp desc, id asc limit 10');
    res.json({ users: r.rows.map((u) => ({ ...pub(u), ...W.levelFor(u.xp) })) });
  }));

  // ---------- médias audio / vidéo courts ----------
  app.post('/api/media/av', auth, express.raw({ type: () => true, limit: W.AV_MAX_BYTES }), wrap(async (req, res) => {
    if (!avLimiter.hit(String(req.user.id)).ok) return fail(res, 429, 'rate_limited');
    const buf = req.body;
    const mime = W.avMime(W.sniffAV(buf), req.headers['content-type']);
    if (!mime) return fail(res, 400, 'not_media');
    const r = await q('insert into wanasa.media (user_id, mime, size, data) values ($1,$2,$3,$4) returning id', [req.user.id, mime, buf.length, buf]);
    res.json({ id: r.rows[0].id, url: '/media/' + r.rows[0].id, mime });
  }));

  // ---------- Moments ----------
  const shapeMoment = (r) => ({
    id: Number(r.id), kind: r.kind, body: r.body, meta: r.meta || {}, createdAt: r.created_at,
    media: r.media_id ? { url: '/media/' + r.media_id, mime: r.mime || '' } : null,
    user: { id: Number(r.user_id), pseudo: r.pseudo || '—', avatar: r.avatar_id ? '/media/' + r.avatar_id : null, role: r.role || 'user' },
    likes: Number(r.likes || 0), liked: !!r.liked, comments: Number(r.comments || 0), gifts: Number(r.gifts || 0), giftCoins: Number(r.gift_coins || 0),
  });
  const MOMENT_SQL = 'select m.*, u.pseudo, u.avatar_id, u.role, md.mime,'
    + ' (select count(*) from wanasa.moment_likes l where l.moment_id=m.id) likes,'
    + ' exists(select 1 from wanasa.moment_likes l where l.moment_id=m.id and l.user_id=$1) liked,'
    + ' (select count(*) from wanasa.moment_comments c where c.moment_id=m.id) comments,'
    + ' (select count(*) from wanasa.gifts g where g.moment_id=m.id) gifts,'
    + ' (select coalesce(sum(cost),0) from wanasa.gifts g where g.moment_id=m.id) gift_coins'
    + ' from wanasa.moments m join wanasa.users u on u.id=m.user_id left join wanasa.media md on md.id=m.media_id';

  app.get('/api/moments', auth, wrap(async (req, res) => {
    const { limit, before } = L.parsePage(req.query);
    const r = await q(MOMENT_SQL + ' where ($2::bigint is null or m.id < $2) and not u.banned'
      + ' and m.user_id not in (select blocked_id from wanasa.blocks where blocker_id=$1)'
      + ' order by m.id desc limit $3', [req.user.id, before, Math.min(limit, 30) + 1]);
    const rows = r.rows.slice(0, Math.min(limit, 30));
    res.json({ moments: rows.map(shapeMoment), hasMore: r.rows.length > rows.length });
  }));

  app.post('/api/moments', auth, wrap(async (req, res) => {
    const b = req.body || {};
    const v = W.validateMoment(b);
    if (!v.ok) return fail(res, 400, v.error);
    if (!momentLimiter.hit(String(req.user.id)).ok) return fail(res, 429, 'rate_limited');
    let mediaId = null;
    if (b.mediaId) {
      const m = await q('select id from wanasa.media where id=$1 and user_id=$2', [String(b.mediaId), req.user.id]).catch(() => ({ rowCount: 0 }));
      if (!m.rowCount) return fail(res, 400, 'media_not_found');
      mediaId = String(b.mediaId);
    }
    const ins = await q('insert into wanasa.moments (user_id, kind, body, media_id, meta) values ($1,$2,$3,$4,$5) returning id',
      [req.user.id, v.value.kind, v.value.body, mediaId, JSON.stringify(v.value.meta)]);
    await addCoinsXp(req.user.id, 5, 10);
    const r = await q(MOMENT_SQL + ' where m.id=$2', [req.user.id, ins.rows[0].id]);
    const moment = shapeMoment(r.rows[0]);
    io.emit('moment:new', { ...moment, liked: false });
    res.json({ moment });
    if (push) push.notifyNews({ id: req.user.id, pseudo: req.user.pseudo }); // « nouvelle » → notification aux autres
  }));

  app.delete('/api/moments/:id', auth, wrap(async (req, res) => {
    const r = await q('select user_id, media_id from wanasa.moments where id=$1', [Number(req.params.id) || 0]);
    if (!r.rowCount) return fail(res, 404, 'not_found');
    if (Number(r.rows[0].user_id) !== Number(req.user.id) && req.user.role !== 'admin') return fail(res, 403, 'forbidden');
    await q('delete from wanasa.moments where id=$1', [Number(req.params.id)]);
    if (r.rows[0].media_id) await q('delete from wanasa.media where id=$1', [r.rows[0].media_id]).catch(() => {});
    io.emit('moment:deleted', { id: Number(req.params.id) });
    res.json({ ok: true });
  }));

  app.post('/api/moments/:id/like', auth, wrap(async (req, res) => {
    const id = Number(req.params.id) || 0;
    const ex = await q('select user_id from wanasa.moments where id=$1', [id]);
    if (!ex.rowCount) return fail(res, 404, 'not_found');
    const del = await q('delete from wanasa.moment_likes where moment_id=$1 and user_id=$2', [id, req.user.id]);
    let liked = false;
    if (!del.rowCount) {
      await q('insert into wanasa.moment_likes (moment_id, user_id) values ($1,$2) on conflict do nothing', [id, req.user.id]);
      liked = true;
      if (Number(ex.rows[0].user_id) !== Number(req.user.id)) await addCoinsXp(ex.rows[0].user_id, 0, 2);
      await earn(req.user.id, 'reaction', W.POINTS.reaction);
    }
    const c = await q('select count(*)::int n from wanasa.moment_likes where moment_id=$1', [id]);
    io.emit('moment:likes', { id, likes: c.rows[0].n });
    res.json({ liked, likes: c.rows[0].n });
  }));

  app.get('/api/moments/:id/comments', auth, wrap(async (req, res) => {
    const r = await q('select c.*, u.pseudo, u.avatar_id, u.role from wanasa.moment_comments c join wanasa.users u on u.id=c.user_id where c.moment_id=$1 order by c.id asc limit 100', [Number(req.params.id) || 0]);
    res.json({ comments: r.rows.map((c) => ({ id: Number(c.id), body: c.body, createdAt: c.created_at, user: { id: Number(c.user_id), pseudo: c.pseudo, avatar: c.avatar_id ? '/media/' + c.avatar_id : null, role: c.role } })) });
  }));

  app.post('/api/moments/:id/comments', auth, wrap(async (req, res) => {
    const id = Number(req.params.id) || 0;
    const v = W.validateComment((req.body || {}).body);
    if (!v.ok) return fail(res, 400, v.error);
    if (!commentLimiter.hit(String(req.user.id)).ok) return fail(res, 429, 'rate_limited');
    const ex = await q('select id from wanasa.moments where id=$1', [id]);
    if (!ex.rowCount) return fail(res, 404, 'not_found');
    const r = await q('insert into wanasa.moment_comments (moment_id, user_id, body) values ($1,$2,$3) returning *', [id, req.user.id, v.value]);
    await addCoinsXp(req.user.id, 0, 2);
    await earn(req.user.id, 'comment', W.POINTS.comment);
    const comment = { id: Number(r.rows[0].id), body: v.value, createdAt: r.rows[0].created_at, user: pub(req.user) };
    io.emit('moment:comment', { id, comment });
    res.json({ comment });
  }));

  app.post('/api/moments/:id/gift', auth, wrap(async (req, res) => {
    const id = Number(req.params.id) || 0;
    const ex = await q('select user_id from wanasa.moments where id=$1', [id]);
    if (!ex.rowCount) return fail(res, 404, 'not_found');
    const r = await giveGift(req.user, Number(ex.rows[0].user_id), String((req.body || {}).gift || ''), 'moment', id);
    if (r.error) return fail(res, 400, r.error);
    io.emit('moment:gift', { id, from: pub(req.user), gift: r.gift.id, emoji: r.gift.emoji, cost: r.gift.cost });
    res.json({ stats: r.stats, gift: r.gift });
  }));

  // ---------- Salon Direct v2 : vidéo mutuelle (maillage WebRTC + relais d'images), détecteur & amendes ----------
  const lives = new Map(); // id -> live
  let liveSeq = 0;
  const MAX_MEMBERS = 12;
  const lieCooldown = new W.Cooldown(W.LIE_COOLDOWN_MS);
  const frameLimiter = new L.RateLimiter({ max: 14, windowMs: 1000 });
  const memberList = (l) => [...l.members.entries()].map(([sid, m]) => ({ sid, user: m.user, cam: m.cam, host: sid === l.hostSid, lie: m.lie, filter: m.filter || 'none' }));
  const pushDet = (l) => io.to('live:' + l.id).emit('live:det', { id: l.id, det: DET.publicScan(l.det) });
  const summary = (l) => ({ id: l.id, title: l.title, host: l.host, viewers: l.members.size - 1, members: l.members.size, startedAt: l.startedAt,
    lie: [...l.members.values()].some((m) => m.lie), gifts: l.gifts, fines: l.fines, stake: l.stake });
  const broadcastList = () => io.emit('live:list', [...lives.values()].map(summary));
  const pushMembers = (l) => io.to('live:' + l.id).emit('live:members', { id: l.id, members: memberList(l), gifts: l.gifts, fines: l.fines, stake: l.stake });
  function endLive(l, reason) {
    if (!lives.has(l.id)) return;
    lives.delete(l.id);
    clearTimeout(l.gameTimer); l.game = null; clearTimeout(l.detTimer); l.det = null;
    io.to('live:' + l.id).emit('live:ended', { id: l.id, reason });
    io.in('live:' + l.id).socketsLeave('live:' + l.id);
    broadcastList();
  }
  const liveOf = (id) => lives.get(String(id || ''));
  const sameLive = (a, b) => { for (const l of lives.values()) if (l.members.has(a) && l.members.has(b)) return l; return null; };

  // ---------- Jeux en direct : un jeu partagé par salon, état arbitré ici et diffusé à tous ----------
  const players = (l) => { const seen = new Map(); for (const m of l.members.values()) if (!seen.has(m.uid)) seen.set(m.uid, { uid: m.uid, user: m.user }); return [...seen.values()]; };
  const isGameCtl = (l, sid, u) => l.hostSid === sid || u.role === 'admin' || (!!l.game && l.game.by.uid === Number(u.id));
  function awardGame(l) {
    const g = l.game;
    if (!g || g.awarded || g.phase !== 'done') return;
    g.awarded = true;
    const awards = W.liveGameAwards([...g.scores.values()]);
    for (const a of awards) earn(a.uid, 'game', a.pts, a.win ? 10 : 3).catch(() => {});
    if (awards.length) io.to('live:' + l.id).emit('live:game:awards', { id: l.id, kind: g.kind, awards: awards.map((a) => ({ ...a, pseudo: ((g.scores.get(a.uid) || {}).user || {}).pseudo })) });
  }
  function pushGame(l) {
    awardGame(l);
    io.to('live:' + l.id).emit('live:game', { id: l.id, game: LG.publicState(l.game) });
    clearTimeout(l.gameTimer); l.gameTimer = null;
    const g = l.game;
    if (g && g.deadline) {
      l.gameTimer = setTimeout(() => {
        if (lives.get(l.id) !== l || l.game !== g) return;
        if (LG.tick(g, players(l), Date.now())) pushGame(l);
      }, Math.max(0, g.deadline - Date.now()) + 30);
      if (l.gameTimer.unref) l.gameTimer.unref();
    }
  }

  // Amende atomique : débite le menteur (jamais sous 0) et crédite les spectateurs, dans une transaction.
  async function applyLiePenalty(l, liarSid) {
    const liar = l.members.get(liarSid);
    if (!liar) return { error: 'live_not_found' };
    if (!lieCooldown.hit(String(liar.uid)).ok) return { error: 'cooldown' };
    const recipients = [...l.members.values()].filter((m) => m.uid !== liar.uid).map((m) => m.uid);
    if (!recipients.length) return { error: 'no_viewers' };
    const since = Date.now() - 5 * 60000;
    const givers = (l.giftLog.get(liar.uid) || []).filter((g) => g.at >= since).sort((a, b) => b.at - a.at).map((g) => g.from);
    const client = pool && pool.connect ? await pool.connect() : null;
    const run = (text, params) => (client ? client.query(text, params) : q(text, params));
    try {
      await run('begin');
      const cur = await run('select coins from wanasa.users where id=$1 for update', [liar.uid]);
      const coins = cur.rows[0] ? Number(cur.rows[0].coins) : 0;
      const plan = W.computePayback(l.stake, coins, recipients, givers);
      if (plan.total > 0) {
        await run('update wanasa.users set coins=coins-$2 where id=$1', [liar.uid, plan.total]);
        for (const sh of plan.shares) {
          await run('update wanasa.users set coins=coins+$2, xp=xp+2 where id=$1', [sh.uid, sh.coins]);
          await run("insert into wanasa.gifts (from_id, to_id, gift, cost, context) values ($1,$2,'lie_fine',$3,'lie')", [liar.uid, sh.uid, sh.coins]);
        }
      }
      await run('commit');
      const ids = [liar.uid, ...plan.shares.map((x) => x.uid)];
      const r = await q('select * from wanasa.users where id = any($1::bigint[])', [ids]);
      for (const u of r.rows) io.to('u:' + u.id).emit('watine:stats', stats(u));
      return { ok: true, plan };
    } catch (e) {
      await run('rollback').catch(() => {});
      throw e;
    } finally { if (client) client.release(); }
  }

  function onSocket(socket, uid, guard) {
    const sid = socket.id;
    const leave = (l) => {
      if (!l || !l.members.has(sid)) return;
      if (l.hostSid === sid) return endLive(l, 'host_left');
      l.members.delete(sid);
      socket.leave('live:' + l.id);
      io.to('live:' + l.id).emit('live:left', { id: l.id, sid });
      pushMembers(l); broadcastList();
      if (l.game && LG.settle(l.game, players(l))) pushGame(l);
    };

    socket.on('live:list', (data, ack) => { if (typeof ack === 'function') ack({ lives: [...lives.values()].map(summary) }); });

    socket.on('live:start', guard(async (u, data, reply) => {
      for (const l of [...lives.values()]) if (l.hostUid === uid) endLive(l, 'restart');
      const tv = W.validateLiveText(data.title);
      const title = tv.ok ? tv.value.slice(0, 60) : (u.pseudo + ' — Direct');
      const l = { id: 'L' + Date.now().toString(36) + (++liveSeq), title, hostUid: uid, hostSid: sid, host: pub(u), members: new Map(),
        startedAt: new Date().toISOString(), gifts: 0, fines: 0, stake: W.stakeFor(data.stake), giftLog: new Map(), game: null, gameTimer: null, det: null, detTimer: null, detSeq: 0 };
      l.members.set(sid, { uid, user: pub(u), cam: true, lie: null });
      lives.set(l.id, l);
      socket.join('live:' + l.id);
      broadcastList();
      reply({ ok: true, live: summary(l), members: memberList(l), self: sid, game: null, det: null });
      if (push) push.notifyLive({ id: uid, pseudo: u.pseudo }, l.id); // « direct » → notification aux autres
    }));

    socket.on('live:end', guard(async (u, data, reply) => {
      const l = liveOf(data.id);
      if (l && (l.hostSid === sid || u.role === 'admin')) endLive(l, 'host');
      reply({ ok: true });
    }));

    socket.on('live:join', guard(async (u, data, reply) => {
      const l = liveOf(data.id);
      if (!l) return reply({ error: 'live_not_found' });
      if (!l.members.has(sid)) {
        if (l.members.size >= MAX_MEMBERS) return reply({ error: 'live_full' });
        l.members.set(sid, { uid, user: pub(u), cam: false, lie: null });
        socket.join('live:' + l.id);
        socket.to('live:' + l.id).emit('live:joined', { id: l.id, sid, user: pub(u) });
        io.to('live:' + l.id).emit('live:chat', { id: l.id, system: 'joined', user: pub(u), at: new Date().toISOString() });
        pushMembers(l); broadcastList();
      }
      reply({ ok: true, live: summary(l), members: memberList(l), self: sid, game: LG.publicState(l.game), det: DET.publicScan(l.det) });
    }));

    socket.on('live:leave', guard(async (u, data, reply) => { leave(liveOf(data.id)); reply({ ok: true }); }));

    // Filtre d'image choisi par un participant : mémorisé (retardataires) et diffusé à tout le salon.
    socket.on('live:filter', (data, ack) => {
      const l = liveOf(data && data.id); const m = l && l.members.get(sid);
      const reply = typeof ack === 'function' ? ack : () => {};
      if (!m) return reply({ error: 'live_not_found' });
      const filter = LIVE_FILTERS.includes(data.filter) ? data.filter : 'none';
      m.filter = filter;
      io.to('live:' + l.id).emit('live:filter', { id: l.id, sid, filter });
      reply({ ok: true, filter });
    });

    socket.on('live:cam', (data) => {
      const l = liveOf(data && data.id); const m = l && l.members.get(sid);
      if (!m) return;
      m.cam = !!data.on; if (!m.cam) m.lie = null;
      pushMembers(l);
    });

    // Relais d'images JPEG (secours quand WebRTC ne passe pas) : ~8 i/s max, 90 Ko max.
    socket.on('live:frame', (data) => {
      const l = liveOf(data && data.id); const m = l && l.members.get(sid);
      if (!m || !m.cam || typeof data.img !== 'string' || data.img.length > 90000 || !data.img.startsWith('data:image/jpeg;base64,')) return;
      if (!frameLimiter.hit(sid).ok) return;
      socket.to('live:' + l.id).volatile.emit('live:frame', { id: l.id, sid, img: data.img });
    });
    // Relais audio PCM de secours autorisé (quand WebRTC P2P est bloqué par NAT mobile) : 32 Ko max/trame, volatile.
    socket.on('live:audio', (data) => {
      const l = liveOf(data && data.id); const m = l && l.members.get(sid);
      if (!m || !m.cam || !data || !data.pcm) return;
      const buf = Buffer.isBuffer(data.pcm) ? data.pcm : (data.pcm instanceof Uint8Array || data.pcm instanceof ArrayBuffer ? Buffer.from(data.pcm) : null);
      if (!buf || !buf.length || buf.length > 32768) return;
      const sr = Math.max(8000, Math.min(48000, Number(data.sr) || 16000));
      socket.to('live:' + l.id).volatile.emit('live:audio', { id: l.id, sid, pcm: buf, sr });
    });

    socket.on('live:need-relay', (data) => {
      const l = liveOf(data && data.id);
      if (!l || !l.members.has(sid) || !l.members.has(String(data.sid || ''))) return;
      io.to(String(data.sid)).emit('live:need-relay', { id: l.id, from: sid });
    });

    socket.on('live:chat', guard(async (u, data, reply) => {
      const l = liveOf(data.id);
      if (!l || !l.members.has(sid)) return reply({ error: 'live_not_found' });
      if (!liveChatLimiter.hit(String(uid)).ok) return reply({ error: 'rate_limited' });
      const v = W.validateLiveText(data.text);
      if (!v.ok) return reply({ error: v.error });
      io.to('live:' + l.id).emit('live:chat', { id: l.id, user: pub(u), text: v.value, at: new Date().toISOString() });
      const e = await earn(uid, 'comment', W.POINTS.comment);
      reply({ ok: true, earned: e ? e.pts : 0 });
    }));

    socket.on('live:react', guard(async (u, data, reply) => {
      const l = liveOf(data.id);
      if (!l || !l.members.has(sid) || !W.LIVE_REACTIONS.includes(data.emoji)) return reply({ error: 'bad_reaction' });
      if (!reactLimiter.hit(String(uid)).ok) return reply({ error: 'rate_limited' });
      io.to('live:' + l.id).emit('live:react', { id: l.id, emoji: data.emoji, sid });
      const e = await earn(uid, 'reaction', W.POINTS.reaction);
      reply({ ok: true, earned: e ? e.pts : 0 });
    }));

    // Cœur à la main (AR) : main sur la poitrine puis tendue vers l'écran → pluie de cœurs chez tout le salon.
    socket.on('live:heart_throw', guard(async (u, data, reply) => {
      const l = liveOf(data.id);
      if (!l || !l.members.has(sid)) return reply({ error: 'live_not_found' });
      if (!heartCooldown.hit(String(uid)).ok) return reply({ error: 'cooldown' });
      const p = pub(u) || {};
      const intensity = Math.max(0.6, Math.min(2, Number(data.intensity) || 1));
      io.to('live:' + l.id).emit('live:heart_shower', { id: l.id, fromSid: sid, fromId: Number(u.id), fromName: p.pseudo || u.pseudo || '', fromAvatar: p.avatar || null, from: p, ts: Date.now(), intensity: Math.round(intensity * 100) / 100, gesture: !!data.gesture });
      io.to('live:' + l.id).emit('live:chat', { id: l.id, system: 'heart', user: p, at: new Date().toISOString() });
      const e = await earn(uid, 'reaction', W.POINTS.reaction);
      reply({ ok: true, earned: e ? e.pts : 0 });
    }));

    socket.on('live:gift', guard(async (u, data, reply) => {
      const l = liveOf(data.id);
      if (!l || !l.members.has(sid)) return reply({ error: 'live_not_found' });
      const toSid = l.members.has(String(data.to || '')) ? String(data.to) : l.hostSid;
      const target = l.members.get(toSid);
      const r = await giveGift(u, target.uid, String(data.gift || ''), 'live', null);
      if (r.error) return reply({ error: r.error });
      l.gifts += r.gift.cost;
      const log = l.giftLog.get(target.uid) || []; log.push({ from: uid, at: Date.now() }); l.giftLog.set(target.uid, log.slice(-50));
      if (r.deco) {
        for (const m of l.members.values()) if (m.uid === target.uid) m.user = { ...m.user, skin: r.deco.skin, frame: r.deco.frame };
        pushMembers(l);
      }
      const toUser = (l.members.get(toSid) || target).user;
      io.to('live:' + l.id).emit('live:gift', { id: l.id, from: pub(u), to: toUser, toSid, gift: r.gift.id, emoji: r.gift.emoji, cost: r.gift.cost, cat: r.gift.cat, skin: r.gift.skin, frame: r.gift.frame, fx: r.gift.fx, name: { fr: r.gift.fr, ar: r.gift.ar }, total: l.gifts });
      reply({ ok: true, stats: r.stats });
    }));

    // État du détecteur d'un participant (jauge en direct sur sa vignette).
    socket.on('live:lie', (data) => {
      const l = liveOf(data && data.id); const m = l && l.members.get(sid);
      if (!m) return;
      const was = !!m.lie;
      m.lie = data.on ? { score: Math.max(0, Math.min(100, Math.round(Number(data.score) || 0))), state: String(data.state || '').slice(0, 24) } : null;
      socket.to('live:' + l.id).emit('live:lie', { id: l.id, sid, on: !!data.on, ...(m.lie || {}), alerts: Math.max(0, Math.min(999, Number(data.alerts) || 0)) });
      if (was !== !!m.lie) broadcastList();
    });

    // « Tu mens → tu paies en retour » : décision et transfert côté serveur.
    socket.on('live:lie_detected', guard(async (u, data, reply) => {
      const l = liveOf(data.id); const m = l && l.members.get(sid);
      if (!m || !m.cam || !m.lie) return reply({ error: 'detector_off' });
      const r = await applyLiePenalty(l, sid);
      if (r.error) return reply(r);
      l.fines += r.plan.total;
      const payload = { id: l.id, sid, liar: pub(u), total: r.plan.total, stake: l.stake, fines: l.fines,
        shares: r.plan.shares.map((x) => ({ uid: x.uid, coins: x.coins, pseudo: (([...l.members.values()].find((mm) => mm.uid === x.uid) || {}).user || {}).pseudo })) };
      io.to('live:' + l.id).emit('live:payback', payload);
      io.to('live:' + l.id).emit('live:chat', { id: l.id, system: 'payback', user: pub(u), total: r.plan.total, at: new Date().toISOString() });
      reply({ ok: true, ...payload });
    }));

    // Signalisation WebRTC entre deux membres du même salon.
    // Jeux en direct : lancement, actions (réponses, manches, tours de roue…) et fermeture, pour tout le salon.
    socket.on('live:game:start', guard(async (u, data, reply) => {
      const l = liveOf(data.id);
      if (!l || !l.members.has(sid)) return reply({ error: 'live_not_found' });
      if (!gameLimiter.hit(String(uid)).ok) return reply({ error: 'rate_limited' });
      if (l.game && l.game.phase !== 'done' && !isGameCtl(l, sid, u)) return reply({ error: 'game_active' });
      const r = LG.createLiveGame(String(data.game || ''), { uid, sid, user: pub(u) });
      if (r.error) return reply({ error: r.error });
      l.game = r.game;
      pushGame(l);
      io.to('live:' + l.id).emit('live:chat', { id: l.id, system: 'game', game: r.game.kind, user: pub(u), at: new Date().toISOString() });
      reply({ ok: true, game: LG.publicState(l.game) });
    }));

    socket.on('live:game:act', guard(async (u, data, reply) => {
      const l = liveOf(data.id);
      if (!l || !l.members.has(sid)) return reply({ error: 'live_not_found' });
      if (!l.game) return reply({ error: 'no_game' });
      if (!gameLimiter.hit(String(uid)).ok) return reply({ error: 'rate_limited' });
      const action = String(data.action || '');
      const r = LG.act(l.game, { uid, sid, user: pub(u), controller: isGameCtl(l, sid, u) }, action, data, players(l), Date.now());
      if (r.error) return reply({ error: r.error });
      if (l.game.kind === 'wheel' && action === 'spin') earn(uid, 'game', W.POINTS.wheelSpin).catch(() => {});
      if (l.game.kind === 'tod' && action === 'done') earn(uid, 'game', W.POINTS.todDone).catch(() => {});
      pushGame(l);
      reply({ ok: true, game: LG.publicState(l.game) });
    }));

    socket.on('live:game:close', guard(async (u, data, reply) => {
      const l = liveOf(data.id);
      if (!l || !l.members.has(sid)) return reply({ error: 'live_not_found' });
      if (!l.game) return reply({ ok: true });
      if (!isGameCtl(l, sid, u)) return reply({ error: 'not_allowed' });
      l.game = null;
      pushGame(l);
      reply({ ok: true });
    }));

    // Temps passé sur le site : un battement par minute, vérifié côté serveur (≥ 55 s réelles entre deux crédits).
    socket.on('watine:heartbeat', guard(async (u, data, reply) => {
      const b = activity.beat(String(uid));
      if (!b.credited) return reply({ ok: true, credited: 0, reason: b.reason });
      const e = await earn(uid, 'time', W.POINTS.minute, 1);
      reply({ ok: true, credited: e ? e.pts : 0, stats: e && e.stats });
    }));

    // Détecteur de mensonge en direct : cible + question → scan animé chez tous → verdict diffusé + chat.
    socket.on('live:det:start', guard(async (u, data, reply) => {
      const l = liveOf(data.id);
      if (!l || !l.members.has(sid)) return reply({ error: 'live_not_found' });
      if (l.det && !DET.isDone(l.det)) return reply({ error: 'det_busy' });
      const tSid = data.target && data.target !== 'self' && l.members.has(String(data.target)) ? String(data.target) : sid;
      const tm = l.members.get(tSid);
      const made = DET.createScan({ by: { uid, sid, user: pub(u) }, target: { uid: tm.uid, sid: tSid, user: tm.user }, question: data.question, qIdx: data.qIdx,
        ms: detMs, rand: detRand, lieScore: tm.lie ? tm.lie.score : null, seq: ++l.detSeq });
      if (made.error) return reply({ error: made.error });
      if (!detCooldown.hit(String(uid)).ok) return reply({ error: 'cooldown' });
      clearTimeout(l.detTimer);
      l.det = made.scan;
      pushDet(l);
      const scan = l.det;
      l.detTimer = setTimeout(() => {
        if (lives.get(l.id) !== l || l.det !== scan) return;
        pushDet(l);
        io.to('live:' + l.id).emit('live:chat', { id: l.id, system: 'detector', user: scan.by.user, target: scan.target.user, verdict: scan.verdict, pct: scan.pct, question: scan.question, qIdx: scan.qIdx, at: new Date().toISOString() });
      }, detMs + 20);
      if (l.detTimer.unref) l.detTimer.unref();
      reply({ ok: true, det: DET.publicScan(l.det) });
    }));
    socket.on('live:det:close', guard(async (u, data, reply) => {
      const l = liveOf(data.id);
      if (!l || !l.members.has(sid)) return reply({ error: 'live_not_found' });
      if (!l.det) return reply({ ok: true });
      if (!(l.hostSid === sid || u.role === 'admin' || l.det.by.uid === Number(uid) || DET.isDone(l.det))) return reply({ error: 'not_allowed' });
      clearTimeout(l.detTimer); l.det = null;
      pushDet(l);
      reply({ ok: true });
    }));

    socket.on('rtc', (data) => {
      if (!data || typeof data.to !== 'string') return;
      if (sameLive(sid, data.to)) io.to(data.to).emit('rtc', { from: sid, key: String(data.key || '').slice(0, 80), data: data.data });
    });

    socket.on('disconnect', () => {
      for (const l of [...lives.values()]) if (l.members.has(sid)) leave(l);
    });
  }

  return { onSocket, stats, lives, earn };
}

module.exports = { attachWatine, HEART_COOLDOWN_MS, LIVE_FILTERS };
