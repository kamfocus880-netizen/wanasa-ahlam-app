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
    expect(html).toContain('/boot-loader.js');
    expect(read('public/boot-loader.js')).toContain('/lazy-features.js');
    expect(read('public/lazy-features.js')).toContain('/live-detect.js');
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
    expect(html).toContain('data-i18n="newRoom"'); expect(read('public/sw.js')).toMatch(/watine-v(?:1[1-9]|2[0-3])/);
  });
});
describe('Messagerie mobile : barre de navigation toujours visible, saisie juste au-dessus', () => {
  const css = read('public/style.css'); const app = read('public/app.js');
  it('ouvrir une conversation pose body.in-chat-open ; retour / fermeture le retire', () => {
    const open = app.slice(app.indexOf('async function openRoom(r)'), app.indexOf('function closeRoom()'));
    expect(open).toContain("document.body.classList.add('in-chat-open')");
    const close = app.slice(app.indexOf('function closeRoom()'), app.indexOf('function closeRoom()') + 300);
    expect(close).toContain("document.body.classList.remove('in-chat-open')");
    expect(app).toContain("addEventListener('popstate'");
    expect(app).toMatch(/\$\('#backBtn'\)\.addEventListener\('click'/);
  });
  it('CSS mobile : .wnav visible si conversation ouverte, conversation au-dessus de la barre avec un petit espace, zone sûre respectée', () => {
    const tail = css.slice(css.indexOf('Messagerie mobile : barre de navigation TOUJOURS visible'));
    expect(tail.length).toBeGreaterThan(100);
    expect(tail).toMatch(/body\[data-tab="messages"\]\.in-chat-open \.wnav,\s*body\.in-chat-open \.wnav \{ display: flex; \}/);
    expect(tail).toMatch(/body\[data-tab="messages"\] #main\.in-chat \{\s*position: fixed; left: 0; right: 0;/);
    expect(tail).toContain('var(--wa-main-bottom'); expect(tail).toContain('env(safe-area-inset-bottom)'); expect(tail).toContain('--wa-nav-gap');
    expect(tail).toContain('body.kb-open');
    expect(css).toMatch(/#main\.in-chat \.composer \{ margin-bottom: max\(\.6rem, env\(safe-area-inset-bottom\)\)/);
    expect(css).toMatch(/\.sidebar, \.chat \{ height: 100%;/);
    const nav = Number((css.match(/\n\.wnav \{[^}]*z-index: (\d+)/) || [])[1]); expect(nav).toBeLessThan(35);
  });
  it('aucune conversation ouverte d’office en entrant dans la messagerie ; cache SW v12', () => {
    expect(app).not.toContain("openRoom(gen)");
    expect(read('public/sw.js')).toMatch(/watine-v(?:1[2-9]|2[0-3])/);
  });
});

