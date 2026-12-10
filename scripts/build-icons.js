'use strict';
// PNG icons are stored as base64 text (public/icons/*.png.b64) so the repo stays text-only.
// This decodes them into real PNG files at build time.
const fs = require('fs');
const path = require('path');
const dir = path.join(__dirname, '..', 'public', 'icons');
for (const f of fs.readdirSync(dir)) {
  if (!f.endsWith('.png.b64')) continue;
  const out = path.join(dir, f.replace(/\.b64$/, ''));
  fs.writeFileSync(out, Buffer.from(fs.readFileSync(path.join(dir, f), 'utf8').trim(), 'base64'));
  console.log('icon', path.basename(out));
}
