'use strict';
// Watine — Cœur à la main en AR dans le Salon Direct (bouton 💖).
// Main sur la poitrine → un cœur lumineux apparaît dans la main et la suit → tendre la main vers l'écran = lancer.
// Les autres participants reçoivent une pluie de cœurs plein écran (événements live:heart_throw / live:heart_shower).
// MediaPipe HandLandmarker n'est chargé qu'au premier clic sur 💖 (pages normales toujours rapides).
(() => {
  const VISION = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0/vision_bundle.mjs';
  const WASM = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0/wasm';
  const MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
  const TXT = {
    btn: { fr: 'Cœur à la main', ar: 'قلب باليد' },
    hint: { fr: '✋ Main sur la poitrine → 💖 → Tendez vers l’écran', ar: '✋ ضع يدك على صدرك ← 💖 ← مدّها نحو الشاشة' },
    charging: { fr: '💗 Gardez la main sur la poitrine…', ar: '💗 أبقِ يدك على صدرك…' },
    ready: { fr: '💖 Cœur prêt ! Tendez la main vers l’écran pour l’envoyer !', ar: '💖 القلب جاهز! مدّ يدك نحو الشاشة لإرساله!' },
    sent: { fr: '💖 Cœur envoyé en direct !', ar: '💖 تم إرسال قلبك مباشرة!' },
    tap: { fr: 'Envoyer mon cœur', ar: 'أرسل قلبي' },
    loading: { fr: '⏳ Chargement de la détection de la main…', ar: '⏳ جارٍ تحميل كشف اليد…' },
    noCam: { fr: '📷 Activez votre caméra pour le cœur à la main.', ar: '📷 فعّل الكاميرا لاستخدام القلب باليد.' },
    noAr: { fr: 'Détection de la main indisponible sur cet appareil — utilisez le bouton.', ar: 'كشف اليد غير متاح على هذا الجهاز — استخدم الزر.' },
    send: { fr: '💖 Envoyer mon cœur', ar: '💖 أرسل قلبي' },
    wait: { fr: 'Doucement… attendez un instant 💖', ar: 'مهلاً… انتظر لحظة 💖' },
    got: { fr: 'vous a envoyé son cœur !', ar: 'أرسل لك قلبه!' },
    mine: { fr: 'Votre cœur a été envoyé à tout le direct !', ar: 'وصل قلبك إلى كل المشاركين!' },
  };
  const $ = (s, r = document) => r.querySelector(s);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const W = () => window.WatineShell;
  const lang = () => (window.WA && window.WA.S && window.WA.S.lang) || localStorage.getItem('wa_lang') || 'ar';
  const P = (k) => { const o = TXT[k]; return (o && (o[lang()] || o.fr)) || ''; };
  const toast = (m) => { try { W().toast(m); } catch { /* */ } };
  const H = { live: null, self: null, on: false, lm: null, raf: 0, g: null, tile: null, canvas: null, ctx: null, hud: null, last: -1, lastTs: 0, res: null, parts: [], flights: [], fallback: false, seq: 0, prevPalm: null, shown: '', vis: null, off: null, offCtx: null, lastSample: 0, mpTried: false, sm: null, mode: 'local' };
  let socket = null; let audio = null;

  // ---------- Dessin du cœur ----------
  function heartPath(ctx, x, y, s) {
    ctx.beginPath();
    ctx.moveTo(x, y + s * 0.35);
    ctx.bezierCurveTo(x - s * 0.05, y + s * 0.3, x - s * 0.55, y + s * 0.05, x - s * 0.55, y - s * 0.2);
    ctx.bezierCurveTo(x - s * 0.55, y - s * 0.5, x - s * 0.2, y - s * 0.6, x, y - s * 0.32);
    ctx.bezierCurveTo(x + s * 0.2, y - s * 0.6, x + s * 0.55, y - s * 0.5, x + s * 0.55, y - s * 0.2);
    ctx.bezierCurveTo(x + s * 0.55, y + s * 0.05, x + s * 0.05, y + s * 0.3, x, y + s * 0.35);
    ctx.closePath();
  }
  function drawHeart(ctx, x, y, s, t, alpha = 1) {
    const beat = 1 + 0.09 * Math.max(0, Math.sin(t * 7.5)) + 0.05 * Math.max(0, Math.sin(t * 7.5 - 1.2));
    s *= beat;
    ctx.save(); ctx.globalAlpha = alpha;
    const glow = ctx.createRadialGradient(x, y, s * 0.1, x, y, s * 1.3);
    glow.addColorStop(0, 'rgba(255,90,150,.55)'); glow.addColorStop(0.5, 'rgba(255,40,110,.18)'); glow.addColorStop(1, 'rgba(255,40,110,0)');
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(x, y, s * 1.3, 0, Math.PI * 2); ctx.fill();
    ctx.shadowColor = 'rgba(255,60,130,.95)'; ctx.shadowBlur = s * 0.45;
    const g = ctx.createLinearGradient(x - s * 0.5, y - s * 0.5, x + s * 0.5, y + s * 0.4);
    g.addColorStop(0, '#ff7eb6'); g.addColorStop(0.45, '#ff2d6f'); g.addColorStop(1, '#b0003a');
    heartPath(ctx, x, y, s); ctx.fillStyle = g; ctx.fill();
    ctx.shadowBlur = 0;
    const inner = ctx.createRadialGradient(x - s * 0.18, y - s * 0.22, 0, x - s * 0.18, y - s * 0.22, s * 0.45);
    inner.addColorStop(0, 'rgba(255,255,255,.75)'); inner.addColorStop(1, 'rgba(255,255,255,0)');
    heartPath(ctx, x, y, s * 0.82); ctx.fillStyle = inner; ctx.fill();
    ctx.lineWidth = Math.max(1, s * 0.03); ctx.strokeStyle = 'rgba(255,200,225,.8)'; heartPath(ctx, x, y, s); ctx.stroke();
    for (let i = 0; i < 6; i++) { // étincelles en orbite
      const a = t * 2.2 + (i * Math.PI) / 3; const r = s * (0.78 + 0.08 * Math.sin(t * 3 + i));
      sparkle(ctx, x + Math.cos(a) * r, y + Math.sin(a) * r * 0.85, s * 0.07 * (0.7 + 0.3 * Math.sin(t * 5 + i)), i % 2 ? '#ffd76a' : '#ffe1f0');
    }
    ctx.restore();
  }
  function sparkle(ctx, x, y, r, color) {
    ctx.save(); ctx.fillStyle = color; ctx.shadowColor = color; ctx.shadowBlur = r * 3;
    ctx.beginPath(); ctx.moveTo(x, y - r * 2); ctx.lineTo(x + r * 0.5, y - r * 0.5); ctx.lineTo(x + r * 2, y); ctx.lineTo(x + r * 0.5, y + r * 0.5);
    ctx.lineTo(x, y + r * 2); ctx.lineTo(x - r * 0.5, y + r * 0.5); ctx.lineTo(x - r * 2, y); ctx.lineTo(x - r * 0.5, y - r * 0.5); ctx.closePath(); ctx.fill(); ctx.restore();
  }

  // ---------- Overlay AR sur la tuile caméra ----------
  function selfTile() { const R = window.Salon && window.Salon.state; return R && R.tiles && R.tiles.get(R.self); }
  function mount() {
    const t = selfTile(); if (!t) return false;
    if (H.canvas && H.canvas.parentNode === t.box) return true;
    unmountOverlay();
    H.tile = t;
    H.canvas = el('canvas', 'har-canvas'); H.ctx = H.canvas.getContext('2d');
    H.hud = el('div', 'har-hud');
    t.box.append(H.canvas, H.hud);
    return true;
  }
  function unmountOverlay() { if (H.canvas) H.canvas.remove(); if (H.hud) H.hud.remove(); H.hud = null; H.canvas = H.ctx = H.hud = H.tile = null; H.shown = ''; }
  function hud(key, withBtn) {
    if (!H.hud) return;
    const sig = key + '|' + withBtn + '|' + lang();
    if (H.shown === sig) return; H.shown = sig;
    H.hud.textContent = ''; H.hud.classList.toggle('ready', key === 'ready');
    H.hud.appendChild(el('span', '', P(key)));
    if (withBtn) { const small = withBtn === 'tap'; const b = el('button', 'har-send' + (small ? ' har-tap' : ''), small ? '💖' : P('send')); if (small) b.setAttribute('aria-label', P('tap')); b.type = 'button'; b.addEventListener('click', (e) => { e.stopPropagation(); manualSend(); }); H.hud.appendChild(b); }
  }
  // Coordonnées normalisées de l'image → pixels de la tuile (object-fit: cover). Le miroir est appliqué au canvas en CSS.
  function mapper(v, cw, ch) {
    const vw = v.videoWidth || cw, vh = v.videoHeight || ch; const k = Math.max(cw / vw, ch / vh);
    const ox = (cw - vw * k) / 2, oy = (ch - vh * k) / 2;
    return (p) => ({ x: ox + p.x * vw * k, y: oy + p.y * vh * k, unit: Math.min(vw, vh) * k });
  }

  // ---------- Activation ----------
  async function enable() {
    H.on = true; render(); unlockAudio();
    let R = window.Salon && window.Salon.state;
    // Pas de seconde ouverture caméra concurrente : on réutilise la caméra du Live, ou on l'ouvre via le même assistant du Live.
    if (R && !R.stream && window.Salon.ensureCam) { await window.Salon.ensureCam(); if (!H.on) return; R = window.Salon.state; }
    if (!R || !R.stream || !mount()) { H.fallback = true; H.fbKey = 'noCam'; mountFallback(); hud('noCam', true); return; }
    // Instantané (< 0,5 s) : détecteur LOCAL (échantillon vidéo 96×128, zéro téléchargement). MediaPipe se charge en silence ensuite.
    const seq = ++H.seq;
    startLocal(); hud('hint', 'tap');
    H.raf = requestAnimationFrame(loop);
    loadMediaPipe(seq);
  }
  function startLocal() {
    H.g = window.HeartGesture.createHeartGesture({ chest: { x0: 0.15, x1: 0.85, y0: 0.52, y1: 0.95 }, dwellMs: 400, chargeLostMs: 300, lostMs: 700, pushNeedsOut: false, pushDy: 0.2 });
    H.vis = window.HeartVision ? window.HeartVision.create() : null;
    if (!H.off) { H.off = document.createElement('canvas'); H.off.width = 96; H.off.height = 128; H.offCtx = H.off.getContext('2d', { willReadFrequently: true }); }
    H.mode = 'local'; H.lastState = null; H.prevPalm = null; H.sm = null; H.lastSample = 0;
  }
  const withTimeout = (p, ms, tag) => new Promise((res, rej) => { const id = setTimeout(() => rej(new Error('timeout ' + tag)), ms); p.then((v) => { clearTimeout(id); res(v); }, (e) => { clearTimeout(id); rej(e); }); });
  // Chargement silencieux de MediaPipe (≈ 9 Mo) : délai de 8 s par étape, GPU puis repli CPU. Échec / lenteur → on reste sur le détecteur local, sans erreur ni spinner.
  async function loadMediaPipe(seq) {
    if (H.mpTried) return; H.mpTried = true;
    let late = null;
    try {
      const V = await withTimeout(import(VISION), 8000, 'import');
      const fs = await withTimeout(V.FilesetResolver.forVisionTasks(WASM), 8000, 'wasm');
      const mk = (delegate) => V.HandLandmarker.createFromOptions(fs, { baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: 'VIDEO', numHands: 2, minHandDetectionConfidence: 0.5, minTrackingConfidence: 0.5 });
      const keep = (p) => { late = p; return p; };
      let lm;
      try { lm = await withTimeout(keep(mk('GPU')), 8000, 'gpu'); } catch { lm = await withTimeout(keep(mk('CPU')), 8000, 'cpu'); }
      if (!H.on || seq !== H.seq) { try { lm.close(); } catch { /* */ } return; }
      H.pendingLm = lm; // bascule transparente dès que la main est au repos (loop)
    } catch {
      H.mpTried = false; // silencieux : le détecteur local continue ; réessai possible à la prochaine activation
      if (late) late.then((lm) => { if (H.on && seq === H.seq && !H.pendingLm) H.pendingLm = lm; else try { lm.close(); } catch { /* */ } }).catch(() => {});
    }
  }
  function mountFallback() {
    // Pas de caméra : HUD flottant dans le salon avec le bouton « Envoyer mon cœur ».
    if (H.hud) return;
    H.hud = el('div', 'har-hud har-float'); const room = $('#liveRoom'); if (room) room.appendChild(H.hud);
  }
  function disable() {
    H.on = false; H.seq++;
    cancelAnimationFrame(H.raf); H.raf = 0;
    if (H.lm) { try { H.lm.close(); } catch { /* */ } H.lm = null; }
    if (H.pendingLm) { try { H.pendingLm.close(); } catch { /* */ } H.pendingLm = null; }
    H.vis = null; H.mpTried = false; H.mode = 'local';
    H.g = null; H.parts = []; H.flights = []; H.res = null; H.prevPalm = null; H.fallback = false;
    unmountOverlay(); render();
  }
  function render() { const b = $('#lrHeartAR'); if (b) { b.classList.toggle('on', H.on); b.setAttribute('aria-pressed', H.on ? 'true' : 'false'); b.title = '💖 ' + TXT.btn.fr + ' / ' + TXT.btn.ar; } }

  // ---------- Boucle 60 fps : détection (à chaque nouvelle image vidéo) + rendu ----------
  function loop() {
    if (!H.on) return;
    H.raf = requestAnimationFrame(loop);
    const R = window.Salon && window.Salon.state;
    if (!R) return disable();
    if (!H.fallback && !R.stream) { disable(); return; }
    if (!H.fallback && !mount()) return;
    const now = performance.now(); const t = now / 1000;
    let st = null;
    // Bascule transparente vers MediaPipe (21 points) quand il est prêt et que la main est au repos.
    if (H.pendingLm && H.g && H.g.state === 'idle') { H.lm = H.pendingLm; H.pendingLm = null; H.g = window.HeartGesture.createHeartGesture(); H.mode = 'mp'; H.lastState = null; H.prevPalm = null; H.sm = null; }
    if (H.tile && H.g) {
      const v = H.tile.video;
      if (H.mode === 'mp' && H.lm) {
        if (v.readyState >= 2 && v.currentTime !== H.last) {
          H.last = v.currentTime; const ts = Math.max(now, H.lastTs + 1); H.lastTs = ts;
          try { const res = H.lm.detectForVideo(v, ts); H.res = res && res.landmarks ? res.landmarks : []; } catch { H.res = []; }
          const hand = window.HeartGesture.pickHand(H.res, H.prevPalm);
          st = H.g.update(hand, now);
          H.prevPalm = hand ? window.HeartGesture.palmCenter(hand) : null;
          H.lastState = st;
          if (st.event === 'throw') throwHeart(st.intensity, st.from, 'gesture');
        } else st = H.lastState || null;
      } else if (H.vis && v.readyState >= 2 && v.videoWidth > 0) {
        if (now - H.lastSample >= 66) { // ~15 fps
          H.lastSample = now;
          let d = null; try { H.offCtx.drawImage(v, 0, 0, 96, 128); d = H.offCtx.getImageData(0, 0, 96, 128).data; } catch { /* */ }
          const r = H.vis.feed(d, now, { hold: H.g.state === 'holding' || H.g.state === 'charging' });
          if (r.ready) {
            st = H.g.updateBlob(r.obs, now);
            H.prevPalm = r.obs ? { x: r.obs.x, y: r.obs.y } : null;
            H.lastState = st;
            if (st.event === 'throw') throwHeart(st.intensity, st.from, 'gesture');
          }
        } else st = H.lastState || null;
      } else st = H.lastState || null;
    }
    const c = H.canvas; if (!c) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1); const cw = c.clientWidth, ch = c.clientHeight;
    if (c.width !== Math.round(cw * dpr) || c.height !== Math.round(ch * dpr)) { c.width = Math.round(cw * dpr); c.height = Math.round(ch * dpr); }
    c.classList.toggle('mirror', !!(H.tile && H.tile.box.classList.contains('mirror')));
    const ctx = H.ctx; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, cw, ch);
    const map = mapper(H.tile ? H.tile.video : {}, cw, ch);
    if (st && !H.fallback) {
      if (st.state === 'charging' && H.prevPalm) {
        const p = map(H.prevPalm); const r = p.unit * 0.07;
        ctx.save(); ctx.strokeStyle = 'rgba(255,120,180,.9)'; ctx.lineWidth = 4; ctx.shadowColor = '#ff4f9a'; ctx.shadowBlur = 12;
        ctx.beginPath(); ctx.arc(p.x, p.y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * st.progress); ctx.stroke(); ctx.restore();
        drawHeart(ctx, p.x, p.y, r * 1.2 * st.progress, t, 0.35 + 0.5 * st.progress);
        hud('charging', 'tap');
      } else if (st.state === 'holding' && st.heart) {
        H.sm = H.sm ? { x: H.sm.x + (st.heart.x - H.sm.x) * 0.4, y: H.sm.y + (st.heart.y - H.sm.y) * 0.4 } : { x: st.heart.x, y: st.heart.y };
        const p = map(H.sm); const s = p.unit * 0.2;
        if (Math.random() < 0.6) H.parts.push({ x: p.x + (Math.random() - 0.5) * s * 0.6, y: p.y + (Math.random() - 0.5) * s * 0.4, vx: (Math.random() - 0.5) * 30, vy: -20 - Math.random() * 40, life: 1, r: 1.5 + Math.random() * 2.5, c: Math.random() < 0.5 ? '#ffd76a' : '#ff9cc8' });
        drawHeart(ctx, p.x, p.y, s, t);
        hud('ready', 'tap');
      } else if (st.state === 'idle') hud('hint', 'tap');
    }
    // particules + cœurs lancés
    const dt = 1 / 60;
    H.parts = H.parts.filter((q) => (q.life -= dt * 1.4) > 0);
    for (const q of H.parts) { q.x += q.vx * dt; q.y += q.vy * dt; sparkle(ctx, q.x, q.y, q.r * q.life, q.c); }
    H.flights = H.flights.filter((f) => now - f.t0 < 900);
    for (const f of H.flights) {
      const k = (now - f.t0) / 900; const e = 1 - Math.pow(1 - k, 3);
      const x = f.x + (cw / 2 - f.x) * e, y = f.y + (ch * 0.42 - f.y) * e - Math.sin(k * Math.PI) * ch * 0.08;
      drawHeart(ctx, x, y, f.s * (1 + e * 3.2), t, 1 - k * k);
      if (k < 0.35) for (let i = 0; i < 3; i++) H.parts.push({ x, y, vx: (Math.random() - 0.5) * 260, vy: (Math.random() - 0.5) * 260, life: 1, r: 2 + Math.random() * 3, c: Math.random() < 0.5 ? '#ffd76a' : '#ffffff' });
    }
  }

  // ---------- Lancer ----------
  function throwHeart(intensity, from, how) {
    if (H.canvas) {
      const cw = H.canvas.clientWidth, ch = H.canvas.clientHeight; const map = mapper(H.tile ? H.tile.video : {}, cw, ch);
      const p = from ? map(from) : { x: cw / 2, y: ch * 0.75, unit: Math.min(cw, ch) };
      H.flights.push({ x: p.x, y: p.y, s: p.unit * 0.2, t0: performance.now() });
    }
    hud('sent', H.fallback ? true : 'tap'); setTimeout(() => { if (!H.on) return; H.shown = ''; if (H.fallback) hud(H.fbKey || 'noAr', true); }, 1600);
    if (!socket || !H.live) return;
    socket.timeout(8000).emit('live:heart_throw', { id: H.live, intensity: Math.round((intensity || 1) * 100) / 100, gesture: how === 'gesture' }, (err, r) => {
      if (err || !r) return;
      if (r.error === 'cooldown') toast(P('wait'));
      else if (r.error) toast(W().errMsg({ code: r.error }));
    });
  }
  function manualSend() {
    if (!H.g) H.g = window.HeartGesture.createHeartGesture();
    const r = H.g.manualThrow(performance.now());
    if (r.event !== 'throw') return toast(P('wait'));
    throwHeart(1, r.from, 'button');
  }

  // ---------- Pluie de cœurs plein écran (destinataires) ----------
  let shower = null;
  function startShower(m, mine) {
    if (!shower) {
      const c = el('canvas', 'har-shower'); document.body.appendChild(c);
      shower = { c, ctx: c.getContext('2d'), items: [], raf: 0 };
    }
    const S = shower; const vw = window.innerWidth, vh = window.innerHeight; const now = performance.now();
    const n = Math.round(Math.max(40, Math.min(60, 40 + ((Number(m.intensity) || 1) - 0.6) * 15)));
    for (let i = 0; i < n; i++) {
      const burst = i < n * 0.4; const a = Math.random() * Math.PI * 2; const sp = 260 + Math.random() * 520;
      S.items.push(burst
        ? { kind: 'h', x: vw / 2, y: vh * 0.5, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 260, g: 520, s: 18 + Math.random() * 34, t0: now + Math.random() * 250, life: 2600 + Math.random() * 1200, rot: (Math.random() - 0.5) * 2 }
        : { kind: 'h', x: Math.random() * vw, y: vh + 40 + Math.random() * vh * 0.3, vx: (Math.random() - 0.5) * 60, vy: -(180 + Math.random() * 260), g: -10, s: 14 + Math.random() * 40, t0: now + Math.random() * 1400, life: 2800 + Math.random() * 900, rot: (Math.random() - 0.5) * 1.5 });
    }
    for (let i = 0; i < 46; i++) S.items.push({ kind: 's', x: Math.random() * vw, y: Math.random() * vh, vx: 0, vy: -20 - Math.random() * 40, g: 0, s: 2 + Math.random() * 4, t0: now + Math.random() * 2200, life: 900 + Math.random() * 900, c: Math.random() < 0.5 ? '#ffd76a' : '#ff9cc8' });
    banner(m, mine); chime();
    if (!S.raf) S.raf = requestAnimationFrame(showerLoop);
  }
  function showerLoop() {
    const S = shower; if (!S) return;
    const now = performance.now(); const c = S.c; const dpr = Math.min(2, window.devicePixelRatio || 1);
    const vw = window.innerWidth, vh = window.innerHeight;
    if (c.width !== Math.round(vw * dpr) || c.height !== Math.round(vh * dpr)) { c.width = Math.round(vw * dpr); c.height = Math.round(vh * dpr); }
    const ctx = S.ctx; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, vw, vh);
    S.items = S.items.filter((it) => now - it.t0 < it.life);
    const t = now / 1000;
    for (const it of S.items) {
      const age = (now - it.t0) / 1000; if (age < 0) continue;
      const k = age / (it.life / 1000); const alpha = k < 0.12 ? k / 0.12 : 1 - Math.max(0, (k - 0.6) / 0.4);
      const x = it.x + it.vx * age + Math.sin(age * 3 + it.s) * 12; const y = it.y + it.vy * age + 0.5 * it.g * age * age;
      if (it.kind === 's') { ctx.globalAlpha = Math.max(0, alpha); sparkle(ctx, x, y, it.s, it.c); ctx.globalAlpha = 1; continue; }
      ctx.save(); ctx.translate(x, y); ctx.rotate(Math.sin(age * 2 + it.rot) * 0.35);
      drawHeart(ctx, 0, 0, it.s * (0.8 + Math.min(1, age * 3) * 0.4), t + it.rot, Math.max(0, alpha)); ctx.restore();
    }
    if (S.items.length) S.raf = requestAnimationFrame(showerLoop);
    else { S.raf = 0; c.remove(); shower = null; }
  }
  function banner(m, mine) {
    const b = el('div', 'har-banner');
    const name = (m.fromName || '').slice(0, 40);
    b.textContent = mine ? '💖 ' + P('mine') : '💖 ' + name + ' ' + P('got');
    document.body.appendChild(b);
    setTimeout(() => b.classList.add('out'), 3300); setTimeout(() => b.remove(), 3900);
  }
  function unlockAudio() {
    try { if (!audio) { const A = window.AudioContext || window.webkitAudioContext; if (A) audio = new A(); } if (audio && audio.state === 'suspended') audio.resume().catch(() => {}); } catch { /* */ }
  }
  function chime() {
    try {
      if (!audio || audio.state !== 'running') return;
      const t0 = audio.currentTime; const out = audio.createGain(); out.gain.value = 0.12; out.connect(audio.destination);
      const tone = (f, at, d, type = 'sine') => { const o = audio.createOscillator(); const g = audio.createGain(); o.type = type; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t0 + at); g.gain.exponentialRampToValueAtTime(1, t0 + at + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + d); o.connect(g); g.connect(out); o.start(t0 + at); o.stop(t0 + at + d + 0.05); };
      tone(70, 0, 0.18, 'sine'); tone(62, 0.24, 0.2, 'sine'); // battement de cœur
      tone(1046.5, 0.05, 0.6); tone(1318.5, 0.15, 0.6); tone(1568, 0.27, 0.8); // carillon
    } catch { /* */ }
  }

  // ---------- Câblage ----------
  function onOpen(e) { const d = e.detail || {}; if (H.on) disable(); H.live = d.id; H.self = d.self; render(); }
  function onClose() { if (H.on) disable(); H.live = null; H.self = null; }
  function bindSocket(s) {
    if (socket === s) return; socket = s;
    s.on('live:heart_shower', (m) => {
      if (!H.live || !m || m.id !== H.live) return;
      startShower(m, m.fromSid === H.self);
    });
  }
  function init() {
    const b = $('#lrHeartAR'); if (!b) return;
    b.addEventListener('click', () => { if (H.on) disable(); else enable(); });
    document.addEventListener('salon:open', onOpen);
    document.addEventListener('salon:close', onClose);
    document.addEventListener('watine:socket', (e) => bindSocket(e.detail));
    document.addEventListener('watine:lang', () => { H.shown = ''; render(); });
    document.addEventListener('pointerdown', unlockAudio, { passive: true });
    if (window.Salon && window.Salon.socket) bindSocket(window.Salon.socket);
    render();
  }
  init();
  window.LiveHeartAR = { get state() { return H; }, enable, disable, startShower, manualSend };
})();
