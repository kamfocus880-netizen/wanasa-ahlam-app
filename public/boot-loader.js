'use strict';
// Charge le cœur de Watine après le HTML, sans lancer 15 téléchargements en parallèle.
// Sur 2G, Socket.io + i18n + app.js passent d'abord : l'écran de connexion s'affiche plus tôt.
(() => {
  const FIRST = ['/socket.io/socket.io.js', '/i18n.js', '/app.js'];
  const THEN = ['/voice-fx.js', '/chat-media.js', '/watine.js', '/push-client.js', '/calls.js', '/install-prompt.js', '/lazy-features.js'];
  function loadOne(src) {
    return new Promise((resolve) => {
      const s = document.createElement('script');
      s.src = src;
      s.async = false;
      s.onload = () => resolve();
      s.onerror = () => resolve();
      document.body.appendChild(s);
    });
  }
  (async () => {
    for (const src of FIRST) await loadOne(src);
    for (const src of THEN) await loadOne(src);
  })();
})();
