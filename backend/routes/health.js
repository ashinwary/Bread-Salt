// GET /api/health: reports whether the API is up and the database is reachable (no details exposed).
const { isDatabaseConfigured, query } = require('../db');
const { sendJson, allowMethods, withErrors } = require('../http');

module.exports = withErrors(async (req, res) => {
  if (!allowMethods(req, res, ['GET'])) return;
  res.setHeader('Cache-Control', 'no-store');
  if (!isDatabaseConfigured()) return sendJson(res, 200, { ok: true, database: 'not configured' });
  try {
    const [{ count }] = await query('SELECT count(*)::int AS count FROM menu_items WHERE active');
    sendJson(res, 200, { ok: true, database: 'connected', menuItems: count });
  } catch (error) {
    console.error('Health check database error:', error.message);
    sendJson(res, 503, { ok: false, database: 'unreachable' });
  }
});
