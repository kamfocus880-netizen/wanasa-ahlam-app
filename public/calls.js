'use strict';
// Watine — appels vocaux et vidéo (individuels et de groupe) : WebRTC en maillage, négociation « parfaite »,
// écran d'appel luxe (verre dépoli + or), sonnerie / tonalité de retour, minuteur, micro, caméra, caméra avant/arrière,
// haut-parleur, passage vocal → vidéo, ajout de participant, bulle flottante (PiP), journal d'appel et sons de notification.
(() => {
  const WA = () => window.WA;
  const lang = () => (WA() && WA().S && WA().S.lang) || localStorage.getItem('wa_lang') || 'ar';
  const TX = {
    voiceCall: { fr: 'Appel vocal', ar: 'مكالمة صوتية' }, videoCall: { fr: 'Appel vidéo', ar: 'مكالمة فيديو' },
    groupVoice: { fr: 'Appel vocal de groupe', ar: 'مكالمة صوتية جماعية' }, groupVideo: { fr: 'Appel vidéo de groupe', ar: 'مكالمة فيديو جماعية' },
    calling: { fr: 'Appel en cours…', ar: 'جارٍ الاتصال…' }, ringing: { fr: 'Ça sonne…', ar: 'يرنّ…' }, connecting: { fr: 'Connexion…', ar: 'جارٍ الربط…' },
    incomingVoice: { fr: 'Appel vocal entrant', ar: 'مكالمة صوتية واردة' }, incomingVideo: { fr: 'Appel vidéo entrant', ar: 'مكالمة فيديو واردة' },
    accept: { fr: 'Répondre', ar: 'رد' }, acceptVideo: { fr: 'Vidéo', ar: 'فيديو' }, decline: { fr: 'Refuser', ar: 'رفض' }, cancel: { fr: 'Annuler', ar: 'إلغاء' },
    end: { fr: 'Raccrocher', ar: 'إنهاء' }, mic: { fr: 'Micro', ar: 'الميكروفون' }, muted: { fr: 'Muet', ar: 'صامت' }, cam: { fr: 'Caméra', ar: 'الكاميرا' },
    flip: { fr: 'Retourner', ar: 'تبديل' }, speaker: { fr: 'Haut-parleur', ar: 'مكبر الصوت' }, earpiece: { fr: 'Écouteur', ar: 'سماعة' },
    add: { fr: 'Ajouter', ar: 'إضافة' }, minimize: { fr: 'Réduire', ar: 'تصغير' }, addTitle: { fr: 'Ajouter à l’appel', ar: 'إضافة إلى المكالمة' },
    noOne: { fr: 'Personne d’autre à ajouter', ar: 'لا يوجد أحد آخر لإضافته' }, invited: { fr: 'Invitation envoyée', ar: 'تم إرسال الدعوة' },
    busy: { fr: 'Occupé : déjà en appel', ar: 'مشغول: في مكالمة أخرى' }, noAnswer: { fr: 'Pas de réponse', ar: 'لا يوجد رد' }, declined: { fr: 'Appel refusé', ar: 'تم رفض المكالمة' },
    ended: { fr: 'Appel terminé', ar: 'انتهت المكالمة' }, left: { fr: 'a raccroché', ar: 'أنهى المكالمة' }, joinedT: { fr: 'a rejoint l’appel', ar: 'انضم إلى المكالمة' },
    declinedBy: { fr: 'a refusé', ar: 'رفض' }, inCall: { fr: 'Vous êtes déjà en appel', ar: 'أنت في مكالمة بالفعل' }, noMedia: { fr: 'Micro / caméra indisponible ou refusé', ar: 'الميكروفون / الكاميرا غير متاحة أو مرفوضة' },
    missedFrom: { fr: 'Appel manqué', ar: 'مكالمة فائتة' }, callBack: { fr: 'Rappeler', ar: 'معاودة الاتصال' }, reconnecting: { fr: 'Reconnexion…', ar: 'إعادة الاتصال…' },
    answeredElsewhere: { fr: 'Répondu sur un autre appareil', ar: 'تم الرد من جهاز آخر' }, group: { fr: 'de groupe', ar: 'جماعية' },
    missed: { fr: 'manqué', ar: 'فائتة' }, refused: { fr: 'refusé', ar: 'مرفوضة' }, occupied: { fr: 'occupé', ar: 'مشغول' }, outNoAnswer: { fr: 'pas de réponse', ar: 'لا رد' },
    soundOn: { fr: 'Sons activés', ar: 'الأصوات مفعّلة' },
    answering: { fr: 'Réponse…', ar: 'جارٍ الرد…' }, relayMode: { fr: 'Relais', ar: 'مرحّل' }, switchingRelay: { fr: 'Relais sécurisé…', ar: 'جارٍ التحويل للمرحّل…' }, connFailed: { fr: 'Connexion impossible', ar: 'تعذر الاتصال' }, retry: { fr: 'Réessayer', ar: 'إعادة المحاولة' },
    voice: { fr: 'Voix', ar: 'الصوت' }, voiceTitle: { fr: 'Changer ma voix', ar: 'تغيير صوتي' }, voiceHint: { fr: 'Votre voix est transformée en direct pour tout l’appel', ar: 'يتغيّر صوتك مباشرة لكل من في المكالمة' }, close: { fr: 'Fermer', ar: 'إغلاق' }, noVoiceFx: { fr: 'Effet de voix indisponible sur cet appareil', ar: 'تأثير الصوت غير متاح على هذا الجهاز' },
  };
  const P = (k) => (TX[k] && (TX[k][lang()] || TX[k].fr)) || k;
  const toast = (m) => { try { WA().toast(m); } catch { /* */ } };
  const ICONS = {
    voiceFx: '<path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z"/><path d="M19 11a7 7 0 0 1-14 0"/><path d="M12 18v3"/><path d="M20.5 3.5l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6z"/><path d="M3.5 2.5l.5 1 1 .5-1 .5-.5 1-.5-1-1-.5 1-.5z"/>',
    phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/>',
    hangup: '<path d="M10.7 13.3a16 16 0 0 0 2.6 2l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2v3a2 2 0 0 1-2.2 2A19.8 19.8 0 0 1 5.3 13.6" transform="rotate(135 12 12)"/><path d="M8.6 10.6a19.6 19.6 0 0 1-1.9-3.9 2 2 0 0 1 .5-2.1L8.5 3.3" transform="rotate(135 12 12)"/>',
    video: '<path d="m16 13 5.2 3.5a.5.5 0 0 0 .8-.4V7.9a.5.5 0 0 0-.8-.4L16 11"/><rect x="2" y="6" width="14" height="12" rx="2"/>',
    videoOff: '<path d="M10.7 6H14a2 2 0 0 1 2 2v3.3l1 1L22 8v8"/><path d="M16 16a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h2"/><path d="m2 2 20 20"/>',
    mic: '<rect x="9" y="2" width="6" height="13" rx="3"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" x2="12" y1="19" y2="22"/>',
    micOff: '<line x1="2" x2="22" y1="2" y2="22"/><path d="M18.9 13.4A7 7 0 0 0 19 12v-2"/><path d="M5 10v2a7 7 0 0 0 12 5"/><path d="M15 9.3V5a3 3 0 0 0-5.7-1.3"/><path d="M9 9v3a3 3 0 0 0 5.1 2.1"/><line x1="12" x2="12" y1="19" y2="22"/>',
    flip: '<path d="M11 19H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5"/><path d="M13 5h7a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-5"/><circle cx="12" cy="12" r="3"/><path d="m18 22-3-3 3-3"/><path d="m6 2 3 3-3 3"/>',
    speaker: '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a10 10 0 0 1 0 14"/>',
    speakerLow: '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/>',
    userPlus: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><line x1="19" x2="19" y1="8" y2="14"/><line x1="22" x2="16" y1="11" y2="11"/>',
    minimize: '<polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" x2="21" y1="10" y2="3"/><line x1="3" x2="10" y1="21" y2="14"/>',
    x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    missed: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/><line x1="22" x2="16" y1="2" y2="8"/><line x1="16" x2="22" y1="2" y2="8"/>',
  };
  const NS = 'http://www.w3.org/2000/svg';
  function svg(name) {
    const s = document.createElementNS(NS, 'svg');
    for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false', class: 'wi wi-' + name })) s.setAttribute(k, v);
    s.innerHTML = ICONS[name] || ''; return s;
  }
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const $ = (s, r = document) => r.querySelector(s);
  const fmtDur = (ms) => { const s = Math.max(0, Math.round((ms || 0) / 1000)); const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const x = s % 60; const p = (n) => String(n).padStart(2, '0'); return h ? h + ':' + p(m) + ':' + p(x) : m + ':' + p(x); };
  const me = () => (WA() && WA().S && WA().S.me) || null;
  const avatarOf = (u, cls) => { try { return WA().avatar(u || {}, cls || ''); } catch { return el('div', 'avatar ' + (cls || ''), ((u && u.pseudo) || '?').slice(0, 1)); } };

  // ---------- sons (Web Audio : aucun fichier à télécharger) ----------
  const Snd = (() => {
    let ctx = null; let loop = null; let vib = null;
    const ac = () => { try { if (!ctx) { const A = window.AudioContext || window.webkitAudioContext; if (!A) return null; ctx = new A(); } if (ctx.state === 'suspended') ctx.resume().catch(() => {}); } catch { return null; } return ctx; };
    function tone(freqs, dur, vol = 0.16, at = 0, type = 'sine') {
      const c = ac(); if (!c) return;
      const t0 = c.currentTime + at; const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + 0.02); g.gain.setValueAtTime(vol, t0 + Math.max(0.03, dur - 0.06)); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      g.connect(c.destination);
      for (const f of freqs) { const o = c.createOscillator(); o.type = type; o.frequency.value = f; o.connect(g); o.start(t0); o.stop(t0 + dur + 0.03); }
    }
    const ringOnce = () => { [[659, 0], [784, 0.16], [988, 0.32], [1319, 0.48]].forEach(([f, t]) => tone([f], 0.2, 0.18, t, 'triangle')); [[659, 1.1], [784, 1.26], [988, 1.42], [1319, 1.58]].forEach(([f, t]) => tone([f], 0.2, 0.18, t, 'triangle')); };
    const backOnce = () => tone([440, 480], 1.5, 0.06);
    const stop = () => { clearInterval(loop); loop = null; clearInterval(vib); vib = null; try { if (navigator.vibrate) navigator.vibrate(0); } catch { /* */ } };
    function start(kind) {
      stop();
      if (kind === 'ring') { ringOnce(); loop = setInterval(ringOnce, 3000); try { if (navigator.vibrate) { navigator.vibrate([500, 250, 500]); vib = setInterval(() => navigator.vibrate([500, 250, 500]), 3000); } } catch { /* */ } }
      else if (kind === 'back') { backOnce(); loop = setInterval(backOnce, 4000); }
    }
    const muted = () => localStorage.getItem('wa_sound_off') === '1';
    const ding = () => { if (muted()) return; tone([880], 0.09, 0.12); tone([1320], 0.16, 0.1, 0.09); };
    const endTone = () => { tone([520], 0.16, 0.1); tone([390], 0.24, 0.1, 0.18); };
    const busyTone = () => { [0, 0.5, 1].forEach((t) => tone([480, 620], 0.25, 0.07, t)); };
    ['pointerdown', 'keydown', 'touchstart'].forEach((ev) => document.addEventListener(ev, () => ac(), { passive: true, capture: true }));
    return { start, stop, ding, endTone, busyTone, unlock: ac };
  })();

  // ---------- état ----------
  let socket = null;
  let ICE = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302', 'stun:stun.cloudflare.com:3478', 'stun:global.stun.twilio.com:3478'] }] };
  let iceLoaded = false; let iceProm = null;
  let C = null;        // appel en cours
  let incoming = null; // appel qui sonne
  let busyStart = false; let busyAccept = false; let accepting = false;
  let ui = null; let bubble = null;
  function loadIce(maxWaitMs = 0) {
    if (!iceLoaded && !iceProm) {
      iceProm = Promise.resolve().then(() => WA().api('GET', '/api/ice')).then((r) => {
        if (r && Array.isArray(r.iceServers) && r.iceServers.length) ICE = { iceServers: r.iceServers };
        iceLoaded = true;
      }).catch(() => {}).finally(() => { iceProm = null; });
    }
    if (!maxWaitMs || iceLoaded || !iceProm) return Promise.resolve();
    return Promise.race([iceProm, new Promise((r) => setTimeout(r, maxWaitMs))]);
  }

  async function getMedia(video, facing) {
    const md = navigator.mediaDevices;
    if (!md || !md.getUserMedia) { const e = new Error('nomedia'); e.name = 'NotSupportedError'; throw e; }
    const audio = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
    if (!video) return md.getUserMedia({ audio });
    try { return await md.getUserMedia({ audio, video: { facingMode: facing || 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24, max: 30 } } }); }
    catch (e) { if (e && e.name === 'NotAllowedError') throw e; return md.getUserMedia({ audio }); }
  }
  const emit = (ev, data) => new Promise((res) => { if (!socket || !socket.connected) return res({ error: 'network' }); socket.emit(ev, data, (r) => res(r || {})); setTimeout(() => res({ error: 'network' }), 12000); });
  const userName = (uid) => { if (!C) return '—'; const p = (C.summary.parts || []).find((x) => x.uid === uid); return (p && p.user && p.user.pseudo) || '—'; };
  const closeSysNotif = (id) => { try { if (navigator.serviceWorker) navigator.serviceWorker.ready.then((r) => r.getNotifications({ tag: 'watine-call-' + id })).then((ns) => ns.forEach((n) => n.close())).catch(() => {}); } catch { /* */ } };

  // ---------- WebRTC (maillage, négociation parfaite) ----------
  function send(to, data) { if (socket && C) socket.emit('call:signal', { id: C.id, to, data }); }
  function addLocalTracks(pr) {
    if (pr.tracksAdded || !C || !C.local) return; pr.tracksAdded = true;
    for (const t of C.local.getTracks()) pr.pc.addTrack(t.kind === 'audio' && C.fx ? C.fx.proc.track : t, C.local);
  }
  const isPeerConnected = (pr) => !!(pr && (pr.rtcConnected || pr.relayActive));
  const isCallConnected = () => !!(C && [...C.peers.values()].some(isPeerConnected));
  const isRelayMode = () => !!(C && [...C.peers.values()].some((p) => p.relayActive && !p.rtcConnected));
  function callStatusText() {
    if (!C) return '';
    if (C.mode === 'outgoing') return P('ringing');
    if (C.connectedAt) return fmtDur(Date.now() - C.connectedAt);
    if ([...C.peers.values()].some((p) => p.failed)) return P('connFailed');
    return P('connecting');
  }
  function clearPeerTimers(pr) { clearTimeout(pr.iceRetryTimer); clearTimeout(pr.relayTimer); pr.iceRetryTimer = null; pr.relayTimer = null; }
  function markConnected(pr) {
    if (!C) return;
    pr.failed = false;
    Snd.stop();
    if (!C.connectedAt) C.connectedAt = Date.now();
  }

  // ---------- Relais média de secours autorisé (WebSocket / Socket.IO sur le serveur Watine) ----------
  let relayOutCtx = null;
  let relaySender = null;
  function unlockRelayAudio() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
      if (!relayOutCtx || relayOutCtx.state === 'closed') relayOutCtx = new AC();
      if (relayOutCtx.state === 'suspended') relayOutCtx.resume().catch(() => {});
      return relayOutCtx;
    } catch { return null; }
  }
  function activeAudioTrack() {
    if (!C) return null;
    if (C.fx && C.fx.proc && C.fx.proc.track && C.fx.proc.track.readyState === 'live') return C.fx.proc.track;
    return (C.local && C.local.getAudioTracks()[0]) || null;
  }
  function sendRelayState(to, active) { if (socket && C) socket.emit('call:relay-state', { id: C.id, to, active: !!active }); }
  function startRelayFor(pr) {
    if (!C || !pr || pr.rtcConnected || pr.relayActive) return;
    clearPeerTimers(pr);
    pr.relayActive = true; pr.net = 'relay';
    markConnected(pr);
    sendRelayState(pr.sid, true);
    ensureRelaySender();
    render();
  }
  function maybeStopRelaySender() { if (!isRelayMode()) stopRelaySender(); }
  function stopRelaySender() {
    if (!relaySender) return;
    const r = relaySender; relaySender = null;
    clearInterval(r.vidTimer);
    try { if (r.proc) { r.proc.onaudioprocess = null; r.proc.disconnect(); } } catch { /* */ }
    try { if (r.src) r.src.disconnect(); } catch { /* */ }
    try { if (r.zero) r.zero.disconnect(); } catch { /* */ }
    try { if (r.ctx) r.ctx.close(); } catch { /* */ }
    try { if (r.capVid) { r.capVid.srcObject = null; } } catch { /* */ }
  }
  function refreshRelayAudioSource() {
    if (!relaySender || !C) return;
    const track = activeAudioTrack(); if (!track || track === relaySender.track) return;
    try { if (relaySender.src) relaySender.src.disconnect(); } catch { /* */ }
    try {
      relaySender.src = relaySender.ctx.createMediaStreamSource(new MediaStream([track]));
      relaySender.src.connect(relaySender.proc);
      relaySender.track = track;
    } catch { /* */ }
  }
  function ensureRelaySender() {
    if (!C || relaySender) return;
    const r = { ctx: null, src: null, proc: null, zero: null, track: null, vidTimer: null, capVid: null, canvas: null, busyVid: false };
    relaySender = r;
    const AC = window.AudioContext || window.webkitAudioContext;
    const track = activeAudioTrack();
    if (AC && track) {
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
          if (!C || !socket || !socket.connected || !C.mic || !isRelayMode()) return;
          const inp = ev.inputBuffer.getChannelData(0);
          const len = Math.floor(inp.length / step);
          const pcm = new Int16Array(len);
          for (let i = 0; i < len; i++) {
            const v = Math.max(-1, Math.min(1, inp[i * step]));
            pcm[i] = v < 0 ? v * 32768 : v * 32767;
          }
          socket.emit('call:relay-audio', { id: C.id, pcm: pcm.buffer, sr: outSr });
        };
        src.connect(proc); proc.connect(zero); zero.connect(ctx.destination);
        r.ctx = ctx; r.src = src; r.proc = proc; r.zero = zero; r.track = track;
      } catch { /* pas d'AudioContext */ }
    }
    const cvs = document.createElement('canvas');
    if (cvs && typeof cvs.getContext === 'function') {
      r.canvas = cvs;
      r.vidTimer = setInterval(() => {
        if (!C || !socket || !socket.connected || !C.cam || !isRelayMode() || r.busyVid) return;
        const vTrack = C.local && C.local.getVideoTracks()[0];
        if (!vTrack || vTrack.readyState !== 'live' || !vTrack.enabled) return;
        let v = C.selfEl;
        if (!v) {
          if (!r.capVid) { r.capVid = el('video'); r.capVid.muted = true; r.capVid.playsInline = true; r.capVid.srcObject = C.local; r.capVid.play().catch(() => {}); }
          v = r.capVid;
        }
        if (!v || !v.videoWidth || !v.videoHeight) return;
        const w = 320; const h = Math.max(120, Math.round((v.videoHeight / v.videoWidth) * w));
        cvs.width = w; cvs.height = h;
        const g = cvs.getContext('2d'); if (!g) return;
        try { g.drawImage(v, 0, 0, w, h); } catch { return; }
        r.busyVid = true;
        if (typeof cvs.toBlob === 'function') {
          cvs.toBlob((blob) => {
            if (!blob || !C || !socket || !socket.connected) { r.busyVid = false; return; }
            blob.arrayBuffer().then((ab) => { if (C && socket && socket.connected && isRelayMode()) socket.emit('call:relay-video', { id: C.id, frame: ab, w, h }); }).catch(() => {}).finally(() => { r.busyVid = false; });
          }, 'image/jpeg', 0.55);
        } else { r.busyVid = false; }
      }, 180);
    }
  }
  function onRelayState(m) {
    if (!C || !m || m.id !== C.id || !m.from) return;
    const pr = C.peers.get(m.from) || makePeer({ sid: m.from, uid: m.uid, user: { pseudo: userName(m.uid) } }, false);
    if (m.active && !pr.rtcConnected) {
      if (!pr.relayActive) { pr.relayActive = true; pr.net = 'relay'; clearPeerTimers(pr); markConnected(pr); ensureRelaySender(); render(); }
    } else if (!m.active && pr.rtcConnected) {
      pr.relayActive = false; maybeStopRelaySender(); render();
    }
  }
  function onRelayAudio(m) {
    if (!C || !m || m.id !== C.id || !m.from || !m.pcm) return;
    const pr = C.peers.get(m.from); if (!pr || pr.rtcConnected) return;
    const first = !pr.relayActive;
    pr.relayActive = true; pr.net = 'relay'; pr.relayAudioRx = (pr.relayAudioRx || 0) + 1;
    if (first) { clearPeerTimers(pr); markConnected(pr); ensureRelaySender(); render(); }
    const ctx = unlockRelayAudio(); if (!ctx) return;
    try {
      const bytes = m.pcm instanceof ArrayBuffer ? m.pcm : (m.pcm.buffer ? m.pcm.buffer.slice(m.pcm.byteOffset, m.pcm.byteOffset + m.pcm.byteLength) : null);
      if (!bytes || bytes.byteLength < 2) return;
      const pcm = new Int16Array(bytes);
      const sr = Math.max(8000, Math.min(48000, Number(m.sr) || 16000));
      const ab = ctx.createBuffer(1, pcm.length, sr);
      const ch = ab.getChannelData(0);
      for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i] / 32768;
      if (!pr.relayGain || pr.relayGain.context !== ctx) { pr.relayGain = ctx.createGain(); pr.relayGain.connect(ctx.destination); }
      pr.relayGain.gain.value = C.vol != null ? C.vol : 1;
      const src = ctx.createBufferSource(); src.buffer = ab; src.connect(pr.relayGain);
      const now = ctx.currentTime;
      if (!pr.nextPlayTime || pr.nextPlayTime < now || pr.nextPlayTime > now + 0.35) pr.nextPlayTime = now + 0.04;
      src.start(pr.nextPlayTime);
      pr.nextPlayTime += ab.duration;
    } catch { /* */ }
  }
  function onRelayVideo(m) {
    if (!C || !m || m.id !== C.id || !m.from || !m.frame) return;
    const pr = C.peers.get(m.from); if (!pr || pr.rtcConnected) return;
    const hadVid = !!pr.relayUrl;
    pr.relayActive = true; pr.net = 'relay'; pr.cam = true; pr.relayVideoRx = (pr.relayVideoRx || 0) + 1;
    if (!C.connectedAt) { clearPeerTimers(pr); markConnected(pr); ensureRelaySender(); }
    try {
      const blob = new Blob([m.frame], { type: 'image/jpeg' });
      const url = URL.createObjectURL(blob);
      const old = pr.relayUrl; pr.relayUrl = url;
      if (pr.relayImg) pr.relayImg.src = url;
      if (old) setTimeout(() => { try { URL.revokeObjectURL(old); } catch { /* */ } }, 400);
      if (!hadVid) render();
    } catch { /* */ }
  }

  function makePeer(info, initiator) {
    let pr = C.peers.get(info.sid); if (pr) return pr;
    const pc = new RTCPeerConnection(ICE);
    pr = { sid: info.sid, uid: info.uid, user: info.user || { pseudo: userName(info.uid) }, mic: info.mic !== false, cam: !!info.cam, pc, polite: String(C.self) < String(info.sid), makingOffer: false, ignoreOffer: false, stream: new MediaStream(), pendingIce: [], tracksAdded: false, net: 'new', rtcConnected: false, relayActive: false, relayAudioRx: 0, relayVideoRx: 0, relayImg: null, relayUrl: null, relayGain: null, nextPlayTime: 0, sigQ: Promise.resolve(), iceRetryTimer: null, relayTimer: null, failed: false };
    C.peers.set(info.sid, pr);
    pc.ontrack = (ev) => { const t = ev.track; if (!pr.stream.getTracks().includes(t)) pr.stream.addTrack(t); t.onunmute = () => render(); t.onended = () => { try { pr.stream.removeTrack(t); } catch { /* */ } render(); }; render(); };
    pc.onicecandidate = (ev) => { if (ev.candidate) send(pr.sid, { candidate: ev.candidate }); };
    pc.onnegotiationneeded = async () => { try { pr.makingOffer = true; await pc.setLocalDescription(); send(pr.sid, { description: pc.localDescription }); } catch (e) { /* */ } finally { pr.makingOffer = false; } };
    const onState = () => {
      pr.net = pc.iceConnectionState || pc.connectionState || 'new';
      if (pc.connectionState === 'connected' || pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
        pr.rtcConnected = true; clearPeerTimers(pr); markConnected(pr);
        if (pr.relayActive) { pr.relayActive = false; sendRelayState(pr.sid, false); maybeStopRelaySender(); }
      } else if (pc.iceConnectionState === 'failed' || pc.connectionState === 'failed') {
        if (!pr.rtcConnected) startRelayFor(pr);
      }
      render();
    };
    pc.oniceconnectionstatechange = onState;
    pc.onconnectionstatechange = onState;
    pr.iceRetryTimer = setTimeout(() => { if (C && C.peers.get(pr.sid) === pr && !pr.rtcConnected && !pr.relayActive) { try { if (pc.restartIce) pc.restartIce(); } catch { /* */ } } }, 2500);
    pr.relayTimer = setTimeout(() => { if (C && C.peers.get(pr.sid) === pr && !pr.rtcConnected && !pr.relayActive) startRelayFor(pr); }, 4500);
    if (initiator) addLocalTracks(pr);
    return pr;
  }
  function freePeer(pr) {
    clearPeerTimers(pr);
    try { pr.pc.close(); } catch { /* */ }
    if (pr.audioEl) { pr.audioEl.srcObject = null; pr.audioEl.remove(); }
    if (pr.videoEl) { pr.videoEl.srcObject = null; pr.videoEl.remove(); }
    if (pr.relayImg) { pr.relayImg.remove(); pr.relayImg = null; }
    if (pr.relayUrl) { try { URL.revokeObjectURL(pr.relayUrl); } catch { /* */ } pr.relayUrl = null; }
    if (pr.relayGain) { try { pr.relayGain.disconnect(); } catch { /* */ } pr.relayGain = null; }
  }
  function dropPeer(sid) { const pr = C && C.peers.get(sid); if (!pr) return; freePeer(pr); C.peers.delete(sid); maybeStopRelaySender(); render(); }
  function onSignal(m) {
    if (!C || !m || m.id !== C.id || !m.data) return Promise.resolve();
    const pr = C.peers.get(m.from) || makePeer({ sid: m.from, uid: m.uid, user: { pseudo: userName(m.uid) } }, false);
    pr.sigQ = pr.sigQ.then(() => handleSignal(pr, m)).catch(() => {});
    return pr.sigQ;
  }
  async function handleSignal(pr, m) {
    if (!C || C.peers.get(pr.sid) !== pr) return;
    const pc = pr.pc; const d = m.data;
    try {
      if (d.description) {
        const collision = d.description.type === 'offer' && (pr.makingOffer || pc.signalingState !== 'stable');
        pr.ignoreOffer = !pr.polite && collision;
        if (pr.ignoreOffer) return;
        await pc.setRemoteDescription(d.description);
        if (d.description.type === 'offer') { addLocalTracks(pr); await pc.setLocalDescription(); send(pr.sid, { description: pc.localDescription }); }
        for (const c of pr.pendingIce.splice(0)) await pc.addIceCandidate(c).catch(() => {});
      } else if (d.candidate) {
        if (!pc.remoteDescription) { pr.pendingIce.push(d.candidate); return; }
        await pc.addIceCandidate(d.candidate).catch(() => {});
      }
    } catch (e) { /* */ }
  }

  // ---------- cycle de vie ----------
  function newCall(summary, local, mode) {
    return { id: summary.id, roomId: summary.roomId, video: !!summary.video, summary, local, mode, peers: new Map(), voice: 'normal', fx: null, self: null, facing: 'user', mic: true, cam: !!(local && local.getVideoTracks().length), speaker: true, min: false, startedAt: Date.now(), answeredAt: summary.answeredAt ? Date.parse(summary.answeredAt) : null, connectedAt: null, timer: null };
  }
  async function start(room, video) {
    Snd.unlock(); unlockRelayAudio();
    if (C || busyStart) return C ? toast(P('inCall')) : null;
    if (!room) return;
    if (!socket || !socket.connected) return toast(WA().errText('network'));
    busyStart = true;
    try {
      let local;
      try { [local] = await Promise.all([getMedia(video), loadIce(800)]); } catch (e) { return toast(P('noMedia')); }
      const r = await emit('call:start', { roomId: room.id, video: !!video });
      if (!r || r.error) {
        local.getTracks().forEach((t) => t.stop());
        if (r && r.error === 'busy') { Snd.busyTone(); return toast(P('busy')); }
        if (r && r.error === 'in_call') return toast(P('inCall'));
        return toast(WA().errText(r ? r.error : 'network'));
      }
      C = newCall(r.call, local, 'outgoing');
      C.roomName = room.isDm ? room.name : (room.name || '');
      C.self = socket.id;
      if (video && !local.getVideoTracks().length) C.video = false;
      Snd.start('back');
      open(); render(); tick();
    } finally { busyStart = false; }
  }
  function showIncoming(call) {
    if (C || !call) return;
    if (incoming && incoming.id === call.id) return;
    incoming = call; accepting = false;
    open(); render();
    Snd.start('ring');
    try { if (navigator.setAppBadge) navigator.setAppBadge(1).catch(() => {}); } catch { /* */ }
  }
  async function accept(video) {
    Snd.unlock(); unlockRelayAudio();
    const call = incoming; if (!call || busyAccept) return;
    busyAccept = true; accepting = true;
    Snd.stop();
    render();
    try {
      let local;
      try { [local] = await Promise.all([getMedia(!!video), loadIce(800)]); } catch (e) { toast(P('noMedia')); accepting = false; busyAccept = false; return decline(); }
      const r = await emit('call:accept', { id: call.id, video: !!(video && local.getVideoTracks().length) });
      incoming = null;
      if (!r || r.error) { local.getTracks().forEach((t) => t.stop()); hide(); return toast(r && r.error === 'answered_elsewhere' ? P('answeredElsewhere') : WA().errText(r ? r.error : 'network')); }
      C = newCall(r.call, local, 'active');
      C.self = r.self || socket.id;
      C.answeredAt = C.answeredAt || Date.now();
      for (const p of r.peers || []) makePeer(p, true);
      closeSysNotif(call.id);
      open(); render(); tick();
    } finally { busyAccept = false; accepting = false; }
  }
  function decline() {
    const call = incoming; incoming = null; Snd.stop();
    if (call) { emit('call:decline', { id: call.id }); closeSysNotif(call.id); }
    if (!C) hide(); else render();
  }
  function hangup() {
    if (incoming && !C) return decline();
    if (!C) return;
    emit('call:leave', { id: C.id });
    cleanup(); Snd.endTone();
  }
  function cleanup() {
    Snd.stop();
    if (C) {
      for (const pr of C.peers.values()) freePeer(pr);
      if (C.selfEl) { C.selfEl.srcObject = null; C.selfEl.remove(); }
      stopRelaySender();
      stopVoiceFx(false);
      if (C.local) C.local.getTracks().forEach((t) => t.stop());
      clearInterval(C.timer);
    }
    C = null;
    if (!incoming) hide(); else render();
  }
  function tick() { if (!C) return; clearInterval(C.timer); C.timer = setInterval(() => { if (!C) return; const txt = callStatusText(); const t = $('.call-state', ui); if (t && C.mode === 'active') t.textContent = txt; const b = bubble && $('.cb-time', bubble); if (b) b.textContent = C.connectedAt ? fmtDur(Date.now() - C.connectedAt) : '…'; }, 1000); }

  // ---------- commandes ----------
  function broadcastMedia() { if (C && socket) socket.emit('call:media', { id: C.id, mic: C.mic, cam: C.cam }); }
  function toggleMic() { if (!C) return; C.mic = !C.mic; C.local.getAudioTracks().forEach((t) => { t.enabled = C.mic; }); if (C.fx) C.fx.proc.track.enabled = C.mic; broadcastMedia(); render(); }
  async function toggleCam() {
    if (!C) return;
    const vt = C.local.getVideoTracks()[0];
    if (vt) { C.cam = !C.cam; vt.enabled = C.cam; broadcastMedia(); return render(); }
    // passage vocal → vidéo : nouvelle piste vidéo ajoutée à chaque connexion (renégociation automatique)
    let s; try { s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: C.facing, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24, max: 30 } } }); } catch { return toast(P('noMedia')); }
    if (!C) { s.getTracks().forEach((t) => t.stop()); return; }
    const t = s.getVideoTracks()[0]; C.local.addTrack(t);
    for (const pr of C.peers.values()) {
      const tr = pr.pc.getTransceivers().find((x) => x.receiver && x.receiver.track && x.receiver.track.kind === 'video' && !x.sender.track && !x.stopped);
      if (tr) { try { await tr.sender.replaceTrack(t); tr.direction = 'sendrecv'; } catch { pr.pc.addTrack(t, C.local); } }
      else pr.pc.addTrack(t, C.local);
    }
    C.cam = true; C.video = true; if (C.selfEl) C.selfEl.srcObject = null; broadcastMedia(); render();
  }
  async function flip() {
    if (!C) return;
    const old = C.local.getVideoTracks()[0]; if (!old) return;
    const facing = C.facing === 'user' ? 'environment' : 'user';
    let s; try { old.stop(); s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { exact: facing } } }); }
    catch { try { s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing } }); } catch { return toast(P('noMedia')); } }
    const t = s.getVideoTracks()[0]; t.enabled = C.cam;
    C.local.removeTrack(old); C.local.addTrack(t); C.facing = facing; if (C.selfEl) C.selfEl.srcObject = null;
    for (const pr of C.peers.values()) { const snd = pr.pc.getSenders().find((x) => x.track && x.track.kind === 'video'); if (snd) snd.replaceTrack(t).catch(() => {}); }
    render();
  }
  async function toggleSpeaker() {
    if (!C) return;
    C.speaker = !C.speaker;
    const auds = [...C.peers.values()].map((pr) => pr.audioEl).filter(Boolean);
    let routed = false;
    if (typeof HTMLMediaElement !== 'undefined' && 'setSinkId' in HTMLMediaElement.prototype && navigator.mediaDevices && navigator.mediaDevices.enumerateDevices) {
      try {
        const outs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audiooutput');
        const pick = C.speaker ? outs.find((d) => /speaker|haut/i.test(d.label)) || outs.find((d) => d.deviceId === 'default') : outs.find((d) => /earpiece|écouteur|receiver|headset|casque/i.test(d.label));
        if (pick) { for (const a of auds) await a.setSinkId(pick.deviceId); routed = true; }
      } catch { /* */ }
    }
    if (!routed) auds.forEach((a) => { a.volume = C.speaker ? 1 : 0.35; });
    C.vol = C.speaker ? 1 : 0.35;
    for (const pr of C.peers.values()) if (pr.relayGain) pr.relayGain.gain.value = C.vol;
    render();
  }
  function minimize() { if (!C) return; C.min = true; render(); }
  function restore() { if (!C) return; C.min = false; render(); }
  // ---------- changeur de voix pendant l'appel (voice-fx.js, 8 voix, temps réel) ----------
  let voiceOpen = false;
  const VFX = () => window.VoiceFX || null;
  function audioSenders() {
    const out = []; if (!C) return out;
    for (const pr of C.peers.values()) {
      try { for (const tr of pr.pc.getTransceivers()) { const s = tr.sender; const k = (s.track && s.track.kind) || (tr.receiver && tr.receiver.track && tr.receiver.track.kind); if (k === 'audio' && s.track) out.push(s); } } catch { /* */ }
    }
    return out;
  }
  function swapAudio(to) { for (const s of audioSenders()) if (s.track !== to) s.replaceTrack(to).catch(() => {}); }
  function stopVoiceFx(restore) {
    if (!C || !C.fx) return;
    const f = C.fx; C.fx = null;
    const raw = C.local && C.local.getAudioTracks()[0];
    if (restore && raw && raw.readyState === 'live') { raw.enabled = C.mic; swapAudio(raw); refreshRelayAudioSource(); }
    try { f.proc.dispose(); } catch { /* */ }
  }
  function setCallVoice(id) {
    if (!C) return; const V = VFX();
    if (!V || !V.IDS.includes(id)) id = 'normal';
    C.voice = id;
    if (id === 'normal') { stopVoiceFx(true); render(); return; }
    const raw = C.local && C.local.getAudioTracks()[0]; if (!raw) { C.voice = 'normal'; render(); return; }
    if (C.fx && C.fx.proc.id === id) { render(); return; }
    const proc = V.createLiveProcessor(raw, id);
    if (!proc || !proc.track) { toast(P('noVoiceFx')); C.voice = 'normal'; stopVoiceFx(true); render(); return; }
    proc.track.enabled = C.mic;
    const old = C.fx; C.fx = { proc };
    swapAudio(proc.track); refreshRelayAudioSource();
    if (old) { try { old.proc.dispose(); } catch { /* */ } }
    render();
  }
  function voiceSheet() {
    const V = VFX(); const sheet = el('div', 'call-voice-sheet'); sheet.setAttribute('role', 'dialog');
    const card = el('div', 'call-voice-card');
    const h = el('h3', '', '🎙️ ' + P('voiceTitle')); const hint = el('p', 'call-voice-hint', P('voiceHint'));
    const grid = el('div', 'call-voice-grid');
    for (const p of V.PRESETS) {
      const b = el('button', 'call-voice-chip' + ((C.voice || 'normal') === p.id ? ' on' : '')); b.type = 'button'; b.dataset.voice = p.id;
      b.append(el('span', 'cv-ico', p.icon), el('span', 'cv-name', lang() === 'ar' ? p.ar : p.fr));
      b.setAttribute('aria-pressed', (C.voice || 'normal') === p.id ? 'true' : 'false');
      b.addEventListener('click', (e) => { e.stopPropagation(); voiceOpen = false; setCallVoice(p.id); });
      grid.appendChild(b);
    }
    const x = el('button', 'btn ghost call-voice-close', P('close')); x.type = 'button';
    x.addEventListener('click', () => { voiceOpen = false; render(); });
    card.append(h, hint, grid, x); sheet.appendChild(card);
    sheet.addEventListener('click', (e) => { if (e.target === sheet) { voiceOpen = false; render(); } });
    return sheet;
  }
  function toggleVoiceSheet() { if (!C) return; if (!VFX()) return toast(P('noVoiceFx')); voiceOpen = !voiceOpen; render(); }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && voiceOpen) { voiceOpen = false; render(); } });

  function openAdd() {
    if (!C) return;
    const inCall = new Set((C.summary.parts || []).filter((p) => p.state === 'joined' || p.state === 'ringing').map((p) => p.uid));
    const S = WA().S; const list = (S.users || []).filter((u) => u && S.me && u.id !== S.me.id && !inCall.has(u.id));
    const panel = el('div', 'call-add'); const card = el('div', 'call-add-card');
    card.appendChild(el('h3', '', P('addTitle')));
    if (!list.length) card.appendChild(el('p', 'muted', P('noOne')));
    for (const u of list) {
      const b = el('button', 'call-add-user'); b.type = 'button';
      b.append(avatarOf(u, 'sm'), el('span', '', u.pseudo), el('span', 'call-add-go')); b.lastChild.appendChild(svg('phone'));
      b.addEventListener('click', async () => { panel.remove(); const r = await emit('call:invite', { id: C && C.id, uids: [u.id] }); if (r && r.error) toast(WA().errText(r.error)); else if (r && r.busy && r.busy.length) toast(P('busy')); else toast(P('invited')); });
      card.appendChild(b);
    }
    const x = el('button', 'btn ghost', P('cancel')); x.type = 'button'; x.addEventListener('click', () => panel.remove()); card.appendChild(x);
    panel.appendChild(card); panel.addEventListener('click', (e) => { if (e.target === panel) panel.remove(); });
    ui.appendChild(panel);
  }

  // ---------- interface ----------
  function open() { ensureUI(); ui.hidden = false; document.body.classList.add('in-call'); }
  function hide() { if (ui) { ui.hidden = true; ui.textContent = ''; } if (bubble) bubble.hidden = true; document.body.classList.remove('in-call'); voiceOpen = false;
    // plus aucun reste d'appel : pas de focus piégé dans l'écran d'appel, la conversation est recalée (voir app.js)
    try { if (document.activeElement && ui && ui.contains(document.activeElement)) document.activeElement.blur(); } catch { /* */ }
    try { window.dispatchEvent(new CustomEvent('watine:call-end')); } catch { /* */ } try { if (navigator.clearAppBadge) navigator.clearAppBadge().catch(() => {}); } catch { /* */ } }
  function ensureUI() {
    if (!ui) { ui = el('div', 'call-ui'); ui.id = 'callUI'; ui.hidden = true; ui.setAttribute('role', 'dialog'); ui.setAttribute('aria-modal', 'true'); document.body.appendChild(ui); }
    if (!bubble) {
      bubble = el('button', 'call-bubble'); bubble.id = 'callBubble'; bubble.type = 'button'; bubble.hidden = true; document.body.appendChild(bubble);
      let drag = null;
      bubble.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, l: bubble.offsetLeft, t: bubble.offsetTop, moved: false }; bubble.setPointerCapture(e.pointerId); });
      bubble.addEventListener('pointermove', (e) => { if (!drag) return; const dx = e.clientX - drag.x; const dy = e.clientY - drag.y; if (Math.abs(dx) + Math.abs(dy) > 6) drag.moved = true; if (drag.moved) { bubble.style.left = Math.max(6, Math.min(innerWidth - bubble.offsetWidth - 6, drag.l + dx)) + 'px'; bubble.style.top = Math.max(6, Math.min(innerHeight - bubble.offsetHeight - 6, drag.t + dy)) + 'px'; bubble.style.right = 'auto'; bubble.style.bottom = 'auto'; } });
      bubble.addEventListener('pointerup', () => { const moved = drag && drag.moved; drag = null; if (!moved) restore(); });
    }
  }
  function btn(cls, icon, label, on, fn) {
    const w = el('div', 'cbtn-wrap'); const b = el('button', 'cbtn ' + cls + (on ? ' on' : '')); b.type = 'button'; b.setAttribute('aria-label', label); b.title = label;
    b.appendChild(svg(icon)); b.addEventListener('click', fn); w.append(b, el('span', 'cbtn-lbl', label)); return w;
  }
  function heroOf(users, status, video) {
    const h = el('div', 'call-hero');
    const av = el('div', 'call-hero-avs');
    users.slice(0, 3).forEach((u) => { const ring = el('div', 'call-ring'); ring.appendChild(avatarOf(u, 'xl')); av.appendChild(ring); });
    h.append(av, el('div', 'call-name', users.map((u) => u.pseudo).join(', ') || '—'));
    const st = el('div', 'call-state', status); h.appendChild(st);
    const kind = el('div', 'call-kind'); kind.append(svg(video ? 'video' : 'phone'), el('span', '', video ? P('videoCall') : P('voiceCall'))); h.appendChild(kind);
    return h;
  }
  function relayImgFor(pr, cls) {
    if (!pr.relayImg) { pr.relayImg = el('img', cls || 'call-video'); pr.relayImg.alt = ''; }
    pr.relayImg.className = cls || 'call-video';
    if (pr.relayUrl && pr.relayImg.src !== pr.relayUrl) pr.relayImg.src = pr.relayUrl;
    return pr.relayImg;
  }
  function tileFor(pr) {
    const tile = el('div', 'call-tile');
    const hasRtcVid = pr.cam && pr.stream.getVideoTracks().some((t) => t.readyState === 'live' && !t.muted);
    const hasRelayVid = pr.cam && pr.relayActive && !!pr.relayUrl;
    const hasVid = hasRtcVid || hasRelayVid;
    tile.classList.toggle('has-video', hasVid);
    if (hasRtcVid) tile.appendChild(videoFor(pr, 'call-video'));
    else if (hasRelayVid) tile.appendChild(relayImgFor(pr, 'call-video'));
    else { const ring = el('div', 'call-ring' + (pr.speaking ? ' talk' : '')); ring.appendChild(avatarOf(pr.user, 'xl')); tile.appendChild(ring); }
    const tag = el('div', 'call-tag'); if (!pr.mic) { const m = el('span', 'call-tag-mute'); m.appendChild(svg('micOff')); tag.appendChild(m); }
    tag.appendChild(el('span', '', (pr.user && pr.user.pseudo) || '—'));
    if (pr.net === 'disconnected' || pr.net === 'checking') tag.appendChild(el('span', 'call-tag-net', P(pr.net === 'checking' ? 'connecting' : 'reconnecting')));
    tile.appendChild(tag);
    return tile;
  }
  function ringingTile(p) { const tile = el('div', 'call-tile pending'); const ring = el('div', 'call-ring pulse'); ring.appendChild(avatarOf(p.user, 'xl')); tile.append(ring, el('div', 'call-tag', (p.user && p.user.pseudo) + ' · ' + P('ringing'))); return tile; }
  // Éléments média créés une seule fois par participant (pas de coupure du son à chaque rafraîchissement).
  let audios = null;
  function audioFor(pr) {
    if (!audios) { audios = el('div', 'call-audios'); document.body.appendChild(audios); }
    if (!pr.audioEl) { const a = el('audio', 'call-audio'); a.autoplay = true; a.setAttribute('playsinline', ''); a.srcObject = pr.stream; audios.appendChild(a); pr.audioEl = a; }
    pr.audioEl.volume = C && C.vol != null ? C.vol : 1;
    if (pr.audioEl.paused) pr.audioEl.play().catch(() => {});
    return pr.audioEl;
  }
  function videoFor(pr, cls) {
    if (!pr.videoEl) { const v = el('video', 'call-video'); v.autoplay = true; v.playsInline = true; v.muted = true; v.setAttribute('playsinline', ''); v.srcObject = pr.stream; pr.videoEl = v; }
    pr.videoEl.className = cls || 'call-video';
    setTimeout(() => { if (pr.videoEl && pr.videoEl.paused) pr.videoEl.play().catch(() => {}); }, 0);
    return pr.videoEl;
  }

  function render() {
    if (!ui) return;
    ui.textContent = '';
    // ----- appel entrant -----
    if (incoming && !C) {
      ui.dataset.mode = 'incoming'; ui.hidden = false; ui.classList.toggle('video', !!incoming.video);
      ui.appendChild(el('div', 'call-bg'));
      const from = incoming.from || {};
      const others = (incoming.parts || []).filter((p) => p.uid !== (me() && me().id) && p.uid !== incoming.fromUid).map((p) => p.user);
      ui.appendChild(heroOf([from], accepting ? P('answering') : (incoming.video ? P('incomingVideo') : P('incomingVoice')), incoming.video));
      if (incoming.group && others.length) ui.appendChild(el('div', 'call-sub', '+ ' + others.map((u) => u.pseudo).join(', ')));
      const row = el('div', 'call-incoming');
      row.append(btn('decline', 'hangup', P('decline'), false, decline));
      if (incoming.video) row.append(btn('accept-video', 'video', P('acceptVideo'), false, () => accept(true)));
      row.append(btn('accept', 'phone', P('accept'), false, () => accept(false)));
      if (accepting) row.querySelectorAll('button').forEach((b) => { b.disabled = true; });
      ui.appendChild(row);
      return;
    }
    if (!C) { hide(); return; }
    // ----- bulle flottante -----
    if (C.min) {
      ui.hidden = true; document.body.classList.remove('in-call');
      bubble.hidden = false; bubble.textContent = '';
      const first = [...C.peers.values()][0];
      if (first && first.cam && first.stream.getVideoTracks().length) bubble.appendChild(videoFor(first, 'cb-video'));
      else bubble.appendChild(avatarOf(first ? first.user : otherUsers()[0], ''));
      bubble.appendChild(el('span', 'cb-time', C.answeredAt ? fmtDur(Date.now() - C.answeredAt) : '…'));
      for (const pr of C.peers.values()) audioFor(pr);
      return;
    }
    if (bubble) bubble.hidden = true;
    ui.hidden = false; document.body.classList.add('in-call');
    const active = C.peers.size > 0 || C.mode === 'active';
    if (active) C.mode = 'active';
    const anyVideo = C.cam || [...C.peers.values()].some((p) => p.cam);
    ui.dataset.mode = C.mode; ui.classList.toggle('video', anyVideo);
    ui.appendChild(el('div', 'call-bg'));
    // en-tête
    const top = el('div', 'call-top');
    const minB = el('button', 'call-top-btn'); minB.type = 'button'; minB.title = P('minimize'); minB.setAttribute('aria-label', P('minimize')); minB.appendChild(svg('minimize')); minB.addEventListener('click', minimize);
    const ttl = el('div', 'call-top-title');
    const grp = C.summary.group;
    const stRow = el('div', 'call-state-row');
    stRow.appendChild(el('span', 'call-state', callStatusText()));
    if (isRelayMode()) stRow.appendChild(el('span', 'call-mode-badge', P('relayMode')));
    ttl.append(el('strong', '', grp ? (anyVideo ? P('groupVideo') : P('groupVoice')) : otherUsers().map((u) => u.pseudo).join(', ')), stRow);
    const lock = el('span', 'call-e2e', '🔒');
    top.append(minB, ttl, lock);
    ui.appendChild(top);
    // contenu
    if (C.mode === 'outgoing') ui.appendChild(heroOf(otherUsers(), P('calling'), C.video));
    else {
      const grid = el('div', 'call-grid');
      const peers = [...C.peers.values()];
      const pend = (C.summary.parts || []).filter((p) => p.state === 'ringing');
      grid.dataset.n = String(Math.min(4, peers.length + pend.length) || 1);
      peers.forEach((pr) => grid.appendChild(tileFor(pr)));
      pend.forEach((p) => grid.appendChild(ringingTile(p)));
      if (!peers.length && !pend.length) grid.appendChild(heroOf(otherUsers(), P('connecting'), C.video));
      ui.appendChild(grid);
    }
    for (const pr of C.peers.values()) audioFor(pr);
    // aperçu local
    if (C.local && C.local.getVideoTracks().length && C.cam) {
      if (!C.selfEl) { const v = el('video'); v.autoplay = true; v.muted = true; v.playsInline = true; v.setAttribute('playsinline', ''); C.selfEl = v; }
      const v = C.selfEl; v.className = 'call-self' + (C.facing === 'user' ? ' mirror' : '');
      if (v.srcObject !== C.local) v.srcObject = C.local;
      ui.appendChild(v); setTimeout(() => { if (v.paused) v.play().catch(() => {}); }, 0);
    }
    // commandes
    const bar = el('div', 'call-controls');
    bar.append(
      btn('mic', C.mic ? 'mic' : 'micOff', C.mic ? P('mic') : P('muted'), !C.mic, toggleMic),
      btn('cam', C.cam ? 'video' : 'videoOff', P('cam'), C.cam, toggleCam),
    );
    if (C.cam) bar.append(btn('flip', 'flip', P('flip'), false, flip));
    if (VFX() && C.local && C.local.getAudioTracks().length) { const vb = btn('voice', 'voiceFx', P('voice'), (C.voice || 'normal') !== 'normal', toggleVoiceSheet); const cur = VFX().get(C.voice || 'normal'); if ((C.voice || 'normal') !== 'normal') vb.firstChild.appendChild(el('span', 'cv-badge', cur.icon)); bar.append(vb); }
    bar.append(btn('speaker', C.speaker ? 'speaker' : 'speakerLow', C.speaker ? P('speaker') : P('earpiece'), C.speaker, toggleSpeaker));
    if (C.mode === 'active') bar.append(btn('add', 'userPlus', P('add'), false, openAdd));
    bar.append(btn('end', 'hangup', C.mode === 'outgoing' ? P('cancel') : P('end'), false, hangup));
    ui.appendChild(bar);
    if (voiceOpen && VFX()) ui.appendChild(voiceSheet());
  }
  function otherUsers() {
    if (!C) return [];
    const myId = me() && me().id;
    return (C.summary.parts || []).filter((p) => p.uid !== myId && p.state !== 'declined' && p.state !== 'missed' && p.state !== 'left').map((p) => p.user);
  }

  // ---------- journal d'appel dans la conversation ----------
  function logText(call, mineCall) {
    if (!call) return '';
    let name = call.video ? P('videoCall') : P('voiceCall'); if (call.group) name += ' ' + P('group');
    const ico = call.video ? '🎥 ' : '📞 ';
    if (call.status === 'done') return ico + name + ' · ' + fmtDur(call.durationMs);
    if (call.status === 'busy') return ico + name + ' · ' + P('occupied');
    if (call.status === 'declined') return ico + name + ' ' + P('refused');
    return ico + name + ' · ' + (mineCall ? P('outNoAnswer') : P('missed'));
  }
  function logNode(m, mine) {
    const call = m.call || {};
    const missed = call.status !== 'done';
    const w = el('div', 'call-log' + (missed && !mine ? ' missed' : ''));
    const ic = el('span', 'call-log-ico'); ic.appendChild(svg(missed && !mine ? 'missed' : call.video ? 'video' : 'phone'));
    const tx = el('span', 'call-log-text', logText(call, mine).replace(/^\S+ /, ''));
    const again = el('button', 'call-log-again'); again.type = 'button'; again.title = P('callBack'); again.setAttribute('aria-label', P('callBack')); again.appendChild(svg(call.video ? 'video' : 'phone'));
    again.addEventListener('click', (e) => { e.stopPropagation(); const S = WA().S; const room = S.current || (S.rooms || []).find((r) => r.id === m.roomId); start(room, !!call.video); });
    w.append(ic, tx, again);
    return w;
  }

  // ---------- en-tête de conversation : boutons d'appel ----------
  function bindHeader() {
    const v = $('#callVoiceBtn'); const vd = $('#callVideoBtn');
    if (v && !v.dataset.bound) { v.dataset.bound = '1'; v.textContent = ''; v.appendChild(svg('phone')); v.addEventListener('click', () => start(WA().S.current, false)); }
    if (vd && !vd.dataset.bound) { vd.dataset.bound = '1'; vd.textContent = ''; vd.appendChild(svg('video')); vd.addEventListener('click', () => start(WA().S.current, true)); }
    const lbl = () => { if (v) { v.title = P('voiceCall'); v.setAttribute('aria-label', P('voiceCall')); } if (vd) { vd.title = P('videoCall'); vd.setAttribute('aria-label', P('videoCall')); } };
    lbl(); document.addEventListener('wa:lang', () => { lbl(); render(); });
  }

  // ---------- socket ----------
  function attach(s) {
    socket = s;
    s.on('connect', () => {
      if (C) emit('call:rejoin', { id: C.id }).then((r) => { if (!C) return; if (!r || r.error) { cleanup(); toast(P('ended')); return; } C.self = r.self; C.summary = r.call; render(); });
      s.emit('call:pending', {}, (r) => { const list = (r && r.calls) || []; if (!C && list[0]) showIncoming(list[0]); });
    });
    s.on('call:incoming', (call) => { if (C && C.id === call.id) return; showIncoming(call); });
    s.on('call:ring-end', ({ id, reason }) => {
      if (incoming && incoming.id === id) {
        incoming = null; Snd.stop(); closeSysNotif(id);
        if (reason === 'answered_elsewhere') toast(P('answeredElsewhere')); else if (reason !== 'declined') toast('📞 ' + P('missedFrom'));
        if (!C) hide(); else render();
      }
    });
    s.on('call:update', (sum) => { if (!C || sum.id !== C.id) return; C.summary = sum; if (sum.answeredAt && !C.answeredAt) C.answeredAt = Date.parse(sum.answeredAt); render(); });
    s.on('call:joined', (m) => {
      if (!C || m.id !== C.id) return;
      Snd.stop(); C.mode = 'active'; if (!C.answeredAt) C.answeredAt = Date.now();
      const pr = C.peers.get(m.sid); if (pr) { pr.mic = m.mic; pr.cam = m.cam; }
      else {
        C.pendingInfo = Object.assign(C.pendingInfo || {}, { [m.sid]: m });
        setTimeout(() => { if (C && C.id === m.id && !C.peers.has(m.sid)) makePeer({ sid: m.sid, uid: m.uid, user: m.user, mic: m.mic, cam: m.cam }, true); }, 2500);
      }
      if (C.peers.size) toast(((m.user && m.user.pseudo) || '') + ' ' + P('joinedT'));
      tick(); render();
    });
    s.on('call:declined', (m) => { if (C && m.id === C.id && C.summary.group) toast(((m.user && m.user.pseudo) || '') + ' ' + P('declinedBy')); });
    s.on('call:left', (m) => { if (!C || m.id !== C.id) return; const pr = C.peers.get(m.sid); const n = pr && pr.user && pr.user.pseudo; dropPeer(m.sid); if (n) toast(n + ' ' + P('left')); });
    s.on('call:media', (m) => { if (!C || m.id !== C.id) return; const pr = C.peers.get(m.sid); if (pr) { pr.mic = m.mic; pr.cam = m.cam; render(); } });
    s.on('call:signal', (m) => { onSignal(m).then(() => { if (C && C.pendingInfo && C.pendingInfo[m.from]) { const pr = C.peers.get(m.from); const i = C.pendingInfo[m.from]; if (pr) { pr.mic = i.mic; pr.cam = i.cam; pr.user = i.user || pr.user; } delete C.pendingInfo[m.from]; render(); } }); });
    s.on('call:relay-state', onRelayState);
    s.on('call:relay-audio', onRelayAudio);
    s.on('call:relay-video', onRelayVideo);
    s.on('call:resid', (m) => { if (!C || m.id !== C.id) return; const pr = C.peers.get(m.from); if (pr) { C.peers.delete(m.from); pr.sid = m.to; C.peers.set(m.to, pr); } });
    s.on('call:ended', (m) => {
      if (!C || m.id !== C.id) return;
      const text = m.status === 'done' ? P('ended') + ' · ' + fmtDur(m.durationMs) : m.status === 'declined' ? P('declined') : P('noAnswer');
      cleanup(); Snd.endTone(); toast('📞 ' + text);
    });
    // son de notification in-app pour les nouveaux messages
    s.on('msg:new', (m) => {
      const S = WA().S; if (!S || !S.me || !m || !m.user || m.user.id === S.me.id || (S.blocked && S.blocked.has(m.user.id))) return;
      if (m.call || C) return;
      if (document.visibilityState === 'visible') { Snd.ding(); try { if (navigator.vibrate && !(S.current && S.current.id === m.roomId)) navigator.vibrate(60); } catch { /* */ } }
    });
  }
  document.addEventListener('watine:socket', (e) => attach(e.detail));
  document.addEventListener('watine:enter', () => { loadIce(); });
  document.addEventListener('watine:logout', () => { if (C) hangup(); if (incoming) { incoming = null; Snd.stop(); } hide(); });
  window.addEventListener('pagehide', () => { if (C && socket) socket.emit('call:leave', { id: C.id }); });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindHeader); else bindHeader();
  // Ouverture depuis une notification d'appel (?call=ID) : on redemande l'état au serveur.
  function checkPending() { if (socket && socket.connected) socket.emit('call:pending', {}, (r) => { const list = (r && r.calls) || []; if (!C && list[0]) showIncoming(list[0]); }); }
  window.WatineCalls = { start, accept, decline, hangup, logText, logNode, checkPending, Snd, fmtDur, setVoice: setCallVoice, get current() { return C; }, get incoming() { return incoming; } };
})();
