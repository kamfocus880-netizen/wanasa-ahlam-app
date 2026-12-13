'use strict';
// Watine — ouverture robuste de la caméra (getUserMedia) avec replis progressifs et messages d'erreur précis FR / AR.
// Aucune dépendance DOM : utilisé par public/salon.js (navigateur) et par les tests (Node).
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WatineCam = api;
})(typeof self !== 'undefined' ? self : this, function () {
  // 1) caméra frontale portrait + micro  2) caméra quelconque + micro  3) caméra seule (micro refusé / absent)
  function constraintSets(facing) {
    const f = facing === 'environment' ? 'environment' : 'user';
    return [
      { video: { facingMode: f, width: { ideal: 720 }, height: { ideal: 1280 } }, audio: true },
      { video: true, audio: true },
      { video: true, audio: false },
    ];
  }
  const stop = (s) => { if (s && s.getTracks) s.getTracks().forEach((t) => { try { t.stop(); } catch { /* */ } }); };

  // Ouvre la caméra : essaie chaque jeu de contraintes ; s'arrête sur la première réussite.
  // gum = (constraints) => Promise<MediaStream> (navigator.mediaDevices.getUserMedia lié).
  async function openCamera(gum, facing, opts) {
    if (typeof gum !== 'function') { const e = new Error('getUserMedia indisponible'); e.name = 'NotSupportedError'; throw e; }
    const sets = opts && opts.audio === false
      ? [{ video: { facingMode: facing === 'environment' ? 'environment' : 'user' }, audio: false }, { video: true, audio: false }]
      : constraintSets(facing);
    let first = null; let last = null;
    for (const c of sets) {
      try {
        const s = await gum(c);
        if (s && s.getVideoTracks && !s.getVideoTracks().length) { stop(s); const e = new Error('no video track'); e.name = 'NotFoundError'; throw e; }
        return s;
      } catch (e) { if (!first) first = e; last = e; }
    }
    // Erreur la plus parlante : celle du dernier essai (caméra seule), sinon la première.
    const err = last || first || new Error('camera');
    err.attempts = sets.length;
    throw err;
  }

  const MSG = {
    NotAllowedError: { fr: 'Permission refusée : autorisez la caméra (et le micro) dans les réglages du navigateur / du site, puis réessayez.', ar: 'تم رفض الإذن: اسمح بالكاميرا (والميكروفون) من إعدادات المتصفح/الموقع ثم أعد المحاولة.' },
    NotFoundError: { fr: 'Aucune caméra détectée sur cet appareil.', ar: 'لم يتم العثور على كاميرا في هذا الجهاز.' },
    NotReadableError: { fr: 'La caméra est utilisée par une autre application : fermez-la puis réessayez.', ar: 'الكاميرا مستخدمة من تطبيق آخر: أغلقه ثم أعد المحاولة.' },
    OverconstrainedError: { fr: 'Cette caméra ne supporte pas le mode demandé.', ar: 'هذه الكاميرا لا تدعم الوضع المطلوب.' },
    SecurityError: { fr: 'Caméra bloquée pour des raisons de sécurité : ouvrez le site en HTTPS dans votre navigateur (pas dans une application intégrée).', ar: 'الكاميرا محظورة لأسباب أمنية: افتح الموقع عبر HTTPS في المتصفح (وليس داخل تطبيق).' },
    NotSupportedError: { fr: 'Ce navigateur ne permet pas d’ouvrir la caméra : utilisez Chrome ou Safari.', ar: 'هذا المتصفح لا يدعم فتح الكاميرا: استخدم Chrome أو Safari.' },
    AbortError: { fr: 'L’ouverture de la caméra a été interrompue : réessayez.', ar: 'تم إيقاف فتح الكاميرا: أعد المحاولة.' },
    TypeError: { fr: 'Ce navigateur ne permet pas d’ouvrir la caméra : utilisez Chrome ou Safari.', ar: 'هذا المتصفح لا يدعم فتح الكاميرا: استخدم Chrome أو Safari.' },
  };
  const ALIAS = { PermissionDeniedError: 'NotAllowedError', DevicesNotFoundError: 'NotFoundError', TrackStartError: 'NotReadableError', NotSupportedError: 'NotSupportedError', ConstraintNotSatisfiedError: 'OverconstrainedError' };
  // { key, fr, ar } pour une erreur getUserMedia (message générique si inconnue).
  function errorInfo(e) {
    const raw = e && e.name ? String(e.name) : '';
    const key = MSG[raw] ? raw : ALIAS[raw] || '';
    if (key && MSG[key]) return { key, fr: MSG[key].fr, ar: MSG[key].ar };
    const d = e && e.message ? ' (' + String(e.message).slice(0, 80) + ')' : '';
    return { key: raw || 'Unknown', fr: 'Impossible d’ouvrir la caméra' + d + '.', ar: 'تعذّر فتح الكاميرا' + d + '.' };
  }
  return { constraintSets, openCamera, errorInfo, stop };
});
