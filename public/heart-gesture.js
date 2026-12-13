'use strict';
// Watine — logique pure du geste « main sur la poitrine → cœur dans la main → tendre vers l'écran ».
// Aucune dépendance DOM : utilisée par public/live-heart-ar.js (navigateur) et par les tests (Node).
// Coordonnées normalisées (0..1) dans l'image caméra brute (non miroir), points MediaPipe HandLandmarker (21 points).
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HeartGesture = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const DEFAULTS = {
    chest: { x0: 0.22, x1: 0.78, y0: 0.52, y1: 0.92 }, // zone poitrine (bas-milieu du cadre)
    dwellMs: 350,         // main posée ~350 ms → cœur
    lostMs: 600,          // main perdue plus longtemps → le cœur disparaît
    throwRatio: 1.3,      // taille apparente ×1.3 par rapport à la prise → lancer
    velRatio: 1.15,       // ou ×1.15 avec une vitesse d'agrandissement rapide…
    scaleVel: 1.6,        // …de 160 %/s
    pushDy: 0.24,         // ou poussée rapide vers le haut/centre (24 % du cadre)…
    pushNeedsOut: true,   // MediaPipe : la paume doit sortir de la zone ; le détecteur local (masque tronqué à la zone) le désactive
    pushMs: 350,          // …en moins de 350 ms
    chargeLostMs: 150,    // main perdue pendant la pose (le détecteur local tolère plus)
    cooldownMs: 2500,     // anti double déclenchement
    smooth: 0.6,          // lissage de la position du cœur (1 = aucun)
  };
  const PALM = [0, 5, 9, 13, 17];
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  function palmCenter(lm) {
    let x = 0, y = 0;
    for (const i of PALM) { x += lm[i].x; y += lm[i].y; }
    return { x: x / PALM.length, y: y / PALM.length };
  }
  // Taille apparente de la main : moyenne poignet→articulations (insensible au repli des doigts) + diagonale du cadre.
  function handSize(lm) {
    const palm = (dist(lm[0], lm[5]) + dist(lm[0], lm[9]) + dist(lm[0], lm[17])) / 3;
    let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
    for (const p of lm) { if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x; if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y; }
    const diag = Math.hypot(x1 - x0, y1 - y0);
    return palm * 0.7 + diag * 0.3;
  }
  const inZone = (p, z) => p.x >= z.x0 && p.x <= z.x1 && p.y >= z.y0 && p.y <= z.y1;
  const valid = (lm) => Array.isArray(lm) && lm.length >= 21 && lm.every((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y));

  // Choisit la main à suivre : celle déjà suivie (la plus proche), sinon celle dans la zone poitrine, sinon la première.
  function pickHand(hands, prev, chest = DEFAULTS.chest) {
    const list = (hands || []).filter(valid);
    if (!list.length) return null;
    if (prev) { let best = null, bd = Infinity; for (const h of list) { const d = dist(palmCenter(h), prev); if (d < bd) { bd = d; best = h; } } if (bd < 0.25) return best; }
    return list.find((h) => inZone(palmCenter(h), chest)) || list[0];
  }

  function createHeartGesture(options) {
    const o = Object.assign({}, DEFAULTS, options || {});
    o.chest = Object.assign({}, DEFAULTS.chest, (options && options.chest) || {});
    const S = { state: 'idle', since: 0, seen: 0, baseline: 0, lastSize: 0, lastT: 0, heart: null, lastThrow: -Infinity, trail: [], progress: 0 };
    function toIdle() { S.state = 'idle'; S.heart = null; S.baseline = 0; S.trail = []; S.progress = 0; }
    function update(landmarks, now) {
      const lm = valid(landmarks) ? landmarks : null;
      return step(lm ? { c: palmCenter(lm), size: handSize(lm) } : null, now);
    }
    // Observation « amas de pixels » du détecteur local : {x, y, size} (size = racine de la surface couverte).
    function updateBlob(b, now) {
      return step(b && Number.isFinite(b.x) && Number.isFinite(b.y) && b.size > 0 ? { c: { x: b.x, y: b.y }, size: b.size } : null, now);
    }
    function step(ob, now) {
      const out = { state: S.state, event: null };
      const lm = ob;
      if (S.state === 'thrown') {
        if (now - S.lastThrow >= o.cooldownMs) toIdle(); else return snap(out);
      }
      if (!lm) {
        if (S.state === 'charging' && now - S.seen > o.chargeLostMs) toIdle();
        if (S.state === 'holding' && now - S.seen > o.lostMs) { toIdle(); out.event = 'drop'; }
        return snap(out);
      }
      S.seen = now;
      const c = lm.c; const size = lm.size;
      if (S.state === 'idle') {
        if (inZone(c, o.chest)) { S.state = 'charging'; S.since = now; S.progress = 0; }
      } else if (S.state === 'charging') {
        if (!inZone(c, o.chest)) toIdle();
        else {
          S.progress = Math.min(1, (now - S.since) / o.dwellMs);
          if (now - S.since >= o.dwellMs) {
            S.state = 'holding'; S.baseline = size; S.heart = { x: c.x, y: c.y }; S.trail = [{ t: now, y: c.y }];
            S.lastSize = size; S.lastT = now; out.event = 'grab';
          }
        }
      } else if (S.state === 'holding') {
        const k = o.smooth;
        S.heart = { x: S.heart.x + (c.x - S.heart.x) * k, y: S.heart.y + (c.y - S.heart.y) * k };
        const dt = Math.max(1, now - S.lastT) / 1000;
        const vel = (size - S.lastSize) / S.baseline / dt; // agrandissement relatif par seconde
        const ratio = size / S.baseline;
        S.trail.push({ t: now, y: c.y }); while (S.trail.length && now - S.trail[0].t > o.pushMs) S.trail.shift();
        const rise = S.trail.length ? Math.max(...S.trail.map((p) => p.y)) - c.y : 0;
        let why = null;
        if (ratio >= o.throwRatio) why = 'scale';
        else if (ratio >= o.velRatio && vel >= o.scaleVel) why = 'speed';
        else if (rise >= o.pushDy && (!o.pushNeedsOut || !inZone(c, o.chest))) why = 'push';
        if (why && now - S.lastThrow >= o.cooldownMs) {
          S.lastThrow = now; S.state = 'thrown';
          out.event = 'throw'; out.reason = why; out.intensity = Math.max(0.6, Math.min(2, why === 'push' ? 1 + rise : ratio));
          out.from = { x: S.heart.x, y: S.heart.y }; S.heart = null;
        }
        if (size < S.baseline) S.baseline = S.baseline * 0.8 + size * 0.2; // la main recule : nouvelle référence
        S.lastSize = size; S.lastT = now;
      }
      return snap(out);
    }
    function snap(out) { out.state = S.state; out.heart = S.heart ? { x: S.heart.x, y: S.heart.y } : null; out.progress = S.progress; return out; }
    function manualThrow(now) {
      if (now - S.lastThrow < o.cooldownMs) return { event: null, state: S.state };
      S.lastThrow = now; const from = S.heart; S.state = 'thrown'; S.heart = null;
      return { event: 'throw', reason: 'button', intensity: 1, from, state: S.state };
    }
    return { update, updateBlob, manualThrow, reset: () => { toIdle(); }, get state() { return S.state; }, get heart() { return S.heart; }, options: o };
  }
  return { DEFAULTS, createHeartGesture, palmCenter, handSize, pickHand, inZone };
});
