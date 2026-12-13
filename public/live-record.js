'use strict';
// Watine — enregistrement du Live (caméra + micro) : bouton REC dans la barre latérale du Live,
// MediaRecorder avec choix automatique du codec, téléchargement automatique à l'arrêt + bouton de secours.
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const lang = () => document.documentElement.lang || localStorage.getItem('wa_lang') || 'ar';
  const TX = {
    rec: { fr: 'Enregistrer le Live', ar: 'تسجيل البث' }, stop: { fr: "Arrêter l'enregistrement", ar: 'إيقاف التسجيل' },
    noStream: { fr: 'Aucun flux vidéo actif à enregistrer.', ar: 'لا يوجد بث فيديو نشط للتسجيل.' },
    noSupport: { fr: "L'enregistrement vidéo n'est pas pris en charge par ce navigateur.", ar: 'تسجيل الفيديو غير مدعوم في هذا المتصفح.' },
    saved: { fr: 'Enregistrement du Live terminé', ar: 'انتهى تسجيل البث' }, dl: { fr: 'Télécharger la vidéo', ar: 'تنزيل الفيديو' },
    failed: { fr: "Impossible de démarrer l'enregistrement.", ar: 'تعذّر بدء التسجيل.' }, empty: { fr: 'Enregistrement vide.', ar: 'التسجيل فارغ.' },
  };
  const P = (k) => (TX[k] && (TX[k][lang()] || TX[k].fr)) || k;
  const NS = 'http://www.w3.org/2000/svg';
  const toast = (m) => { try { window.WA.toast(m); } catch { /* */ } };
  function svg(kind) {
    const s = document.createElementNS(NS, 'svg');
    for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', class: 'wi wi-rec-' + kind })) s.setAttribute(k, v);
    if (kind === 'idle') { const c = document.createElementNS(NS, 'circle'); c.setAttribute('cx', '12'); c.setAttribute('cy', '12'); c.setAttribute('r', '9'); const d = document.createElementNS(NS, 'circle'); d.setAttribute('cx', '12'); d.setAttribute('cy', '12'); d.setAttribute('r', '4.5'); d.setAttribute('fill', 'currentColor'); d.setAttribute('stroke', 'none'); s.append(c, d); }
    else if (kind === 'stop') { const r = document.createElementNS(NS, 'rect'); for (const [k, v] of Object.entries({ x: '6', y: '6', width: '12', height: '12', rx: '3', fill: 'currentColor', stroke: 'none' })) r.setAttribute(k, v); s.appendChild(r); }
    else { for (const d of ['M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'M7 10l5 5 5-5', 'M12 15V3']) { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); s.appendChild(p); } }
    return s;
  }
  const pad = (n) => String(n).padStart(2, '0');
  function fmt(ms) { const s = Math.floor(ms / 1000); return pad(Math.floor(s / 60)) + ':' + pad(s % 60); }
  function fileName(ext) { const d = new Date(); return 'watine-live-' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds()) + '.' + ext; }
  const MIMES = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
  function pickMime() { const MR = window.MediaRecorder; if (!MR || typeof MR.isTypeSupported !== 'function') return ''; return MIMES.find((t) => { try { return MR.isTypeSupported(t); } catch { return false; } }) || ''; }

  // Flux à enregistrer : caméra + micro du Live local, sinon le flux reçu d'un autre participant (srcObject / captureStream).
  function liveStream() {
    const S = window.Salon && window.Salon.state;
    if (!S) return null;
    if (S.stream && S.stream.getTracks().some((t) => t.readyState === 'live')) return S.stream;
    const tiles = S.tiles ? [...S.tiles.values()] : [];
    for (const t of tiles) {
      const v = t.video; if (!v) continue;
      let s = v.srcObject;
      if ((!s || !s.getTracks().length) && typeof v.captureStream === 'function' && v.readyState >= 2) { try { s = v.captureStream(); } catch { s = null; } }
      if ((!s || !s.getTracks().length) && typeof v.mozCaptureStream === 'function') { try { s = v.mozCaptureStream(); } catch { s = null; } }
      if (s && s.getTracks().some((x) => x.readyState === 'live')) return s;
    }
    return null;
  }

  let R = null; // { rec, chunks, mime, t0, timer, stream }
  function paint() {
    const b = $('#lrRec'); if (!b) return;
    const on = !!R;
    b.classList.toggle('recording', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
    b.title = P(on ? 'stop' : 'rec'); b.setAttribute('aria-label', b.title);
    b.textContent = ''; b.appendChild(svg(on ? 'stop' : 'idle'));
    if (on) { const t = document.createElement('span'); t.className = 'lr-rec-time'; t.id = 'lrRecTime'; t.textContent = fmt(Date.now() - R.t0); b.appendChild(t); }
  }
  function start() {
    if (R) return;
    if (!window.MediaRecorder) return toast(P('noSupport'));
    const src = liveStream();
    if (!src) return toast(P('noStream'));
    // copie des pistes : arrêter l'enregistreur ne coupe jamais la caméra du Live
    const stream = new MediaStream(src.getTracks().filter((t) => t.readyState === 'live'));
    const mime = pickMime();
    let rec;
    try { rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream); }
    catch { try { rec = new MediaRecorder(stream); } catch { return toast(P('failed')); } }
    R = { rec, chunks: [], mime: rec.mimeType || mime || 'video/webm', t0: Date.now(), timer: 0, stream: src };
    rec.ondataavailable = (e) => { if (e.data && e.data.size && R) R.chunks.push(e.data); };
    rec.onstop = finish;
    rec.onerror = () => stop();
    try { rec.start(1000); } catch { R = null; return toast(P('failed')); }
    R.timer = setInterval(() => {
      const t = $('#lrRecTime'); if (t && R) t.textContent = fmt(Date.now() - R.t0);
      if (R && !liveStream()) stop(); // le flux s'est arrêté
      if (R && Date.now() - R.t0 > 60 * 60 * 1000) stop();
    }, 500);
    paint();
  }
  function stop() {
    if (!R) return;
    clearInterval(R.timer);
    try { if (R.rec.state !== 'inactive') R.rec.stop(); else finish(); } catch { finish(); }
  }
  function triggerDownload(url, name) {
    const a = document.createElement('a'); a.href = url; a.download = name; a.style.display = 'none';
    document.body.appendChild(a); a.click(); setTimeout(() => a.remove(), 1000);
  }
  function showSaved(url, name) {
    let box = $('#liveRecSaved');
    if (!box) { box = document.createElement('div'); box.id = 'liveRecSaved'; box.className = 'live-rec-saved'; box.setAttribute('role', 'status'); ($('#liveRoom') || document.body).appendChild(box); }
    box.textContent = '';
    const txt = document.createElement('span'); txt.textContent = P('saved');
    const a = document.createElement('a'); a.className = 'live-rec-dl'; a.href = url; a.download = name; a.append(svg('download'), document.createTextNode(P('dl')));
    const x = document.createElement('button'); x.type = 'button'; x.className = 'live-rec-x'; x.setAttribute('aria-label', 'close'); x.textContent = '✕';
    x.addEventListener('click', () => { box.hidden = true; });
    box.append(txt, a, x); box.hidden = false;
    clearTimeout(showSaved.t); showSaved.t = setTimeout(() => { box.hidden = true; }, 20000);
  }
  function finish() {
    if (!R) return; const r = R; R = null; clearInterval(r.timer); paint();
    if (!r.chunks.length) return toast(P('empty'));
    const type = String(r.mime).split(';')[0] || 'video/webm';
    const blob = new Blob(r.chunks, { type });
    const name = fileName(/mp4/.test(type) ? 'mp4' : 'webm');
    const url = URL.createObjectURL(blob);
    triggerDownload(url, name);
    showSaved(url, name);
    setTimeout(() => URL.revokeObjectURL(url), 10 * 60 * 1000);
  }
  function init() {
    const b = $('#lrRec'); if (!b) return;
    b.addEventListener('click', () => (R ? stop() : start()));
    document.addEventListener('salon:close', () => { if (R) stop(); });
    document.addEventListener('wa:lang', paint);
    const vd = $('#viewerDl .viewer-dl-ico'); if (vd) { vd.textContent = ''; vd.appendChild(svg('download')); }
    paint();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  window.LiveRecord = { start, stop, liveStream, pickMime, fileName, MIMES, get recording() { return !!R; } };
})();
