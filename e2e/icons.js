const puppeteer = require('puppeteer-core');
const fs = require('fs');
const path = require('path');
(async () => {
  const svg = fs.readFileSync(path.join(__dirname, '../public/icons/icon.svg'), 'utf8');
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const p = await b.newPage();
  for (const [name, size, pad] of [['icon-192', 192, 0], ['icon-512', 512, 0], ['maskable-512', 512, 1]]) {
    await p.setViewport({ width: size, height: size });
    const inner = pad ? `<div style="width:100%;height:100%;background:#d0623f;display:grid;place-items:center"><div style="width:80%;height:80%">${svg.replace('rx="112"', 'rx="0"')}</div></div>` : svg;
    await p.setContent(`<html><body style="margin:0;background:transparent">${inner}<style>svg{width:100%;height:100%;display:block}</style></body></html>`);
    await p.screenshot({ path: path.join(__dirname, `../public/icons/${name}.png`), omitBackground: true });
  }
  await b.close();
})();
