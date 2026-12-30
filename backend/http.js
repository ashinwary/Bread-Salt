// Small request/response helpers that work with both Express and Vercel's Node functions.
const crypto = require('crypto');
const { isDatabaseConfigured, query, withTransaction } = require('./db');

function sendJson(res, status, body) {
  res.status(status).json(body);
}

// Returns false (and answers 405) when the method isn't one of `allowed`.
function allowMethods(req, res, allowed) {
  if (allowed.includes(req.method)) return true;
  res.setHeader('Allow', allowed.join(', '));
  sendJson(res, 405, { error: 'Method not allowed.' });
  return false;
}

// Returns the parsed JSON body, or null after answering 400/415.
// Vercel's req.body getter throws on invalid JSON; Express has already parsed it.
function readJsonBody(req, res) {
  const contentType = String(req.headers['content-type'] || '');
  if (!contentType.includes('application/json')) {
    sendJson(res, 415, { error: 'Content-Type must be application/json.' });
    return null;
  }
  let body;
  try {
    body = req.body;
    if (typeof body === 'string') body = JSON.parse(body);
  } catch {
    sendJson(res, 400, { error: 'Request body must be valid JSON.' });
    return null;
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    sendJson(res, 400, { error: 'Request body must be a JSON object.' });
    return null;
  }
  return body;
}

// Returns false (and answers 503) when no database is configured yet.
function requireDatabase(res) {
  if (isDatabaseConfigured()) return true;
  sendJson(res, 503, { error: 'This service is not available yet. Please call the restaurant.' });
  return false;
}

function clientIpHash(req) {
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  const ip = forwarded || (req.socket && req.socket.remoteAddress) || 'unknown';
  const salt = process.env.IP_HASH_SALT || 'bread-salt';
  return crypto.createHash('sha256').update(`${salt}:${ip}`).digest('hex');
}

const RATE_LIMIT_WINDOW_MINUTES = 60;

// How many times this visitor has recorded `action` within the window.
async function countRecentActions(req, action) {
  const [{ count }] = await query(
    `SELECT count(*)::int AS count FROM rate_limits
     WHERE ip_hash = $1 AND action = $2 AND created_at > now() - make_interval(mins => $3)`,
    [clientIpHash(req), action, RATE_LIMIT_WINDOW_MINUTES],
  );
  return count;
}

async function recordAction(req, action) {
  await query('INSERT INTO rate_limits (ip_hash, action) VALUES ($1, $2)', [clientIpHash(req), action]);
  await dropOldEntries();
}

// Keeps the table small. A day is the longest window in use.
async function dropOldEntries() {
  await query("DELETE FROM rate_limits WHERE created_at < now() - interval '1 day'");
}

function sendTooManyRequests(res) {
  res.setHeader('Retry-After', String(RATE_LIMIT_WINDOW_MINUTES * 60));
  sendJson(res, 429, { error: 'Too many requests. Please try again later or call the restaurant.' });
}

// Counts and records in one locked step, so requests sent at the same moment can't slip past the limit together.
async function takeSlot(who, action, max, windowMinutes) {
  return withTransaction(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`${who}:${action}`]);
    const { rows } = await client.query(
      `SELECT count(*)::int AS count FROM rate_limits
       WHERE ip_hash = $1 AND action = $2 AND created_at > now() - make_interval(mins => $3)`,
      [who, action, windowMinutes],
    );
    if (rows[0].count >= max) return false;
    await client.query('INSERT INTO rate_limits (ip_hash, action) VALUES ($1, $2)', [who, action]);
    return true;
  });
}

const DEFAULT_CHAT_DAILY_LIMIT = 300;

// AI chat messages allowed per 24 hours for the whole site. CHAT_DAILY_LIMIT changes it; 0 turns the AI off.
function chatDailyLimit(env = process.env) {
  const raw = (env.CHAT_DAILY_LIMIT || '').trim();
  return /^\d+$/.test(raw) ? Number(raw) : DEFAULT_CHAT_DAILY_LIMIT;
}

// Whether one more AI reply fits the site-wide daily limit. Says no when the limit can't be checked, because each
// reply costs money; the chat then answers with the free built-in helper.
async function isWithinChatBudget() {
  if (!isDatabaseConfigured()) return false;
  try {
    return await takeSlot('all-visitors', 'chat_ai', chatDailyLimit(), 24 * 60);
  } catch (error) {
    console.error('AI chat limit could not be checked:', error.message);
    return false;
  }
}

// Returns false (and answers 429) once a visitor has made `max` submissions of `action` within the window.
async function checkRateLimit(req, res, action, max) {
  if (await isWithinRateLimit(req, action, max)) return true;
  sendTooManyRequests(res);
  return false;
}

// Like checkRateLimit, but never blocks because of a database problem: used where the
// feature still works without a database (the chatbot).
async function checkRateLimitIfPossible(req, res, action, max) {
  if (!isDatabaseConfigured()) return true;
  try {
    return await checkRateLimit(req, res, action, max);
  } catch (error) {
    console.error(`Rate limit check skipped for ${action}:`, error.message);
    return true;
  }
}

// Counts an action against the limit and returns whether it is allowed, without answering the request.
async function isWithinRateLimit(req, action, max) {
  if (!(await takeSlot(clientIpHash(req), action, max, RATE_LIMIT_WINDOW_MINUTES))) return false;
  await dropOldEntries();
  return true;
}

const MIN_ADMIN_TOKEN_LENGTH = 24;

// True when ADMIN_TOKEN is set and long enough; admin stays locked otherwise.
function isAdminConfigured() {
  return (process.env.ADMIN_TOKEN || '').trim().length >= MIN_ADMIN_TOKEN_LENGTH;
}

// Compares hashes so the check takes the same time whatever the input.
// Spaces around either value are ignored, since copy-paste often adds them.
const MAX_FAILED_ADMIN_LOGINS = 10;

// True once this visitor has sent too many wrong admin tokens within the window.
// Database errors are ignored here so staff can still sign in and run "Set up database"
// before the rate_limits table exists.
async function isAdminLockedOut(req) {
  try {
    return (await countRecentActions(req, 'admin_failed_login')) >= MAX_FAILED_ADMIN_LOGINS;
  } catch (error) {
    console.error('Admin lockout check skipped:', error.message);
    return false;
  }
}

async function recordFailedAdminLogin(req) {
  await recordAction(req, 'admin_failed_login').catch((error) => console.error('Failed admin login not recorded:', error.message));
}

function isAdminRequest(req) {
  if (!isAdminConfigured()) return false;
  const expected = process.env.ADMIN_TOKEN.trim();
  const header = String(req.headers.authorization || '');
  const given = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const a = crypto.createHash('sha256').update(given).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

// Wraps a handler so unexpected errors become a JSON 500 without leaking details.
function withErrors(handler) {
  return async (req, res) => {
    try {
      await handler(req, res);
    } catch (error) {
      console.error(`API error on ${req.method} ${req.url}:`, error.message);
      if (!res.headersSent) sendJson(res, 500, { error: 'Something went wrong. Please try again.' });
    }
  };
}

module.exports = {
  sendJson, allowMethods, readJsonBody, requireDatabase, checkRateLimit, checkRateLimitIfPossible, isWithinRateLimit, sendTooManyRequests,
  isWithinChatBudget, chatDailyLimit,
  isAdminConfigured, isAdminRequest, isAdminLockedOut, recordFailedAdminLogin, withErrors,
};
