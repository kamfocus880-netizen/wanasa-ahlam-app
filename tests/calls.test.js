import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import http from 'node:http';
import express from 'express';
import jwt from 'jsonwebtoken';
import { Server } from 'socket.io';
import { io as ioc } from 'socket.io-client';
import CL from '../src/call-logic.js';
import callsMod from '../src/calls.js';
import PUSH from '../src/push.js';
import appMod from '../src/app.js';

const read = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');

describe('Appels — règles pures (src/call-logic.js)', () => {
  it('durées, statut final, journal FR / AR', () => {
    expect(CL.fmtDur(0)).toBe('0:00'); expect(CL.fmtDur(192000)).toBe('3:12'); expect(CL.fmtDur(3723000)).toBe('1:02:03');
    expect(CL.endStatus(true, 'hangup')).toBe('done'); expect(CL.endStatus(false, 'declined')).toBe('declined');
    expect(CL.endStatus(false, 'busy')).toBe('busy'); expect(CL.endStatus(false, 'no_answer')).toBe('missed'); expect(CL.endStatus(false, 'cancelled')).toBe('missed');
    expect(CL.callLogText({ video: false, status: 'missed' })).toBe('📞 Appel vocal manqué');
    expect(CL.callLogText({ video: true, status: 'done', durationMs: 192000 })).toBe('🎥 Appel vidéo · 3:12');
    expect(CL.callLogText({ video: true, group: true, status: 'done', durationMs: 5000 })).toBe('🎥 Appel vidéo de groupe · 0:05');
    expect(CL.callLogText({ video: false, status: 'declined' })).toBe('📞 Appel vocal refusé');
    expect(CL.callLogText({ video: false, status: 'missed' }, 'ar')).toBe('📞 مكالمة صوتية فائتة');
    expect(CL.CALL_RING_MS).toBe(45000);
  });
  it('notifications d’appel : titre, tag, url, type', () => {
    const c = { id: 'C1', roomId: 7, video: true, group: false };
    expect(CL.callPayload({ pseudo: 'abdoulaye' }, c)).toEqual({ title: '🎥 Appel vidéo de abdoulaye', body: 'Touchez pour répondre', url: '/?call=C1&room=7', tag: 'watine-call-C1', kind: 'call' });
    expect(CL.callPayload({ pseudo: 'x' }, { ...c, video: false }).title).toBe('📞 Appel vocal de x');
    expect(CL.missedPayload({ pseudo: 'x' }, { ...c, video: false })).toMatchObject({ title: '📞 Appel vocal manqué', tag: 'watine-call-C1', kind: 'call-missed', url: '/?room=7' });
    const f = PUSH.formatPayload(CL.callPayload({ pseudo: 'a' }, c)); expect(f.kind).toBe('call'); expect(f.url).toBe('/?call=C1&room=7');
  });
  it('serveurs ICE : STUN par défaut, TURN seulement s’il est complet', () => {
    expect(CL.iceServersFromEnv({})).toEqual([{ urls: CL.STUN }]);
    expect(CL.iceServersFromEnv({ TURN_URLS: 'turn:t.example:3478' })).toHaveLength(1);
    const t = CL.iceServersFromEnv({ TURN_URLS: 'turn:t.example:3478, turns:t.example:5349, http://bad', TURN_USERNAME: 'u', TURN_CREDENTIAL: 'p' });
    expect(t[1]).toEqual({ urls: ['turn:t.example:3478', 'turns:t.example:5349'], username: 'u', credential: 'p' });
  });
});

describe('Appels — signalisation Socket.IO (1:1, groupe, sonnerie, journal, push)', () => {
  let server, base, io;
  const users = { 1: { id: 1, pseudo: 'le watine', role: 'user' }, 2: { id: 2, pseudo: 'abdoulaye', role: 'user' }, 3: { id: 3, pseudo: 'albadawiya', role: 'user' } };
  const logs = []; const emitted = []; const pushes = [];
  const q = async (sql, p = []) => {
    if (/insert into wanasa\.messages/.test(sql)) { const row = { id: logs.length + 1, room_id: p[0], user_id: p[1], body: p[2], call: JSON.parse(p[3]), deleted: false, created_at: new Date().toISOString() }; logs.push(row); return { rows: [row], rowCount: 1 }; }
    if (/select id from wanasa\.users where id<>\$1/.test(sql)) return { rows: Object.values(users).filter((u) => u.id !== p[0]).map((u) => ({ id: u.id })) };
    if (/from wanasa\.users where id = any/.test(sql)) return { rows: p[0].map((x) => users[x]).filter(Boolean) };
    return { rows: [], rowCount: 0 };
  };
  const rooms = { 10: { id: 10, is_dm: true, members: [1, 2] }, 11: { id: 11, is_dm: true, members: [1, 3] }, 1: { id: 1, is_dm: false } };
  const roomAccess = async (u, id) => {
    const r = rooms[id]; if (!r) return { room: null, ok: false, error: 'room_not_found' };
    if (r.is_dm && !r.members.includes(u.id)) return { room: r, ok: false, error: 'forbidden' };
    return { room: r, ok: true, other: r.is_dm ? r.members.find((x) => x !== u.id) : null };
  };
  const push = { notifyUsers: (ids, payload) => { pushes.push({ ids, payload }); return Promise.resolve(); } };
  beforeAll(async () => {
    const app = express(); server = http.createServer(app); io = new Server(server);
    const calls = callsMod.attachCalls({ io, q, push, roomAccess, emitToRoom: async (roomId, ev, payload) => { emitted.push({ roomId, ev, payload }); }, shapeMsg: (row) => ({ id: row.id, roomId: row.room_id, body: row.body, call: row.call, user: { id: row.user_id, pseudo: row.pseudo } }), pub: (u) => ({ id: u.id, pseudo: u.pseudo }), log: { warn() {} }, opts: { ringMs: 400, graceMs: 250 } });
    io.use((s, next) => { const u = users[s.handshake.auth.token]; if (!u) return next(new Error('unauthorized')); s.data.u = u; next(); });
    io.on('connection', (s) => {
      s.join('u:' + s.data.u.id);
      const guard = (fn) => async (data, ack) => { const reply = typeof ack === 'function' ? ack : () => {}; try { await fn(s.data.u, data || {}, reply); } catch (e) { reply({ error: 'server_error', m: e.message }); } };
      calls.onSocket(s, s.data.u.id, guard);
    });
    await new Promise((r) => server.listen(0, r));
    base = 'http://127.0.0.1:' + server.address().port;
  });
  afterAll(() => { io && io.close(); server && server.close(); });
  const sock = (tok) => new Promise((res, rej) => { const s = ioc(base, { auth: { token: tok }, transports: ['websocket'], forceNew: true }); s.on('connect', () => res(s)); s.on('connect_error', rej); });
  const emit = (s, ev, data) => new Promise((res) => s.emit(ev, data, res));
  const next = (s, ev, pred = () => true, ms = 3000) => new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('timeout ' + ev)), ms); const h = (m) => { if (pred(m)) { clearTimeout(t); s.off(ev, h); res(m); } }; s.on(ev, h); });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  it('1:1 vocal : sonnerie + push, réponse, relais WebRTC, micro, raccrocher → journal « Appel vocal · durée »', async () => {
    const a = await sock('1'); const b = await sock('2');
    const inc = next(b, 'call:incoming');
    const st = await emit(a, 'call:start', { roomId: 10, video: false });
    expect(st.ok).toBe(true);
    const call = await inc;
    expect(call).toMatchObject({ id: st.call.id, roomId: 10, video: false, group: false, from: { pseudo: 'le watine' } });
    expect(call.parts.find((p) => p.uid === 2).state).toBe('ringing');
    expect(pushes.at(-1)).toMatchObject({ ids: [2], payload: { kind: 'call', title: '📞 Appel vocal de le watine', tag: 'watine-call-' + call.id } });
    expect((await emit(b, 'call:pending', {})).calls.map((c) => c.id)).toEqual([call.id]);
    const joined = next(a, 'call:joined');
    const acc = await emit(b, 'call:accept', { id: call.id });
    expect(acc.ok).toBe(true);
    expect(acc.peers).toEqual([expect.objectContaining({ uid: 1, sid: a.id })]);
    expect((await joined)).toMatchObject({ uid: 2, sid: b.id });
    const sig = next(a, 'call:signal');
    b.emit('call:signal', { id: call.id, to: a.id, data: { description: { type: 'offer', sdp: 'x' } } });
    expect(await sig).toMatchObject({ from: b.id, uid: 2, data: { description: { type: 'offer' } } });
    const med = next(a, 'call:media');
    b.emit('call:media', { id: call.id, mic: false, cam: false });
    expect(await med).toMatchObject({ uid: 2, mic: false, cam: false });
    // un intrus ne peut pas relayer
    const c3 = await sock('3'); let leaked = false; a.on('call:signal', (m) => { if (m.from === c3.id) leaked = true; });
    c3.emit('call:signal', { id: call.id, to: a.id, data: { x: 1 } }); await wait(80); expect(leaked).toBe(false);
    const endA = next(a, 'call:ended');
    await emit(b, 'call:leave', { id: call.id });
    expect((await endA).status).toBe('done');
    await wait(30);
    const log = logs.at(-1);
    expect(log).toMatchObject({ room_id: 10, user_id: 1, call: { video: false, status: 'done', group: false } });
    expect(log.body).toMatch(/^📞 Appel vocal · 0:0\d$/);
    expect(emitted.at(-1)).toMatchObject({ roomId: 10, ev: 'msg:new', payload: { call: { status: 'done' } } });
    a.close(); b.close(); c3.close();
  });

  it('pas de réponse en 45 s (ici 0,4 s) → « Appel vidéo manqué » + push manqué ; refus → « refusé » ; annulation → manqué', async () => {
    const a = await sock('1'); const b = await sock('2');
    const st = await emit(a, 'call:start', { roomId: 10, video: true });
    const ringEnd = next(b, 'call:ring-end'); const ended = next(a, 'call:ended');
    expect((await ended)).toMatchObject({ status: 'missed', reason: 'no_answer' });
    expect((await ringEnd).reason).toMatch(/timeout|ended/);
    await wait(30);
    expect(logs.at(-1).body).toBe('🎥 Appel vidéo manqué');
    expect(pushes.some((p) => p.payload.kind === 'call-missed' && p.payload.tag === 'watine-call-' + st.call.id)).toBe(true);

    const st2 = await emit(a, 'call:start', { roomId: 10, video: false });
    const e2 = next(a, 'call:ended');
    await emit(b, 'call:decline', { id: st2.call.id });
    expect((await e2).status).toBe('declined');
    await wait(30); expect(logs.at(-1).body).toBe('📞 Appel vocal refusé');

    const st3 = await emit(a, 'call:start', { roomId: 10, video: false });
    const r3 = next(b, 'call:ring-end');
    await emit(a, 'call:leave', { id: st3.call.id });
    expect((await r3).reason).toBe('ended');
    await wait(30); expect(logs.at(-1).call.status).toBe('missed'); expect(logs.at(-1).call.reason).toBe('cancelled');
    a.close(); b.close();
  });

  it('occupé : on ne peut pas appeler quelqu’un déjà en appel ; salon interdit refusé', async () => {
    const a = await sock('1'); const b = await sock('2'); const c = await sock('3');
    const st = await emit(a, 'call:start', { roomId: 10, video: false });
    await emit(b, 'call:accept', { id: st.call.id });
    expect((await emit(c, 'call:start', { roomId: 11, video: false })).error).toBe('busy');
    expect((await emit(c, 'call:start', { roomId: 10, video: false })).error).toBe('forbidden');
    expect((await emit(a, 'call:start', { roomId: 11 })).error).toBe('in_call');
    const e = next(b, 'call:ended'); await emit(a, 'call:leave', { id: st.call.id }); await e;
    a.close(); b.close(); c.close();
  });

  it('groupe : tout le monde sonne, un refuse, on le rajoute, maillage (pairs), départs → fin', async () => {
    const a = await sock('1'); const b = await sock('2'); const c = await sock('3');
    const ib = next(b, 'call:incoming'); const ic = next(c, 'call:incoming');
    const st = await emit(a, 'call:start', { roomId: 1, video: true });
    expect(st.call.group).toBe(true);
    await ib; await ic;
    expect(pushes.slice(-2).map((p) => p.ids[0]).sort()).toEqual([2, 3]);
    await emit(b, 'call:accept', { id: st.call.id, video: true });
    const dec = next(a, 'call:declined');
    await emit(c, 'call:decline', { id: st.call.id });
    expect((await dec).uid).toBe(3);
    // l'appel continue (A + B), on rajoute C
    const ic2 = next(c, 'call:incoming');
    const inv = await emit(a, 'call:invite', { id: st.call.id, uids: [3, 2] });
    expect(inv.invited).toEqual([3]);
    await ic2;
    const acc = await emit(c, 'call:accept', { id: st.call.id, video: false });
    expect(acc.peers.map((p) => p.uid).sort()).toEqual([1, 2]);
    expect(acc.peers.find((p) => p.uid === 2).cam).toBe(true);
    const leftA = next(a, 'call:left'); await emit(c, 'call:leave', { id: st.call.id }); expect((await leftA).uid).toBe(3);
    const endB = next(b, 'call:ended'); await emit(a, 'call:leave', { id: st.call.id });
    expect((await endB).status).toBe('done');
    await wait(30);
    expect(logs.at(-1)).toMatchObject({ room_id: 1, call: { group: true, video: true, status: 'done' } });
    expect(logs.at(-1).call.parts.sort()).toEqual([1, 2, 3]);
    a.close(); b.close(); c.close();
  });

  it('coupure réseau : reprise avec un nouveau socket dans le délai de grâce, sinon raccroché', async () => {
    const a = await sock('1'); const b = await sock('2');
    const st = await emit(a, 'call:start', { roomId: 10, video: false });
    await emit(b, 'call:accept', { id: st.call.id });
    const oldSid = b.id;
    b.close();
    const b2 = await sock('2');
    const resid = next(a, 'call:resid');
    const rj = await emit(b2, 'call:rejoin', { id: st.call.id });
    expect(rj.ok).toBe(true); expect(rj.old).toBe(oldSid);
    expect((await resid)).toMatchObject({ from: oldSid, to: b2.id });
    await wait(350);
    expect((await emit(b2, 'call:rejoin', { id: st.call.id })).ok).toBe(true); // toujours en appel
    const end = next(a, 'call:ended');
    b2.close();
    expect((await end).status).toBe('done');
    a.close();
  });
});

describe('Notifications persistantes : préférence serveur, renouvellement par le service worker', () => {
  let srv, base; const subs = new Map(); const prefs = {}; const secret = 'test-secret-only-for-vitest-0123456789abcdef'; const tok = jwt.sign({ uid: 2 }, secret);
  const KEYS = { p256dh: 'B' + 'x'.repeat(86), auth: 'a'.repeat(22) };
  const q = async (sql, p = []) => {
    if (/insert into wanasa\.push_subscriptions/.test(sql)) { subs.set(p[1], { user_id: p[0], endpoint: p[1] }); return { rows: [], rowCount: 1 }; }
    if (/select user_id from wanasa\.push_subscriptions where endpoint=\$1/.test(sql)) { const s = subs.get(p[0]); return { rows: s ? [{ user_id: s.user_id }] : [] }; }
    if (/delete from wanasa\.push_subscriptions where user_id=\$1 and endpoint=\$2/.test(sql)) { const ok = subs.delete(p[1]); return { rows: [], rowCount: ok ? 1 : 0 }; }
    if (/delete from wanasa\.push_subscriptions where endpoint=\$1/.test(sql)) { subs.delete(p[0]); return { rows: [], rowCount: 1 }; }
    if (/update wanasa\.users set push_enabled=(true|false)/.test(sql)) { prefs[p[0]] = /=true/.test(sql); return { rows: [], rowCount: 1 }; }
    if (/count\(\*\)::int as n from wanasa\.push_subscriptions/.test(sql)) return { rows: [{ n: [...subs.values()].filter((s) => s.user_id === p[0]).length }] };
    if (/from wanasa\.users where id=\$1/.test(sql)) return { rows: [{ id: Number(p[0]), pseudo: 'u' + p[0], role: 'user', banned: false, push_enabled: prefs[p[0]] === undefined ? null : prefs[p[0]] }], rowCount: 1 };
    return { rows: [], rowCount: 0 };
  };
  beforeAll(async () => {
    const pool = { query: q, connect: async () => ({ query: q, release() {} }) };
    const push = PUSH.createPush({ q, env: { VAPID_PUBLIC_KEY: 'BPublicKeyForTestsOnly_0123456789', VAPID_PRIVATE_KEY: 'x', VAPID_SUBJECT: 'mailto:t@watine.app' }, webpush: { setVapidDetails() {}, async sendNotification() { return {}; } }, log: { warn() {} } });
    srv = appMod.createApp({ pool, jwtSecret: secret, push, env: { TURN_URLS: 'turn:t.example:3478', TURN_USERNAME: 'u', TURN_CREDENTIAL: 'p' }, log: { info() {}, warn() {}, error() {} } }).server;
    await new Promise((r) => srv.listen(0, r)); base = 'http://127.0.0.1:' + srv.address().port;
  });
  afterAll(() => srv && srv.close());
  const call = (method, path, body, auth = true) => fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: 'Bearer ' + tok } : {}) }, body: body ? JSON.stringify(body) : undefined });
  it('subscribe mémorise « activées », unsubscribe simple ne change pas la préférence, disable:true la coupe', async () => {
    expect((await (await call('GET', '/api/push/status')).json())).toMatchObject({ enabled: null, devices: 0, available: true });
    await call('POST', '/api/push/subscribe', { endpoint: 'https://fcm.googleapis.com/fcm/send/d1', keys: KEYS });
    expect((await (await call('GET', '/api/push/status')).json())).toMatchObject({ enabled: true, devices: 1 });
    await call('POST', '/api/push/unsubscribe', { endpoint: 'https://fcm.googleapis.com/fcm/send/zz' });
    expect(prefs[2]).toBe(true);
    await call('POST', '/api/push/unsubscribe', { endpoint: 'https://fcm.googleapis.com/fcm/send/d1', disable: true });
    expect((await (await call('GET', '/api/push/status')).json())).toMatchObject({ enabled: false, devices: 0 });
  });
  it('resubscribe (pushsubscriptionchange) remplace l’ancien endpoint pour le même utilisateur, sans jeton', async () => {
    await call('POST', '/api/push/subscribe', { endpoint: 'https://fcm.googleapis.com/fcm/send/old', keys: KEYS });
    const r = await call('POST', '/api/push/resubscribe', { oldEndpoint: 'https://fcm.googleapis.com/fcm/send/old', subscription: { endpoint: 'https://fcm.googleapis.com/fcm/send/new', keys: KEYS } }, false);
    expect(r.status).toBe(200);
    expect(subs.has('https://fcm.googleapis.com/fcm/send/old')).toBe(false);
    expect(subs.get('https://fcm.googleapis.com/fcm/send/new')).toMatchObject({ user_id: 2 });
    expect((await call('POST', '/api/push/resubscribe', { oldEndpoint: 'https://fcm.googleapis.com/fcm/send/unknown', subscription: { endpoint: 'https://fcm.googleapis.com/fcm/send/x', keys: KEYS } }, false)).status).toBe(404);
  });
  it('/api/ice : STUN + TURN configuré, authentifié', async () => {
    expect((await call('GET', '/api/ice', null, false)).status).toBe(401);
    const j = await (await call('GET', '/api/ice')).json();
    expect(j.iceServers[0].urls).toContain('stun:stun.l.google.com:19302');
    expect(j.iceServers[1]).toMatchObject({ urls: ['turn:t.example:3478'], username: 'u' });
    expect(j.ringMs).toBe(45000);
  });
});

describe('Interface appels + notifications (fichiers front)', () => {
  const html = read('public/index.html'); const sw = read('public/sw.js'); const js = read('public/calls.js'); const pc = read('public/push-client.js'); const cm = read('public/chat-media.js'); const app = read('public/app.js'); const css = read('public/style.css');
  it('boutons d’appel dans l’en-tête, script chargé et précaché (SW v18)', () => {
    expect(html).toContain('id="callVoiceBtn"'); expect(html).toContain('id="callVideoBtn"'); expect(html).toContain('src="/boot-loader.js"'); expect(read('public/boot-loader.js')).toContain('/calls.js');
    expect(sw).toContain("const CACHE = 'watine-v23'"); expect(sw).toContain("'/calls.js'");
  });
  it('toutes les commandes d’appel présentes', () => {
    for (const s of ['function toggleMic', 'function toggleCam', 'async function flip', 'async function toggleSpeaker', 'function minimize', 'function openAdd', 'function hangup', 'function accept', 'function decline', "Snd.start('ring')", "Snd.start('back')", 'call:rejoin', 'onnegotiationneeded', 'replaceTrack', 'restartIce', 'logNode']) expect(js).toContain(s);
    for (const s of ['.call-ui {', '.cbtn.end', '.cbtn.accept', '.call-bubble {', '.call-grid', '.call-log {', 'backdrop-filter']) expect(css).toContain(s);
    expect(app).toContain('window.WatineCalls.logNode(m, mine)');
  });
  it('vocaux sans bouton télécharger (les autres médias le gardent)', () => {
    expect(cm).not.toContain("downloadBtn(a, 'dl-voice')");
    expect(cm).toContain("downloadBtn(a, 'dl-video')"); expect(cm).toContain("downloadBtn(a, 'dl-photo')");
  });
  it('push : appels persistants avec vibration, son, renotify ; renouvellement automatique ; jamais désabonné hors action explicite', () => {
    for (const s of ["requireInteraction: kind === 'call'", 'renotify: true', 'silent: false', "addEventListener('pushsubscriptionchange'", '/api/push/resubscribe']) expect(sw).toContain(s);
    expect(pc).toContain('disable: true'); expect(pc).toContain('async function resync'); expect(pc).toContain("localStorage.setItem('wa_push_on', '1')"); expect(pc).toContain('id === \'pushToggle\'' ? '' : "$('#pushToggle')");
    expect(pc).not.toMatch(/watine:logout[^\n]*unsubscribe/);
    expect((pc.match(/sub\.unsubscribe\(\)/g) || []).length).toBe(2); // remplacement de clé VAPID + désactivation explicite
    expect(html).toContain('id="pushToggle"'); expect(html).toContain('id="soundToggle"');
  });
});
