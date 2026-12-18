import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import vm from 'node:vm';
import VFX from '../public/voice-fx.js';

const read = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');

// ---------- mini-DOM suffisant pour exécuter public/calls.js ----------
function makeDom() {
  const listeners = new Map();
  class Ev { constructor(type, init = {}) { this.type = type; this.detail = init.detail; this.target = null; } stopPropagation() {} preventDefault() {} }
  class El {
    constructor(tag) { this.tagName = String(tag).toUpperCase(); this.children = []; this.parentNode = null; this.attrs = {}; this.style = {}; this.dataset = {}; this.hidden = false; this.ls = {}; this._text = ''; this.id = ''; this.className = ''; this.scrollTop = 0; }
    get classList() { const self = this; const list = () => self.className.split(/\s+/).filter(Boolean); return { add: (...c) => { self.className = [...new Set([...list(), ...c])].join(' '); }, remove: (...c) => { self.className = list().filter((x) => !c.includes(x)).join(' '); }, toggle: (c, on) => { const has = list().includes(c); const want = on === undefined ? !has : !!on; if (want && !has) self.classList.add(c); if (!want && has) self.classList.remove(c); return want; }, contains: (c) => list().includes(c) }; }
    get firstChild() { return this.children[0] || null; } get lastChild() { return this.children[this.children.length - 1] || null; }
    get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }
    set textContent(v) { for (const c of this.children) c.parentNode = null; this.children = []; this._text = v == null ? '' : String(v); }
    set innerHTML(v) { this.textContent = ''; this._html = v; } get innerHTML() { return this._html || ''; }
    appendChild(c) { if (c.parentNode) c.parentNode.removeChild(c); c.parentNode = this; this.children.push(c); return c; }
    append(...cs) { for (const c of cs) this.appendChild(typeof c === 'string' ? Object.assign(new El('#text'), { _text: c }) : c); }
    removeChild(c) { this.children = this.children.filter((x) => x !== c); c.parentNode = null; return c; }
    remove() { if (this.parentNode) this.parentNode.removeChild(this); }
    contains(n) { while (n) { if (n === this) return true; n = n.parentNode; } return false; }
    setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'class') this.className = String(v); if (k === 'id') this.id = String(v); }
    getAttribute(k) { return this.attrs[k] ?? null; } removeAttribute(k) { delete this.attrs[k]; }
    addEventListener(t, fn) { (this.ls[t] = this.ls[t] || []).push(fn); } removeEventListener(t, fn) { this.ls[t] = (this.ls[t] || []).filter((x) => x !== fn); }
    dispatchEvent(e) { e.target = e.target || this; let n = this; while (n) { for (const fn of (n.ls && n.ls[e.type]) || []) fn(e); n = n.parentNode; } return true; }
    click() { this.dispatchEvent(new Ev('click')); }
    play() { return Promise.resolve(); } pause() {} setPointerCapture() {} focus() { doc.activeElement = this; } blur() { if (doc.activeElement === this) doc.activeElement = doc.body; }
    get paused() { return false; } get offsetWidth() { return 60; } get offsetLeft() { return 0; } get offsetTop() { return 0; }
    matches(sel) { return sel.split(',').some((s) => matchOne(this, s.trim())); }
    querySelectorAll(sel) { const out = []; const walk = (n) => { for (const c of n.children) { if (c.matches(sel)) out.push(c); walk(c); } }; walk(this); return out; }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  }
  function simple(el, s) {
    const m = s.match(/^([a-zA-Z]*)((?:[#.][\w-]+|\[[^\]]+\])*)$/); if (!m) return false;
    if (m[1] && el.tagName !== m[1].toUpperCase()) return false;
    for (const part of m[2].match(/[#.][\w-]+|\[[^\]]+\]/g) || []) {
      if (part[0] === '#' && el.id !== part.slice(1)) return false;
      if (part[0] === '.' && !el.classList.contains(part.slice(1))) return false;
      if (part[0] === '[') { const [, k, v] = part.match(/^\[([\w-]+)(?:="?([^"\]]*)"?)?\]$/) || []; const val = k && k.startsWith('data-') ? el.dataset[k.slice(5)] : el.attrs[k]; if (v === undefined ? val === undefined : String(val) !== v) return false; }
    }
    return true;
  }
  function matchOne(el, sel) { const parts = sel.split(/\s+/); if (!simple(el, parts.pop())) return false; let n = el.parentNode; while (parts.length && n) { if (n.tagName && simple(n, parts[parts.length - 1])) parts.pop(); n = n.parentNode; } return !parts.length; }
  const doc = new El('#document');
  doc.body = new El('body'); doc.documentElement = new El('html'); doc.appendChild(doc.documentElement); doc.documentElement.appendChild(doc.body);
  doc.readyState = 'complete'; doc.visibilityState = 'visible'; doc.activeElement = doc.body;
  doc.createElement = (t) => new El(t); doc.createElementNS = (ns, t) => new El(t);
  for (const [id, tag] of [['callVoiceBtn', 'button'], ['callVideoBtn', 'button'], ['main', 'div'], ['composer', 'form'], ['msgInput', 'textarea']]) { const e = new El(tag); e.id = id; doc.body.appendChild(e); }
  const win = { listeners, addEventListener(t, fn) { (listeners.get(t) || listeners.set(t, []).get(t)).push(fn); }, dispatchEvent(e) { for (const fn of listeners.get(e.type) || []) fn(e); return true; }, innerWidth: 390, innerHeight: 844 };
  return { doc, win, El, Ev };
}

function makeTrack(kind, label) { return { kind, id: kind + Math.random().toString(36).slice(2), label: label || kind, enabled: true, readyState: 'live', muted: false, stopped: false, stop() { this.stopped = true; this.readyState = 'ended'; } }; }
class FakeStream { constructor(tracks = []) { this.tracks = [...tracks]; } getTracks() { return [...this.tracks]; } getAudioTracks() { return this.tracks.filter((t) => t.kind === 'audio'); } getVideoTracks() { return this.tracks.filter((t) => t.kind === 'video'); } addTrack(t) { this.tracks.push(t); } removeTrack(t) { this.tracks = this.tracks.filter((x) => x !== t); } }
const pcs = [];
class FakePC {
  constructor() { this.trs = []; this.closed = false; this.signalingState = 'stable'; pcs.push(this); }
  addTrack(track) { const sender = { track, replaced: [], replaceTrack(t) { this.replaced.push(t); this.track = t; return Promise.resolve(); } }; this.trs.push({ sender, receiver: { track: makeTrack(track.kind) }, direction: 'sendrecv' }); return sender; }
  getTransceivers() { return this.trs; } getSenders() { return this.trs.map((t) => t.sender); }
  close() { this.closed = true; } setLocalDescription() { this.localDescription = { type: 'answer', sdp: 'x' }; return Promise.resolve(); } setRemoteDescription(d) { this.remoteDescription = d; return Promise.resolve(); } addIceCandidate() { return Promise.resolve(); } restartIce() {}
}

function boot() {
  pcs.length = 0;
  const { doc, win, Ev } = makeDom();
  const sock = { id: 'sA', connected: true, handlers: {}, emitted: [], on(ev, fn) { this.handlers[ev] = fn; }, emit(ev, data, cb) { this.emitted.push([ev, data]); const r = sock.reply[ev]; if (cb) setTimeout(() => cb(typeof r === 'function' ? r(data) : r || {}), 0); }, reply: {} };
  const disposed = [];
  const voiceFx = { ...VFX, createLiveProcessor(raw, id) { const track = makeTrack('audio', 'fx-' + id); return { id, track, ctx: {}, dispose() { disposed.push(id); track.stop(); } }; } };
  const media = []; const toasts = [];
  const ctx = {
    window: null, document: doc, console, setTimeout, clearTimeout, setInterval, clearInterval, Promise, Map, Set, Date, Math, JSON, String, Number, Object, Array, Error, CustomEvent: Ev, Event: Ev,
    localStorage: { getItem: () => null, setItem() {} },
    navigator: { mediaDevices: { getUserMedia: async (c) => { const s = new FakeStream([makeTrack('audio')].concat(c.video ? [makeTrack('video')] : [])); media.push(s); return s; } } },
    RTCPeerConnection: FakePC, MediaStream: FakeStream,
  };
  Object.assign(win, { WA: { S: { lang: 'ar', me: { id: 1, pseudo: 'A' }, users: [], current: { id: 7, isDm: true, name: 'B' } }, api: async () => ({}), toast: (m) => toasts.push(m), errText: (e) => e, avatar: () => doc.createElement('div') }, VoiceFX: voiceFx, document: doc, navigator: ctx.navigator, CustomEvent: Ev });
  ctx.window = win; Object.setPrototypeOf(ctx, win);
  vm.createContext(ctx);
  vm.runInContext(read('public/calls.js'), ctx);
  const ev = new Ev('watine:socket', { detail: sock }); for (const fn of doc.ls['watine:socket'] || []) fn(ev);
  return { doc, win, sock, disposed, media, toasts, W: win.WatineCalls, Ev };
}
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const callSummary = (over = {}) => ({ id: 'c1', roomId: 7, video: false, group: false, parts: [{ uid: 1, state: 'joined' }, { uid: 2, state: 'ringing', user: { pseudo: 'B' } }], ...over });

async function activeCall(env) {
  env.sock.reply['call:start'] = { call: callSummary() };
  await env.W.start(env.win.WA.S.current, false); await tick();
  // B répond : A devient actif et crée la connexion vers B
  env.sock.handlers['call:joined']({ id: 'c1', sid: 'sB', uid: 2, user: { pseudo: 'B' }, mic: true, cam: false });
  env.sock.handlers['call:signal']({ id: 'c1', from: 'sB', uid: 2, data: { description: { type: 'offer', sdp: 'o' } } });
  await tick(20);
  return env;
}

describe('Après un appel : nettoyage complet, la conversation n’est jamais bloquée', () => {
  for (const [name, end] of [
    ['raccrocher', (e) => e.W.hangup()],
    ['annuler pendant la sonnerie', (e) => e.W.hangup()],
    ['fin par le correspondant (call:ended)', (e) => e.sock.handlers['call:ended']({ id: 'c1', status: 'done', durationMs: 5000 })],
    ['refus (call:ended declined)', (e) => e.sock.handlers['call:ended']({ id: 'c1', status: 'declined' })],
    ['sans réponse / délai dépassé', (e) => e.sock.handlers['call:ended']({ id: 'c1', status: 'missed' })],
  ]) {
    it(name + ' → écran d’appel caché, body sans in-call, micro libéré, événement watine:call-end, nouvel appel possible', async () => {
      const env = boot(); let ended = 0; env.win.addEventListener('watine:call-end', () => ended++);
      if (name.startsWith('annuler')) { env.sock.reply['call:start'] = { call: callSummary() }; await env.W.start(env.win.WA.S.current, false); await tick(); }
      else await activeCall(env);
      expect(env.doc.body.classList.contains('in-call')).toBe(true);
      end(env); await tick();
      const ui = env.doc.querySelector('#callUI');
      expect(env.W.current).toBe(null);
      expect(ui.hidden).toBe(true); expect(ui.children.length).toBe(0);
      expect(env.doc.body.classList.contains('in-call')).toBe(false);
      expect(env.doc.querySelector('#callBubble').hidden).toBe(true);
      expect(env.doc.querySelector('.call-voice-sheet')).toBe(null); expect(env.doc.querySelector('.call-add')).toBe(null);
      expect(env.media.every((s) => s.getTracks().every((t) => t.stopped))).toBe(true);
      expect(pcs.length).toBeGreaterThan(name.startsWith('annuler') ? -1 : 0); expect(pcs.filter((p) => !p.closed).length).toBe(0);
      expect(ended).toBeGreaterThan(0);
      env.sock.reply['call:start'] = { call: callSummary({ id: 'c2' }) };
      await env.W.start(env.win.WA.S.current, true); await tick();
      expect(env.W.current && env.W.current.id).toBe('c2');
      env.W.hangup(); await tick();
    });
  }
  it('appel entrant refusé → plus rien à l’écran', async () => {
    const env = boot();
    env.sock.handlers['call:incoming'](callSummary({ id: 'c9' })); await tick();
    expect(env.doc.querySelector('#callUI').hidden).toBe(false);
    env.W.decline(); await tick();
    expect(env.doc.querySelector('#callUI').hidden).toBe(true); expect(env.doc.body.classList.contains('in-call')).toBe(false);
  });
});

describe('Appels : changeur de voix (8 voix, temps réel, replaceTrack)', () => {
  it('bouton « الصوت » doré dans les commandes, panneau avec les 8 voix', async () => {
    const env = await activeCall(boot());
    const b = env.doc.querySelector('.cbtn.voice'); expect(b).toBeTruthy();
    expect(b.getAttribute('aria-label')).toBe('الصوت');
    b.click(); await tick();
    const chips = env.doc.querySelectorAll('.call-voice-sheet [data-voice]');
    expect(chips.map((c) => c.dataset.voice)).toEqual(['normal', 'deep', 'high', 'chipmunk', 'robot', 'studio', 'echo', 'phone']);
    env.W.hangup(); await tick();
  });
  it('choisir une voix remplace la piste audio sur toutes les connexions, garde le muet ; Normale restaure le micro brut ; tout est libéré à la fin', async () => {
    const env = await activeCall(boot());
    const C = env.W.current; const raw = C.local.getAudioTracks()[0];
    const pr = [...C.peers.values()][0]; expect(pr).toBeTruthy();
    const sender = pr.pc.getSenders().find((s) => s.track && s.track.kind === 'audio'); expect(sender.track).toBe(raw);
    env.doc.querySelector('.cbtn.voice').click(); await tick();
    env.doc.querySelector('.call-voice-sheet [data-voice="robot"]').click(); await tick();
    expect(C.voice).toBe('robot'); expect(sender.track.label).toBe('fx-robot'); expect(sender.track).not.toBe(raw);
    expect(env.doc.querySelector('.cbtn.voice').classList.contains('on')).toBe(true);
    // muet préservé sur la piste traitée
    env.doc.querySelector('.cbtn.mic').click(); await tick();
    expect(sender.track.enabled).toBe(false); expect(raw.enabled).toBe(false);
    env.doc.querySelector('.cbtn.mic').click(); await tick();
    expect(sender.track.enabled).toBe(true);
    // changement de voix : l'ancien traitement est libéré
    env.W.setVoice('echo'); await tick();
    expect(sender.track.label).toBe('fx-echo'); expect(env.disposed).toContain('robot');
    // un nouveau participant reçoit directement la voix choisie
    env.sock.handlers['call:joined']({ id: 'c1', sid: 'sC', uid: 3, user: { pseudo: 'C' }, mic: true, cam: false });
    env.sock.handlers['call:signal']({ id: 'c1', from: 'sC', uid: 3, data: { description: { type: 'offer', sdp: 'o' } } }); await tick(20);
    const prC = C.peers.get('sC'); expect(prC.pc.getSenders().length).toBe(1); expect(prC.pc.getSenders().find((s) => s.track.kind === 'audio').track.label).toBe('fx-echo');
    // Normale → micro brut
    env.W.setVoice('normal'); await tick();
    expect(sender.track).toBe(raw); expect(C.fx).toBe(null); expect(env.disposed).toContain('echo');
    // fin d'appel avec une voix active : contexte audio libéré
    env.W.setVoice('deep'); await tick();
    env.W.hangup(); await tick();
    expect(env.disposed).toContain('deep');
  });
});

describe('Messagerie mobile : barre de saisie toujours visible au-dessus de la navigation (historique long)', () => {
  const css = read('public/style.css'); const app = read('public/app.js');
  it('cause racine corrigée : rangée de grille bornée et liste des messages rétrécissable', () => {
    expect(css).toMatch(/\.main \{ grid-template-rows: minmax\(0, 1fr\); \}/);
    expect(css).toMatch(/\.sidebar, \.chat \{ min-height: 0; \}/);
    expect(css).toMatch(/\.chat > \.messages \{ flex: 1 1 auto; min-height: 0; padding-bottom: \.9rem;/);
    expect(css).toMatch(/\.chat > \.composer[^{]*\{ flex: none; \}/);
  });
  it('mobile : #main en position fixe, bas = --wa-main-bottom (mesuré), sous la navigation en z-index, indépendant de 100dvh', () => {
    const tail = css.slice(css.indexOf('Messagerie mobile : barre de navigation TOUJOURS visible'));
    expect(tail).toMatch(/#main:not\(\[hidden\]\),\s*body\[data-tab="messages"\] #main,\s*body\[data-tab="messages"\] #main\.in-chat \{\s*position: fixed;/);
    expect(tail).toContain('bottom: var(--wa-main-bottom, calc(96px + env(safe-area-inset-bottom)))');
    expect(tail).not.toMatch(/#main[^{]*\{[^}]*100dvh/);
    const z = Number((tail.match(/position: fixed; left: 0; right: 0; height: auto; z-index: (\d+)/) || [])[1]);
    const nav = Number((css.match(/\n\.wnav \{[^}]*z-index: (\d+)/) || [])[1]); expect(z).toBeLessThan(nav);
  });
  it('JS : bas calculé depuis la navigation (bottom calculé + hauteur + espace), clavier, recalage en fin d’appel', () => {
    const blk = app.slice(app.indexOf('zone de conversation ancrée'), app.indexOf('window.WA = {'));
    expect(blk).toContain("parseFloat(getComputedStyle(nav).bottom)"); expect(blk).toContain('nav.offsetHeight + GAP');
    expect(blk).toContain("'--wa-main-bottom'"); expect(blk).toContain("bottom = kb + 6");
    expect(blk).toContain("'watine:call-end'"); expect(blk).toMatch(/\['#main', '#chat'\]/);
  });
  it('service worker v19', () => { expect(read('public/sw.js')).toContain("const CACHE = 'watine-v22'"); });
});

describe('Appels fiables : statut honnête, anti-double-clic, relais média autorisé, écouteurs synchrones', () => {
  it('src/app.js enregistre les écouteurs Socket.IO de façon synchrone (aucun await avant calls.onSocket)', () => {
    const srv = read('src/app.js');
    const idx = srv.indexOf("io.on('connection'");
    expect(idx).toBeGreaterThan(0);
    const line = srv.slice(idx, srv.indexOf('\n', idx));
    expect(line).not.toContain('async');
    const body = srv.slice(idx, srv.indexOf("socket.on('msg:send'", idx));
    expect(body).not.toMatch(/\bawait\s+q\(/);
  });

  it('statut honnête : affiche « جارٍ الربط… » tant que le média n’est pas connecté, puis le minuteur dès que WebRTC ou le relais connecte', async () => {
    const env = await activeCall(boot());
    const C = env.W.current;
    // Aucun média connecté encore -> pas de faux minuteur
    expect(C.connectedAt).toBe(null);
    const stBefore = env.doc.querySelector('.call-state');
    expect(stBefore && stBefore.textContent).toBe('جارٍ الربط…');
    // Bascule sur le relais autorisé -> connecté honnêtement + badge مرحّل
    env.sock.handlers['call:relay-state']({ id: 'c1', from: 'sB', uid: 2, active: true });
    await tick();
    expect(C.connectedAt).toBeGreaterThan(0);
    expect(env.doc.querySelector('.call-mode-badge')?.textContent).toBe('مرحّل');
    expect(env.doc.querySelector('.call-state')?.textContent).toMatch(/^\d+:\d\d$/);
    env.W.hangup(); await tick();
  });

  it('anti-double-clic sur Répondre : un second clic pendant getMedia n’émet pas un deuxième call:accept', async () => {
    const env = boot();
    env.sock.reply['call:accept'] = { ok: true, call: callSummary({ answeredAt: new Date().toISOString() }), peers: [], self: 'sA' };
    env.sock.handlers['call:incoming'](callSummary({ id: 'c77' })); await tick();
    const p1 = env.W.accept(false);
    const p2 = env.W.accept(false);
    await Promise.all([p1, p2]); await tick();
    const accepts = env.sock.emitted.filter(([ev]) => ev === 'call:accept');
    expect(accepts.length).toBe(1);
    env.W.hangup(); await tick();
  });

  it('relais serveur : call:relay-audio et call:relay-video présents, .call-audios jamais en hidden/display:none, push ?call= prioritaire', () => {
    const srvCalls = read('src/calls.js');
    expect(srvCalls).toContain("socket.on('call:relay-audio'");
    expect(srvCalls).toContain("socket.on('call:relay-video'");
    expect(srvCalls).toContain("socket.on('call:relay-state'");
    const cliCalls = read('public/calls.js');
    expect(cliCalls).not.toContain('audios.hidden = true');
    const pc = read('public/push-client.js');
    expect(pc).toContain('if (hasCall) openTarget(location.href)');
  });
});
