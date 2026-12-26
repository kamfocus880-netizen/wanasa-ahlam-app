'use strict';
// Charge les modules Live après le cœur de l'application, un par un, pour ne pas
// concurrencer Socket.io / CSS sur un réseau 2G. L'ordre live-cam → salon → jeux → AR est conservé.
(() => {
  const LIVE = ['/live-cam.js', '/salon.js', '/live-games.js', '/live-detect.js', '/heart-gesture.js', '/heart-vision.js', '/live-heart-ar.js', '/live-record.js', '/live-fx.js'];
  let pending = null;
  function loadOne(src) {
    return new Promise((resolve) => {
      if ([...document.scripts].some((s) => s.src.endsWith(src))) return resolve();
      const s = document.createElement('script');
      s.src = src;
      s.async = false;
      s.onload = () => resolve();
      s.onerror = () => resolve();
      document.body.appendChild(s);
    });
  }
  function loadLive() {
    if (pending) return pending;
    pending = (async () => {
      for (const src of LIVE) {
        await loadOne(src);
        if (src === '/salon.js' && window.Salon) {
          try { window.Salon.init(); } catch { /* */ }
          const sock = window.WA && window.WA.S && window.WA.S.socket;
          if (sock) try { window.Salon.bind(sock); } catch { /* */ }
        }
      }
      document.dispatchEvent(new CustomEvent('watine:live-ready'));
    })();
    return pending;
  }
  window.WatineLoadLive = loadLive;
  const kick = () => { loadLive(); };
  if (document.readyState === 'complete') kick();
  else window.addEventListener('load', kick, { once: true });
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-tab="live"], [data-go="live"], #lStart, #liveBanner, #lrCamCta')) loadLive();
  }, true);
})();
