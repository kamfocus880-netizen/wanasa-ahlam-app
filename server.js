'use strict';
// Watine (ex-ونسة احلام) — serveur Node.js + Express + Socket.io (à partir du squelette d'Abdoulaye).
const { connect, migrate } = require('./src/db');
const { createApp } = require('./src/app');

async function main() {
  const pool = await connect(process.env, console);
  await migrate(pool);
  const { server } = createApp({ pool, jwtSecret: process.env.JWT_SECRET });
  const port = Number(process.env.PORT || 3000);
  server.listen(port, '0.0.0.0', () => console.log(`Serveur en écoute sur http://0.0.0.0:${port}`));
}

main().catch((e) => {
  console.error('Fatal:', e.message);
  process.exit(1);
});
