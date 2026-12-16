// Postgres connection shared by the Express server and the Vercel functions.
// DATABASE_URL comes from the environment (Neon's pooled connection string in production).
const { Pool, types } = require('pg');

// Return BIGINT/COUNT values (type 20) as numbers; ids here stay far below 2^53.
types.setTypeParser(20, (value) => Number(value));

let pool = null;

function isDatabaseConfigured() {
  return Boolean(process.env.DATABASE_URL);
}

// Created on first use; a small pool suits serverless functions, which each hold their own.
function getPool() {
  if (!isDatabaseConfigured()) {
    throw new Error('DATABASE_URL is not set.');
  }
  if (!pool) {
    pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 3, idleTimeoutMillis: 10000 });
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

module.exports = { isDatabaseConfigured, query, withTransaction, closePool };
