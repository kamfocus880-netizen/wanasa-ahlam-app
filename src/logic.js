'use strict';
// Pure, testable rules for Watine (no I/O here).

const ADMIN_EMAILS = ['kamfocus880@gmail.com'];
const LIMITS = {
  messageMax: 2000,
  pseudoMin: 2,
  pseudoMax: 24,
  roomNameMin: 2,
  roomNameMax: 40,
  passwordMin: 1,
  passwordMax: 200,
  reasonMax: 500,
  pageSize: 30,
  pageMax: 100,
  imageMaxBytes: 2.5 * 1024 * 1024,
};

function normEmail(e) {
  return String(e || '').trim().toLowerCase();
}

function validEmail(e) {
  const s = normEmail(e);
  return s.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s);
}

// Collapse whitespace and strip control characters (keeps Arabic, emoji, etc.).
function cleanText(s, { multiline = false } = {}) {
  let t = String(s == null ? '' : s);
  // eslint-disable-next-line no-control-regex
  t = t.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, '');
  if (multiline) {
    t = t.replace(/\r\n?/g, '\n').replace(/\n{4,}/g, '\n\n\n');
  } else {
    t = t.replace(/\s+/g, ' ');
  }
  return t.trim();
}

function validatePseudo(p) {
  const s = cleanText(p);
  const len = [...s].length;
  if (len < LIMITS.pseudoMin || len > LIMITS.pseudoMax) return { ok: false, error: 'pseudo_length' };
  if (/[<>"'`\\/@]/.test(s)) return { ok: false, error: 'pseudo_chars' };
  return { ok: true, value: s };
}

function validatePassword(p) {
  const s = String(p || '');
  if (s.length < LIMITS.passwordMin) return { ok: false, error: 'password_short' };
  if (s.length > LIMITS.passwordMax) return { ok: false, error: 'password_long' };
  return { ok: true, value: s };
}

function validateRoomName(n) {
  const s = cleanText(n);
  const len = [...s].length;
  if (len < LIMITS.roomNameMin || len > LIMITS.roomNameMax) return { ok: false, error: 'room_length' };
  return { ok: true, value: s };
}

function validateMessage(body, hasMedia) {
  const s = cleanText(body, { multiline: true });
  if ([...s].length > LIMITS.messageMax) return { ok: false, error: 'message_long' };
  if (!s && !hasMedia) return { ok: false, error: 'message_empty' };
  return { ok: true, value: s };
}

// Admin = Abdoulaye's email, or the very first account ever created.
function roleFor(email, existingUserCount) {
  if (ADMIN_EMAILS.includes(normEmail(email))) return 'admin';
  if (Number(existingUserCount) === 0) return 'admin';
  return 'user';
}

function dmSlug(a, b) {
  const x = Number(a);
  const y = Number(b);
  if (!Number.isInteger(x) || !Number.isInteger(y) || x === y) throw new Error('bad_dm_pair');
  return `dm:${Math.min(x, y)}:${Math.max(x, y)}`;
}

function parsePage(q) {
  let limit = parseInt(q && q.limit, 10);
  if (!Number.isFinite(limit) || limit < 1) limit = LIMITS.pageSize;
  limit = Math.min(limit, LIMITS.pageMax);
  let before = parseInt(q && q.before, 10);
  if (!Number.isFinite(before) || before < 1) before = null;
  return { limit, before };
}

// Detect image type from magic bytes; never trust the client's content-type.
function sniffImage(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  if (buf.slice(0, 3).toString('ascii') === 'GIF') return 'image/gif';
  return null;
}

// Sliding-window rate limiter keyed by any string (user id, ip...).
class RateLimiter {
  constructor({ max, windowMs, now = () => Date.now() }) {
    this.max = max;
    this.windowMs = windowMs;
    this.now = now;
    this.hits = new Map();
  }
  hit(key) {
    const t = this.now();
    const arr = (this.hits.get(key) || []).filter((x) => t - x < this.windowMs);
    if (arr.length >= this.max) {
      this.hits.set(key, arr);
      return { ok: false, retryMs: this.windowMs - (t - arr[0]) };
    }
    arr.push(t);
    this.hits.set(key, arr);
    if (this.hits.size > 50000) this.sweep();
    return { ok: true };
  }
  sweep() {
    const t = this.now();
    for (const [k, arr] of this.hits) {
      if (!arr.length || t - arr[arr.length - 1] >= this.windowMs) this.hits.delete(k);
    }
  }
}

// Tracks how many live sockets each user has, to show online status.
class Presence {
  constructor() {
    this.counts = new Map();
  }
  connect(uid) {
    const n = (this.counts.get(uid) || 0) + 1;
    this.counts.set(uid, n);
    return n === 1; // true when user just came online
  }
  disconnect(uid) {
    const n = (this.counts.get(uid) || 0) - 1;
    if (n <= 0) {
      this.counts.delete(uid);
      return true; // just went offline
    }
    this.counts.set(uid, n);
    return false;
  }
  isOnline(uid) {
    return this.counts.has(uid);
  }
  list() {
    return [...this.counts.keys()];
  }
}

// Can `sender` post in `room`? `ctx` = { isMember, blockedEitherWay }.
function canPost(user, room, ctx = {}) {
  if (!user || user.banned) return { ok: false, error: 'banned' };
  if (!room) return { ok: false, error: 'room_not_found' };
  if (room.is_dm) {
    if (!ctx.isMember) return { ok: false, error: 'forbidden' };
    if (ctx.blockedEitherWay) return { ok: false, error: 'blocked' };
  }
  return { ok: true };
}

function activeSkin(u, now = Date.now()) {
  if (!u || !u.live_skin || !u.skin_until) return null;
  return new Date(u.skin_until).getTime() > now ? u.live_skin : null;
}

function publicUser(u, presence) {
  if (!u) return null;
  return {
    id: Number(u.id),
    frame: u.avatar_frame || null,
    skin: activeSkin(u),
    pseudo: u.pseudo,
    avatar: u.avatar_id ? `/media/${u.avatar_id}` : null,
    role: u.role,
    online: presence ? presence.isOnline(Number(u.id)) : undefined,
    lastSeen: u.last_seen || null,
  };
}

module.exports = {
  ADMIN_EMAILS,
  LIMITS,
  normEmail,
  validEmail,
  cleanText,
  validatePseudo,
  validatePassword,
  validateRoomName,
  validateMessage,
  roleFor,
  dmSlug,
  parsePage,
  sniffImage,
  RateLimiter,
  Presence,
  canPost,
  publicUser,
  activeSkin,
};
