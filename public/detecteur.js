// Watine — Détecteur de mensonge (analyse comportementale par caméra, 100 % dans le navigateur).
import { FaceLandmarker, FilesetResolver } from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0/vision_bundle.mjs";

const WASM_URL = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0/wasm";
const MODEL_URL = "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

// ---------------------------------------------------------------- constantes
const HOLD_SECONDS = 1.5;
const BEEP_COOLDOWN = 3.0;
const CALIB_SECONDS = 5.0;
const ALERT_THRESHOLD = 60;
const HESITATION_THRESHOLD = 35;
const ALERT_DISPLAY = 2.0;
const BLINK_WINDOW = 30;

const COLORS = { CALME: "#39e27a", "HÉSITATION": "#ffb020", "ALERTE MENSONGE": "#ff3b4e", CALIBRATION: "#00e5ff", "AUCUN VISAGE": "#ff3b4e" };
const L_IRIS = 468, R_IRIS = 473;

const $ = (id) => document.getElementById(id);
const video = $("video"), canvas = $("canvas"), ctx = canvas.getContext("2d"), stage = $("stage");
const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));

let landmarker = null, stream = null, facing = "user", running = false, lastVideoTime = -1, lastTs = -1;
let soundOn = true, audioCtx = null;
let fps = 0, fpsT = performance.now();

// ---------------------------------------------------------------- moteur de doute
const engine = {
  baseline: null, calibStart: null, calibSamples: [],
  blinkTimes: [], blinkClosed: false, blinkRate: 0,
  prevRaw: null, prevT: null, score: 0, hold: 0, alerts: 0, alertUntil: 0, lastBeep: -1e9,
  events: [], armed: true, noFaceSince: null, sessionStart: performance.now() / 1000,
  components: { regard: 0, clignement: 0, tete: 0, tension: 0 },
  get calibrating() { return this.calibStart !== null; },
  startCalibration(now) { this.calibStart = now; this.calibSamples = []; this.hold = 0; },
  calibProgress(now) { return this.calibStart === null ? 0 : clamp((now - this.calibStart) / CALIB_SECONDS); },
  finishCalibration(now) {
    const s = this.calibSamples; this.calibStart = null;
    if (s.length < 10) return;
    const med = (k) => { const a = s.map(x => x[k]).sort((p, q) => p - q); return a[Math.floor(a.length / 2)]; };
    const tens = s.map(x => x.tension); const mt = tens.reduce((a, b) => a + b, 0) / tens.length;
    const sd = Math.sqrt(tens.reduce((a, b) => a + (b - mt) ** 2, 0) / tens.length);
    const blinks = this.blinkTimes.filter(t => t >= now - CALIB_SECONDS - 0.1).length;
    const rate = blinks * 60 / CALIB_SECONDS;
    this.baseline = { gaze_x: med("gaze_x"), gaze_y: med("gaze_y"), yaw: med("yaw"), pitch: med("pitch"),
      tension: med("tension"), tension_std: sd, blink_rate: rate >= 4 ? rate : 15 };
    this.sessionStart = now;
    $("kBase").textContent = "calibrée";
  },
  updateBlinks(blink, now) {
    if (!this.blinkClosed && blink > 0.5) { this.blinkClosed = true; this.blinkTimes.push(now); }
    else if (this.blinkClosed && blink < 0.3) { this.blinkClosed = false; }
    this.blinkTimes = this.blinkTimes.filter(t => t >= now - BLINK_WINDOW);
    const span = Math.min(BLINK_WINDOW, Math.max(5, now - this.sessionStart));
    this.blinkRate = this.blinkTimes.length * 60 / span;
  },
  update(feat, now) {
    const dt = this.prevT === null ? 0.033 : clamp(now - this.prevT, 0.001, 0.5);
    this.prevT = now;
    let newAlert = false;
    if (!feat) {
      if (this.noFaceSince === null) this.noFaceSince = now;
      this.prevRaw = null;
      const target = (now - this.noFaceSince > 0.6 && this.baseline) ? 70 : 0;
      this.score += (target - this.score) * Math.min(1, dt * 2);
      this.components = { regard: 0, clignement: 0, tete: 0, tension: 0 };
    } else {
      this.noFaceSince = null;
      this.updateBlinks(feat.blink, now);
      if (this.calibrating) {
        this.calibSamples.push(feat);
        if (now - this.calibStart >= CALIB_SECONDS) this.finishCalibration(now);
        this.score *= 0.8; this.hold = 0; return false;
      }
      const base = this.baseline || { gaze_x: 0.5, gaze_y: 0.5, yaw: 0, pitch: 0, tension: 0.15, tension_std: 0.05, blink_rate: 15 };
      // 1) aversion / mouvements brusques du regard
      const dg = Math.hypot(feat.gaze_x - base.gaze_x, (feat.gaze_y - base.gaze_y) * 1.3);
      const gazeDev = clamp((dg - 0.06) / 0.16);
      let dart = 0;
      if (this.prevRaw) {
        const speed = Math.hypot(feat.gaze_x - this.prevRaw.gaze_x, feat.gaze_y - this.prevRaw.gaze_y) / dt;
        dart = clamp((speed - 0.6) / 1.5);
      }
      const gazeC = clamp(0.8 * gazeDev + 0.35 * dart);
      // 2) clignements : pic ou blocage
      const ratio = this.blinkRate / Math.max(1, base.blink_rate);
      const spike = clamp((ratio - 1.6) / 1.4);
      const freeze = (now - this.sessionStart > 12) ? clamp((0.45 - ratio) / 0.45) : 0;
      const blinkC = Math.max(spike, 0.7 * freeze);
      // 3) tête
      const headDev = clamp(Math.max(Math.abs(feat.yaw - base.yaw) / 18, Math.abs(feat.pitch - base.pitch) / 14) - 0.35);
      let headMove = 0;
      if (this.prevRaw) {
        const hv = Math.hypot(feat.yaw - this.prevRaw.yaw, feat.pitch - this.prevRaw.pitch) / dt;
        headMove = clamp((hv - 40) / 120);
      }
      const headC = clamp(0.85 * headDev + 0.4 * headMove);
      // 4) micro-tension faciale
      const tensC = clamp((feat.tension - base.tension - Math.max(0.05, 2 * base.tension_std)) / 0.25);
      this.components = { regard: gazeC, clignement: blinkC, tete: headC, tension: tensC };
      let raw = 100 * clamp(0.34 * gazeC + 0.20 * blinkC + 0.28 * headC + 0.18 * tensC);
      const active = [gazeC, blinkC, headC, tensC].filter(v => v > 0.4).length;
      if (active >= 2) raw = Math.min(100, raw + 10 * (active - 1));
      this.score += (raw - this.score) * Math.min(1, dt * 4);
      this.prevRaw = feat;
    }
    if (this.score > ALERT_THRESHOLD) this.hold += dt;
    else {
      this.hold = Math.max(0, this.hold - dt * 1.2);
      if (this.score < HESITATION_THRESHOLD) this.armed = true;
    }
    if (this.hold >= HOLD_SECONDS && this.armed) {
      this.armed = false; this.alerts++; this.alertUntil = now + ALERT_DISPLAY; newAlert = true;
      const stamp = new Date().toLocaleTimeString("fr-FR");
      const label = !feat ? "visage perdu" : "doute " + Math.round(this.score) + " %";
      this.events.push(stamp + " — ALERTE MENSONGE (" + label + ")");
      renderLog();
    }
    if (this.hold >= HOLD_SECONDS) this.alertUntil = Math.max(this.alertUntil, now + 0.2);
    return newAlert;
  },
  state(now, faceFound) {
    if (this.calibrating) return "CALIBRATION";
    if (now < this.alertUntil) return "ALERTE MENSONGE";
    if (!faceFound) return "AUCUN VISAGE";
    if (this.score >= HESITATION_THRESHOLD || this.hold > 0) return "HÉSITATION";
    return "CALME";
  },
  get barLevel() {
    const holdLvl = this.score > ALERT_THRESHOLD ? this.hold / HOLD_SECONDS : 0;
    return clamp(Math.max(this.score / 100, holdLvl));
  }
};

// ---------------------------------------------------------------- extraction des mesures
function rotationToEuler(m) {
  // m.data : 16 valeurs, matrice 4x4 en ordre colonne (column-major)
  const d = m.data || m;
  const r = (row, col) => d[col * 4 + row];
  const sy = Math.hypot(r(0, 0), r(1, 0));
  let pitch, yaw, roll;
  if (sy > 1e-6) { pitch = Math.atan2(r(2, 1), r(2, 2)); yaw = Math.atan2(-r(2, 0), sy); roll = Math.atan2(r(1, 0), r(0, 0)); }
  else { pitch = Math.atan2(-r(1, 2), r(1, 1)); yaw = Math.atan2(-r(2, 0), sy); roll = 0; }
  const deg = 180 / Math.PI;
  return { yaw: yaw * deg, pitch: pitch * deg, roll: roll * deg };
}

function extractFeatures(lm, blendshapes, matrix, w, h) {
  const pts = lm.map(p => ({ x: p.x * w, y: p.y * h }));
  const bs = {};
  if (blendshapes) for (const c of blendshapes.categories) bs[c.categoryName] = c.score;
  const dist = (a, b) => Math.hypot(pts[a].x - pts[b].x, pts[a].y - pts[b].y);
  const eyeGaze = (iris, a, b, top, bot) => {
    const xa = pts[a].x, xb = pts[b].x;
    const gx = (pts[iris].x - Math.min(xa, xb)) / Math.max(1e-3, Math.abs(xb - xa));
    const yt = pts[top].y, yb = pts[bot].y;
    const gy = (pts[iris].y - Math.min(yt, yb)) / Math.max(1e-3, Math.abs(yb - yt));
    return [gx, gy];
  };
  const [lgx, lgy] = eyeGaze(L_IRIS, 33, 133, 159, 145);
  const [rgx, rgy] = eyeGaze(R_IRIS, 362, 263, 386, 374);
  let gaze_x = (lgx + rgx) / 2, gaze_y = (lgy + rgy) / 2;
  if (blendshapes) {
    const g = (k) => bs[k] || 0;
    const lookH = ((g("eyeLookOutLeft") + g("eyeLookInRight")) - (g("eyeLookInLeft") + g("eyeLookOutRight"))) / 2;
    const lookV = ((g("eyeLookDownLeft") + g("eyeLookDownRight")) - (g("eyeLookUpLeft") + g("eyeLookUpRight"))) / 2;
    gaze_x = 0.5 * gaze_x + 0.5 * (0.5 + 0.5 * lookH);
    gaze_y = 0.5 * gaze_y + 0.5 * (0.5 + 0.5 * lookV);
  }
  let blink;
  if (blendshapes) blink = ((bs.eyeBlinkLeft || 0) + (bs.eyeBlinkRight || 0)) / 2;
  else {
    const ear = (dist(159, 145) / Math.max(1e-3, dist(33, 133)) + dist(386, 374) / Math.max(1e-3, dist(362, 263))) / 2;
    blink = clamp(1 - ear / 0.28);
  }
  let yaw, pitch;
  if (matrix) ({ yaw, pitch } = rotationToEuler(matrix));
  else {
    const fw = Math.max(1e-3, dist(234, 454));
    yaw = (pts[1].x - (pts[234].x + pts[454].x) / 2) / fw * 120;
    pitch = (pts[1].y - (pts[10].y + pts[152].y) / 2) / Math.max(1e-3, dist(10, 152)) * 120;
  }
  let tension;
  if (blendshapes) {
    const g = (k) => bs[k] || 0;
    const lip = (g("mouthPressLeft") + g("mouthPressRight")) / 2;
    const brow = (g("browDownLeft") + g("browDownRight")) / 2;
    const jaw = (g("mouthRollLower") + g("mouthRollUpper")) / 2;
    tension = 0.4 * lip + 0.4 * brow + 0.2 * jaw;
  } else {
    const fw = Math.max(1e-3, dist(234, 454));
    tension = (0.5 * clamp(1 - dist(13, 14) / fw / 0.03) + 0.5 * clamp(1 - (dist(105, 159) + dist(334, 386)) / 2 / fw / 0.12)) * 0.6;
  }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) { if (p.x < x0) x0 = p.x; if (p.y < y0) y0 = p.y; if (p.x > x1) x1 = p.x; if (p.y > y1) y1 = p.y; }
  return { gaze_x, gaze_y, blink, yaw, pitch, tension, bbox: [x0, y0, x1, y1],
    pupils: [pts[L_IRIS], pts[R_IRIS]], center: { x: (x0 + x1) / 2, y: (y0 + y1) / 2 } };
}

// ---------------------------------------------------------------- son (Web Audio)
function beep() {
  if (!soundOn) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === "suspended") audioCtx.resume();
    const t0 = audioCtx.currentTime;
    [0, 0.16].forEach((off, i) => {
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = "square"; o.frequency.value = i ? 880 : 1180;
      g.gain.setValueAtTime(0.0001, t0 + off);
      g.gain.exponentialRampToValueAtTime(0.18, t0 + off + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + off + 0.14);
      o.connect(g).connect(audioCtx.destination);
      o.start(t0 + off); o.stop(t0 + off + 0.15);
    });
  } catch (e) { /* audio indisponible */ }
}

// ---------------------------------------------------------------- dessin HUD
function resizeCanvas() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const r = stage.getBoundingClientRect();
  canvas.width = Math.round(r.width * dpr); canvas.height = Math.round(r.height * dpr);
}
window.addEventListener("resize", resizeCanvas);

// zone réellement occupée par la vidéo en object-fit: cover
function coverTransform(cw, ch) {
  const vw = video.videoWidth || 640, vh = video.videoHeight || 480;
  const s = Math.max(cw / vw, ch / vh);
  return { s, ox: (cw - vw * s) / 2, oy: (ch - vh * s) / 2, vw, vh };
}

function drawHUD(feat, faces, now, state) {
  const cw = canvas.width, ch = canvas.height;
  ctx.clearRect(0, 0, cw, ch);
  const k = cw / Math.max(1, stage.getBoundingClientRect().width); // échelle CSS -> pixels canvas
  const { s, ox, oy } = coverTransform(cw, ch);
  const mirrored = stage.classList.contains("mirror");
  const P = (p) => ({ x: (mirrored ? video.videoWidth - p.x : p.x) * s + ox, y: p.y * s + oy });
  const color = COLORS[state] || "#fff";
  const fs = (n) => Math.round(n * k);

  ctx.save();
  ctx.font = "bold " + fs(15) + "px 'Segoe UI', Roboto, sans-serif";
  ctx.textBaseline = "top";
  ctx.shadowColor = "rgba(0,0,0,.9)"; ctx.shadowBlur = 4 * k;

  if (feat) {
    let [x0, y0, x1, y1] = feat.bbox;
    const pad = 0.06 * (x1 - x0); x0 -= pad; y0 -= pad; x1 += pad; y1 += pad;
    const a = P({ x: x0, y: y0 }), b = P({ x: x1, y: y1 });
    const lw = (state === "ALERTE MENSONGE" ? 3.5 : 2.2) * k;
    ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.shadowColor = color; ctx.shadowBlur = 12 * k;
    ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
    const L = Math.max(12 * k, (b.x - a.x) / 7);
    ctx.lineWidth = lw + 2 * k;
    [[a.x, a.y, 1, 1], [b.x, a.y, -1, 1], [a.x, b.y, 1, -1], [b.x, b.y, -1, -1]].forEach(([x, y, sx, sy]) => {
      ctx.beginPath(); ctx.moveTo(x + sx * L, y); ctx.lineTo(x, y); ctx.lineTo(x, y + sy * L); ctx.stroke();
    });
    // réticule
    const c = P(feat.center);
    ctx.lineWidth = 1.2 * k; ctx.beginPath();
    ctx.moveTo(c.x - 14 * k, c.y); ctx.lineTo(c.x - 5 * k, c.y); ctx.moveTo(c.x + 5 * k, c.y); ctx.lineTo(c.x + 14 * k, c.y);
    ctx.moveTo(c.x, c.y - 14 * k); ctx.lineTo(c.x, c.y - 5 * k); ctx.moveTo(c.x, c.y + 5 * k); ctx.lineTo(c.x, c.y + 14 * k);
    ctx.stroke();
    // pupilles
    ctx.shadowColor = "#00e5ff"; ctx.shadowBlur = 8 * k;
    for (const p of feat.pupils) {
      const q = P(p);
      ctx.fillStyle = "#00e5ff"; ctx.beginPath(); ctx.arc(q.x, q.y, 3.5 * k, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#00e5ff"; ctx.lineWidth = 1.2 * k; ctx.beginPath(); ctx.arc(q.x, q.y, 7.5 * k, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.shadowBlur = 4 * k;
    // étiquette d'état (texte non inversé même en miroir)
    label(state, a.x, Math.max(2, a.y - fs(22)), fs(16), color, "left");
  }

  // bandeau d'alerte
  if (state === "ALERTE MENSONGE") {
    ctx.fillStyle = "rgba(170, 0, 20, .6)"; ctx.fillRect(0, 0, cw, fs(46));
    label("⚠ ALERTE MENSONGE ⚠", cw / 2, fs(10), fs(24), "#ffffff", "center");
  } else if (state === "AUCUN VISAGE" && running) {
    label("AUCUN VISAGE DÉTECTÉ", cw / 2, fs(10), fs(20), "#ff3b4e", "center");
  }

  // compteurs haut droite
  label("VISAGES: " + faces, cw - fs(12), fs(40), fs(15), "#ffffff", "right");
  label("ALERTES: " + engine.alerts, cw - fs(12), fs(62), fs(15), engine.alerts ? "#ff3b4e" : "#ffffff", "right");

  // barre verticale bord droit
  const bx1 = cw - fs(12), bx0 = cw - fs(30), by0 = fs(96), by1 = ch - fs(46);
  ctx.shadowBlur = 0;
  ctx.strokeStyle = "rgba(255,255,255,.35)"; ctx.lineWidth = 1 * k; ctx.strokeRect(bx0, by0, bx1 - bx0, by1 - by0);
  const lvl = engine.barLevel;
  const top = by1 - (by1 - by0) * lvl;
  ctx.fillStyle = lvl < 0.35 ? "#39e27a" : (lvl < 0.6 ? "#ffb020" : "#ff3b4e");
  if (top < by1) ctx.fillRect(bx0 + 2 * k, top, bx1 - bx0 - 4 * k, by1 - top - 2 * k);
  const ty = by1 - (by1 - by0) * ALERT_THRESHOLD / 100;
  ctx.strokeStyle = "#fff"; ctx.beginPath(); ctx.moveTo(bx0 - 5 * k, ty); ctx.lineTo(bx1 + 2 * k, ty); ctx.stroke();
  label("DOUTE", bx1, by0 - fs(18), fs(11), "#8aa0bf", "right");

  // panneau télémétrie bas gauche
  const pw = Math.min(cw - fs(50), fs(290)), ph = fs(132);
  const px = fs(8), py = ch - ph - fs(8);
  ctx.fillStyle = "rgba(6, 10, 22, .68)"; ctx.fillRect(px, py, pw, ph);
  ctx.strokeStyle = "rgba(0, 229, 255, .35)"; ctx.strokeRect(px, py, pw, ph);
  let lines;
  if (feat) {
    const gx = feat.gaze_x - 0.5, gy = feat.gaze_y - 0.5;
    const horiz = Math.abs(gx) < 0.07 ? "centre" : (gx < 0 ? "gauche" : "droite");
    const vert = Math.abs(gy) < 0.08 ? "" : (gy < 0 ? " / haut" : " / bas");
    lines = [
      "Regard (gaze) : " + horiz + vert + "  [" + feat.gaze_x.toFixed(2) + ", " + feat.gaze_y.toFixed(2) + "]",
      "Tête (yaw/pitch) : " + (feat.yaw >= 0 ? "+" : "") + feat.yaw.toFixed(1) + "° / " + (feat.pitch >= 0 ? "+" : "") + feat.pitch.toFixed(1) + "°",
      "Clignements/min : " + Math.round(engine.blinkRate),
      "Tension faciale : " + Math.round(feat.tension * 100) + " %"
    ];
  } else {
    lines = ["Regard (gaze) : —", "Tête (yaw/pitch) : —", "Clignements/min : " + Math.round(engine.blinkRate), "Tension faciale : —"];
  }
  lines.push("Score de doute (0–100 %) : " + Math.round(engine.score) + " %");
  lines.forEach((t, i) => {
    const col = i === 4 ? (engine.score < HESITATION_THRESHOLD ? "#39e27a" : (engine.score < ALERT_THRESHOLD ? "#ffb020" : "#ff3b4e")) : "#e6f1ff";
    label(t, px + fs(8), py + fs(6) + i * fs(24), fs(i === 4 ? 14 : 13), col, "left", i === 4);
  });

  // calibration
  if (engine.calibrating) {
    const p = engine.calibProgress(now);
    const bw = Math.min(cw * 0.8, fs(380)), bh = fs(84);
    const x = (cw - bw) / 2, y = (ch - bh) / 2;
    ctx.fillStyle = "rgba(6, 12, 26, .78)"; ctx.fillRect(x, y, bw, bh);
    ctx.strokeStyle = "#00e5ff"; ctx.strokeRect(x, y, bw, bh);
    label("CALIBRATION — restez naturel… " + Math.max(0, CALIB_SECONDS * (1 - p)).toFixed(1) + " s", cw / 2, y + fs(12), fs(15), "#00e5ff", "center");
    ctx.strokeStyle = "rgba(255,255,255,.4)"; ctx.strokeRect(x + fs(16), y + bh - fs(30), bw - fs(32), fs(16));
    ctx.fillStyle = "#00e5ff"; ctx.fillRect(x + fs(18), y + bh - fs(28), (bw - fs(36)) * p, fs(12));
  }
  ctx.restore();
}

// Dessine du texte ; si l'affichage est en miroir, on inverse localement pour garder le texte lisible.
function label(text, x, y, size, color, align = "left", bold = true) {
  ctx.save();
  ctx.font = (bold ? "bold " : "") + size + "px 'Segoe UI', Roboto, sans-serif";
  ctx.textAlign = align; ctx.textBaseline = "top";
  ctx.fillStyle = color; ctx.shadowColor = "rgba(0,0,0,.9)"; ctx.shadowBlur = 4;
  ctx.fillText(text, x, y);
  ctx.restore();
}

// ---------------------------------------------------------------- interface
function renderLog() {
  const ul = $("log"); ul.innerHTML = "";
  if (!engine.events.length) { ul.innerHTML = '<li class="empty">Aucune alerte pour l\'instant.</li>'; return; }
  engine.events.slice(-30).reverse().forEach(e => { const li = document.createElement("li"); li.textContent = e; ul.appendChild(li); });
}

function updatePanel(feat, faces, now, state) {
  const st = $("stateLabel"); st.textContent = state;
  st.className = "state " + ({ CALME: "calme", "HÉSITATION": "hesit", "ALERTE MENSONGE": "alerte", CALIBRATION: "calib", "AUCUN VISAGE": "noface" }[state] || "");
  $("gaugeFill").style.width = Math.round(engine.score) + "%";
  $("kScore").textContent = Math.round(engine.score) + " %";
  $("kHold").textContent = Math.round(100 * clamp(engine.hold / HOLD_SECONDS)) + " %";
  $("kFaces").textContent = faces;
  $("kAlerts").textContent = engine.alerts;
  $("kBlink").textContent = Math.round(engine.blinkRate);
  if (feat) {
    const gx = feat.gaze_x - 0.5, gy = feat.gaze_y - 0.5;
    $("kGaze").textContent = (Math.abs(gx) < 0.07 ? "centre" : (gx < 0 ? "gauche" : "droite")) + (Math.abs(gy) < 0.08 ? "" : (gy < 0 ? " / haut" : " / bas"));
    $("kHead").textContent = feat.yaw.toFixed(1) + "° / " + feat.pitch.toFixed(1) + "°";
    $("kTension").textContent = Math.round(feat.tension * 100) + " %";
  } else { $("kGaze").textContent = $("kHead").textContent = $("kTension").textContent = "—"; }
  stage.classList.toggle("alert", state === "ALERTE MENSONGE");
}

// ---------------------------------------------------------------- caméra + modèle
async function loadModel() {
  if (landmarker) return;
  $("status").textContent = "Chargement du modèle MediaPipe…";
  const fileset = await FilesetResolver.forVisionTasks(WASM_URL);
  const opts = (delegate) => ({
    baseOptions: { modelAssetPath: MODEL_URL, delegate },
    runningMode: "VIDEO", numFaces: 2,
    outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true
  });
  try { landmarker = await FaceLandmarker.createFromOptions(fileset, opts("GPU")); }
  catch (e) { landmarker = await FaceLandmarker.createFromOptions(fileset, opts("CPU")); }
}

async function startCamera() {
  $("err").textContent = "";
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    $("err").textContent = "Caméra indisponible : ouvrez la page en HTTPS (ou via localhost)."; return;
  }
  try {
    $("btnStart").disabled = true;
    await loadModel();
    $("status").textContent = "Ouverture de la caméra…";
    if (stream) stream.getTracks().forEach(t => t.stop());
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } }
    });
    video.srcObject = stream;
    await video.play();
    stage.classList.toggle("mirror", facing === "user");
    $("placeholder").classList.add("hidden");
    resizeCanvas();
    $("btnCalib").disabled = false; $("btnCam").disabled = false;
    $("status").textContent = "Analyse en direct — " + (facing === "user" ? "caméra avant" : "caméra arrière");
    lastVideoTime = -1;
    if (!running) { running = true; requestAnimationFrame(loop); }
    // calibration automatique au démarrage dès qu'un visage est visible
    autoCalibPending = true;
  } catch (e) {
    $("btnStart").disabled = false;
    $("err").textContent = "Erreur caméra : " + (e && e.message ? e.message : e);
    $("status").textContent = "Caméra non disponible";
  }
}

let autoCalibPending = false;

function loop() {
  if (!running) return;
  const nowMs = performance.now(), now = nowMs / 1000;
  let feat = null, faces = 0;
  if (landmarker && video.readyState >= 2 && video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    let ts = nowMs; if (ts <= lastTs) ts = lastTs + 1; lastTs = ts;
    try {
      const res = landmarker.detectForVideo(video, ts);
      faces = res.faceLandmarks ? res.faceLandmarks.length : 0;
      if (faces) {
        let best = 0, bestArea = -1;
        res.faceLandmarks.forEach((lms, i) => {
          let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
          for (const p of lms) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
          const a = (x1 - x0) * (y1 - y0); if (a > bestArea) { bestArea = a; best = i; }
        });
        feat = extractFeatures(res.faceLandmarks[best], res.faceBlendshapes ? res.faceBlendshapes[best] : null,
          res.facialTransformationMatrixes ? res.facialTransformationMatrixes[best] : null, video.videoWidth, video.videoHeight);
      }
    } catch (e) { console.warn(e); }
    if (feat && autoCalibPending && !engine.calibrating) { engine.startCalibration(now); autoCalibPending = false; }
    const newAlert = engine.update(feat, now);
    if (newAlert && now - engine.lastBeep >= BEEP_COOLDOWN) { engine.lastBeep = now; beep(); }
    const state = engine.state(now, !!feat);
    if (engine.score > maxScore) maxScore = engine.score;
    drawHUD(feat, faces, now, state);
    updatePanel(feat, faces, now, state);
    const dt = nowMs - fpsT; fpsT = nowMs; fps = fps ? 0.9 * fps + 0.1 * (1000 / Math.max(1, dt)) : 1000 / Math.max(1, dt);
  }
  requestAnimationFrame(loop);
}

$("btnStart").addEventListener("click", startCamera);
$("btnCalib").addEventListener("click", () => { if (!engine.calibrating) engine.startCalibration(performance.now() / 1000); });
$("btnCam").addEventListener("click", async () => { facing = facing === "user" ? "environment" : "user"; await startCamera(); });
$("btnSound").addEventListener("click", () => {
  soundOn = !soundOn; $("btnSound").textContent = soundOn ? "🔊 Son : activé" : "🔇 Son : coupé";
  if (soundOn) beep();
});
$("btnReset").addEventListener("click", () => { engine.alerts = 0; engine.events = []; renderLog(); });

resizeCanvas();
$("status").textContent = "Prêt — appuyez sur « Démarrer la caméra »";
if (!window.isSecureContext) $("err").textContent = "Attention : la caméra nécessite HTTPS ou localhost.";

// ---------------------------------------------------------------- partage dans Watine Moments
let maxScore = 0;
$("btnShare").addEventListener("click", async () => {
  const token = localStorage.getItem("wa_token");
  const msg = $("shareMsg");
  if (!token) { msg.textContent = "Connecte-toi à Watine pour partager (retour à l’accueil)…"; setTimeout(() => { location.href = "/"; }, 1500); return; }
  const score = Math.round(Math.max(engine.score, maxScore));
  const verdict = engine.alerts ? "🚨 " + engine.alerts + " alerte(s) mensonge" : (score >= 35 ? "🤔 Hésitation détectée" : "😇 Plutôt sincère");
  $("btnShare").disabled = true; msg.textContent = "Partage…";
  try {
    const r = await fetch("/api/moments", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: JSON.stringify({ kind: "lie", body: "Mon test au Détecteur de mensonge Watine 🕵️", meta: { title: "Détecteur de mensonge", score, alerts: engine.alerts, verdict } }) });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.status);
    msg.textContent = "Partagé dans Moments ✨"; fetch("/api/watine/reward", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token }, body: JSON.stringify({ game: "lie", score: 15 }) }).catch(() => {});
  } catch (e) { msg.textContent = "Échec du partage : " + e.message; }
  finally { $("btnShare").disabled = false; }
});
