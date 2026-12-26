import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import vm from 'node:vm';
import jwt from 'jsonwebtoken';
import ATT from '../src/attachments.js';
import appMod from '../src/app.js';

const read = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const B = (...parts) => Buffer.concat(parts.map((p) => (typeof p === 'string' ? Buffer.from(p, 'latin1') : Buffer.from(p))));
const pad = (b, n = 64) => Buffer.concat([b, Buffer.alloc(n)]);
const WEBM = pad(B([0x1a, 0x45, 0xdf, 0xa3]));
const M4A = pad(B([0, 0, 0, 0x20], 'ftypM4A ', [0, 0, 0, 0]));
const MP4 = pad(B([0, 0, 0, 0x20], 'ftypisom', [0, 0, 0, 0]));
const PNG = pad(B([0x89], 'PNG', [0x0d, 0x0a, 0x1a, 0x0a]));
const MP3 = pad(B('ID3', [3, 0, 0]));
const PDF = pad(B('%PDF-1.7\n'));
const ZIP = pad(B([0x50, 0x4b, 3, 4]));

describe('Pièces jointes — validation serveur (signature + extension)', () => {
  it('vocal (webm/opus Android, mp4 iOS, ogg) → kind voice, MIME audio', () => {
    expect(ATT.classify(WEBM, { kind: 'voice', name: 'vocal.webm', type: 'audio/webm;codecs=opus' })).toMatchObject({ ok: true, kind: 'voice', mime: 'audio/webm' });
    expect(ATT.classify(M4A, { kind: 'voice', name: 'v.m4a', type: 'audio/mp4' })).toMatchObject({ ok: true, kind: 'voice', mime: 'audio/mp4' });
    expect(ATT.classify(MP4, { kind: 'voice', type: 'audio/mp4' })).toMatchObject({ ok: true, kind: 'voice', mime: 'audio/mp4' });
    expect(ATT.classify(pad(B('OggS')), { kind: 'voice' })).toMatchObject({ ok: true, kind: 'voice', mime: 'audio/ogg' });
    expect(ATT.classify(PDF, { kind: 'voice', name: 'x.pdf' })).toMatchObject({ ok: false, error: 'file_type' });
  });
  it('photo, vidéo, musique, documents acceptés avec le bon type', () => {
    expect(ATT.classify(PNG, { kind: 'image', name: 'p.png' })).toMatchObject({ ok: true, kind: 'image', mime: 'image/png' });
    expect(ATT.classify(MP4, { kind: 'video', name: 'clip.mp4', type: 'video/mp4' })).toMatchObject({ ok: true, kind: 'video', mime: 'video/mp4' });
    expect(ATT.classify(WEBM, { name: 'c.webm', type: 'video/webm' })).toMatchObject({ ok: true, kind: 'video', mime: 'video/webm' });
    expect(ATT.classify(pad(B([0, 0, 0, 0x14], 'ftypqt  '))), { name: 'IMG.MOV' }).toBeTruthy();
    expect(ATT.classify(MP3, { kind: 'audio', name: 'chanson.mp3' })).toMatchObject({ ok: true, kind: 'audio', mime: 'audio/mpeg' });
    expect(ATT.classify(pad(B('fLaC')), { kind: 'audio', name: 'a.flac' })).toMatchObject({ ok: true, kind: 'audio', mime: 'audio/flac' });
    expect(ATT.classify(pad(B('RIFF', [0, 0, 0, 0], 'WAVE')), { kind: 'audio', name: 'a.wav' })).toMatchObject({ ok: true, mime: 'audio/wav' });
    expect(ATT.classify(PDF, { kind: 'doc', name: 'Contrat été.pdf' })).toMatchObject({ ok: true, kind: 'doc', mime: 'application/pdf', name: 'Contrat été.pdf' });
    expect(ATT.classify(ZIP, { kind: 'doc', name: 'rapport.docx' })).toMatchObject({ ok: true, kind: 'doc', mime: expect.stringContaining('wordprocessingml') });
    expect(ATT.classify(ZIP, { kind: 'doc', name: 'tab.xlsx' }).mime).toContain('spreadsheetml');
    expect(ATT.classify(ZIP, { kind: 'doc', name: 'photos.zip' })).toMatchObject({ ok: true, mime: 'application/zip' });
    expect(ATT.classify(pad(B([0xd0, 0xcf, 0x11, 0xe0])), { kind: 'doc', name: 'vieux.doc' })).toMatchObject({ ok: true, mime: 'application/msword' });
    expect(ATT.classify(pad(B('Rar!', [0x1a, 7, 0])), { kind: 'doc', name: 'a.rar' })).toMatchObject({ ok: true, mime: 'application/vnd.rar' });
    expect(ATT.classify(Buffer.from('nom;age\nAli;30\n'), { kind: 'doc', name: 'liste.csv' })).toMatchObject({ ok: true, mime: expect.stringContaining('text/csv') });
    expect(ATT.classify(Buffer.from('مرحبا بالعائلة'), { kind: 'doc', name: 'note.txt' })).toMatchObject({ ok: true, mime: expect.stringContaining('text/plain') });
  });
  it('types dangereux refusés : HTML / SVG / JS / exécutables / zip déguisé / texte avec <script>', () => {
    for (const [buf, name] of [[Buffer.from('<svg onload=alert(1)>'), 'x.svg'], [Buffer.from('<html><script>alert(1)<\/script>'), 'page.html'], [Buffer.from('alert(1)'), 'a.js'],
      [pad(B('MZ', [0x90, 0])), 'setup.exe'], [ZIP, 'evil.exe'], [ZIP, 'pas-un-doc.apk'], [Buffer.from('<script>alert(1)<\/script>'), 'note.txt'], [PNG, 'image.svg'], [Buffer.from('hello'), 'readme']]) {
      expect(ATT.classify(buf, { kind: 'doc', name }).ok, name).toBe(false);
    }
    expect(ATT.classify(Buffer.alloc(0), {})).toMatchObject({ ok: false, error: 'empty_file' });
    expect(ATT.classify(Buffer.alloc(ATT.MAX_BYTES + 1), { kind: 'doc', name: 'gros.pdf' })).toMatchObject({ ok: false, error: 'file_too_large' });
    expect(ATT.MAX_BYTES).toBe(25 * 1024 * 1024);
  });
  it('Range (lecture iOS) et Content-Disposition sûr', () => {
    expect(ATT.parseRange('bytes=0-99', 1000)).toEqual({ start: 0, end: 99 });
    expect(ATT.parseRange('bytes=500-', 1000)).toEqual({ start: 500, end: 999 });
    expect(ATT.parseRange('bytes=-100', 1000)).toEqual({ start: 900, end: 999 });
    expect(ATT.parseRange('bytes=2000-', 1000)).toBe('invalid');
    expect(ATT.parseRange('items=1-2', 1000)).toBeNull();
    const d = ATT.disposition('doc', 'Rapport "final" <x>.pdf');
    expect(d).toMatch(/^attachment; filename="[^"<>]*"; filename\*=UTF-8''/); expect(d).not.toMatch(/<|>/);
    expect(ATT.disposition('voice', 'vocal.webm')).toMatch(/^inline;/);
  });
});

// ---------- route HTTP réelle (faux Postgres en mémoire) ----------
function fakePool() {
  const media = new Map(); let seq = 0;
  const users = new Map([[1, { id: 1, pseudo: 'abdoulaye', role: 'user', banned: false }]]);
  const query = async (sql, p = []) => {
    if (/from wanasa\.users where id=\$1/.test(sql)) return { rows: users.has(Number(p[0])) ? [users.get(Number(p[0]))] : [], rowCount: users.has(Number(p[0])) ? 1 : 0 };
    if (/insert into wanasa\.media \(user_id, mime, size, data, name, kind, duration_ms\)/.test(sql)) { const id = '00000000-0000-4000-8000-' + String(++seq).padStart(12, '0'); media.set(id, { user_id: p[0], mime: p[1], size: p[2], data: p[3], name: p[4], kind: p[5], duration_ms: p[6] }); return { rows: [{ id }], rowCount: 1 }; }
    if (/select mime, size, name, kind from wanasa\.media/.test(sql)) { const m = media.get(p[0]); return { rows: m ? [m] : [], rowCount: m ? 1 : 0 }; }
    if (/substring\(data from \$2 for \$3\)/.test(sql)) { const m = media.get(p[0]); return { rows: [{ chunk: m.data.subarray(p[1] - 1, p[1] - 1 + p[2]) }], rowCount: 1 }; }
    if (/select data from wanasa\.media/.test(sql)) { const m = media.get(p[0]); return { rows: [{ data: m.data }], rowCount: 1 }; }
    return { rows: [], rowCount: 0 };
  };
  return { query, connect: async () => ({ query, release() {} }), media };
}
describe('POST /api/media/file + GET /media/:id (HTTP)', () => {
  let srv, base, pool; const secret = 'test-secret-only-for-vitest-0123456789abcdef'; const tok = jwt.sign({ uid: 1 }, secret);
  beforeAll(async () => {
    pool = fakePool();
    const { server } = appMod.createApp({ pool, jwtSecret: secret, log: { info() {}, warn() {}, error() {} } });
    srv = server; await new Promise((r) => srv.listen(0, r)); base = 'http://127.0.0.1:' + srv.address().port;
  });
  afterAll(() => srv && srv.close());
  const up = (buf, qs, type) => fetch(base + '/api/media/file?' + new URLSearchParams(qs), { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': type || 'application/octet-stream' }, body: buf });
  it('vocal envoyé → stocké en Postgres (kind voice, durée), relu avec Range 206 + nosniff', async () => {
    const audio = Buffer.concat([WEBM, Buffer.alloc(2000, 7)]);
    const r = await up(audio, { kind: 'voice', name: 'vocal.webm', dur: '4200' }, 'audio/webm');
    expect(r.status).toBe(200);
    const j = await r.json(); expect(j).toMatchObject({ kind: 'voice', mime: 'audio/webm', size: audio.length, duration: 4200, url: expect.stringMatching(/^\/media\//) });
    const full = await fetch(base + j.url); expect(full.status).toBe(200);
    expect(full.headers.get('x-content-type-options')).toBe('nosniff'); expect(full.headers.get('accept-ranges')).toBe('bytes');
    expect(Buffer.from(await full.arrayBuffer()).equals(audio)).toBe(true);
    const part = await fetch(base + j.url, { headers: { Range: 'bytes=0-9' } });
    expect(part.status).toBe(206); expect(part.headers.get('content-range')).toBe('bytes 0-9/' + audio.length);
    expect(Buffer.from(await part.arrayBuffer()).equals(audio.subarray(0, 10))).toBe(true);
    expect((await fetch(base + j.url, { headers: { Range: 'bytes=999999-' } })).status).toBe(416);
  });
  it('document → téléchargé en pièce jointe sandboxée ; type dangereux refusé ; sans jeton refusé', async () => {
    const r = await up(PDF, { kind: 'doc', name: 'facture.pdf' }); const j = await r.json(); expect(j.kind).toBe('doc');
    const g = await fetch(base + j.url); expect(g.headers.get('content-disposition')).toMatch(/^attachment;/); expect(g.headers.get('content-security-policy')).toContain('sandbox');
    const bad = await up(Buffer.from('<svg onload=alert(1)>'), { kind: 'doc', name: 'x.svg' }, 'image/svg+xml');
    expect(bad.status).toBe(400); expect((await bad.json()).error).toBe('file_type');
    const anon = await fetch(base + '/api/media/file?kind=doc&name=a.pdf', { method: 'POST', body: PDF }); expect(anon.status).toBe(401);
  });
});

// ---------- client : aperçu obligatoire, enregistreur vocal, lecteurs ----------
const cm = read('public/chat-media.js');
function loadChatMedia(supported = ['audio/mp4']) {
  const win = { MediaRecorder: { isTypeSupported: (t) => supported.includes(t) } };
  const ctx = { window: win, document: { querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, body: { classList: { add() {}, remove() {} } } }, localStorage: { getItem: () => 'fr' }, navigator: {}, URLSearchParams, console };
  vm.runInNewContext(cm, ctx); return win.ChatMedia;
}
describe('Client — vocaux, aperçu avant envoi, lecteurs', () => {
  it('choix automatique du codec : webm/opus → webm → mp4 (iOS) → ogg', () => {
    expect(loadChatMedia(['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4']).pickRecorderMime()).toBe('audio/webm;codecs=opus');
    expect(loadChatMedia(['audio/mp4']).pickRecorderMime()).toBe('audio/mp4');
    expect(loadChatMedia(['audio/ogg']).pickRecorderMime()).toBe('audio/ogg');
    const C = loadChatMedia();
    expect(C.fmtDur(65000)).toBe('1:05'); expect(C.fmtSize(1468006)).toBe('1,4 Mo'); expect(C.fmtSize(2048)).toBe('2 Ko');
    expect(C.kindOfFile({ type: 'image/jpeg', name: 'a.jpg' }, 'media')).toBe('image'); expect(C.kindOfFile({ type: 'video/mp4', name: 'a.mp4' }, 'media')).toBe('video');
    expect(C.kindOfFile({ type: '', name: 'son.m4a' }, 'audio')).toBe('audio'); expect(C.kindOfFile({ type: 'application/pdf', name: 'a.pdf' }, 'doc')).toBe('doc');
    expect(C.kindOfFile({ type: 'image/svg+xml', name: 'x.svg' }, 'media')).toBe('doc');
    expect(C.badgeFor('Rapport.DOCX')).toBe('DOCX'); expect(C.badgeFor('t.xlsx')).toBe('XLS'); expect(C.MAX).toBe(25 * 1024 * 1024);
    expect(C.ACCEPT).toMatchObject({ media: 'image/*,video/*' }); expect(C.ACCEPT.audio).toContain('.flac'); expect(C.ACCEPT.doc).toContain('.pptx');
  });
  it('enregistreur temps réel : MediaRecorder, AnalyserNode (repli animé), minuteur, 🗑️ / ⏹️ aperçu / ➤ envoi direct', () => {
    for (const s of ['new MediaRecorder', 'createAnalyser', 'getByteFrequencyData', "'recCancel'", "'recStop'", "'recSend'", "stopRec('cancel')", "stopRec('preview')", "stopRec('send')", 'rec-dot', 'rec-time', 'rec-wave', 'MAX_REC_MS', 'getTracks().forEach((t) => t.stop())']) expect(cm).toContain(s);
    expect(cm).toMatch(/else bs\.forEach/); // repli sans AnalyserNode
  });
  it('fichier choisi → APERÇU (jamais envoyé directement) avec légende, Annuler, Envoyer, progression, blob: URL', () => {
    const onFile = cm.slice(cm.indexOf('function onFile'), cm.indexOf('// ---------- aperçu'));
    expect(onFile).toContain('showPreview('); expect(onFile).not.toContain('upload('); expect(onFile).toContain('URL.createObjectURL');
    for (const s of ["'pv-img'", "'pv-video'", "'pv-audio'", "'pv-doc'", "'pv-voice'", "cap.id = 'pvCaption'", "cancel.id = 'pvCancel'", "send.id = 'pvSend'", 'pv-progress', 'x.upload.onprogress', "WA().sendMessage(caption, r.id"]) expect(cm).toContain(s);
    expect(cm).toMatch(/v\.playsInline = true/);
  });
  it('bulles : lecteur vocal (play/pause, barres, durée), carte musique, vidéo inline, carte document', () => {
    for (const s of ["'att att-voice'", "'att att-music'", "'att att-video-wrap'", "'att att-doc'", "'vp-btn'", "'vp-wave'", "'vp-time'", "v.preload = 'metadata'", 'att-badge', "'att-dl'"]) expect(cm).toContain(s);
    const app = read('public/app.js');
    expect(app).toContain('window.ChatMedia.renderAttachment(m.attachment, mine)');
    expect(app).toMatch(/function sendMessage\(body, mediaId, localPreview, attachment\)/); expect(app).toMatch(/window\.WA = \{ sendMessage,/);
    expect(app).not.toContain("$('#attachBtn').addEventListener('click', () => $('#fileInput').click())");
  });
  it('composer : 📎 feuille 3 choix, 🎤, aperçu et barre d’enregistrement ; script chargé et mis en cache (SW v13)', () => {
    const html = read('public/index.html');
    for (const id of ['attachBtn', 'micBtn', 'attachSheet', 'sendPreview', 'recBar', 'fileInput', 'msgInput', 'sendBtn', 'composer']) expect(html).toContain('id="' + id + '"');
    for (const k of ['media', 'audio', 'doc']) expect(html).toContain('data-pick="' + k + '"');
    const compHtml = html.slice(html.indexOf('id="composer"'), html.indexOf('id="cannotPost"')); expect(compHtml).not.toMatch(/[📎🎤➤]/); expect(cm).toContain("['#attachBtn', 'clip'], ['#micBtn', 'mic'], ['#sendBtn', 'send']");
    const boot = read('public/boot-loader.js'); expect(boot.indexOf('/app.js')).toBeLessThan(boot.indexOf('/chat-media.js'));
    const sw = read('public/sw.js'); expect(sw).toMatch(/watine-v(?:1[4-9]|2[0-3])/); expect(sw).toContain('/chat-media.js');
  });
  it('CSP : blob: autorisé pour img-src et media-src (aperçus locaux), connexion du micro', () => {
    const src = read('src/app.js'); const csp = src.slice(src.indexOf('const CSP = ['), src.indexOf("].join('; ')"));
    expect(csp).toMatch(/"img-src [^"]*blob:/); expect(csp).toMatch(/"media-src [^"]*blob:/);
    expect(src).toMatch(/microphone=\(self\)/);
  });
});

describe('Interface élégante : navigation en verre dépoli, règle de masquage intacte', () => {
  const css = read('public/style.css');
  it('wnav : blur(18px), pilule active animée, et toujours visible dans une conversation ouverte sur mobile', () => {
    expect(css).toMatch(/\.wnav \{[^}]*backdrop-filter: blur\(18px\)/);
    expect(css).toMatch(/\.wnav button\.active \{[^}]*animation: navPill/);
    expect(css).toMatch(/body\[data-tab="messages"\]\.in-chat-open \.wnav,\s*body\.in-chat-open \.wnav \{ display: flex; \}/);
    for (const s of ['.send-preview {', '.rec-bar {', '.vplayer {', '.att-doc {', '.attach-sheet {', '.user-chip:has(.dot.on) .avatar', '.composer .send {']) expect(css).toContain(s);
  });
  it('les boutons du Live et les 3 comptes restent intacts', () => {
    const html = read('public/index.html'); for (const id of ['lrGames', 'lrDet', 'lrGift', 'lrHeartAR', 'usersStrip']) expect(html).toContain('id="' + id + '"');
    expect(read('src/app.js')).toContain('signup_disabled');
  });
});

describe('Icônes SVG modernes (supprimer, stop, micro, trombone, lecture, téléchargement)', () => {
  const html = read('public/index.html'); const css = read('public/style.css');
  it('plus d’emojis datés dans la barre d’enregistrement, l’aperçu et les lecteurs', () => {
    for (const e of ['🗑️', '🗑', '⏹️', '⏹', '🎤', '📎', '⬇', "'▶'", '❚❚', '✕ ']) expect(cm, e).not.toContain(e);
    const comp = html.slice(html.indexOf('id="attachSheet"'), html.indexOf('id="cannotPost"'));
    expect(comp).not.toMatch(/[📷🎵📄➤]/);
  });
  it('icônes SVG au trait fin (viewBox 0 0 24 24, currentColor) : poubelle, carré stop arrondi, micro, trombone, play/pause, envoi, téléchargement', () => {
    expect(cm).toContain("viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round'");
    expect(cm).toMatch(/trash: '<path d="M3 6h18"\/>/); expect(cm).toContain('<line x1="10" x2="10" y1="11" y2="17"/>');
    expect(cm).toContain("stop: '<rect x=\"6\" y=\"6\" width=\"12\" height=\"12\" rx=\"3\" fill=\"currentColor\" stroke=\"none\"/>'");
    expect(cm).toMatch(/mic: '<rect x="9" y="2" width="6" height="13" rx="3"\/>/);
    for (const k of ['clip:', 'play:', 'pause:', 'send:', 'image:', 'music:', 'doc:', 'download:']) expect(cm).toContain(k);
    expect(cm).toContain("putIcon(cancel, 'trash')"); expect(cm).toContain("putIcon(stop, 'stop')"); expect(cm).toContain("putIcon(send, 'send')");
    expect(cm).toContain("svgIcon(item.kind === 'voice' ? 'trash' : 'x')");
    expect(cm).toContain("putIcon(btn, 'play')"); expect(cm).toContain("putIcon(btn, 'pause')");
    expect(cm).toContain("svgIcon('download')");
  });
  it('style : poubelle rouge douce en verre, stop givré blanc, boutons du composer alignés', () => {
    expect(css).toMatch(/\.rec-cancel \{[^}]*color: #ff6b81/);
    expect(css).toMatch(/\.rec-stop \{[^}]*backdrop-filter: blur\(10px\)/);
    expect(css).toMatch(/\.pv-cancel\.pv-del \{[^}]*color: #ff6b81/);
    expect(css).toContain('.composer .send .wi');
  });
});
