'use strict';
// Watine — notifications Web Push hors application (direct, messages, nouvelles).
// Si VAPID n'est pas configuré (tests, dev local), tout reste silencieux : aucun envoi, aucune erreur.

const ICON = '/icons/icon-192.png';
const MAX_BODY = 140;
const KIND_LABEL = {
  voice: { fr: '🎤 Message vocal', ar: '🎤 رسالة صوتية' },
  image: { fr: '📷 Photo', ar: '📷 صورة' },
  video: { fr: '🎬 Vidéo', ar: '🎬 فيديو' },
  audio: { fr: '🎵 Musique', ar: '🎵 موسيقى' },
  doc: { fr: '📄 Document', ar: '📄 مستند' },
};

function validSubscription(sub) {
  if (!sub || typeof sub !== 'object') return { ok: false, error: 'invalid_subscription' };
  const endpoint = typeof sub.endpoint === 'string' ? sub.endpoint.trim() : '';
  const keys = sub.keys && typeof sub.keys === 'object' ? sub.keys : {};
  const p256dh = typeof keys.p256dh === 'string' ? keys.p256dh.trim() : '';
  const auth = typeof keys.auth === 'string' ? keys.auth.trim() : '';
  let url;
  try { url = new URL(endpoint); } catch { return { ok: false, error: 'invalid_subscription' }; }
  if (url.protocol !== 'https:' || endpoint.length > 1024) return { ok: false, error: 'invalid_subscription' };
  if (!/^[A-Za-z0-9_\-=]{20,200}$/.test(p256dh) || !/^[A-Za-z0-9_\-=]{8,64}$/.test(auth)) return { ok: false, error: 'invalid_subscription' };
  return { ok: true, value: { endpoint, p256dh, auth } };
}

function clip(s, n = MAX_BODY) { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; }

function formatPayload(p) {
  return {
    title: clip(p.title || 'Watine', 80),
    body: clip(p.body || ''),
    icon: p.icon || ICON,
    badge: p.badge || ICON,
    tag: String(p.tag || 'watine'),
    url: typeof p.url === 'string' && p.url.startsWith('/') && !p.url.startsWith('//') ? p.url : '/',
    kind: String(p.kind || 'info'),
  };
}

function livePayload(host, roomId) {
  return formatPayload({ title: '🔴 Direct en cours · Watine', body: (host.pseudo || 'Quelqu’un') + ' a lancé un direct — Rejoindre', url: '/?live=' + encodeURIComponent(roomId), tag: 'watine-live-' + roomId, kind: 'live' });
}
function messagePayload(sender, roomId, msg) {
  const att = msg && msg.attachment;
  const text = msg && msg.body ? String(msg.body) : '';
  let body = text;
  if (!body && att) body = (KIND_LABEL[att.kind] || KIND_LABEL.doc).fr;
  else if (!body && msg && msg.image) body = KIND_LABEL.image.fr;
  else if (att && KIND_LABEL[att.kind]) body = KIND_LABEL[att.kind].fr.split(' ')[0] + ' ' + text;
  return formatPayload({ title: sender.pseudo || 'Watine', body: body || '…', url: '/?room=' + Number(roomId), tag: 'watine-msg-' + Number(roomId), kind: 'message' });
}
function newsPayload(author) {
  return formatPayload({ title: '✨ Nouvelle sur Watine', body: (author.pseudo || 'Quelqu’un') + ' a partagé une nouvelle', url: '/?tab=home', tag: 'watine-news', kind: 'news' });
}

function loadWebPush() { try { return require('web-push'); } catch { return null; } }

function createPush({ q, env = process.env, log = console, webpush, now } = {}) {
  const publicKey = String(env.VAPID_PUBLIC_KEY || '').trim();
  const privateKey = String(env.VAPID_PRIVATE_KEY || '').trim();
  const subject = String(env.VAPID_SUBJECT || 'mailto:notifications@watine.app').trim();
  let wp = webpush || null;
  let enabled = false;
  if (publicKey && privateKey) {
    wp = wp || loadWebPush();
    if (wp) {
      try { wp.setVapidDetails(subject, publicKey, privateKey); enabled = true; }
      catch (e) { log.warn && log.warn('[push] VAPID invalide : notifications désactivées (' + e.message + ')'); }
    }
  }
  const pending = new Set();

  async function sendTo(rows, payload) {
    const data = JSON.stringify(formatPayload(payload));
    let sent = 0; let removed = 0;
    await Promise.all(rows.map(async (s) => {
      try {
        await wp.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, data, { TTL: payload.kind === 'call' ? 60 : 3600, urgency: ['message', 'live', 'call', 'call-missed'].includes(payload.kind) ? 'high' : 'normal', topic: String(payload.tag || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) || undefined });
        sent++;
      } catch (e) {
        const code = e && e.statusCode;
        if (code === 404 || code === 410) { removed++; await q('delete from wanasa.push_subscriptions where endpoint=$1', [s.endpoint]).catch(() => {}); }
        else if (log.warn) log.warn('[push] échec ' + (code || (e && e.message) || 'inconnu'));
      }
    }));
    return { sent, removed };
  }

  async function notifyUsersNow(userIds, payload) {
    if (!enabled) return { sent: 0, removed: 0, skipped: 'disabled' };
    const ids = [...new Set((userIds || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
    if (!ids.length) return { sent: 0, removed: 0 };
    const r = await q('select endpoint, p256dh, auth from wanasa.push_subscriptions where user_id = any($1::bigint[])', [ids]);
    return sendTo(r.rows || [], payload);
  }
  async function notifyOthersNow(senderId, payload) {
    if (!enabled) return { sent: 0, removed: 0, skipped: 'disabled' };
    const r = await q('select endpoint, p256dh, auth from wanasa.push_subscriptions s join wanasa.users u on u.id=s.user_id where s.user_id <> $1 and not coalesce(u.banned,false)', [Number(senderId)]);
    return sendTo(r.rows || [], payload);
  }
  // Envoi en arrière-plan : ne bloque jamais la réponse HTTP / Socket.
  function background(fn) {
    if (!enabled) return Promise.resolve({ sent: 0, removed: 0, skipped: 'disabled' });
    const p = Promise.resolve().then(fn).catch((e) => { if (log.warn) log.warn('[push] ' + e.message); return { sent: 0, removed: 0, error: true }; });
    pending.add(p); p.finally(() => pending.delete(p));
    return p;
  }
  const notifyUsers = (ids, payload) => background(() => notifyUsersNow(ids, payload));
  const notifyOthers = (senderId, payload) => background(() => notifyOthersNow(senderId, payload));

  // Destinataires d'un message : membres du salon sauf l'expéditeur et les utilisateurs bloqués (dans un sens ou l'autre).
  async function messageRecipients(roomId, senderId) {
    const r = await q(
      'select m.user_id from wanasa.room_members m join wanasa.users u on u.id=m.user_id'
      + ' where m.room_id=$1 and m.user_id <> $2 and not coalesce(u.banned,false)'
      + ' and not exists (select 1 from wanasa.blocks b where (b.blocker_id=m.user_id and b.blocked_id=$2) or (b.blocker_id=$2 and b.blocked_id=m.user_id))',
      [Number(roomId), Number(senderId)]);
    return (r.rows || []).map((x) => Number(x.user_id));
  }
  const notifyMessage = (sender, roomId, msg) => background(async () => notifyUsersNow(await messageRecipients(roomId, sender.id), messagePayload(sender, roomId, msg)));
  const notifyLive = (host, roomId) => notifyOthers(host.id, livePayload(host, roomId));
  const notifyNews = (author) => notifyOthers(author.id, newsPayload(author));

  async function subscribe(userId, sub, userAgent) {
    const v = validSubscription(sub); if (!v.ok) return v;
    await q('insert into wanasa.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent) values ($1,$2,$3,$4,$5)'
      + ' on conflict (endpoint) do update set user_id=excluded.user_id, p256dh=excluded.p256dh, auth=excluded.auth, user_agent=excluded.user_agent, updated_at=now()',
      [Number(userId), v.value.endpoint, v.value.p256dh, v.value.auth, String(userAgent || '').slice(0, 300) || null]);
    return { ok: true };
  }
  async function unsubscribe(userId, endpoint) {
    if (typeof endpoint !== 'string' || !endpoint) return { ok: false, error: 'invalid_subscription' };
    const r = await q('delete from wanasa.push_subscriptions where user_id=$1 and endpoint=$2', [Number(userId), endpoint]);
    return { ok: true, removed: r.rowCount || 0 };
  }
  // Remplace un abonnement renouvelé par le navigateur (même appareil, même utilisateur).
  async function replace(oldEndpoint, sub, userAgent) {
    const v = validSubscription(sub); if (!v.ok) return v;
    if (typeof oldEndpoint !== 'string' || !oldEndpoint) return { ok: false, error: 'invalid_subscription' };
    const r = await q('select user_id from wanasa.push_subscriptions where endpoint=$1', [oldEndpoint]);
    const row = r && r.rows && r.rows[0];
    if (!row) return { ok: false, error: 'unknown_endpoint' };
    if (oldEndpoint !== v.value.endpoint) await q('delete from wanasa.push_subscriptions where endpoint=$1', [oldEndpoint]);
    return subscribe(row.user_id, sub, userAgent);
  }
  const flush = () => Promise.all([...pending]);

  return { enabled, publicKey: enabled ? publicKey : '', notifyUsers, notifyOthers, notifyMessage, notifyLive, notifyNews, messageRecipients, subscribe, unsubscribe, replace, sendTo, flush };
}

module.exports = { createPush, validSubscription, formatPayload, livePayload, messagePayload, newsPayload, KIND_LABEL };
