import { describe, it, expect } from 'vitest';
import W from '../src/watine-logic.js';

describe('Watine — économie & jeux', () => {
  it('niveaux XP', () => {
    expect(W.levelFor(0)).toMatchObject({ level: 1, cur: 0, next: 50, pct: 0 });
    expect(W.levelFor(50).level).toBe(2);
    expect(W.levelFor(199).level).toBe(2);
    expect(W.levelFor(200).level).toBe(3);
    expect(W.levelFor(-5).xp).toBe(0);
  });
  it('cadeaux : coût et part reversée', () => {
    const g = W.giftTransfer('crown');
    expect(g).toMatchObject({ emoji: '👑', cost: 100, toCoins: 50 });
    expect(W.giftTransfer('nope')).toBeNull();
    expect(Object.keys(W.GIFTS)).toEqual(expect.arrayContaining(['rose', 'heart', 'star', 'crown', 'diamond', 'rocket', 'fireworks']));
  });
  it('récompenses plafonnées', () => {
    expect(W.rewardFor('quiz', 9999).coins).toBe(W.GAME_CAPS.quiz);
    expect(W.rewardFor('quiz', -3).coins).toBe(0);
    expect(W.rewardFor('hack', 10)).toBeNull();
  });
  it('roue : tirage pondéré et coût', () => {
    expect(W.spinWheel(() => 0).id).toBe('c10');
    expect(W.spinWheel(() => 0.9999).id).toBe('c200');
    expect(W.wheelCost(null)).toBe(0);
    expect(W.wheelCost(new Date(Date.now() - 1000))).toBe(W.WHEEL_PAID_COST);
    expect(W.wheelCost(new Date(Date.now() - W.WHEEL_FREE_MS - 1))).toBe(0);
  });
  it('bonus quotidien', () => {
    expect(W.dailyAvailable(null)).toBe(true);
    expect(W.dailyAvailable(new Date())).toBe(false);
    expect(W.dailyAvailable(new Date(Date.now() - 2 * 86400000))).toBe(true);
  });
  it('validation des moments', () => {
    expect(W.validateMoment({ kind: 'text', body: '' }).ok).toBe(false);
    expect(W.validateMoment({ kind: 'photo', body: 'x' }).error).toBe('media_not_found');
    const v = W.validateMoment({ kind: 'lie', meta: { score: 250.4, alerts: 2, verdict: 'ok', evil: '<x>' } });
    expect(v.ok).toBe(true);
    expect(v.value.meta).toEqual({ score: 250, alerts: 2, verdict: 'ok' });
    expect(W.validateMoment({ kind: 'weird', body: 'salut' }).value.kind).toBe('text');
    expect(W.validateMoment({ body: 'a'.repeat(5000) }).value.body.length).toBe(1000);
  });
  it('détection audio / vidéo', () => {
    const webm = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(W.avMime(W.sniffAV(webm), 'audio/webm;codecs=opus')).toBe('audio/webm');
    expect(W.avMime(W.sniffAV(webm), 'video/webm')).toBe('video/webm');
    const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 0x20]), Buffer.from('ftypisom'), Buffer.alloc(4)]);
    expect(W.avMime(W.sniffAV(mp4), 'video/mp4')).toBe('video/mp4');
    expect(W.sniffAV(Buffer.from('hello world!!'))).toBeNull();
  });
  it('amende mensonge : plafond, répartition, priorité donateurs', () => {
    expect(W.computePayback(30, 100, [2, 3, 4])).toEqual({ total: 30, shares: [{ uid: 2, coins: 10 }, { uid: 3, coins: 10 }, { uid: 4, coins: 10 }] });
    expect(W.computePayback(30, 7, [2, 3])).toEqual({ total: 7, shares: [{ uid: 2, coins: 4 }, { uid: 3, coins: 3 }] });
    expect(W.computePayback(30, 0, [2, 3])).toEqual({ total: 0, shares: [] });
    expect(W.computePayback(30, -5, [2])).toEqual({ total: 0, shares: [] });
    expect(W.computePayback(2, 100, [2, 3, 4, 5]).shares).toEqual([{ uid: 2, coins: 1 }, { uid: 3, coins: 1 }]);
    expect(W.computePayback(30, 100, [2, 3, 4], [4, 9]).shares).toEqual([{ uid: 4, coins: 30 }]);
    expect(W.computePayback(30, 100, [])).toEqual({ total: 0, shares: [] });
    expect(W.stakeFor(50)).toBe(50);
    expect(W.stakeFor(999)).toBe(W.LIE_DEFAULT_STAKE);
  });
  it('cooldown 12 s par utilisateur', () => {
    let t = 0; const c = new W.Cooldown(12000, () => t);
    expect(c.hit('u1').ok).toBe(true);
    t = 5000; expect(c.hit('u1').ok).toBe(false); expect(c.hit('u2').ok).toBe(true);
    t = 12001; expect(c.hit('u1').ok).toBe(true);
  });
});
