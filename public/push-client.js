'use strict';
// Watine — activation des notifications push hors application (direct, messages, nouvelles).
// Cloche SVG dans l'en-tête + bandeau discret, synchronisation automatique de l'abonnement, ouverture du bon écran au clic.
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const lang = () => (window.WA && window.WA.S && window.WA.S.lang) || localStorage.getItem('wa_lang') || 'ar';
  const TX = {
    enable: { fr: 'Activer les notifications', ar: 'تفعيل الإشعارات' }, on: { fr: 'Notifications activées', ar: 'الإشعارات مفعّلة' },
    off: { fr: 'Notifications désactivées', ar: 'الإشعارات معطّلة' }, denied: { fr: 'Notifications bloquées : autorisez-les dans les réglages du navigateur.', ar: 'الإشعارات محظورة: اسمح بها من إعدادات المتصفح.' },
    prompt: { fr: 'Recevez une alerte pour les directs, messages et nouvelles, même hors de l’application.', ar: 'تلقَّ تنبيهًا بالبث المباشر والرسائل والجديد حتى خارج التطبيق.' },
    ios: { fr: 'Sur iPhone : Partager ⬆️ puis « Ajouter à l’écran d’accueil », ouvrez Watine depuis l’icône pour activer les notifications.', ar: 'على الآيفون: مشاركة ⬆️ ثم «إضافة إلى الشاشة الرئيسية»، وافتح واتين من الأيقونة لتفعيل الإشعارات.' },
    unsupported: { fr: 'Ce navigateur ne prend pas en charge les notifications push.', ar: 'هذا المتصفح لا يدعم الإشعارات.' },
    failed: { fr: 'Impossible d’activer les notifications.', ar: 'تعذّر تفعيل الإشعارات.' }, later: { fr: 'Plus tard', ar: 'لاحقًا' }, activate: { fr: 'Activer', ar: 'تفعيل' },
    disable: { fr: 'Désactiver les notifications', ar: 'إيقاف الإشعارات' },
    setting: { fr: 'Notifications (messages, appels, directs)', ar: 'الإشعارات (الرسائل، المكالمات، البث)' }, sounds: { fr: 'Sons de notification', ar: 'أصوات الإشعارات' },
    hintOn: { fr: 'Activées en permanence sur cet appareil, jusqu’à ce que vous les désactiviez ici.', ar: 'مفعّلة دائمًا على هذا الجهاز حتى توقفها من هنا.' },
    hintOff: { fr: 'Désactivées : activez-les pour être alerté même hors de l’application.', ar: 'معطّلة: فعّلها لتصلك التنبيهات حتى خارج التطبيق.' },
    confirmOff: { fr: 'Désactiver les notifications sur cet appareil ?', ar: 'إيقاف الإشعارات على هذا الجهاز؟' },
  };
  const P = (k) => (TX[k] && (TX[k][lang()] || TX[k].fr)) || k;
  const toast = (m) => { try { window.WA.toast(m); } catch { /* */ } };
  const NS = 'http://www.w3.org/2000/svg';
  const BELL = '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>';
  const BELL_RING = BELL + '<path d="M4 2C2.8 3.7 2 5.7 2 8"/><path d="M22 8c0-2.3-.8-4.3-2-6"/>';
  const BELL_OFF = '<path d="M8.7 3A6 6 0 0 1 18 8a21.3 21.3 0 0 0 .6 5"/><path d="M17 17H3s3-2 3-9a4.67 4.67 0 0 1 .3-1.7"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/><path d="m2 2 20 20"/>';
  function svg(inner) {
    const s = document.createElementNS(NS, 'svg');
    for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', class: 'wi wi-bell' })) s.setAttribute(k, v);
    s.innerHTML = inner; return s;
  }
  const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = () => (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

  function b64ToBytes(b64) {
    const pad = '='.repeat((4 - (b64.length % 4)) % 4);
    const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
    const out = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i); return out;
  }
  const api = (m, p, b) => window.WA.api(m, p, b);
  let KEY = null; let state = 'off';
  async function vapid() {
    if (KEY !== null) return KEY;
    try { const r = await fetch('/api/push/vapid-key', { cache: 'no-store' }).then((x) => x.json()); KEY = r && r.enabled && r.publicKey ? r.publicKey : ''; } catch { KEY = ''; }
    return KEY;
  }
  const reg = () => navigator.serviceWorker.ready;
  async function currentSub() { try { return await (await reg()).pushManager.getSubscription(); } catch { return null; } }

  async function subscribe(interactive) {
    if (!supported()) { if (interactive) toast(isIOS() && !standalone() ? P('ios') : P('unsupported')); return false; }
    const key = await vapid(); if (!key) { if (interactive) toast(P('failed')); return false; }
    let perm = Notification.permission;
    if (perm === 'default' && interactive) perm = await Notification.requestPermission();
    if (perm !== 'granted') { if (interactive) toast(perm === 'denied' ? P('denied') : P('off')); paint(); return false; }
    try {
      const r = await reg();
      let sub = await r.pushManager.getSubscription();
      const want = b64ToBytes(key);
      if (sub && sub.options && sub.options.applicationServerKey) {
        const have = new Uint8Array(sub.options.applicationServerKey);
        if (have.length !== want.length || have.some((v, i) => v !== want[i])) { await sub.unsubscribe().catch(() => {}); sub = null; }
      }
      if (!sub) sub = await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: want });
      await api('POST', '/api/push/subscribe', sub.toJSON());
      localStorage.removeItem('wa_push_off'); localStorage.setItem('wa_push_on', '1'); localStorage.setItem('wa_push_sync', String(Date.now()));
      state = 'on'; paint(); hideBanner();
      if (interactive) toast('🔔 ' + P('on'));
      return true;
    } catch (e) { if (interactive) toast(P('failed')); state = 'off'; paint(); return false; }
  }
  // Désactivation : UNIQUEMENT sur action explicite de l'utilisateur (cloche ou réglages). Jamais à la déconnexion,
  // au rechargement, à la mise à jour du service worker ou au changement de clé VAPID.
  async function unsubscribe() {
    const sub = await currentSub();
    if (sub) { await api('POST', '/api/push/unsubscribe', { endpoint: sub.endpoint, disable: true }).catch(() => {}); await sub.unsubscribe().catch(() => {}); }
    else await api('POST', '/api/push/unsubscribe', { endpoint: 'none', disable: true }).catch(() => {});
    localStorage.setItem('wa_push_off', '1'); localStorage.removeItem('wa_push_on');
    state = 'off'; paint(); toast(P('off'));
  }
  const userOff = () => localStorage.getItem('wa_push_off') === '1';
  // Resynchronisation silencieuse (à chaque ouverture, retour au premier plan, connexion).
  async function resync(force) {
    if (!supported() || userOff()) return false;
    if (Notification.permission !== 'granted') return false;
    const last = Number(localStorage.getItem('wa_push_sync') || 0);
    if (!force && state === 'on' && Date.now() - last < 6 * 3600 * 1000) return true;
    return subscribe(false);
  }

  function paint() {
    const b = $('#wTopPush'); if (!b) return;
    const denied = supported() && Notification.permission === 'denied';
    b.hidden = KEY === '';
    b.classList.toggle('on', state === 'on');
    b.classList.toggle('denied', denied);
    b.textContent = ''; b.appendChild(svg(state === 'on' ? BELL_RING : denied ? BELL_OFF : BELL));
    const label = state === 'on' ? P('on') + ' — ' + P('disable') : denied ? P('denied') : P('enable');
    b.title = label; b.setAttribute('aria-label', label); b.setAttribute('aria-pressed', state === 'on' ? 'true' : 'false');
    paintSettings();
  }
  function paintSettings() {
    const tg = $('#pushToggle'); if (tg) tg.checked = state === 'on';
    const l = $('#pushToggleLbl'); if (l) l.textContent = P('setting');
    const h = $('#pushToggleHint'); if (h) h.textContent = !supported() ? (isIOS() && !standalone() ? P('ios') : P('unsupported')) : Notification.permission === 'denied' ? P('denied') : state === 'on' ? P('hintOn') : P('hintOff');
    const st = $('#soundToggle'); if (st) st.checked = localStorage.getItem('wa_sound_off') !== '1';
    const sl = $('#soundToggleLbl'); if (sl) sl.textContent = P('sounds');
  }
  function hideBanner() { const n = $('#pushPrompt'); if (n) n.hidden = true; }
  function showBanner() {
    if (localStorage.getItem('wa_push_dismiss') || $('#pushPrompt:not([hidden])')) return;
    const ios = isIOS() && !standalone() && !supported();
    if (!ios && (!supported() || Notification.permission !== 'default')) return;
    let n = $('#pushPrompt');
    if (!n) { n = document.createElement('div'); n.id = 'pushPrompt'; n.className = 'push-prompt'; n.setAttribute('role', 'status'); const top = $('#wTop'); if (top && top.parentNode) top.parentNode.insertBefore(n, top.nextSibling); else document.body.appendChild(n); }
    n.textContent = '';
    const ico = document.createElement('span'); ico.className = 'push-prompt-ico'; ico.appendChild(svg(BELL_RING));
    const txt = document.createElement('span'); txt.className = 'push-prompt-text'; txt.textContent = ios ? P('ios') : P('prompt');
    n.append(ico, txt);
    if (!ios) { const go = document.createElement('button'); go.type = 'button'; go.className = 'btn primary push-prompt-go'; go.id = 'pushPromptGo'; go.textContent = P('activate'); go.addEventListener('click', () => subscribe(true)); n.appendChild(go); }
    const x = document.createElement('button'); x.type = 'button'; x.className = 'push-prompt-x'; x.setAttribute('aria-label', P('later')); x.title = P('later'); x.textContent = '✕';
    x.addEventListener('click', () => { localStorage.setItem('wa_push_dismiss', String(Date.now())); hideBanner(); });
    n.appendChild(x); n.hidden = false;
  }

  // ---------- ouverture depuis une notification : ?room=ID / ?live=ID / ?tab=home ----------
  const wait = (cond, ms = 8000) => new Promise((res) => { const t0 = Date.now(); const tick = () => { let v = false; try { v = cond(); } catch { /* */ } if (v || Date.now() - t0 > ms) return res(v); setTimeout(tick, 150); }; tick(); });
  async function openTarget(url) {
    let u; try { u = new URL(url || location.href, location.origin); } catch { return; }
    const room = u.searchParams.get('room'); const live = u.searchParams.get('live'); const tab = u.searchParams.get('tab'); const call = u.searchParams.get('call');
    if (!room && !live && !tab && !call) return;
    if (u.href === location.href || u.pathname === location.pathname) { try { history.replaceState(history.state, '', location.pathname + location.hash); } catch { /* */ } }
    const shell = () => window.WatineShell;
    if (call && window.WatineCalls) { // appel : écran « répondre / refuser » s'il sonne encore
      await wait(() => window.WA && window.WA.S && window.WA.S.socket && window.WA.S.socket.connected);
      window.WatineCalls.checkPending();
    }
    if (room) {
      await wait(() => window.WA && window.WA.S && window.WA.S.rooms && window.WA.S.rooms.length);
      if (shell()) shell().go('messages');
      if (window.WA && window.WA.openRoomById) window.WA.openRoomById(Number(room));
    } else if (live) {
      if (shell()) shell().go('live');
      const ok = await wait(() => window.Salon && window.Salon.socket && window.Salon.socket.connected);
      if (ok && !(window.Salon.state && window.Salon.state.id === live)) window.Salon.join({ id: live });
    } else if (tab && shell()) shell().go(['home', 'live', 'games', 'moments', 'messages'].includes(tab) ? tab : 'home');
  }

  async function onEnter() {
    const hasCall = /[?&]call=/.test(location.search);
    if (hasCall) openTarget(location.href); // priorité absolue à un appel entrant
    const key = await vapid(); paint();
    if (!key) return hasCall ? null : openTarget(location.href);
    // Préférence mémorisée : localStorage (cet appareil) + serveur (compte). null = jamais choisi.
    let pref = null; try { const st = await api('GET', '/api/push/status'); pref = st ? st.enabled : null; } catch { /* hors ligne */ }
    if (pref === false && localStorage.getItem('wa_push_on') !== '1') localStorage.setItem('wa_push_off', '1');
    if (pref === true && !localStorage.getItem('wa_push_off')) localStorage.setItem('wa_push_on', '1');
    if (supported() && Notification.permission === 'granted' && !userOff()) await resync(true); // réabonnement silencieux à chaque ouverture
    else { state = 'off'; paint(); if (!userOff()) setTimeout(showBanner, 2500); }
    if (!hasCall) openTarget(location.href);
  }
  function init() {
    const b = $('#wTopPush');
    if (b) b.addEventListener('click', () => { if (state === 'on') { if (window.confirm(P('confirmOff'))) unsubscribe(); } else subscribe(true); });
    const tg = $('#pushToggle');
    if (tg) tg.addEventListener('change', () => { if (tg.checked) subscribe(true).then((ok) => { if (!ok) paintSettings(); }); else if (window.confirm(P('confirmOff'))) unsubscribe(); else paintSettings(); });
    const st = $('#soundToggle');
    if (st) st.addEventListener('change', () => { if (st.checked) { localStorage.removeItem('wa_sound_off'); if (window.WatineCalls) window.WatineCalls.Snd.ding(); } else localStorage.setItem('wa_sound_off', '1'); });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && window.WA && window.WA.S && window.WA.S.me) resync(false).catch(() => {}); });
    const prof = $('#dlgProfile'); if (prof) new MutationObserver(() => { if (prof.open) paintSettings(); }).observe(prof, { attributes: true, attributeFilter: ['open'] });
    document.addEventListener('watine:enter', () => { onEnter().catch(() => {}); });
    document.addEventListener('wa:lang', () => { paint(); const n = $('#pushPrompt'); if (n && !n.hidden) { n.hidden = true; showBanner(); } });
    if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', (e) => { if (e.data && e.data.type === 'watine:navigate') openTarget(e.data.url); });
    paint();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  window.WatinePush = { subscribe, unsubscribe, resync, openTarget, b64ToBytes, get state() { return state; } };
})();
