'use strict';
// Watine — validation des pièces jointes de la messagerie (vocal, photo, vidéo, musique, document).
// Le type est déterminé par les octets (signature) + l'extension autorisée — jamais par le seul Content-Type du client.
// HTML / SVG / JS / exécutables sont refusés (vecteurs XSS). Stockage : Postgres (wanasa.media), donc rien n'est perdu au redémarrage.

const MAX_BYTES = 25 * 1024 * 1024; // 25 Mo
const KINDS = ['voice', 'image', 'video', 'audio', 'doc'];
const DOC_EXT = {
  pdf: 'application/pdf', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain; charset=utf-8', csv: 'text/csv; charset=utf-8', zip: 'application/zip', rar: 'application/vnd.rar',
};
const BLOCKED_EXT = /^(html?|xhtml|svg|svgz|js|mjs|cjs|jsx|ts|xml|xsl|php|exe|msi|bat|cmd|com|scr|sh|ps1|vbs|jar|apk|dll|hta|wasm)$/i;

const ascii = (b, s, e) => Buffer.from(b.subarray(s, e)).toString('latin1');
function extOf(name) { const m = /\.([a-z0-9]{1,8})$/i.exec(String(name || '')); return m ? m[1].toLowerCase() : ''; }
function cleanName(name, fallback = 'fichier') {
  let n = String(name || '').normalize('NFC').replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!n) n = fallback;
  if (n.length > 120) { const e = extOf(n); n = n.slice(0, 110).trim() + (e ? '.' + e : ''); }
  return n;
}

// Signature binaire → type précis (ou null).
function sniff(buf) {
  if (!buf || buf.length < 4) return null;
  const b = buf;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x89 && ascii(b, 1, 4) === 'PNG') return 'image/png';
  if (ascii(b, 0, 4) === 'GIF8') return 'image/gif';
  if (b.length >= 12 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP') return 'image/webp';
  if (b.length >= 12 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WAVE') return 'audio/wav';
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'webm';
  if (ascii(b, 0, 4) === 'OggS') return 'audio/ogg';
  if (ascii(b, 0, 4) === 'fLaC') return 'audio/flac';
  if (b.length >= 12 && ascii(b, 4, 8) === 'ftyp') {
    const brand = ascii(b, 8, 12);
    if (/^(heic|heix|mif1|msf1)$/.test(brand)) return 'image/heic';
    if (/^(M4A |M4B |M4P )$/.test(brand)) return 'audio/mp4';
    if (brand === 'qt  ') return 'video/quicktime';
    return 'mp4';
  }
  if (ascii(b, 0, 3) === 'ID3') return 'audio/mpeg';
  if (b[0] === 0xff && (b[1] & 0xf6) === 0xf0) return 'audio/aac';
  if (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) return 'audio/mpeg';
  if (ascii(b, 0, 5) === '%PDF-') return 'application/pdf';
  if (b[0] === 0x50 && b[1] === 0x4b && (b[2] === 3 || b[2] === 5 || b[2] === 7)) return 'zip';
  if (b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0) return 'ole';
  if (ascii(b, 0, 4) === 'Rar!') return 'application/vnd.rar';
  return null;
}
function looksLikeText(buf) {
  const n = Math.min(buf.length, 8192); const head = Buffer.from(buf.subarray(0, n));
  if (head.includes(0)) return false;
  try { new TextDecoder('utf-8', { fatal: true }).decode(head.subarray(0, n - (n === 8192 ? 4 : 0))); } catch { return false; }
  return !/<\s*(script|html|svg|iframe|object|embed)\b/i.test(head.toString('utf8'));
}

// classify(buf, { kind, name, type }) → { ok, kind, mime, name, ext } | { ok:false, error }
function classify(buf, opts = {}) {
  if (!buf || !buf.length) return { ok: false, error: 'empty_file' };
  if (buf.length > MAX_BYTES) return { ok: false, error: 'file_too_large' };
  const want = KINDS.includes(opts.kind) ? opts.kind : null;
  const name = cleanName(opts.name, want === 'voice' ? 'vocal' : 'fichier');
  const ext = extOf(name);
  if (ext && BLOCKED_EXT.test(ext)) return { ok: false, error: 'file_type' };
  const declared = String(opts.type || '').toLowerCase();
  const s = sniff(buf);
  const audioish = want === 'voice' || want === 'audio' || /^audio\//.test(declared);
  let kind = null, mime = null;
  if (s && /^image\//.test(s)) { kind = 'image'; mime = s; }
  else if (s === 'webm') { kind = audioish ? 'audio' : 'video'; mime = audioish ? 'audio/webm' : 'video/webm'; }
  else if (s === 'mp4') { kind = audioish ? 'audio' : 'video'; mime = audioish ? 'audio/mp4' : 'video/mp4'; }
  else if (s === 'video/quicktime') { kind = 'video'; mime = s; }
  else if (s && /^audio\//.test(s)) { kind = 'audio'; mime = s; }
  else if (s === 'application/pdf' || s === 'application/vnd.rar') { kind = 'doc'; mime = s; }
  else if (s === 'zip') { if (!/^(docx|xlsx|pptx|zip)$/.test(ext)) return { ok: false, error: 'file_type' }; kind = 'doc'; mime = DOC_EXT[ext]; }
  else if (s === 'ole') { if (!/^(doc|xls|ppt)$/.test(ext)) return { ok: false, error: 'file_type' }; kind = 'doc'; mime = DOC_EXT[ext]; }
  else if (!s && /^(txt|csv)$/.test(ext) && looksLikeText(buf)) { kind = 'doc'; mime = DOC_EXT[ext]; }
  if (!kind) return { ok: false, error: 'file_type' };
  if (want === 'voice') { if (kind !== 'audio') return { ok: false, error: 'file_type' }; kind = 'voice'; }
  if (mime === 'image/heic') kind = 'doc'; // non affichable partout : téléchargé comme fichier
  return { ok: true, kind, mime, name, ext };
}

// En-tête Range "bytes=a-b" → { start, end } (inclus) ou null / 'invalid'. Indispensable pour lire audio/vidéo sur iOS Safari.
function parseRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(header || '').trim());
  if (!m) return null;
  let start, end;
  if (m[1] === '' && m[2] === '') return 'invalid';
  if (m[1] === '') { const n = Number(m[2]); if (!n) return 'invalid'; start = Math.max(0, size - n); end = size - 1; }
  else { start = Number(m[1]); end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1); }
  if (start > end || start >= size) return 'invalid';
  return { start, end };
}
// Content-Disposition sûr (RFC 6266 / 5987).
function disposition(kind, name) {
  const n = cleanName(name);
  const ascii = n.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return (kind === 'doc' ? 'attachment' : 'inline') + '; filename="' + ascii + '"; filename*=UTF-8\'\'' + encodeURIComponent(n);
}

const MIME_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp', 'image/heic': 'heic', 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov', 'audio/webm': 'webm', 'audio/mp4': 'm4a', 'audio/mpeg': 'mp3', 'audio/ogg': 'ogg', 'audio/wav': 'wav', 'audio/flac': 'flac', 'audio/aac': 'aac', 'application/pdf': 'pdf', 'application/zip': 'zip' };
// Nom de fichier propre pour un téléchargement forcé (?download=1) : nom stocké, sinon photo.jpg / video.mp4 / vocal.webm…
function downloadName(kind, name, mime) {
  const base = { image: 'photo', video: 'video', voice: 'vocal', audio: 'audio', doc: 'document' }[kind] || 'fichier';
  const ext = MIME_EXT[String(mime || '').split(';')[0].trim().toLowerCase()] || '';
  let n = name ? cleanName(name, '') : '';
  if (!n) n = base;
  if (!extOf(n) && ext) n += '.' + ext;
  return n;
}
function attachmentDisposition(name) {
  const n = cleanName(name);
  const ascii = n.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return 'attachment; filename="' + ascii + '"; filename*=UTF-8\'\'' + encodeURIComponent(n);
}

module.exports = { downloadName, attachmentDisposition, MAX_BYTES, KINDS, DOC_EXT, sniff, classify, parseRange, disposition, cleanName, extOf };
