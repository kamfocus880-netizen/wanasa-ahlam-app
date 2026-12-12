// Watine — moteur partagé du Détecteur de mensonge (page /detecteur + Salon Direct).
import { FaceLandmarker, FilesetResolver } from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0/vision_bundle.mjs";

const WASM_URL = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0/wasm";
const MODEL_URL = "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

// ---------------------------------------------------------------- constantes
export const HOLD_SECONDS = 1.5;
export const BEEP_COOLDOWN = 3.0;
export const CALIB_SECONDS = 5.0;
export const ALERT_THRESHOLD = 60;
export const HESITATION_THRESHOLD = 35;
export const ALERT_DISPLAY = 2.0;
export const BLINK_WINDOW = 30;

export const COLORS = { CALME: "#39e27a", "HÉSITATION": "#ffb020", "ALERTE MENSONGE": "#ff3b4e", CALIBRATION: "#00e5ff", "AUCUN VISAGE": "#ff3b4e" };
export const L_IRIS = 468, R_IRIS = 473;

export const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));

// ---------------------------------------------------------------- moteur de doute
export function createEngine(hooks = {}) {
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
    if (this.onCalibrated) this.onCalibrated();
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
      if (this.onEvent) this.onEvent(this.events[this.events.length - 1]);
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
return Object.assign(engine, hooks);
}

// ---------------------------------------------------------------- extraction des mesures
export function rotationToEuler(m) {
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

export function extractFeatures(lm, blendshapes, matrix, w, h) {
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


export async function loadLandmarker(numFaces = 2) {
  const fileset = await FilesetResolver.forVisionTasks(WASM_URL);
  const opts = (delegate) => ({
    baseOptions: { modelAssetPath: MODEL_URL, delegate },
    runningMode: "VIDEO", numFaces,
    outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true
  });
  try { return await FaceLandmarker.createFromOptions(fileset, opts("GPU")); }
  catch (e) { return await FaceLandmarker.createFromOptions(fileset, opts("CPU")); }
}
