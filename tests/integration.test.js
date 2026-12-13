// Full server test against a real Postgres. Runs only when TEST_DATABASE_URL is set
// (a throwaway local database where role owns schema "wanasa"). Tables are emptied first!
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { io as ioc } from 'socket.io-client';
import db from '../src/db.js';
import appMod from '../src/app.js';

const url = process.env.TEST_DATABASE_URL;
const d = url ? describe : describe.skip;

d('server (integration)', () => {
  let pool, server, base;
  const tok = {};
  const call = async (method, path, body, who) => {
    const r = await fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(who ? { Authorization: 'Bearer ' + tok[who] } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const sock = (who) => new Promise((res, rej) => {
    const s = ioc(base, { auth: { token: tok[who] }, transports: ['websocket'], forceNew: true });
    s.on('connect', () => res(s));
    s.on('connect_error', rej);
  });
  const emit = (s, ev, data) => new Promise((res) => s.emit(ev, data, res));

  beforeAll(async () => {
    pool = new Pool({ connectionString: url });
    await db.migrate(pool);
    await pool.query('truncate wanasa.gifts, wanasa.moment_comments, wanasa.moment_likes, wanasa.moments, wanasa.reports, wanasa.blocks, wanasa.messages, wanasa.room_members, wanasa.rooms, wanasa.users, wanasa.media restart identity cascade');
    await db.migrate(pool); // re-creates the default « Général » room
    const a = appMod.createApp({ pool, jwtSecret: 'x'.repeat(40), maxUsers: 100, rate: { msg: { max: 6, windowMs: 1500 }, auth: { max: 1000, windowMs: 60000 } }, log: { info() {}, warn() {}, error() {} } });
    server = a.server;
    await new Promise((r) => server.listen(0, r));
    base = `http://127.0.0.1:${server.address().port}`;
  });
  afterAll(async () => {
    server && server.close();
    pool && (await pool.end());
  });

  it('health', async () => {
    const r = await call('GET', '/healthz');
    expect(r.body.ok).toBe(true);
  });

  it('signup: first user is admin, then users; duplicates refused', async () => {
    let r = await call('POST', '/api/signup', { email: 'first@test.dev', password: 'password-a', pseudo: 'Premier' });
    expect(r.body.user.role).toBe('admin');
    tok.a = r.body.token;
    r = await call('POST', '/api/signup', { email: 'b@test.dev', password: 'password-b', pseudo: 'Bachir' });
    expect(r.body.user.role).toBe('user');
    tok.b = r.body.token;
    r = await call('POST', '/api/signup', { email: 'B@test.dev', password: 'password-x', pseudo: 'Autre' });
    expect(r.status).toBe(409);
    r = await call('POST', '/api/signup', { email: 'dup@test.dev', password: 'password-b', pseudo: 'Doublon' });
    expect(r.status).toBe(409);
    expect(r.body.error).toBe('password_taken');
    r = await call('POST', '/api/signup', { email: 'c@test.dev', password: 'password-y', pseudo: 'bachir' });
    expect(r.body.error).toBe('pseudo_taken');
    r = await call('POST', '/api/signup', { email: 'kamfocus880@gmail.com', password: 'k', pseudo: 'Abdoulaye' });
    expect(r.body.user.role).toBe('admin');
    tok.k = r.body.token;
  });

  it('login (mot de passe seul)', async () => {
    expect((await call('POST', '/api/login', { password: 'wrongpass' })).status).toBe(401);
    expect((await call('POST', '/api/login', {})).status).toBe(401);
    expect((await call('POST', '/api/login', { password: '' })).status).toBe(401);
    const ok = await call('POST', '/api/login', { password: 'password-b' });
    expect(ok.status).toBe(200);
    expect(ok.body.user.pseudo).toBe('Bachir');
    expect((await call('POST', '/api/login', { password: 'k' })).body.user.pseudo).toBe('Abdoulaye');
    expect((await call('GET', '/api/me')).status).toBe(401);
  });

  it('rooms, messages, pagination, unread, typing', async () => {
    const rooms = (await call('GET', '/api/rooms', null, 'a')).body.rooms;
    const gen = rooms.find((r) => r.name === 'Général');
    expect(gen).toBeTruthy();
    const sa = await sock('a');
    const sb = await sock('b');
    const typing = new Promise((res) => sb.on('typing', res));
    sa.emit('typing', { roomId: gen.id, typing: true });
    expect((await typing).pseudo).toBe('Premier');
    const got = new Promise((res) => sb.on('msg:new', res));
    const r = await emit(sa, 'msg:send', { roomId: gen.id, body: '<b>salam</b> 👋' });
    expect(r.ok).toBe(true);
    expect((await got).body).toBe('<b>salam</b> 👋');
    expect((await emit(sa, 'msg:send', { roomId: gen.id, body: 'x'.repeat(2001) })).error).toBe('message_long');
    const unread = (await call('GET', '/api/rooms', null, 'b')).body.rooms.find((x) => x.id === gen.id).unread;
    expect(unread).toBe(1);
    await call('POST', `/api/rooms/${gen.id}/read`, {}, 'b');
    expect((await call('GET', '/api/rooms', null, 'b')).body.rooms.find((x) => x.id === gen.id).unread).toBe(0);
    for (let i = 0; i < 4; i++) await emit(sa, 'msg:send', { roomId: gen.id, body: 'm' + i });
    // rate limit: 6 per 6 s
    const res = [];
    for (let i = 0; i < 3; i++) res.push(await emit(sa, 'msg:send', { roomId: gen.id, body: 'spam' + i }));
    expect(res.some((x) => x.error === 'rate_limited')).toBe(true);
    const p1 = (await call('GET', `/api/rooms/${gen.id}/messages?limit=3`, null, 'b')).body;
    expect(p1.messages.length).toBe(3);
    expect(p1.hasMore).toBe(true);
    const p2 = (await call('GET', `/api/rooms/${gen.id}/messages?limit=3&before=${p1.messages[0].id}`, null, 'b')).body;
    expect(p2.messages.length).toBe(2);
    expect(p2.messages.at(-1).id).toBeLessThan(p1.messages[0].id);
    await new Promise((r) => setTimeout(r, 1600));
    sa.close();
    sb.close();
  });

  it('create room', async () => {
    const r = await call('POST', '/api/rooms', { name: 'Musique' }, 'b');
    expect(r.body.room.name).toBe('Musique');
    expect((await call('POST', '/api/rooms', { name: 'musique' }, 'b')).status).toBe(409);
  });

  it('private messages are private; block stops them', async () => {
    const users = (await call('GET', '/api/users', null, 'a')).body.users;
    const b = users.find((u) => u.pseudo === 'Bachir');
    const dm = (await call('POST', '/api/dm', { userId: b.id }, 'a')).body.room;
    const again = (await call('POST', '/api/dm', { userId: (await call('GET', '/api/me', null, 'a')).body.user.id }, 'b')).body.room;
    expect(again.id).toBe(dm.id);
    const sa = await sock('a');
    const sk = await sock('k');
    let leaked = false;
    sk.on('msg:new', (m) => { if (m.roomId === dm.id) leaked = true; });
    expect((await emit(sa, 'msg:send', { roomId: dm.id, body: 'secret' })).ok).toBe(true);
    expect((await call('GET', `/api/rooms/${dm.id}/messages`, null, 'k')).status).toBe(403);
    expect((await emit(sk, 'msg:send', { roomId: dm.id, body: 'intrus' })).error).toBe('forbidden');
    await call('POST', `/api/blocks/${b.id}`, {}, 'a');
    expect((await emit(sa, 'msg:send', { roomId: dm.id, body: 'after block' })).error).toBe('blocked');
    await call('DELETE', `/api/blocks/${b.id}`, null, 'a');
    expect(leaked).toBe(false);
    sa.close();
    sk.close();
  });

  it('photos: only real images accepted', async () => {
    const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4f20000000049454e44ae426082', 'hex');
    let r = await fetch(base + '/api/media', { method: 'POST', headers: { Authorization: 'Bearer ' + tok.b, 'Content-Type': 'image/png' }, body: png });
    const m = await r.json();
    expect(m.id).toMatch(/[0-9a-f-]{36}/);
    r = await fetch(base + m.url);
    expect(r.headers.get('content-type')).toBe('image/png');
    r = await fetch(base + '/api/media', { method: 'POST', headers: { Authorization: 'Bearer ' + tok.b }, body: '<svg/>' });
    expect(r.status).toBe(400);
  });

  it('report, admin delete and ban', async () => {
    const rooms = (await call('GET', '/api/rooms', null, 'b')).body.rooms;
    const gen = rooms.find((r) => r.name === 'Général');
    const sb = await sock('b');
    const sent = await emit(sb, 'msg:send', { roomId: gen.id, body: 'message méchant' });
    sb.close();
    expect((await call('POST', '/api/reports', { messageId: sent.message.id, reason: 'insulte' }, 'a')).status).toBe(200);
    expect((await call('GET', '/api/admin/reports', null, 'b')).status).toBe(403);
    const reps = (await call('GET', '/api/admin/reports', null, 'k')).body.reports;
    expect(reps[0].message_body).toBe('message méchant');
    expect((await call('DELETE', `/api/messages/${sent.message.id}`, null, 'k')).status).toBe(200);
    const target = reps[0].target_id;
    expect((await call('POST', `/api/admin/users/${target}/ban`, {}, 'b')).status).toBe(403);
    expect((await call('POST', `/api/admin/users/${target}/ban`, {}, 'k')).status).toBe(200);
    expect((await call('GET', '/api/me', null, 'b')).status).toBe(403);
    expect((await call('POST', '/api/login', { password: 'password-b' })).status).toBe(403);
  });

  it('account deletion', async () => {
    expect((await call('DELETE', '/api/me', null, 'a')).status).toBe(200);
    expect((await call('GET', '/api/me', null, 'a')).status).toBe(401);
    const dms = await pool.query("select count(*)::int n from wanasa.rooms where is_dm");
    expect(dms.rows[0].n).toBe(0);
  });

  it('Watine : humeur, moments, cadeaux, roue, direct', async () => {
    for (const w of ['w1', 'w2']) {
      const r = await call('POST', '/api/signup', { email: w + '@watine.test', password: 'Secret123!' + w, pseudo: 'Joueur' + w });
      expect(r.status).toBe(200);
      tok[w] = r.body.token;
    }
    const ua = await call('GET', '/api/me', null, 'w1');
    expect(ua.body.user.coins).toBeGreaterThanOrEqual(500);
    const md = await call('POST', '/api/watine/mood', { mood: 'joy' }, 'w1');
    expect(md.status).toBe(200);
    const md2 = await call('POST', '/api/watine/mood', { mood: 'calm' }, 'w1');
    expect(md2.body.bonus).toBeNull();
    const mo = await call('POST', '/api/moments', { kind: 'text', body: 'Beau moment ✨' }, 'w1');
    expect(mo.status).toBe(200);
    const id = mo.body.moment.id;
    const lk = await call('POST', '/api/moments/' + id + '/like', null, 'w2');
    expect(lk.body).toMatchObject({ liked: true, likes: 1 });
    const cm = await call('POST', '/api/moments/' + id + '/comments', { body: 'Bravo' }, 'w2');
    expect(cm.status).toBe(200);
    const gf = await call('POST', '/api/moments/' + id + '/gift', { gift: 'rose' }, 'w2');
    expect(gf.status).toBe(200);
    const self = await call('POST', '/api/moments/' + id + '/gift', { gift: 'rose' }, 'w1');
    expect(self.body.error).toBe('self_gift');
    const feed = await call('GET', '/api/moments', null, 'w2');
    expect(feed.body.moments[0]).toMatchObject({ id, likes: 1, liked: true, comments: 1, gifts: 1 });
    const wh = await call('POST', '/api/watine/wheel', null, 'w1');
    expect(wh.status).toBe(200);
    expect(wh.body.cost).toBe(0);
    const rw = await call('POST', '/api/watine/reward', { game: 'quiz', score: 999 }, 'w1');
    expect(rw.body.reward.coins).toBe(40);
    const lb = await call('GET', '/api/watine/leaderboard', null, 'w1');
    expect(lb.body.users.length).toBeGreaterThan(0);
    const sa = await sock('w1'); const sb = await sock('w2');
    const st = await emit(sa, 'live:start', { title: 'Mon direct', stake: 50 });
    expect(st.ok).toBe(true);
    const gotViewer = new Promise((r) => sa.once('live:joined', r));
    const jn = await emit(sb, 'live:join', { id: st.live.id });
    expect(jn.ok).toBe(true);
    await gotViewer;
    const gift = await emit(sb, 'live:gift', { id: st.live.id, gift: 'heart' });
    expect(gift.ok).toBe(true);
    // « Tu mens → tu paies en retour »
    const before = (await call('GET', '/api/me', null, 'w2')).body.user.coins;
    const noDet = await emit(sa, 'live:lie_detected', { id: st.live.id });
    expect(noDet.error).toBe('detector_off');
    sa.emit('live:lie', { id: st.live.id, on: true, score: 80, state: 'ALERTE MENSONGE', alerts: 1 });
    const gotPayback = new Promise((r) => sb.once('live:payback', r));
    const pb = await emit(sa, 'live:lie_detected', { id: st.live.id });
    expect(pb.ok).toBe(true);
    expect(pb.total).toBe(50);
    expect((await gotPayback).shares).toEqual([expect.objectContaining({ coins: 50 })]);
    expect((await call('GET', '/api/me', null, 'w2')).body.user.coins).toBe(before + 50);
    const cd = await emit(sa, 'live:lie_detected', { id: st.live.id });
    expect(cd.error).toBe('cooldown');
    const ended = new Promise((r) => sb.once('live:ended', r));
    await emit(sa, 'live:end', { id: st.live.id });
    await ended;
    // solde nul : l'amende ne rend jamais le solde négatif
    const w2id = (await call('GET', '/api/me', null, 'w2')).body.user.id;
    await pool.query('update wanasa.users set coins=0 where id=$1', [w2id]);
    const st2 = await emit(sb, 'live:start', { title: 'Direct 2' });
    await emit(sa, 'live:join', { id: st2.live.id });
    sb.emit('live:lie', { id: st2.live.id, on: true, score: 90, state: 'ALERTE MENSONGE' });
    const pb2 = await emit(sb, 'live:lie_detected', { id: st2.live.id });
    expect(pb2.total).toBe(0);
    expect((await call('GET', '/api/me', null, 'w2')).body.user.coins).toBe(0);
    sa.close(); sb.close();
    const del = await call('DELETE', '/api/moments/' + id, null, 'w1');
    expect(del.status).toBe(200);
  }, 20000);

  it('plafond de 3 comptes : /api/signup fermé, /api/auth/status verrouillé', async () => {
    const strict = appMod.createApp({ pool, jwtSecret: 'x'.repeat(40), log: { info() {}, warn() {}, error() {} } }); // maxUsers = 3 par défaut
    const srv = strict.server;
    await new Promise((r) => srv.listen(0, r));
    const b = 'http://127.0.0.1:' + srv.address().port;
    try {
      const n = (await pool.query('select count(*)::int n from wanasa.users')).rows[0].n;
      expect(n).toBeGreaterThanOrEqual(3);
      const post = (path, body) => fetch(b + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const s = await post('/api/signup', { email: 'late@test.dev', password: 'zzz-late', pseudo: 'Tardif' });
      expect(s.status).toBe(403);
      expect((await s.json()).error).toBe('signup_disabled');
      const st = await (await fetch(b + '/api/auth/status')).json();
      expect(st).toEqual({ userCount: n, locked: true });
    } finally {
      srv.close();
    }
  });
});
