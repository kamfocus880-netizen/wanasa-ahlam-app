'use strict';
(() => {
  // ---------- state ----------
  const S = {
    token: localStorage.getItem('wa_token'),
    me: null,
    lang: localStorage.getItem('wa_lang') || 'ar',
    theme: localStorage.getItem('wa_theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'),
    list: 'rooms',
    rooms: [],
    current: null, // room object
    messages: [],
    hasMore: false,
    online: new Set(),
    typing: new Map(), // roomId -> Map(userId -> {pseudo, t})
    socket: null,
    authMode: 'login',
    blocked: new Set(),
  };
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const t = (k) => (I18N[S.lang] && I18N[S.lang][k]) || I18N.fr[k] || k;
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text; // always textContent: never inject HTML
    return e;
  };

  // ---------- i18n / theme ----------
  function applyLang() {
    document.documentElement.lang = S.lang;
    document.documentElement.dir = S.lang === 'ar' ? 'rtl' : 'ltr';
    $$('[data-i18n]').forEach((n) => (n.textContent = t(n.dataset.i18n)));
    $('#langBtn').textContent = t('lang');
    $('#authLang').textContent = t('lang');
    $('#msgInput').placeholder = t('typeMessage');
    $('#userSearch').placeholder = t('searchUsers');
    $('#authSubmit').textContent = SETUP ? t('go_signup') : t('go_login');
    if (S.me) { renderList(); renderHeader(); renderMessages(false); }
    document.dispatchEvent(new CustomEvent('watine:lang'));
  }
  function setLang(l) {
    S.lang = l;
    localStorage.setItem('wa_lang', l);
    applyLang();
    document.dispatchEvent(new CustomEvent('wa:lang'));
    if (S.me) api('PATCH', '/api/me', { lang: l }).catch(() => {});
  }
  function applyTheme() {
    document.documentElement.dataset.theme = S.theme;
    $('meta[name="theme-color"]').content = S.theme === 'dark' ? '#1a1029' : '#a855f7';
  }
  const toggleTheme = () => { S.theme = S.theme === 'dark' ? 'light' : 'dark'; localStorage.setItem('wa_theme', S.theme); applyTheme(); };

  // ---------- helpers ----------
  let toastTimer;
  function toast(msg) {
    const n = $('#toast');
    n.textContent = msg;
    n.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (n.hidden = true), 2800);
  }
  const errText = (code) => t('err_' + code) !== 'err_' + code ? t('err_' + code) : t('err_server_error');

  async function api(method, url, body, raw) {
    const headers = {};
    if (S.token) headers.Authorization = 'Bearer ' + S.token;
    let payload;
    if (raw) { payload = body; headers['Content-Type'] = body.type || 'application/octet-stream'; }
    else if (body !== undefined) { payload = JSON.stringify(body); headers['Content-Type'] = 'application/json'; }
    let res;
    const slow = setTimeout(() => showBanner(t('waking')), 4000);
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const limit = raw ? 120000 : 25000;
    const kill = ctrl ? setTimeout(() => ctrl.abort(), limit) : null;
    try { res = await fetch(url, { method, headers, body: payload, signal: ctrl ? ctrl.signal : undefined }); }
    catch { throw Object.assign(new Error('network'), { code: 'network' }); }
    finally { clearTimeout(slow); if (kill) clearTimeout(kill); hideBanner(); }
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && S.me) { logout(); }
    if (!res.ok) throw Object.assign(new Error(data.error || 'server_error'), { code: data.error || 'server_error', status: res.status });
    return data;
  }
  function showBanner(text) { const b = $('#banner'); b.textContent = text; b.hidden = false; }
  function hideBanner() { $('#banner').hidden = true; }

  function initials(name) { const s = String(name || '?').trim(); return [...s][0] ? [...s][0].toUpperCase() : '?'; }
  function avatar(user, cls = '') {
    const a = el('div', 'avatar ' + cls);
    if (user && user.avatar) { const i = el('img'); i.src = user.avatar; i.alt = ''; i.loading = 'lazy'; a.appendChild(i); }
    else a.textContent = initials(user && (user.pseudo || user.name));
    if (user && user.frame) { a.classList.add('has-frame', 'frame-' + user.frame); a.dataset.frame = user.frame; }
    if (user && user.skin) a.classList.add('has-skin', 'skin-' + user.skin);
    return a;
  }
  function withDot(a, online) { const d = el('span', 'dot' + (online ? ' on' : '')); a.appendChild(d); return a; }
  const locale = () => (S.lang === 'ar' ? 'ar' : 'fr-FR');
  function fmtTime(d) { return new Date(d).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }); }
  function fmtDay(d) {
    const x = new Date(d); const now = new Date();
    const y = new Date(); y.setDate(now.getDate() - 1);
    if (x.toDateString() === now.toDateString()) return t('today');
    if (x.toDateString() === y.toDateString()) return t('yesterday');
    return x.toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: x.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
  }
  function fmtShort(d) { const x = new Date(d); return x.toDateString() === new Date().toDateString() ? fmtTime(d) : x.toLocaleDateString(locale(), { day: 'numeric', month: 'short' }); }

  // Resize & compress an image file in the browser before upload.
  function compressImage(file, maxSide = 1280, quality = 0.8) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        let { width: w, height: h } = img;
        const k = Math.min(1, maxSide / Math.max(w, h));
        w = Math.round(w * k); h = Math.round(h * k);
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(url);
        c.toBlob((b) => (b ? resolve(b) : reject(new Error('not_an_image'))), 'image/jpeg', quality);
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(Object.assign(new Error('not_an_image'), { code: 'not_an_image' })); };
      img.src = url;
    });
  }

  // ---------- auth ----------
  // Connexion par mot de passe seul. L'inscription (pseudo + e-mail + mot de passe) n'apparaît que sur /?setup=1.
  const SETUP = new URLSearchParams(location.search).get('setup') === '1';
  function setAuthMode() {
    S.authMode = SETUP ? 'signup' : 'login';
    $$('.setup-only').forEach((n) => (n.hidden = !SETUP));
    $('#authForm').password.autocomplete = SETUP ? 'new-password' : 'current-password';
    $('#authSubmit').textContent = SETUP ? t('go_signup') : t('go_login');
    $('#authError').textContent = '';
  }
  async function submitAuth(e) {
    e.preventDefault();
    const f = e.target;
    const btn = $('#authSubmit');
    btn.disabled = true;
    $('#authError').textContent = '';
    try {
      const body = { password: f.password.value, lang: S.lang };
      if (SETUP) { body.email = f.email.value; body.pseudo = f.pseudo.value; }
      const r = await api('POST', SETUP ? '/api/signup' : '/api/login', body);
      S.token = r.token;
      localStorage.setItem('wa_token', r.token);
      f.reset();
      await enter(r.user);
    } catch (err) {
      $('#authError').textContent = errText(err.code);
    } finally { btn.disabled = false; }
  }
  function hideBoot() { const b = $('#boot'); if (b) b.hidden = true; }
  function showBoot(msg) {
    const b = $('#boot'); if (!b) return;
    b.hidden = false;
    const s = b.querySelector('span'); if (s && msg) s.textContent = msg;
  }
  function saveCachedMe(u) { try { if (u) localStorage.setItem('wa_me', JSON.stringify(u)); } catch { /* */ } }
  function readCachedMe() { try { return JSON.parse(localStorage.getItem('wa_me') || 'null'); } catch { return null; } }
  function logout() {
    localStorage.removeItem('wa_token');
    localStorage.removeItem('wa_me');
    S.token = null; S.me = null; S.current = null;
    if (S.socket) { S.socket.disconnect(); S.socket = null; }
    $$('dialog[open]').forEach((d) => d.close());
    showAuth();
  }
  function showAuth() { hideBoot(); $('#main').hidden = true; $('#auth').hidden = false; setAuthMode(S.authMode); document.dispatchEvent(new CustomEvent('watine:logout')); }

  // ---------- main ----------
  async function enter(user) {
    S.me = user;
    saveCachedMe(user);
    if (user.lang && !localStorage.getItem('wa_lang')) { S.lang = user.lang; }
    hideBoot();
    $('#auth').hidden = true;
    $('#main').hidden = false;
    document.dispatchEvent(new CustomEvent('watine:enter', { detail: user }));
    $$('.admin-only').forEach((n) => (n.hidden = user.role !== 'admin'));
    renderMe();
    applyLang();
    connectSocket();
    try { await Promise.all([loadRooms(), loadBlocks()]); } catch { /* réseau faible : l'interface reste ouverte */ }
    const gen = S.rooms.find((r) => !r.isDm);
  }
  function renderMe() {
    const b = $('#meBtn');
    b.textContent = '';
    const a = avatar(S.me);
    b.appendChild(a.firstChild || document.createTextNode(initials(S.me.pseudo)));
  }
  async function loadRooms() {
    const r = await api('GET', '/api/rooms');
    S.rooms = r.rooms;
    renderList();
  }
  async function loadBlocks() {
    const r = await api('GET', '/api/blocks').catch(() => ({ users: [] }));
    S.blocked = new Set(r.users.map((u) => u.id));
    return r.users;
  }

  function renderList() {
    const ul = $('#convList');
    ul.textContent = '';
    const items = S.rooms.filter((r) => (S.list === 'dms' ? r.isDm : !r.isDm));
    const sumU = (dm) => S.rooms.filter((r) => r.isDm === dm).reduce((a, r) => a + (r.unread || 0), 0);
    const ru = sumU(false), du = sumU(true);
    $('#roomsUnread').hidden = !ru; $('#roomsUnread').textContent = ru > 99 ? '99+' : ru;
    $('#dmsUnread').hidden = !du; $('#dmsUnread').textContent = du > 99 ? '99+' : du;
    $$('.side-tabs .tab').forEach((b) => b.classList.toggle('active', b.dataset.list === S.list));
    if (!items.length) { ul.appendChild(el('li', 'empty-list', S.list === 'dms' ? t('noDms') : '…')); return; }
    for (const r of items) {
      const li = el('li', 'conv');
      if (S.current && S.current.id === r.id) li.classList.add('active');
      if (r.unread) li.classList.add('unread');
      li.dataset.room = r.id;
      const av = r.isDm ? withDot(avatar(r.other || { pseudo: r.name }), r.other && S.online.has(r.other.id)) : avatar({ pseudo: '#' }, 'room');
      if (!r.isDm) av.textContent = '#';
      const body = el('div', 'conv-body');
      const top = el('div', 'conv-top');
      top.append(el('span', 'conv-name', r.isDm ? r.name : '# ' + displayRoomName(r)), el('span', 'conv-time', r.last ? fmtShort(r.last.at) : ''));
      const last = el('div', 'conv-last');
      const typing = typingText(r.id);
      last.appendChild(el('span', '', typing || (r.last ? (r.last.deleted ? t('deletedShort') : (r.last.call && window.WatineCalls ? window.WatineCalls.logText(r.last.call, false) : r.last.body) || lastMediaLabel(r.last)) : '')));
      if (r.unread) last.appendChild(el('span', 'count', r.unread > 99 ? '99+' : String(r.unread)));
      body.append(top, last);
      li.append(av, body);
      li.addEventListener('click', () => openRoom(r));
      ul.appendChild(li);
    }
  }
  const displayRoomName = (r) => (r.name === 'Général' && S.lang === 'ar' ? 'العام' : r.name);

  function renderHeader() {
    const r = S.current;
    $('#emptyChat').hidden = !!r;
    $('#chatHead').hidden = !r;
    if (!r) { $('#composer').hidden = true; $('#cannotPost').hidden = true; return; }
    const ca = $('#chatAvatar'); ca.textContent = '';
    const a = r.isDm ? withDot(avatar(r.other || { pseudo: r.name }), r.other && S.online.has(r.other.id)) : avatar({ pseudo: '#' }, 'room');
    if (!r.isDm) a.textContent = '#';
    ca.appendChild(a);
    $('#chatTitle').textContent = r.isDm ? r.name : '# ' + displayRoomName(r);
    const sub = $('#chatSub');
    const typing = typingText(r.id);
    sub.classList.toggle('typing', !!typing);
    if (typing) sub.textContent = typing;
    else if (r.isDm && r.other) sub.textContent = S.online.has(r.other.id) ? t('online') : t('offline');
    else sub.textContent = t('online') + ' · ' + S.online.size;
    $('#chatMenuBtn').hidden = !(r.isDm || S.me.role === 'admin');
  }

  async function openRoom(r) {
    if (!r) return;
    S.current = r;
    S.messages = [];
    $('#main').classList.add('in-chat');
    if (!(history.state && history.state.waChat)) try { history.pushState({ waChat: true }, ''); } catch {}
    document.body.classList.add('in-chat-open'); // la barre de navigation du bas se masque sur mobile pour laisser voir le champ de saisie
    renderHeader();
    renderList();
    $('#messages').textContent = '';
    try {
      const d = await api('GET', `/api/rooms/${r.id}/messages?limit=30`);
      if (S.current !== r) return;
      S.messages = d.messages;
      S.hasMore = d.hasMore;
      $('#composer').hidden = !d.canPost;
      $('#cannotPost').hidden = d.canPost;
      renderMessages(true);
      markRead();
    } catch (err) { toast(errText(err.code)); }
  }
  window.addEventListener('popstate', () => { if ($('#main').classList.contains('in-chat')) closeRoom(); });
  function closeRoom() { if (history.state && history.state.waChat) { history.replaceState(null, ''); } $('#main').classList.remove('in-chat'); document.body.classList.remove('in-chat-open'); S.current = null; renderHeader(); renderList(); }

  function markRead() {
    const r = S.current;
    if (!r || document.hidden) return;
    const last = S.messages[S.messages.length - 1];
    const room = S.rooms.find((x) => x.id === r.id);
    if (room && room.unread) { room.unread = 0; renderList(); }
    if (S.socket && last) S.socket.emit('room:read', { roomId: r.id, lastId: last.id });
  }

  function lastMediaLabel(l) {
    const k = l.kind || (l.image ? 'image' : null); if (!k) return '';
    const ar = S.lang === 'ar';
    return ({ voice: '🎤 ' + (ar ? 'رسالة صوتية' : 'Message vocal'), video: '🎬 ' + (ar ? 'فيديو' : 'Vidéo'), audio: '🎵 ' + (ar ? 'موسيقى' : 'Musique'), doc: '📄 ' + (ar ? 'مستند' : 'Document') })[k] || t('imageShort');
  }
  function renderMessages(scrollBottom) {
    const box = $('#messages');
    if (!S.current) return;
    const prevH = box.scrollHeight, prevTop = box.scrollTop;
    box.textContent = '';
    if (S.hasMore) {
      const b = el('button', 'btn ghost load-more', t('loadMore'));
      b.type = 'button';
      b.addEventListener('click', loadOlder);
      box.appendChild(b);
    }
    const visible = S.messages.filter((m) => !S.blocked.has(m.user.id));
    if (!visible.length) box.appendChild(el('p', 'empty-list', t('noMessages')));
    let lastDay = '', prev = null;
    for (const m of visible) {
      const day = new Date(m.createdAt).toDateString();
      if (day !== lastDay) { box.appendChild(el('div', 'day', fmtDay(m.createdAt))); lastDay = day; prev = null; }
      const cont = prev && prev.user.id === m.user.id && new Date(m.createdAt) - new Date(prev.createdAt) < 5 * 60000;
      box.appendChild(msgNode(m, cont));
      prev = m;
    }
    if (scrollBottom) box.scrollTop = box.scrollHeight;
    else box.scrollTop = prevTop + (box.scrollHeight - prevH);
  }
  function msgNode(m, cont) {
    const mine = m.user.id === S.me.id;
    const row = el('div', 'msg' + (mine ? ' me' : '') + (cont ? ' cont' : '') + (m.deleted ? ' deleted' : '') + (m.pending ? ' pending' : ''));
    row.dataset.id = m.id;
    const av = avatar(m.user, 'sm');
    const b = el('div', 'bubble');
    if (!mine && !(S.current && S.current.isDm)) {
      const who = el('div', 'who', m.user.pseudo);
      if (m.user.role === 'admin') who.appendChild(el('span', 'badge', t('admin')));
      b.appendChild(who);
    }
    if (m.deleted) b.appendChild(el('div', 'text', t('deleted')));
    else {
      if (m.image) {
        const img = el('img', 'photo'); img.src = m.image; img.alt = t('photo'); img.loading = 'lazy';
        img.addEventListener('click', () => { $('#viewerImg').src = m.image; const vd = $('#viewerDl'); if (vd && window.ChatMedia) { vd.href = window.ChatMedia.dlHref(m.image); vd.setAttribute('download', (m.attachment && m.attachment.name) || 'photo.jpg'); } $('#dlgImage').showModal(); });
        img.addEventListener('load', () => { const box = $('#messages'); if (box.scrollHeight - box.scrollTop - box.clientHeight < 400) box.scrollTop = box.scrollHeight; });
        const pw = el('div', 'photo-wrap'); pw.appendChild(img);
        if (!m.pending && /^\/media\//.test(m.image) && window.ChatMedia) pw.appendChild(window.ChatMedia.downloadBtn({ url: m.image, kind: 'image', name: m.attachment && m.attachment.name, mime: m.attachment && m.attachment.mime }, 'dl-photo'));
        b.appendChild(pw);
      }
      if (m.attachment && m.attachment.kind !== 'image' && window.ChatMedia) { b.appendChild(window.ChatMedia.renderAttachment(m.attachment, mine)); row.classList.add('has-att', 'att-' + m.attachment.kind); }
      if (m.call && window.WatineCalls) { b.appendChild(window.WatineCalls.logNode(m, mine)); row.classList.add('has-call'); }
      else if (m.body) b.appendChild(el('div', 'text', m.body));
    }
    b.appendChild(el('div', 'meta', m.pending ? t('sending') : fmtTime(m.createdAt)));
    if (!m.deleted && !m.pending) {
      const more = el('button', 'msg-more', '⋯'); more.type = 'button'; more.setAttribute('aria-label', 'actions');
      more.addEventListener('click', (e) => { e.stopPropagation(); msgActions(m); });
      b.appendChild(more);
      let timer;
      b.addEventListener('contextmenu', (e) => { e.preventDefault(); msgActions(m); });
      b.addEventListener('touchstart', () => { timer = setTimeout(() => msgActions(m), 550); }, { passive: true });
      ['touchend', 'touchmove'].forEach((ev) => b.addEventListener(ev, () => clearTimeout(timer), { passive: true }));
    }
    row.append(av, b);
    return row;
  }
  async function loadOlder() {
    const r = S.current;
    if (!r || !S.messages.length) return;
    const d = await api('GET', `/api/rooms/${r.id}/messages?limit=30&before=${S.messages[0].id}`);
    if (S.current !== r) return;
    S.messages = d.messages.concat(S.messages);
    S.hasMore = d.hasMore;
    renderMessages(false);
  }

  // ---------- actions sheet ----------
  function openActions(headUser, items) {
    const head = $('#actionsHead'); head.textContent = '';
    if (headUser) head.append(avatar(headUser), el('strong', '', headUser.pseudo));
    const list = $('#actionsList'); list.textContent = '';
    for (const it of items) {
      const b = el('button', it.danger ? 'danger' : '', it.label); b.type = 'button';
      b.addEventListener('click', async () => { $('#dlgActions').close(); try { await it.run(); } catch (err) { toast(errText(err.code)); } });
      list.appendChild(b);
    }
    $('#dlgActions').showModal();
  }
  function userActions(u, msg) {
    const items = [];
    const mine = u.id === S.me.id;
    if (!mine) items.push({ label: t('privateMsg'), run: () => startDm(u.id) });
    if (msg) items.push(...(mine || S.me.role === 'admin' ? [{ label: t('deleteMsg'), danger: true, run: () => api('DELETE', `/api/messages/${msg.id}`) }] : []));
    if (!mine) {
      items.push({ label: t('report'), run: async () => {
        const reason = prompt(t('reportReason')) ;
        if (reason === null) return;
        await api('POST', '/api/reports', msg ? { messageId: msg.id, reason } : { userId: u.id, reason });
        toast(t('reported'));
      } });
      if (S.blocked.has(u.id)) items.push({ label: t('unblock'), run: async () => { await api('DELETE', `/api/blocks/${u.id}`); S.blocked.delete(u.id); toast(t('unblocked')); refreshAfterBlock(); } });
      else items.push({ label: t('block'), danger: true, run: async () => { await api('POST', `/api/blocks/${u.id}`); S.blocked.add(u.id); toast(t('blocked')); refreshAfterBlock(); } });
      if (S.me.role === 'admin' && u.role !== 'admin') items.push({ label: t('ban'), danger: true, run: async () => { await api('POST', `/api/admin/users/${u.id}/ban`, { banned: true }); toast(t('banned')); } });
    }
    return items;
  }
  function msgActions(m) { openActions(m.user, userActions(m.user, m)); }
  function refreshAfterBlock() { renderMessages(false); if (S.current) openRoom(S.current); loadRooms(); }

  async function startDm(userId) {
    const r = await api('POST', '/api/dm', { userId });
    $('#dlgNew').close();
    await loadRooms();
    S.list = 'dms';
    const room = S.rooms.find((x) => x.id === r.room.id) || { ...r.room, unread: 0, last: null };
    openRoom(room);
  }

  // ---------- sending ----------
  let sendSeq = 0;
  function sendMessage(body, mediaId, localPreview, attachment) {
    const r = S.current;
    if (!r || !S.socket) return;
    const clientId = 'c' + Date.now() + '-' + ++sendSeq;
    const pending = { id: clientId, clientId, roomId: r.id, body, image: localPreview || null, attachment: attachment || null, pending: true, createdAt: new Date().toISOString(), user: S.me };
    S.messages.push(pending);
    renderMessages(true);
    S.socket.timeout(15000).emit('msg:send', { roomId: r.id, body, mediaId, clientId }, (err, res) => {
      const idx = S.messages.findIndex((m) => m.clientId === clientId);
      if (err || !res || res.error) {
        if (idx >= 0) S.messages.splice(idx, 1);
        renderMessages(false);
        toast(errText(err ? 'network' : res && res.error));
        return;
      }
      if (idx >= 0) {
        if (S.messages.some((m) => m.id === res.message.id)) S.messages.splice(idx, 1);
        else S.messages[idx] = res.message;
      }
      renderMessages(true);
    });
  }
  async function onComposerSubmit(e) {
    e.preventDefault();
    const ta = $('#msgInput');
    const body = ta.value.trim();
    if (!body) return;
    if ([...body].length > 2000) return toast(errText('message_long'));
    ta.value = ''; autoGrow();
    sendTyping(false);
    sendMessage(body, null);
  }
  async function onPickPhoto(file) {
    if (!file) return;
    try {
      const blob = await compressImage(file);
      const preview = URL.createObjectURL(blob);
      const r = await api('POST', '/api/media', blob, true);
      sendMessage($('#msgInput').value.trim(), r.id, preview);
      $('#msgInput').value = ''; autoGrow();
    } catch (err) { toast(errText(err.code || 'not_an_image')); }
  }
  function autoGrow() { const ta = $('#msgInput'); ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 140) + 'px'; }

  // ---------- typing ----------
  let typingSent = 0, typingStop;
  function sendTyping(on) {
    if (!S.socket || !S.current) return;
    const now = Date.now();
    if (on && now - typingSent < 2500) { clearTimeout(typingStop); typingStop = setTimeout(() => sendTyping(false), 3500); return; }
    typingSent = on ? now : 0;
    S.socket.emit('typing', { roomId: S.current.id, typing: on });
    clearTimeout(typingStop);
    if (on) typingStop = setTimeout(() => sendTyping(false), 3500);
  }
  function typingText(roomId) {
    const m = S.typing.get(roomId);
    if (!m) return '';
    const now = Date.now();
    for (const [k, v] of m) if (now - v.t > 5000 || S.blocked.has(k)) m.delete(k);
    if (!m.size) return '';
    if (m.size > 1) return t('typingMany');
    const [v] = m.values();
    const room = S.rooms.find((r) => r.id === roomId);
    return room && room.isDm ? t('typing') : v.pseudo + ' ' + t('typing');
  }

  // ---------- socket ----------
  function connectSocket() {
    if (S.socket) S.socket.disconnect();
    const s = io({
      auth: { token: S.token },
      transports: ['websocket', 'polling'],
      timeout: 25000,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 800,
      reconnectionDelayMax: 10000,
      randomizationFactor: 0.4,
    });
    S.socket = s;
    document.dispatchEvent(new CustomEvent('watine:socket', { detail: s }));
    s.on('connect_error', (e) => { if (e.message === 'unauthorized' || e.message === 'banned') { toast(errText(e.message === 'banned' ? 'banned' : 'network')); logout(); } else if (S.me) showBanner(t('reconnecting')); });
    s.on('connect', () => { hideBanner(); if (S.current) openRoom(S.current); loadRooms().catch(() => {}); });
    s.on('presence:list', (ids) => { S.online = new Set(ids); renderList(); renderHeader(); loadUsers(); });
    s.on('presence', ({ userId, online }) => { online ? S.online.add(userId) : S.online.delete(userId); renderList(); renderHeader(); renderUsers(); if (online && S.me && userId !== S.me.id && !(S.users || []).some((u) => u.id === userId)) loadUsers(); });
    s.on('msg:new', (m) => {
      const room = S.rooms.find((r) => r.id === m.roomId);
      const tm = S.typing.get(m.roomId); if (tm) tm.delete(m.user.id);
      if (!room) { loadRooms(); return; }
      room.last = { body: m.body, image: !!m.image, kind: m.attachment ? m.attachment.kind : null, call: m.call || null, deleted: false, at: m.createdAt };
      if (S.current && S.current.id === m.roomId) {
        if (!S.messages.some((x) => x.id === m.id || (m.clientId && x.clientId === m.clientId))) {
          S.messages.push(m);
          const box = $('#messages');
          const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 200;
          renderMessages(nearBottom || m.user.id === S.me.id);
        }
        markRead();
      } else if (m.user.id !== S.me.id && !S.blocked.has(m.user.id)) {
        room.unread = (room.unread || 0) + 1;
      }
      S.rooms.sort((a, b) => (a.isDm - b.isDm) || (new Date(b.last ? b.last.at : 0) - new Date(a.last ? a.last.at : 0)));
      renderList(); renderHeader();
    });
    s.on('msg:deleted', ({ id, roomId }) => {
      const m = S.messages.find((x) => x.id === id);
      if (m) { m.deleted = true; m.body = ''; m.image = null; renderMessages(false); }
      if (S.current && S.current.id === roomId) return;
      loadRooms().catch(() => {});
    });
    s.on('typing', ({ roomId, userId, pseudo, typing }) => {
      if (!S.typing.has(roomId)) S.typing.set(roomId, new Map());
      const m = S.typing.get(roomId);
      typing ? m.set(userId, { pseudo, t: Date.now() }) : m.delete(userId);
      renderHeader(); renderList();
      setTimeout(() => { renderHeader(); }, 5200);
    });
    s.on('room:new', (r) => { if (!S.rooms.some((x) => x.id === r.id)) { S.rooms.push(r); renderList(); } });
    s.on('room:deleted', ({ id }) => { S.rooms = S.rooms.filter((r) => r.id !== id); if (S.current && S.current.id === id) closeRoom(); renderList(); });
    s.on('user:update', (u) => {
      if (u.id === S.me.id) { Object.assign(S.me, u); renderMe(); document.dispatchEvent(new CustomEvent('watine:me')); }
      S.messages.forEach((m) => { if (m.user.id === u.id) Object.assign(m.user, { pseudo: u.pseudo, avatar: u.avatar }); });
      S.rooms.forEach((r) => { if (r.other && r.other.id === u.id) { r.other = { ...r.other, ...u }; r.name = u.pseudo; } });
      renderList(); renderMessages(false); renderHeader();
    });
    s.on('disconnect', (reason) => {
      if (reason === 'io server disconnect' && S.me) { toast(errText('banned')); logout(); return; }
      if (S.me && reason !== 'io client disconnect') showBanner(t('reconnecting'));
    });
  }

  // ---------- dialogs ----------
  function openNew() {
    setNewTab(S.list === 'dms' ? 'dm' : 'room');
    $('#newRoomForm').reset(); $('#newRoomError').textContent = '';
    $('#dlgNew').showModal();
  }
  function setNewTab(k) {
    $$('#dlgNew .tab').forEach((b) => b.classList.toggle('active', b.dataset.new === k));
    $('#newRoomForm').hidden = k !== 'room';
    $('#newDmPane').hidden = k !== 'dm';
    if (k === 'dm') { $('#userSearch').value = ''; searchUsers(''); setTimeout(() => $('#userSearch').focus(), 50); }
  }
  // Liste des utilisateurs toujours visible dans la messagerie : avatar (+ cadre), nom, pastille en ligne / hors ligne.
  async function loadUsers() { try { const r = await api('GET', '/api/users?q='); S.users = r.users || []; } catch { /* */ } renderUsers(); }
  function renderUsers() {
    const box = $('#usersStrip'); if (!box) return; box.textContent = '';
    const seen = new Set(); const all = [S.me].concat(S.users || []).filter((u) => u && !seen.has(u.id) && seen.add(u.id));
    for (const u of all) {
      const b = el('button', 'user-chip' + (u.id === (S.me && S.me.id) ? ' me' : '') + (u.frame ? ' frame-' + u.frame : '')); b.type = 'button'; b.setAttribute('role', 'listitem');
      b.append(withDot(avatar(u), S.online.has(u.id)), el('span', 'user-chip-name', u.pseudo || ''));
      b.addEventListener('click', () => { if (S.me && u.id !== S.me.id) startDm(u.id).catch((err) => toast(errText(err.code))); });
      box.appendChild(b);
    }
  }
  let searchTimer;
  async function searchUsers(q) {
    const r = await api('GET', '/api/users?q=' + encodeURIComponent(q)).catch(() => ({ users: [] }));
    const ul = $('#userResults'); ul.textContent = '';
    if (!r.users.length) ul.appendChild(el('li', 'muted', t('none')));
    for (const u of r.users) {
      const li = el('li');
      const name = el('span', 'grow', u.pseudo);
      li.append(withDot(avatar(u), S.online.has(u.id)), name);
      if (u.role === 'admin') li.appendChild(el('span', 'badge', t('admin')));
      li.addEventListener('click', () => startDm(u.id).catch((err) => toast(errText(err.code))));
      ul.appendChild(li);
    }
  }
  async function openProfile() {
    $('#profPseudo').value = S.me.pseudo;
    $('#profEmail').textContent = S.me.email;
    $('#profError').textContent = '';
    const pa = $('#profAvatar'); pa.textContent = ''; const a = avatar(S.me); pa.append(...a.childNodes);
    const blocked = await loadBlocks();
    const ul = $('#blockedList'); ul.textContent = '';
    if (!blocked.length) ul.appendChild(el('li', 'muted small', t('none')));
    for (const u of blocked) {
      const li = el('li'); const b = el('button', 'btn ghost', t('unblock')); b.type = 'button';
      b.addEventListener('click', async () => { await api('DELETE', `/api/blocks/${u.id}`); S.blocked.delete(u.id); li.remove(); toast(t('unblocked')); });
      li.append(el('span', '', u.pseudo), b); ul.appendChild(li);
    }
    $('#dlgProfile').showModal();
  }
  async function openAdmin() {
    const r = await api('GET', '/api/admin/reports');
    const ul = $('#reportList'); ul.textContent = '';
    if (!r.reports.length) ul.appendChild(el('li', 'muted', t('noReports')));
    for (const rp of r.reports) {
      const li = el('li');
      li.appendChild(el('strong', '', `${rp.target_pseudo || '—'} ← ${rp.reporter_pseudo || '—'}`));
      if (rp.message_body) li.appendChild(el('div', 'text', '« ' + rp.message_body + ' »'));
      if (rp.media_id) li.appendChild(el('div', 'small muted', t('imageShort')));
      if (rp.reason) li.appendChild(el('div', 'small muted', rp.reason));
      li.appendChild(el('div', 'small muted', new Date(rp.created_at).toLocaleString(locale())));
      const row = el('div', 'row');
      const mk = (label, cls, fn) => { const b = el('button', 'btn ' + cls, label); b.type = 'button'; b.addEventListener('click', async () => { try { await fn(); await api('POST', `/api/admin/reports/${rp.id}/resolve`); li.remove(); } catch (err) { toast(errText(err.code)); } }); row.appendChild(b); };
      if (rp.message_id && rp.message_body !== '') mk(t('deleteMsg'), 'danger-ghost', () => api('DELETE', `/api/messages/${rp.message_id}`));
      if (rp.target_id && !rp.target_banned) mk(t('ban'), 'danger-ghost', () => api('POST', `/api/admin/users/${rp.target_id}/ban`, { banned: true }));
      mk(t('resolve'), 'ghost', async () => {});
      li.appendChild(row);
      ul.appendChild(li);
    }
    $('#dlgAdmin').showModal();
  }

  // ---------- wire up ----------
  function bind() {
    $('#authForm').addEventListener('submit', submitAuth);
    $('#authLang').addEventListener('click', () => setLang(S.lang === 'ar' ? 'fr' : 'ar'));
    $('#langBtn').addEventListener('click', () => setLang(S.lang === 'ar' ? 'fr' : 'ar'));
    $('#authTheme').addEventListener('click', toggleTheme);
    $('#themeBtn').addEventListener('click', toggleTheme);
    $$('.side-tabs .tab').forEach((b) => b.addEventListener('click', () => { S.list = b.dataset.list; renderList(); }));
    $('#fab').addEventListener('click', openNew);
    $$('#dlgNew .tab').forEach((b) => b.addEventListener('click', () => setNewTab(b.dataset.new)));
    $('#newRoomForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const r = await api('POST', '/api/rooms', { name: e.target.name.value });
        $('#dlgNew').close();
        await loadRooms();
        S.list = 'rooms';
        openRoom(S.rooms.find((x) => x.id === r.room.id) || r.room);
      } catch (err) { $('#newRoomError').textContent = errText(err.code); }
    });
    $('#userSearch').addEventListener('input', (e) => { clearTimeout(searchTimer); searchTimer = setTimeout(() => searchUsers(e.target.value), 250); });
    $$('[data-close]').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));
    $$('dialog').forEach((d) => d.addEventListener('click', (e) => { if (e.target === d) d.close(); }));
    $('#backBtn').addEventListener('click', () => { if (history.state && history.state.waChat) history.back(); else closeRoom(); });
    $('#composer').addEventListener('submit', onComposerSubmit);
    $('#msgInput').addEventListener('input', () => { autoGrow(); sendTyping(true); });
    $('#msgInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(pointer: fine)').matches) { e.preventDefault(); $('#composer').requestSubmit(); }
    });
    // 📎 / 🎤 : gérés par public/chat-media.js (aperçu obligatoire avant l'envoi, vocaux temps réel)
    $('#meBtn').addEventListener('click', openProfile);
    $('#adminBtn').addEventListener('click', () => openAdmin().catch((err) => toast(errText(err.code))));
    $('#avatarBtn').addEventListener('click', () => $('#avatarInput').click());
    $('#avatarInput').addEventListener('change', async (e) => {
      const f = e.target.files[0]; e.target.value = '';
      if (!f) return;
      try {
        const blob = await compressImage(f, 384, 0.85);
        const m = await api('POST', '/api/media', blob, true);
        const r = await api('PATCH', '/api/me', { avatarId: m.id });
        S.me = r.user; renderMe();
        const pa = $('#profAvatar'); pa.textContent = ''; pa.append(...avatar(S.me).childNodes);
      } catch (err) { $('#profError').textContent = errText(err.code); }
    });
    $('#profSave').addEventListener('click', async () => {
      try { const r = await api('PATCH', '/api/me', { pseudo: $('#profPseudo').value }); S.me = r.user; renderMe(); $('#dlgProfile').close(); }
      catch (err) { $('#profError').textContent = errText(err.code); }
    });
    $('#logoutBtn').addEventListener('click', logout);
    $('#deleteAccBtn').addEventListener('click', async () => {
      if (!confirm(t('confirmDeleteAccount'))) return;
      try { await api('DELETE', '/api/me'); logout(); } catch (err) { toast(errText(err.code)); }
    });
    $('#chatMenuBtn').addEventListener('click', () => {
      const r = S.current; if (!r) return;
      if (r.isDm && r.other) return openActions(r.other, userActions(r.other).filter((x) => x.label !== t('privateMsg')));
      if (S.me.role === 'admin' && r.name !== 'Général') openActions(null, [{ label: '✕ ' + displayRoomName(r), danger: true, run: async () => { if (confirm('✕ ' + displayRoomName(r) + ' ?')) await api('DELETE', `/api/rooms/${r.id}`); } }]);
    });
    $('#chatTitle').addEventListener('click', () => { const r = S.current; if (r && r.isDm && r.other) $('#chatMenuBtn').click(); });
    document.addEventListener('visibilitychange', markRead);
    $('#messages').addEventListener('scroll', (e) => { if (e.target.scrollTop < 40 && S.hasMore && !S.loadingOlder) { S.loadingOlder = true; loadOlder().finally(() => (S.loadingOlder = false)); } });
  }

  // ---------- messagerie mobile : zone de conversation ancrée au-dessus de la barre de navigation + clavier ----------
  // #main est en position: fixed sur mobile ; son bas (--wa-main-bottom) = hauteur réelle de la navigation + son décalage
  // + un petit espace, mesurés ici (indépendant de 100dvh, de la langue RTL/LTR et de l'onglet).
  (() => {
    const root = document.documentElement;
    const nav = document.querySelector('.wnav');
    const GAP = 10;
    const vv = window.visualViewport;
    let base = Math.max(window.innerHeight, vv ? vv.height : 0);
    let stick = true; // la liste était en bas : on y reste quand la zone change de taille
    const box = () => document.querySelector('#messages');
    const navVisible = () => nav && getComputedStyle(nav).display !== 'none';
    const place = () => {
      const ih = window.innerHeight;
      const vh = vv ? vv.height : ih; const vt = vv ? vv.offsetTop : 0;
      if (nav && nav.offsetHeight) root.style.setProperty('--wnav-h', nav.offsetHeight + 'px');
      root.style.setProperty('--wa-vh', Math.round(Math.min(ih, vh + vt)) + 'px');
      base = Math.max(base, ih);
      if (ih > base - 40 && vh > base - 40) base = Math.max(ih, vh);
      const kb = Math.max(0, Math.round(ih - vh - vt));
      const open = (kb > 120 || ih < base - 120) && !!document.activeElement && /^(TEXTAREA|INPUT)$/.test(document.activeElement.tagName);
      root.style.setProperty('--wa-kb', kb + 'px');
      document.body.classList.toggle('kb-open', open);
      let bottom = 0; let top = 0;
      if (open) { bottom = kb + 6; top = Math.max(0, Math.round(vt)); }
      else if (navVisible()) { const nb = parseFloat(getComputedStyle(nav).bottom) || 0; bottom = Math.round(nb + nav.offsetHeight + GAP); }
      root.style.setProperty('--wa-main-bottom', bottom + 'px');
      root.style.setProperty('--wa-main-top', top + 'px');
      // les conteneurs en overflow: hidden ne doivent jamais rester décalés (focus / scrollIntoView)
      for (const sel of ['#main', '#chat']) { const e = document.querySelector(sel); if (e && e.scrollTop) e.scrollTop = 0; }
      const m = box(); if (m && (stick || open)) m.scrollTop = m.scrollHeight;
    };
    window.WAplace = place;
    place();
    if (window.ResizeObserver) {
      const ro = new ResizeObserver(() => { const m = box(); if (m && stick) m.scrollTop = m.scrollHeight; });
      if (nav) new ResizeObserver(place).observe(nav);
      const m = box(); if (m) ro.observe(m);
    }
    const m0 = box(); if (m0) m0.addEventListener('scroll', () => { stick = m0.scrollHeight - m0.scrollTop - m0.clientHeight < 80; }, { passive: true });
    for (const sel of ['#main', '#chat']) { const e = document.querySelector(sel); if (e) e.addEventListener('scroll', () => { if (e.scrollTop) e.scrollTop = 0; }); }
    window.addEventListener('resize', place); window.addEventListener('orientationchange', () => setTimeout(place, 250));
    if (vv) { vv.addEventListener('resize', place); vv.addEventListener('scroll', place); }
    document.addEventListener('focusin', () => setTimeout(place, 60));
    document.addEventListener('focusout', () => setTimeout(place, 120));
    // fin d'appel / changement d'onglet : on recale tout (aucun reste d'appel ne doit bloquer la conversation)
    window.addEventListener('watine:call-end', () => { stick = true; place(); setTimeout(place, 300); });
    window.addEventListener('pageshow', place);
    new MutationObserver(() => place()).observe(document.body, { attributes: true, attributeFilter: ['data-tab'] });
  })();

  window.WA = { sendMessage, openRoomById: (id) => { const r = (S.rooms || []).find((x) => Number(x.id) === Number(id)); if (r) openRoom(r); return !!r; }, get S() { return S; }, api, t, toast, el, avatar, errText, compressImage, openProfile: () => openProfile().catch(() => {}), setLang, toggleTheme, startDm, logout };

  async function boot() {
    applyTheme();
    bind();
    applyLang();
    if ('serviceWorker' in navigator) {
      const registerSW = () => navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(() => {});
      // Après le premier affichage : le précache ne doit pas voler la bande passante du 2G.
      const later = () => setTimeout(registerSW, 2500);
      if (window.WatineShell) later();
      else document.addEventListener('watine:ready', later, { once: true });
    }
    window.addEventListener('offline', () => { if (S.me) showBanner(t('offlineNow')); });
    window.addEventListener('online', () => {
      hideBanner();
      if (S.me && S.token && (!S.socket || !S.socket.connected)) connectSocket();
      else if (!S.me && S.token) resumeSession();
    });
    if (!S.token) return showAuth();
    if (window.WatineShell) await resumeSession();
    else document.addEventListener('watine:ready', () => { resumeSession(); }, { once: true });
  }
  async function resumeSession() {
    const cached = readCachedMe();
    if (cached && cached.id && !S.me) { try { await enter(cached); } catch { /* coque déjà affichée si possible */ } }
    try {
      const r = await api('GET', '/api/me');
      saveCachedMe(r.user);
      if (!S.me) await enter(r.user);
      else { S.me = r.user; saveCachedMe(r.user); renderMe(); document.dispatchEvent(new CustomEvent('watine:me')); }
    } catch (err) {
      if (err.code === 'unauthorized' || err.code === 'banned' || err.status === 401 || err.status === 403) { logout(); return; }
      if (S.me) { showBanner(t('offlineNow')); return; }
      // Garde le jeton : une micro-coupure ne doit pas déconnecter. L'écran de chargement propose de réessayer.
      showBoot(t('retryOpen'));
      toast(errText('network'));
    }
  }
  boot();
})();
