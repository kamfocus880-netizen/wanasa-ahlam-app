// Live check of admin powers: report -> delete message -> ban -> unban, then cleanup.
const { io } = require('socket.io-client');
const BASE = process.env.BASE || 'https://wanasa-ahlam.onrender.com';
const s = Date.now().toString(36);
const call = async (m, p, b, t) => { const r = await fetch(BASE + p, { method: m, headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}) }, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, body: await r.json().catch(() => null) }; };
(async () => {
  const A = await call('POST', '/api/signup', { email: `adm.${s}@example.com`, password: 'Passw0rd!' + s, pseudo: 'Adm' + s.slice(-4) });
  const B = await call('POST', '/api/signup', { email: `usr.${s}@example.com`, password: 'Passw0rd!' + s, pseudo: 'Usr' + s.slice(-4) });
  console.log('roles', A.body.user.role, B.body.user.role);
  const ta = A.body.token, tb = B.body.token;
  const gen = (await call('GET', '/api/rooms', null, tb)).body.rooms.find((r) => r.name === 'Général');
  const sock = io(BASE, { auth: { token: tb }, transports: ['websocket'] });
  await new Promise((r) => sock.on('connect', r));
  const sent = await new Promise((r) => sock.emit('msg:send', { roomId: gen.id, body: 'test modération' }, r));
  console.log('report', (await call('POST', '/api/reports', { messageId: sent.message.id, reason: 'test' }, ta)).status);
  const reps = (await call('GET', '/api/admin/reports', null, ta)).body.reports;
  console.log('admin sees report', reps.some((x) => Number(x.message_id) === sent.message.id));
  console.log('non-admin blocked from reports', (await call('GET', '/api/admin/reports', null, tb)).status);
  console.log('admin delete msg', (await call('DELETE', `/api/messages/${sent.message.id}`, null, ta)).status);
  const disc = new Promise((r) => sock.on('disconnect', r));
  console.log('ban', (await call('POST', `/api/admin/users/${B.body.user.id}/ban`, {}, ta)).status);
  console.log('banned socket disconnected', !!(await Promise.race([disc, new Promise((r) => setTimeout(() => r(false), 5000))])));
  console.log('banned user api', (await call('GET', '/api/me', null, tb)).status);
  console.log('unban', (await call('POST', `/api/admin/users/${B.body.user.id}/ban`, { banned: false }, ta)).status);
  console.log('cleanup', (await call('DELETE', '/api/me', null, tb)).status, (await call('DELETE', '/api/me', null, ta)).status);
  sock.close();
  process.exit(0);
})();
