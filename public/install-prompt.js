'use strict';
// Watine — suggestion « Ajouter à l'écran d'accueil » (application plein écran sans les barres de Safari), FR / AR.
// iPhone / iPad (Safari) : carte avec les étapes Partager → « Sur l'écran d'accueil ».
// Android / Chrome : bouton « Installer » via beforeinstallprompt quand le navigateur le propose.
// Jamais affichée quand Watine tourne déjà depuis l'écran d'accueil ; fermeture mémorisée 4 jours.
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const lang = () => (window.WA && window.WA.S && window.WA.S.lang) || document.documentElement.lang || localStorage.getItem('wa_lang') || 'ar';
  const TX = {
    title: { fr: 'Installez Watine sur votre écran d’accueil', ar: 'ثبّت واتين على شاشتك الرئيسية' },
    sub: { fr: 'Comme une vraie application, en plein écran, sans les barres de Safari.', ar: 'مثل تطبيق حقيقي، بملء الشاشة، بدون أشرطة Safari.' },
    s1: { fr: 'Touchez le bouton Partager {share} en bas de Safari', ar: 'اضغط زر المشاركة {share} أسفل Safari' },
    s2: { fr: 'Choisissez « Sur l’écran d’accueil » {plus}', ar: 'اختر «إضافة إلى الشاشة الرئيسية» {plus}' },
    s3: { fr: 'Touchez « Ajouter » : Watine apparaît sur votre écran d’accueil', ar: 'اضغط «إضافة»: سيظهر واتين على شاشتك الرئيسية' },
    later: { fr: 'Plus tard', ar: 'لاحقًا' }, ok: { fr: 'J’ai compris', ar: 'فهمت' },
    install: { fr: 'Installer', ar: 'تثبيت' }, subAndroid: { fr: 'Installez Watine comme une application, en plein écran.', ar: 'ثبّت واتين كتطبيق، بملء الشاشة.' },
    close: { fr: 'Fermer', ar: 'إغلاق' },
  };
  const P = (k) => (TX[k] && (TX[k][lang()] || TX[k].fr)) || k;
  const DISMISS_KEY = 'wa_install_later';
  const DISMISS_MS = 4 * 24 * 3600 * 1000;
  const ua = navigator.userAgent || '';
  const isIOS = () => /iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  // Sur iOS, seul Safari propose « Sur l'écran d'accueil » (les navigateurs intégrés Instagram/Facebook non).
  const isIOSSafari = () => isIOS() && !/CriOS|FxiOS|EdgiOS|OPiOS|GSA\/|FBAN|FBAV|Instagram|Line\//i.test(ua);
  const standalone = () => (window.matchMedia && (matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches)) || navigator.standalone === true;
  const dismissedRecently = () => { try { const t = Number(localStorage.getItem(DISMISS_KEY) || 0); return t > 0 && Date.now() - t < DISMISS_MS; } catch { return false; } };
  const rememberDismiss = () => { try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch { /* */ } };

  const NS = 'http://www.w3.org/2000/svg';
  function svg(inner, cls) {
    const s = document.createElementNS(NS, 'svg');
    for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', class: 'wi ' + (cls || '') })) s.setAttribute(k, v);
    s.innerHTML = inner; return s;
  }
  const ICO_SHARE = '<path d="M12 3v12"/><path d="m8 7 4-4 4 4"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/>';
  const ICO_PLUS = '<rect x="3" y="3" width="18" height="18" rx="5"/><path d="M12 8v8"/><path d="M8 12h8"/>';
  const ICO_DL = '<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/>';

  let card = null; let deferred = null; let timer = 0;
  const blocked = () => document.body.classList.contains('in-call') || !$('#liveRoom').hidden;
  function remove() { if (card) { card.remove(); card = null; } }
  function step(n, html) {
    const li = document.createElement('li');
    const num = document.createElement('span'); num.className = 'inst-num'; num.textContent = String(n);
    const txt = document.createElement('span'); txt.className = 'inst-step';
    const parts = html.split(/(\{share\}|\{plus\})/);
    for (const p of parts) {
      if (p === '{share}') { const b = document.createElement('span'); b.className = 'inst-ico'; b.appendChild(svg(ICO_SHARE)); txt.appendChild(b); }
      else if (p === '{plus}') { const b = document.createElement('span'); b.className = 'inst-ico'; b.appendChild(svg(ICO_PLUS)); txt.appendChild(b); }
      else if (p) txt.appendChild(document.createTextNode(p));
    }
    li.append(num, txt); return li;
  }
  function build(mode) {
    remove();
    card = document.createElement('div'); card.id = 'installHint'; card.className = 'install-hint'; card.dataset.mode = mode;
    card.setAttribute('role', 'dialog'); card.setAttribute('aria-label', P('title'));
    const head = document.createElement('div'); head.className = 'inst-head';
    const ico = document.createElement('img'); ico.className = 'inst-app'; ico.src = '/icons/apple-touch-icon.png'; ico.alt = ''; ico.width = 46; ico.height = 46;
    const tt = document.createElement('div'); tt.className = 'inst-titles';
    const h = document.createElement('strong'); h.textContent = P('title');
    const sub = document.createElement('span'); sub.textContent = mode === 'ios' ? P('sub') : P('subAndroid');
    tt.append(h, sub);
    const x = document.createElement('button'); x.type = 'button'; x.className = 'inst-x'; x.setAttribute('aria-label', P('close')); x.textContent = '✕';
    x.addEventListener('click', () => { rememberDismiss(); remove(); });
    head.append(ico, tt, x); card.appendChild(head);
    if (mode === 'ios') {
      const ol = document.createElement('ol'); ol.className = 'inst-steps';
      ol.append(step(1, P('s1')), step(2, P('s2')), step(3, P('s3')));
      card.appendChild(ol);
    }
    const row = document.createElement('div'); row.className = 'inst-actions';
    const later = document.createElement('button'); later.type = 'button'; later.className = 'inst-btn ghost'; later.textContent = P('later');
    later.addEventListener('click', () => { rememberDismiss(); remove(); });
    row.appendChild(later);
    if (mode === 'ios') {
      const ok = document.createElement('button'); ok.type = 'button'; ok.className = 'inst-btn primary'; ok.textContent = P('ok');
      ok.addEventListener('click', () => { rememberDismiss(); remove(); });
      row.appendChild(ok);
    } else {
      const go = document.createElement('button'); go.type = 'button'; go.className = 'inst-btn primary'; go.id = 'installHintGo'; go.append(svg(ICO_DL), document.createTextNode(P('install')));
      go.addEventListener('click', async () => {
        const d = deferred; deferred = null; remove();
        if (!d) return;
        try { d.prompt(); const r = await d.userChoice; if (!r || r.outcome !== 'accepted') rememberDismiss(); } catch { /* */ }
      });
      row.appendChild(go);
    }
    card.appendChild(row);
    document.body.appendChild(card);
    place();
  }
  // Position : juste au-dessus de la barre de navigation (et de la barre de saisie dans une conversation), jamais sur les commandes.
  function place() {
    if (!card) return;
    const nav = $('.wnav');
    let bottom = 12;
    if (nav && !nav.hidden && getComputedStyle(nav).display !== 'none' && getComputedStyle(nav).visibility !== 'hidden') bottom = Math.round(innerHeight - nav.getBoundingClientRect().top + 10);
    const comp = $('#composer');
    if (comp && !comp.hidden && comp.offsetParent && document.body.classList.contains('in-chat-open')) bottom = Math.max(bottom, Math.round(innerHeight - comp.getBoundingClientRect().top + 10));
    card.style.bottom = bottom + 'px';
    card.hidden = blocked() || (document.body.classList.contains('in-chat-open') && innerWidth < 860); // conversation ouverte : ne masque ni messages ni saisie
  }
  function maybeShow() {
    if (standalone() || dismissedRecently()) return;
    if (isIOSSafari()) { if (!card || card.dataset.mode !== 'ios') build('ios'); }
    else if (deferred) { if (!card || card.dataset.mode !== 'android') build('android'); }
  }
  function schedule(ms) { clearTimeout(timer); timer = setTimeout(maybeShow, ms); }

  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; if (!standalone() && !dismissedRecently()) schedule(1500); });
  window.addEventListener('appinstalled', () => { deferred = null; remove(); try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch { /* */ } });
  // Affichée après l'entrée dans l'application (connecté), pas sur l'écran de connexion.
  document.addEventListener('watine:enter', () => schedule(isIOS() ? 2500 : 3500));
  document.addEventListener('wa:lang', () => { if (card) build(card.dataset.mode); });
  window.addEventListener('resize', place);
  new MutationObserver(() => place()).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  const lr = $('#liveRoom'); if (lr) new MutationObserver(() => place()).observe(lr, { attributes: true, attributeFilter: ['hidden'] });

  window.WatineInstall = { maybeShow, standalone, isIOSSafari, get visible() { return !!(card && !card.hidden); } };
})();
