'use strict';
// Watine — changeur de voix (Web Audio API) : 8 voix, temps réel (Live) et rendu hors-ligne (messages vocaux).
// Aucun téléchargement externe : décalage de hauteur par lignes à retard modulées (« Jungle »), EQ, modulation en anneau,
// écho, compresseur. Encodeur WAV 16 bits intégré pour les messages vocaux transformés.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.VoiceFX = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const PRESETS = [
    { id: 'normal', icon: '🎙️', fr: 'Normale', ar: 'عادي', pitch: 0 },
    { id: 'deep', icon: '🧔', fr: 'Grave', ar: 'عميق', pitch: -0.62, lowshelf: { f: 180, g: 6 }, lowpass: 5200 },
    { id: 'high', icon: '👩', fr: 'Aiguë', ar: 'ناعم', pitch: 0.48, highshelf: { f: 3200, g: 5 }, highpass: 140 },
    { id: 'chipmunk', icon: '🐿️', fr: 'Écureuil', ar: 'سنجاب', pitch: 1.15, highshelf: { f: 2500, g: 4 }, highpass: 220 },
    { id: 'robot', icon: '🤖', fr: 'Robot', ar: 'روبوت', ring: { freq: 55, mix: 0.85 }, bandpass: { f: 1400, q: 1.6 }, pitch: -0.08 },
    { id: 'studio', icon: '🎧', fr: 'Studio', ar: 'ستوديو', highpass: 85, lowshelf: { f: 160, g: 3 }, presence: { f: 3200, g: 4, q: 0.9 }, comp: { threshold: -26, knee: 12, ratio: 4.5, attack: 0.004, release: 0.18 }, makeup: 1.35 },
    { id: 'echo', icon: '🏛️', fr: 'Écho', ar: 'صدى', echo: { time: 0.26, feedback: 0.45, wet: 0.55, tone: 3200 } },
    { id: 'phone', icon: '☎️', fr: 'Téléphone', ar: 'هاتف', highpass: 300, lowpass: 3000, drive: 2.2, makeup: 0.9 },
  ];
  const IDS = PRESETS.map((p) => p.id);
  const get = (id) => PRESETS.find((p) => p.id === id) || PRESETS[0];
  const label = (id, lang) => { const p = get(id); return p.icon + ' ' + (lang === 'ar' ? p.ar : p.fr); };

  // ---------- tampons du décaleur de hauteur (fonctions pures, testables) ----------
  function fadeCurve(activeLen, fadeLen, totalLen) {
    const out = new Float32Array(totalLen); const i2 = activeLen - fadeLen;
    for (let i = 0; i < activeLen; i++) out[i] = i < fadeLen ? Math.sqrt(i / fadeLen) : i >= i2 ? Math.sqrt(1 - (i - i2) / fadeLen) : 1;
    return out;
  }
  function delayCurve(activeLen, totalLen, shiftUp) {
    const out = new Float32Array(totalLen);
    for (let i = 0; i < activeLen; i++) out[i] = shiftUp ? (activeLen - i) / totalLen : i / activeLen;
    return out;
  }
  function curveBuffer(ctx, data) { const b = ctx.createBuffer(1, data.length, ctx.sampleRate); b.getChannelData(0).set(data); return b; }

  // Décaleur de hauteur temps réel (deux lignes à retard modulées en dents de scie, fondu croisé).
  function pitchShifter(ctx, offset) {
    const delayTime = 0.1, fadeTime = 0.05, bufferTime = 0.1, sr = ctx.sampleRate;
    const len1 = Math.round(bufferTime * sr), len2 = Math.round((bufferTime - 2 * fadeTime) * sr), total = len1 + len2, fadeLen = Math.round(fadeTime * sr);
    const input = ctx.createGain(), output = ctx.createGain();
    const down = curveBuffer(ctx, delayCurve(len1, total, false)), up = curveBuffer(ctx, delayCurve(len1, total, true)), fade = curveBuffer(ctx, fadeCurve(len1, fadeLen, total));
    const src = (buf) => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; return s; };
    const m1 = src(down), m2 = src(down), m3 = src(up), m4 = src(up), f1 = src(fade), f2 = src(fade);
    const g1 = ctx.createGain(), g2 = ctx.createGain(), g3 = ctx.createGain(), g4 = ctx.createGain();
    const mod1 = ctx.createGain(), mod2 = ctx.createGain();
    const d1 = ctx.createDelay(1), d2 = ctx.createDelay(1), mix1 = ctx.createGain(), mix2 = ctx.createGain();
    mix1.gain.value = 0; mix2.gain.value = 0;
    m1.connect(g1); m2.connect(g2); m3.connect(g3); m4.connect(g4);
    g1.connect(mod1); g3.connect(mod1); g2.connect(mod2); g4.connect(mod2);
    mod1.connect(d1.delayTime); mod2.connect(d2.delayTime);
    f1.connect(mix1.gain); f2.connect(mix2.gain);
    input.connect(d1); input.connect(d2); d1.connect(mix1); d2.connect(mix2); mix1.connect(output); mix2.connect(output);
    const upOn = offset > 0;
    g1.gain.value = upOn ? 0 : 1; g2.gain.value = upOn ? 0 : 1; g3.gain.value = upOn ? 1 : 0; g4.gain.value = upOn ? 1 : 0;
    mod1.gain.value = mod2.gain.value = 0.5 * delayTime * Math.abs(offset);
    const t = ctx.currentTime + 0.05, t2 = t + bufferTime - fadeTime;
    const sources = [m1, m2, m3, m4, f1, f2];
    m1.start(t); m3.start(t); f1.start(t); m2.start(t2); m4.start(t2); f2.start(t2);
    return { input, output, sources };
  }
  function softClip(amount) { const n = 1024, c = new Float32Array(n); for (let i = 0; i < n; i++) { const x = (i * 2) / n - 1; c[i] = Math.tanh(amount * x) / Math.tanh(amount); } return c; }

  // Chaîne d'effets pour un préréglage : { input, output, sources, dispose }.
  function buildChain(ctx, id) {
    const p = get(id); const input = ctx.createGain(); const sources = []; const nodes = [input];
    let node = input;
    const chain = (n) => { node.connect(n); node = n; nodes.push(n); return n; };
    const biquad = (type, f, extra = {}) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; if (extra.q != null) b.Q.value = extra.q; if (extra.g != null) b.gain.value = extra.g; return chain(b); };
    if (p.id !== 'normal') {
      if (p.pitch) { const ps = pitchShifter(ctx, p.pitch); node.connect(ps.input); node = ps.output; nodes.push(ps.input, ps.output); sources.push(...ps.sources); }
      if (p.highpass) biquad('highpass', p.highpass, { q: 0.7 });
      if (p.lowshelf) biquad('lowshelf', p.lowshelf.f, { g: p.lowshelf.g });
      if (p.presence) biquad('peaking', p.presence.f, { g: p.presence.g, q: p.presence.q });
      if (p.highshelf) biquad('highshelf', p.highshelf.f, { g: p.highshelf.g });
      if (p.ring) {
        const dry = ctx.createGain(); dry.gain.value = 1 - p.ring.mix;
        const ring = ctx.createGain(); ring.gain.value = 0;
        const osc = ctx.createOscillator(); osc.type = 'sine'; osc.frequency.value = p.ring.freq; osc.connect(ring.gain); sources.push(osc);
        const wet = ctx.createGain(); wet.gain.value = p.ring.mix * 1.6;
        const sum = ctx.createGain();
        node.connect(dry); node.connect(ring); ring.connect(wet); dry.connect(sum); wet.connect(sum); nodes.push(dry, ring, wet, sum); node = sum;
        osc.start(ctx.currentTime);
      }
      if (p.bandpass) {
        const dry = ctx.createGain(); dry.gain.value = 0.45; const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = p.bandpass.f; bp.Q.value = p.bandpass.q;
        const wet = ctx.createGain(); wet.gain.value = 1.4; const sum = ctx.createGain();
        node.connect(dry); node.connect(bp); bp.connect(wet); dry.connect(sum); wet.connect(sum); nodes.push(dry, bp, wet, sum); node = sum;
      }
      if (p.drive) { const ws = ctx.createWaveShaper(); ws.curve = softClip(p.drive); ws.oversample = '2x'; chain(ws); }
      if (p.lowpass) biquad('lowpass', p.lowpass, { q: 0.7 });
      if (p.comp) { const c = ctx.createDynamicsCompressor(); for (const k of ['threshold', 'knee', 'ratio', 'attack', 'release']) c[k].value = p.comp[k]; chain(c); }
      if (p.echo) {
        const dry = ctx.createGain(); const dl = ctx.createDelay(2); dl.delayTime.value = p.echo.time;
        const fb = ctx.createGain(); fb.gain.value = p.echo.feedback; const tone = ctx.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = p.echo.tone;
        const wet = ctx.createGain(); wet.gain.value = p.echo.wet; const sum = ctx.createGain();
        node.connect(dry); node.connect(dl); dl.connect(tone); tone.connect(fb); fb.connect(dl); tone.connect(wet); dry.connect(sum); wet.connect(sum);
        nodes.push(dry, dl, fb, tone, wet, sum); node = sum;
      }
      if (p.makeup) { const g = ctx.createGain(); g.gain.value = p.makeup; chain(g); }
    }
    const output = ctx.createGain(); node.connect(output); nodes.push(output);
    const dispose = () => { for (const s of sources) { try { s.stop(); } catch { /* */ } } for (const n of nodes) { try { n.disconnect(); } catch { /* */ } } };
    return { input, output, sources, preset: p, dispose };
  }

  // ---------- encodeur WAV PCM 16 bits mono ----------
  function encodeWAV(samples, sampleRate) {
    const n = samples.length; const buf = new ArrayBuffer(44 + n * 2); const v = new DataView(buf);
    const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt '); v.setUint32(16, 16, true);
    v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * 2, true);
    v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 2, true);
    for (let i = 0, o = 44; i < n; i++, o += 2) { const s = Math.max(-1, Math.min(1, samples[i] || 0)); v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true); }
    return buf;
  }
  // Normalise le pic à ~-1 dBFS et retire le silence initial dû au décaleur.
  function normalize(samples, target = 0.89) { let peak = 0; for (let i = 0; i < samples.length; i++) { const a = Math.abs(samples[i]); if (a > peak) peak = a; } if (peak > 0.001) { const k = Math.min(4, target / peak); for (let i = 0; i < samples.length; i++) samples[i] *= k; } return samples; }

  const RENDER_RATE = 24000;
  // Rendu hors-ligne d'un AudioBuffer avec un préréglage → Float32Array mono.
  async function renderBuffer(buffer, id, OfflineCtx) {
    const OAC = OfflineCtx || (typeof OfflineAudioContext !== 'undefined' ? OfflineAudioContext : (typeof webkitOfflineAudioContext !== 'undefined' ? webkitOfflineAudioContext : null));
    if (!OAC) throw new Error('offline_unsupported');
    const p = get(id); const tail = p.echo ? 1.4 : p.pitch ? 0.25 : 0.05;
    const len = Math.ceil((buffer.duration + tail) * RENDER_RATE);
    const ctx = new OAC(1, len, RENDER_RATE);
    const src = ctx.createBufferSource(); src.buffer = buffer;
    const ch = buildChain(ctx, p.id); src.connect(ch.input); ch.output.connect(ctx.destination);
    src.start(0);
    const out = await ctx.startRendering();
    let data = out.getChannelData(0);
    const skip = p.pitch ? Math.round(0.05 * RENDER_RATE) : 0; // latence du décaleur
    data = data.subarray(skip);
    return normalize(Float32Array.from(data));
  }
  // Transforme un enregistrement (Blob) : décodage → rendu → Blob audio/wav.
  async function transformBlob(blob, id) {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) throw new Error('audio_unsupported');
    const ac = new AC();
    try {
      const ab = await blob.arrayBuffer();
      const decoded = await new Promise((res, rej) => { const pr = ac.decodeAudioData(ab, res, rej); if (pr && pr.then) pr.then(res, rej); });
      const samples = await renderBuffer(decoded, id);
      return { blob: new Blob([encodeWAV(samples, RENDER_RATE)], { type: 'audio/wav' }), duration: (samples.length / RENDER_RATE) * 1000 };
    } finally { try { ac.close(); } catch { /* */ } }
  }

  // ---------- Live : flux micro traité en temps réel ----------
  function createLiveProcessor(rawTrack, id) {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
    const ctx = new AC({ latencyHint: 'interactive' });
    const src = ctx.createMediaStreamSource(new MediaStream([rawTrack]));
    const ch = buildChain(ctx, id); const dest = ctx.createMediaStreamDestination();
    src.connect(ch.input); ch.output.connect(dest);
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const track = dest.stream.getAudioTracks()[0];
    return { ctx, track, id, dispose() { ch.dispose(); try { src.disconnect(); } catch { /* */ } try { track.stop(); } catch { /* */ } try { ctx.close(); } catch { /* */ } } };
  }

  return { PRESETS, IDS, get, label, fadeCurve, delayCurve, pitchShifter, buildChain, encodeWAV, normalize, renderBuffer, transformBlob, createLiveProcessor, RENDER_RATE };
});
