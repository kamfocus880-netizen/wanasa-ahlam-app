'use strict';
// Watine — règles pures (pièces, XP, cadeaux, jeux, moments). Aucune I/O ici.

// Catalogue des cadeaux en direct, payés en points (colonne users.coins). Catégories :
// classic (historiques, ids conservés), flowers, skins (aura appliquée au destinataire), avatars (cadre d'avatar).
const GIFT_CATEGORIES = ['flowers', 'skins', 'avatars', 'classic'];
const SKIN_HOURS = 24;
const GIFTS = {
  // Fleurs / زهور
  crystal_rose: { emoji: '🌹', cost: 15, xp: 3, cat: 'flowers', fx: 'crystal', fr: 'Rose de cristal', ar: 'وردة كريستال' },
  dawn_tulip: { emoji: '🌷', cost: 35, xp: 5, cat: 'flowers', fx: 'tulip', fr: 'Tulipe Aurore', ar: 'توليب الفجر' },
  royal_bouquet: { emoji: '💐', cost: 60, xp: 8, cat: 'flowers', fx: 'bouquet', fr: 'Bouquet Royal', ar: 'باقة ملكية' },
  petal_rain: { emoji: '🌸', cost: 120, xp: 14, cat: 'flowers', fx: 'petals', fr: 'Pluie de Pétales', ar: 'مطر الورد' },
  neon_lotus: { emoji: '🪷', cost: 250, xp: 26, cat: 'flowers', fx: 'lotus', fr: 'Lotus Néon', ar: 'لوتس نيون' },
  // Skins modernes / سكينات : aura autour de la vignette et du profil du destinataire (24 h)
  skin_neon: { emoji: '⚡', cost: 150, xp: 18, cat: 'skins', skin: 'neon', fr: 'Skin Néon Cyber', ar: 'سكين نيون سايبر' },
  skin_emerald: { emoji: '💚', cost: 250, xp: 26, cat: 'skins', skin: 'emerald', fr: 'Flamme Émeraude', ar: 'لهب زمردي' },
  skin_gold: { emoji: '✨', cost: 300, xp: 32, cat: 'skins', skin: 'gold', fr: 'Aura Or Royal', ar: 'هالة ذهبية ملكية' },
  skin_galaxy: { emoji: '🌌', cost: 400, xp: 40, cat: 'skins', skin: 'galaxy', fr: 'Galaxy Holo', ar: 'مجرة هولو' },
  // Avatars / أفاتار : cadre d'avatar permanent (jusqu'au prochain)
  frame_night: { emoji: '🌙', cost: 180, xp: 20, cat: 'avatars', frame: 'night', fr: 'Cadre Nuit Étoilée', ar: 'إطار الليلة المرصعة' },
  frame_crown: { emoji: '👑', cost: 200, xp: 22, cat: 'avatars', frame: 'crown', fr: 'Cadre Couronne Or', ar: 'إطار التاج الذهبي' },
  frame_diamond: { emoji: '💎', cost: 350, xp: 36, cat: 'avatars', frame: 'diamond', fr: 'Halo Diamant', ar: 'هالة الماس' },
  frame_phoenix: { emoji: '🔥', cost: 500, xp: 50, cat: 'avatars', frame: 'phoenix', fr: 'Avatar Phénix', ar: 'أفاتار العنقاء' },
  // Classiques / كلاسيك
  rose: { emoji: '🌹', cost: 10, xp: 2, cat: 'classic', fr: 'Rose', ar: 'وردة' },
  heart: { emoji: '💖', cost: 20, xp: 4, cat: 'classic', fr: 'Cœur', ar: 'قلب' },
  star: { emoji: '⭐', cost: 30, xp: 5, cat: 'classic', fr: 'Étoile', ar: 'نجمة' },
  crown: { emoji: '👑', cost: 100, xp: 15, cat: 'classic', fr: 'Couronne', ar: 'تاج' },
  diamond: { emoji: '💎', cost: 200, xp: 25, cat: 'classic', fr: 'Diamant', ar: 'ماسة' },
  rocket: { emoji: '🚀', cost: 300, xp: 35, cat: 'classic', fr: 'Fusée', ar: 'صاروخ' },
  fireworks: { emoji: '🎆', cost: 500, xp: 50, cat: 'classic', fr: 'Feu d’artifice', ar: 'ألعاب نارية' },
};
const SKINS = Object.values(GIFTS).filter((g) => g.skin).map((g) => g.skin);
const FRAMES = Object.values(GIFTS).filter((g) => g.frame).map((g) => g.frame);
function giftCatalog() {
  return Object.entries(GIFTS).map(([id, g]) => ({ id, emoji: g.emoji, cost: g.cost, cat: g.cat, fr: g.fr, ar: g.ar, skin: g.skin || null, frame: g.frame || null, fx: g.fx || null }));
}
const GIFT_SHARE = 0.5; // part du prix reversée au destinataire

const MOODS = ['joy', 'love', 'calm', 'party', 'focus', 'tired', 'sad'];
const DAILY_BONUS = { coins: 50, xp: 20 };
const STARTER_COINS = 500;

// Plafonds de récompense par partie (le client envoie un score, le serveur borne).
const GAME_CAPS = { tol: 30, tod: 10, quiz: 40, rps: 25, lie: 15 };

const WHEEL = [
  { id: 'c10', coins: 10, xp: 5 },
  { id: 'c25', coins: 25, xp: 8 },
  { id: 'dare', coins: 5, xp: 10 },
  { id: 'c50', coins: 50, xp: 12 },
  { id: 'compliment', coins: 5, xp: 10 },
  { id: 'c100', coins: 100, xp: 20 },
  { id: 'xp', coins: 0, xp: 40 },
  { id: 'c200', coins: 200, xp: 30 },
];
const WHEEL_WEIGHTS = [22, 18, 12, 14, 12, 9, 9, 4];
const WHEEL_FREE_MS = 3 * 3600 * 1000;
const WHEEL_PAID_COST = 20;

const LIVE_REACTIONS = ['❤️', '😂', '😮', '🔥', '👏', '😍', '🤔', '🕵️'];
const MOMENT_KINDS = ['text', 'photo', 'video', 'voice', 'ai', 'lie', 'game'];

function levelFor(xp) {
  const x = Math.max(0, Math.floor(Number(xp) || 0));
  const level = Math.floor(Math.sqrt(x / 50)) + 1;
  const cur = 50 * (level - 1) ** 2;
  const next = 50 * level ** 2;
  return { level, xp: x, cur, next, pct: Math.round((100 * (x - cur)) / (next - cur)) };
}

function giftTransfer(giftId) {
  const g = Object.prototype.hasOwnProperty.call(GIFTS, giftId) ? GIFTS[giftId] : null;
  if (!g) return null;
  return { id: giftId, emoji: g.emoji, cost: g.cost, cat: g.cat, skin: g.skin || null, frame: g.frame || null, fx: g.fx || null, fr: g.fr, ar: g.ar, toCoins: Math.round(g.cost * GIFT_SHARE), fromXp: g.xp, toXp: g.xp };
}

function rewardFor(game, score) {
  const cap = GAME_CAPS[game];
  if (cap === undefined) return null;
  const s = Math.max(0, Math.min(cap, Math.round(Number(score) || 0)));
  return { coins: s, xp: 5 + Math.round(s / 2) };
}

function spinWheel(rand = Math.random) {
  const total = WHEEL_WEIGHTS.reduce((a, b) => a + b, 0);
  let r = rand() * total;
  for (let i = 0; i < WHEEL.length; i++) {
    r -= WHEEL_WEIGHTS[i];
    if (r < 0) return { index: i, ...WHEEL[i] };
  }
  return { index: 0, ...WHEEL[0] };
}

function wheelCost(lastSpinAt, now = Date.now()) {
  if (!lastSpinAt) return 0;
  return now - new Date(lastSpinAt).getTime() >= WHEEL_FREE_MS ? 0 : WHEEL_PAID_COST;
}

function isoDay(d = new Date()) {
  return new Date(d).toISOString().slice(0, 10);
}
function dailyAvailable(moodDay, now = new Date()) {
  if (!moodDay) return true;
  return isoDay(moodDay) !== isoDay(now);
}

const clip = (s, n) => [...String(s == null ? '' : s).replace(/\r\n?/g, '\n')].slice(0, n).join('').trim();

function validateMoment(input) {
  const kind = MOMENT_KINDS.includes(input && input.kind) ? input.kind : 'text';
  const body = clip(input && input.body, 1000);
  const m = (input && input.meta && typeof input.meta === 'object') ? input.meta : {};
  const meta = {};
  const num = (v, lo, hi) => (Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Math.round(Number(v)))) : undefined);
  if (kind === 'lie' || kind === 'game') {
    if (m.game !== undefined) meta.game = clip(m.game, 24);
    if (m.title !== undefined) meta.title = clip(m.title, 60);
    if (m.score !== undefined) meta.score = num(m.score, 0, 100000);
    if (m.max !== undefined) meta.max = num(m.max, 0, 100000);
    if (m.alerts !== undefined) meta.alerts = num(m.alerts, 0, 1000);
    if (m.verdict !== undefined) meta.verdict = clip(m.verdict, 60);
  }
  if (kind === 'ai' && m.mood !== undefined) meta.mood = clip(m.mood, 16);
  const hasMedia = !!(input && input.mediaId);
  if (!body && !hasMedia && !Object.keys(meta).length) return { ok: false, error: 'moment_empty' };
  if (['photo', 'video', 'voice'].includes(kind) && !hasMedia) return { ok: false, error: 'media_not_found' };
  return { ok: true, value: { kind, body, meta } };
}

function validateComment(b) {
  const s = clip(b, 300);
  return s ? { ok: true, value: s } : { ok: false, error: 'message_empty' };
}

function validateLiveText(b) {
  const s = clip(b, 200).replace(/\n+/g, ' ');
  return s ? { ok: true, value: s } : { ok: false, error: 'message_empty' };
}

// Audio / vidéo courts (Moments) : on reconnaît le conteneur par ses octets magiques.
function sniffAV(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return 'webm';
  if (buf.slice(0, 4).toString('ascii') === 'OggS') return 'audio/ogg';
  if (buf.slice(4, 8).toString('ascii') === 'ftyp') return 'mp4';
  if (buf.slice(0, 3).toString('ascii') === 'ID3' || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0)) return 'audio/mpeg';
  if (buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WAVE') return 'audio/wav';
  return null;
}
function avMime(sniffed, declared) {
  if (!sniffed) return null;
  const isAudio = /^audio\//i.test(String(declared || ''));
  if (sniffed === 'webm') return isAudio ? 'audio/webm' : 'video/webm';
  if (sniffed === 'mp4') return isAudio ? 'audio/mp4' : 'video/mp4';
  return sniffed;
}

module.exports = {
  GIFTS, GIFT_CATEGORIES, SKIN_HOURS, SKINS, FRAMES, giftCatalog, GIFT_SHARE, MOODS, DAILY_BONUS, STARTER_COINS, GAME_CAPS, WHEEL, WHEEL_WEIGHTS, WHEEL_FREE_MS, WHEEL_PAID_COST,
  LIVE_REACTIONS, MOMENT_KINDS, AV_MAX_BYTES: 8 * 1024 * 1024,
  levelFor, giftTransfer, rewardFor, spinWheel, wheelCost, isoDay, dailyAvailable,
  validateMoment, validateComment, validateLiveText, sniffAV, avMime,
};

// ---------- Salon Direct : « Tu mens → tu paies en retour » ----------
const LIE_STAKES = [20, 30, 50, 100];
const LIE_DEFAULT_STAKE = 30;
const LIE_COOLDOWN_MS = 12000;
const stakeFor = (v) => (LIE_STAKES.includes(Number(v)) ? Number(v) : LIE_DEFAULT_STAKE);

// Répartit l'amende : plafonnée au solde du menteur (jamais négatif), d'abord aux derniers
// donateurs du menteur s'il y en a, sinon à parts égales entre les spectateurs (≥ 1 pièce chacun).
function computePayback(stake, liarCoins, recipients, recentGivers = []) {
  const pot = Math.max(0, Math.min(Math.floor(Number(stake) || 0), Math.floor(Number(liarCoins) || 0)));
  const uniq = [...new Set(recipients.map(Number))];
  if (!pot || !uniq.length) return { total: 0, shares: [] };
  const givers = [...new Set(recentGivers.map(Number))].filter((u) => uniq.includes(u));
  const order = givers.length ? givers : uniq;
  const n = Math.min(order.length, pot);
  const base = Math.floor(pot / n);
  let rest = pot - base * n;
  const shares = order.slice(0, n).map((uid) => ({ uid, coins: base + (rest-- > 0 ? 1 : 0) }));
  return { total: pot, shares };
}

class Cooldown {
  constructor(ms, now = () => Date.now()) { this.ms = ms; this.now = now; this.last = new Map(); }
  hit(key) {
    const t = this.now(); const prev = this.last.get(key);
    if (prev !== undefined && t - prev < this.ms) return { ok: false, retryMs: this.ms - (t - prev) };
    this.last.set(key, t);
    if (this.last.size > 20000) for (const [k, v] of this.last) if (t - v >= this.ms) this.last.delete(k);
    return { ok: true };
  }
}
module.exports.LIE_STAKES = LIE_STAKES;
module.exports.LIE_DEFAULT_STAKE = LIE_DEFAULT_STAKE;
module.exports.LIE_COOLDOWN_MS = LIE_COOLDOWN_MS;
module.exports.stakeFor = stakeFor;
module.exports.computePayback = computePayback;
module.exports.Cooldown = Cooldown;


// ---------- Économie de points : 4 sources (jeux, temps passé, réactions, commentaires) ----------
const POINTS = { minute: 5, reaction: 2, comment: 3, gamePlay: 5, gameWin: 25, gameMaxScore: 30, wheelSpin: 3, todDone: 10 };
const EARN_COOLDOWN_MS = { reaction: 6000, comment: 10000 };
const ACTIVE_TICK_MS = 60000; // le client envoie un battement par minute d'activité
const ACTIVE_MIN_MS = 55000;  // le serveur refuse tout battement arrivé moins de 55 s après le précédent
const ACTIVE_GAP_MS = 180000; // au-delà de 3 min sans battement, la session repart à zéro (pas de rattrapage)

// Horloge d'activité vérifiée côté serveur : 1 minute créditée par intervalle réel ≥ 55 s.
class ActivityClock {
  constructor(now = () => Date.now()) { this.now = now; this.last = new Map(); }
  beat(key) {
    const t = this.now(); const prev = this.last.get(key);
    if (prev === undefined || t - prev > ACTIVE_GAP_MS) { this.last.set(key, t); return { credited: false, reason: 'start' }; }
    if (t - prev < ACTIVE_MIN_MS) return { credited: false, reason: 'too_soon', retryMs: ACTIVE_MIN_MS - (t - prev) };
    this.last.set(key, t);
    if (this.last.size > 20000) for (const [k, v] of this.last) if (t - v > ACTIVE_GAP_MS) this.last.delete(k);
    return { credited: true, minutes: 1, pts: POINTS.minute };
  }
}

// Points gagnés à la fin d'une partie en direct (participation + score + bonus du/des gagnant(s)).
function liveGameAwards(scores) {
  const list = (scores || []).filter((s) => Number(s.uid) > 0);
  if (!list.length) return [];
  const top = Math.max(...list.map((s) => Number(s.pts) || 0));
  return list.map((s) => {
    const win = top > 0 && Number(s.pts) === top;
    return { uid: Number(s.uid), win, pts: POINTS.gamePlay + Math.min(POINTS.gameMaxScore, Math.round((Number(s.pts) || 0) / 2)) + (win ? POINTS.gameWin : 0) };
  });
}
module.exports.POINTS = POINTS;
module.exports.EARN_COOLDOWN_MS = EARN_COOLDOWN_MS;
module.exports.ACTIVE_TICK_MS = ACTIVE_TICK_MS;
module.exports.ACTIVE_MIN_MS = ACTIVE_MIN_MS;
module.exports.ACTIVE_GAP_MS = ACTIVE_GAP_MS;
module.exports.ActivityClock = ActivityClock;
module.exports.liveGameAwards = liveGameAwards;
