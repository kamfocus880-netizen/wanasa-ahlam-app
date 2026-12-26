'use strict';
const path = require('path');
const http = require('http');
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { Server } = require('socket.io');
const L = require('./logic');
const { attachWatine } = require('./watine');
const { createPush } = require('./push');
const WL = require('./watine-logic');
const ATT = require('./attachments');
const { attachCalls } = require('./calls');
const CL = require('./call-logic');
const { gzipMiddleware } = require('./compress');

function createApp({ pool, jwtSecret, log = console, publicDir = path.join(__dirname, '..', 'public'), rate = {}, maxUsers = 3, push: pushOpt = null, env = process.env, callOpts = {} }) {
  if (!jwtSecret || jwtSecret.length < 32) throw new Error('JWT_SECRET missing or too short');
  const app = express();
  const server = http.createServer(app);
  // pingTimeout large : en 2G / forte latence (Railway sfo), un ping lent ne doit pas couper la session.
  const io = new Server(server, {
    maxHttpBufferSize: 96 * 1024,
    cors: { origin: false },
    pingInterval: 25000,
    pingTimeout: 60000,
    connectTimeout: 45000,
    transports: ['websocket', 'polling'],
  });
  const presence = new L.Presence();
  const msgLimiter = new L.RateLimiter({ max: 6, windowMs: 6000, ...(rate.msg || {}) });
  const msgMinuteLimiter = new L.RateLimiter({ max: 40, windowMs: 60000 });
  const authLimiter = new L.RateLimiter({ max: 12, windowMs: 60000, ...(rate.auth || {}) });
  const uploadLimiter = new L.RateLimiter({ max: 20, windowMs: 60000 });
  const roomLimiter = new L.RateLimiter({ max: 5, windowMs: 3600000 });
  const reportLimiter = new L.RateLimiter({ max: 20, windowMs: 3600000 });
  const startedAt = Date.now();
  const q = (text, params) => pool.query(text, params);
  const push = pushOpt || createPush({ q, env, log });

  // Une seule CSP : notre origine + jsDelivr (MediaPipe) + Google Storage (modèle FaceLandmarker) + WebAssembly.
  const CSP = [
    "default-src 'self'",
    "img-src 'self' data: blob:",
    "media-src 'self' blob: mediastream:",
    "style-src 'self' 'sha256-72f2h3T1bgZUB4dRv4SMKmsjFJq8BrhFEX8LsjOy/JM='",
    "script-src 'self' https://cdn.jsdelivr.net 'wasm-unsafe-eval'",
    "connect-src 'self' ws: wss: https://cdn.jsdelivr.net https://storage.googleapis.com https://odml.pa.googleapis.com data: blob:",
    "worker-src 'self' blob: https://cdn.jsdelivr.net",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
    "form-action 'self'",
  ].join('; ');
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=(), display-capture=()');
    res.setHeader('Content-Security-Policy', CSP);
    next();
  });
  app.use(gzipMiddleware);

  // ---------- helpers ----------
  const sign = (u) => jwt.sign({ uid: Number(u.id) }, jwtSecret, { expiresIn: '30d' });
  async function userById(id) {
    const r = await q('select * from wanasa.users where id=$1', [id]);
    return r.rows[0] || null;
  }
  async function userFromToken(token) {
    if (!token) return null;
    try {
      const p = jwt.verify(token, jwtSecret);
      const u = await userById(p.uid);
      return u;
    } catch {
      return null;
    }
  }
  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
  const fail = (res, code, error) => res.status(code).json({ error });
  const auth = wrap(async (req, res, next) => {
    const h = req.headers.authorization || '';
    const u = await userFromToken(h.startsWith('Bearer ') ? h.slice(7) : null);
    if (!u) return fail(res, 401, 'unauthorized');
    if (u.banned) return fail(res, 403, 'banned');
    req.user = u;
    next();
  });
  const adminOnly = (req, res, next) => (req.user.role === 'admin' ? next() : fail(res, 403, 'forbidden'));
  const me = (u) => ({ ...L.publicUser(u, presence), email: u.email, lang: u.lang, coins: Number(u.coins || 0), xp: Number(u.xp || 0), level: WL.levelFor(u.xp).level, mood: u.mood || null });

  async function blockedEitherWay(a, b) {
    const r = await q(
      'select 1 from wanasa.blocks where (blocker_id=$1 and blocked_id=$2) or (blocker_id=$2 and blocked_id=$1) limit 1',
      [a, b]
    );
    return r.rowCount > 0;
  }
  async function roomAccess(user, roomId) {
    const r = await q('select * from wanasa.rooms where id=$1', [roomId]);
    const room = r.rows[0];
    if (!room) return { room: null, ok: false, error: 'room_not_found' };
    let isMember = !room.is_dm;
    let other = null;
    if (room.is_dm) {
      const m = await q('select user_id from wanasa.room_members where room_id=$1', [room.id]);
      const ids = m.rows.map((x) => Number(x.user_id));
      isMember = ids.includes(Number(user.id));
      other = ids.find((x) => x !== Number(user.id)) || null;
    }
    const blocked = room.is_dm && other ? await blockedEitherWay(user.id, other) : false;
    const v = L.canPost(user, room, { isMember, blockedEitherWay: blocked });
    return { room, isMember, other, ...v, canRead: isMember };
  }
  // Ancien message sans colonne kind = photo.
  const mediaKind = (row) => row.media_kind || (!row.media_mime || /^image\//.test(row.media_mime) ? 'image' : /^video\//.test(row.media_mime) ? 'video' : /^audio\//.test(row.media_mime) ? 'audio' : 'doc');
  const MEDIA_COLS = 'md.mime as media_mime, md.size as media_size, md.name as media_name, md.kind as media_kind, md.duration_ms as media_dur';
  function shapeMsg(row) {
    return {
      id: Number(row.id),
      roomId: Number(row.room_id),
      body: row.deleted ? '' : row.body,
      image: !row.deleted && row.media_id && mediaKind(row) === 'image' ? `/media/${row.media_id}` : null,
      attachment: !row.deleted && row.media_id ? {
        url: `/media/${row.media_id}`, kind: mediaKind(row), mime: row.media_mime || null, name: row.media_name || null,
        size: row.media_size != null ? Number(row.media_size) : null, duration: row.media_dur != null ? Number(row.media_dur) : null,
      } : null,
      deleted: row.deleted,
      call: row.call && !row.deleted ? row.call : null,
      createdAt: row.created_at,
      user: {
        id: Number(row.user_id),
        pseudo: row.pseudo || '—',
        avatar: row.avatar_id ? `/media/${row.avatar_id}` : null,
        role: row.role || 'user',
      },
    };
  }

  // ---------- health ----------
  app.get('/healthz', wrap(async (req, res) => {
    let db = false;
    try {
      await q('select 1');
      db = true;
    } catch {}
    res.status(db ? 200 : 503).json({ ok: db, db, uptimeSec: Math.round((Date.now() - startedAt) / 1000), online: presence.list().length });
  }));

  // ---------- auth ----------
  app.use('/api', express.json({ limit: '20kb' }));
  const authRate = (req, res, next) => (authLimiter.hit(req.ip).ok ? next() : fail(res, 429, 'rate_limited'));

  // Au plus 3 comptes, jamais plus : connexion par mot de passe seul (les mots de passe sont donc uniques).
  app.get('/api/auth/status', wrap(async (req, res) => {
    const userCount = Number((await q('SELECT count(*)::int AS n FROM wanasa.users')).rows[0].n);
    res.json({ userCount, locked: userCount >= maxUsers });
  }));

  app.post('/api/signup', authRate, wrap(async (req, res) => {
    const pre = Number((await q('SELECT count(*)::int AS n FROM wanasa.users')).rows[0].n);
    if (pre >= maxUsers) return fail(res, 403, 'signup_disabled');
    const { email, password, pseudo } = req.body || {};
    if (!L.validEmail(email)) return fail(res, 400, 'email_invalid');
    const pw = L.validatePassword(password);
    if (!pw.ok) return fail(res, 400, pw.error);
    const ps = L.validatePseudo(pseudo);
    if (!ps.ok) return fail(res, 400, ps.error);
    const e = L.normEmail(email);
    const hash = await bcrypt.hash(pw.value, 10);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(727301)'); // sérialise les inscriptions : plafond strict
      const existing = (await client.query('SELECT pass_hash FROM wanasa.users')).rows;
      if (existing.length >= maxUsers) {
        await client.query('ROLLBACK');
        return fail(res, 403, 'signup_disabled');
      }
      for (const row of existing) {
        if (await bcrypt.compare(pw.value, row.pass_hash)) {
          await client.query('ROLLBACK');
          return fail(res, 409, 'password_taken');
        }
      }
      const r = await client.query(
        'insert into wanasa.users (email, pass_hash, pseudo, role, lang) values ($1,$2,$3,$4,$5) returning *',
        [e, hash, ps.value, L.roleFor(e, existing.length), req.body.lang === 'fr' ? 'fr' : 'ar']
      );
      const u = r.rows[0];
      // Start unread counters at "now" for every existing public room.
      await client.query(
        `insert into wanasa.room_members (room_id, user_id, last_read_id)
         select r.id, $1, coalesce((select max(id) from wanasa.messages m where m.room_id=r.id),0)
         from wanasa.rooms r where not r.is_dm on conflict do nothing`,
        [u.id]
      );
      await client.query('COMMIT');
      res.json({ token: sign(u), user: me(u) });
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      if (err.code === '23505') return fail(res, 409, String(err.constraint || '').includes('pseudo') ? 'pseudo_taken' : 'email_taken');
      throw err;
    } finally {
      client.release();
    }
  }));

  app.post('/api/login', authRate, wrap(async (req, res) => {
    const password = String((req.body || {}).password ?? '');
    if (!password) return fail(res, 401, 'bad_credentials');
    const users = (await q('select * from wanasa.users order by id limit $1', [maxUsers])).rows;
    let u = null;
    for (const cand of users) {
      if (await bcrypt.compare(password, cand.pass_hash)) { u = cand; break; }
    }
    if (!u) return fail(res, 401, 'bad_credentials');
    if (u.banned) return fail(res, 403, 'banned');
    // Abdoulaye's email is always admin, even if the account predates this rule.
    if (L.roleFor(u.email, 1) === 'admin' && u.role !== 'admin') {
      await q("update wanasa.users set role='admin' where id=$1", [u.id]);
      u.role = 'admin';
    }
    res.json({ token: sign(u), user: me(u) });
  }));

  app.get('/api/me', auth, (req, res) => res.json({ user: me(req.user) }));

  // ---------- notifications Web Push (hors application) ----------
  const pushLimiter = new L.RateLimiter({ max: 20, windowMs: 600000 });
  app.get('/api/push/vapid-key', (req, res) => { res.setHeader('Cache-Control', 'no-store'); res.json({ publicKey: push.publicKey || '', enabled: !!(push.enabled && push.publicKey) }); });
  app.post('/api/push/subscribe', auth, wrap(async (req, res) => {
    if (!push.enabled) return fail(res, 503, 'push_disabled');
    if (!pushLimiter.hit(String(req.user.id)).ok) return fail(res, 429, 'rate_limited');
    const r = await push.subscribe(req.user.id, req.body || {}, req.headers['user-agent']);
    if (!r.ok) return fail(res, 400, r.error);
    await q('update wanasa.users set push_enabled=true where id=$1', [req.user.id]).catch(() => {});
    res.json({ ok: true, enabled: true });
  }));
  // Désactivation : uniquement sur demande explicite de l'utilisateur (jamais à la déconnexion / mise à jour).
  app.post('/api/push/unsubscribe', auth, wrap(async (req, res) => {
    const body = req.body || {};
    const r = await push.unsubscribe(req.user.id, body.endpoint);
    if (!r.ok) return fail(res, 400, r.error);
    if (body.disable === true) await q('update wanasa.users set push_enabled=false where id=$1', [req.user.id]).catch(() => {});
    res.json({ ok: true });
  }));
  // Préférence mémorisée côté serveur (null = jamais choisi, true = activées, false = désactivées par l'utilisateur).
  app.get('/api/push/status', auth, wrap(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const r = await q('select count(*)::int as n from wanasa.push_subscriptions where user_id=$1', [req.user.id]).catch(() => ({ rows: [{ n: 0 }] }));
    const pref = req.user.push_enabled === undefined ? null : req.user.push_enabled;
    res.json({ enabled: pref, devices: (r.rows[0] && r.rows[0].n) || 0, available: !!(push.enabled && push.publicKey) });
  }));
  // Renouvellement automatique par le service worker (pushsubscriptionchange) : l'ancien endpoint identifie l'appareil.
  app.post('/api/push/resubscribe', wrap(async (req, res) => {
    if (!push.enabled) return fail(res, 503, 'push_disabled');
    if (!pushLimiter.hit('re:' + req.ip).ok) return fail(res, 429, 'rate_limited');
    const body = req.body || {};
    const r = await push.replace(body.oldEndpoint, body.subscription, req.headers['user-agent']);
    if (!r.ok) return fail(res, r.error === 'unknown_endpoint' ? 404 : 400, r.error);
    res.json({ ok: true });
  }));
  // Serveurs ICE pour les appels (STUN + TURN si configuré).
  app.get('/api/ice', auth, (req, res) => { res.setHeader('Cache-Control', 'no-store'); res.json({ iceServers: CL.iceServersFromEnv(env), ringMs: callOpts.ringMs || CL.CALL_RING_MS }); });

  app.patch('/api/me', auth, wrap(async (req, res) => {
    const { pseudo, avatarId, lang } = req.body || {};
    const u = req.user;
    let newPseudo = u.pseudo;
    if (pseudo !== undefined) {
      const ps = L.validatePseudo(pseudo);
      if (!ps.ok) return fail(res, 400, ps.error);
      newPseudo = ps.value;
    }
    let newAvatar = u.avatar_id;
    if (avatarId !== undefined) {
      if (avatarId === null) newAvatar = null;
      else {
        const m = await q('select id from wanasa.media where id=$1 and user_id=$2', [String(avatarId), u.id]).catch(() => ({ rowCount: 0 }));
        if (!m.rowCount) return fail(res, 400, 'media_not_found');
        newAvatar = String(avatarId);
      }
    }
    const newLang = lang === 'fr' || lang === 'ar' ? lang : u.lang;
    try {
      const r = await q('update wanasa.users set pseudo=$2, avatar_id=$3, lang=$4 where id=$1 returning *', [u.id, newPseudo, newAvatar, newLang]);
      const nu = r.rows[0];
      io.emit('user:update', L.publicUser(nu, presence));
      res.json({ user: me(nu) });
    } catch (err) {
      if (err.code === '23505') return fail(res, 409, 'pseudo_taken');
      throw err;
    }
  }));

  // Account deletion (privacy): removes the user, their messages and their media.
  app.delete('/api/me', auth, wrap(async (req, res) => {
    const uid = req.user.id;
    // Private conversations go too (both sides), then the user's photos and the account.
    await q('delete from wanasa.rooms where is_dm and id in (select room_id from wanasa.room_members where user_id=$1)', [uid]);
    await q('delete from wanasa.media where user_id=$1', [uid]);
    await q('delete from wanasa.users where id=$1', [uid]);
    io.in(`u:${uid}`).disconnectSockets(true);
    res.json({ ok: true });
  }));

  // ---------- media ----------
  app.post(
    '/api/media',
    auth,
    express.raw({ type: () => true, limit: L.LIMITS.imageMaxBytes }),
    wrap(async (req, res) => {
      if (!uploadLimiter.hit(String(req.user.id)).ok) return fail(res, 429, 'rate_limited');
      const buf = req.body;
      const mime = L.sniffImage(buf);
      if (!mime) return fail(res, 400, 'not_an_image');
      const r = await q('insert into wanasa.media (user_id, mime, size, data) values ($1,$2,$3,$4) returning id', [req.user.id, mime, buf.length, buf]);
      res.json({ id: r.rows[0].id, url: `/media/${r.rows[0].id}` });
    })
  );

  // Pièces jointes de la messagerie : vocal / photo / vidéo / musique / document (≤ 25 Mo), type vérifié par signature.
  const rawFile = express.raw({ type: () => true, limit: ATT.MAX_BYTES });
  app.post('/api/media/file', auth, (req, res, next) => {
    if (Number(req.headers['content-length'] || 0) > ATT.MAX_BYTES) return fail(res, 413, 'file_too_large');
    rawFile(req, res, (err) => (err ? fail(res, err.type === 'entity.too.large' ? 413 : 400, err.type === 'entity.too.large' ? 'file_too_large' : 'bad_request') : next()));
  }, wrap(async (req, res) => {
    if (!uploadLimiter.hit(String(req.user.id)).ok) return fail(res, 429, 'rate_limited');
    const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const c = ATT.classify(buf, { kind: String(req.query.kind || ''), name: String(req.query.name || ''), type: req.headers['content-type'] });
    if (!c.ok) return fail(res, c.error === 'file_too_large' ? 413 : 400, c.error);
    const dur = c.kind === 'voice' || c.kind === 'audio' || c.kind === 'video' ? Math.max(0, Math.min(36e5, Math.round(Number(req.query.dur) || 0))) || null : null;
    const r = await q('insert into wanasa.media (user_id, mime, size, data, name, kind, duration_ms) values ($1,$2,$3,$4,$5,$6,$7) returning id',
      [req.user.id, c.mime, buf.length, buf, c.name, c.kind, dur]);
    res.json({ id: r.rows[0].id, url: `/media/${r.rows[0].id}`, kind: c.kind, mime: c.mime, name: c.name, size: buf.length, duration: dur });
  }));

  // Lecture : en-têtes sûrs (nosniff global, Content-Disposition), plages d'octets (Range) pour l'audio / la vidéo sur iOS.
  app.get('/media/:id', wrap(async (req, res) => {
    if (!/^[0-9a-f-]{36}$/i.test(req.params.id)) return res.sendStatus(404);
    const meta = await q('select mime, size, name, kind from wanasa.media where id=$1', [req.params.id]);
    if (!meta.rowCount) return res.sendStatus(404);
    const m = meta.rows[0]; const size = Number(m.size);
    res.setHeader('Content-Type', m.mime);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    const forceDl = req.query.download === '1' || req.query.download === 'true';
    if (forceDl) res.setHeader('Content-Disposition', ATT.attachmentDisposition(ATT.downloadName(mediaKind(m), m.name, m.mime)));
    else res.setHeader('Content-Disposition', m.kind ? ATT.disposition(m.kind, m.name || 'fichier') : 'inline');
    res.setHeader('Accept-Ranges', 'bytes');
    if (m.kind === 'doc') res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    const range = req.headers.range ? ATT.parseRange(req.headers.range, size) : null;
    if (range === 'invalid') { res.setHeader('Content-Range', `bytes */${size}`); return res.sendStatus(416); }
    if (range) {
      const d = await q('select substring(data from $2 for $3) as chunk from wanasa.media where id=$1', [req.params.id, range.start + 1, range.end - range.start + 1]);
      res.status(206).setHeader('Content-Range', `bytes ${range.start}-${range.end}/${size}`);
      res.setHeader('Content-Length', String(range.end - range.start + 1));
      return res.end(d.rows[0].chunk);
    }
    const d = await q('select data from wanasa.media where id=$1', [req.params.id]);
    res.setHeader('Content-Length', String(size));
    res.end(d.rows[0].data);
  }));

  // ---------- rooms & conversations ----------
  app.get('/api/rooms', auth, wrap(async (req, res) => {
    const uid = req.user.id;
    const r = await q(
      `select r.id, r.name, r.is_dm, r.created_at,
         coalesce(rm.last_read_id, 0) as last_read_id,
         (select count(*)::int from wanasa.messages m
            where m.room_id=r.id and m.id > coalesce(rm.last_read_id,0) and m.user_id is distinct from $1 and not m.deleted
              and m.user_id not in (select blocked_id from wanasa.blocks where blocker_id=$1)) as unread,
         lm.id as last_id, lm.body as last_body, lm.media_id as last_media, lm.created_at as last_at, lm.deleted as last_deleted, lm.call as last_call, (select coalesce(kind, 'image') from wanasa.media where id=lm.media_id) as last_kind,
         ou.id as other_id, ou.pseudo as other_pseudo, ou.avatar_id as other_avatar, ou.role as other_role, ou.last_seen as other_last_seen
       from wanasa.rooms r
       left join wanasa.room_members rm on rm.room_id=r.id and rm.user_id=$1
       left join lateral (select * from wanasa.messages m where m.room_id=r.id order by m.id desc limit 1) lm on true
       left join lateral (select u.* from wanasa.room_members x join wanasa.users u on u.id=x.user_id
                          where r.is_dm and x.room_id=r.id and x.user_id<>$1 limit 1) ou on true
       where (not r.is_dm) or rm.user_id is not null
       order by r.is_dm, coalesce(lm.created_at, r.created_at) desc`,
      [uid]
    );
    res.json({
      rooms: r.rows.map((x) => ({
        id: Number(x.id),
        name: x.is_dm ? x.other_pseudo || '—' : x.name,
        isDm: x.is_dm,
        unread: x.unread,
        last: x.last_id
          ? { body: x.last_deleted ? '' : x.last_body, image: !x.last_deleted && !!x.last_media, kind: !x.last_deleted && x.last_media ? x.last_kind : null, deleted: x.last_deleted, call: x.last_deleted ? null : (x.last_call || null), at: x.last_at }
          : null,
        other: x.is_dm && x.other_id
          ? L.publicUser({ id: x.other_id, pseudo: x.other_pseudo, avatar_id: x.other_avatar, role: x.other_role, last_seen: x.other_last_seen }, presence)
          : null,
      })),
    });
  }));

  app.post('/api/rooms', auth, wrap(async (req, res) => {
    const v = L.validateRoomName((req.body || {}).name);
    if (!v.ok) return fail(res, 400, v.error);
    if (!roomLimiter.hit(String(req.user.id)).ok && req.user.role !== 'admin') return fail(res, 429, 'rate_limited');
    const slug = 'room:' + v.value.toLowerCase();
    try {
      const r = await q('insert into wanasa.rooms (name, slug, created_by) values ($1,$2,$3) returning *', [v.value, slug, req.user.id]);
      const room = r.rows[0];
      io.socketsJoin(`r:${room.id}`);
      io.emit('room:new', { id: Number(room.id), name: room.name, isDm: false, unread: 0, last: null });
      res.json({ room: { id: Number(room.id), name: room.name, isDm: false } });
    } catch (err) {
      if (err.code === '23505') return fail(res, 409, 'room_exists');
      throw err;
    }
  }));

  app.delete('/api/rooms/:id', auth, adminOnly, wrap(async (req, res) => {
    const r = await q("delete from wanasa.rooms where id=$1 and not is_dm and slug<>'general' returning id", [req.params.id]);
    if (!r.rowCount) return fail(res, 404, 'room_not_found');
    io.emit('room:deleted', { id: Number(req.params.id) });
    res.json({ ok: true });
  }));

  app.post('/api/dm', auth, wrap(async (req, res) => {
    const otherId = Number((req.body || {}).userId);
    if (!Number.isInteger(otherId) || otherId === Number(req.user.id)) return fail(res, 400, 'bad_user');
    const other = await userById(otherId);
    if (!other) return fail(res, 404, 'user_not_found');
    if (await blockedEitherWay(req.user.id, otherId)) return fail(res, 403, 'blocked');
    const slug = L.dmSlug(req.user.id, otherId);
    let r = await q('select * from wanasa.rooms where slug=$1', [slug]);
    let room = r.rows[0];
    if (!room) {
      r = await q("insert into wanasa.rooms (name, slug, is_dm, created_by) values ('dm',$1,true,$2) on conflict (slug) do update set slug=excluded.slug returning *", [slug, req.user.id]);
      room = r.rows[0];
      await q('insert into wanasa.room_members (room_id, user_id) values ($1,$2),($1,$3) on conflict do nothing', [room.id, req.user.id, otherId]);
    }
    res.json({ room: { id: Number(room.id), name: other.pseudo, isDm: true, other: L.publicUser(other, presence) } });
  }));

  app.get('/api/rooms/:id/messages', auth, wrap(async (req, res) => {
    const acc = await roomAccess(req.user, Number(req.params.id));
    if (!acc.room) return fail(res, 404, 'room_not_found');
    if (!acc.canRead) return fail(res, 403, 'forbidden');
    const { limit, before } = L.parsePage(req.query);
    const r = await q(
      `select m.*, u.pseudo, u.avatar_id, u.role, ${MEDIA_COLS} from wanasa.messages m
       left join wanasa.users u on u.id=m.user_id
       left join wanasa.media md on md.id=m.media_id
       where m.room_id=$1 and ($2::bigint is null or m.id < $2)
         and (m.user_id is null or m.user_id not in (select blocked_id from wanasa.blocks where blocker_id=$3))
       order by m.id desc limit $4`,
      [acc.room.id, before, req.user.id, limit + 1]
    );
    const rows = r.rows.slice(0, limit).reverse();
    res.json({ messages: rows.map(shapeMsg), hasMore: r.rows.length > limit, canPost: acc.ok, reason: acc.ok ? null : acc.error });
  }));

  app.post('/api/rooms/:id/read', auth, wrap(async (req, res) => {
    await markRead(req.user, Number(req.params.id), Number((req.body || {}).lastId) || null);
    res.json({ ok: true });
  }));

  async function markRead(user, roomId, lastId) {
    const acc = await roomAccess(user, roomId);
    if (!acc.room || !acc.canRead) return;
    const max = lastId || Number((await q('select coalesce(max(id),0) m from wanasa.messages where room_id=$1', [roomId])).rows[0].m);
    await q(
      `insert into wanasa.room_members (room_id, user_id, last_read_id) values ($1,$2,$3)
       on conflict (room_id, user_id) do update set last_read_id=greatest(wanasa.room_members.last_read_id, excluded.last_read_id)`,
      [roomId, user.id, max]
    );
  }

  // ---------- users, blocks, reports ----------
  app.get('/api/users', auth, wrap(async (req, res) => {
    const term = L.cleanText(req.query.q || '').slice(0, 40);
    const r = await q(
      `select id, pseudo, avatar_id, role, last_seen from wanasa.users
       where id<>$1 and not banned and ($2='' or lower(pseudo) like '%'||lower($2)||'%')
       order by last_seen desc limit 30`,
      [req.user.id, term.replace(/[%_\\]/g, '')]
    );
    res.json({ users: r.rows.map((u) => L.publicUser(u, presence)) });
  }));

  app.get('/api/blocks', auth, wrap(async (req, res) => {
    const r = await q('select u.id, u.pseudo, u.avatar_id, u.role from wanasa.blocks b join wanasa.users u on u.id=b.blocked_id where b.blocker_id=$1', [req.user.id]);
    res.json({ users: r.rows.map((u) => L.publicUser(u)) });
  }));
  app.post('/api/blocks/:uid', auth, wrap(async (req, res) => {
    const target = Number(req.params.uid);
    if (!Number.isInteger(target) || target === Number(req.user.id)) return fail(res, 400, 'bad_user');
    await q('insert into wanasa.blocks (blocker_id, blocked_id) values ($1,$2) on conflict do nothing', [req.user.id, target]);
    res.json({ ok: true });
  }));
  app.delete('/api/blocks/:uid', auth, wrap(async (req, res) => {
    await q('delete from wanasa.blocks where blocker_id=$1 and blocked_id=$2', [req.user.id, Number(req.params.uid)]);
    res.json({ ok: true });
  }));

  app.post('/api/reports', auth, wrap(async (req, res) => {
    if (!reportLimiter.hit(String(req.user.id)).ok) return fail(res, 429, 'rate_limited');
    const { messageId, userId, reason } = req.body || {};
    let target = Number(userId) || null;
    let mid = Number(messageId) || null;
    if (mid) {
      const m = await q('select user_id from wanasa.messages where id=$1', [mid]);
      if (!m.rowCount) return fail(res, 404, 'message_not_found');
      target = Number(m.rows[0].user_id);
    }
    if (!target) return fail(res, 400, 'bad_target');
    await q('insert into wanasa.reports (reporter_id, target_user_id, message_id, reason) values ($1,$2,$3,$4)', [
      req.user.id, target, mid, L.cleanText(reason || '').slice(0, L.LIMITS.reasonMax),
    ]);
    res.json({ ok: true });
  }));

  // ---------- admin ----------
  app.get('/api/admin/reports', auth, adminOnly, wrap(async (req, res) => {
    const r = await q(
      `select rp.id, rp.reason, rp.created_at, rp.message_id, m.body as message_body, m.media_id,
              t.id as target_id, t.pseudo as target_pseudo, t.banned as target_banned, rr.pseudo as reporter_pseudo
       from wanasa.reports rp
       left join wanasa.messages m on m.id=rp.message_id
       left join wanasa.users t on t.id=rp.target_user_id
       left join wanasa.users rr on rr.id=rp.reporter_id
       where not rp.resolved order by rp.id desc limit 100`
    );
    res.json({ reports: r.rows });
  }));
  app.post('/api/admin/reports/:id/resolve', auth, adminOnly, wrap(async (req, res) => {
    await q('update wanasa.reports set resolved=true where id=$1', [req.params.id]);
    res.json({ ok: true });
  }));
  app.delete('/api/messages/:id', auth, wrap(async (req, res) => {
    const m = await q('select * from wanasa.messages where id=$1', [req.params.id]);
    const msg = m.rows[0];
    if (!msg) return fail(res, 404, 'message_not_found');
    if (req.user.role !== 'admin' && Number(msg.user_id) !== Number(req.user.id)) return fail(res, 403, 'forbidden');
    await q("update wanasa.messages set deleted=true, body='' where id=$1", [msg.id]);
    if (msg.media_id) await q('delete from wanasa.media where id=$1', [msg.media_id]);
    await emitToRoom(msg.room_id, 'msg:deleted', { id: Number(msg.id), roomId: Number(msg.room_id) });
    res.json({ ok: true });
  }));
  app.post('/api/admin/users/:id/ban', auth, adminOnly, wrap(async (req, res) => {
    const target = Number(req.params.id);
    if (target === Number(req.user.id)) return fail(res, 400, 'bad_user');
    const banned = (req.body || {}).banned !== false;
    const r = await q("update wanasa.users set banned=$2 where id=$1 and role<>'admin' returning id", [target, banned]);
    if (!r.rowCount) return fail(res, 404, 'user_not_found');
    if (banned) io.in(`u:${target}`).disconnectSockets(true);
    res.json({ ok: true, banned });
  }));

  // ---------- Watine : jeux, moments, cadeaux, Salon Direct ----------
  const watine = attachWatine({ app, io, q, auth, wrap, fail, L, presence, pool, push });
  const calls = attachCalls({ io, q, push, roomAccess, emitToRoom, shapeMsg, pub: (u) => L.publicUser(u, presence), log, opts: callOpts });

  // ---------- Watine — Détecteur de mensonge (page autonome) ----------
  // Le détecteur n'existe que dans le Live (bouton 🔍) : l'ancienne page autonome renvoie vers l'accueil.
  app.get(['/detecteur', '/detecteur.html', '/mensonge', '/detecteur-de-mensonge'], (req, res) => res.redirect(302, '/'));

  // ---------- static ----------
  app.use(express.static(publicDir, {
    extensions: ['html'],
    setHeaders(res, p) {
      if (p.endsWith('sw.js') || p.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
      else if (/\.(?:js|css|webmanifest)$/i.test(p)) res.setHeader('Cache-Control', 'public, max-age=120, stale-while-revalidate=604800');
      else if (/\.(?:png|svg|ico|jpe?g|webp|woff2?)$/i.test(p)) res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
      if (p.endsWith('.webmanifest')) res.setHeader('Content-Type', 'application/manifest+json');
    },
  }));
  app.use('/api', (req, res) => fail(res, 404, 'not_found'));
  app.use((req, res) => res.status(404).sendFile(path.join(publicDir, 'index.html')));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.type === 'entity.too.large') return fail(res, 413, 'too_large');
    if (err.type === 'entity.parse.failed') return fail(res, 400, 'bad_json');
    log.error('[http]', err.message);
    fail(res, 500, 'server_error');
  });

  // ---------- realtime ----------
  async function emitToRoom(roomId, ev, payload) {
    const r = await q('select is_dm from wanasa.rooms where id=$1', [roomId]);
    if (!r.rowCount) return;
    if (!r.rows[0].is_dm) return io.to(`r:${roomId}`).emit(ev, payload);
    const m = await q('select user_id from wanasa.room_members where room_id=$1', [roomId]);
    io.to(m.rows.map((x) => `u:${x.user_id}`)).emit(ev, payload);
  }

  io.use(async (socket, next) => {
    const u = await userFromToken(socket.handshake.auth && socket.handshake.auth.token).catch(() => null);
    if (!u) return next(new Error('unauthorized'));
    if (u.banned) return next(new Error('banned'));
    socket.data.uid = Number(u.id);
    next();
  });

  io.on('connection', (socket) => {
    const uid = socket.data.uid;
    socket.join(`u:${uid}`);
    // Ne jamais bloquer l'enregistrement des écouteurs (call:pending, call:signal, msg:send...) sur une requête SQL.
    q('select id from wanasa.rooms where not is_dm')
      .then((rooms) => { if (socket.connected) rooms.rows.forEach((r) => socket.join(`r:${r.id}`)); })
      .catch(() => {});
    if (presence.connect(uid)) io.emit('presence', { userId: uid, online: true });
    socket.emit('presence:list', presence.list());
    q('update wanasa.users set last_seen=now() where id=$1', [uid]).catch(() => {});

    const guard = (fn) => async (data, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      try {
        const u = await userById(uid);
        if (!u || u.banned) {
          reply({ error: 'banned' });
          return socket.disconnect(true);
        }
        await fn(u, data || {}, reply);
      } catch (e) {
        log.error('[ws]', e.message);
        reply({ error: 'server_error' });
      }
    };

    socket.on('msg:send', guard(async (u, data, reply) => {
      const a = msgLimiter.hit(String(uid));
      const b = a.ok ? msgMinuteLimiter.hit(String(uid)) : a;
      if (!a.ok || !b.ok) return reply({ error: 'rate_limited' });
      let mediaId = null; let media = null;
      if (data.mediaId) {
        const m = await q('select id, mime, size, name, kind, duration_ms from wanasa.media where id=$1 and user_id=$2', [String(data.mediaId), uid]).catch(() => ({ rowCount: 0 }));
        if (!m.rowCount) return reply({ error: 'media_not_found' });
        mediaId = String(data.mediaId);
        media = m.rows[0];
      }
      const v = L.validateMessage(data.body, !!mediaId);
      if (!v.ok) return reply({ error: v.error });
      const acc = await roomAccess(u, Number(data.roomId));
      if (!acc.ok) return reply({ error: acc.error });
      const r = await q('insert into wanasa.messages (room_id, user_id, body, media_id) values ($1,$2,$3,$4) returning *', [acc.room.id, uid, v.value, mediaId]);
      const msg = shapeMsg({ ...r.rows[0], pseudo: u.pseudo, avatar_id: u.avatar_id, role: u.role,
        ...(media ? { media_mime: media.mime, media_size: media.size, media_name: media.name, media_kind: media.kind, media_dur: media.duration_ms } : {}) });
      await markRead(u, acc.room.id, msg.id);
      await emitToRoom(acc.room.id, 'msg:new', { ...msg, clientId: data.clientId ? String(data.clientId).slice(0, 40) : undefined });
      await watine.earn(uid, 'comment', 3).catch(() => null);
      reply({ ok: true, message: msg });
      push.notifyMessage({ id: uid, pseudo: u.pseudo }, acc.room.id, msg); // en arrière-plan
    }));

    socket.on('typing', guard(async (u, data) => {
      const roomId = Number(data.roomId);
      const acc = await roomAccess(u, roomId);
      if (!acc.ok) return;
      const payload = { roomId, userId: uid, pseudo: u.pseudo, typing: !!data.typing };
      if (!acc.room.is_dm) socket.to(`r:${roomId}`).emit('typing', payload);
      else if (acc.other) io.to(`u:${acc.other}`).emit('typing', payload);
    }));

    socket.on('room:read', guard(async (u, data) => {
      await markRead(u, Number(data.roomId), Number(data.lastId) || null);
    }));

    watine.onSocket(socket, uid, guard);
    calls.onSocket(socket, uid, guard);

    socket.on('disconnect', () => {
      if (presence.disconnect(uid)) {
        io.emit('presence', { userId: uid, online: false });
        q('update wanasa.users set last_seen=now() where id=$1', [uid]).catch(() => {});
      }
    });
  });

  return { app, server, io, presence, watine, push, calls };
}

module.exports = { createApp };
