'use strict';
// Watine — règles pures (pièces, XP, cadeaux, jeux, moments). Aucune I/O ici.

const GIFTS = {
  rose: { emoji: '🌹', cost: 10, xp: 2 },
  heart: { emoji: '💖', cost: 20, xp: 4 },
  star: { emoji: '⭐', cost: 30, xp: 5 },
  crown: { emoji: '👑', cost: 100, xp: 15 },
  diamond: { emoji: '💎', cost: 200, xp: 25 },
  rocket: { emoji: '🚀', cost: 300, xp: 35 },
  fireworks: { emoji: '🎆', cost: 500, xp: 50 },
};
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
  const g = GIFTS[giftId];
  if (!g) return null;
  return { id: giftId, emoji: g.emoji, cost: g.cost, toCoins: Math.round(g.cost * GIFT_SHARE), fromXp: g.xp, toXp: g.xp };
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
  GIFTS, GIFT_SHARE, MOODS, DAILY_BONUS, STARTER_COINS, GAME_CAPS, WHEEL, WHEEL_WEIGHTS, WHEEL_FREE_MS, WHEEL_PAID_COST,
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

