'use strict';
// Watine — panneau « Effets » du Live : filtres d'image (vus par tous) + changeur de voix sur le micro (temps réel).
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const lang = () => document.documentElement.lang || localStorage.getItem('wa_lang') || 'ar';
  const FILTERS = [
    { id: 'none', fr: 'Naturel', ar: 'عادي', css: 'none', sw: 'linear-gradient(135deg,#d6d3d1,#a8a29e)' },
    { id: 'glow', fr: 'Éclat', ar: 'إشراقة', css: 'brightness(1.08) contrast(1.05) saturate(1.16)', sw: 'linear-gradient(135deg,#fde68a,#f9a8d4)' },
    { id: 'warm', fr: 'Chaud', ar: 'دافئ', css: 'sepia(0.24) saturate(1.38) brightness(1.05)', sw: 'linear-gradient(135deg,#fb923c,#facc15)' },
    { id: 'cinema', fr: 'Cinéma', ar: 'سينما', css: 'contrast(1.22) saturate(0.86) brightness(0.95)', sw: 'linear-gradient(135deg,#0f766e,#f59e0b)' },
    { id: 'bw', fr: 'Noir & Blanc', ar: 'أبيض وأسود', css: 'grayscale(1) contrast(1.15)', sw: 'linear-gradient(135deg,#111827,#e5e7eb)' },
    { id: 'neon', fr: 'Néon Rose', ar: 'نيون وردي', css: 'hue-rotate(-18deg) saturate(1.55) contrast(1.1) brightness(1.04)', sw: 'linear-gradient(135deg,#ec4899,#8b5cf6)' },
    { id: 'retro', fr: 'Rétro', ar: 'كلاسيكي', css: 'sepia(0.55) contrast(1.08) brightness(0.96)', sw: 'linear-gradient(135deg,#a16207,#fde68a)' },
    { id: 'cold', fr: 'Froid', ar: 'بارد', css: 'hue-rotate(15deg) saturate(1.18) brightness(1.03) contrast(1.06)', sw: 'linear-gradient(135deg,#38bdf8,#a5f3fc)' },
  ];
  const TX = {
    title: { fr: 'Effets', ar: 'المؤثرات' }, image: { fr: 'Image', ar: 'الصورة' }, voice: { fr: 'Voix', ar: 'الصوت' },
    needMic: { fr: 'Activez votre caméra / micro pour changer votre voix.', ar: 'فعّل الكاميرا / الميكروفون لتغيير صوتك.' },
    seen: { fr: 'Visible par tous les spectateurs', ar: 'يراه جميع المشاهدين' }, voiceHint: { fr: 'Votre voix est transformée en direct', ar: 'يتغيّر صوتك مباشرة' },
    noAudio: { fr: 'Changement de voix non pris en charge ici.', ar: 'تغيير الصوت غير مدعوم هنا.' },
  };
  const P = (k) => (TX[k] && (TX[k][lang()] || TX[k].fr)) || k;
  const nameOf = (x) => (lang() === 'ar' ? x.ar : x.fr);
  const cssOf = (id) => (FILTERS.find((f) => f.id === id) || FILTERS[0]).css;
  const S = () => window.Salon && window.Salon.state;
  const toast = (m) => { try { window.WatineShell.toast(m); } catch { try { window.WA.toast(m); } catch { /* */ } } };

  let myFilter = 'none'; let myVoice = 'normal'; let tab = 'image';
  const remote = new Map(); // sid → filtre (événements temps réel)
  let fx = null; // { raw, proc, stream }
  let boundSock = null;

  // ---------- filtres d'image ----------
  function applyTiles() {
    const st = S(); if (!st || !st.tiles) return;
    for (const [sid, t] of st.tiles) {
      const m = st.members && st.members.get(sid);
      const id = sid === st.self ? myFilter : (remote.has(sid) ? remote.get(sid) : (m && m.filter) || 'none');
      const css = cssOf(id);
      if (t.video && t.video.style.filter !== (css === 'none' ? '' : css)) t.video.style.filter = css === 'none' ? '' : css;
      if (t.img && t.img.style.filter !== (css === 'none' ? '' : css)) t.img.style.filter = css === 'none' ? '' : css;
      if (t.box) t.box.dataset.filter = id;
    }
  }
  function setFilter(id) {
    if (!FILTERS.some((f) => f.id === id)) id = 'none';
    myFilter = id; applyTiles(); paint();
    const st = S(); const sock = window.Salon && window.Salon.socket;
    if (st && sock) sock.emit('live:filter', { id: st.id, filter: id });
  }

  // ---------- voix en direct ----------
  function senders(kind) { const st = S(); const out = []; if (!st || !st.send) return out; for (const pc of st.send.values()) { try { for (const s of pc.getSenders()) if (s.track && s.track.kind === kind) out.push(s); } catch { /* */ } } return out; }
  function swapTrack(from, to) {
    const st = S(); if (!st || !st.stream) return;
    try { if (from && st.stream.getAudioTracks().includes(from)) st.stream.removeTrack(from); if (!st.stream.getAudioTracks().includes(to)) st.stream.addTrack(to); } catch { /* */ }
    for (const s of senders('audio')) s.replaceTrack(to).catch(() => {});
    if (window.Salon && window.Salon.refreshRelayAudio) window.Salon.refreshRelayAudio();
  }
  function stopVoice(restore) {
    if (!fx) return;
    const f = fx; fx = null;
    const st = S();
    if (restore && st && st.stream === f.stream && f.raw.readyState === 'live') { f.raw.enabled = f.proc.track.enabled; swapTrack(f.proc.track, f.raw); }
    else { try { f.raw.stop(); } catch { /* */ } } // flux fermé : on libère vraiment le micro
    f.proc.dispose();
  }
  function syncVoice() {
    const st = S();
    if (fx && (!st || st.stream !== fx.stream || fx.raw.readyState !== 'live')) stopVoice(false);
    if (!st || !st.stream) return;
    if (myVoice === 'normal') { if (fx) stopVoice(true); return; }
    if (fx && fx.proc.id === myVoice) return;
    const V = window.VoiceFX; if (!V) return;
    const raw = fx ? fx.raw : st.stream.getAudioTracks()[0]; if (!raw) return;
    const old = fx; const proc = V.createLiveProcessor(raw, myVoice);
    if (!proc) { toast(P('noAudio')); myVoice = 'normal'; paint(); return; }
    proc.track.enabled = old ? old.proc.track.enabled : raw.enabled;
    swapTrack(old ? old.proc.track : raw, proc.track);
    if (old) old.proc.dispose();
    fx = { raw, proc, stream: st.stream };
  }
  function setVoice(id) {
    const V = window.VoiceFX; if (!V || !V.IDS.includes(id)) id = 'normal';
    myVoice = id; localStorage.setItem('wa_live_voice', id);
    const st = S(); if (id !== 'normal' && (!st || !st.stream)) toast(P('needMic'));
    syncVoice(); paint();
  }

  // ---------- panneau ----------
  function paint() {
    const btn = $('#lrFilter'); if (btn) { btn.classList.toggle('fx-on', myFilter !== 'none' || myVoice !== 'normal'); btn.title = P('title'); btn.setAttribute('aria-label', P('title')); }
    const panel = $('#lrFxPanel'); if (!panel) return;
    $('#lrFxTitle').textContent = '✨ ' + P('title');
    panel.querySelectorAll('[data-fxtab]').forEach((b) => { const on = b.dataset.fxtab === tab; b.classList.toggle('on', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); b.textContent = b.dataset.fxtab === 'image' ? P('image') : P('voice'); });
    const list = $('#lrFxList'); list.textContent = ''; list.dataset.tab = tab;
    if (tab === 'image') {
      for (const f of FILTERS) {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'fx-chip' + (f.id === myFilter ? ' on' : ''); b.dataset.filter = f.id;
        const sw = document.createElement('span'); sw.className = 'fx-swatch'; sw.style.background = f.sw; sw.style.filter = f.css === 'none' ? '' : f.css;
        const t = document.createElement('span'); t.className = 'fx-name'; t.textContent = nameOf(f);
        b.append(sw, t); b.addEventListener('click', () => setFilter(f.id)); list.appendChild(b);
      }
      $('#lrFxHint').textContent = P('seen');
    } else {
      const V = window.VoiceFX; const st = S();
      for (const v of (V ? V.PRESETS : [])) {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'fx-chip voice' + (v.id === myVoice ? ' on' : ''); b.dataset.voice = v.id;
        const ic = document.createElement('span'); ic.className = 'fx-swatch fx-emoji'; ic.textContent = v.icon;
        const t = document.createElement('span'); t.className = 'fx-name'; t.textContent = nameOf(v);
        b.append(ic, t); b.addEventListener('click', () => setVoice(v.id)); list.appendChild(b);
      }
      $('#lrFxHint').textContent = st && st.stream ? P('voiceHint') : P('needMic');
    }
  }
  function toggle(show) { const p = $('#lrFxPanel'); if (!p) return; p.hidden = show === undefined ? !p.hidden : !show; $('#lrFilter').setAttribute('aria-expanded', p.hidden ? 'false' : 'true'); if (!p.hidden) paint(); }

  function bindSocket(sock) {
    if (!sock || boundSock === sock) return; boundSock = sock;
    sock.on('live:filter', (m) => { const st = S(); if (!m || !st || m.id !== st.id || m.sid === st.self) return; remote.set(m.sid, m.filter); applyTiles(); });
  }
  function svgIcon() {
    const NS = 'http://www.w3.org/2000/svg'; const s = document.createElementNS(NS, 'svg');
    for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', class: 'wi wi-fx' })) s.setAttribute(k, v);
    s.innerHTML = '<path d="m21.64 3.64-1.28-1.28a1.21 1.21 0 0 0-1.72 0L2.36 18.64a1.21 1.21 0 0 0 0 1.72l1.28 1.28a1.2 1.2 0 0 0 1.72 0L21.64 5.36a1.2 1.2 0 0 0 0-1.72"/><path d="m14 7 3 3"/><path d="M5 6v4"/><path d="M19 14v4"/><path d="M10 2v2"/><path d="M7 8H3"/><path d="M21 16h-4"/><path d="M11 3H9"/>';
    return s;
  }
  function init() {
    const btn = $('#lrFilter'); if (!btn) return;
    btn.textContent = ''; btn.appendChild(svgIcon()); const dot = document.createElement('span'); dot.className = 'fx-dot'; btn.appendChild(dot);
    btn.addEventListener('click', (e) => { e.stopPropagation(); toggle(); });
    $('#lrFxClose').addEventListener('click', () => toggle(false));
    document.querySelectorAll('#lrFxPanel [data-fxtab]').forEach((b) => b.addEventListener('click', () => { tab = b.dataset.fxtab; paint(); }));
    document.addEventListener('watine:socket', (e) => bindSocket(e.detail));
    document.addEventListener('salon:open', () => {
      remote.clear(); bindSocket(window.Salon && window.Salon.socket);
      if (myFilter !== 'none') setTimeout(() => setFilter(myFilter), 400);
    });
    document.addEventListener('salon:close', () => { stopVoice(false); remote.clear(); toggle(false); });
    document.addEventListener('wa:lang', paint); document.addEventListener('watine:lang', paint);
    myVoice = (window.VoiceFX && window.VoiceFX.IDS.includes(localStorage.getItem('wa_live_voice'))) ? localStorage.getItem('wa_live_voice') : 'normal';
    setInterval(() => { if (S()) { applyTiles(); syncVoice(); } }, 700);
    paint();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  window.LiveFX = { FILTERS, setFilter, setVoice, cssOf, get filter() { return myFilter; }, get voice() { return myVoice; } };
})();
