'use strict';
// Watine — coque de l'application : Accueil, Salon Direct + cadeaux + détecteur en direct, Jeux, Moments, Watine IA.
(() => {
  const WA = () => window.WA;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const D = {
    fr: {
      lgBtn: 'Jeux en direct', lgPick: 'Lance un jeu pour tout le direct — il s’affiche chez tout le monde.', lgErrActive: 'Un jeu est déjà en cours dans ce direct.', lgErrNotAllowed: 'Seul l’hôte ou celui qui a lancé le jeu peut faire ça.', lgTooLate: 'Trop tard pour cette manche !', lgCooldown: 'Doucement… attends un instant.', lgNoAns: 'Personne n’a répondu.', lgRound: 'Manche', lgBy: 'Lancé par', lgAnswered: 'ont répondu', lgReveal: 'Révéler', lgNext: 'Suivant', lgStop: 'Arrêter pour tous', lgFinal: 'Classement final', lgAgain: 'Rejouer', lgClose: 'Masquer', lgMin: 'Réduire', lgExpand: 'Agrandir', lgWhichLie: 'Quelle affirmation est un mensonge ?', lgRpsQ: 'Choisis ton coup !', lgWait: 'Réponse envoyée ✓', lgTruth: 'Vérité', lgDare: 'Action', lgDone: 'Fait !', lgSpinHint: 'Fais tourner la bouteille : elle désigne un joueur du direct.', lgWheelHint: 'Chacun peut tourner la roue — les points comptent au classement du direct.', lgPts: 'pts', lgVsAI: 'Seul ? Tu affrontes Watine IA.', lgStarted: 'a lancé',
      home: 'Accueil', live: 'Direct', games: 'Jeux', moments: 'Moments', messages: 'Messages',
      hello: 'Salut', level: 'Niveau', coins: 'Pièces', livesNow: 'Directs', howFeel: 'Comment te sens-tu aujourd’hui ?',
      dailyBonus: 'Bonus du jour : +50 🪙 +20 XP', quick: 'Actions rapides', liveNow: 'En direct maintenant', noLive: 'Aucun direct pour l’instant — lance le tien !',
      startLive: '🔴 Lancer un direct', liveTitle: 'Titre de ton direct', join: 'Rejoindre', viewers: 'spectateurs', end: 'Terminer', leave: 'Quitter',
      liveChat: 'Écris un message…', gifts: 'Cadeaux en direct', send: 'Envoyer', noCoins: 'Pas assez de pièces 🪙', lieMode: 'Détecteur', ended: 'Le direct est terminé.',
      joined: 'a rejoint le direct', sentGift: 'a envoyé', detector: 'Détecteur de mensonge', ia: 'Watine IA', leaderboard: 'Classement',
      gamesTitle: 'Jeux en ligne', play: 'Jouer', share: 'Partager en Moment', shared: 'Partagé dans Moments ✨', won: 'Gagné',
      composer: 'Partage un beau moment…', publish: 'Publier', photo: 'Photo', video: 'Vidéo', voice: 'Vocal', aiQuote: 'IA', stop: 'Stop',
      comments: 'Commentaires', comment: 'Commenter…', noMoments: 'Aucun moment pour l’instant. Sois le premier !', del: 'Supprimer',
      iaHello: 'Salut ! Je suis Watine IA 🌙 Demande-moi une blague, une citation, un défi, un jeu ou un conseil.', iaPh: 'Parle à Watine IA…',
      camErr: 'Caméra indisponible : ', connecting: 'Connexion vidéo…', hostCam: 'Ta caméra est en direct', liveFull: 'Ce direct est complet.',
      giftReceived: 'Tu as reçu', you: 'toi', needCam: 'Active d’abord ta caméra 📷', camStart: 'Activer ma caméra / Monter en direct', camStop: 'Couper ma caméra', paysBack: 'paie', toViewers: 'en retour aux spectateurs !', paidYou: 't’a payé (mensonge détecté)', stakeLabel: 'Amende par mensonge détecté :', detector: 'Détecteur de mensonge', more: 'Voir plus', wheelFree: 'Tour gratuit !', wheelCost: 'Tour : 20 🪙', spin: 'Tourner',
    },
    ar: {
      lgBtn: 'ألعاب البث', lgPick: 'ابدأ لعبة لكل المشاركين في البث — تظهر عند الجميع.', lgErrActive: 'هناك لعبة جارية في هذا البث.', lgErrNotAllowed: 'فقط المضيف أو من بدأ اللعبة يمكنه ذلك.', lgTooLate: 'فات الأوان لهذه الجولة!', lgCooldown: 'مهلاً… انتظر لحظة.', lgNoAns: 'لم يجب أحد.', lgRound: 'الجولة', lgBy: 'بدأها', lgAnswered: 'أجابوا', lgReveal: 'كشف', lgNext: 'التالي', lgStop: 'إيقاف للجميع', lgFinal: 'الترتيب النهائي', lgAgain: 'العب مجددًا', lgClose: 'إخفاء', lgMin: 'تصغير', lgExpand: 'تكبير', lgWhichLie: 'أي جملة كاذبة؟', lgRpsQ: 'اختر حركتك!', lgWait: 'تم إرسال إجابتك ✓', lgTruth: 'صراحة', lgDare: 'جرأة', lgDone: 'تم!', lgSpinHint: 'أدر الزجاجة: ستختار لاعبًا من البث.', lgWheelHint: 'يمكن للجميع تدوير العجلة — النقاط تُحسب في ترتيب البث.', lgPts: 'نقطة', lgVsAI: 'وحدك؟ ستواجه واتين IA.', lgStarted: 'بدأ لعبة',
      home: 'الرئيسية', live: 'مباشر', games: 'ألعاب', moments: 'لحظات', messages: 'الرسائل',
      hello: 'أهلاً', level: 'المستوى', coins: 'عملات', livesNow: 'بث', howFeel: 'كيف تشعر اليوم؟',
      dailyBonus: 'مكافأة اليوم: +50 🪙 +20 XP', quick: 'إجراءات سريعة', liveNow: 'بث مباشر الآن', noLive: 'لا يوجد بث حاليًا — ابدأ بثك!',
      startLive: '🔴 ابدأ بثًا مباشرًا', liveTitle: 'عنوان البث', join: 'انضم', viewers: 'مشاهد', end: 'إنهاء', leave: 'خروج',
      liveChat: 'اكتب رسالة…', gifts: 'هدايا مباشرة', send: 'إرسال', noCoins: 'لا توجد عملات كافية 🪙', lieMode: 'كاشف الكذب', ended: 'انتهى البث.',
      joined: 'انضم إلى البث', sentGift: 'أرسل', detector: 'كاشف الكذب', ia: 'واتين IA', leaderboard: 'الترتيب',
      gamesTitle: 'ألعاب أونلاين', play: 'العب', share: 'شارك كلحظة', shared: 'تمت المشاركة في اللحظات ✨', won: 'ربحت',
      composer: 'شارك لحظة جميلة…', publish: 'نشر', photo: 'صورة', video: 'فيديو', voice: 'صوت', aiQuote: 'IA', stop: 'إيقاف',
      comments: 'تعليقات', comment: 'اكتب تعليقًا…', noMoments: 'لا توجد لحظات بعد. كن الأول!', del: 'حذف',
      iaHello: 'أهلاً! أنا واتين IA 🌙 اطلب مني نكتة، حكمة، تحديًا، لعبة أو نصيحة.', iaPh: 'تحدث مع واتين IA…',
      camErr: 'الكاميرا غير متاحة: ', connecting: 'جارٍ الاتصال بالفيديو…', hostCam: 'كاميرتك على الهواء', liveFull: 'هذا البث ممتلئ.',
      giftReceived: 'وصلتك هدية', you: 'أنت', needCam: 'شغّل الكاميرا أولاً 📷', camStart: 'شغّل كاميرتي / انضم للبث', camStop: 'إيقاف الكاميرا', paysBack: 'يدفع', toViewers: 'للمشاهدين!', paidYou: 'دفع لك (كذبة مكتشفة)', stakeLabel: 'غرامة كل كذبة:', detector: 'كاشف الكذب', more: 'المزيد', wheelFree: 'لفة مجانية!', wheelCost: 'اللفة: 20 🪙', spin: 'أدر العجلة',
    },
  };
  Object.assign(D.fr, {
    noViewersGift: 'Personne d’autre dans le salon pour l’instant.', coins: 'Points', noCoins: 'Pas assez de points ✨ — gagne-en en jouant, en restant actif, en réagissant et en commentant !', pts: 'pts',
    joinSalon: 'Rejoindre le salon', liveRunning: 'Direct en cours', playTogether: 'Rejoins et joue en direct ensemble',
    gameInProgress: 'Partie en cours :', playNow: 'joue maintenant !',
    catFlowers: 'Fleurs', catSkins: 'Skins modernes', catAvatars: 'Avatars', catClassic: 'Classiques',
    giftTo: 'Offrir à :', host: 'hôte', earnInfo: 'Gagne des points : 🎮 Jeux · ⏱ Temps passé (+5/min) · 💬 Commentaires (+3) · ❤️ Réactions (+2)',
    skinNote: 'Aura appliquée 24 h sur la vignette et le profil', frameNote: 'Cadre d’avatar permanent', pointsTitle: 'Mes points',
    pointsHow: 'Comment gagner des points ?', srcGames: 'Jeux : victoires et participation (direct, salon et solo)', srcTime: 'Temps passé sur le site : +5 pts par minute active',
    srcReact: 'Réactions (direct, Moments) : +2 pts (toutes les 6 s max)', srcComment: 'Commentaires (direct, salons, Moments) : +3 pts (toutes les 10 s max)',
    activeMin: 'minutes actives', earnedTotal: 'points gagnés au total', earnGame: 'Jeu', earnTime: 'Temps passé', earnReaction: 'Réaction', earnComment: 'Commentaire',
    gameAwards: 'Points de la partie :', winner: 'gagnant', sentSkin: 'a offert le skin', sentFrame: 'a offert le cadre',
    detBtn: 'Détecteur en direct', detPick: 'Qui passe au détecteur ?', detSelf: 'Moi-même', detQ: 'Question', detQPh: 'Écris ta question…', detRun: '🔍 Lancer le scan',
    detScanning: 'Analyse en cours…', detPulse: 'Pouls', detVoice: 'Voix', detMicro: 'Micro-expressions', detTruth: 'VÉRITÉ', detLie: 'MENSONGE', detBy: 'Lancé par',
    detAgain: 'Nouveau scan', detCam: 'jauge caméra utilisée', detBusy: 'Un scan est déjà en cours.', detNeedQ: 'Choisis ou écris une question.', detChat: 'au détecteur :',
  });
  Object.assign(D.ar, {
    noViewersGift: 'لا يوجد أحد آخر في الغرفة حاليًا.', coins: 'نقاط', noCoins: 'نقاطك غير كافية ✨ — اربح نقاطًا باللعب والبقاء نشطًا والتفاعل والتعليق!', pts: 'نقطة',
    joinSalon: 'انضم للغرفة', liveRunning: 'بث جارٍ', playTogether: 'انضم والعبوا معًا مباشرة',
    gameInProgress: 'لعبة جارية:', playNow: 'العب الآن!',
    catFlowers: 'زهور', catSkins: 'سكينات', catAvatars: 'أفاتار', catClassic: 'كلاسيك',
    giftTo: 'إهداء إلى:', host: 'المضيف', earnInfo: 'اربح نقاطًا: 🎮 الألعاب · ⏱ مدة الاستخدام (+5/دقيقة) · 💬 التعليقات (+3) · ❤️ التفاعلات (+2)',
    skinNote: 'هالة لمدة 24 ساعة على البطاقة والملف', frameNote: 'إطار أفاتار دائم', pointsTitle: 'نقاطي',
    pointsHow: 'كيف تربح النقاط؟', srcGames: 'الألعاب: الفوز والمشاركة (مباشر، غرف، فردي)', srcTime: 'مدة الاستخدام: +5 نقاط لكل دقيقة نشاط',
    srcReact: 'التفاعلات (البث، اللحظات): +2 (كل 6 ثوانٍ كحد أقصى)', srcComment: 'التعليقات (البث، الغرف، اللحظات): +3 (كل 10 ثوانٍ كحد أقصى)',
    activeMin: 'دقيقة نشاط', earnedTotal: 'مجموع النقاط المكتسبة', earnGame: 'لعبة', earnTime: 'مدة الاستخدام', earnReaction: 'تفاعل', earnComment: 'تعليق',
    gameAwards: 'نقاط اللعبة:', winner: 'الفائز', sentSkin: 'أهدى سكين', sentFrame: 'أهدى إطار',
    detBtn: 'كاشف الكذب المباشر', detPick: 'من سيخضع للكاشف؟', detSelf: 'أنا', detQ: 'السؤال', detQPh: 'اكتب سؤالك…', detRun: '🔍 ابدأ الفحص',
    detScanning: 'جارٍ التحليل…', detPulse: 'النبض', detVoice: 'الصوت', detMicro: 'تعابير دقيقة', detTruth: 'صدق', detLie: 'كذب', detBy: 'بدأه',
    detAgain: 'فحص جديد', detCam: 'تم استخدام مؤشر الكاميرا', detBusy: 'هناك فحص جارٍ.', detNeedQ: 'اختر أو اكتب سؤالاً.', detChat: 'في كاشف الكذب:',
  });
  const lang = () => (WA() && WA().S.lang) || localStorage.getItem('wa_lang') || 'ar';
  const T = (k) => (D[lang()] && D[lang()][k]) || D.fr[k] || k;
  const pick = (o) => (o && (o[lang()] || o.fr)) || '';
  const rnd = (a) => a[Math.floor(Math.random() * a.length)];
  const api = (...a) => WA().api(...a);
  const toast = (m) => WA().toast(m);
  const errMsg = (e) => (e && e.code === 'no_coins' ? T('noCoins') : e && e.code === 'det_busy' ? T('detBusy') : e && e.code === 'det_question' ? T('detNeedQ') : WA().errText(e && e.code));

  let GIFTS = [
    { id: 'rose', emoji: '🌹', cost: 10, fr: 'Rose', ar: 'وردة' },
    { id: 'heart', emoji: '💖', cost: 20, fr: 'Cœur', ar: 'قلب' },
    { id: 'star', emoji: '⭐', cost: 30, fr: 'Étoile', ar: 'نجمة' },
    { id: 'crown', emoji: '👑', cost: 100, fr: 'Couronne', ar: 'تاج' },
    { id: 'diamond', emoji: '💎', cost: 200, fr: 'Diamant', ar: 'ماسة' },
    { id: 'rocket', emoji: '🚀', cost: 300, fr: 'Fusée', ar: 'صاروخ' },
    { id: 'fireworks', emoji: '🎆', cost: 500, fr: 'Feu d’artifice', ar: 'ألعاب نارية' },
  ];
  const MOODS = [['joy', '😄'], ['love', '🥰'], ['calm', '😌'], ['party', '🥳'], ['focus', '🧠'], ['tired', '😴'], ['sad', '😢']];
  const REACTIONS = ['❤️', '😂', '😮', '🔥', '👏', '😍'];

  const st = { tab: localStorage.getItem('watine_tab') || 'home', stats: null, lives: [], moments: [], momentsMore: false, socket: null, live: null };

  // ---------- stats ----------
  const ptsText = (n) => '🪙 ' + n + ' ' + T('pts');
  function setStats(s) { if (!s) return; st.stats = s; renderTop(); if (st.tab === 'home') renderHomeStats(); $$('.coin-balance').forEach((n) => (n.textContent = ptsText(s.coins))); if ($('#dlgPoints') && $('#dlgPoints').open) renderPoints(); }
  async function loadGifts() { try { const r = await api('GET', '/api/watine/gifts'); if (r && r.gifts && r.gifts.length) GIFTS = r.gifts; } catch {} }
  function renderPoints() {
    const s = st.stats || {};
    $('#ptBig').textContent = ptsText(s.coins == null ? '…' : s.coins);
    $('#ptSub').textContent = (s.activeMinutes || 0) + ' ' + T('activeMin') + ' · ' + (s.pointsEarned || 0) + ' ' + T('earnedTotal');
    const ul = $('#ptList'); ul.textContent = '';
    for (const [ico, k] of [['🎮', 'srcGames'], ['⏱', 'srcTime'], ['❤️', 'srcReact'], ['💬', 'srcComment']]) { const li = el('li'); li.append(el('span', 'pt-ico', ico), el('span', '', T(k))); ul.appendChild(li); }
  }
  function openPoints() { renderPoints(); $('#dlgPoints').showModal(); }
  function earnFx(m) {
    if (!m || !m.pts) return;
    const anchor = $('#liveRoom') && !$('#liveRoom').hidden ? $('#lrFx') : null;
    const f = el('span', 'earn-fx', '+' + m.pts + ' ' + T('pts') + ' · ' + T({ game: 'earnGame', time: 'earnTime', reaction: 'earnReaction', comment: 'earnComment' }[m.source] || 'pts'));
    (anchor || document.body).appendChild(f); setTimeout(() => f.remove(), 2200);
    const pill = $('#wTopCoins'); if (pill) { pill.classList.remove('bump'); void pill.offsetWidth; pill.classList.add('bump'); }
  }
  // Temps passé : battement toutes les 60 s quand l'onglet est visible et qu'il y a eu une activité récente.
  let lastAct = Date.now();
  ['pointerdown', 'keydown', 'scroll', 'touchstart'].forEach((ev) => window.addEventListener(ev, () => { lastAct = Date.now(); }, { passive: true }));
  setInterval(() => {
    const s = st.socket; if (!s || !s.connected || !(WA() && WA().S.me)) return;
    const inLive = window.Salon && window.Salon.state;
    if (document.visibilityState !== 'visible' || (!inLive && Date.now() - lastAct > 5 * 60000)) return;
    s.emit('watine:heartbeat', {}, () => {});
  }, 60000);
  function renderBanner() {
    const b = $('#liveBanner'); if (!b) return;
    const inLive = window.Salon && window.Salon.state;
    const l = st.lives[0];
    b.hidden = !l || !!inLive || st.tab === 'messages';
    if (!l) return;
    b.textContent = '';
    b.append(el('span', 'live-badge', 'LIVE'), el('span', 'lb-txt', (st.lives.length > 1 ? st.lives.length + ' · ' : '') + l.title + ' — ' + l.host.pseudo), el('span', 'lb-cta', '▶ ' + T('joinSalon')));
    b.onclick = () => { const join = () => window.Salon && window.Salon.join(l); if (window.Salon) join(); else { if (window.WatineLoadLive) window.WatineLoadLive(); document.addEventListener('watine:live-ready', join, { once: true }); } };
  }
  async function loadStats() { try { const r = await api('GET', '/api/watine/me'); setStats(r.stats); } catch {} }

  function renderTop() {
    const s = st.stats; const me = WA() && WA().S.me;
    $('#wTopCoins').textContent = ptsText(s ? s.coins : '…');
    $('#wTopLevel').textContent = '⭐ ' + (s ? s.level : '…');
    const av = $('#wTopAvatar'); av.textContent = '';
    if (me) { const a = WA().avatar(me); av.append(...a.childNodes); }
  }

  // ---------- navigation ----------
  function go(tab) {
    st.tab = tab; localStorage.setItem('watine_tab', tab);
    document.body.dataset.tab = tab;
    $$('.wnav button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    $$('.wpage').forEach((p) => (p.hidden = p.dataset.page !== tab));
    $('#main').hidden = tab !== 'messages';
    renderBanner();
    $('#wTop').hidden = tab === 'messages';
    if (tab === 'home') renderHome();
    if (tab === 'live') renderLiveList();
    if (tab === 'games') renderGames();
    if (tab === 'moments') loadMoments(true);
    window.scrollTo(0, 0);
  }

  // ---------- home ----------
  function renderHomeStats() {
    const s = st.stats; if (!s) return;
    $('#hCoins').textContent = s.coins; $('#hLevel').textContent = s.level; $('#hLives').textContent = st.lives.length;
    $('#hXpFill').style.width = Math.max(3, s.pct) + '%';
    $('#hXpText').textContent = 'XP ' + s.xp + ' / ' + s.next;
    $$('#hMoods button').forEach((b) => b.classList.toggle('active', b.dataset.mood === s.mood));
    $('#hDaily').hidden = !s.dailyAvailable;
  }
  function renderHome() {
    const me = WA().S.me; if (!me) return;
    $('#hHello').textContent = T('hello') + ', ' + me.pseudo + ' 👋';
    $('#hDate').textContent = new Date().toLocaleDateString(lang() === 'ar' ? 'ar' : 'fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
    const moods = $('#hMoods'); moods.textContent = '';
    for (const [id, e] of MOODS) {
      const b = el('button', 'mood', e); b.type = 'button'; b.dataset.mood = id;
      b.addEventListener('click', async () => {
        try { const r = await api('POST', '/api/watine/mood', { mood: id }); setStats(r.stats); if (r.bonus) { toast(T('dailyBonus')); burst('🪙', 10); } } catch (e) { toast(errMsg(e)); }
      });
      moods.appendChild(b);
    }
    renderHomeStats(); renderHomeLives(); loadLeaderboard();
  }
  function renderHomeLives() {
    const box = $('#hLiveList'); if (!box) return; box.textContent = '';
    if (!st.lives.length) { box.appendChild(el('p', 'muted small', T('noLive'))); return; }
    for (const l of st.lives) box.appendChild(liveCard(l));
    if ($('#hLives')) $('#hLives').textContent = st.lives.length;
  }
  async function loadLeaderboard() {
    try {
      const r = await api('GET', '/api/watine/leaderboard');
      const ul = $('#hBoard'); ul.textContent = '';
      r.users.slice(0, 5).forEach((u, i) => {
        const li = el('li'); li.append(el('span', 'rank', ['🥇', '🥈', '🥉', '4', '5'][i]), WA().avatar(u, 'sm'), el('span', 'grow', u.pseudo), el('span', 'pill', '⭐ ' + u.level));
        ul.appendChild(li);
      });
    } catch {}
  }

  // ---------- floating fx ----------
  function burst(emoji, n = 8, layer = document.body) {
    for (let i = 0; i < n; i++) {
      const f = el('span', 'float-fx', emoji);
      f.style.left = (10 + Math.random() * 80) + '%';
      f.style.animationDelay = (i * 0.08) + 's';
      f.style.fontSize = (22 + Math.random() * 22) + 'px';
      layer.appendChild(f);
      setTimeout(() => f.remove(), 3200);
    }
  }
  function bigGift(emoji, text, layer) {
    const g = el('div', 'gift-pop'); g.append(el('div', 'gift-emoji', emoji), el('div', 'gift-text', text));
    layer.appendChild(g); setTimeout(() => g.remove(), 2600);
    burst(emoji, 10, layer);
  }

  // ---------- Salon Direct ----------
  const ICE = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }] };
  function liveCard(l) {
    const c = el('button', 'live-card glass'); c.type = 'button';
    const top = el('div', 'live-card-top'); top.append(el('span', 'live-badge', 'LIVE'), el('span', 'pill', '👥 ' + (l.members || l.viewers + 1)));
    if (l.fines) top.appendChild(el('span', 'pill', '🚨 ' + l.fines));
    top.appendChild(el('span', 'pill', '💰 ' + (l.stake || 30)));
    c.append(top, el('strong', '', l.title), el('span', 'muted small', l.host.pseudo + (l.gifts ? ' · 🎁 ' + l.gifts : '')), el('span', 'join-cta', '▶ ' + T('joinSalon') + ' · 🎮 ' + T('playTogether')));
      c.addEventListener('click', () => { const join = () => window.Salon && window.Salon.join(l); if (window.Salon) join(); else { if (window.WatineLoadLive) window.WatineLoadLive(); document.addEventListener('watine:live-ready', join, { once: true }); } });
    return c;
  }
  function renderLiveList() {
    const box = $('#lList'); box.textContent = '';
    if (!st.lives.length) box.appendChild(el('p', 'muted', T('noLive')));
    for (const l of st.lives) box.appendChild(liveCard(l));
    renderHomeLives();
  }
  function onLiveList(list) { st.lives = list || []; renderBanner(); if (st.tab === 'live') renderLiveList(); if (st.tab === 'home') { renderHomeLives(); renderHomeStats(); } }

  const CAT_LABEL = { flowers: 'catFlowers', skins: 'catSkins', avatars: 'catAvatars', classic: 'catClassic' };
  let giftCat = 'flowers';
  // opts.recipients = [{ sid, user, host }] (direct) ; opts.to = sid par défaut. onPick(gift, toSid)
  function openGifts(onPick, opts = {}) {
    const recips = opts.recipients || [];
    let to = opts.to || (recips[0] && recips[0].sid) || null;
    const toBox = $('#giftTo'); toBox.textContent = ''; toBox.hidden = !recips.length && !opts.browse;
    if (recips.length) {
      toBox.appendChild(el('span', 'small muted', T('giftTo')));
      for (const r of recips) {
        const b = el('button', 'chip gift-to-chip' + (r.sid === to ? ' active' : '')); b.type = 'button';
        b.append(WA().avatar(r.user, 'sm'), el('span', '', (r.host ? '👑 ' : '') + (r.user.pseudo || '')));
        b.addEventListener('click', () => { to = r.sid; $$('.gift-to-chip', toBox).forEach((x) => x.classList.toggle('active', x === b)); });
        toBox.appendChild(b);
      }
    }
    if (opts.browse) toBox.appendChild(el('span', 'small gift-browse', '👀 ' + T('noViewersGift')));
    const cats = [...new Set(GIFTS.map((g) => g.cat || 'classic'))];
    if (!cats.includes(giftCat)) giftCat = cats[0];
    const tabs = $('#giftTabs'); tabs.textContent = '';
    const draw = () => {
      $$('.gift-tab', tabs).forEach((x) => x.classList.toggle('active', x.dataset.cat === giftCat));
      const g = $('#giftGrid'); g.textContent = '';
      const note = giftCat === 'skins' ? T('skinNote') : giftCat === 'avatars' ? T('frameNote') : '';
      $('#giftNote').textContent = note; $('#giftNote').hidden = !note;
      for (const x of GIFTS.filter((y) => (y.cat || 'classic') === giftCat)) {
        const b = el('button', 'gift-item gift-' + (x.cat || 'classic') + (x.skin ? ' skin-' + x.skin : '') + (x.frame ? ' frame-' + x.frame : '')); b.type = 'button';
        const poor = st.stats && st.stats.coins < x.cost; if (poor) b.classList.add('poor');
        b.append(el('span', 'gift-e', x.emoji), el('span', 'small', pick(x)), el('span', 'pill', '🪙 ' + x.cost));
        b.addEventListener('click', () => { if (opts.browse) { toBox.classList.remove('shake'); void toBox.offsetWidth; toBox.classList.add('shake'); return; } if (poor) return toast(T('noCoins')); $('#dlgGifts').close(); onPick(x, to); });
        g.appendChild(b);
      }
    };
    for (const c of cats) { const b = el('button', 'gift-tab', T(CAT_LABEL[c] || c)); b.type = 'button'; b.dataset.cat = c; b.addEventListener('click', () => { giftCat = c; draw(); }); tabs.appendChild(b); }
    draw();
    $('#giftEarn').textContent = 'ⓘ ' + T('earnInfo');
    $$('.coin-balance').forEach((n) => (n.textContent = ptsText(st.stats ? st.stats.coins : '…')));
    $('#dlgGifts').showModal();
  }

  function bindSocket(s) {
    st.socket = s;
    s.on('connect', () => s.emit('live:list', {}, (r) => onLiveList(r && r.lives)));
    s.on('live:list', onLiveList);
    if (window.Salon) window.Salon.bind(s);
    s.on('watine:stats', setStats);
    s.on('watine:earn', earnFx);
    s.on('watine:gift-received', (g) => { toast(T('giftReceived') + ' ' + g.emoji + ' (+' + g.coins + ' 🪙) — ' + g.from.pseudo); });
    s.on('moment:new', (m) => { if (!st.moments.some((x) => x.id === m.id)) { st.moments.unshift(m); if (st.tab === 'moments') renderMoments(); } });
    s.on('moment:deleted', ({ id }) => { st.moments = st.moments.filter((x) => x.id !== id); if (st.tab === 'moments') renderMoments(); });
    s.on('moment:likes', ({ id, likes }) => { const m = st.moments.find((x) => x.id === id); if (m) { m.likes = likes; const n = $('#mo' + id + ' .likes'); if (n) n.textContent = likes; } });
    s.on('moment:gift', ({ id, emoji, cost }) => { const m = st.moments.find((x) => x.id === id); if (m) { m.gifts++; m.giftCoins += cost; const n = $('#mo' + id + ' .gifts'); if (n) n.textContent = m.gifts; const c = $('#mo' + id); if (c) burst(emoji, 6, c); } });
    s.on('moment:comment', ({ id }) => { const m = st.moments.find((x) => x.id === id); if (m) { m.comments++; const n = $('#mo' + id + ' .ccount'); if (n) n.textContent = m.comments; } });
  }

  // ---------- Moments ----------
  const pending = { media: null, kind: 'text', meta: null };
  async function loadMoments(reset) {
    try {
      const before = !reset && st.moments.length ? '&before=' + st.moments[st.moments.length - 1].id : '';
      const r = await api('GET', '/api/moments?limit=15' + before);
      st.moments = reset ? r.moments : st.moments.concat(r.moments); st.momentsMore = r.hasMore; renderMoments();
    } catch (e) { toast(errMsg(e)); }
  }
  function scoreCard(m) {
    const c = el('div', 'score-card ' + m.kind);
    c.append(el('div', 'score-ico', m.kind === 'lie' ? '🕵️' : '🎮'), el('div', 'score-title', m.meta.title || (m.kind === 'lie' ? T('detector') : 'Watine')));
    if (m.meta.score !== undefined) c.appendChild(el('div', 'score-val', m.meta.score + (m.meta.max ? ' / ' + m.meta.max : m.kind === 'lie' ? ' %' : '')));
    if (m.meta.verdict) c.appendChild(el('div', 'score-verdict', m.meta.verdict));
    if (m.meta.alerts !== undefined) c.appendChild(el('div', 'small', '🚨 ' + m.meta.alerts));
    return c;
  }
  function momentNode(m) {
    const me = WA().S.me;
    const card = el('article', 'moment glass'); card.id = 'mo' + m.id;
    const head = el('div', 'mo-head');
    head.append(WA().avatar(m.user, 'sm'), el('strong', 'grow', m.user.pseudo), el('span', 'muted small', new Date(m.createdAt).toLocaleString(lang() === 'ar' ? 'ar' : 'fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })));
    if (me && (m.user.id === me.id || me.role === 'admin')) {
      const d = el('button', 'icon-btn small', '🗑'); d.type = 'button'; d.title = T('del');
      d.addEventListener('click', async () => { if (!confirm(T('del') + ' ?')) return; try { await api('DELETE', '/api/moments/' + m.id); } catch (e) { toast(errMsg(e)); } });
      head.appendChild(d);
    }
    card.appendChild(head);
    if (m.kind === 'ai') card.appendChild(el('div', 'ai-tag', '✨ Watine IA'));
    if (m.body) card.appendChild(el('p', 'mo-body' + (m.kind === 'ai' ? ' quote' : ''), m.body));
    if (m.kind === 'lie' || m.kind === 'game') card.appendChild(scoreCard(m));
    if (m.media) {
      const mime = m.media.mime || '';
      let n;
      if (mime.startsWith('video/')) { n = el('video', 'mo-media'); n.controls = true; n.playsInline = true; n.preload = 'metadata'; }
      else if (mime.startsWith('audio/')) { n = el('audio', 'mo-audio'); n.controls = true; n.preload = 'metadata'; }
      else { n = el('img', 'mo-media'); n.loading = 'lazy'; n.alt = ''; }
      n.src = m.media.url; card.appendChild(n);
    }
    const bar = el('div', 'mo-actions');
    const like = el('button', 'mo-btn' + (m.liked ? ' on' : '')); like.type = 'button'; like.append(el('span', '', '❤️'), el('span', 'likes', String(m.likes)));
    like.addEventListener('click', async () => { try { const r = await api('POST', '/api/moments/' + m.id + '/like'); m.liked = r.liked; m.likes = r.likes; like.classList.toggle('on', r.liked); like.lastChild.textContent = r.likes; if (r.liked) burst('❤️', 4, card); } catch (e) { toast(errMsg(e)); } });
    const com = el('button', 'mo-btn'); com.type = 'button'; com.append(el('span', '', '💬'), el('span', 'ccount', String(m.comments)));
    const gift = el('button', 'mo-btn'); gift.type = 'button'; gift.append(el('span', '', '🎁'), el('span', 'gifts', String(m.gifts)));
    gift.hidden = me && m.user.id === me.id;
    gift.addEventListener('click', () => openGifts(async (x) => { try { const r = await api('POST', '/api/moments/' + m.id + '/gift', { gift: x.id }); setStats(r.stats); } catch (e) { toast(errMsg(e)); } }));
    bar.append(like, com, gift);
    card.appendChild(bar);
    const cbox = el('div', 'mo-comments'); cbox.hidden = true; card.appendChild(cbox);
    com.addEventListener('click', async () => {
      cbox.hidden = !cbox.hidden; if (cbox.hidden) return;
      cbox.textContent = '';
      const list = el('div', 'clist'); cbox.appendChild(list);
      try { const r = await api('GET', '/api/moments/' + m.id + '/comments'); r.comments.forEach((c) => list.appendChild(commentNode(c))); } catch {}
      const f = el('form', 'cform'); const inp = el('input'); inp.placeholder = T('comment'); inp.maxLength = 300; const b = el('button', 'btn primary small-btn', '➤'); f.append(inp, b);
      f.addEventListener('submit', async (e) => { e.preventDefault(); const body = inp.value.trim(); if (!body) return; try { const r = await api('POST', '/api/moments/' + m.id + '/comments', { body }); list.appendChild(commentNode(r.comment)); inp.value = ''; } catch (er) { toast(errMsg(er)); } });
      cbox.appendChild(f);
    });
    return card;
  }
  function commentNode(c) { const d = el('div', 'cmt'); d.append(el('strong', '', c.user.pseudo + ' '), el('span', '', c.body)); return d; }
  function renderMoments() {
    const box = $('#mFeed'); box.textContent = '';
    if (!st.moments.length) box.appendChild(el('p', 'muted center', T('noMoments')));
    st.moments.forEach((m) => box.appendChild(momentNode(m)));
    if (st.momentsMore) { const b = el('button', 'btn ghost', T('more')); b.type = 'button'; b.addEventListener('click', () => loadMoments(false)); box.appendChild(b); }
  }
  function setPending(kind, label, media) {
    pending.kind = kind; pending.media = media || null;
    const p = $('#mPending'); p.hidden = !label; p.textContent = label || '';
  }
  async function pickFile(accept, kind) {
    const inp = $('#mFile'); inp.accept = accept; inp.value = '';
    inp.onchange = async () => {
      const f = inp.files[0]; if (!f) return;
      try {
        setPending(kind, '⏳ …');
        let r;
        if (kind === 'photo') { const blob = await WA().compressImage(f); r = await api('POST', '/api/media', blob, true); }
        else { if (f.size > 8 * 1024 * 1024) throw { code: 'too_large' }; r = await api('POST', '/api/media/av', f, true); }
        setPending(kind, (kind === 'photo' ? '📷 ' : '🎥 ') + f.name, r.id);
      } catch (e) { setPending('text', ''); toast(errMsg(e)); }
    };
    inp.click();
  }
  let rec = null;
  async function recordVoice() {
    const b = $('#mVoice');
    if (rec) { rec.stop(); return; }
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks = []; rec = new MediaRecorder(s);
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onstop = async () => {
        s.getTracks().forEach((t) => t.stop()); clearTimeout(rec.timer); rec = null; b.textContent = '🎙️ ' + T('voice'); b.classList.remove('rec');
        const blob = new Blob(chunks, { type: (chunks[0] && chunks[0].type) || 'audio/webm' });
        try { setPending('voice', '⏳ …'); const r = await api('POST', '/api/media/av', blob, true); setPending('voice', '🎙️ ' + Math.round(blob.size / 1024) + ' Ko', r.id); } catch (e) { setPending('text', ''); toast(errMsg(e)); }
      };
      rec.start(); rec.timer = setTimeout(() => rec && rec.stop(), 60000);
      b.textContent = '⏹ ' + T('stop'); b.classList.add('rec');
    } catch (e) { toast(T('camErr') + (e.message || e)); }
  }
  async function publish() {
    const body = $('#mText').value.trim();
    try {
      const r = await api('POST', '/api/moments', { kind: pending.kind, body, mediaId: pending.media, meta: pending.meta || undefined });
      $('#mText').value = ''; setPending('text', ''); pending.meta = null;
      if (!st.moments.some((x) => x.id === r.moment.id)) st.moments.unshift(r.moment);
      renderMoments(); burst('✨', 8); loadStats();
    } catch (e) { toast(errMsg(e)); }
  }
  async function shareScore(kind, meta, body) {
    try { await api('POST', '/api/moments', { kind, body: body || '', meta }); toast(T('shared')); loadStats(); } catch (e) { toast(errMsg(e)); }
  }

  // ---------- Watine IA (assistant intégré) ----------
  const QUOTES = {
    fr: ['Chaque matin est une nouvelle page : écris-y quelque chose de beau. 🌅', 'Le sourire est la plus courte distance entre deux cœurs. 😊', 'Petit à petit, l’oiseau fait son nid. 🐦', 'Ta lumière compte, même les jours nuageux. ✨', 'Les vrais amis rendent les moments ordinaires extraordinaires. 💜', 'Respire, souris, avance. 🌸', 'Le bonheur se multiplie quand on le partage. 🎁'],
    ar: ['كل صباح صفحة جديدة، فاكتب فيها شيئًا جميلًا. 🌅', 'الابتسامة أقصر طريق بين قلبين. 😊', 'نورك مهم حتى في الأيام الغائمة. ✨', 'الأصدقاء الحقيقيون يجعلون اللحظات العادية استثنائية. 💜', 'تنفّس، ابتسم، وتقدّم. 🌸', 'السعادة تتضاعف عندما نتقاسمها. 🎁'],
  };
  const JOKES = {
    fr: ['Pourquoi les plongeurs plongent-ils en arrière ? Parce que sinon ils tombent dans le bateau ! 😂', 'Que dit un escargot sur le dos d’une tortue ? « Wouhou, ça va vite ! » 🐌', 'Quel est le comble pour un électricien ? Ne pas être au courant. ⚡', 'Pourquoi le livre de maths est triste ? Il a trop de problèmes. 📘'],
    ar: ['لماذا يحمل الطالب سلّمًا إلى المدرسة؟ لأنه يريد الذهاب إلى المرحلة الثانوية! 😂', 'قال الهاتف للشاحن: بدونك أنا بطارية فارغة! 🔋', 'لماذا كتاب الرياضيات حزين؟ لأن فيه مسائل كثيرة! 📘'],
  };
  function iaReply(text) {
    const s = text.toLowerCase(); const L = lang();
    if (/blague|نكت|joke|rire|ضحك/.test(s)) return rnd(JOKES[L]);
    if (/citation|حكم|quote|motiv|inspir|أمل/.test(s)) return rnd(QUOTES[L]);
    if (/défi|defi|تحد|dare|action/.test(s)) return (L === 'ar' ? 'تحدي: ' : 'Défi : ') + pick(rnd(DARES));
    if (/jeu|jouer|لعب|game/.test(s)) { setTimeout(() => go('games'), 900); return L === 'ar' ? 'هيا نلعب! 🎮 أفتح لك قسم الألعاب…' : 'Allons jouer ! 🎮 J’ouvre les Jeux…'; }
    if (/menson|كذب|detect/.test(s)) return L === 'ar' ? 'جرّب كاشف الكذب 🕵️ من الإجراءات السريعة أو فعّله داخل بثك المباشر!' : 'Essaie le Détecteur de mensonge 🕵️ depuis les Actions rapides, ou active-le pendant ton direct !';
    if (/direct|live|بث/.test(s)) return L === 'ar' ? 'اضغط على «مباشر» في الأسفل لبدء بث وتلقي الهدايا 🎁' : 'Touche « Direct » en bas pour lancer un live et recevoir des cadeaux 🎁';
    if (/triste|حزين|mal|fatigu|تعب/.test(s)) return L === 'ar' ? 'أنا معك 💜 خذ نفسًا عميقًا، واشرب ماء، وشارك لحظة جميلة مع أصدقائك.' : 'Je suis là 💜 Respire profondément, bois un peu d’eau, et partage un joli moment avec tes amis.';
    if (/conseil|نصيح|idée|idee/.test(s)) return rnd(L === 'ar' ? ['أرسل رسالة لطيفة لصديق لم تكلمه منذ مدة 💌', 'التقط صورة لشيء جميل حولك وشاركها في اللحظات 📸', 'العب «صح أم كذب» مع أصدقائك الليلة 🕵️'] : ['Envoie un message gentil à un ami perdu de vue 💌', 'Photographie un détail joli autour de toi et partage-le dans Moments 📸', 'Organise un « Vérité ou Mensonge » ce soir avec tes amis 🕵️']);
    if (/salut|bonjour|slt|hello|سلام|مرحب|أهلا/.test(s)) return L === 'ar' ? 'أهلاً وسهلاً! 🌙 كيف حالك اليوم؟' : 'Salut ! 🌙 Comment se passe ta journée ?';
    return rnd(L === 'ar' ? ['جميل! 😊 هل تريد نكتة، حكمة أو تحديًا؟', 'فهمتك 🌙 جرّب أن تكتب: نكتة، حكمة، تحدي، لعبة أو نصيحة.'] : ['Sympa ! 😊 Tu veux une blague, une citation ou un défi ?', 'Je t’écoute 🌙 Essaie : blague, citation, défi, jeu ou conseil.']);
  }
  function openIA() {
    const box = $('#iaLog'); if (!box.children.length) iaSay(T('iaHello'), 'bot');
    $('#iaInput').placeholder = T('iaPh'); $('#dlgIA').showModal();
  }
  function iaSay(text, who) { const b = el('div', 'ia-msg ' + who, text); $('#iaLog').appendChild(b); $('#iaLog').scrollTop = 1e9; }

  // ---------- Jeux ----------
  const DARES = [
    { fr: 'Imite ton animal préféré pendant 10 secondes 🐒', ar: 'قلّد حيوانك المفضل لمدة 10 ثوانٍ 🐒' },
    { fr: 'Envoie un compliment sincère à quelqu’un dans Messages 💌', ar: 'أرسل مجاملة صادقة لشخص في الرسائل 💌' },
    { fr: 'Chante le refrain de ta chanson préférée 🎤', ar: 'غنِّ مقطع أغنيتك المفضلة 🎤' },
    { fr: 'Fais ta plus belle grimace en direct 🤪', ar: 'اصنع أطرف وجه أمام الكاميرا 🤪' },
    { fr: 'Parle avec un accent différent pendant 1 minute 🗣️', ar: 'تكلم بلهجة مختلفة لمدة دقيقة 🗣️' },
    { fr: 'Raconte ta blague préférée 😂', ar: 'احكِ نكتتك المفضلة 😂' },
    { fr: 'Danse 15 secondes sans musique 💃', ar: 'ارقص 15 ثانية بدون موسيقى 💃' },
    { fr: 'Publie un Moment avec ton emoji du jour ✨', ar: 'انشر لحظة بالإيموجي الخاص بيومك ✨' },
  ];
  const TRUTHS = [
    { fr: 'Quel est ton plus grand rêve ? 🌙', ar: 'ما هو أكبر حلم لديك؟ 🌙' },
    { fr: 'Quelle est la chose la plus drôle qui t’est arrivée ? 😂', ar: 'ما أطرف شيء حدث لك؟ 😂' },
    { fr: 'Qui est la personne qui te fait le plus rire ? 😄', ar: 'من الشخص الذي يضحكك أكثر؟ 😄' },
    { fr: 'Quel est ton petit secret culinaire ? 🍲', ar: 'ما هي أكلتك السرية المفضلة؟ 🍲' },
    { fr: 'Quelle habitude voudrais-tu changer ? 🔁', ar: 'ما العادة التي تريد تغييرها؟ 🔁' },
    { fr: 'Ton meilleur souvenir d’enfance ? 🧸', ar: 'أجمل ذكرى من طفولتك؟ 🧸' },
    { fr: 'Si tu pouvais voyager demain, où irais-tu ? ✈️', ar: 'لو استطعت السفر غدًا، إلى أين؟ ✈️' },
  ];
  const TOL = [
    { s: [{ fr: 'Le miel ne se périme presque jamais 🍯', ar: 'العسل لا يفسد تقريبًا أبدًا 🍯' }, { fr: 'Les pieuvres ont trois cœurs 🐙', ar: 'للأخطبوط ثلاثة قلوب 🐙' }, { fr: 'Le soleil tourne autour de la Terre ☀️', ar: 'الشمس تدور حول الأرض ☀️' }], lie: 2 },
    { s: [{ fr: 'Le lac Tchad est partagé entre 4 pays 🌊', ar: 'بحيرة تشاد مشتركة بين 4 دول 🌊' }, { fr: 'Les chameaux stockent de l’eau dans leur bosse 🐫', ar: 'الجمال تخزن الماء في سنامها 🐫' }, { fr: 'N’Djamena est la capitale du Tchad 🇹🇩', ar: 'إنجامينا هي عاصمة تشاد 🇹🇩' }], lie: 1 },
    { s: [{ fr: 'Les bananes sont des baies 🍌', ar: 'الموز من التوتيات 🍌' }, { fr: 'Les fraises sont des baies 🍓', ar: 'الفراولة من التوتيات 🍓' }, { fr: 'Les avocats sont des fruits 🥑', ar: 'الأفوكادو فاكهة 🥑' }], lie: 1 },
    { s: [{ fr: 'Un humain cligne des yeux ~15 fois par minute 👁️', ar: 'يرمش الإنسان ~15 مرة في الدقيقة 👁️' }, { fr: 'Le cœur bat environ 100 000 fois par jour ❤️', ar: 'ينبض القلب حوالي 100000 مرة يوميًا ❤️' }, { fr: 'On n’utilise que 10 % de son cerveau 🧠', ar: 'نستخدم 10٪ فقط من دماغنا 🧠' }], lie: 2 },
    { s: [{ fr: 'La Grande Muraille est visible à l’œil nu depuis la Lune 🌕', ar: 'سور الصين يُرى بالعين من القمر 🌕' }, { fr: 'Les abeilles dansent pour communiquer 🐝', ar: 'النحل يرقص ليتواصل 🐝' }, { fr: 'Le Sahara est le plus grand désert chaud 🏜️', ar: 'الصحراء الكبرى أكبر صحراء حارة 🏜️' }], lie: 0 },
    { s: [{ fr: 'Les flamants sont roses grâce à leur nourriture 🦩', ar: 'طيور النحام وردية بسبب غذائها 🦩' }, { fr: 'Les poissons rouges ont 3 secondes de mémoire 🐟', ar: 'ذاكرة السمكة الذهبية 3 ثوانٍ فقط 🐟' }, { fr: 'Les koalas dorment jusqu’à 20 h par jour 🐨', ar: 'الكوالا تنام حتى 20 ساعة يوميًا 🐨' }], lie: 1 },
  ];
  const QUIZ = [
    { q: { fr: 'Capitale du Tchad ?', ar: 'عاصمة تشاد؟' }, a: [{ fr: 'N’Djamena', ar: 'إنجامينا' }, { fr: 'Abéché', ar: 'أبشة' }, { fr: 'Moundou', ar: 'موندو' }, { fr: 'Sarh', ar: 'سار' }], c: 0 },
    { q: { fr: '🍕 + 🇮🇹 = ?', ar: '🍕 + 🇮🇹 = ؟' }, a: [{ fr: 'Italie', ar: 'إيطاليا' }, { fr: 'Japon', ar: 'اليابان' }, { fr: 'Brésil', ar: 'البرازيل' }, { fr: 'Inde', ar: 'الهند' }], c: 0 },
    { q: { fr: 'Combien de jours dans une année bissextile ?', ar: 'كم يومًا في السنة الكبيسة؟' }, a: [{ fr: '365', ar: '365' }, { fr: '366', ar: '366' }, { fr: '364', ar: '364' }, { fr: '360', ar: '360' }], c: 1 },
    { q: { fr: 'Plus grand océan du monde ?', ar: 'أكبر محيط في العالم؟' }, a: [{ fr: 'Atlantique', ar: 'الأطلسي' }, { fr: 'Indien', ar: 'الهندي' }, { fr: 'Pacifique', ar: 'الهادئ' }, { fr: 'Arctique', ar: 'المتجمد الشمالي' }], c: 2 },
    { q: { fr: 'Quelle planète est la « planète rouge » ?', ar: 'أي كوكب هو «الكوكب الأحمر»؟' }, a: [{ fr: 'Vénus', ar: 'الزهرة' }, { fr: 'Mars', ar: 'المريخ' }, { fr: 'Jupiter', ar: 'المشتري' }, { fr: 'Saturne', ar: 'زحل' }], c: 1 },
    { q: { fr: '🐝 produit… ?', ar: '🐝 تنتج… ؟' }, a: [{ fr: 'Du lait', ar: 'الحليب' }, { fr: 'Du miel', ar: 'العسل' }, { fr: 'De la soie', ar: 'الحرير' }, { fr: 'Du sucre', ar: 'السكر' }], c: 1 },
    { q: { fr: 'Combien de côtés a un hexagone ?', ar: 'كم ضلعًا للشكل السداسي؟' }, a: [{ fr: '5', ar: '5' }, { fr: '6', ar: '6' }, { fr: '7', ar: '7' }, { fr: '8', ar: '8' }], c: 1 },
    { q: { fr: 'Le plus long fleuve d’Afrique ?', ar: 'أطول نهر في أفريقيا؟' }, a: [{ fr: 'Congo', ar: 'الكونغو' }, { fr: 'Niger', ar: 'النيجر' }, { fr: 'Nil', ar: 'النيل' }, { fr: 'Chari', ar: 'شاري' }], c: 2 },
    { q: { fr: '⚽ La Coupe du monde a lieu tous les… ?', ar: '⚽ كأس العالم يقام كل… ؟' }, a: [{ fr: '2 ans', ar: 'سنتين' }, { fr: '3 ans', ar: '3 سنوات' }, { fr: '4 ans', ar: '4 سنوات' }, { fr: '5 ans', ar: '5 سنوات' }], c: 2 },
    { q: { fr: 'Quelle langue a le plus de locuteurs natifs ?', ar: 'أي لغة لديها أكبر عدد من المتحدثين الأصليين؟' }, a: [{ fr: 'Anglais', ar: 'الإنجليزية' }, { fr: 'Mandarin', ar: 'الصينية' }, { fr: 'Espagnol', ar: 'الإسبانية' }, { fr: 'Arabe', ar: 'العربية' }], c: 1 },
    { q: { fr: 'H₂O, c’est… ?', ar: 'H₂O هو… ؟' }, a: [{ fr: 'Du sel', ar: 'ملح' }, { fr: 'De l’eau', ar: 'ماء' }, { fr: 'De l’air', ar: 'هواء' }, { fr: 'Du sucre', ar: 'سكر' }], c: 1 },
    { q: { fr: '🌙 Le croissant de lune apparaît la…', ar: '🌙 يظهر الهلال في…' }, a: [{ fr: 'Nuit', ar: 'الليل' }, { fr: 'Jamais', ar: 'أبدًا' }, { fr: 'Uniquement en hiver', ar: 'الشتاء فقط' }, { fr: 'Uniquement à midi', ar: 'الظهر فقط' }], c: 0 },
  ];
  const WHEEL_LABELS = [
    { fr: '+10 🪙', ar: '+10 🪙' }, { fr: '+25 🪙', ar: '+25 🪙' }, { fr: 'Défi 🎯', ar: 'تحدي 🎯' }, { fr: '+50 🪙', ar: '+50 🪙' },
    { fr: 'Compliment 💜', ar: 'مجاملة 💜' }, { fr: '+100 🪙', ar: '+100 🪙' }, { fr: '+40 XP', ar: '+40 XP' }, { fr: '+200 🪙', ar: '+200 🪙' },
  ];
  const COMPLIMENTS = { fr: ['Ton énergie illumine la journée de tout le monde ✨', 'Tu as un sourire contagieux 😊', 'Ta gentillesse fait la différence 💜'], ar: ['طاقتك تنير يوم الجميع ✨', 'ابتسامتك معدية 😊', 'لطفك يصنع الفرق 💜'] };
  const GAMES = [
    { id: 'tol', ico: '🕵️', fr: 'Vérité ou Mensonge', ar: 'صح أم كذب', d: { fr: 'Trouve le mensonge parmi 3 affirmations', ar: 'اكتشف الكذبة بين 3 جمل' } },
    { id: 'tod', ico: '🍾', fr: 'Action ou Vérité', ar: 'صراحة أم جرأة', d: { fr: 'Fais tourner la bouteille !', ar: 'أدر الزجاجة!' } },
    { id: 'quiz', ico: '⚡', fr: 'Quiz Rapide IA', ar: 'مسابقة سريعة', d: { fr: '8 questions, 12 s chacune', ar: '8 أسئلة، 12 ثانية لكل سؤال' } },
    { id: 'wheel', ico: '🎡', fr: 'Roue des Cadeaux', ar: 'عجلة الهدايا', d: { fr: 'Pièces, défis et compliments', ar: 'عملات وتحديات ومجاملات' } },
    { id: 'rps', ico: '✊', fr: 'Pierre-Feuille-Ciseaux', ar: 'حجر ورقة مقص', d: { fr: 'Affronte Watine IA (5 manches)', ar: 'واجه واتين IA (5 جولات)' } },
  ];
  function renderGames() {
    const g = $('#gGrid'); g.textContent = '';
    for (const x of GAMES) {
      const b = el('button', 'game-card glass'); b.type = 'button';
      b.append(el('span', 'game-ico', x.ico), el('strong', '', pick(x)), el('span', 'muted small', pick(x.d)), el('span', 'btn primary play', T('play')));
      b.addEventListener('click', () => openGame(x));
      g.appendChild(b);
    }
  }
  async function claim(game, score) {
    try { const r = await api('POST', '/api/watine/reward', { game, score }); setStats(r.stats); if (r.reward.coins) { toast(T('won') + ' +' + r.reward.coins + ' 🪙 +' + r.reward.xp + ' XP'); burst('🪙', 6); } return r.reward; } catch (e) { toast(errMsg(e)); return null; }
  }
  function gameShell(x) {
    $('#gameTitle').textContent = x.ico + ' ' + pick(x);
    const body = $('#gameBody'); body.textContent = '';
    if (!$('#dlgGame').open) $('#dlgGame').showModal();
    return body;
  }
  function shareBtn(kind, meta, text) { const b = el('button', 'btn ghost', '✨ ' + T('share')); b.type = 'button'; b.addEventListener('click', () => { b.disabled = true; shareScore(kind, meta, text); }); return b; }
  function openGame(x) { ({ tol: gTol, tod: gTod, quiz: gQuiz, wheel: gWheel, rps: gRps })[x.id](x); }

  function gTol(x, round = 0, score = 0, order = null) {
    order = order || [...TOL].sort(() => Math.random() - 0.5).slice(0, 4);
    const body = gameShell(x);
    if (round >= order.length) {
      body.append(el('div', 'big-score', score + ' / ' + order.length), el('p', 'center', score >= 3 ? '🏆 Détective hors pair !' : '🕵️ Continue à t’entraîner !'));
      claim('tol', score * 7);
      const row = el('div', 'row center'); const again = el('button', 'btn primary', '↻'); again.type = 'button'; again.addEventListener('click', () => gTol(x));
      row.append(again, shareBtn('game', { game: 'tol', title: pick(x), score, max: order.length })); body.appendChild(row); return;
    }
    const it = order[round];
    body.append(el('p', 'muted center', (lang() === 'ar' ? 'أي جملة كاذبة؟ ' : 'Quelle affirmation est un mensonge ? ') + (round + 1) + '/' + order.length));
    it.s.forEach((s, i) => {
      const b = el('button', 'choice', pick(s)); b.type = 'button';
      b.addEventListener('click', () => {
        const ok = i === it.lie; $$('.choice', body).forEach((c, j) => { c.disabled = true; c.classList.add(j === it.lie ? 'good' : 'dim'); });
        if (!ok) b.classList.add('bad'); else burst('✅', 4);
        setTimeout(() => gTol(x, round + 1, score + (ok ? 1 : 0), order), 1100);
      });
      body.appendChild(b);
    });
    const tip = el('p', 'small muted center', lang() === 'ar' ? '💡 وضع الحفلة: كل لاعب يقول حقيقتين وكذبة أمام كاشف الكذب!' : '💡 Mode soirée : chacun dit 2 vérités + 1 mensonge devant le Détecteur !');
    body.appendChild(tip);
  }
  function gTod(x) {
    const body = gameShell(x);
    const bottle = el('div', 'bottle', '🍾'); body.appendChild(bottle);
    const out = el('div', 'tod-out'); body.appendChild(out);
    const row = el('div', 'row center');
    const mk = (label, list, kind) => { const b = el('button', 'btn ' + (kind === 'd' ? 'primary' : 'ghost'), label); b.type = 'button';
      b.addEventListener('click', () => {
        bottle.style.transform = 'rotate(' + (720 + Math.random() * 720) + 'deg)';
        out.textContent = '';
        setTimeout(() => {
          out.textContent = pick(rnd(list));
          const done = el('button', 'btn primary', '✓ ' + (lang() === 'ar' ? 'تم!' : 'Fait !')); done.type = 'button';
          done.addEventListener('click', () => { done.disabled = true; claim('tod', 10); });
          out.appendChild(el('br')); out.appendChild(done);
        }, 900);
        setTimeout(() => (bottle.style.transform = ''), 1000);
      }); return b; };
    row.append(mk(lang() === 'ar' ? 'صراحة' : 'Vérité', TRUTHS, 't'), mk(lang() === 'ar' ? 'جرأة' : 'Action', DARES, 'd'));
    body.appendChild(row);
  }
  function gQuiz(x) {
    const qs = [...QUIZ].sort(() => Math.random() - 0.5).slice(0, 8); let i = 0, score = 0, timer = null;
    const step = () => {
      clearInterval(timer);
      const body = gameShell(x);
      if (!$('#dlgGame').open) return;
      if (i >= qs.length) {
        body.append(el('div', 'big-score', score + ' / ' + qs.length));
        claim('quiz', score * 5);
        const row = el('div', 'row center'); const again = el('button', 'btn primary', '↻'); again.type = 'button'; again.addEventListener('click', () => gQuiz(x));
        row.append(again, shareBtn('game', { game: 'quiz', title: pick(x), score, max: qs.length })); body.appendChild(row); return;
      }
      const q = qs[i]; let left = 12;
      const bar = el('div', 'timer'); const fill = el('div'); bar.appendChild(fill);
      body.append(el('p', 'muted center', (i + 1) + '/' + qs.length + ' · ⭐ ' + score), bar, el('h3', 'center', pick(q.q)));
      const answer = (k, b) => { clearInterval(timer); $$('.choice', body).forEach((c, j) => { c.disabled = true; c.classList.add(j === q.c ? 'good' : 'dim'); }); if (k === q.c) { score++; burst('⭐', 3); } else if (b) b.classList.add('bad'); i++; setTimeout(step, 900); };
      q.a.forEach((a, k) => { const b = el('button', 'choice', pick(a)); b.type = 'button'; b.addEventListener('click', () => answer(k, b)); body.appendChild(b); });
      fill.style.width = '100%';
      timer = setInterval(() => { left -= 0.1; fill.style.width = Math.max(0, (left / 12) * 100) + '%'; if (left <= 0) answer(-1); if (!$('#dlgGame').open) clearInterval(timer); }, 100);
    };
    step();
  }
  function drawWheel(c, rot) {
    const ctx = c.getContext('2d'); const n = WHEEL_LABELS.length; const r = c.width / 2;
    ctx.clearRect(0, 0, c.width, c.height); ctx.save(); ctx.translate(r, r); ctx.rotate(rot);
    const cols = ['#f9a8d4', '#c4b5fd', '#fbcfe8', '#a78bfa', '#f472b6', '#ddd6fe', '#e879f9', '#8b5cf6'];
    for (let i = 0; i < n; i++) {
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, r - 4, (i * 2 * Math.PI) / n, ((i + 1) * 2 * Math.PI) / n); ctx.fillStyle = cols[i]; ctx.fill();
      ctx.save(); ctx.rotate(((i + 0.5) * 2 * Math.PI) / n); ctx.fillStyle = '#3b0764'; ctx.font = 'bold ' + Math.round(r / 9) + 'px system-ui'; ctx.textAlign = 'right'; ctx.fillText(pick(WHEEL_LABELS[i]), r - 14, 6); ctx.restore();
    }
    ctx.restore();
  }
  function gWheel(x) {
    const body = gameShell(x);
    const wrap = el('div', 'wheel-wrap'); const c = el('canvas'); c.width = 300; c.height = 300; const ptr = el('div', 'wheel-ptr', '▼'); wrap.append(ptr, c); body.appendChild(wrap);
    let rot = 0; drawWheel(c, rot);
    const info = el('p', 'center muted', st.stats && st.stats.wheelCost ? T('wheelCost') : T('wheelFree')); body.appendChild(info);
    const out = el('div', 'tod-out'); body.appendChild(out);
    const b = el('button', 'btn primary wide', '🎡 ' + T('spin')); b.type = 'button'; body.appendChild(b);
    b.addEventListener('click', async () => {
      b.disabled = true; out.textContent = '';
      try {
        const r = await api('POST', '/api/watine/wheel');
        const n = WHEEL_LABELS.length; const seg = (2 * Math.PI) / n;
        const target = -Math.PI / 2 - (r.spin.index + 0.5) * seg; const start = rot; const end = target - 6 * 2 * Math.PI - (((start - target) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) + 0;
        const t0 = performance.now(); const dur = 3200;
        const anim = (t) => { const p = Math.min(1, (t - t0) / dur); const e = 1 - Math.pow(1 - p, 3); rot = start + (end - start) * e; drawWheel(c, rot); if (p < 1) requestAnimationFrame(anim); else done(); };
        const done = () => {
          setStats(r.stats); b.disabled = false; info.textContent = T('wheelCost');
          let msg = pick(WHEEL_LABELS[r.spin.index]);
          if (r.spin.id === 'dare') msg += ' — ' + pick(rnd(DARES));
          if (r.spin.id === 'compliment') msg += ' — ' + rnd(COMPLIMENTS[lang()]);
          out.textContent = '🎉 ' + msg; burst(r.spin.coins ? '🪙' : '✨', 10);
        };
        requestAnimationFrame(anim);
      } catch (e) { b.disabled = false; toast(errMsg(e)); }
    });
  }
  function gRps(x) {
    const body = gameShell(x); const M = ['✊', '✋', '✌️']; const hist = []; let me = 0, ai = 0, round = 0, streak = Number(localStorage.getItem('watine_rps_streak') || 0);
    const score = el('div', 'big-score', '0 : 0'); const arena = el('div', 'rps-arena', '❔ vs ❔'); const msg = el('p', 'center muted', (lang() === 'ar' ? 'سلسلة الانتصارات: ' : 'Série de victoires : ') + streak);
    body.append(score, arena, msg);
    const row = el('div', 'row center');
    M.forEach((m, k) => { const b = el('button', 'rps-btn', m); b.type = 'button'; b.addEventListener('click', () => play(k)); row.appendChild(b); });
    body.appendChild(row);
    function aiPick() {
      if (hist.length >= 2 && Math.random() < 0.55) { const counts = [0, 0, 0]; hist.forEach((h) => counts[h]++); const fav = counts.indexOf(Math.max(...counts)); return (fav + 1) % 3; }
      return Math.floor(Math.random() * 3);
    }
    function play(k) {
      if (round >= 5) return;
      const a = aiPick(); hist.push(k); round++;
      const res = (k - a + 3) % 3; if (res === 1) me++; else if (res === 2) ai++;
      arena.textContent = M[k] + '  vs  ' + M[a]; score.textContent = me + ' : ' + ai;
      if (res === 1) burst('🎉', 3);
      if (round >= 5 || me === 3 || ai === 3) {
        round = 5; const win = me > ai;
        streak = win ? streak + 1 : 0; localStorage.setItem('watine_rps_streak', String(streak));
        msg.textContent = (win ? '🏆 ' : me === ai ? '🤝 ' : '🤖 ') + (lang() === 'ar' ? 'سلسلة: ' : 'Série : ') + streak;
        if (win) claim('rps', 10 + Math.min(15, streak * 3));
        const again = el('button', 'btn primary', '↻'); again.type = 'button'; again.addEventListener('click', () => gRps(x));
        const r2 = el('div', 'row center'); r2.append(again, shareBtn('game', { game: 'rps', title: pick(x), score: me, max: 5 })); body.appendChild(r2);
      }
    }
  }

  // ---------- démarrage ----------
  function applyTexts() {
    $$('[data-w]').forEach((n) => (n.textContent = T(n.dataset.w)));
    $('#lTitle').placeholder = T('liveTitle'); $('#lrInput').placeholder = T('liveChat'); $('#mText').placeholder = T('composer');
    if (WA() && WA().S.me) { if (st.tab === 'home') renderHome(); if (st.tab === 'games') renderGames(); if (st.tab === 'moments') renderMoments(); }
  }
  function bind() {
    $('#lStart').addEventListener('click', () => {
      const start = () => { if (!window.Salon) return; window.Salon.start($('#lTitle').value.trim(), Number($('#lStake').value)); $('#lTitle').value = ''; };
      if (window.Salon) start();
      else { if (window.WatineLoadLive) window.WatineLoadLive(); document.addEventListener('watine:live-ready', start, { once: true }); }
    });
    if (window.Salon) window.Salon.init();
    $$('.wnav button').forEach((b) => b.addEventListener('click', () => go(b.dataset.tab)));
    $$('[data-go]').forEach((b) => b.addEventListener('click', () => go(b.dataset.go)));
    $$('[data-ia]').forEach((b) => b.addEventListener('click', openIA));
    $('#wTopAvatar').addEventListener('click', () => WA().openProfile());
    $('#wTopLang').addEventListener('click', () => WA().setLang(lang() === 'ar' ? 'fr' : 'ar'));
    $('#wTopTheme').addEventListener('click', () => WA().toggleTheme());
    $('#mPhoto').addEventListener('click', () => pickFile('image/*', 'photo'));
    $('#mVideo').addEventListener('click', () => pickFile('video/*', 'video'));
    $('#mVoice').addEventListener('click', recordVoice);
    $('#mAI').addEventListener('click', () => { $('#mText').value = rnd(QUOTES[lang()]); pending.kind = pending.media ? pending.kind : 'ai'; });
    $('#mPublish').addEventListener('click', publish);
    $('#mText').addEventListener('input', () => { if (pending.kind === 'ai' && !pending.media) pending.kind = 'text'; });
    $('#iaForm').addEventListener('submit', (e) => { e.preventDefault(); const v = $('#iaInput').value.trim(); if (!v) return; $('#iaInput').value = ''; iaSay(v, 'me'); setTimeout(() => iaSay(iaReply(v), 'bot'), 450); });
    $('#wTopCoins').addEventListener('click', openPoints);
    $$('#dlgIA [data-close], #dlgGame [data-close], #dlgGifts [data-close], #dlgPoints [data-close]').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));
  }
  document.addEventListener('watine:socket', (e) => bindSocket(e.detail));
  document.addEventListener('watine:enter', () => {
    $('#wShell').hidden = false; document.body.classList.add('in-app');
    const hash = location.hash.replace('#', '');
    go(['home', 'live', 'games', 'moments', 'messages'].includes(hash) ? hash : st.tab);
    loadStats(); renderTop(); loadGifts();
  });
  document.addEventListener('salon:open', renderBanner);
  document.addEventListener('salon:close', () => setTimeout(renderBanner, 0));
  document.addEventListener('watine:logout', () => { if (window.Salon) window.Salon.close(); $('#wShell').hidden = true; document.body.classList.remove('in-app'); });
  document.addEventListener('watine:lang', applyTexts);
  document.addEventListener('watine:me', renderTop);
  bind();
  if (WA() && WA().S && WA().S.me) {
    $('#wShell').hidden = false; document.body.classList.add('in-app');
    const hash = location.hash.replace('#', '');
    go(['home', 'live', 'games', 'moments', 'messages'].includes(hash) ? hash : st.tab);
    loadStats(); renderTop(); loadGifts();
  }
  document.dispatchEvent(new CustomEvent('watine:ready'));
  const gameName = (kind) => { const x = GAMES.find((g) => g.id === kind); return x ? x.ico + ' ' + pick(x) : '🎮'; };
  window.WatineShell = { go, shareScore, burst, bigGift, openGifts, setStats, T, toast, errMsg, pick, lang, gameName, openPoints, get gifts() { return GIFTS; },
    data: { GAMES, QUIZ, TOL, TRUTHS, DARES, WHEEL_LABELS, COMPLIMENTS } };
})();
