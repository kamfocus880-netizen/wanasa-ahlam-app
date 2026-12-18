'use strict';
// Watine — appels vocaux et vidéo (individuels et de groupe) : signalisation Socket.IO, sonnerie 45 s,
// journal d'appel dans la conversation, notifications push d'appel entrant / manqué.
const CL = require('./call-logic');

function attachCalls({ io, q, push, roomAccess, emitToRoom, shapeMsg, pub, log = console, opts = {} }) {
  const now = opts.now || (() => Date.now());
  const ringMs = opts.ringMs || CL.CALL_RING_MS;
  const graceMs = opts.graceMs || CL.CALL_GRACE_MS;
  const calls = new Map();
  let seq = 0;
  const room = (c) => 'call:' + c.id;

  const activeCallOf = (uid) => { for (const c of calls.values()) { const p = c.parts.get(Number(uid)); if (p && p.state === 'joined') return c; } return null; };
  function summary(c) {
    return {
      id: c.id, roomId: c.roomId, isDm: c.isDm, video: c.video, group: c.group, from: c.from, fromUid: c.fromUid,
      startedAt: new Date(c.startedAt).toISOString(), answeredAt: c.answeredAt ? new Date(c.answeredAt).toISOString() : null,
      parts: [...c.parts.values()].map((p) => ({ uid: p.uid, user: p.user, state: p.state, sid: p.state === 'joined' ? p.sid : null, mic: p.mic !== false, cam: !!p.cam })),
    };
  }
  const update = (c) => io.to(room(c)).emit('call:update', summary(c));

  function ring(c, p) {
    p.state = 'ringing';
    clearTimeout(p.timer);
    p.timer = setTimeout(() => missPart(c, p.uid), ringMs);
    io.to('u:' + p.uid).emit('call:incoming', summary(c));
    if (push && push.notifyUsers) push.notifyUsers([p.uid], CL.callPayload(c.from, c));
  }
  function missPart(c, uid) {
    const p = c.parts.get(uid);
    if (!p || p.state !== 'ringing' || c.ended) return;
    p.state = 'missed';
    io.to('u:' + uid).emit('call:ring-end', { id: c.id, reason: 'timeout' });
    if (push && push.notifyUsers) push.notifyUsers([uid], CL.missedPayload(c.from, c));
    update(c);
    checkEnd(c, 'no_answer');
  }
  function checkEnd(c, reason) {
    const parts = [...c.parts.values()];
    const joined = parts.filter((p) => p.state === 'joined').length;
    const ringing = parts.filter((p) => p.state === 'ringing').length;
    if (joined === 0 || (joined === 1 && ringing === 0)) endCall(c, reason);
  }
  async function endCall(c, reason) {
    if (c.ended) return;
    c.ended = true; c.endedAt = now();
    calls.delete(c.id);
    const missed = [];
    for (const p of c.parts.values()) {
      clearTimeout(p.timer); clearTimeout(p.ghostTimer);
      if (p.state === 'ringing') { p.state = 'missed'; missed.push(p.uid); }
    }
    const status = CL.endStatus(!!c.answeredAt, reason);
    const durationMs = c.answeredAt ? Math.max(0, c.endedAt - c.answeredAt) : 0;
    const payload = { id: c.id, roomId: c.roomId, reason, status, durationMs };
    io.to(room(c)).emit('call:ended', payload);
    io.to([...c.parts.keys()].map((u) => 'u:' + u)).emit('call:ring-end', { id: c.id, reason: 'ended' });
    io.in(room(c)).socketsLeave(room(c));
    if (push && push.notifyUsers && missed.length) push.notifyUsers(missed, CL.missedPayload(c.from, c));
    // Journal d'appel dans la conversation (au nom de l'appelant).
    const info = { video: c.video, group: c.group, status, durationMs, reason, by: c.fromUid, parts: [...c.parts.values()].filter((p) => p.joinedAt).map((p) => p.uid) };
    try {
      const r = await q('insert into wanasa.messages (room_id, user_id, body, call) values ($1,$2,$3,$4::jsonb) returning *', [c.roomId, c.fromUid, CL.callLogText(info, 'fr'), JSON.stringify(info)]);
      const row = r && r.rows && r.rows[0];
      if (row) {
        const msg = shapeMsg({ ...row, call: row.call || info, pseudo: c.from.pseudo, avatar_id: c.fromAvatarId || null, role: c.from.role });
        await emitToRoom(c.roomId, 'msg:new', msg);
      }
    } catch (e) { if (log && log.warn) log.warn('[call] journal : ' + e.message); }
    if (opts.onEnd) opts.onEnd(c, payload);
    return payload;
  }

  function onSocket(socket, uid, guard) {
    uid = Number(uid);
    const sid = socket.id;
    const mine = (data) => { const c = calls.get(String((data && data.id) || '')); const p = c && c.parts.get(uid); return { c, p }; };
    const leaveCall = (c, p, reason) => {
      if (!c || !p || p.state !== 'joined') return;
      const oldSid = p.sid;
      p.state = 'left'; p.sid = null; p.ghost = false; clearTimeout(p.ghostTimer);
      const s = io.sockets.sockets.get(oldSid); if (s) s.leave(room(c));
      io.to(room(c)).emit('call:left', { id: c.id, uid, sid: oldSid });
      if (!c.answeredAt && uid === c.fromUid) return endCall(c, 'cancelled');
      update(c);
      checkEnd(c, reason || 'hangup');
    };

    socket.on('call:start', guard(async (u, data, reply) => {
      if (activeCallOf(uid)) return reply({ error: 'in_call' });
      const roomId = Number(data.roomId);
      const acc = await roomAccess(u, roomId);
      if (!acc || !acc.room) return reply({ error: 'room_not_found' });
      if (!acc.ok) return reply({ error: acc.error || 'forbidden' });
      let ids;
      if (acc.room.is_dm) ids = acc.other ? [Number(acc.other)] : [];
      else {
        const r = await q('select id from wanasa.users where id<>$1 and not coalesce(banned,false) order by id limit 16', [uid]);
        ids = (r.rows || []).map((x) => Number(x.id));
        if (Array.isArray(data.to) && data.to.length) { const want = new Set(data.to.map(Number)); ids = ids.filter((x) => want.has(x)); }
      }
      ids = [...new Set(ids)].filter((x) => x && x !== uid).slice(0, CL.MAX_CALL_PARTS - 1);
      if (!ids.length) return reply({ error: 'no_one_to_call' });
      const busy = ids.filter((x) => activeCallOf(x));
      const free = ids.filter((x) => !busy.includes(x));
      if (!free.length) return reply({ error: 'busy', busy });
      const ur = await q('select * from wanasa.users where id = any($1::bigint[])', [free]);
      const byId = new Map((ur.rows || []).map((x) => [Number(x.id), x]));
      const c = { id: 'C' + now().toString(36) + (++seq).toString(36), roomId: Number(acc.room.id), isDm: !!acc.room.is_dm, video: !!data.video,
        group: !acc.room.is_dm || free.length > 1, fromUid: uid, from: pub(u), fromAvatarId: u.avatar_id || null, startedAt: now(), answeredAt: null, parts: new Map(), ended: false };
      c.parts.set(uid, { uid, user: pub(u), state: 'joined', sid, mic: true, cam: c.video, joinedAt: now() });
      calls.set(c.id, c);
      socket.join(room(c));
      for (const x of free) { const p = { uid: x, user: pub(byId.get(x) || { id: x, pseudo: '—' }), state: 'ringing', sid: null, mic: true, cam: false }; c.parts.set(x, p); ring(c, p); }
      reply({ ok: true, call: summary(c), busy });
    }));

    socket.on('call:accept', guard(async (u, data, reply) => {
      const { c, p } = mine(data);
      if (!c || !p) return reply({ error: 'call_not_found' });
      if (p.state === 'joined' && p.sid && p.sid !== sid) return reply({ error: 'answered_elsewhere' });
      const other = activeCallOf(uid); if (other && other !== c) return reply({ error: 'in_call' });
      if (!['ringing', 'missed', 'declined', 'left', 'joined'].includes(p.state)) return reply({ error: 'call_not_found' });
      clearTimeout(p.timer);
      p.state = 'joined'; p.sid = sid; p.mic = true; p.cam = !!data.video; p.joinedAt = p.joinedAt || now(); p.ghost = false;
      if (!c.answeredAt) c.answeredAt = now();
      if (p.cam && !c.video) c.video = true;
      const peers = [...c.parts.values()].filter((x) => x.state === 'joined' && x.uid !== uid).map((x) => ({ uid: x.uid, sid: x.sid, user: x.user, mic: x.mic !== false, cam: !!x.cam }));
      socket.join(room(c));
      socket.to(room(c)).emit('call:joined', { id: c.id, uid, sid, user: p.user, mic: true, cam: p.cam });
      socket.to('u:' + uid).emit('call:ring-end', { id: c.id, reason: 'answered_elsewhere' });
      update(c);
      reply({ ok: true, call: summary(c), peers, self: sid });
    }));

    socket.on('call:decline', guard(async (u, data, reply) => {
      const { c, p } = mine(data);
      if (!c || !p) return reply({ error: 'call_not_found' });
      if (p.state === 'ringing') {
        clearTimeout(p.timer); p.state = 'declined';
        io.to('u:' + uid).emit('call:ring-end', { id: c.id, reason: 'declined' });
        io.to(room(c)).emit('call:declined', { id: c.id, uid, user: p.user });
        update(c);
        checkEnd(c, 'declined');
      }
      reply({ ok: true });
    }));

    socket.on('call:leave', guard(async (u, data, reply) => {
      const { c, p } = mine(data);
      if (c && p && p.state === 'joined' && p.sid === sid) leaveCall(c, p, 'hangup');
      reply({ ok: true });
    }));

    socket.on('call:invite', guard(async (u, data, reply) => {
      const { c, p } = mine(data);
      if (!c || !p || p.state !== 'joined') return reply({ error: 'call_not_found' });
      const ids = [...new Set((Array.isArray(data.uids) ? data.uids : []).map(Number))].filter((x) => x && x !== uid);
      const r = ids.length ? await q('select * from wanasa.users where id = any($1::bigint[]) and not coalesce(banned,false)', [ids]) : { rows: [] };
      const invited = []; const busy = [];
      for (const row of r.rows || []) {
        const x = Number(row.id); const cur = c.parts.get(x);
        if (cur && (cur.state === 'joined' || cur.state === 'ringing')) continue;
        if (activeCallOf(x)) { busy.push(x); continue; }
        if (c.parts.size >= CL.MAX_CALL_PARTS && !cur) continue;
        const np = cur || { uid: x, user: pub(row), sid: null, mic: true, cam: false };
        c.parts.set(x, np); c.group = true; ring(c, np); invited.push(x);
      }
      update(c);
      reply({ ok: true, invited, busy, call: summary(c) });
    }));

    socket.on('call:signal', (data) => {
      const { c, p } = mine(data);
      if (!c || !p || p.state !== 'joined' || p.sid !== sid || !data || typeof data.to !== 'string') return;
      const target = [...c.parts.values()].find((x) => x.state === 'joined' && x.sid === data.to);
      if (target) io.to(data.to).emit('call:signal', { id: c.id, from: sid, uid, data: data.data });
    });

    socket.on('call:media', (data) => {
      const { c, p } = mine(data);
      if (!c || !p || p.state !== 'joined' || p.sid !== sid) return;
      if (typeof data.mic === 'boolean') p.mic = data.mic;
      if (typeof data.cam === 'boolean') { p.cam = data.cam; if (data.cam) c.video = true; }
      socket.to(room(c)).emit('call:media', { id: c.id, uid, sid, mic: p.mic !== false, cam: !!p.cam });
    });

    // Relais média de secours autorisé (WebSocket / Socket.IO sur notre propre serveur) :
    // utilisé automatiquement si le NAT mobile / pare-feu bloque WebRTC P2P sans TURN.
    socket.on('call:relay-state', (data) => {
      const { c, p } = mine(data);
      if (!c || !p || p.state !== 'joined' || p.sid !== sid) return;
      const payload = { id: c.id, from: sid, uid, active: !!(data && data.active) };
      if (data && typeof data.to === 'string') {
        const target = [...c.parts.values()].find((x) => x.state === 'joined' && x.sid === data.to);
        if (target) io.to(data.to).emit('call:relay-state', payload);
      } else {
        socket.to(room(c)).emit('call:relay-state', payload);
      }
    });

    socket.on('call:relay-audio', (data) => {
      const { c, p } = mine(data);
      if (!c || !p || p.state !== 'joined' || p.sid !== sid || !data || !data.pcm) return;
      const buf = Buffer.isBuffer(data.pcm) ? data.pcm : (data.pcm instanceof Uint8Array || data.pcm instanceof ArrayBuffer ? Buffer.from(data.pcm) : null);
      if (!buf || !buf.length || buf.length > 32768) return;
      const sr = Math.max(8000, Math.min(48000, Number(data.sr) || 16000));
      const payload = { id: c.id, from: sid, uid, pcm: buf, sr };
      if (typeof data.to === 'string') {
        const target = [...c.parts.values()].find((x) => x.state === 'joined' && x.sid === data.to);
        if (target) io.to(data.to).volatile.emit('call:relay-audio', payload);
      } else {
        socket.to(room(c)).volatile.emit('call:relay-audio', payload);
      }
    });

    socket.on('call:relay-video', (data) => {
      const { c, p } = mine(data);
      if (!c || !p || p.state !== 'joined' || p.sid !== sid || !data || !data.frame) return;
      const buf = Buffer.isBuffer(data.frame) ? data.frame : (data.frame instanceof Uint8Array || data.frame instanceof ArrayBuffer ? Buffer.from(data.frame) : null);
      if (!buf || !buf.length || buf.length > 65536) return;
      const payload = { id: c.id, from: sid, uid, frame: buf, w: Number(data.w) || 0, h: Number(data.h) || 0 };
      if (typeof data.to === 'string') {
        const target = [...c.parts.values()].find((x) => x.state === 'joined' && x.sid === data.to);
        if (target) io.to(data.to).volatile.emit('call:relay-video', payload);
      } else {
        socket.to(room(c)).volatile.emit('call:relay-video', payload);
      }
    });

    // Appels en cours de sonnerie pour cet utilisateur (ouverture depuis une notification, reconnexion).
    const pendingForUser = () => [...calls.values()].filter((c) => { const p = c.parts.get(uid); return p && p.state === 'ringing'; }).map(summary);
    socket.on('call:pending', (data, ack) => {
      if (typeof ack !== 'function') return;
      ack({ calls: pendingForUser() });
    });
    // Livraison immédiate si un appel sonne déjà au moment où le téléphone se connecte.
    for (const c of pendingForUser()) socket.emit('call:incoming', c);

    // Reprise après une coupure réseau : le participant revient avec un nouveau socket.
    socket.on('call:rejoin', (data, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      const { c, p } = mine(data);
      if (!c || !p || p.state !== 'joined') return reply({ error: 'call_not_found' });
      const old = p.sid; p.sid = sid; p.ghost = false; clearTimeout(p.ghostTimer);
      socket.join(room(c));
      socket.to(room(c)).emit('call:resid', { id: c.id, uid, from: old, to: sid });
      const peers = [...c.parts.values()].filter((x) => x.state === 'joined' && x.uid !== uid).map((x) => ({ uid: x.uid, sid: x.sid, user: x.user, mic: x.mic !== false, cam: !!x.cam }));
      reply({ ok: true, call: summary(c), peers, self: sid, old });
    });

    socket.on('disconnect', () => {
      for (const c of [...calls.values()]) {
        const p = c.parts.get(uid);
        if (!p || p.state !== 'joined' || p.sid !== sid) continue;
        p.ghost = true;
        clearTimeout(p.ghostTimer);
        p.ghostTimer = setTimeout(() => { if (p.ghost && p.sid === sid && !c.ended) leaveCall(c, p, 'lost'); }, graceMs);
      }
    });
  }

  return { onSocket, calls, summary, endCall, activeCallOf };
}

module.exports = { attachCalls };
