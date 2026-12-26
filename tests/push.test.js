import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import http from 'node:http';
import express from 'express';
import jwt from 'jsonwebtoken';
import { Server } from 'socket.io';
import { io as ioc } from 'socket.io-client';
import PUSH from '../src/push.js';
import L from '../src/logic.js';
import watineMod from '../src/watine.js';
import appMod from '../src/app.js';

const read = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const KEYS = { p256dh: 'B' + 'x'.repeat(86), auth: 'a'.repeat(22) };
const SUB = (n = 1) => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/abc' + n, keys: KEYS });
const ENV = { VAPID_PUBLIC_KEY: 'BPublicKeyForTestsOnly_0123456789', VAPID_PRIVATE_KEY: 'test-private-not-real', VAPID_SUBJECT: 'mailto:test@watine.app' };
function fakeWebPush(fail = {}) {
  const sent = [];
  return { sent, vapid: null, setVapidDetails(s, pub, priv) { this.vapid = { s, pub, priv }; },
    async sendNotification(sub, data, opts) { if (fail[sub.endpoint]) { const e = new Error('push'); e.statusCode = fail[sub.endpoint]; throw e; } sent.push({ endpoint: sub.endpoint, data: JSON.parse(data), opts }); return { statusCode: 201 }; } };
}
function fakeSubDb() {
  const subs = new Map(); const log = [];
  const q = async (sql, p = []) => {
    log.push(sql);
    if (/insert into wanasa\.push_subscriptions/.test(sql)) { subs.set(p[1], { user_id: p[0], endpoint: p[1], p256dh: p[2], auth: p[3], user_agent: p[4] }); return { rows: [], rowCount: 1 }; }
    if (/delete from wanasa\.push_subscriptions where user_id=\$1 and endpoint=\$2/.test(sql)) { const s = subs.get(p[1]); if (s && s.user_id === p[0]) { subs.delete(p[1]); return { rows: [], rowCount: 1 }; } return { rows: [], rowCount: 0 }; }
    if (/delete from wanasa\.push_subscriptions where endpoint=\$1/.test(sql)) { subs.delete(p[0]); return { rows: [], rowCount: 1 }; }
    if (/user_id = any/.test(sql)) return { rows: [...subs.values()].filter((s) => p[0].includes(s.user_id)) };
    if (/s\.user_id <> \$1/.test(sql)) return { rows: [...subs.values()].filter((s) => s.user_id !== p[0]) };
    if (/from wanasa\.room_members m/.test(sql)) return { rows: [{ user_id: 2 }, { user_id: 3 }].filter((x) => x.user_id !== p[1]) };
    if (/from wanasa\.users where id=\$1/.test(sql)) return { rows: [1, 2, 3].includes(Number(p[0])) ? [{ id: Number(p[0]), pseudo: 'u' + p[0], role: 'user', banned: false }] : [], rowCount: 1 };
    return { rows: [], rowCount: 0 };
  };
  return { subs, log, q };
}

describe('src/push.js — validation, charge utile, nettoyage, repli sans VAPID', () => {
  it('valide l’abonnement (endpoint https + clés base64url)', () => {
    expect(PUSH.validSubscription(SUB())).toMatchObject({ ok: true, value: { endpoint: SUB().endpoint, p256dh: KEYS.p256dh, auth: KEYS.auth } });
    for (const bad of [null, {}, { endpoint: 'http://x.test/a', keys: KEYS }, { endpoint: 'javascript:alert(1)', keys: KEYS }, { endpoint: SUB().endpoint, keys: { p256dh: 'x', auth: 'y' } }, { endpoint: SUB().endpoint }])
      expect(PUSH.validSubscription(bad).ok).toBe(false);
  });
  it('charges utiles : direct, message (texte / vocal / photo / vidéo / musique / document), nouvelle', () => {
    expect(PUSH.livePayload({ pseudo: 'abdoulaye' }, 'L1')).toEqual({ title: '🔴 Direct en cours · Watine', body: 'abdoulaye a lancé un direct — Rejoindre', icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', tag: 'watine-live-L1', url: '/?live=L1', kind: 'live' });
    const m = (msg) => PUSH.messagePayload({ pseudo: 'albadawiya' }, 7, msg);
    expect(m({ body: 'Salut la famille' })).toMatchObject({ title: 'albadawiya', body: 'Salut la famille', url: '/?room=7', tag: 'watine-msg-7', kind: 'message' });
    expect(m({ body: '', attachment: { kind: 'voice' } }).body).toBe('🎤 Message vocal');
    expect(m({ body: '', image: '/media/x', attachment: { kind: 'image' } }).body).toBe('📷 Photo');
    expect(m({ body: '', attachment: { kind: 'video' } }).body).toBe('🎬 Vidéo');
    expect(m({ body: '', attachment: { kind: 'audio' } }).body).toBe('🎵 Musique');
    expect(m({ body: '', attachment: { kind: 'doc' } }).body).toBe('📄 Document');
    expect(m({ body: 'x'.repeat(500) }).body.length).toBeLessThanOrEqual(140);
    expect(PUSH.newsPayload({ pseudo: 'le watine' })).toMatchObject({ title: '✨ Nouvelle sur Watine', body: 'le watine a partagé une nouvelle', url: '/?tab=home', tag: 'watine-news' });
    expect(PUSH.formatPayload({ url: '//evil.test' }).url).toBe('/');
  });
  it('sans VAPID : désactivé, aucun envoi, aucune erreur', async () => {
    const db = fakeSubDb(); const wp = fakeWebPush();
    const p = PUSH.createPush({ q: db.q, env: {}, webpush: wp, log: { warn() {} } });
    expect(p.enabled).toBe(false); expect(p.publicKey).toBe('');
    expect(await p.notifyOthers(1, { title: 't' })).toMatchObject({ skipped: 'disabled' });
    expect(await p.notifyMessage({ id: 1, pseudo: 'a' }, 1, { body: 'x' })).toMatchObject({ skipped: 'disabled' });
    expect(wp.sent.length).toBe(0); expect(db.log.length).toBe(0);
  });
  it('envoie en arrière-plan et supprime les abonnements expirés (404 / 410)', async () => {
    const db = fakeSubDb(); const wp = fakeWebPush({ 'https://fcm.googleapis.com/fcm/send/abc3': 410, 'https://fcm.googleapis.com/fcm/send/abc4': 404 });
    const p = PUSH.createPush({ q: db.q, env: ENV, webpush: wp, log: { warn() {} } });
    expect(p.enabled).toBe(true); expect(p.publicKey).toBe(ENV.VAPID_PUBLIC_KEY); expect(wp.vapid.s).toBe('mailto:test@watine.app');
    await p.subscribe(1, SUB(1)); await p.subscribe(2, SUB(2)); await p.subscribe(2, SUB(3)); await p.subscribe(3, SUB(4));
    const r = await p.notifyOthers(1, PUSH.livePayload({ pseudo: 'u1' }, 'L9'));
    expect(r).toEqual({ sent: 1, removed: 2 });
    expect(wp.sent.map((s) => s.endpoint)).toEqual(['https://fcm.googleapis.com/fcm/send/abc2']);
    expect(wp.sent[0].data).toMatchObject({ title: '🔴 Direct en cours · Watine', url: '/?live=L9', tag: 'watine-live-L9', icon: '/icons/icon-192.png', badge: '/icons/icon-192.png' });
    expect([...db.subs.keys()].sort()).toEqual(['https://fcm.googleapis.com/fcm/send/abc1', 'https://fcm.googleapis.com/fcm/send/abc2']);
    wp.sent.length = 0;
    const m = await p.notifyMessage({ id: 3, pseudo: 'u3' }, 5, { body: 'coucou' });
    expect(m.sent).toBe(1); expect(wp.sent[0].data).toMatchObject({ title: 'u3', body: 'coucou', url: '/?room=5' });
    // jamais bloquant : renvoie tout de suite une promesse
    const t0 = Date.now(); const pr = p.notifyUsers([1, 2], { title: 'x' }); expect(Date.now() - t0).toBeLessThan(20); await pr; await p.flush();
  });
});

describe('Routes /api/push/*', () => {
  let srv, base, db; const secret = 'test-secret-only-for-vitest-0123456789abcdef'; const tok = jwt.sign({ uid: 2 }, secret);
  let srvOff, baseOff;
  beforeAll(async () => {
    db = fakeSubDb();
    const pool = { query: db.q, connect: async () => ({ query: db.q, release() {} }) };
    const push = PUSH.createPush({ q: db.q, env: ENV, webpush: fakeWebPush(), log: { warn() {} } });
    srv = appMod.createApp({ pool, jwtSecret: secret, push, log: { info() {}, warn() {}, error() {} } }).server;
    await new Promise((r) => srv.listen(0, r)); base = 'http://127.0.0.1:' + srv.address().port;
    srvOff = appMod.createApp({ pool, jwtSecret: secret, env: {}, log: { info() {}, warn() {}, error() {} } }).server;
    await new Promise((r) => srvOff.listen(0, r)); baseOff = 'http://127.0.0.1:' + srvOff.address().port;
  });
  afterAll(() => { srv && srv.close(); srvOff && srvOff.close(); });
  const post = (b, path, body, auth = true) => fetch(b + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: 'Bearer ' + tok } : {}) }, body: JSON.stringify(body) });
  it('vapid-key publique ; subscribe / unsubscribe authentifiés et validés', async () => {
    expect(await (await fetch(base + '/api/push/vapid-key')).json()).toEqual({ publicKey: ENV.VAPID_PUBLIC_KEY, enabled: true });
    expect((await post(base, '/api/push/subscribe', SUB(7), false)).status).toBe(401);
    expect((await post(base, '/api/push/subscribe', { endpoint: 'http://bad' })).status).toBe(400);
    const ok = await post(base, '/api/push/subscribe', SUB(7)); expect(ok.status).toBe(200);
    expect(db.subs.get(SUB(7).endpoint)).toMatchObject({ user_id: 2, p256dh: KEYS.p256dh, auth: KEYS.auth });
    expect((await post(base, '/api/push/unsubscribe', { endpoint: SUB(7).endpoint })).status).toBe(200);
    expect(db.subs.has(SUB(7).endpoint)).toBe(false);
  });
  it('serveur sans VAPID : clé vide, enabled=false, subscribe 503 (pas de plantage)', async () => {
    expect(await (await fetch(baseOff + '/api/push/vapid-key')).json()).toEqual({ publicKey: '', enabled: false });
    const r = await post(baseOff, '/api/push/subscribe', SUB(8)); expect(r.status).toBe(503); expect((await r.json()).error).toBe('push_disabled');
  });
});

describe('Déclencheurs : direct lancé, nouvelle publiée, message envoyé', () => {
  let server, base; const calls = [];
  const users = new Map([[1, { id: 1, pseudo: 'le watine', role: 'user', coins: 100, xp: 0 }], [2, { id: 2, pseudo: 'abdoulaye', role: 'user', coins: 100, xp: 0 }]]);
  const q = async (sql, p = []) => {
    if (/insert into wanasa\.moments/.test(sql)) return { rows: [{ id: 41 }] };
    if (/from wanasa\.moments m join/.test(sql)) return { rows: [{ id: 41, kind: 'text', body: 'Bonjour', user_id: 2, pseudo: 'abdoulaye' }] };
    if (/update wanasa\.users set coins/.test(sql)) return { rows: [{ ...users.get(Number(p[0])) }] };
    return { rows: [] };
  };
  beforeAll(async () => {
    const app = express(); app.use(express.json());
    server = http.createServer(app); const io = new Server(server);
    const push = { notifyLive: (h, id) => calls.push(['live', h, id]), notifyNews: (a) => calls.push(['news', a]), notifyMessage: () => {} };
    const auth = (req, res, next) => { req.user = users.get(Number(req.headers['x-uid'])); next(); };
    const w = watineMod.attachWatine({ app, io, q, auth, wrap: (f) => (req, res, next) => Promise.resolve(f(req, res, next)).catch(next), fail: (res, s, e) => res.status(s).json({ error: e }), L, presence: { isOnline: () => true }, pool: null, push });
    io.use((s, next) => { s.data.uid = Number(s.handshake.auth.token); next(); });
    io.on('connection', (s) => { const guard = (fn) => async (data, ack) => { const reply = typeof ack === 'function' ? ack : () => {}; await fn({ ...users.get(s.data.uid) }, data || {}, reply); }; w.onSocket(s, s.data.uid, guard); });
    await new Promise((r) => server.listen(0, r)); base = 'http://127.0.0.1:' + server.address().port;
  });
  afterAll(() => server && server.close());
  it('live:start → notifyLive(hôte, id du direct)', async () => {
    const s = await new Promise((res, rej) => { const c = ioc(base, { auth: { token: '1' }, transports: ['websocket'], forceNew: true }); c.on('connect', () => res(c)); c.on('connect_error', rej); });
    const r = await new Promise((res) => s.emit('live:start', { title: 'Soirée' }, res));
    expect(r.ok).toBe(true);
    const c = calls.find((x) => x[0] === 'live'); expect(c[1]).toEqual({ id: 1, pseudo: 'le watine' }); expect(c[2]).toBe(r.live.id);
    s.close();
  });
  it('POST /api/moments → notifyNews(auteur)', async () => {
    const r = await fetch(base + '/api/moments', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-uid': '2' }, body: JSON.stringify({ kind: 'text', body: 'Bonjour' }) });
    expect(r.status).toBe(200);
    expect(calls.find((x) => x[0] === 'news')[1]).toEqual({ id: 2, pseudo: 'abdoulaye' });
  });
  it('msg:send → push.notifyMessage après la réponse (destinataires sans l’expéditeur ni les bloqués)', async () => {
    const src = read('src/app.js');
    const send = src.slice(src.indexOf("socket.on('msg:send'"), src.indexOf("socket.on('typing'"));
    expect(send.indexOf("reply({ ok: true, message: msg })")).toBeLessThan(send.indexOf('push.notifyMessage({ id: uid, pseudo: u.pseudo }, acc.room.id, msg)'));
    const db = fakeSubDb(); const p = PUSH.createPush({ q: db.q, env: ENV, webpush: fakeWebPush(), log: {} });
    expect(await p.messageRecipients(9, 2)).toEqual([3]);
    expect(db.log.at(-1)).toMatch(/m\.user_id <> \$2/); expect(db.log.at(-1)).toMatch(/wanasa\.blocks/);
  });
});

describe('Client : service worker v15 + activation', () => {
  it('sw.js : push → showNotification, notificationclick → focus/postMessage ou openWindow', () => {
    const sw = read('public/sw.js');
    expect(sw).toMatch(/const CACHE = 'watine-v(?:1[5-9]|2[0-3])'/); expect(sw).toContain("'/push-client.js'");
    expect(sw).toContain("self.addEventListener('push'"); expect(sw).toContain('self.registration.showNotification(title, opts)');
    expect(sw).toContain('[120, 60, 120]'); expect(sw).toContain("data: { url: d.url || '/'");
    expect(sw).toContain("self.addEventListener('notificationclick'"); expect(sw).toContain('event.notification.close()');
    expect(sw).toContain('win.focus()'); expect(sw).toContain("type: 'watine:navigate'"); expect(sw).toContain('self.clients.openWindow(target)');
  });
  it('push-client.js : permission → pushManager.subscribe → /api/push/subscribe ; désactivation ; FR/AR ; iOS', () => {
    const pc = read('public/push-client.js'); const html = read('public/index.html'); const app = read('public/app.js');
    for (const s of ['Notification.requestPermission()', 'pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: want })', "'/api/push/subscribe'", "'/api/push/unsubscribe'", "Notification.permission === 'granted'", 'Notifications activées', 'الإشعارات مفعّلة', 'Ajouter à l’écran d’accueil', 'pushPrompt', 'wa_push_dismiss', "searchParams.get('room')", "searchParams.get('live')", "watine:navigate", '<path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>']) expect(pc).toContain(s);
    expect(html).toContain('id="wTopPush"'); expect(read('public/boot-loader.js').indexOf('/push-client.js')).toBeGreaterThan(read('public/boot-loader.js').indexOf('/app.js'));
    expect(app).toContain('openRoomById');
    expect(JSON.parse(read('package.json')).dependencies['web-push']).toBeTruthy();
    expect(read('src/schema.sql')).toMatch(/CREATE TABLE IF NOT EXISTS wanasa\.push_subscriptions[\s\S]*endpoint text NOT NULL UNIQUE/);
  });
});
