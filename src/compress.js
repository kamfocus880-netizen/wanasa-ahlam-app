'use strict';
// Compression gzip des réponses texte (HTML, CSS, JS, JSON, SVG, manifeste).
// Railway compresse souvent déjà à la périphérie ; l'origine le fait aussi pour le local,
// les proxys sans gzip, et pour ne jamais envoyer 100 Ko de CSS non compressé sur un mobile lent.
const zlib = require('zlib');

const COMPRESSIBLE = /^(text\/|application\/(javascript|json|manifest\+json|xml)|image\/svg\+xml)/i;

function gzipMiddleware(req, res, next) {
  if (req.method !== 'GET') return next();
  if (req.headers.range) return next();
  if (req.path && req.path.startsWith('/media')) return next();
  if (!/\bgzip\b/.test(String(req.headers['accept-encoding'] || ''))) return next();

  const chunks = [];
  const rawWrite = res.write;
  const rawEnd = res.end;
  let passthrough = false;
  let decided = false;

  const typeOf = () => String(res.getHeader('Content-Type') || '').split(';')[0].trim();
  const canCompress = () => {
    const already = res.getHeader('Content-Encoding');
    const status = res.statusCode || 200;
    return !already && status >= 200 && status < 300 && COMPRESSIBLE.test(typeOf());
  };

  const enablePassthrough = () => {
    passthrough = true;
    res.write = rawWrite;
    res.end = rawEnd;
  };

  res.write = function write(chunk, encoding, cb) {
    if (passthrough) return rawWrite.call(this, chunk, encoding, cb);
    if (!decided) {
      decided = true;
      if (typeOf() && !canCompress()) {
        enablePassthrough();
        return rawWrite.call(this, chunk, encoding, cb);
      }
    }
    if (typeof encoding === 'function') { cb = encoding; encoding = undefined; }
    if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
    if (typeof cb === 'function') cb();
    return true;
  };

  res.end = function end(chunk, encoding, cb) {
    if (passthrough) return rawEnd.call(this, chunk, encoding, cb);
    if (typeof chunk === 'function') { cb = chunk; chunk = undefined; encoding = undefined; }
    else if (typeof encoding === 'function') { cb = encoding; encoding = undefined; }

    if (!decided) decided = true;
    if (typeOf() && !canCompress()) {
      enablePassthrough();
      if (chunks.length) {
        for (const c of chunks) rawWrite.call(res, c);
      }
      return rawEnd.call(this, chunk, encoding, cb);
    }

    if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
    const buf = Buffer.concat(chunks);
    const compress = canCompress() && buf.length >= 512;

    const finish = (body, gz) => {
      enablePassthrough();
      if (gz) {
        res.setHeader('Content-Encoding', 'gzip');
        const vary = res.getHeader('Vary');
        const varyStr = vary ? String(vary) : '';
        if (!/\bAccept-Encoding\b/i.test(varyStr)) res.setHeader('Vary', varyStr ? varyStr + ', Accept-Encoding' : 'Accept-Encoding');
        const etag = res.getHeader('ETag');
        if (etag && !String(etag).includes('-gzip')) res.setHeader('ETag', String(etag).replace(/"$/, '-gzip"'));
      }
      res.removeHeader('Content-Length');
      res.setHeader('Content-Length', String(body.length));
      return rawEnd.call(res, req.method === 'HEAD' ? undefined : body, cb);
    };

    if (!compress) return finish(buf, false);
    zlib.gzip(buf, { level: 6 }, (err, gz) => {
      if (err || !gz || gz.length >= buf.length) return finish(buf, false);
      finish(gz, true);
    });
    return res;
  };

  next();
}

module.exports = { gzipMiddleware };
