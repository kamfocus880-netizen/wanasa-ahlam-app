'use strict';
// Watine — détecteur local « zéro téléchargement » d'une main (échantillon vidéo 96×128 à ~15 fps).
// Au repos : cherche une main dans la zone poitrine. Quand le cœur est tenu (opts.hold) : suit la main sur une large zone de l'écran,
// accrochée à la dernière position connue (ignore le visage) et le fond est GELÉ (la main ne fond jamais dans le décor, même après plusieurs minutes).
// Renvoie {x, y, size, area} : area = fraction de la zone suivie (large) couverte par la main — même échelle au repos et en suivi.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HeartVision = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const DEFAULTS = {
    w: 96, h: 128,
    zone: { x0: 0.15, x1: 0.85, y0: 0.52, y1: 0.95 },  // zone poitrine (détection initiale)
    track: { x0: 0.05, x1: 0.95, y0: 0.15, y1: 0.98 }, // zone suivie pendant que le cœur est tenu
    calFrames: 5, thr: 70, minArea: 0.035, globalChange: 0.55, learn: 0.04, absorb: 0.002,
    maxJump: 0.45,       // saut max (normalisé) entre deux images pour rester accroché à la même main
  };
  function create(options) {
    const o = Object.assign({}, DEFAULTS, options || {});
    o.zone = Object.assign({}, DEFAULTS.zone, (options && options.zone) || {});
    o.track = Object.assign({}, DEFAULTS.track, (options && options.track) || {});
    const { w, h } = o; const n = w * h;
    const bg = new Float32Array(n * 3); let cal = 0; let ready = false; let last = null;
    const rect = (z) => { const x0 = Math.floor(z.x0 * w), x1 = Math.min(w - 1, Math.ceil(z.x1 * w) - 1), y0 = Math.floor(z.y0 * h), y1 = Math.min(h - 1, Math.ceil(z.y1 * h) - 1); return { x0, y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }; };
    const Z = rect(o.zone), T = rect(o.track); const zn = Z.w * Z.h, tn = T.w * T.h;
    const mask = new Uint8Array(tn); const seen = new Uint8Array(tn); const stack = new Int32Array(tn);
    function rebase(d) { for (let i = 0; i < n; i++) { bg[i * 3] = d[i * 4]; bg[i * 3 + 1] = d[i * 4 + 1]; bg[i * 3 + 2] = d[i * 4 + 2]; } }
    const diff = (d, i) => Math.abs(d[i * 4] - bg[i * 3]) + Math.abs(d[i * 4 + 1] - bg[i * 3 + 1]) + Math.abs(d[i * 4 + 2] - bg[i * 3 + 2]);
    function feed(d, now, opts) {
      const hold = !!(opts && opts.hold);
      if (!d || d.length < n * 4) return { ready, obs: null, area: 0, calibrating: !ready };
      if (!ready) {
        if (cal === 0) rebase(d);
        else { const k = 1 / (cal + 1); for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) bg[i * 3 + c] += (d[i * 4 + c] - bg[i * 3 + c]) * k; }
        cal++; if (cal >= o.calFrames) ready = true;
        return { ready, obs: null, area: 0, calibrating: true };
      }
      if (!hold) {
        last = null;
        let ch = 0, tot = 0;
        for (let i = 0; i < n; i += 4) { tot++; if (diff(d, i) > o.thr) ch++; }
        if (ch / tot > o.globalChange) { rebase(d); return { ready, obs: null, area: 0, rebased: true }; } // lumière / caméra bougée
      }
      const R = hold ? T : Z; const rw = R.w, rh = R.h, rn = rw * rh;
      for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) mask[y * rw + x] = diff(d, (R.y0 + y) * w + (R.x0 + x)) > o.thr ? 1 : 0;
      seen.fill(0, 0, rn);
      const comps = [];
      for (let s = 0; s < rn; s++) {
        if (!mask[s] || seen[s]) continue;
        let sp = 0, cnt = 0, sx = 0, sy = 0; stack[sp++] = s; seen[s] = 1;
        while (sp) {
          const p = stack[--sp]; const px = p % rw, py = (p / rw) | 0; cnt++; sx += px; sy += py;
          if (px > 0 && mask[p - 1] && !seen[p - 1]) { seen[p - 1] = 1; stack[sp++] = p - 1; }
          if (px < rw - 1 && mask[p + 1] && !seen[p + 1]) { seen[p + 1] = 1; stack[sp++] = p + 1; }
          if (py > 0 && mask[p - rw] && !seen[p - rw]) { seen[p - rw] = 1; stack[sp++] = p - rw; }
          if (py < rh - 1 && mask[p + rw] && !seen[p + rw]) { seen[p + rw] = 1; stack[sp++] = p + rw; }
        }
        comps.push({ cnt, x: (R.x0 + sx / cnt + 0.5) / w, y: (R.y0 + sy / cnt + 0.5) / h });
      }
      const minPx = o.minArea * zn * (hold ? 0.5 : 1);
      let pick = null;
      if (hold && last) { // accroché à la main suivie : amas le plus proche de la dernière position (le visage / la tête sont ignorés)
        let bd = Infinity; for (const c of comps) { if (c.cnt < minPx) continue; const dd = Math.hypot(c.x - last.x, c.y - last.y); if (dd < bd) { bd = dd; pick = c; } }
        if (bd > o.maxJump) pick = null;
      } else for (const c of comps) if (c.cnt >= minPx && (!pick || c.cnt > pick.cnt)) pick = c;
      // Fond : GELÉ tant que le cœur est tenu ; sinon apprentissage rapide hors main, très lent sur la main.
      if (!hold) {
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          const i = y * w + x; const inZ = x >= Z.x0 && x < Z.x0 + Z.w && y >= Z.y0 && y < Z.y0 + Z.h;
          const fg = inZ && mask[(y - Z.y0) * rw + (x - Z.x0)] === 1; const k = fg ? o.absorb : o.learn;
          bg[i * 3] += (d[i * 4] - bg[i * 3]) * k; bg[i * 3 + 1] += (d[i * 4 + 1] - bg[i * 3 + 1]) * k; bg[i * 3 + 2] += (d[i * 4 + 2] - bg[i * 3 + 2]) * k;
        }
      }
      if (!pick) return { ready, obs: null, area: 0 };
      last = { x: pick.x, y: pick.y };
      const area = pick.cnt / tn; // même échelle (zone suivie) au repos et en suivi
      return { ready, obs: { x: pick.x, y: pick.y, size: Math.sqrt(area), area }, area };
    }
    return { feed, reset: () => { cal = 0; ready = false; last = null; }, get ready() { return ready; }, options: o };
  }
  return { DEFAULTS, create };
});
