'use strict';
// Watine — API jeux / pièces / humeur / moments / cadeaux + Salon Direct (temps réel, signalisation WebRTC).
const express = require('express');
const W = require('./watine-logic');

function attachWatine(ctx) {
  const { app, io, q, auth, wrap, fail, L, presence } = ctx;
  const rewardLimiter = new L.RateLimiter({ max: 30, windowMs: 3600000 });
  const momentLimiter = new L.RateLimiter({ max: 12, windowMs: 600000 });
  const commentLimiter = new L.RateLimiter({ max: 30, windowMs: 600000 });
  const giftLimiter = new L.RateLimiter({ max: 40, windowMs: 60000 });
  const avLimiter = new L.RateLimiter({ max: 10, windowMs: 600000 });
  const liveChatLimiter = new L.RateLimiter({ max: 8, windowMs: 5000 });
  const reactLimiter = new L.RateLimiter({ max: 25, windowMs: 5000 });

  const pub = (u) => L.publicUser(u, presence);
  const stats = (u) => ({ coins: Number(u.coins || 0), ...W.levelFor(u.xp), mood: u.mood || null, dailyAvailable: W.dailyAvailable(u.mood_day), wheelCost: W.wheelCost(u.wheel_at) });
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
    io.to('u:' + toId).emit('watine:gift-received', { from: pub(from), gift: g.id, emoji: g.emoji, coins: g.toCoins, context });
    return { ok: true, gift: g, stats: stats(after) };
  }

  // ---------- profil ludique ----------
  app.get('/api/watine/me', auth, (req, res) => res.json({ stats: stats(req.user) }));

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
    const u = await addCoinsXp(req.user.id, rw.coins, rw.xp);
    res.json({ reward: rw, stats: stats(u) });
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

  // ---------- Salon Direct (lives en mémoire) ----------
  const lives = new Map(); // id -> live
  let liveSeq = 0;
  const MAX_VIEWERS = 20;
  const summary = (l) => ({ id: l.id, title: l.title, host: l.host, viewers: l.viewers.size, startedAt: l.startedAt, lie: l.lie, gifts: l.gifts, hearts: l.hearts });
  const broadcastList = () => io.emit('live:list', [...lives.values()].map(summary));
  function endLive(l, reason) {
    if (!lives.has(l.id)) return;
    lives.delete(l.id);
    io.to('live:' + l.id).emit('live:ended', { id: l.id, reason });
    io.in('live:' + l.id).socketsLeave('live:' + l.id);
    broadcastList();
  }
  const liveOf = (id) => lives.get(String(id || ''));

  function onSocket(socket, uid, guard) {
    const sid = socket.id;
    const watching = new Set();
    const leave = (l) => {
      if (!l || !l.viewers.has(sid)) return;
      l.viewers.delete(sid);
      watching.delete(l.id);
      socket.leave('live:' + l.id);
      if (l.hostSid) io.to(l.hostSid).emit('live:viewer-left', { sid });
      io.to('live:' + l.id).emit('live:count', { id: l.id, viewers: l.viewers.size });
      broadcastList();
    };

    socket.on('live:list', (data, ack) => { if (typeof ack === 'function') ack({ lives: [...lives.values()].map(summary) }); });

    socket.on('live:start', guard(async (u, data, reply) => {
      for (const l of lives.values()) if (l.hostUid === uid) endLive(l, 'restart');
      const title = W.validateLiveText(data.title).ok ? W.validateLiveText(data.title).value.slice(0, 60) : (u.pseudo + ' — Direct');
      const l = { id: 'L' + Date.now().toString(36) + (++liveSeq), title, hostUid: uid, hostSid: sid, host: pub(u), viewers: new Set(), startedAt: new Date().toISOString(), lie: false, gifts: 0, hearts: 0 };
      lives.set(l.id, l);
      socket.join('live:' + l.id);
      broadcastList();
      reply({ ok: true, live: summary(l) });
    }));

    socket.on('live:end', guard(async (u, data, reply) => {
      const l = liveOf(data.id);
      if (l && (l.hostSid === sid || u.role === 'admin')) endLive(l, 'host');
      reply({ ok: true });
    }));

    socket.on('live:join', guard(async (u, data, reply) => {
      const l = liveOf(data.id);
      if (!l) return reply({ error: 'live_not_found' });
      if (l.hostSid === sid) return reply({ ok: true, live: summary(l), host: true });
      if (!l.viewers.has(sid) && l.viewers.size >= MAX_VIEWERS) return reply({ error: 'live_full' });
      l.viewers.add(sid);
      watching.add(l.id);
      socket.join('live:' + l.id);
      io.to(l.hostSid).emit('live:viewer', { sid, user: pub(u) });
      io.to('live:' + l.id).emit('live:count', { id: l.id, viewers: l.viewers.size });
      io.to('live:' + l.id).emit('live:chat', { id: l.id, system: true, user: pub(u), text: 'joined', at: new Date().toISOString() });
      broadcastList();
      reply({ ok: true, live: summary(l), hostSid: l.hostSid });
    }));

    socket.on('live:leave', guard(async (u, data, reply) => { leave(liveOf(data.id)); reply({ ok: true }); }));

    socket.on('live:chat', guard(async (u, data, reply) => {
      const l = liveOf(data.id);
      if (!l || (l.hostSid !== sid && !l.viewers.has(sid))) return reply({ error: 'live_not_found' });
      if (!liveChatLimiter.hit(String(uid)).ok) return reply({ error: 'rate_limited' });
      const v = W.validateLiveText(data.text);
      if (!v.ok) return reply({ error: v.error });
      io.to('live:' + l.id).emit('live:chat', { id: l.id, user: pub(u), text: v.value, at: new Date().toISOString() });
      reply({ ok: true });
    }));

    socket.on('live:react', guard(async (u, data, reply) => {
      const l = liveOf(data.id);
      if (!l || !W.LIVE_REACTIONS.includes(data.emoji)) return reply({ error: 'bad_reaction' });
      if (!reactLimiter.hit(String(uid)).ok) return reply({ error: 'rate_limited' });
      if (data.emoji === '❤️') l.hearts++;
      io.to('live:' + l.id).emit('live:react', { id: l.id, emoji: data.emoji, uid });
      reply({ ok: true });
    }));

    socket.on('live:gift', guard(async (u, data, reply) => {
      const l = liveOf(data.id);
      if (!l || !l.viewers.has(sid)) return reply({ error: 'live_not_found' });
      const r = await giveGift(u, l.hostUid, String(data.gift || ''), 'live', null);
      if (r.error) return reply({ error: r.error });
      l.gifts += r.gift.cost;
      io.to('live:' + l.id).emit('live:gift', { id: l.id, from: pub(u), gift: r.gift.id, emoji: r.gift.emoji, cost: r.gift.cost, total: l.gifts });
      reply({ ok: true, stats: r.stats });
    }));

    socket.on('live:lie', (data) => {
      const l = liveOf(data && data.id);
      if (!l || l.hostSid !== sid) return;
      const on = !!data.on;
      if (on !== l.lie) { l.lie = on; broadcastList(); }
      const score = Math.max(0, Math.min(100, Math.round(Number(data.score) || 0)));
      const state = String(data.state || '').slice(0, 24);
      socket.to('live:' + l.id).emit('live:lie', { id: l.id, on, score, state, alerts: Math.max(0, Math.min(999, Number(data.alerts) || 0)) });
    });

    // Signalisation WebRTC : uniquement entre l'hôte d'un direct et ses spectateurs.
    socket.on('rtc', (data) => {
      if (!data || typeof data.to !== 'string') return;
      const to = data.to;
      let allowed = false;
      for (const l of lives.values()) {
        if ((l.hostSid === sid && l.viewers.has(to)) || (l.hostSid === to && l.viewers.has(sid))) { allowed = true; break; }
      }
      if (allowed) io.to(to).emit('rtc', { from: sid, data: data.data });
    });

    socket.on('disconnect', () => {
      for (const l of [...lives.values()]) {
        if (l.hostSid === sid) endLive(l, 'host_left');
        else if (l.viewers.has(sid)) leave(l);
      }
    });
  }

  return { onSocket, stats, lives };
}

module.exports = { attachWatine };
