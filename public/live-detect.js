'use strict';
// Watine — Détecteur de mensonge EN DIRECT dans le Salon : bouton 🔍, mini-interface flottante synchronisée.
// Le serveur choisit le verdict (ou utilise la jauge caméra du participant) et le révèle à tous à la fin du scan.
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const W = () => window.WatineShell;
  const T = (k) => W().T(k);
  // Doit compter DET_QUESTIONS_N (src/live-detector.js) éléments.
  const DET_QUESTIONS = [
    { fr: 'As-tu déjà menti à quelqu’un dans ce salon ?', ar: 'هل كذبت يومًا على أحد في هذه الغرفة؟' },
    { fr: 'Tu es amoureux / amoureuse en ce moment ?', ar: 'هل أنت واقع في الحب الآن؟' },
    { fr: 'As-tu déjà lu les messages de quelqu’un en cachette ?', ar: 'هل قرأت رسائل أحدهم خلسة؟' },
    { fr: 'Tu as dit la vérité dans ta dernière réponse ?', ar: 'هل قلت الحقيقة في إجابتك الأخيرة؟' },
    { fr: 'As-tu un crush dans ce direct ?', ar: 'هل تعجب بأحد في هذا البث؟' },
    { fr: 'As-tu déjà fait semblant d’être malade ?', ar: 'هل تظاهرت بالمرض من قبل؟' },
    { fr: 'Tu dépenses tes points en secret ?', ar: 'هل تنفق نقاطك سرًا؟' },
    { fr: 'Tu as déjà oublié l’anniversaire d’un ami ?', ar: 'هل نسيت عيد ميلاد صديق من قبل؟' },
  ];
  const D = { live: null, self: null, host: false, det: null, open: false, min: false, skew: 0, target: 'self', qIdx: 0, custom: '', ticker: null, raf: 0, shownSeq: 0 };
  let socket = null;
  const meId = () => { const me = window.WA && window.WA.S.me; return me ? Number(me.id) : null; };
  const btn = (cls, text, fn) => { const b = el('button', cls, text); b.type = 'button'; b.addEventListener('click', fn); return b; };
  const members = () => { const R = window.Salon && window.Salon.state; return R ? [...R.members.entries()].map(([sid, m]) => ({ sid, user: m.user, host: m.host, lie: m.lie })) : []; };
  const qText = (s) => (s.question ? s.question : s.qIdx != null && DET_QUESTIONS[s.qIdx] ? W().pick(DET_QUESTIONS[s.qIdx]) : '');

  function emit(ev, payload) {
    return new Promise((res) => {
      if (!socket || !D.live) return res({ error: 'network' });
      socket.timeout(8000).emit(ev, { id: D.live, ...payload }, (err, r) => res(err ? { error: 'network' } : r || { error: 'network' }));
    });
  }
  async function run() {
    const custom = D.custom.trim();
    const r = await emit('live:det:start', { target: D.target, question: custom || undefined, qIdx: custom ? undefined : D.qIdx });
    if (r.error) return W().toast(r.error === 'cooldown' ? T('lgCooldown') : W().errMsg({ code: r.error }));
    D.custom = ''; setDet(r.det);
  }
  async function closeForAll() { const r = await emit('live:det:close', {}); if (r.error) W().toast(W().errMsg({ code: r.error })); }
  function setDet(det) {
    if (det && det.now) D.skew = det.now - Date.now();
    if (det && D.det && det.seq < D.det.seq) return;
    const fresh = det && (!D.det || det.seq !== D.det.seq);
    if (fresh) { D.open = true; D.min = false; }
    D.det = det || null;
    render();
  }
  const left = () => (D.det ? Math.max(0, D.det.endsAt - (Date.now() + D.skew)) : 0);

  function render() {
    clearInterval(D.ticker); D.ticker = null; cancelAnimationFrame(D.raf);
    const panel = $('#lrDetPanel'); const b = $('#lrDet');
    b.classList.toggle('on', D.open); b.classList.toggle('badge', !!D.det && D.det.phase === 'scan');
    if (!D.live || !D.open) { panel.hidden = true; return; }
    panel.hidden = false; panel.classList.toggle('min', D.min);
    $('#ldTitle').textContent = '🔍 ' + T('detBtn');
    $('#ldMin').textContent = D.min ? '▢' : '▁';
    const s = D.det;
    $('#ldMeta').textContent = s ? (s.phase === 'scan' ? '⏱ ' + Math.ceil(left() / 1000) + ' s' : (s.result.verdict === 'lie' ? '🚨 ' : '✅ ') + s.result.pct + ' %') : '';
    const body = $('#ldBody'); body.textContent = '';
    if (D.min) return;
    if (!s || (s.phase === 'result' && D.setup)) return renderSetup(body);
    renderScan(body, s);
  }
  function renderSetup(body) {
    body.appendChild(el('p', 'small lg-hint', T('detPick')));
    const row = el('div', 'ld-targets');
    const opts = [{ sid: 'self', label: '🙋 ' + T('detSelf') }].concat(members().filter((m) => m.sid !== D.self).map((m) => ({ sid: m.sid, label: (m.host ? '👑 ' : '') + (m.user.pseudo || '') + (m.lie ? ' 🕵️' : '') })));
    if (!opts.some((o) => o.sid === D.target)) D.target = 'self';
    for (const o of opts) { const c = btn('chip ld-chip' + (o.sid === D.target ? ' active' : ''), o.label, () => { D.target = o.sid; render(); }); row.appendChild(c); }
    body.appendChild(row);
    body.appendChild(el('p', 'small lg-hint', T('detQ')));
    const sel = el('select', 'ld-select');
    DET_QUESTIONS.forEach((q, i) => { const o = el('option', '', W().pick(q)); o.value = String(i); if (i === D.qIdx) o.selected = true; sel.appendChild(o); });
    sel.addEventListener('change', () => { D.qIdx = Number(sel.value); });
    const inp = el('input', 'ld-input'); inp.maxLength = 120; inp.placeholder = T('detQPh'); inp.value = D.custom;
    inp.addEventListener('input', () => { D.custom = inp.value; });
    body.append(sel, inp, btn('btn primary lg-small wide', T('detRun'), run));
  }
  function renderScan(body, s) {
    body.appendChild(el('p', 'lg-by small', T('detBy') + ' ' + ((s.by && s.by.pseudo) || '') + ' → ' + ((s.target && s.target.pseudo) || '')));
    body.appendChild(el('h4', 'lg-q', '« ' + qText(s) + ' »'));
    const radar = el('div', 'ld-radar' + (s.phase === 'result' ? ' done ' + s.result.verdict : ''));
    const ava = window.WA.avatar(s.target || {}, 'lg'); radar.append(el('div', 'ld-sweep'), ava);
    body.appendChild(radar);
    const c = el('canvas', 'ld-wave'); c.width = 280; c.height = 54; body.appendChild(c);
    const meters = el('div', 'ld-meters');
    const mk = (k) => { const m = el('div', 'ld-meter'); const f = el('i'); const bar = el('div', 'ld-bar'); bar.appendChild(f); const v = el('b', '', '…'); m.append(el('span', 'small', T(k)), bar, v); meters.appendChild(m); return { f, v }; };
    const mp = mk('detPulse'); const mv = mk('detVoice'); const mm = mk('detMicro');
    body.appendChild(meters);
    const ctx = c.getContext('2d');
    if (s.phase === 'scan') {
      body.appendChild(el('p', 'lg-status small ld-scanning', '📡 ' + T('detScanning')));
      const total = Math.max(1, s.endsAt - s.startedAt);
      const loop = () => {
        if (!c.isConnected || !D.det || D.det.seq !== s.seq || D.det.phase !== 'scan') return;
        const t = performance.now() / 1000; const p = 1 - left() / total;
        ctx.clearRect(0, 0, c.width, c.height); ctx.strokeStyle = '#f472b6'; ctx.lineWidth = 2; ctx.beginPath();
        for (let x = 0; x < c.width; x++) { const k = (x / c.width) * 12 + t * 6; const spike = Math.abs(Math.sin(k * 0.5)) > 0.97 ? Math.sin(k * 9) * 20 : 0; const y = 27 + Math.sin(k) * 6 * (1 + p) + spike; x ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
        ctx.stroke();
        const jit = (b) => Math.round(b + Math.sin(t * 7 + b) * 12 + Math.random() * 6);
        mp.v.textContent = jit(85) + ' bpm'; mp.f.style.width = Math.min(100, jit(55)) + '%';
        mv.v.textContent = jit(45) + ' %'; mv.f.style.width = Math.min(100, jit(45)) + '%';
        mm.v.textContent = jit(40) + ' %'; mm.f.style.width = Math.min(100, jit(40)) + '%';
        $('#ldMeta').textContent = '⏱ ' + Math.ceil(left() / 1000) + ' s';
        D.raf = requestAnimationFrame(loop);
      };
      loop();
    } else {
      const r = s.result; const lie = r.verdict === 'lie';
      ctx.strokeStyle = lie ? '#f43f5e' : '#39e27a'; ctx.lineWidth = 2; ctx.beginPath();
      for (let x = 0; x < c.width; x++) { const y = 27 + Math.sin(x / 9) * (lie ? 18 : 5); x ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } ctx.stroke();
      mp.v.textContent = r.metrics.pulse + ' bpm'; mp.f.style.width = Math.min(100, r.metrics.pulse - 40) + '%';
      mv.v.textContent = r.metrics.voice + ' %'; mv.f.style.width = r.metrics.voice + '%';
      mm.v.textContent = r.metrics.micro + ' %'; mm.f.style.width = r.metrics.micro + '%';
      const v = el('div', 'ld-verdict ' + r.verdict, (lie ? '🚨 ' + T('detLie') : '✅ ' + T('detTruth')) + ' · ' + r.pct + ' %');
      body.appendChild(v);
      if (s.camera) body.appendChild(el('p', 'small lg-hint', '🕵️ ' + T('detCam')));
      if (D.shownSeq !== s.seq) { D.shownSeq = s.seq; const fx = $('#lrFx'); if (fx) W().burst(lie ? '🚨' : '✅', 8, fx); }
      const foot = el('div', 'lg-foot');
      foot.append(btn('btn primary lg-small', '🔍 ' + T('detAgain'), () => { D.setup = true; render(); }), btn('btn ghost lg-small', '✕ ' + T('lgClose'), () => { D.open = false; render(); }));
      body.appendChild(foot);
    }
  }
  function onOpen(e) { const d = e.detail || {}; D.live = d.id; D.self = d.self; D.host = !!d.host; D.det = null; D.open = false; D.min = false; D.setup = false; D.shownSeq = 0; setDet(d.det || null); if (d.det) D.open = true; render(); }
  function onClose() { D.live = null; D.det = null; D.open = false; render(); }
  function bindSocket(s) {
    socket = s;
    s.on('live:det', (m) => { if (!D.live || !m || m.id !== D.live) return; if (m.det) D.setup = false; setDet(m.det); });
  }
  function init() {
    $('#lrDet').addEventListener('click', () => {
      if (D.open && D.min) { D.min = false; return render(); }
      D.open = !D.open; if (D.open && (!D.det || D.det.phase === 'result')) D.setup = !D.det ? false : D.setup; render();
    });
    $('#ldMin').addEventListener('click', (e) => { e.stopPropagation(); D.min = !D.min; render(); });
    $('#ldHead').addEventListener('click', () => { if (D.min) { D.min = false; render(); } });
    $('#ldClose').addEventListener('click', (e) => { e.stopPropagation(); D.open = false; render(); });
    document.addEventListener('salon:open', onOpen);
    document.addEventListener('salon:close', onClose);
    document.addEventListener('watine:socket', (e) => bindSocket(e.detail));
    document.addEventListener('watine:lang', render);
    if (window.Salon && window.Salon.socket) bindSocket(window.Salon.socket);
  }
  init();
  window.LiveDetect = { get state() { return D; }, run, closeForAll, DET_QUESTIONS };
})();
