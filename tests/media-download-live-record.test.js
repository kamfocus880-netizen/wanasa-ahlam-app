import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import appMod from '../src/app.js';
import ATT from '../src/attachments.js';

const read = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');

describe('Téléchargement des médias (?download=1)', () => {
  it('nom de fichier propre avec extension', () => {
    expect(ATT.downloadName('image', null, 'image/jpeg')).toBe('photo.jpg');
    expect(ATT.downloadName('video', null, 'video/mp4')).toBe('video.mp4');
    expect(ATT.downloadName('voice', null, 'audio/webm')).toBe('vocal.webm');
    expect(ATT.downloadName('audio', 'Chanson.mp3', 'audio/mpeg')).toBe('Chanson.mp3');
    expect(ATT.attachmentDisposition('photo.jpg')).toMatch(/^attachment; filename="photo.jpg"/);
  });
  const media = new Map([
    ['00000000-0000-4000-8000-000000000001', { mime: 'image/jpeg', size: 4, name: null, kind: null, data: Buffer.from([0xff, 0xd8, 0xff, 0xd9]) }],
    ['00000000-0000-4000-8000-000000000002', { mime: 'audio/webm', size: 3, name: 'vocal.webm', kind: 'voice', data: Buffer.from([1, 2, 3]) }],
  ]);
  const query = async (sql, p = []) => {
    if (/select mime, size, name, kind from wanasa.media/.test(sql)) { const m = media.get(p[0]); return { rows: m ? [m] : [], rowCount: m ? 1 : 0 }; }
    if (/select data from wanasa.media/.test(sql)) { const m = media.get(p[0]); return { rows: [{ data: m.data }], rowCount: 1 }; }
    return { rows: [], rowCount: 0 };
  };
  let srv, base;
  beforeAll(async () => {
    const { server } = appMod.createApp({ pool: { query, connect: async () => ({ query, release() {} }) }, jwtSecret: 'test-secret-only-for-vitest-0123456789abcdef', log: { info() {}, warn() {}, error() {} } });
    srv = server; await new Promise((r) => srv.listen(0, r)); base = 'http://127.0.0.1:' + srv.address().port;
  });
  afterAll(() => srv && srv.close());
  it('photo : inline par défaut, attachment avec ?download=1 (photo.jpg)', async () => {
    const a = await fetch(base + '/media/00000000-0000-4000-8000-000000000001');
    expect(a.headers.get('content-disposition') || 'inline').toMatch(/^inline/);
    const d = await fetch(base + '/media/00000000-0000-4000-8000-000000000001?download=1');
    expect(d.status).toBe(200);
    expect(d.headers.get('content-disposition')).toMatch(/^attachment; filename="photo.jpg"/);
    expect(d.headers.get('x-content-type-options')).toBe('nosniff');
  });
  it('vocal : ?download=1 force attachment', async () => {
    const d = await fetch(base + '/media/00000000-0000-4000-8000-000000000002?download=1');
    expect(d.headers.get('content-disposition')).toMatch(/^attachment; filename="vocal.webm"/);
  });
  it('bouton SVG de téléchargement sur photo (+ visionneuse), vidéo, musique, document (pas sur les vocaux)', () => {
    const cm = read('public/chat-media.js'); const app = read('public/app.js'); const html = read('public/index.html');
    expect(cm).toContain("u.split('?')[0] + '?download=1'");
    expect(cm).not.toContain("downloadBtn(a, 'dl-voice')"); for (const c of ["downloadBtn(a, 'dl-video')", "dl.href = dlHref(a.url)", "d.href = dlHref(a.url)"]) expect(cm).toContain(c);
    expect(app).toContain("window.ChatMedia.downloadBtn("); expect(app).toContain("'dl-photo'");
    expect(app).toContain("window.ChatMedia.dlHref(m.image)");
    expect(html).toContain('id="viewerDl"');
    const css = read('public/style.css'); for (const s of ['.media-dl {', '.viewer-dl {', '.dl-voice']) expect(css).toContain(s);
  });
});

describe('Enregistrement du Live', () => {
  const lr = read('public/live-record.js');
  it('bouton REC dans la barre du Live, script chargé et mis en cache (SW v14)', () => {
    const html = read('public/index.html'); const sw = read('public/sw.js');
    expect(html).toContain('id="lrRec"');
    expect(html.indexOf('id="lrRec"')).toBeGreaterThan(html.indexOf('class="lr-side"'));
    expect(html).toContain('/boot-loader.js'); expect(read('public/boot-loader.js')).toContain('/lazy-features.js'); expect(read('public/lazy-features.js')).toContain('/live-record.js');
    expect(sw).toContain('/live-record.js'); expect(sw).toMatch(/watine-v(?:1[4-9]|2[0-3])/);
  });
  it('MediaRecorder avec repli de codec, flux local ou distant, téléchargement auto + bouton, arrêt à la fermeture du Live', () => {
    for (const s of ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', "'video/webm', 'video/mp4'", 'new MediaRecorder', 'S.stream', 'srcObject', 'captureStream', "salon:close", "a.download = name", "'watine-live-'", 'liveRecSaved', "P('dl')", 'lr-rec-time']) expect(lr).toContain(s);
    for (const s of ['Enregistrer le Live', "Arrêter l'enregistrement", 'تسجيل البث', 'إيقاف التسجيل', 'Télécharger la vidéo', 'تنزيل الفيديو']) expect(lr).toContain(s);
    expect(lr).not.toContain('.getTracks().forEach((t) => t.stop())'); // ne coupe jamais la caméra du Live
  });
});
