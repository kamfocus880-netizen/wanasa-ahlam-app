import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
const read = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');

describe('Application écran d’accueil (iOS / Android) — sans compte Apple Developer', () => {
  const html = read('public/index.html'); const js = read('public/install-prompt.js'); const css = read('public/style.css'); const sw = read('public/sw.js');
  it('mode plein écran : manifest standalone, balises Apple, viewport-fit=cover, icône Apple 180 px opaque', () => {
    const m = JSON.parse(read('public/manifest.webmanifest'));
    expect(m.display).toBe('standalone');
    expect(html).toContain('viewport-fit=cover');
    expect(html).toContain('name="apple-mobile-web-app-capable" content="yes"');
    expect(html).toContain('name="apple-mobile-web-app-status-bar-style"');
    expect(html).toContain('href="/icons/apple-touch-icon.png"');
    const png = fs.readFileSync(new URL('../public/icons/apple-touch-icon.png', import.meta.url));
    expect(png.readUInt32BE(16)).toBe(180); expect(png.readUInt32BE(20)).toBe(180);
    expect(png[25]).toBe(2); // type couleur 2 = RGB sans canal alpha (iOS remplit la transparence en noir)
    expect(html).toContain('src="/boot-loader.js"');
    expect(read('public/boot-loader.js')).toContain('/install-prompt.js');
    expect(sw).toContain("const CACHE = 'watine-v23'"); expect(sw).toContain("'/install-prompt.js'");
  });
  it('iOS Safari uniquement hors écran d’accueil, étapes Partager → Sur l’écran d’accueil, FR + AR', () => {
    expect(js).toContain('navigator.standalone === true');
    expect(js).toContain("matchMedia('(display-mode: standalone)')");
    expect(js).toContain('isIOSSafari');
    for (const s of ['Sur l’écran d’accueil', 'Partager', 'إضافة إلى الشاشة الرئيسية', 'المشاركة']) expect(js).toContain(s);
    expect(js).toContain('ICO_SHARE'); expect(js).toContain('ICO_PLUS');
  });
  it('fermeture mémorisée quelques jours (pas pour toujours) ; Android via beforeinstallprompt', () => {
    expect(js).toContain('DISMISS_MS = 4 * 24 * 3600 * 1000');
    expect(js).toContain('Date.now() - t < DISMISS_MS');
    expect(js).toContain("addEventListener('beforeinstallprompt'");
    expect(js).toContain('e.preventDefault()');
    expect(js).toContain("addEventListener('appinstalled'");
  });
  it('placée au-dessus de la navigation / saisie, masquée pendant un appel ou un Live', () => {
    expect(js).toContain('innerHeight - nav.getBoundingClientRect().top');
    expect(js).toContain('in-chat-open');
    expect(js).toContain("document.body.classList.contains('in-call')");
    expect(css).toContain('body.in-call .install-hint { display: none; }');
    expect(css).toMatch(/\.install-hint \{ position: fixed; z-index: 60;/);
  });
});
