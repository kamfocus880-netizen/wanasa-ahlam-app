'use strict';
// Watine — Détecteur de mensonge en direct dans le Salon : un scan partagé par salon, arbitré par le serveur.
// Le verdict est tiré (ou dérivé de la jauge caméra du participant ciblé) au lancement mais n'est révélé
// à tout le salon qu'à la fin de l'animation, pour que personne ne puisse le lire en avance. Aucune I/O ici.

const DET_MS = 6500;
const DET_COOLDOWN_MS = 8000;
const DET_QUESTIONS_N = 8; // doit correspondre à DET_QUESTIONS de public/live-detect.js
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const clip = (s, n) => [...String(s == null ? '' : s).replace(/\s+/g, ' ')].slice(0, n).join('').trim();

// by / target = { uid, sid, user } ; question = texte libre (≤ 120) ou index de question prédéfinie.
function createScan({ by, target, question, qIdx, now = Date.now(), ms = DET_MS, rand = Math.random, lieScore = null, seq = 1 }) {
  const text = clip(question, 120);
  const idx = Number.isInteger(Number(qIdx)) && qIdx !== null && qIdx !== '' && Number(qIdx) >= 0 && Number(qIdx) < DET_QUESTIONS_N ? Number(qIdx) : null;
  if (!text && idx === null) return { error: 'det_question' };
  let lie; let pct;
  if (Number.isFinite(Number(lieScore)) && lieScore !== null) {
    const sc = clamp(Math.round(Number(lieScore)), 0, 100);
    lie = sc >= 55; pct = clamp(lie ? sc : 100 - sc, 51, 99);
  } else {
    lie = rand() < 0.5; pct = 55 + Math.floor(rand() * 44);
  }
  const pulse = lie ? 96 + Math.floor(rand() * 34) : 68 + Math.floor(rand() * 20);
  const voice = lie ? 60 + Math.floor(rand() * 38) : 8 + Math.floor(rand() * 30);
  const micro = lie ? 55 + Math.floor(rand() * 40) : 5 + Math.floor(rand() * 35);
  return {
    ok: true,
    scan: {
      seq, by: { uid: Number(by.uid), sid: by.sid, user: by.user }, target: { uid: Number(target.uid), sid: target.sid, user: target.user },
      question: text, qIdx: idx, startedAt: now, endsAt: now + ms, camera: lieScore !== null && Number.isFinite(Number(lieScore)),
      verdict: lie ? 'lie' : 'truth', pct, metrics: { pulse, voice, micro },
    },
  };
}

function isDone(scan, now = Date.now()) { return !!scan && now >= scan.endsAt; }

function publicScan(scan, now = Date.now()) {
  if (!scan) return null;
  const done = isDone(scan, now);
  return {
    seq: scan.seq, by: scan.by.user, byUid: scan.by.uid, bySid: scan.by.sid, target: scan.target.user, targetUid: scan.target.uid, targetSid: scan.target.sid,
    question: scan.question, qIdx: scan.qIdx, startedAt: scan.startedAt, endsAt: scan.endsAt, camera: scan.camera,
    phase: done ? 'result' : 'scan',
    result: done ? { verdict: scan.verdict, pct: scan.pct, metrics: scan.metrics } : null,
    now,
  };
}

module.exports = { DET_MS, DET_COOLDOWN_MS, DET_QUESTIONS_N, createScan, publicScan, isDone };
