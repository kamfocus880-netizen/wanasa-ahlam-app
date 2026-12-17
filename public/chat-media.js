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
    attach: { fr: 'Joindre un fichier', ar: 'إرفاق ملف' }, voiceFx: { fr: 'Changer de voix', ar: 'تغيير الصوت' }, fxBusy: { fr: 'Transformation de la voix…', ar: 'جارٍ تحويل الصوت…' },
    fxFail: { fr: 'Effet de voix indisponible sur cet appareil.', ar: 'تأثير الصوت غير متاح على هذا الجهاز.' }, failed: { fr: 'Échec de l’envoi.', ar: 'فشل الإرسال.' },
  };
  const P = (k) => (TX[k] && (TX[k][lang()] || TX[k].fr)) || k;
  // ---------- icônes SVG modernes (style Lucide, trait fin, currentColor) ----------
  const ICONS = {
    trash: '<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="3" fill="currentColor" stroke="none"/>',
    mic: '<rect x="9" y="2" width="6" height="13" rx="3"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" x2="12" y1="19" y2="22"/>',
    clip: '<path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/>',
    play: '<path d="M7.5 4.8v14.4a1 1 0 0 0 1.53.85l11.4-7.2a1 1 0 0 0 0-1.7L9.03 3.95A1 1 0 0 0 7.5 4.8z" fill="currentColor" stroke="currentColor" stroke-width="1.6"/>',
    pause: '<rect x="6" y="4.5" width="4" height="15" rx="1.4" fill="currentColor" stroke="none"/><rect x="14" y="4.5" width="4" height="15" rx="1.4" fill="currentColor" stroke="none"/>',
    send: '<path d="m21.5 2.5-11 11"/><path d="m21.5 2.5-7 19-4-8.5-8.5-4z" fill="currentColor" stroke="currentColor" stroke-width="1.6"/>',
    x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    image: '<rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.09-3.09a2 2 0 0 0-2.82 0L6 21"/>',
    music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
    doc: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/>',
  };
  const NS = 'http://www.w3.org/2000/svg';
  function svgIcon(name) {
    const s = document.createElementNS(NS, 'svg');
    for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false', class: 'wi wi-' + name })) s.setAttribute(k, v);
    s.innerHTML = ICONS[name] || '';
    return s;
  }
  function icoSpan(cls, name) { const e = el('span', cls); e.appendChild(svgIcon(name)); return e; }
  function putIcon(node, name) { node.textContent = ''; node.appendChild(svgIcon(name)); }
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
    const btn = el('button', 'vp-btn'); putIcon(btn, 'play'); btn.type = 'button'; btn.setAttribute('aria-label', 'play');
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
      a.addEventListener('play', () => { putIcon(btn, 'pause'); box.classList.add('playing'); });
      a.addEventListener('pause', () => { putIcon(btn, 'play'); box.classList.remove('playing'); });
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

  // ---------- bouton « télécharger » (force ?download=1 → Content-Disposition: attachment) ----------
  function dlHref(url) {
    const u = String(url || '');
    if (/^\/media\//.test(u)) return u.split('?')[0] + '?download=1';
    return u;
  }
  function downloadName(a) {
    if (a.name) return a.name;
    const mime = String(a.mime || '').split(';')[0];
    const ext = ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp', 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov', 'audio/webm': 'webm', 'audio/mp4': 'm4a', 'audio/mpeg': 'mp3', 'audio/ogg': 'ogg', 'audio/wav': 'wav' })[mime] || '';
    const base = ({ image: 'photo', video: 'video', voice: 'vocal', audio: 'audio', doc: 'document' })[a.kind] || 'fichier';
    return base + (ext ? '.' + ext : '');
  }
  function downloadBtn(a, cls) {
    const d = el('a', 'media-dl ' + (cls || '')); d.href = dlHref(a.url); d.setAttribute('download', downloadName(a));
    d.title = P('download'); d.setAttribute('aria-label', P('download')); d.appendChild(svgIcon('download'));
    d.addEventListener('click', (e) => e.stopPropagation());
    return d;
  }

  // ---------- rendu dans les bulles ----------
  function renderAttachment(a, mine) {
    const k = a.kind;
    if (k === 'voice') { const w = el('div', 'att att-voice'); w.append(icoSpan('att-ico', 'mic'), player(a.url, a.duration, 'vp-voice')); return w; } // pas de bouton télécharger sur les vocaux
    if (k === 'audio') {
      const w = el('div', 'att att-music');
      const head = el('div', 'att-music-head'); head.append(icoSpan('att-ico music', 'music'));
      const t = el('div', 'att-music-meta'); t.append(el('strong', 'att-name', a.name || 'Audio'), el('span', 'att-size', a.size ? fmtSize(a.size) : ''));
      const dl = el('a', 'att-dl'); dl.appendChild(svgIcon('download')); dl.href = dlHref(a.url); dl.setAttribute('download', downloadName(a)); dl.setAttribute('aria-label', P('download')); dl.title = P('download'); dl.addEventListener('click', (e) => e.stopPropagation());
      head.append(t, dl); w.append(head, player(a.url, a.duration, 'vp-music')); return w;
    }
    if (k === 'video') { const w = el('div', 'att att-video-wrap'); const v = el('video', 'att-video'); v.controls = true; v.playsInline = true; v.setAttribute('playsinline', ''); v.preload = 'metadata'; v.src = a.url; w.append(v, downloadBtn(a, 'dl-video')); return w; }
    if (k === 'image') { const w = el('div', 'photo-wrap'); const img = el('img', 'photo'); img.src = a.url; img.loading = 'lazy'; w.append(img, downloadBtn(a, 'dl-photo')); return w; }
    const d = el('a', 'att att-doc'); d.href = dlHref(a.url); d.target = '_blank'; d.rel = 'noopener'; d.setAttribute('download', a.name || '');
    d.addEventListener('click', (e) => e.stopPropagation());
    const meta = el('div', 'att-doc-meta'); meta.append(el('strong', 'att-name', a.name || 'Document'), el('span', 'att-size', (a.size ? fmtSize(a.size) : '') + ' · ' + P('download')));
    d.append(el('span', 'att-badge b-' + badgeFor(a.name).toLowerCase(), badgeFor(a.name)), meta, icoSpan('att-dl', 'download'));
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
  // ---------- changeur de voix (public/voice-fx.js) ----------
  const VFX = () => window.VoiceFX;
  const voiceIds = () => (VFX() ? VFX().IDS : ['normal']);
  let voicePref = voiceIds().includes(localStorage.getItem('wa_voice')) ? localStorage.getItem('wa_voice') : 'normal';
  function setVoicePref(id) { voicePref = voiceIds().includes(id) ? id : 'normal'; localStorage.setItem('wa_voice', voicePref); const rv = $('#recVoice'); if (rv) paintRecVoice(rv); }
  function voiceName(id) { const V = VFX(); return V ? V.label(id, lang()) : id; }
  function paintRecVoice(b) { const p = VFX() ? VFX().get(voicePref) : { icon: '🎙️' }; b.textContent = ''; b.append(el('span', 'rv-ico', p.icon), el('span', 'rv-lbl', voiceName(voicePref).replace(/^\S+\s/, ''))); b.title = P('voiceFx'); b.setAttribute('aria-label', P('voiceFx') + ' : ' + voiceName(voicePref)); b.classList.toggle('on', voicePref !== 'normal'); }
  function voiceChips(item) {
    const row = el('div', 'pv-voices'); row.id = 'pvVoices'; row.setAttribute('role', 'radiogroup'); row.setAttribute('aria-label', P('voiceFx'));
    for (const id of voiceIds()) {
      const p = VFX().get(id); const b = el('button', 'pv-voice-chip' + (id === (item.voice || 'normal') ? ' on' : '')); b.type = 'button'; b.dataset.voice = id;
      b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', id === (item.voice || 'normal') ? 'true' : 'false');
      b.append(el('span', 'vc-ico', p.icon), el('span', 'vc-lbl', lang() === 'ar' ? p.ar : p.fr));
      b.addEventListener('click', () => { setVoicePref(id); applyVoice(item, id); });
      row.appendChild(b);
    }
    return row;
  }
  function refreshVoiceUi(item) {
    const row = $('#pvVoices'); if (row) row.querySelectorAll('[data-voice]').forEach((b) => { const on = b.dataset.voice === item.voice; b.classList.toggle('on', on); b.setAttribute('aria-checked', on ? 'true' : 'false'); b.classList.toggle('busy', on && !!item.processing); });
    const holder = item._voiceBox; if (holder) { const old = holder.querySelector('.vplayer'); const np = player(item.url, item.dur, 'vp-voice'); if (old) old.replaceWith(np); else holder.appendChild(np); }
    const sz = $('#sendPreview .pv-size'); if (sz) sz.textContent = item.processing ? P('fxBusy') : fmtSize(item.size);
  }
  // Transforme le vocal à partir de l'enregistrement ORIGINAL (on peut changer de voix autant de fois qu'on veut).
  function applyVoice(item, id) {
    if (!item.orig) item.orig = { blob: item.blob, url: item.url, name: item.name, size: item.size };
    item.voice = voiceIds().includes(id) ? id : 'normal';
    const prevUrl = item.url !== item.orig.url ? item.url : null;
    if (item.voice === 'normal' || !VFX()) {
      item.processing = null; Object.assign(item, { blob: item.orig.blob, url: item.orig.url, name: item.orig.name, size: item.orig.size });
      if (prevUrl) setTimeout(() => URL.revokeObjectURL(prevUrl), 1000);
      refreshVoiceUi(item); return Promise.resolve(item);
    }
    const want = item.voice;
    const job = VFX().transformBlob(item.orig.blob, want).then((r) => {
      if (item.voice !== want) return item;
      const old = item.url !== item.orig.url ? item.url : null;
      item.blob = r.blob; item.url = URL.createObjectURL(r.blob); item.size = r.blob.size;
      item.name = String(item.orig.name || 'vocal').replace(/\.[a-z0-9]+$/i, '') + '-' + want + '.wav';
      if (old) setTimeout(() => URL.revokeObjectURL(old), 1000);
      return item;
    }).catch(() => { toast(P('fxFail')); if (item.voice === want) { item.voice = 'normal'; Object.assign(item, { blob: item.orig.blob, url: item.orig.url, name: item.orig.name, size: item.orig.size }); } return item; })
      .finally(() => { if (item.processing === job) item.processing = null; if (cur === item) refreshVoiceUi(item); });
    item.processing = job; refreshVoiceUi(item);
    return job;
  }
  const setSendLabel = (b, t) => { b.textContent = ''; b.append(el('span', 'pv-lbl', t), svgIcon('send')); };
  let cur = null;
  function closePreview(keepUrl) {
    const box = $('#sendPreview'); if (box) { box.querySelectorAll('video,audio').forEach((m) => { try { m.pause(); } catch { /* */ } }); box.hidden = true; box.textContent = ''; }
    if (cur && !keepUrl && cur.url) URL.revokeObjectURL(cur.url);
    if (cur && cur.orig && cur.orig.url && cur.orig.url !== cur.url) { const u = cur.orig.url; setTimeout(() => URL.revokeObjectURL(u), 1000); }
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
      const m = el('div', 'pv-music'); m.append(icoSpan('att-ico music', 'music'));
      const au = el('audio', 'pv-audio'); au.controls = true; au.preload = 'metadata'; au.src = item.url; au.addEventListener('loadedmetadata', () => { if (isFinite(au.duration)) item.dur = au.duration * 1000; });
      const meta = el('div', 'pv-music-meta'); meta.append(el('strong', 'att-name', item.name), au); m.appendChild(meta); card.appendChild(m);
    } else if (item.kind === 'voice') { const v = el('div', 'pv-voice'); v.append(icoSpan('att-ico', 'mic'), el('strong', '', P('voice')), player(item.url, item.dur, 'vp-voice')); item._voiceBox = v; card.appendChild(v); if (VFX()) card.appendChild(voiceChips(item)); }
    else { const d = el('div', 'pv-doc'); d.append(el('span', 'att-badge b-' + badgeFor(item.name).toLowerCase(), badgeFor(item.name))); card.appendChild(d); }
    const info = el('div', 'pv-info'); info.append(el('span', 'pv-name', item.kind === 'voice' ? P('voice') + ' · ' + fmtDur(item.dur) : item.name), el('span', 'pv-size', fmtSize(item.size)));
    const cap = el('input', 'pv-caption'); cap.id = 'pvCaption'; cap.maxLength = 2000; cap.placeholder = P('caption'); cap.value = ($('#msgInput') && $('#msgInput').value.trim()) || '';
    if (item.kind === 'voice') cap.hidden = true;
    const prog = el('div', 'pv-progress'); prog.hidden = true; const bar = el('i'); prog.appendChild(bar);
    const actions = el('div', 'pv-actions');
    const cancel = el('button', 'btn ghost pv-cancel' + (item.kind === 'voice' ? ' pv-del' : '')); cancel.append(svgIcon(item.kind === 'voice' ? 'trash' : 'x'), el('span', 'pv-lbl', item.kind === 'voice' ? P('del') : P('cancel'))); cancel.type = 'button'; cancel.id = 'pvCancel';
    const send = el('button', 'btn primary pv-send'); setSendLabel(send, P('send')); send.type = 'button'; send.id = 'pvSend';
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
      if (item.processing) await item.processing; // la voix transformée est bien celle envoyée
      let blob = item.blob;
      if (item.kind === 'image' && !/gif/.test(blob.type) && WA().compressImage && blob.size > 350 * 1024) { try { blob = await WA().compressImage(blob); } catch { /* fichier original */ } }
      const r = await upload(blob, { kind: item.kind, name: item.name, dur: item.dur }, (p) => { bar.style.width = Math.round(p * 100) + '%'; });
      bar.style.width = '100%';
      const att = { kind: r.kind, url: item.url, name: r.name, size: r.size, duration: r.duration || item.dur || null, mime: r.mime };
      WA().sendMessage(caption, r.id, r.kind === 'image' ? item.url : null, att);
      if ($('#msgInput') && caption && $('#msgInput').value.trim() === caption) { $('#msgInput').value = ''; $('#msgInput').dispatchEvent(new Event('input')); }
      const u = item.url; closePreview(true); setTimeout(() => URL.revokeObjectURL(u), 120000);
    } catch (e) {
      toast(errMsg(e.code)); send.disabled = false; cancel.disabled = false; prog.hidden = true; setSendLabel(send, P('send'));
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
    const cancel = el('button', 'rec-btn rec-cancel'); putIcon(cancel, 'trash'); cancel.type = 'button'; cancel.title = P('cancel'); cancel.setAttribute('aria-label', P('cancel')); cancel.id = 'recCancel';
    const dot = el('span', 'rec-dot'); const time = el('span', 'rec-time', '0:00'); time.id = 'recTime';
    const wave = el('div', 'rec-wave'); for (let i = 0; i < 28; i++) wave.appendChild(el('i'));
    const stop = el('button', 'rec-btn rec-stop'); putIcon(stop, 'stop'); stop.type = 'button'; stop.title = P('preview'); stop.setAttribute('aria-label', P('preview')); stop.id = 'recStop';
    const send = el('button', 'rec-btn rec-send'); putIcon(send, 'send'); send.type = 'button'; send.title = P('send'); send.setAttribute('aria-label', P('send')); send.id = 'recSend';
    cancel.addEventListener('click', () => stopRec('cancel')); stop.addEventListener('click', () => stopRec('preview')); send.addEventListener('click', () => stopRec('send'));
    const vpill = el('button', 'rec-voice'); vpill.type = 'button'; vpill.id = 'recVoice'; paintRecVoice(vpill);
    vpill.addEventListener('click', () => { const ids = voiceIds(); setVoicePref(ids[(ids.indexOf(voicePref) + 1) % ids.length]); });
    if (!VFX()) vpill.hidden = true;
    bar.append(cancel, dot, time, wave, vpill, stop, send);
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
    showPreview(item);
    if (voicePref !== 'normal' && VFX()) applyVoice(item, voicePref); // voix choisie avant l'enregistrement
    if (r.mode === 'preview') return;
    // envoi direct : même chemin d'envoi (attend la transformation, progression + temps réel)
    const s = $('#pvSend'); if (s) s.click();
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
    const relabel = () => {
      const map = { media: ['image', P('media')], audio: ['music', P('music')], doc: ['doc', P('doc')] };
      document.querySelectorAll('#attachSheet [data-pick]').forEach((b) => { const [ic, t] = map[b.dataset.pick] || ['doc', b.dataset.pick]; const tile = icoSpan('as-ico', ic); b.textContent = ''; b.append(tile, el('span', 'as-lbl', t)); });
      ab.title = P('attach');
    };
    for (const [id, ic] of [['#attachBtn', 'clip'], ['#micBtn', 'mic'], ['#sendBtn', 'send']]) { const b = $(id); if (b) putIcon(b, ic); }
    relabel(); document.addEventListener('wa:lang', relabel);
  }
  init();
  window.ChatMedia = { applyVoice, setVoicePref, get voicePref() { return voicePref; }, svgIcon, downloadBtn, dlHref, renderAttachment, player, fmtSize, fmtDur, pickRecorderMime, kindOfFile, badgeFor, startRec, stopRec, showPreview, closePreview, upload, ACCEPT, MAX };
})();
