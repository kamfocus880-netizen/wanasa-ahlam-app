'use strict';
// Watine — appels vocaux / vidéo : règles pures (durées, journal d'appel FR/AR, notifications, ICE).

const CALL_RING_MS = 45000;      // sonnerie : 45 s puis « pas de réponse »
const CALL_GRACE_MS = 8000;      // coupure réseau tolérée avant de considérer qu'un participant a raccroché
const MAX_CALL_PARTS = 4;        // maillage WebRTC : 4 personnes max (3 comptes dans l'app)
const STUN = ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302', 'stun:stun.cloudflare.com:3478', 'stun:global.stun.twilio.com:3478'];

function fmtDur(ms) {
  const s = Math.max(0, Math.round((Number(ms) || 0) / 1000));
  const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const x = s % 60;
  const p = (n) => String(n).padStart(2, '0');
  return h ? h + ':' + p(m) + ':' + p(x) : m + ':' + p(x);
}

// Statut final d'un appel : 'done' (répondu), 'declined', 'busy', 'cancelled' ou 'missed'.
function endStatus(answered, reason) {
  if (answered) return 'done';
  if (reason === 'declined') return 'declined';
  if (reason === 'busy') return 'busy';
  return 'missed';
}

const LOG_TX = {
  fr: { voice: 'Appel vocal', video: 'Appel vidéo', group: 'de groupe', missed: 'manqué', declined: 'refusé', busy: 'occupé' },
  ar: { voice: 'مكالمة صوتية', video: 'مكالمة فيديو', group: 'جماعية', missed: 'فائتة', declined: 'مرفوضة', busy: 'مشغول' },
};
// Texte du message de journal : « 📞 Appel vocal · 3:12 », « 🎥 Appel vidéo manqué »…
function callLogText(info, lang = 'fr') {
  const T = LOG_TX[lang] || LOG_TX.fr;
  const i = info || {};
  const ico = i.video ? '🎥' : '📞';
  let name = i.video ? T.video : T.voice;
  if (i.group) name += ' ' + T.group;
  if (i.status === 'done') return ico + ' ' + name + ' · ' + fmtDur(i.durationMs);
  if (i.status === 'busy') return ico + ' ' + name + ' · ' + T.busy;
  return ico + ' ' + name + ' ' + (i.status === 'declined' ? T.declined : T.missed);
}

function callUrl(c) { return '/?call=' + encodeURIComponent(c.id) + '&room=' + Number(c.roomId); }
// Notification push d'appel entrant (comme un message, mais persistante et avec sonnerie / vibration longues).
function callPayload(caller, c) {
  const who = (caller && caller.pseudo) || 'Quelqu’un';
  return {
    title: (c.video ? '🎥 Appel vidéo de ' : '📞 Appel vocal de ') + who,
    body: c.group ? 'Appel de groupe — touchez pour répondre' : 'Touchez pour répondre',
    url: callUrl(c), tag: 'watine-call-' + c.id, kind: 'call',
  };
}
// Remplace la notification de sonnerie (même tag) par « appel manqué ».
function missedPayload(caller, c) {
  const who = (caller && caller.pseudo) || 'Quelqu’un';
  return {
    title: (c.video ? '🎥 Appel vidéo manqué' : '📞 Appel vocal manqué'),
    body: who + (c.group ? ' (appel de groupe)' : '') + ' a essayé de vous appeler',
    url: '/?room=' + Number(c.roomId), tag: 'watine-call-' + c.id, kind: 'call-missed',
  };
}

// Serveurs ICE : STUN publics + TURN facultatif (TURN_URLS="turn:h:3478,turns:h:5349", TURN_USERNAME, TURN_CREDENTIAL).
function iceServersFromEnv(env = {}) {
  const out = [{ urls: STUN.slice() }];
  const urls = String(env.TURN_URLS || env.TURN_URL || '').split(',').map((s) => s.trim()).filter((s) => /^turns?:/.test(s));
  if (urls.length && env.TURN_USERNAME && env.TURN_CREDENTIAL) out.push({ urls, username: String(env.TURN_USERNAME), credential: String(env.TURN_CREDENTIAL) });
  return out;
}

module.exports = { CALL_RING_MS, CALL_GRACE_MS, MAX_CALL_PARTS, STUN, fmtDur, endStatus, callLogText, callPayload, missedPayload, iceServersFromEnv, callUrl };
