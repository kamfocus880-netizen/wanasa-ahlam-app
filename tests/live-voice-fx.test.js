import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import vm from 'node:vm';
import http from 'node:http';
import express from 'express';
import { Server } from 'socket.io';
import { io as ioc } from 'socket.io-client';
import VFX from '../public/voice-fx.js';
import L from '../src/logic.js';
import watineMod from '../src/watine.js';

const read = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');

// Faux AudioContext : enregistre les nœuds créés pour vérifier chaque chaîne d'effets.
function fakeCtx(sampleRate = 24000) {
  const made = [];
  const param = (v = 0) => ({ value: v, setTargetAtTime() {} });
  const node = (type, extra = {}) => { const n = { kind: type, type, conns: [], connect(x) { this.conns.push(x); return x; }, disconnect() {}, ...extra }; made.push(n); return n; };
  return {
    made, sampleRate, currentTime: 0,
    createGain: () => node('gain', { gain: param(1) }),
    createDelay: (max) => node('delay', { max, delayTime: param(0) }),
    createBiquadFilter: () => node('biquad', { frequency: param(350), Q: param(1), gain: param(0), type: 'lowpass' }),
    createOscillator: () => node('osc', { frequency: param(440), type: 'sine', start() { this.started = true; }, stop() {} }),
    createBufferSource: () => node('src', { buffer: null, loop: false, start(t) { this.started = t; }, stop() {} }),
    createWaveShaper: () => node('shaper', { curve: null }),
    createDynamicsCompressor: () => node('comp', { threshold: param(), knee: param(), ratio: param(), attack: param(), release: param() }),
    createBuffer: (ch, len, sr) => { const d = new Float32Array(len); return { length: len, sampleRate: sr, getChannelData: () => d }; },
  };
}

describe('voice-fx.js — 8 voix (métadonnées, chaînes, encodeur WAV)', () => {
  it('8 préréglages distincts avec libellés FR/AR et icône', () => {
    expect(VFX.IDS).toEqual(['normal', 'deep', 'high', 'chipmunk', 'robot', 'studio', 'echo', 'phone']);
    const fr = { normal: 'Normale', deep: 'Grave', high: 'Aiguë', chipmunk: 'Écureuil', robot: 'Robot', studio: 'Studio', echo: 'Écho', phone: 'Téléphone' };
    for (const p of VFX.PRESETS) { expect(p.fr).toBe(fr[p.id]); expect(p.ar.length).toBeGreaterThan(1); expect(p.icon.length).toBeGreaterThan(0); }
    expect(VFX.label('robot', 'ar')).toBe('🤖 روبوت'); expect(VFX.get('inconnu').id).toBe('normal');
    expect(VFX.get('deep').pitch).toBeLessThan(0); expect(VFX.get('high').pitch).toBeGreaterThan(0); expect(VFX.get('chipmunk').pitch).toBeGreaterThan(VFX.get('high').pitch);
  });
  it('normale = contournement (aucun traitement, zéro latence)', () => {
    const c = fakeCtx(); const ch = VFX.buildChain(c, 'normal');
    expect(c.made.filter((n) => n.kind !== 'gain').length).toBe(0); expect(ch.input.conns).toContain(ch.output); expect(ch.sources.length).toBe(0);
  });
  it('chaque voix construit sa vraie chaîne Web Audio', () => {
    const types = (id) => { const c = fakeCtx(); const ch = VFX.buildChain(c, id); return { c, ch, bq: c.made.filter((n) => n.kind === 'biquad') }; };
    const deep = types('deep'); expect(deep.c.made.filter((n) => n.kind === 'delay').length).toBe(2); expect(deep.bq.some((b) => b.type === 'lowshelf' && b.gain.value > 0)).toBe(true);
    expect(deep.ch.sources.length).toBe(6); // décaleur : 4 rampes + 2 fondus
    const high = types('high'); expect(high.bq.some((b) => b.type === 'highshelf')).toBe(true);
    const chip = types('chipmunk'); expect(chip.c.made.filter((n) => n.kind === 'delay').length).toBe(2);
    const robot = types('robot'); const osc = robot.c.made.find((n) => n.kind === 'osc'); expect(osc.frequency.value).toBe(55); expect(osc.started).toBe(true);
    expect(robot.bq.some((b) => b.type === 'bandpass')).toBe(true);
    const studio = types('studio'); const comp = studio.c.made.find((n) => n.kind === 'comp'); expect(comp.ratio.value).toBe(4.5); expect(studio.bq.map((b) => b.type)).toEqual(expect.arrayContaining(['highpass', 'lowshelf', 'peaking']));
    const echo = types('echo'); const dl = echo.c.made.find((n) => n.kind === 'delay'); expect(dl.delayTime.value).toBe(0.26); expect(echo.c.made.some((n) => n.kind === 'gain' && n.gain.value === 0.45)).toBe(true);
    const phone = types('phone'); expect(phone.bq.find((b) => b.type === 'highpass').frequency.value).toBe(300); expect(phone.bq.find((b) => b.type === 'lowpass').frequency.value).toBe(3000); expect(phone.c.made.some((n) => n.kind === 'shaper')).toBe(true);
  });
  it('courbes du décaleur de hauteur (rampes et fondu)', () => {
    const d = VFX.delayCurve(100, 150, false); expect(d[0]).toBe(0); expect(d[99]).toBeCloseTo(0.99, 2); expect(d[120]).toBe(0);
    const u = VFX.delayCurve(100, 150, true); expect(u[0]).toBeCloseTo(100 / 150, 5); expect(u[99]).toBeGreaterThan(0);
    const f = VFX.fadeCurve(100, 20, 150); expect(f[0]).toBe(0); expect(f[50]).toBe(1); expect(f[99]).toBeLessThan(0.3); expect(f[130]).toBe(0);
  });
  it('encodeur WAV : en-tête RIFF/WAVE PCM 16 bits mono valide, échantillons bornés', () => {
    const s = new Float32Array([0, 0.5, -0.5, 1, -1, 2, -2]); const buf = VFX.encodeWAV(s, 24000); const v = new DataView(buf);
    const str = (o, n) => String.fromCharCode(...new Uint8Array(buf, o, n));
    expect(buf.byteLength).toBe(44 + s.length * 2);
    expect(str(0, 4)).toBe('RIFF'); expect(str(8, 4)).toBe('WAVE'); expect(str(12, 4)).toBe('fmt '); expect(str(36, 4)).toBe('data');
    expect(v.getUint32(4, true)).toBe(36 + s.length * 2); expect(v.getUint16(20, true)).toBe(1); expect(v.getUint16(22, true)).toBe(1);
    expect(v.getUint32(24, true)).toBe(24000); expect(v.getUint32(28, true)).toBe(48000); expect(v.getUint16(34, true)).toBe(16); expect(v.getUint32(40, true)).toBe(s.length * 2);
    expect(v.getInt16(44 + 2, true)).toBe(16383); expect(v.getInt16(44 + 6, true)).toBe(32767); expect(v.getInt16(44 + 8, true)).toBe(-32768); expect(v.getInt16(44 + 10, true)).toBe(32767);
    const n = VFX.normalize(new Float32Array([0.3, -0.5])); expect(Math.max(...n.map(Math.abs))).toBeCloseTo(0.89, 2);
  });
  it('le fichier WAV produit est accepté par le serveur comme message vocal', async () => {
    const ATT = (await import('../src/attachments.js')).default;
    const wav = Buffer.from(VFX.encodeWAV(new Float32Array(2400).map((_, i) => Math.sin(i / 5) * 0.3), 24000));
    expect(ATT.classify(wav, { kind: 'voice', name: 'vocal-robot.wav', type: 'audio/wav' })).toMatchObject({ ok: true, kind: 'voice', mime: 'audio/wav' });
  });
});

describe('Filtres d’image du Live : 8 filtres + synchronisation Socket.IO', () => {
  it('8 filtres CSS exacts, mêmes identifiants côté serveur', () => {
    const win = {}; const ctx = { window: win, document: { readyState: 'loading', addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], documentElement: { lang: 'fr' } }, localStorage: { getItem: () => null, setItem() {} }, setInterval() {}, console };
    vm.runInNewContext(read('public/live-fx.js'), ctx);
    const F = win.LiveFX.FILTERS;
    expect(F.map((f) => f.id)).toEqual(watineMod.LIVE_FILTERS);
    const css = Object.fromEntries(F.map((f) => [f.fr, f.css]));
    expect(css).toEqual({ Naturel: 'none', 'Éclat': 'brightness(1.08) contrast(1.05) saturate(1.16)', Chaud: 'sepia(0.24) saturate(1.38) brightness(1.05)', 'Cinéma': 'contrast(1.22) saturate(0.86) brightness(0.95)',
      'Noir & Blanc': 'grayscale(1) contrast(1.15)', 'Néon Rose': 'hue-rotate(-18deg) saturate(1.55) contrast(1.1) brightness(1.04)', 'Rétro': 'sepia(0.55) contrast(1.08) brightness(0.96)', Froid: 'hue-rotate(15deg) saturate(1.18) brightness(1.03) contrast(1.06)' });
    for (const f of F) expect(f.ar.length).toBeGreaterThan(1);
    expect(win.LiveFX.cssOf('bw')).toBe('grayscale(1) contrast(1.15)'); expect(win.LiveFX.cssOf('??')).toBe('none');
  });
  let server, base;
  const users = new Map([[1, { id: 1, pseudo: 'le watine', role: 'user', coins: 100, xp: 0 }], [2, { id: 2, pseudo: 'abdoulaye', role: 'user', coins: 100, xp: 0 }], [3, { id: 3, pseudo: 'albadawiya', role: 'user', coins: 100, xp: 0 }]]);
  beforeAll(async () => {
    const app = express(); app.use(express.json()); server = http.createServer(app); const io = new Server(server);
    const w = watineMod.attachWatine({ app, io, q: async () => ({ rows: [] }), auth: (req, res, next) => next(), wrap: (f) => f, fail: (res, s, e) => res.status(s).json({ error: e }), L, presence: { isOnline: () => true }, pool: null });
    io.use((s, next) => { s.data.uid = Number(s.handshake.auth.token); next(); });
    io.on('connection', (s) => { const guard = (fn) => async (data, ack) => { const reply = typeof ack === 'function' ? ack : () => {}; await fn({ ...users.get(s.data.uid) }, data || {}, reply); }; w.onSocket(s, s.data.uid, guard); });
    await new Promise((r) => server.listen(0, r)); base = 'http://127.0.0.1:' + server.address().port;
  });
  afterAll(() => server && server.close());
  const sock = (tok) => new Promise((res, rej) => { const s = ioc(base, { auth: { token: tok }, transports: ['websocket'], forceNew: true }); s.on('connect', () => res(s)); s.on('connect_error', rej); });
  const emit = (s, ev, data) => new Promise((res) => s.emit(ev, data, res));
  const next = (s, ev) => new Promise((res) => s.once(ev, res));
  it('live:filter → diffusé à tout le salon, mémorisé pour les retardataires, filtre inconnu = none', async () => {
    const a = await sock('1'); const b = await sock('2');
    const st = await emit(a, 'live:start', { title: 'Filtres' }); const id = st.live.id;
    await emit(b, 'live:join', { id });
    const got = next(b, 'live:filter');
    expect(await emit(a, 'live:filter', { id, filter: 'neon' })).toEqual({ ok: true, filter: 'neon' });
    expect(await got).toEqual({ id, sid: st.self, filter: 'neon' });
    const c = await sock('3'); const jc = await emit(c, 'live:join', { id });
    expect(jc.members.find((m) => m.sid === st.self).filter).toBe('neon'); // retardataire
    expect(jc.members.find((m) => m.sid === jc.self).filter).toBe('none');
    expect(await emit(a, 'live:filter', { id, filter: '<script>' })).toEqual({ ok: true, filter: 'none' });
    expect((await emit(c, 'live:filter', { id: 'L-inexistant', filter: 'bw' })).error).toBe('live_not_found');
    a.close(); b.close(); c.close();
  });
});

describe('Interface : panneau Effets du Live (Image / Voix) et changeur de voix des vocaux', () => {
  const html = read('public/index.html'); const fx = read('public/live-fx.js'); const cm = read('public/chat-media.js'); const sw = read('public/sw.js'); const css = read('public/style.css');
  it('bouton ✨ lrFilter dans la barre du Live + panneau avec onglets Image et Voix', () => {
    const side = html.slice(html.indexOf('class="lr-side"'), html.indexOf('id="lrFxPanel"'));
    expect(side).toContain('id="lrFilter"');
    for (const s of ['id="lrFxPanel"', 'data-fxtab="image"', 'data-fxtab="voice"', 'id="lrFxList"', 'id="lrFxClose"']) expect(html).toContain(s);
    for (const s of ["sock.emit('live:filter'", "sock.on('live:filter'", 'm.filter', 't.video.style.filter', 't.img.style.filter', 'fx-on', "'Image'", "'Voix'", "'الصورة'", "'الصوت'"]) expect(fx).toContain(s);
  });
  it('voix du Live : micro traité par Web Audio et piste WebRTC remplacée, restaurée en « Normale »', () => {
    for (const s of ['createLiveProcessor(raw, myVoice)', 's.replaceTrack(to)', 'swapTrack(f.proc.track, f.raw)', "myVoice === 'normal'", 'salon:close']) expect(fx).toContain(s);
    const v = read('public/voice-fx.js'); for (const s of ['createMediaStreamDestination()', 'createMediaStreamSource', 'OfflineAudioContext', 'startRendering()', "type: 'audio/wav'"]) expect(v).toContain(s);
  });
  it('vocaux : sélecteur 8 voix dans l’aperçu, pastille voix dans la barre d’enregistrement, envoi de la voix transformée', () => {
    for (const s of ["row.id = 'pvVoices'", "'pv-voice-chip'", "vpill.id = 'recVoice'", 'VFX().transformBlob(item.orig.blob, want)', 'if (item.processing) await item.processing;', "applyVoice(item, voicePref)", "localStorage.setItem('wa_voice'"]) expect(cm).toContain(s);
    expect(cm.indexOf('applyVoice(item, voicePref)')).toBeLessThan(cm.indexOf("const s = $('#pvSend'); if (s) s.click();"));
  });
  it('scripts chargés et mis en cache (SW v18), styles présents', () => {
    expect(sw).toContain("const CACHE = 'watine-v23'"); expect(sw).toContain("'/voice-fx.js'"); expect(sw).toContain("'/live-fx.js'");
    const boot = read('public/boot-loader.js'); expect(boot.indexOf('/voice-fx.js')).toBeLessThan(boot.indexOf('/chat-media.js')); expect(read('public/lazy-features.js')).toContain('/live-fx.js');
    for (const s of ['.lr-fx-panel {', '.fx-chip.on .fx-swatch', '.pv-voice-chip.on', '.rec-voice {', '.lr-fx.fx-on .fx-dot']) expect(css).toContain(s);
  });
});

describe('Live — voix des participants qui rejoignent (relais audio PCM, autoplay, micro)', () => {
  it('serveur : live:audio relaie les trames PCM aux membres du salon (volatile, taille bornée)', () => {
    const srv = read('src/watine.js');
    expect(srv).toContain("socket.on('live:audio'");
    expect(srv).toContain('buf.length > 32768');
    expect(srv).toContain(".volatile.emit('live:audio'");
  });

  it('client : salon.js charge /api/ice via window.WA, accumule les pistes, gère le déblocage autoplay et le relais audio temps réel', () => {
    const sal = read('public/salon.js');
    expect(sal).not.toContain('WA().api');
    expect(sal).toContain('window.WA && window.WA.api');
    expect(sal).toContain('function startAudioRelay()');
    expect(sal).toContain('function onRelayAudio(');
    expect(sal).toContain('function unlockAudio()');
    expect(sal).toContain('tile-unmute');
    expect(sal).toContain('t.rtcStream');
    expect(sal).toContain('if (!curTrack || !curTrack.enabled');
    const fx = read('public/live-fx.js');
    expect(fx).toContain('window.Salon.refreshRelayAudio()');
  });
});
