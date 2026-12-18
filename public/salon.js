'use strict';
// Watine — Salon Direct v2 : vidéo mutuelle (maillage WebRTC + relais d'images Socket.IO de secours),
// détecteur de mensonge en direct sur chaque caméra, cadeaux et « Tu mens → tu paies en retour ».
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const W = () => window.WatineShell;
  const T = (k) => W().T(k);
  const ICE = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302', 'stun:stun.cloudflare.com:3478', 'stun:global.stun.twilio.com:3478'] }] };
  document.addEventListener('watine:enter', () => { try { if (window.WA && window.WA.api) window.WA.api('GET', '/api/ice').then((r) => { if (r && Array.isArray(r.iceServers) && r.iceServers.length) ICE.iceServers = r.iceServers; }).catch(() => {}); } catch { /* */ } });
  const RELAY_AFTER_MS = 3500;
  let socket = null;
  let R = null; // salon courant

  // ---------- tuiles ----------
  function tileFor(sid) {
    if (R.tiles.has(sid)) return R.tiles.get(sid);
    const m = R.members.get(sid) || { user: { pseudo: '…' } };
    const t = { sid, box: el('div', 'tile'), video: el('video'), img: el('img', 'relay'), name: el('div', 'tile-name'), lie: el('div', 'tile-lie'), unmuteBtn: null, rtcStream: null, autoplayMuted: false, relayAt: 0, relayAudioAt: 0, relayAudioRx: 0, nextPlayTime: 0, lastTime: -1, lastCheck: 0, rtc: false };
    t.video.playsInline = true; t.video.autoplay = true; t.video.muted = sid === R.self;
    t.video.setAttribute('playsinline', ''); t.video.setAttribute('webkit-playsinline', ''); t.video.setAttribute('autoplay', '');
    if (sid === R.self) t.video.setAttribute('muted', '');
    t.img.alt = ''; t.img.hidden = true;
    t.lieFill = el('div'); const bar = el('div', 'tile-lie-bar'); bar.appendChild(t.lieFill);
    t.lieText = el('span', 'tile-lie-text');
    t.lie.append(el('span', '', '🕵️'), bar, t.lieText); t.lie.hidden = true;
    t.status = el('div', 'tile-status', sid === R.self ? '' : T('connecting'));
    t.box.append(t.video, t.img, t.status, t.lie, t.name);
    if (sid !== R.self) {
      const g = el('button', 'tile-gift', '🎁'); g.type = 'button'; g.title = T('gifts');
      g.addEventListener('click', () => sendGift(sid)); t.box.appendChild(g);
      const um = el('button', 'tile-unmute', '🔇 ' + (W() && W().pick ? W().pick({ fr: 'Activer le son', ar: 'تشغيل الصوت' }) : 'Son'));
      um.type = 'button'; um.hidden = true;
      um.addEventListener('click', (e) => { e.stopPropagation(); unlockAudio(); });
      t.unmuteBtn = um; t.box.appendChild(um);
    } else t.box.classList.add('self');
    if (m.host) t.box.classList.add('host');
    decorate(t, m);
    $('#lrGrid').appendChild(t.box);
    R.tiles.set(sid, t);
    layout();
    return t;
  }
  const FRAME_ICO = { crown: '👑', diamond: '💎', night: '🌙', phoenix: '🔥' };
  // Skin (aura) et cadre d'avatar reçus en cadeau : appliqués à la vignette du participant.
  function decorate(t, m) {
    const u = (m && m.user) || {};
    [...t.box.classList].filter((c) => c.startsWith('skin-') || c.startsWith('frame-')).forEach((c) => t.box.classList.remove(c));
    if (u.skin) t.box.classList.add('skin-' + u.skin);
    if (u.frame) t.box.classList.add('frame-' + u.frame);
    t.name.textContent = (m && m.host ? '👑 ' : '') + (u.frame && FRAME_ICO[u.frame] ? FRAME_ICO[u.frame] + ' ' : '') + (u.pseudo || '') + (t.sid === R.self ? ' (' + T('you') + ')' : '');
  }
  function dropTile(sid) { const t = R.tiles.get(sid); if (t) { t.box.remove(); R.tiles.delete(sid); layout(); } }
  function layout() { const n = R ? R.tiles.size : 0; $('#lrGrid').dataset.n = String(Math.min(n, 9)); $('#lrEmpty').hidden = n > 0; }

  // ---------- WebRTC (une connexion par sens : propriétaire de la caméra → spectateur) ----------
  function newPc(key, remote) {
    const pc = new RTCPeerConnection(ICE);
    pc._q = []; pc._key = key;
    pc.onicecandidate = (e) => { if (e.candidate) socket.emit('rtc', { to: remote, key, data: { candidate: e.candidate } }); };
    return pc;
  }
  async function flushQ(pc) { const q = pc._q; pc._q = []; for (const c of q) await pc.addIceCandidate(c).catch(() => {}); }
  async function sendTo(sid) {
    if (!R || !R.stream || sid === R.self) return;
    const old = R.send.get(sid); if (old) old.close();
    const key = R.self + '>' + sid;
    const pc = newPc(key, sid); R.send.set(sid, pc);
    R.stream.getTracks().forEach((t) => pc.addTrack(t, R.stream));
    const offer = await pc.createOffer(); await pc.setLocalDescription(offer);
    socket.emit('rtc', { to: sid, key, data: { sdp: pc.localDescription } });
  }
  async function onRtc({ from, key, data }) {
    if (!R || !data) return;
    if (key === from + '>' + R.self) {
      // flux entrant (caméra de « from »)
      let pc = R.recv.get(from);
      if (data.sdp && data.sdp.type === 'offer') {
        if (pc) pc.close();
        pc = newPc(key, from); R.recv.set(from, pc);
        pc.ontrack = (e) => attachTrack(from, e.track, e.streams && e.streams[0]);
        await pc.setRemoteDescription(data.sdp); await flushQ(pc);
        const ans = await pc.createAnswer(); await pc.setLocalDescription(ans);
        socket.emit('rtc', { to: from, key, data: { sdp: pc.localDescription } });
      } else if (data.candidate && pc) {
        if (pc.remoteDescription) await pc.addIceCandidate(data.candidate).catch(() => {}); else pc._q.push(data.candidate);
      }
    } else if (key === R.self + '>' + from) {
      const pc = R.send.get(from); if (!pc) return;
      if (data.sdp && data.sdp.type === 'answer') { await pc.setRemoteDescription(data.sdp).catch(() => {}); await flushQ(pc); }
      else if (data.candidate) { if (pc.remoteDescription) await pc.addIceCandidate(data.candidate).catch(() => {}); else pc._q.push(data.candidate); }
    }
  }
  // ---------- Audio Live : déblocage autoplay + relais audio PCM de secours ----------
  let audioOutCtx = null;
  function unlockAudio() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) {
        if (!audioOutCtx || audioOutCtx.state === 'closed') audioOutCtx = new AC();
        if (audioOutCtx.state === 'suspended') audioOutCtx.resume().catch(() => {});
      }
    } catch { /* */ }
    if (!R) return audioOutCtx;
    for (const [sid, t] of R.tiles) {
      if (sid === R.self) continue;
      if (t.autoplayMuted || t.video.muted) {
        t.video.muted = false;
        t.video.play().then(() => {
          t.autoplayMuted = false;
          if (t.unmuteBtn) t.unmuteBtn.hidden = true;
        }).catch(() => {});
      }
    }
    return audioOutCtx;
  }

  function attachTrack(sid, track, stream) {
    if (!R) return;
    const t = tileFor(sid);
    if (!t.rtcStream) t.rtcStream = new MediaStream();
    if (stream && stream.getTracks) {
      for (const tr of stream.getTracks()) if (!t.rtcStream.getTracks().includes(tr)) t.rtcStream.addTrack(tr);
    }
    if (track && !t.rtcStream.getTracks().includes(track)) t.rtcStream.addTrack(track);
    if (t.video.srcObject !== t.rtcStream) t.video.srcObject = t.rtcStream;
    t.video.muted = false;
    t.video.play().then(() => {
      t.autoplayMuted = false;
      if (t.unmuteBtn) t.unmuteBtn.hidden = true;
    }).catch(() => {
      t.autoplayMuted = true;
      t.video.muted = true;
      if (t.unmuteBtn) t.unmuteBtn.hidden = false;
      t.video.play().catch(() => {});
    });
  }

  // Surveillance : si la vidéo WebRTC d'une caméra ne progresse pas, on demande le relais vidéo + audio.
  function watchdog() {
    if (!R) return;
    const now = performance.now();
    for (const [sid, m] of R.members) {
      if (sid === R.self || !m.cam) continue;
      const t = tileFor(sid);
      const v = t.video;
      const moving = v.videoWidth > 0 && v.currentTime !== t.lastTime && !v.paused;
      t.lastTime = v.currentTime;
      t.rtc = moving;
      const relayFresh = (now - t.relayAt < 1800) || (now - t.relayAudioAt < 1800);
      t.img.hidden = moving || (now - t.relayAt >= 1800);
      t.status.textContent = moving || relayFresh ? '' : T('connecting');
      t.box.classList.toggle('via-relay', !moving && relayFresh);
      if (!moving && !relayFresh && now - (R.joinedAt.get('cam:' + sid) || R.joinedAt.get(sid) || 0) > RELAY_AFTER_MS && now - (t.askedAt || 0) > 4000) {
        t.askedAt = now; socket.emit('live:need-relay', { id: R.id, sid });
      }
    }
  }

  function stopAudioRelay() {
    if (!R || !R.audioRelay) return;
    const a = R.audioRelay; R.audioRelay = null;
    try { if (a.proc) { a.proc.onaudioprocess = null; a.proc.disconnect(); } } catch { /* */ }
    try { if (a.src) a.src.disconnect(); } catch { /* */ }
    try { if (a.zero) a.zero.disconnect(); } catch { /* */ }
    try { if (a.ctx) a.ctx.close(); } catch { /* */ }
  }
  function startAudioRelay() {
    if (!R || !R.stream || R.audioRelay) return;
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const track = R.stream.getAudioTracks()[0]; if (!track) return;
    try {
      let ctx; try { ctx = new AC({ sampleRate: 16000 }); } catch { ctx = new AC(); }
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      const src = ctx.createMediaStreamSource(new MediaStream([track]));
      const proc = ctx.createScriptProcessor(2048, 1, 1);
      const zero = ctx.createGain(); zero.gain.value = 0;
      const sr = ctx.sampleRate || 16000;
      const step = sr >= 32000 ? Math.round(sr / 16000) : 1;
      const outSr = Math.round(sr / step);
      proc.onaudioprocess = (ev) => {
        if (!R || !R.stream || !socket || !socket.connected) return;
        const curTrack = R.stream.getAudioTracks()[0];
        if (!curTrack || !curTrack.enabled || curTrack.readyState !== 'live') return;
        const inp = ev.inputBuffer.getChannelData(0);
        const len = Math.floor(inp.length / step);
        const pcm = new Int16Array(len);
        for (let i = 0; i < len; i++) {
          const v = Math.max(-1, Math.min(1, inp[i * step]));
          pcm[i] = v < 0 ? v * 32768 : v * 32767;
        }
        socket.emit('live:audio', { id: R.id, pcm: pcm.buffer, sr: outSr });
      };
      src.connect(proc); proc.connect(zero); zero.connect(ctx.destination);
      R.audioRelay = { ctx, src, proc, zero, track };
    } catch { /* pas d'AudioContext */ }
  }
  function refreshRelayAudio() {
    if (!R || !R.stream || !R.audioRelay) return;
    const track = R.stream.getAudioTracks()[0];
    if (!track || track === R.audioRelay.track) return;
    try { if (R.audioRelay.src) R.audioRelay.src.disconnect(); } catch { /* */ }
    try {
      R.audioRelay.src = R.audioRelay.ctx.createMediaStreamSource(new MediaStream([track]));
      R.audioRelay.src.connect(R.audioRelay.proc);
      R.audioRelay.track = track;
    } catch { /* */ }
  }
  function onRelayAudio({ id, sid, pcm, sr }) {
    if (!R || R.id !== id || sid === R.self || !pcm) return;
    const m = R.members.get(sid); if (!m || !m.cam) return;
    const t = tileFor(sid);
    if (t.rtc) return; // WebRTC direct déjà actif : pas de double son
    t.relayAudioAt = performance.now();
    t.relayAudioRx = (t.relayAudioRx || 0) + 1;
    const ctx = unlockAudio(); if (!ctx) return;
    try {
      const bytes = pcm instanceof ArrayBuffer ? pcm : (pcm.buffer ? pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.byteLength) : null);
      if (!bytes || bytes.byteLength < 2) return;
      const samples = new Int16Array(bytes);
      const rate = Math.max(8000, Math.min(48000, Number(sr) || 16000));
      const ab = ctx.createBuffer(1, samples.length, rate);
      const ch = ab.getChannelData(0);
      for (let i = 0; i < samples.length; i++) ch[i] = samples[i] / 32768;
      const src = ctx.createBufferSource(); src.buffer = ab; src.connect(ctx.destination);
      const now = ctx.currentTime;
      if (!t.nextPlayTime || t.nextPlayTime < now || t.nextPlayTime > now + 0.35) t.nextPlayTime = now + 0.04;
      src.start(t.nextPlayTime);
      t.nextPlayTime += ab.duration;
    } catch { /* */ }
  }

  // Envoi d'images JPEG (~8 i/s) + audio PCM temps réel quand un participant ne reçoit pas le flux WebRTC.
  function startRelay() {
    if (!R || !R.stream) return;
    startAudioRelay();
    if (R.relayTimer) return;
    const c = document.createElement('canvas'); const ctx = c.getContext && c.getContext('2d');
    if (!ctx) return;
    const v = R.tiles.get(R.self) && R.tiles.get(R.self).video;
    R.relayTimer = setInterval(() => {
      if (!R || !v || v.videoWidth === 0) return;
      const w = 320, h = Math.round((320 * v.videoHeight) / v.videoWidth) || 240;
      if (c.width !== w) { c.width = w; c.height = h; }
      ctx.drawImage(v, 0, 0, w, h);
      socket.emit('live:frame', { id: R.id, img: c.toDataURL('image/jpeg', 0.55) });
    }, 125);
  }

  // ---------- caméra locale ----------
  // Replis progressifs (public/live-cam.js) : portrait+micro → caméra+micro → caméra seule.
  async function getCam(facing, opts) {
    const md = navigator.mediaDevices;
    return window.WatineCam.openCamera(md && md.getUserMedia ? md.getUserMedia.bind(md) : null, facing, opts);
  }
  // Message précis FR/AR (permission refusée, aucune caméra, caméra occupée…).
  function camError(e) {
    const info = window.WatineCam ? window.WatineCam.errorInfo(e) : { fr: String(e && e.message || e), ar: String(e && e.message || e) };
    try { console.warn('[watine] caméra', e && e.name, e && e.message); } catch { /* */ }
    return '📷 ' + W().pick({ fr: info.fr, ar: info.ar });
  }
  function showSelf() {
    const t = tileFor(R.self);
    t.video.srcObject = R.stream; t.video.muted = true; t.video.playsInline = true; t.box.classList.toggle('mirror', R.facing === 'user');
    const go = () => { const p = t.video.play(); if (p && p.catch) p.catch(() => {}); };
    go(); t.video.onloadedmetadata = go;
  }
  // Ouvre la caméra du Live (une seule demande à la fois) ; résout true si la caméra tourne.
  async function camOn() {
    unlockAudio();
    if (!R) return false;
    if (R.stream) return true;
    if (R.camBusy) return R.camBusy;
    const cur = R;
    cur.camBusy = (async () => {
      let stream;
      try { stream = await getCam(cur.facing); } catch (e) { W().toast(camError(e)); return false; }
      if (R !== cur || cur.stream) { stream.getTracks().forEach((t) => t.stop()); return !!(R === cur && cur.stream); }
      cur.stream = stream;
      showSelf();
      socket.emit('live:cam', { id: cur.id, on: true });
      for (const sid of cur.members.keys()) if (sid !== cur.self) sendTo(sid).catch(() => {});
      syncButtons();
      return true;
    })();
    try { return await cur.camBusy; } finally { cur.camBusy = null; }
  }
  function camOff() {
    if (!R || !R.stream || R.host) return;
    stopLie();
    R.stream.getTracks().forEach((t) => t.stop()); R.stream = null;
    for (const pc of R.send.values()) pc.close(); R.send.clear();
    clearInterval(R.relayTimer); R.relayTimer = null; stopAudioRelay();
    dropTile(R.self);
    socket.emit('live:cam', { id: R.id, on: false });
    syncButtons();
  }
  async function switchCam() {
    if (!R || !R.stream) return;
    const prev = R.facing;
    R.facing = R.facing === 'user' ? 'environment' : 'user';
    try {
      // Les téléphones n'ouvrent pas deux caméras à la fois : on libère l'ancienne piste vidéo avant d'ouvrir l'autre.
      R.stream.getVideoTracks().forEach((t) => { t.stop(); R.stream.removeTrack(t); });
      const ns = await getCam(R.facing, { audio: false }); const nv = ns.getVideoTracks()[0];
      for (const pc of R.send.values()) { const s = pc.getSenders().find((x) => x.track && x.track.kind === 'video'); if (s) await s.replaceTrack(nv); }
      R.stream.addTrack(nv);
      showSelf();
    } catch (e) {
      R.facing = prev; W().toast(camError(e));
      try { const rs = await getCam(prev, { audio: false }); const nv = rs.getVideoTracks()[0]; for (const pc of R.send.values()) { const s = pc.getSenders().find((x) => x.track && x.track.kind === 'video'); if (s) await s.replaceTrack(nv); } R.stream.addTrack(nv); showSelf(); } catch { /* */ }
    }
  }
  function toggleMic() {
    if (!R || !R.stream) return;
    const a = R.stream.getAudioTracks(); if (!a.length) return;
    a.forEach((t) => (t.enabled = !t.enabled)); $('#lrMic').textContent = a[0].enabled ? '🎤' : '🔇';
  }

  // ---------- détecteur de mensonge sur ma caméra ----------
  async function toggleLie() {
    if (!R || !R.stream) return W().toast(T('needCam'));
    if (R.lie) { stopLie(); socket.emit('live:lie', { id: R.id, on: false }); return; }
    const cur = R;
    $('#lrLieToggle').classList.add('on');
    const self = tileFor(R.self); self.lie.hidden = false; self.lieText.textContent = '…';
    try {
      const M = await import('/lie-engine.js');
      const lm = await M.loadLandmarker(1);
      if (R !== cur || !R.stream) { lm.close(); return; }
      const engine = M.createEngine({ onEvent: () => {
        socket.emit('live:lie_detected', { id: R.id }, (r) => { if (r && r.error && r.error !== 'cooldown' && r.error !== 'no_viewers') W().toast(W().errMsg({ code: r.error })); });
      } });
      R.lie = { lm, engine, raf: 0, last: -1, lastTs: 0, sent: 0, calib: false };
      const v = self.video;
      const loop = () => {
        if (!R || !R.lie) return;
        const L = R.lie; const now = performance.now();
        if (v.readyState >= 2 && v.currentTime !== L.last) {
          L.last = v.currentTime;
          const ts = Math.max(now, L.lastTs + 1); L.lastTs = ts;
          let feat = null;
          try {
            const res = lm.detectForVideo(v, ts);
            if (res.faceLandmarks && res.faceLandmarks.length) feat = M.extractFeatures(res.faceLandmarks[0], res.faceBlendshapes ? res.faceBlendshapes[0] : null, res.facialTransformationMatrixes ? res.facialTransformationMatrixes[0] : null, v.videoWidth, v.videoHeight);
          } catch {}
          const sec = now / 1000;
          if (feat && !L.calib) { engine.startCalibration(sec); L.calib = true; }
          engine.update(feat, sec);
          const state = engine.state(sec, !!feat);
          const info = { score: Math.round(engine.score), state, alerts: engine.alerts };
          paintLie(self, info);
          if (now - L.sent > 250) { L.sent = now; socket.emit('live:lie', { id: R.id, on: true, ...info }); }
        }
        L.raf = requestAnimationFrame(loop);
      };
      loop();
    } catch (e) { stopLie(); W().toast(T('detector') + ' : ' + (e.message || e)); }
  }
  function stopLie() {
    if (R && R.lie) { cancelAnimationFrame(R.lie.raf); try { R.lie.lm.close(); } catch {} R.lie = null; }
    $('#lrLieToggle').classList.remove('on');
    const t = R && R.tiles.get(R.self); if (t) { t.lie.hidden = true; t.box.classList.remove('alert'); }
  }
  function paintLie(t, { score, state, alerts }) {
    t.lie.hidden = false;
    t.lieFill.style.width = score + '%';
    t.lieText.textContent = (state === 'ALERTE MENSONGE' ? '🚨 MENSONGE DÉTECTÉ !' : state) + ' · ' + score + ' %' + (alerts ? ' · ' + alerts : '');
    t.box.classList.toggle('alert', state === 'ALERTE MENSONGE');
  }

  // ---------- interface ----------
  function syncButtons() {
    if (!R) return;
    $('#lrCamToggle').hidden = R.host;
    $('#lrCamToggle').textContent = R.stream ? '📷✕' : '📷';
    $('#lrCamToggle').title = R.stream ? T('camStop') : T('camStart');
    $('#lrCamCta').hidden = !!R.stream;
    for (const id of ['#lrCam', '#lrMic', '#lrLieToggle']) $(id).hidden = !R.stream;
    if (R.stream) { const a = R.stream.getAudioTracks(); $('#lrMic').textContent = (a.length && a[0].enabled) ? '🎤' : '🔇'; }
    $('#lrEnd').textContent = R.host ? T('end') : T('leave');
  }
  function counters() {
    $('#lrGiftTotal').textContent = '🎁 ' + R.gifts;
    $('#lrFines').textContent = '🚨 ' + R.fines;
    $('#lrStake').textContent = '💰 ' + R.stake;
    $('#lrViewers').textContent = '👥 ' + R.members.size;
  }
  function setMembers(list) {
    const prev = new Set(R.members.keys());
    R.members = new Map(list.map((m) => [m.sid, m]));
    for (const m of list) if (!prev.has(m.sid)) R.joinedAt.set(m.sid, performance.now());
    for (const [sid, m] of R.members) {
      if (sid === R.self) continue;
      if (m.cam) tileFor(sid); else { dropTile(sid); const pc = R.recv.get(sid); if (pc) { pc.close(); R.recv.delete(sid); } }
      if (m.cam && !R.joinedAt.has('cam:' + sid)) R.joinedAt.set('cam:' + sid, performance.now());
    }
    for (const sid of [...R.tiles.keys()]) if (!R.members.has(sid)) dropTile(sid);
    for (const [sid, t] of R.tiles) if (R.members.has(sid)) decorate(t, R.members.get(sid));
    counters();
  }
  function addChat(m) {
    const box = $('#lrChat'); const row = el('div', 'lr-msg' + (m.system ? ' sys' : '') + (m.kind ? ' ' + m.kind : ''));
    row.append(el('strong', '', m.user ? m.user.pseudo : ''), el('span', '', ' ' + m.text));
    box.appendChild(row); while (box.children.length > 60) box.firstChild.remove();
    box.scrollTop = box.scrollHeight;
  }
  function open(r, host, stream) {
    close();
    R = { id: r.live.id, self: r.self, host, live: r.live, members: new Map(), tiles: new Map(), send: new Map(), recv: new Map(), joinedAt: new Map(),
      stream: stream || null, facing: 'user', lie: null, relayTimer: null, gifts: r.live.gifts || 0, fines: r.live.fines || 0, stake: r.live.stake || 30 };
    $('#liveRoom').hidden = false; document.body.classList.add('no-scroll');
    $('#lrTitle').textContent = r.live.title; $('#lrHost').textContent = r.live.host.pseudo;
    $('#lrChat').textContent = ''; $('#lrGrid').textContent = '';
    setMembers(r.members || []);
    if (R.stream) showSelf();
    syncButtons(); counters();
    R.watch = setInterval(watchdog, 700);
    document.dispatchEvent(new CustomEvent('salon:open', { detail: { id: R.id, self: R.self, host, game: r.game || null, det: r.det || null } }));
    if (!host && r.game && r.game.phase !== 'done') W().toast('🎮 ' + T('gameInProgress') + ' ' + W().gameName(r.game.kind) + ' — ' + T('playNow'));
  }
  function close() {
    if (!R) return;
    stopLie();
    clearInterval(R.watch); clearInterval(R.relayTimer); stopAudioRelay();
    if (R.stream) R.stream.getTracks().forEach((t) => t.stop());
    for (const pc of [...R.send.values(), ...R.recv.values()]) pc.close();
    R = null; document.dispatchEvent(new CustomEvent('salon:close')); $('#liveRoom').hidden = true; document.body.classList.remove('no-scroll'); $('#lrGrid').textContent = '';
  }
  let starting = false;
  async function start(title, stake) {
    unlockAudio();
    if (starting) return;
    starting = true;
    let stream;
    try { stream = await getCam('user'); } catch (e) { starting = false; return W().toast(camError(e)); }
    socket.timeout(10000).emit('live:start', { title, stake }, (err, r) => {
      starting = false;
      if (err || !r || r.error) { stream.getTracks().forEach((t) => t.stop()); return W().toast(W().errMsg(r || { code: 'network' })); }
      open(r, true, stream);
    });
  }
  function join(l) {
    unlockAudio();
    socket.timeout(10000).emit('live:join', { id: l.id }, (err, r) => {
      if (err || !r || r.error) return W().toast(r && r.error === 'live_full' ? T('liveFull') : W().errMsg(r || { code: 'network' }));
      open(r, !!r.members.find((m) => m.sid === r.self && m.host), null);
    });
  }
  function endOrLeave() {
    if (!R) return;
    socket.emit(R.host ? 'live:end' : 'live:leave', { id: R.id }, () => {});
    close();
  }
  function tapHeart(x, y) {
    const h = el('span', 'tap-heart', '❤️'); h.style.left = x + 'px'; h.style.top = y + 'px'; h.style.setProperty('--dx', Math.round((Math.random() - 0.5) * 60) + 'px');
    document.body.appendChild(h); setTimeout(() => h.remove(), 1200);
  }
  function sendGift(toSid) {
    if (!R) return;
    const me = window.WA && window.WA.S.me;
    const seen = new Set();
    const recipients = [...R.members.entries()].filter(([sid, m]) => sid !== R.self && (!me || m.user.id !== me.id) && !seen.has(m.user.id) && seen.add(m.user.id))
      .map(([sid, m]) => ({ sid, user: m.user, host: m.host })).sort((a, b) => (b.host ? 1 : 0) - (a.host ? 1 : 0));
    // Seul dans le direct : on ouvre quand même le catalogue (consultation) — le toast seul restait caché derrière le Live.
    if (!recipients.length) return W().openGifts(() => {}, { recipients: [], browse: true });
    const def = toSid && recipients.some((x) => x.sid === toSid) ? toSid : recipients[0].sid;
    W().openGifts((x, to) => socket.emit('live:gift', { id: R.id, gift: x.id, to: to || def }, (r) => { if (!r || r.error) return W().toast(W().errMsg({ code: r ? r.error : 'network' })); if (r.stats) W().setStats(r.stats); }), { recipients, to: def });
  }
  // Effets modernes : fleurs (pluie de pétales), skins (effet plein écran + aura), avatars (cadre animé).
  function giftFx(m, name) {
    const fx = $('#lrFx');
    if (m.cat === 'skins' && m.skin) {
      const o = el('div', 'stage-skin stage-skin-' + m.skin); o.append(el('div', 'ss-ring'), el('div', 'ss-title', m.emoji + ' ' + name), el('div', 'ss-sub', '→ ' + m.to.pseudo));
      fx.appendChild(o); setTimeout(() => o.remove(), 3600); W().burst(m.emoji, 8, fx);
    } else if (m.cat === 'avatars' && m.frame) {
      const o = el('div', 'stage-frame frame-' + m.frame); const av = window.WA.avatar(m.to, 'lg'); av.classList.add('has-frame', 'frame-' + m.frame);
      o.append(av, el('div', 'ss-title', m.emoji + ' ' + name), el('div', 'ss-sub', m.to.pseudo));
      fx.appendChild(o); setTimeout(() => o.remove(), 3600); W().burst('✨', 10, fx);
    } else if (m.cat === 'flowers') {
      W().bigGift(m.emoji, m.from.pseudo + ' → ' + m.to.pseudo + ' · ' + name, fx);
      const n = m.fx === 'petals' || m.fx === 'lotus' ? 26 : 12;
      for (let i = 0; i < n; i++) { const p = el('span', 'petal', m.fx === 'lotus' ? '🪷' : i % 3 ? '🌸' : m.emoji); p.style.left = Math.random() * 100 + '%'; p.style.animationDelay = (Math.random() * 1.6) + 's'; p.style.fontSize = (16 + Math.random() * 20) + 'px'; fx.appendChild(p); setTimeout(() => p.remove(), 4800); }
    } else W().bigGift(m.emoji, m.from.pseudo + ' → ' + m.to.pseudo + ' ' + m.emoji, fx);
    const t = R.tiles.get(m.toSid); if (t) { t.box.classList.add('gifted'); setTimeout(() => t.box.classList.remove('gifted'), 2200); }
  }
  function paybackOverlay(p) {
    const o = el('div', 'payback');
    o.append(el('div', 'pb-title', '🚨 MENSONGE !'), el('div', 'pb-text', p.liar.pseudo + ' ' + T('paysBack') + ' ' + p.total + ' 🪙 ' + T('toViewers')));
    if (p.shares.length) o.appendChild(el('div', 'pb-shares', p.shares.map((s) => '+' + s.coins + ' 🪙 ' + (s.pseudo || '')).join(' · ')));
    $('#lrFx').appendChild(o); setTimeout(() => o.remove(), 4200);
    W().burst('🪙', 16, $('#lrFx'));
    const t = R.tiles.get(p.sid); if (t) { t.box.classList.add('fined'); setTimeout(() => t.box.classList.remove('fined'), 2500); }
  }

  function bind(s) {
    socket = s;
    s.on('rtc', (m) => onRtc(m).catch(() => {}));
    s.on('live:members', (m) => { if (R && R.id === m.id) { R.gifts = m.gifts; R.fines = m.fines; R.stake = m.stake; setMembers(m.members); } });
    s.on('live:joined', ({ id, sid }) => { if (R && R.id === id && R.stream) setTimeout(() => sendTo(sid).catch(() => {}), 300); });
    s.on('live:left', ({ id, sid }) => {
      if (!R || R.id !== id) return;
      for (const map of [R.send, R.recv]) { const pc = map.get(sid); if (pc) { pc.close(); map.delete(sid); } }
      dropTile(sid);
    });
    s.on('live:need-relay', ({ id }) => { if (R && R.id === id) startRelay(); });
    s.on('live:audio', onRelayAudio);
    s.on('live:frame', ({ id, sid, img }) => {
      if (!R || R.id !== id) return;
      const m = R.members.get(sid); if (!m || !m.cam) return;
      const t = tileFor(sid); t.relayAt = performance.now();
      if (!t.rtc) { t.img.src = img; t.img.hidden = false; t.status.textContent = ''; t.box.classList.add('via-relay'); }
    });
    s.on('live:chat', (m) => {
      if (!R || R.id !== m.id) return;
      if (m.system === 'joined') addChat({ user: m.user, text: T('joined'), system: true });
      else if (m.system === 'game') addChat({ user: m.user, text: T('lgStarted') + ' ' + W().gameName(m.game) + ' 🎮', system: true, kind: 'game' });
      else if (m.system === 'detector') addChat({ user: m.user, text: '🔍 ' + (m.target ? m.target.pseudo : '') + ' ' + T('detChat') + ' ' + (m.verdict === 'lie' ? '🚨 ' + T('detLie') : '✅ ' + T('detTruth')) + ' ' + m.pct + ' %' + (m.question ? ' — « ' + m.question + ' »' : ''), system: true, kind: m.verdict === 'lie' ? 'fine' : 'game' });
      else if (m.system === 'heart') addChat({ user: m.user, text: W().pick({ fr: 'a envoyé son cœur en direct ! 💖', ar: 'أرسل قلبه مباشرة! 💖' }), system: true, kind: 'game' });
      else if (m.system === 'payback') addChat({ user: m.user, text: T('paysBack') + ' ' + m.total + ' 🪙 ' + T('toViewers') + ' 🚨', system: true, kind: 'fine' });
      else addChat(m);
    });
    s.on('live:game:awards', (m) => {
      if (!R || R.id !== m.id || !m.awards) return;
      addChat({ user: null, text: '🏆 ' + T('gameAwards') + ' ' + m.awards.map((a) => (a.win ? '👑 ' : '') + (a.pseudo || '') + ' +' + a.pts).join(' · ') + ' ' + T('pts'), system: true, kind: 'game' });
    });
    s.on('live:react', (m) => { if (R && R.id === m.id) W().burst(m.emoji, 3, $('#lrFx')); });
    s.on('live:gift', (m) => {
      if (!R || R.id !== m.id) return;
      R.gifts = m.total; counters();
      const name = m.name ? W().pick(m.name) : m.emoji;
      giftFx(m, name);
      const verb = m.cat === 'skins' ? T('sentSkin') : m.cat === 'avatars' ? T('sentFrame') : T('sentGift');
      addChat({ user: m.from, text: verb + ' ' + m.emoji + ' ' + name + ' → ' + m.to.pseudo + ' (' + m.cost + ' 🪙)', kind: 'gift gift-' + (m.cat || 'classic') });
    });
    s.on('live:lie', (m) => {
      if (!R || R.id !== m.id || m.sid === R.self) return;
      const t = R.tiles.get(m.sid); if (!t) return;
      if (!m.on) { t.lie.hidden = true; t.box.classList.remove('alert'); return; }
      paintLie(t, m);
    });
    s.on('live:payback', (p) => {
      if (!R || R.id !== p.id) return;
      R.fines = p.fines; counters(); paybackOverlay(p);
      const me = window.WA && window.WA.S.me;
      const mine = me && p.shares.find((x) => x.uid === me.id);
      if (mine) W().toast('🪙 +' + mine.coins + ' — ' + p.liar.pseudo + ' ' + T('paidYou'));
    });
    s.on('live:ended', ({ id }) => { if (R && R.id === id && !R.host) { W().toast(T('ended')); close(); } });
  }
  function init() {
    $('#lrEnd').addEventListener('click', endOrLeave);
    $('#lrForm').addEventListener('submit', (e) => { e.preventDefault(); const i = $('#lrInput'); const text = i.value.trim(); if (!R || !text) return; i.value = ''; socket.emit('live:chat', { id: R.id, text }, (r) => { if (r && r.error) W().toast(W().errMsg({ code: r.error })); }); });
    $('#lrGift').addEventListener('click', () => sendGift(null));
    // Toucher l'écran du direct = ❤️ (comme TikTok Live) : cœur flottant à l'endroit touché + réaction diffusée (points avec leur cooldown serveur).
    const NO_TAP = 'button, a, input, textarea, select, label, dialog, form, .lr-top, .lr-counters, .lr-side, .lr-bottom, .lr-game, .lr-game-picker, .lr-floats, .lr-reacts, .lr-chat, .har-hud, .payback';
    let lastTap = 0;
    $('#liveRoom').addEventListener('click', (e) => {
      unlockAudio();
      if (!R || e.defaultPrevented || (e.target.closest && e.target.closest(NO_TAP))) return;
      tapHeart(e.clientX, e.clientY);
      const now = Date.now(); if (now - lastTap < 250) return; lastTap = now;
      socket.emit('live:react', { id: R.id, emoji: '❤️' }, () => {}); // erreurs (limite / cooldown) ignorées en silence
    });
    $('#lrCam').addEventListener('click', switchCam);
    $('#lrMic').addEventListener('click', toggleMic);
    $('#lrLieToggle').addEventListener('click', toggleLie);
    $('#lrCamToggle').addEventListener('click', () => (R && R.stream ? camOff() : camOn()));
    $('#lrCamCta').addEventListener('click', () => { camOn(); });
    const rx = $('#lrReacts');
    ['😂', '😮', '🔥', '👏', '🕵️'].forEach((e) => { const b = el('button', 'react', e); b.type = 'button'; b.addEventListener('click', () => R && socket.emit('live:react', { id: R.id, emoji: e }, () => {})); rx.appendChild(b); });
    window.addEventListener('beforeunload', () => { if (R && socket) socket.emit(R.host ? 'live:end' : 'live:leave', { id: R.id }); });
  }
  window.Salon = { bind, start, join, close, init, ensureCam: camOn, refreshRelayAudio, unlockAudio, get state() { return R; }, get socket() { return socket; } };
})();
