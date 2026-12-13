import { describe, it, expect } from 'vitest';
import L from '../src/logic.js';

describe('validation', () => {
  it('emails', () => {
    expect(L.validEmail(' Kamfocus880@Gmail.com ')).toBe(true);
    expect(L.validEmail('nope')).toBe(false);
    expect(L.validEmail('a@b')).toBe(false);
    expect(L.normEmail(' A@B.COM ')).toBe('a@b.com');
  });
  it('pseudo', () => {
    expect(L.validatePseudo('أحلام').ok).toBe(true);
    expect(L.validatePseudo('  Ab  ').value).toBe('Ab');
    expect(L.validatePseudo('a').error).toBe('pseudo_length');
    expect(L.validatePseudo('x'.repeat(25)).error).toBe('pseudo_length');
    expect(L.validatePseudo('<script>').error).toBe('pseudo_chars');
  });
  it('password', () => {
    expect(L.validatePassword('').error).toBe('password_short');
    expect(L.validatePassword('a').ok).toBe(true);
    expect(L.validatePassword('12345678').ok).toBe(true);
  });
  it('room names', () => {
    expect(L.validateRoomName('  Sport   N\'Djamena ').value).toBe("Sport N'Djamena");
    expect(L.validateRoomName('a').ok).toBe(false);
  });
  it('messages: length, empty, media-only, control chars', () => {
    expect(L.validateMessage('', false).error).toBe('message_empty');
    expect(L.validateMessage('', true).ok).toBe(true);
    expect(L.validateMessage('x'.repeat(2001), false).error).toBe('message_long');
    expect(L.validateMessage('مرحبا\u202E\u0000 بكم', false).value).toBe('مرحبا بكم');
    expect(L.validateMessage('a\r\n\n\n\n\nb', false).value).toBe('a\n\n\nb');
    // HTML is kept as plain text (escaped on display with textContent), never stripped into markup.
    expect(L.validateMessage('<img src=x onerror=alert(1)>', false).value).toBe('<img src=x onerror=alert(1)>');
  });
});

describe('roles', () => {
  it('first account is admin', () => expect(L.roleFor('x@y.com', 0)).toBe('admin'));
  it('Abdoulaye is always admin', () => expect(L.roleFor('KamFocus880@gmail.com', 42)).toBe('admin'));
  it('others are users', () => expect(L.roleFor('x@y.com', 3)).toBe('user'));
});

describe('helpers', () => {
  it('dm slug is order independent', () => {
    expect(L.dmSlug(7, 3)).toBe('dm:3:7');
    expect(L.dmSlug(3, 7)).toBe('dm:3:7');
    expect(() => L.dmSlug(3, 3)).toThrow();
  });
  it('pagination', () => {
    expect(L.parsePage({})).toEqual({ limit: 30, before: null });
    expect(L.parsePage({ limit: '500', before: '12' })).toEqual({ limit: 100, before: 12 });
    expect(L.parsePage({ limit: '-1', before: 'abc' })).toEqual({ limit: 30, before: null });
  });
  it('sniffs images by magic bytes', () => {
    const pad = Buffer.alloc(16);
    expect(L.sniffImage(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), pad]))).toBe('image/jpeg');
    expect(L.sniffImage(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), pad]))).toBe('image/png');
    expect(L.sniffImage(Buffer.concat([Buffer.from('RIFF0000WEBP'), pad]))).toBe('image/webp');
    expect(L.sniffImage(Buffer.from('<svg onload=alert(1)></svg>'))).toBe(null);
  });
  it('canPost', () => {
    expect(L.canPost({ banned: true }, { is_dm: false }).error).toBe('banned');
    expect(L.canPost({}, { is_dm: false }).ok).toBe(true);
    expect(L.canPost({}, { is_dm: true }, { isMember: false }).error).toBe('forbidden');
    expect(L.canPost({}, { is_dm: true }, { isMember: true, blockedEitherWay: true }).error).toBe('blocked');
  });
});

describe('RateLimiter', () => {
  it('limits within a window and recovers', () => {
    let now = 0;
    const r = new L.RateLimiter({ max: 3, windowMs: 1000, now: () => now });
    expect(r.hit('u').ok).toBe(true);
    expect(r.hit('u').ok).toBe(true);
    expect(r.hit('u').ok).toBe(true);
    expect(r.hit('u').ok).toBe(false);
    expect(r.hit('other').ok).toBe(true);
    now = 1001;
    expect(r.hit('u').ok).toBe(true);
  });
});

describe('Presence', () => {
  it('tracks multiple sockets per user', () => {
    const p = new L.Presence();
    expect(p.connect(1)).toBe(true);
    expect(p.connect(1)).toBe(false);
    expect(p.isOnline(1)).toBe(true);
    expect(p.disconnect(1)).toBe(false);
    expect(p.disconnect(1)).toBe(true);
    expect(p.isOnline(1)).toBe(false);
  });
});
