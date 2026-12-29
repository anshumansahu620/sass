const dns = require('node:dns');
const net = require('node:net');
const { Pool } = require('pg');

// Ensure IPv4 is preferred inside Docker bridge networks without IPv6 internet routing
dns.setDefaultResultOrder('ipv4first');
if (typeof net.setDefaultAutoSelectFamily === 'function') {
  net.setDefaultAutoSelectFamily(false);
}

const rawDatabaseUrl = process.env.DATABASE_URL;
if (!rawDatabaseUrl) {
  throw new Error('DATABASE_URL environment variable is required.');
}

function buildSslConfig(connectionString) {
  try {
    const parsed = new URL(connectionString);
    const sslMode = parsed.searchParams.get('sslmode');
    const host = parsed.hostname || '';
    const isLocal = host === 'localhost' || host === '127.0.0.1' || host === 'db';
    if (sslMode === 'disable') {
      return false;
    }
    if (!isLocal || sslMode === 'require' || sslMode === 'verify-full') {
      return { rejectUnauthorized: true, servername: host || undefined };
    }
  } catch {
    return { rejectUnauthorized: true };
  }
  return false;
}

const pool = new Pool({
  connectionString: rawDatabaseUrl,
  max: 15,
  connectionTimeoutMillis: 20000,
  idleTimeoutMillis: 30000,
  ssl: buildSslConfig(rawDatabaseUrl),
});

pool.on('error', (err) => {
  console.error('[PostgreSQL Pool Error]', err.message);
});

async function query(text, params = []) {
  return pool.query(text, params);
}

async function checkDatabaseHealth() {
  await pool.query('SELECT 1');
  return true;
}

async function closePool() {
  await pool.end();
}

module.exports = {
  pool,
  query,
  checkDatabaseHealth,
  closePool,
};
