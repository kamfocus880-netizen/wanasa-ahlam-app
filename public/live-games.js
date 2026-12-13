'use strict';
// Watine — Jeux en direct : bouton 🎮 dans le Salon Direct, sélecteur compact et mini-interface flottante
// synchronisée pour tout le salon (l'état de la partie est arbitré par le serveur, voir src/live-games.js).
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const W = () => window.WatineShell;
  const T = (k) => W().T(k);
  const pick = (o) => W().pick(o);
  const D = () => W().data;
  const RPS = ['✊', '✋', '✌️'];
  const MEDALS = ['🥇', '🥈', '🥉'];
  const LIVE_KINDS = ['quiz', 'tol', 'rps', 'tod', 'wheel'];
  const WHEEL_SHORT = ['+10', '+25', '🎯', '+50', '💜', '+100', '+40', '+200'];
  const G = { live: null, self: null, host: false, game: null, skew: 0, hidden: false, min: false, mine: null, ticker: null, wheelRot: 0, lastSpinAt: 0 };
  let socket = null;

  const meId = () => { const me = window.WA && window.WA.S.me; return me ? Number(me.id) : null; };
  const gameInfo = (kind) => (D().GAMES || []).find((x) => x.id === kind) || { ico: '🎮', fr: kind, ar: kind };
  const gameName = (kind) => { const x = gameInfo(kind); return x.ico + ' ' + pick(x); };
  const isCtl = () => !!G.game && (G.host || G.game.byUid === meId());
  const memberCount = () => { const R = window.Salon && window.Salon.state; if (!R) return 1; return new Set([...R.members.values()].map((m) => m.user && m.user.id)).size || 1; };
  const btn = (cls, text, fn) => { const b = el('button', cls, text); b.type = 'button'; b.addEventListener('click', fn); return b; };
  const ERR = { game_active: 'lgErrActive', not_allowed: 'lgErrNotAllowed', too_late: 'lgTooLate', already_answered: 'lgWait', cooldown: 'lgCooldown', no_answers: 'lgNoAns' };
  const fail = (code) => W().toast(ERR[code] ? T(ERR[code]) : W().errMsg({ code }));

  function emit(ev, payload) {
    return new Promise((res) => {
      if (!socket || !G.live) return res({ error: 'network' });
      socket.timeout(8000).emit(ev, { id: G.live, ...payload }, (err, r) => res(err ? { error: 'network' } : r || { error: 'network' }));
    });
  }
  async function start(kind) {
    hidePicker();
    const r = await emit('live:game:start', { game: kind });
    if (r.error) return fail(r.error);
    setGame(r.game, r.game && r.game.now);
  }
  async function act(action, extra = {}) {
    const r = await emit('live:game:act', { action, ...extra });
    if (r.error) { fail(r.error); return false; }
    setGame(r.game, r.game && r.game.now);
    return true;
  }
  async function stopForAll() {
    const r = await emit('live:game:close', {});
    if (r.error) fail(r.error);
  }

  // ---------- état ----------
  function setGame(game, serverNow) {
    if (serverNow) G.skew = serverNow - Date.now();
    const prev = G.game;
    if (game && prev && game.startedAt === prev.startedAt && game.kind === prev.kind && game.seq < prev.seq) return; // message en retard
    const fresh = game && (!prev || prev.startedAt !== game.startedAt || prev.kind !== game.kind);
    if (fresh) { G.hidden = false; G.min = false; G.mine = null; }
    if (game && prev && !fresh && game.round !== prev.round) G.mine = null;
    G.game = game || null;
    render();
  }

  // ---------- sélecteur ----------
  function hidePicker() { $('#lrGamePicker').hidden = true; $('#lrGames').classList.toggle('on', !!G.game); }
  function togglePicker() {
    if (!G.live) return;
    const p = $('#lrGamePicker');
    if (!p.hidden) return hidePicker();
    const list = $('#lgPickList'); list.textContent = '';
    $('#lgPickTitle').textContent = '🎮 ' + T('lgBtn');
    const busy = G.game && G.game.phase !== 'done' && !isCtl();
    $('#lgPickNote').textContent = busy ? T('lgErrActive') : T('lgPick');
    for (const kind of LIVE_KINDS) {
      const x = gameInfo(kind);
      const b = btn('lg-pick', '', () => start(kind));
      b.append(el('span', 'lg-pick-ico', x.ico), el('span', 'lg-pick-txt', pick(x)));
      if (G.game && G.game.kind === kind && G.game.phase !== 'done') b.classList.add('current');
      b.disabled = !!busy;
      list.appendChild(b);
    }
    p.hidden = false;
    $('#lrGames').classList.add('on');
  }

  // ---------- mini-interface ----------
  function remaining() { const g = G.game; if (!g || !g.deadline) return 0; return Math.max(0, (g.deadline - (Date.now() + G.skew)) / 1000); }
  function meta() {
    const g = G.game; if (!g) return '';
    const parts = [];
    if (g.rounds && g.phase !== 'done') parts.push(T('lgRound') + ' ' + Math.min(g.round + 1, g.rounds) + '/' + g.rounds);
    if (g.phase === 'play') parts.push('⏱ ' + Math.ceil(remaining()) + ' s');
    if (g.phase === 'done') parts.push('🏁');
    return parts.join(' · ');
  }
  function render() {
    clearInterval(G.ticker); G.ticker = null;
    const panel = $('#lrGamePanel');
    $('#lrGames').classList.toggle('on', !!G.game || !$('#lrGamePicker').hidden);
    $('#lrGames').classList.toggle('badge', !!G.game);
    if (!G.live || !G.game || G.hidden) { panel.hidden = true; return; }
    const g = G.game;
    panel.hidden = false;
    panel.classList.toggle('min', G.min);
    $('#lgTitle').textContent = gameName(g.kind);
    $('#lgMeta').textContent = meta();
    $('#lgMin').textContent = G.min ? '▢' : '▁';
    $('#lgMin').title = G.min ? T('lgExpand') : T('lgMin');
    $('#lgClose').title = T('lgClose');
    const body = $('#lgBody'); body.textContent = '';
    if (G.min) return;
    body.appendChild(el('p', 'lg-by small', T('lgBy') + ' ' + ((g.by && g.by.pseudo) || '')));
    if (g.kind === 'quiz' || g.kind === 'tol' || g.kind === 'rps') renderRound(body, g);
    else if (g.kind === 'tod') renderTod(body, g);
    else if (g.kind === 'wheel') renderWheel(body, g);
    renderScores(body, g);
    const foot = el('div', 'lg-foot');
    if (g.phase === 'done' && isCtl()) foot.appendChild(btn('btn primary lg-small', '↻ ' + T('lgAgain'), () => start(g.kind)));
    if (isCtl()) foot.appendChild(btn('btn ghost lg-small', '⏹ ' + T('lgStop'), stopForAll));
    if (foot.children.length) body.appendChild(foot);
    if (g.phase === 'play') {
      G.ticker = setInterval(() => {
        if (!G.game || G.game.phase !== 'play') return clearInterval(G.ticker);
        $('#lgMeta').textContent = meta();
        const f = $('#lgTimerFill'); if (f) f.style.width = Math.max(0, Math.min(100, (remaining() * 1000 / (G.game.kind === 'tol' ? 20000 : 15000)) * 100)) + '%';
      }, 250);
    }
  }
  function renderRound(body, g) {
    const d = D(); const me = meId();
    const answered = g.answered.includes(me);
    if (g.phase === 'done') { body.appendChild(el('div', 'lg-final', '🏆 ' + T('lgFinal'))); return; }
    let options = [];
    if (g.kind === 'quiz') { const q = d.QUIZ[g.item]; body.appendChild(el('h4', 'lg-q', q ? pick(q.q) : '…')); options = q ? q.a.map(pick) : []; }
    else if (g.kind === 'tol') { const it = d.TOL[g.item]; body.appendChild(el('h4', 'lg-q', T('lgWhichLie'))); options = it ? it.s.map(pick) : []; }
    else { body.appendChild(el('h4', 'lg-q', T('lgRpsQ'))); options = RPS; }
    if (g.phase === 'play') { const bar = el('div', 'timer lg-timer'); const fill = el('div'); fill.id = 'lgTimerFill'; bar.appendChild(fill); body.appendChild(bar); }
    const res = g.phase === 'reveal' ? g.result : null;
    const box = el('div', g.kind === 'rps' ? 'lg-rps' : 'lg-choices');
    options.forEach((txt, k) => {
      const b = btn(g.kind === 'rps' ? 'rps-btn lg-rps-btn' : 'choice lg-choice', txt, async () => {
        if (G.game !== g || g.phase !== 'play' || answered) return;
        G.mine = k; b.classList.add('mine'); [...box.children].forEach((c) => (c.disabled = true));
        if (!(await act('answer', { choice: k }))) { G.mine = null; render(); }
      });
      if (g.phase !== 'play' || answered) b.disabled = true;
      if (G.mine === k) b.classList.add('mine');
      if (res && res.correct !== undefined) b.classList.add(k === res.correct ? 'good' : G.mine === k ? 'bad' : 'dim');
      box.appendChild(b);
    });
    body.appendChild(box);
    if (g.phase === 'play') {
      body.appendChild(el('p', 'lg-status small', (answered ? T('lgWait') + ' · ' : '') + g.answered.length + '/' + memberCount() + ' ' + T('lgAnswered')));
      if (isCtl() && g.answered.length) body.appendChild(btn('btn ghost lg-small', '👁 ' + T('lgReveal'), () => act('reveal')));
    }
    if (res) {
      const list = el('div', 'lg-picks');
      if (!res.picks.length) list.appendChild(el('span', 'small', T('lgNoAns')));
      for (const p of res.picks) {
        const txt = g.kind === 'rps' ? RPS[p.choice] + ' ' + (p.user ? p.user.pseudo : '') + (p.beats ? ' +' + p.beats * 10 : '') : (p.ok ? '✅ ' : '❌ ') + (p.user ? p.user.pseudo : '');
        list.appendChild(el('span', 'lg-pickres' + (p.ok ? ' ok' : ''), txt));
      }
      body.appendChild(list);
      if (isCtl()) body.appendChild(btn('btn primary lg-small', T('lgNext') + ' ▶', () => act('next')));
    }
    if (g.kind === 'rps' && g.phase === 'play') body.appendChild(el('p', 'small lg-hint', T('lgVsAI')));
  }
  function renderTod(body, g) {
    const d = D(); const L = g.last; const me = meId();
    const bottle = el('div', 'bottle lg-bottle', '🍾'); body.appendChild(bottle);
    if (L && L.at !== G.lastSpinAt) { G.lastSpinAt = L.at; bottle.style.transform = 'rotate(' + (720 + Math.random() * 720) + 'deg)'; setTimeout(() => (bottle.style.transform = ''), 1000); }
    if (L) {
      const list = L.mode === 'd' ? d.DARES : d.TRUTHS;
      const out = el('div', 'tod-out lg-out');
      out.append(el('strong', '', '👉 ' + (L.target ? L.target.pseudo : '') + ' — ' + (L.mode === 'd' ? T('lgDare') : T('lgTruth'))), el('br'), el('span', '', pick(list[L.idx]) || ''));
      if (L.done) out.append(el('br'), el('span', 'small', '✅ ' + T('lgDone')));
      else if (L.targetUid === me) { out.appendChild(el('br')); out.appendChild(btn('btn primary lg-small', '✓ ' + T('lgDone'), () => act('done'))); }
      body.appendChild(out);
    } else body.appendChild(el('p', 'small lg-hint', T('lgSpinHint')));
    const row = el('div', 'lg-row');
    row.append(btn('btn ghost lg-small', T('lgTruth'), () => act('spin', { mode: 't' })), btn('btn primary lg-small', T('lgDare'), () => act('spin', { mode: 'd' })));
    body.appendChild(row);
  }
  function drawWheel(c, rot) {
    const ctx = c.getContext('2d'); const n = WHEEL_SHORT.length; const r = c.width / 2;
    const cols = ['#f9a8d4', '#c4b5fd', '#fbcfe8', '#a78bfa', '#f472b6', '#ddd6fe', '#e879f9', '#8b5cf6'];
    ctx.clearRect(0, 0, c.width, c.height); ctx.save(); ctx.translate(r, r); ctx.rotate(rot);
    for (let i = 0; i < n; i++) {
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, r - 3, (i * 2 * Math.PI) / n, ((i + 1) * 2 * Math.PI) / n); ctx.fillStyle = cols[i]; ctx.fill();
      ctx.save(); ctx.rotate(((i + 0.5) * 2 * Math.PI) / n); ctx.fillStyle = '#3b0764'; ctx.font = 'bold ' + Math.round(r / 6.5) + 'px system-ui'; ctx.textAlign = 'right'; ctx.fillText(WHEEL_SHORT[i], r - 8, 5); ctx.restore();
    }
    ctx.restore();
  }
  function renderWheel(body, g) {
    const d = D(); const L = g.last;
    const wrap = el('div', 'wheel-wrap lg-wheel'); const c = el('canvas'); c.width = 150; c.height = 150; wrap.append(el('div', 'wheel-ptr', '▼'), c); body.appendChild(wrap);
    const out = el('div', 'tod-out lg-out');
    const showResult = () => {
      if (!L) { out.textContent = T('lgWheelHint'); return; }
      out.textContent = '🎉 ' + (L.by ? L.by.pseudo : '') + ' : +' + L.pts + ' ' + T('lgPts');
      if (L.id === 'dare' && L.extra != null) out.append(el('br'), el('span', '', '🎯 ' + pick(d.DARES[L.extra])));
      if (L.id === 'compliment' && L.extra != null) out.append(el('br'), el('span', '', '💜 ' + ((d.COMPLIMENTS[W().lang()] || d.COMPLIMENTS.fr)[L.extra] || '')));
    };
    const seg = (2 * Math.PI) / WHEEL_SHORT.length;
    if (L && L.at !== G.lastSpinAt) {
      G.lastSpinAt = L.at;
      const target = -Math.PI / 2 - (L.index + 0.5) * seg; const startRot = G.wheelRot;
      const end = target - 4 * 2 * Math.PI - ((((startRot - target) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI));
      const t0 = performance.now(); const dur = 1800;
      out.textContent = '🎡 …';
      const anim = (t) => { if (!c.isConnected) { G.wheelRot = end; return; } const p = Math.min(1, (t - t0) / dur); const e = 1 - Math.pow(1 - p, 3); G.wheelRot = startRot + (end - startRot) * e; drawWheel(c, G.wheelRot); if (p < 1) requestAnimationFrame(anim); else showResult(); };
      requestAnimationFrame(anim);
    } else { drawWheel(c, G.wheelRot); showResult(); }
    body.appendChild(out);
    body.appendChild(btn('btn primary lg-small wide', '🎡 ' + T('spin'), () => act('spin')));
  }
  function renderScores(body, g) {
    if (!g.scores || !g.scores.length) return;
    const box = el('div', 'lg-scores');
    g.scores.slice(0, g.phase === 'done' ? 12 : 5).forEach((s, i) => box.appendChild(el('span', 'lg-score' + (s.uid === meId() ? ' me' : ''), (MEDALS[i] || (i + 1) + '.') + ' ' + ((s.user && s.user.pseudo) || '') + ' ' + s.pts)));
    body.appendChild(box);
  }

  // ---------- cycle de vie ----------
  function onOpen(e) {
    const d = e.detail || {};
    G.live = d.id; G.self = d.self; G.host = !!d.host; G.game = null; G.hidden = false; G.min = false; G.mine = null; G.lastSpinAt = 0;
    hidePicker();
    setGame(d.game || null, d.game && d.game.now);
  }
  function onClose() { G.live = null; G.game = null; clearInterval(G.ticker); hidePicker(); render(); }
  function bindSocket(s) {
    socket = s;
    s.on('live:game', (m) => { if (G.live && m && m.id === G.live) setGame(m.game, m.game && m.game.now); });
  }
  function init() {
    $('#lrGames').addEventListener('click', () => {
      if (G.game && (G.hidden || G.min) && $('#lrGamePicker').hidden) { G.hidden = false; G.min = false; render(); return; }
      togglePicker();
    });
    $('#lgPickClose').addEventListener('click', hidePicker);
    $('#lgMin').addEventListener('click', (e) => { e.stopPropagation(); G.min = !G.min; render(); });
    $('#lgHead').addEventListener('click', () => { if (G.min) { G.min = false; render(); } });
    $('#lgClose').addEventListener('click', (e) => { e.stopPropagation(); G.hidden = true; render(); });
    document.addEventListener('salon:open', onOpen);
    document.addEventListener('salon:close', onClose);
    document.addEventListener('watine:socket', (e) => bindSocket(e.detail));
    document.addEventListener('watine:lang', () => { render(); if (!$('#lrGamePicker').hidden) { hidePicker(); togglePicker(); } });
    if (window.Salon && window.Salon.socket) bindSocket(window.Salon.socket);
  }
  init();
  window.LiveGames = { get state() { return G; }, start, act };
})();
