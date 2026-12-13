'use strict';
// Watine — messagerie multimédia : vocaux temps réel (enregistrement + aperçu), photos / vidéos / musique / documents
// avec APERÇU OBLIGATOIRE avant l'envoi, barre de progression, et lecteurs élégants dans les bulles.
(() => {
  const WA = () => window.WA;
  const $ = (s, r = document) => r.querySelector(s);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const lang = () => (WA() && WA().S && WA().S.lang) || localStorage.getItem('wa_lang') || 'ar';
  const TX = {
    media: { fr: 'Photo / Vidéo', ar: 'صورة / فيديو' }, music: { fr: 'Musique / Audio', ar: 'موسيقى / صوت' }, doc: { fr: 'Document', ar: 'مستند' },
    caption: { fr: 'Ajouter une légende…', ar: 'أضف تعليقًا…' }, send: { fr: 'Envoyer', ar: 'إرسال' }, cancel: { fr: 'Annuler', ar: 'إلغاء' },
    del: { fr: 'Supprimer', ar: 'حذف' }, preview: { fr: 'Aperçu', ar: 'معاينة' }, rec: { fr: 'Enregistrement', ar: 'تسجيل' },
    voice: { fr: 'Message vocal', ar: 'رسالة صوتية' }, sending: { fr: 'Envoi…', ar: 'جارٍ الإرسال…' },
    tooBig: { fr: 'Fichier trop volumineux (25 Mo maximum).', ar: 'الملف كبير جدًا (25 ميغابايت كحد أقصى).' },
    badType: { fr: 'Type de fichier non autorisé.', ar: 'نوع الملف غير مسموح.' },
    noMic: { fr: 'Micro indisponible ou refusé.', ar: 'الميكروفون غير متاح أو مرفوض.' },
    tooShort: { fr: 'Vocal trop court.', ar: 'التسجيل قصير جدًا.' }, download: { fr: 'Télécharger', ar: 'تنزيل' },
    attach: { fr: 'Joindre un fichier', ar: 'إرفاق ملف' }, failed: { fr: 'Échec de l’envoi.', ar: 'فشل الإرسال.' },
  };
  const P = (k) => (TX[k] && (TX[k][lang()] || TX[k].fr)) || k;
  const MAX = 25 * 1024 * 1024;
  const MAX_REC_MS = 5 * 60 * 1000;
  const ACCEPT = { media: 'image/*,video/*', audio: 'audio/*,.mp3,.m4a,.wav,.ogg,.aac,.flac', doc: '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip,.rar' };
  const toast = (m) => { try { WA().toast(m); } catch { /* */ } };

  // ---------- utilitaires ----------
  function fmtSize(n) {
    n = Number(n) || 0; const ar = lang() === 'ar';
    if (n < 1024) return n + (ar ? ' بايت' : ' o');
    if (n < 1048576) return Math.round(n / 1024) + (ar ? ' ك.ب' : ' Ko');
    return (n / 1048576).toLocaleString(ar ? 'ar' : 'fr-FR', { maximumFractionDigits: 1 }) + (ar ? ' م.ب' : ' Mo');
  }
  function fmtDur(ms) { const s = Math.max(0, Math.round((Number(ms) || 0) / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
  const extOf = (name) => { const m = /\.([a-z0-9]{1,8})$/i.exec(String(name || '')); return m ? m[1].toLowerCase() : ''; };
  function badgeFor(name) { const e = extOf(name); return ({ docx: 'DOCX', doc: 'DOC', xlsx: 'XLS', xls: 'XLS', pptx: 'PPT', ppt: 'PPT', pdf: 'PDF', zip: 'ZIP', rar: 'RAR', txt: 'TXT', csv: 'CSV' })[e] || (e ? e.toUpperCase().slice(0, 4) : 'FILE'); }
  function kindOfFile(file, pick) {
    const t = String((file && file.type) || ''); const e = extOf(file && file.name);
    if (pick === 'doc') return /^(image|video|audio)\//.test(t) ? (t.startsWith('image/') && !/svg/.test(t) ? 'image' : t.split('/')[0]) : 'doc';
    if (/^image\//.test(t) && !/svg/.test(t)) return 'image';
    if (/^video\//.test(t)) return 'video';
    if (/^audio\//.test(t) || /^(mp3|m4a|wav|ogg|aac|flac|opus)$/.test(e)) return 'audio';
    return 'doc';
  }
  function pickRecorderMime() {
    const MR = window.MediaRecorder; if (!MR || typeof MR.isTypeSupported !== 'function') return '';
    return ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/ogg'].find((t) => { try { return MR.isTypeSupported(t); } catch { return false; } }) || '';
  }
  const recExt = (mime) => (/mp4|aac|m4a/.test(mime) ? 'm4a' : /ogg/.test(mime) ? 'ogg' : 'webm');
  function errMsg(code) { return code === 'file_too_large' || code === 'too_large' ? P('tooBig') : code === 'file_type' ? P('badType') : (WA() && WA().errText ? WA().errText(code) : P('failed')); }

  // Envoi binaire avec progression (XHR) vers /api/media/file.
  function upload(blob, meta, onProgress) {
    return new Promise((resolve, reject) => {
      const x = new XMLHttpRequest();
      const qs = new URLSearchParams({ kind: meta.kind || '', name: meta.name || '', dur: String(Math.round(meta.dur || 0)) });
      x.open('POST', '/api/media/file?' + qs.toString());
      const tok = WA() && WA().S && WA().S.token; if (tok) x.setRequestHeader('Authorization', 'Bearer ' + tok);
      x.setRequestHeader('Content-Type', blob.type || 'application/octet-stream');
      x.upload.onprogress = (e) => { if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total); };
      x.onload = () => { let d = {}; try { d = JSON.parse(x.responseText || '{}'); } catch { /* */ } if (x.status >= 200 && x.status < 300) resolve(d); else reject(Object.assign(new Error('upload'), { code: d.error || (x.status === 413 ? 'file_too_large' : 'network') })); };
      x.onerror = () => reject(Object.assign(new Error('network'), { code: 'network' }));
      x.send(blob);
    });
  }

  // ---------- lecteur vocal / musique (bulles + aperçu) ----------
  let playing = null;
  function bars(seed, n = 32) {
    let h = 2166136261; for (const c of String(seed)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
    const out = []; for (let i = 0; i < n; i++) { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; out.push(0.25 + ((h >>> 0) % 1000) / 1333); } return out;
  }
  function player(url, durMs, cls) {
    const box = el('div', 'vplayer ' + (cls || ''));
    const btn = el('button', 'vp-btn', '▶'); btn.type = 'button'; btn.setAttribute('aria-label', 'play');
    const wave = el('div', 'vp-wave'); const hs = bars(url);
    for (const h of hs) { const i = el('i'); i.style.height = Math.round(h * 100) + '%'; wave.appendChild(i); }
    const time = el('span', 'vp-time', durMs ? fmtDur(durMs) : '0:00');
    box.append(btn, wave, time);
    let a = null;
    const total = () => (a && isFinite(a.duration) && a.duration > 0 ? a.duration * 1000 : durMs || 0);
    const paint = () => {
      const p = a && total() ? Math.min(1, (a.currentTime * 1000) / total()) : 0;
      const on = Math.round(p * hs.length); [...wave.children].forEach((b, k) => b.classList.toggle('on', k < on));
      time.textContent = a && (a.currentTime > 0 || !a.paused) ? fmtDur(a.currentTime * 1000) + (total() ? ' / ' + fmtDur(total()) : '') : (total() ? fmtDur(total()) : '0:00');
    };
    const ensure = () => {
      if (a) return a;
      a = new Audio(); a.preload = 'metadata'; a.src = url;
      a.addEventListener('timeupdate', paint); a.addEventListener('loadedmetadata', paint);
      a.addEventListener('play', () => { btn.textContent = '❚❚'; box.classList.add('playing'); });
      a.addEventListener('pause', () => { btn.textContent = '▶'; box.classList.remove('playing'); });
      a.addEventListener('ended', () => { a.currentTime = 0; paint(); });
      return a;
    };
    btn.addEventListener('click', (e) => {
      e.stopPropagation(); const au = ensure();
      if (au.paused) { if (playing && playing !== au) playing.pause(); playing = au; au.play().catch(() => toast(P('failed'))); } else au.pause();
    });
    wave.addEventListener('click', (e) => {
      e.stopPropagation(); const au = ensure(); const r = wave.getBoundingClientRect();
      let p = (e.clientX - r.left) / r.width; if (getComputedStyle(wave).direction === 'rtl') p = 1 - p;
      const t = (total() / 1000) * Math.max(0, Math.min(1, p)); if (isFinite(t)) { try { au.currentTime = t; } catch { /* */ } } paint();
    });
    return box;
  }

  // ---------- rendu dans les bulles ----------
  function renderAttachment(a, mine) {
    const k = a.kind;
    if (k === 'voice') { const w = el('div', 'att att-voice'); w.append(el('span', 'att-ico', '🎤'), player(a.url, a.duration, 'vp-voice')); return w; }
    if (k === 'audio') {
      const w = el('div', 'att att-music');
      const head = el('div', 'att-music-head'); head.append(el('span', 'att-ico music', '🎵'));
      const t = el('div', 'att-music-meta'); t.append(el('strong', 'att-name', a.name || 'Audio'), el('span', 'att-size', a.size ? fmtSize(a.size) : ''));
      const dl = el('a', 'att-dl', '⬇'); dl.href = a.url; dl.setAttribute('download', a.name || ''); dl.title = P('download'); dl.addEventListener('click', (e) => e.stopPropagation());
      head.append(t, dl); w.append(head, player(a.url, a.duration, 'vp-music')); return w;
    }
    if (k === 'video') { const v = el('video', 'att att-video'); v.controls = true; v.playsInline = true; v.setAttribute('playsinline', ''); v.preload = 'metadata'; v.src = a.url; return v; }
    if (k === 'image') { const img = el('img', 'photo'); img.src = a.url; img.loading = 'lazy'; return img; }
    const d = el('a', 'att att-doc'); d.href = a.url; d.target = '_blank'; d.rel = 'noopener'; d.setAttribute('download', a.name || '');
    d.addEventListener('click', (e) => e.stopPropagation());
    const meta = el('div', 'att-doc-meta'); meta.append(el('strong', 'att-name', a.name || 'Document'), el('span', 'att-size', (a.size ? fmtSize(a.size) : '') + ' · ' + P('download')));
    d.append(el('span', 'att-badge b-' + badgeFor(a.name).toLowerCase(), badgeFor(a.name)), meta, el('span', 'att-dl', '⬇'));
    return d;
  }

  // ---------- feuille « joindre » ----------
  let pickKind = 'media';
  function toggleSheet(show) {
    const s = $('#attachSheet'); if (!s) return;
    s.hidden = show === undefined ? !s.hidden : !show;
    $('#attachBtn').classList.toggle('on', !s.hidden);
  }
  function pick(kind) {
    pickKind = kind; toggleSheet(false);
    const f = $('#fileInput'); f.accept = ACCEPT[kind] || ''; f.click();
  }
  function onFile(file) {
    if (!file) return;
    if (file.size > MAX) return toast(P('tooBig'));
    const kind = kindOfFile(file, pickKind);
    showPreview({ blob: file, kind, name: file.name || 'fichier', size: file.size, url: URL.createObjectURL(file), dur: 0 });
  }

  // ---------- aperçu avant envoi (obligatoire) ----------
  let cur = null;
  function closePreview(keepUrl) {
    const box = $('#sendPreview'); if (box) { box.querySelectorAll('video,audio').forEach((m) => { try { m.pause(); } catch { /* */ } }); box.hidden = true; box.textContent = ''; }
    if (cur && !keepUrl && cur.url) URL.revokeObjectURL(cur.url);
    if (playing) { try { playing.pause(); } catch { /* */ } }
    cur = null; document.body.classList.remove('has-preview');
  }
  function showPreview(item) {
    closePreview(); cur = item;
    const box = $('#sendPreview'); box.textContent = ''; box.hidden = false; box.dataset.kind = item.kind; document.body.classList.add('has-preview');
    const card = el('div', 'pv-card pv-' + item.kind);
    if (item.kind === 'image') { const i = el('img', 'pv-img'); i.src = item.url; i.alt = item.name; card.appendChild(i); }
    else if (item.kind === 'video') { const v = el('video', 'pv-video'); v.controls = true; v.playsInline = true; v.setAttribute('playsinline', ''); v.preload = 'metadata'; v.src = item.url; v.addEventListener('loadedmetadata', () => { if (isFinite(v.duration)) item.dur = v.duration * 1000; }); card.appendChild(v); }
    else if (item.kind === 'audio') {
      const m = el('div', 'pv-music'); m.append(el('span', 'att-ico music', '🎵'));
      const au = el('audio', 'pv-audio'); au.controls = true; au.preload = 'metadata'; au.src = item.url; au.addEventListener('loadedmetadata', () => { if (isFinite(au.duration)) item.dur = au.duration * 1000; });
      const meta = el('div', 'pv-music-meta'); meta.append(el('strong', 'att-name', item.name), au); m.appendChild(meta); card.appendChild(m);
    } else if (item.kind === 'voice') { const v = el('div', 'pv-voice'); v.append(el('span', 'att-ico', '🎤'), el('strong', '', P('voice')), player(item.url, item.dur, 'vp-voice')); card.appendChild(v); }
    else { const d = el('div', 'pv-doc'); d.append(el('span', 'att-badge b-' + badgeFor(item.name).toLowerCase(), badgeFor(item.name))); card.appendChild(d); }
    const info = el('div', 'pv-info'); info.append(el('span', 'pv-name', item.kind === 'voice' ? P('voice') + ' · ' + fmtDur(item.dur) : item.name), el('span', 'pv-size', fmtSize(item.size)));
    const cap = el('input', 'pv-caption'); cap.id = 'pvCaption'; cap.maxLength = 2000; cap.placeholder = P('caption'); cap.value = ($('#msgInput') && $('#msgInput').value.trim()) || '';
    if (item.kind === 'voice') cap.hidden = true;
    const prog = el('div', 'pv-progress'); prog.hidden = true; const bar = el('i'); prog.appendChild(bar);
    const actions = el('div', 'pv-actions');
    const cancel = el('button', 'btn ghost pv-cancel', '✕ ' + (item.kind === 'voice' ? P('del') : P('cancel'))); cancel.type = 'button'; cancel.id = 'pvCancel';
    const send = el('button', 'btn primary pv-send', P('send') + ' ➤'); send.type = 'button'; send.id = 'pvSend';
    cancel.addEventListener('click', () => closePreview());
    send.addEventListener('click', () => sendCurrent(cap.value.trim(), send, cancel, prog, bar));
    cap.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); send.click(); } });
    actions.append(cancel, send);
    box.append(card, info, cap, prog, actions);
    if (item.kind !== 'voice') setTimeout(() => cap.focus({ preventScroll: true }), 50);
  }
  async function sendCurrent(caption, send, cancel, prog, bar) {
    const item = cur; if (!item) return;
    send.disabled = true; cancel.disabled = true; prog.hidden = false; send.textContent = P('sending');
    try {
      let blob = item.blob;
      if (item.kind === 'image' && !/gif/.test(blob.type) && WA().compressImage && blob.size > 350 * 1024) { try { blob = await WA().compressImage(blob); } catch { /* fichier original */ } }
      const r = await upload(blob, { kind: item.kind, name: item.name, dur: item.dur }, (p) => { bar.style.width = Math.round(p * 100) + '%'; });
      bar.style.width = '100%';
      const att = { kind: r.kind, url: item.url, name: r.name, size: r.size, duration: r.duration || item.dur || null, mime: r.mime };
      WA().sendMessage(caption, r.id, r.kind === 'image' ? item.url : null, att);
      if ($('#msgInput') && caption && $('#msgInput').value.trim() === caption) { $('#msgInput').value = ''; $('#msgInput').dispatchEvent(new Event('input')); }
      const u = item.url; closePreview(true); setTimeout(() => URL.revokeObjectURL(u), 120000);
    } catch (e) {
      toast(errMsg(e.code)); send.disabled = false; cancel.disabled = false; prog.hidden = true; send.textContent = P('send') + ' ➤';
    }
  }

  // ---------- vocaux : enregistrement temps réel ----------
  let R = null;
  async function startRec() {
    if (R) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) return toast(P('noMic'));
    closePreview(); toggleSheet(false);
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
    catch { return toast(P('noMic')); }
    const mime = pickRecorderMime();
    let rec; try { rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream); } catch { rec = new MediaRecorder(stream); }
    R = { stream, rec, mime: rec.mimeType || mime || 'audio/webm', chunks: [], t0: Date.now(), raf: 0, ticker: 0, ctx: null, an: null, mode: null };
    rec.ondataavailable = (e) => { if (e.data && e.data.size) R && R.chunks.push(e.data); };
    rec.onstop = finishRec;
    rec.start(250);
    try { // niveau audio en direct (AnalyserNode) — repli animé si indisponible
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) { R.ctx = new AC(); const src = R.ctx.createMediaStreamSource(stream); R.an = R.ctx.createAnalyser(); R.an.fftSize = 256; src.connect(R.an); }
    } catch { R.an = null; }
    showRecBar();
  }
  function showRecBar() {
    const bar = $('#recBar'); bar.textContent = ''; bar.hidden = false; document.body.classList.add('recording');
    const cancel = el('button', 'rec-btn rec-cancel', '🗑️'); cancel.type = 'button'; cancel.title = P('cancel'); cancel.id = 'recCancel';
    const dot = el('span', 'rec-dot'); const time = el('span', 'rec-time', '0:00'); time.id = 'recTime';
    const wave = el('div', 'rec-wave'); for (let i = 0; i < 28; i++) wave.appendChild(el('i'));
    const stop = el('button', 'rec-btn rec-stop', '⏹️'); stop.type = 'button'; stop.title = P('preview'); stop.id = 'recStop';
    const send = el('button', 'rec-btn rec-send', '➤'); send.type = 'button'; send.title = P('send'); send.id = 'recSend';
    cancel.addEventListener('click', () => stopRec('cancel')); stop.addEventListener('click', () => stopRec('preview')); send.addEventListener('click', () => stopRec('send'));
    bar.append(cancel, dot, time, wave, stop, send);
    const data = R.an ? new Uint8Array(R.an.frequencyBinCount) : null; const bs = [...wave.children];
    const loop = () => {
      if (!R) return;
      const ms = Date.now() - R.t0; time.textContent = fmtDur(ms);
      if (ms >= MAX_REC_MS) return stopRec('preview');
      if (R.an && data) { R.an.getByteFrequencyData(data); const step = Math.floor(data.length / bs.length) || 1; bs.forEach((b, i) => { let s = 0; for (let k = 0; k < step; k++) s += data[i * step + k] || 0; b.style.height = Math.max(8, Math.min(100, (s / step / 255) * 160)) + '%'; }); }
      else bs.forEach((b, i) => { b.style.height = (20 + 40 * Math.abs(Math.sin(ms / 180 + i))) + '%'; });
      R.raf = requestAnimationFrame(loop);
    };
    loop();
  }
  function stopRec(mode) { if (!R || R.mode) return; R.mode = mode; try { if (R.rec.state !== 'inactive') R.rec.stop(); else finishRec(); } catch { finishRec(); } }
  function cleanupRec() {
    if (!R) return; cancelAnimationFrame(R.raf);
    try { R.stream.getTracks().forEach((t) => t.stop()); } catch { /* */ }
    try { if (R.ctx) R.ctx.close(); } catch { /* */ }
    const bar = $('#recBar'); if (bar) { bar.hidden = true; bar.textContent = ''; } document.body.classList.remove('recording');
  }
  function finishRec() {
    if (!R) return; const r = R; const dur = Date.now() - r.t0; cleanupRec(); R = null;
    if (r.mode === 'cancel' || !r.mode) return;
    if (dur < 700 || !r.chunks.length) return toast(P('tooShort'));
    const type = String(r.mime).split(';')[0] || 'audio/webm';
    const blob = new Blob(r.chunks, { type });
    const item = { blob, kind: 'voice', name: 'vocal-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + '.' + recExt(type), size: blob.size, url: URL.createObjectURL(blob), dur };
    if (r.mode === 'preview') return showPreview(item);
    // envoi direct : aperçu caché, mais même chemin d'envoi (progression + temps réel)
    showPreview(item); const s = $('#pvSend'); if (s) s.click();
  }

  // ---------- câblage ----------
  function init() {
    const ab = $('#attachBtn'); if (!ab) return;
    ab.addEventListener('click', (e) => { e.stopPropagation(); toggleSheet(); });
    document.querySelectorAll('#attachSheet [data-pick]').forEach((b) => b.addEventListener('click', () => pick(b.dataset.pick)));
    $('#fileInput').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; onFile(f); });
    $('#micBtn').addEventListener('click', startRec);
    document.addEventListener('click', (e) => { const s = $('#attachSheet'); if (s && !s.hidden && !e.target.closest('#attachSheet, #attachBtn')) toggleSheet(false); });
    // quitter la conversation : on arrête l'enregistrement et on ferme l'aperçu
    const main = $('#main');
    if (main && window.MutationObserver) new MutationObserver(() => { if (!main.classList.contains('in-chat')) { if (R) stopRec('cancel'); if (cur) closePreview(); } }).observe(main, { attributes: true, attributeFilter: ['class'] });
    const relabel = () => { const map = { media: '📷 ' + P('media'), audio: '🎵 ' + P('music'), doc: '📄 ' + P('doc') }; document.querySelectorAll('#attachSheet [data-pick]').forEach((b) => { b.textContent = map[b.dataset.pick]; }); ab.title = P('attach'); };
    relabel(); document.addEventListener('wa:lang', relabel);
  }
  init();
  window.ChatMedia = { renderAttachment, player, fmtSize, fmtDur, pickRecorderMime, kindOfFile, badgeFor, startRec, stopRec, showPreview, closePreview, upload, ACCEPT, MAX };
})();
