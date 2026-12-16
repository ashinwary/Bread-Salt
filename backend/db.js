// Postgres connection shared by the Express server and the Vercel functions.
// Works with any Postgres: Supabase (pooled "Transaction" URL, port 6543), Neon (pooled URL) or local.
// Uses DATABASE_URL, or POSTGRES_URL as set by Vercel's Supabase integration.
const { Pool, types } = require('pg');

// Return BIGINT/COUNT values (type 20) as numbers; ids here stay far below 2^53.
types.setTypeParser(20, (value) => Number(value));

let pool = null;

function connectionString() {
  return process.env.DATABASE_URL || process.env.POSTGRES_URL || '';
}

function isDatabaseConfigured() {
  return Boolean(connectionString());
}

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '::1', ''];

// Encrypts every non-local connection. Supabase signs its certificates with its own CA, which Node
// doesn't know, so certificate checks are relaxed for Supabase hosts only. The sslmode parameter is
// removed because pg would otherwise apply its own (stricter) reading of it on top of these settings.
function poolConfig(url) {
  const parsed = new URL(url);
  const host = parsed.hostname.replace(/^\[|\]$/g, '');
  const isLocal = LOCAL_HOSTS.includes(host) || parsed.searchParams.has('host');
  if (isLocal) return { connectionString: url };
  parsed.searchParams.delete('sslmode');
  parsed.searchParams.delete('supa'); // Supabase's own marker, not a Postgres setting
  const isSupabase = /(^|\.)(supabase\.co|supabase\.com)$/.test(host);
  return { connectionString: parsed.toString(), ssl: { rejectUnauthorized: !isSupabase } };
}

// Created on first use; a small pool suits serverless functions, which each hold their own.
function getPool() {
  if (!isDatabaseConfigured()) {
    throw new Error('DATABASE_URL (or POSTGRES_URL) is not set.');
  }
  if (!pool) {
    pool = new Pool({ ...poolConfig(connectionString()), max: 3, idleTimeoutMillis: 10000 });
    pool.on('error', (err) => console.error('Postgres pool error:', err.message));
  }
  return pool;
}

// Runs one parameterized query and returns its rows.
async function query(text, params = []) {
  const result = await getPool().query(text, params);
  return result.rows;
}

// Runs fn(client) inside BEGIN/COMMIT, rolling back if it throws.
async function withTransaction(fn) {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function closePool() {
  if (pool) {
    await pool.end();
    pool = null;
  }
}

module.exports = { poolConfig, isDatabaseConfigured, query, withTransaction, closePool };
