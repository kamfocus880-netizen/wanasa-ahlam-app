// End-to-end test: two users, public room, private message, photo, screenshots (AR + FR), cleanup.
// Usage: BASE=https://... SHOTS=../shots node e2e.js
const puppeteer = require('puppeteer-core');
const path = require('path');
const fs = require('fs');
const BASE = process.env.BASE || 'http://localhost:3311';
const SHOTS = path.resolve(process.env.SHOTS || path.join(__dirname, '../shots'));
const PREFIX = process.env.PREFIX || '';
fs.mkdirSync(SHOTS, { recursive: true });
const stamp = Date.now().toString(36);
const users = {
  a: { email: `wanasa.test.a.${stamp}@example.com`, password: 'TestPass!' + stamp, pseudo: 'أحلام' + stamp.slice(-3) },
  b: { email: `wanasa.test.b.${stamp}@example.com`, password: 'TestPass!' + stamp, pseudo: 'Moussa' + stamp.slice(-3) },
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log('[e2e]', ...a);

(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--lang=ar'] });
  const mk = async () => {
    const ctx = await browser.createBrowserContext();
    const p = await ctx.newPage();
    await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await p.setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1');
    p.on('pageerror', (e) => log('PAGE ERROR', e.message));
    p.on('console', (m) => { if (m.type() === 'error') log('console error:', m.text()); });
    p.on('dialog', (d) => d.accept());
    return p;
  };
  const shot = async (p, name) => { await sleep(500); await p.screenshot({ path: path.join(SHOTS, PREFIX + name + '.png') }); log('shot', name); };
  const tokens = {};
  const results = [];
  const check = (name, ok) => { results.push([name, !!ok]); log(ok ? 'PASS' : 'FAIL', name); };

  try {
    const A = await mk();
    const B = await mk();
    await A.goto(BASE, { waitUntil: 'networkidle2', timeout: 90000 });
    await A.waitForSelector('#auth:not([hidden])');
    await shot(A, '01-connexion-ar');

    // signup A (Arabic UI)
    const signup = async (p, u) => {
      await p.click('#auth .tab[data-tab="signup"]');
      await p.type('#authForm input[name=email]', u.email);
      await p.type('#authForm input[name=pseudo]', u.pseudo);
      await p.type('#authForm input[name=password]', u.password);
      await p.click('#authSubmit');
      await p.waitForSelector('#main:not([hidden])', { timeout: 30000 });
      await p.waitForSelector('.conv');
    };
    await signup(A, users.a);
    check('signup A', true);
    // B in French
    await B.goto(BASE, { waitUntil: 'networkidle2', timeout: 90000 });
    await B.click('#authLang');
    await B.click('#auth .tab[data-tab="signup"]');
    await shot(B, '02-inscription-fr');
    await B.click('#auth .tab[data-tab="login"]');
    await signup(B, users.b);
    check('signup B', true);
    tokens.a = await A.evaluate(() => localStorage.getItem('wa_token'));
    tokens.b = await B.evaluate(() => localStorage.getItem('wa_token'));

    await shot(A, '03-salons-ar');

    // public room: A writes in Général, B receives
    await A.click('.conv');
    await A.waitForSelector('#composer:not([hidden])');
    await B.click('.conv');
    await B.waitForSelector('#composer:not([hidden])');
    await A.type('#msgInput', 'السلام عليكم يا جماعة! 🌙 مرحبا بكم في ونسة احلام');
    await A.click('#sendBtn');
    await B.waitForFunction(() => [...document.querySelectorAll('.msg .text')].some((n) => n.textContent.includes('السلام عليكم')), { timeout: 15000 });
    check('public message delivered live', true);
    // typing indicator
    await B.type('#msgInput', 'Salam ! Bienvenue à tous', { delay: 30 });
    const typingSeen = await A.waitForFunction(() => document.querySelector('#chatSub').classList.contains('typing'), { timeout: 8000 }).then(() => true).catch(() => false);
    check('typing indicator', typingSeen);
    await A.screenshot({ path: path.join(SHOTS, PREFIX + '04-ecrit-ar.png') });
    await B.click('#sendBtn');
    await A.waitForFunction(() => [...document.querySelectorAll('.msg .text')].some((n) => n.textContent.includes('Bienvenue')), { timeout: 15000 });
    // XSS check: HTML must render as text
    await B.type('#msgInput', '<img src=x onerror="document.title=\'pwned\'"> <b>gras?</b>');
    await B.click('#sendBtn');
    await A.waitForFunction(() => [...document.querySelectorAll('.msg .text')].some((n) => n.textContent.includes('<b>gras?</b>')), { timeout: 15000 });
    const pwned = await A.evaluate(() => document.title === 'pwned' || !!document.querySelector('.msg .text img'));
    check('HTML is escaped', !pwned);
    await shot(A, '05-salon-general-ar');
    await shot(B, '06-salon-general-fr');

    // private message: B -> A
    await B.click('#backBtn');
    await B.click('#fab');
    await B.click('#dlgNew .tab[data-new="dm"]');
    await B.waitForFunction((n) => [...document.querySelectorAll('#userResults li')].some((li) => li.textContent.includes(n)), {}, users.a.pseudo);
    await B.evaluate((n) => [...document.querySelectorAll('#userResults li')].find((li) => li.textContent.includes(n)).click(), users.a.pseudo);
    await B.waitForSelector('#composer:not([hidden])');
    await B.type('#msgInput', 'Bonjour, ceci est un message privé 🤝');
    await B.click('#sendBtn');
    // A sees unread badge on Messages tab
    await A.click('#backBtn');
    const badge = await A.waitForFunction(() => !document.querySelector('#dmsUnread').hidden, { timeout: 15000 }).then(() => true).catch(() => false);
    check('unread badge for private message', badge);
    await A.click('.side-tabs .tab[data-list="dms"]');
    await shot(A, '07-messages-prives-ar');
    await A.click('.conv');
    await A.waitForFunction(() => [...document.querySelectorAll('.msg .text')].some((n) => n.textContent.includes('message privé')), { timeout: 15000 });
    check('private message delivered', true);
    // A sends a photo in the DM
    const input = await A.$('#fileInput');
    await input.uploadFile(path.join(__dirname, 'test-photo.jpg'));
    await B.waitForFunction(() => [...document.querySelectorAll('.msg img.photo')].some((i) => i.complete && i.naturalWidth > 0 && !i.src.startsWith('blob:')), { timeout: 30000 });
    check('photo delivered and displayed', true);
    const dims = await B.evaluate(() => { const i = [...document.querySelectorAll('.msg img.photo')].pop(); return [i.naturalWidth, i.naturalHeight]; });
    check('photo compressed to <=1280px (' + dims.join('x') + ')', Math.max(...dims) <= 1280);
    await A.type('#msgInput', 'شوف هذه الصورة 😍');
    await A.click('#sendBtn');
    await B.waitForFunction(() => [...document.querySelectorAll('.msg .text')].some((n) => n.textContent.includes('شوف')), { timeout: 15000 });
    await shot(A, '08-prive-photo-ar');
    await shot(B, '09-prive-photo-fr');

    // online status visible in DM header
    const online = await B.evaluate(() => document.querySelector('#chatSub').textContent);
    check('online status shown (' + online + ')', /En ligne|متصل/.test(online));

    // message actions sheet + profile, French
    await B.evaluate(() => { const b = [...document.querySelectorAll('.msg:not(.me) .msg-more')].pop(); b.click(); });
    await B.waitForSelector('#dlgActions[open]');
    await shot(B, '10-actions-fr');
    await B.evaluate(() => document.querySelector('#dlgActions').close());
    await B.click('#backBtn');
    await B.click('#meBtn');
    await B.waitForSelector('#dlgProfile[open]');
    await shot(B, '11-profil-fr');
    await B.evaluate(() => document.querySelector('#dlgProfile').close());
    // dark mode, Arabic
    await A.click('#backBtn');
    await A.click('#themeBtn');
    await A.click('.side-tabs .tab[data-list="rooms"]');
    await shot(A, '12-mode-sombre-ar');
    await A.click('.conv');
    await A.waitForSelector('.msg');
    await shot(A, '13-salon-sombre-ar');

    // health + manifest
    const h = await (await fetch(BASE + '/healthz')).json();
    check('health endpoint', h.ok);
    const man = await fetch(BASE + '/manifest.webmanifest');
    check('PWA manifest', man.ok && (await man.json()).icons.length >= 3);
  } catch (e) {
    log('ERROR', e.message);
    results.push(['run', false]);
  } finally {
    // cleanup: delete both test accounts (messages + photos cascade)
    if (process.env.KEEP !== '1') {
      for (const k of ['a', 'b']) {
        if (!tokens[k]) continue;
        const r = await fetch(BASE + '/api/me', { method: 'DELETE', headers: { Authorization: 'Bearer ' + tokens[k] } });
        log('deleted test account', k, r.status);
      }
    }
    await browser.close();
    const failed = results.filter((r) => !r[1]);
    log(`${results.length - failed.length}/${results.length} checks passed`);
    process.exit(failed.length ? 1 : 0);
  }
})();
