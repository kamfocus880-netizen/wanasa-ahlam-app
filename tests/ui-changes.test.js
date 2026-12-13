import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
const read = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const html = read('public/index.html');
const liveRoom = html.slice(html.indexOf('<div id="liveRoom"'), html.indexOf('<div id="liveRoom"') + html.slice(html.indexOf('<div id="liveRoom"')).indexOf('<!-- ===== ', 10) || undefined);
const outside = html.replace(liveRoom, '');

describe('Toucher l’écran du Live = ❤️', () => {
  const salon = read('public/salon.js');
  it('gestionnaire de tap sur #liveRoom : ignore boutons / champs / panneaux / pastille AR / chat, envoie live:react ❤️ et fait flotter un cœur', () => {
    const blk = salon.slice(salon.indexOf("const NO_TAP"), salon.indexOf("$('#lrCam').addEventListener"));
    expect(blk).toContain("$('#liveRoom').addEventListener('click'");
    for (const sel of ['button', 'input', 'dialog', '.lr-game-picker', '.lr-game', '.har-hud', '.lr-chat', '.lr-side', '.lr-bottom', 'form']) expect(blk).toContain(sel);
    expect(blk).toContain("tapHeart(e.clientX, e.clientY)"); expect(blk).toMatch(/emit\('live:react', \{ id: R\.id, emoji: '❤️' \}, \(\) => \{\}\)/);
    expect(blk).toMatch(/250/); // anti-spam client
    expect(read('public/style.css')).toMatch(/\.tap-heart[^}]*pointer-events: none/);
  });
});
describe('Bouton ❤️ « j’aime » masqué dans le Live', () => {
  it('plus de #lrHeart ni de ❤️ dans la rangée rapide ; 💖 AR et 👏🔥😮😂 conservés', () => {
    expect(html).not.toContain('id="lrHeart"'); expect(read('public/salon.js')).not.toContain("#lrHeart'");
    const row = read('public/salon.js').match(/\[('😂'[^\]]*)\]\.forEach/)[1]; expect(row).not.toContain('❤️');
    for (const e of ['😂', '😮', '🔥', '👏']) expect(row).toContain(e);
    expect(html).toContain('id="lrHeartAR"');
  });
});
describe('Détecteur de mensonge : uniquement dans le Live', () => {
  it('présent dans le Live (🔍, panneau, live-detect.js, 🕵️ caméra)', () => {
    for (const id of ['lrDet', 'lrDetPanel', 'lrLieToggle']) expect(liveRoom).toContain('id="' + id + '"');
    expect(html).toContain('/live-detect.js');
  });
  it('absent de la messagerie, de l’accueil, du direct (liste), de la connexion et des menus', () => {
    for (const bad of ['/detecteur', 'detectorBtn', 'detectorBanner', 'detectorAuthLink', 'liedetector', 'كاشف الكذب', 'class="btn detector']) expect(outside).not.toContain(bad);
    expect(read('public/i18n.js')).not.toMatch(/liedetector/); expect(read('public/watine.js')).not.toContain("href = '/detecteur'");
    expect(read('public/watine.js')).not.toContain("if (l.lie) top.appendChild");
    expect(read('public/manifest.webmanifest')).not.toContain('/detecteur');
    expect(read('src/app.js')).toMatch(/'\/detecteur'[^)]*\(req, res\) => res\.redirect\(302, '\/'\)/);
  });
});
describe('Messagerie : liste des utilisateurs', () => {
  it('bandeau #usersStrip dans la messagerie, rendu avatar + nom + pastille en ligne, mis à jour par présence Socket.io', () => {
    const side = html.slice(html.indexOf('id="sidebar"'), html.indexOf('id="chat"'));
    expect(side).toContain('id="usersStrip"');
    const app = read('public/app.js');
    expect(app).toContain("api('GET', '/api/users?q=')"); expect(app).toMatch(/withDot\(avatar\(u\), S\.online\.has\(u\.id\)\)/);
    expect(app).toMatch(/s\.on\('presence:list'[^\n]*loadUsers\(\)/); expect(app).toMatch(/s\.on\('presence'[^\n]*renderUsers\(\)/);
    expect(app).toContain('[S.me].concat(S.users'); // moi + les autres = les 3 comptes
    expect(read('public/style.css')).toMatch(/\.users-strip \{[^}]*overflow-x: auto/);
  });
  it('les 3 comptes verrouillés et l’inscription fermée restent intacts', () => {
    const src = read('src/app.js'); expect(src).toContain('signup_disabled'); expect(src).toContain('/api/auth/status');
  });
});
describe('« صالون جديد » → « La famille »', () => {
  it('libellé remplacé en arabe et en français, rien d’autre touché', () => {
    const i = read('public/i18n.js'); expect(i).not.toContain('صالون جديد'); expect(i).not.toContain('Nouveau salon');
    expect((i.match(/newRoom: 'La famille',/g) || []).length).toBe(2);
    expect(html).toContain('data-i18n="newRoom"'); expect(read('public/sw.js')).toContain('watine-v11');
  });
});
