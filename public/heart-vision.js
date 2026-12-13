'use strict';
// Watine — détecteur local « zéro téléchargement » d'une main dans la zone poitrine (échantillon vidéo 96×128 à ~15 fps).
// Compare chaque image à une référence (fond) apprise au démarrage dans la zone poitrine ; le plus grand amas de pixels
// qui diffèrent = la main. Renvoie {x, y, size, area} normalisés (0..1) à passer à HeartGesture.updateBlob().
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HeartVision = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const DEFAULTS = {
    w: 96, h: 128,
    zone: { x0: 0.15, x1: 0.85, y0: 0.52, y1: 0.95 }, // zone poitrine
    calFrames: 5,        // images moyennées pour la référence (~350 ms à 15 fps)
    thr: 70,             // écart couleur (|ΔR|+|ΔG|+|ΔB|) pour compter un pixel « premier plan »
    minArea: 0.035,      // fraction minimale de la zone couverte par la main
    globalChange: 0.55,  // changement de toute l'image (lumière / caméra bougée) → nouvelle référence
    learn: 0.04,         // vitesse d'apprentissage du fond (pixels hors main)
    absorb: 0.002,       // lente absorption du premier plan quand rien n'est tenu
  };
  function create(options) {
    const o = Object.assign({}, DEFAULTS, options || {});
    o.zone = Object.assign({}, DEFAULTS.zone, (options && options.zone) || {});
    const { w, h } = o; const n = w * h;
    const bg = new Float32Array(n * 3); let cal = 0; let ready = false;
    const x0 = Math.floor(o.zone.x0 * w), x1 = Math.min(w - 1, Math.ceil(o.zone.x1 * w) - 1), y0 = Math.floor(o.zone.y0 * h), y1 = Math.min(h - 1, Math.ceil(o.zone.y1 * h) - 1);
    const zw = x1 - x0 + 1, zh = y1 - y0 + 1, zn = zw * zh;
    const mask = new Uint8Array(zn); const seen = new Uint8Array(zn); const stack = new Int32Array(zn);
    function rebase(d) { for (let i = 0; i < n; i++) { bg[i * 3] = d[i * 4]; bg[i * 3 + 1] = d[i * 4 + 1]; bg[i * 3 + 2] = d[i * 4 + 2]; } }
    // d = RGBA (Uint8ClampedArray, w*h*4). opts.hold = true quand le cœur est tenu (ne pas absorber la main dans le fond).
    function feed(d, now, opts) {
      if (!d || d.length < n * 4) return { ready, obs: null, area: 0, calibrating: !ready };
      if (!ready) {
        if (cal === 0) rebase(d);
        else { const k = 1 / (cal + 1); for (let i = 0; i < n; i++) { for (let c = 0; c < 3; c++) bg[i * 3 + c] += (d[i * 4 + c] - bg[i * 3 + c]) * k; } }
        cal++; if (cal >= o.calFrames) ready = true;
        return { ready, obs: null, area: 0, calibrating: true };
      }
      // changement global ? (échantillon 1 pixel sur 4)
      let ch = 0, tot = 0;
      for (let i = 0; i < n; i += 4) { tot++; if (Math.abs(d[i * 4] - bg[i * 3]) + Math.abs(d[i * 4 + 1] - bg[i * 3 + 1]) + Math.abs(d[i * 4 + 2] - bg[i * 3 + 2]) > o.thr) ch++; }
      if (ch / tot > o.globalChange) { rebase(d); return { ready, obs: null, area: 0, rebased: true }; }
      // masque dans la zone poitrine
      for (let y = 0; y < zh; y++) for (let x = 0; x < zw; x++) {
        const i = (y0 + y) * w + (x0 + x);
        mask[y * zw + x] = Math.abs(d[i * 4] - bg[i * 3]) + Math.abs(d[i * 4 + 1] - bg[i * 3 + 1]) + Math.abs(d[i * 4 + 2] - bg[i * 3 + 2]) > o.thr ? 1 : 0;
      }
      // plus grand amas connexe (4-voisins)
      seen.fill(0); let best = 0, bsx = 0, bsy = 0;
      for (let s = 0; s < zn; s++) {
        if (!mask[s] || seen[s]) continue;
        let sp = 0, cnt = 0, sx = 0, sy = 0; stack[sp++] = s; seen[s] = 1;
        while (sp) {
          const p = stack[--sp]; const px = p % zw, py = (p / zw) | 0; cnt++; sx += px; sy += py;
          if (px > 0 && mask[p - 1] && !seen[p - 1]) { seen[p - 1] = 1; stack[sp++] = p - 1; }
          if (px < zw - 1 && mask[p + 1] && !seen[p + 1]) { seen[p + 1] = 1; stack[sp++] = p + 1; }
          if (py > 0 && mask[p - zw] && !seen[p - zw]) { seen[p - zw] = 1; stack[sp++] = p - zw; }
          if (py < zh - 1 && mask[p + zw] && !seen[p + zw]) { seen[p + zw] = 1; stack[sp++] = p + zw; }
        }
        if (cnt > best) { best = cnt; bsx = sx / cnt; bsy = sy / cnt; }
      }
      const area = best / zn; const hit = area >= o.minArea;
      // apprentissage du fond : pixels hors main (rapide), main (très lent, sauf si le cœur est tenu)
      const a = o.learn, ab = opts && opts.hold ? 0 : o.absorb;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = y * w + x; const inZ = x >= x0 && x <= x1 && y >= y0 && y <= y1;
        const fg = inZ && mask[(y - y0) * zw + (x - x0)] === 1; const k = fg ? ab : a;
        if (k) { bg[i * 3] += (d[i * 4] - bg[i * 3]) * k; bg[i * 3 + 1] += (d[i * 4 + 1] - bg[i * 3 + 1]) * k; bg[i * 3 + 2] += (d[i * 4 + 2] - bg[i * 3 + 2]) * k; }
      }
      const obs = hit ? { x: (x0 + bsx + 0.5) / w, y: (y0 + bsy + 0.5) / h, size: Math.sqrt(area), area } : null;
      return { ready, obs, area };
    }
    return { feed, reset: () => { cal = 0; ready = false; }, get ready() { return ready; }, options: o };
  }
  return { DEFAULTS, create };
});
