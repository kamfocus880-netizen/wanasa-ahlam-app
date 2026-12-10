'use strict';
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');

// Build a pool. Uses DATABASE_URL if set, otherwise tries each pooler host in DB_HOSTS
// (comma separated) until one accepts the connection.
async function connect(env = process.env, log = console) {
  const candidates = [];
  if (env.DATABASE_URL) {
    candidates.push({ connectionString: env.DATABASE_URL, ssl: env.DB_SSL === 'off' ? false : { rejectUnauthorized: false } });
  } else {
    const hosts = String(env.DB_HOSTS || '').split(',').map((s) => s.trim()).filter(Boolean);
    for (const h of hosts) {
      candidates.push({
        host: h,
        port: Number(env.DB_PORT || 5432),
        user: env.DB_USER,
        password: env.DB_PASSWORD,
        database: env.DB_NAME || 'postgres',
        ssl: { rejectUnauthorized: false },
      });
    }
  }
  if (!candidates.length) throw new Error('No database configured (DATABASE_URL or DB_HOSTS)');
  let lastErr;
  for (const c of candidates) {
    const pool = new Pool({ ...c, max: Number(env.DB_POOL_MAX || 5), idleTimeoutMillis: 30000, connectionTimeoutMillis: 10000 });
    try {
      await pool.query('select 1');
      log.info && log.info(`[db] connected via ${c.host || 'DATABASE_URL'}`);
      pool.on('error', (e) => log.error('[db] pool error', e.message));
      return pool;
    } catch (e) {
      lastErr = e;
      log.warn && log.warn(`[db] ${c.host || 'DATABASE_URL'} failed: ${e.message}`);
      await pool.end().catch(() => {});
    }
  }
  throw lastErr;
}

async function migrate(pool) {
  const sql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  await pool.query(sql);
}

module.exports = { connect, migrate };
