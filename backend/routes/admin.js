// /api/admin: staff-only access, protected by the ADMIN_TOKEN environment variable (sent as a Bearer token).
// GET   ?resource=reservations|enquiries|contact|orders|chat[&status=..][&limit=..]  lists records, newest first
// GET   ?resource=orders&id=..                                                    one order with its items
// PATCH { resource, id, status }                                                  updates a record's status
// POST  { action: "setup" }                                                      creates tables and re-seeds the menu from data/
const { query } = require('../db');
const {
  sendJson, allowMethods, readJsonBody, requireDatabase, sendTooManyRequests,
  isAdminConfigured, isAdminRequest, isAdminLockedOut, recordFailedAdminLogin, withErrors,
} = require('../http');
const v = require('../validate');
const { setupDatabase } = require('../db/setup');

// Fixed table and column names: request values never become part of the SQL text.
const RESOURCES = {
  reservations: {
    table: 'reservations',
    columns: 'id, name, phone, email, party_size, date::text AS date, to_char(time, \'HH24:MI\') AS time, notes, status, created_at',
    orderBy: 'date DESC, time DESC',
    statuses: ['pending', 'confirmed', 'declined', 'cancelled', 'completed'],
  },
  enquiries: {
    table: 'enquiries',
    columns: 'id, type, name, phone, email, event_date::text AS event_date, guests, details, status, created_at',
    orderBy: 'created_at DESC',
    statuses: ['new', 'contacted', 'booked', 'closed'],
  },
  contact: {
    table: 'contact_messages',
    columns: 'id, name, phone, email, message, status, created_at',
    orderBy: 'created_at DESC',
    statuses: ['new', 'replied', 'closed'],
  },
  orders: {
    table: 'orders',
    columns: 'id, name, phone, email, pickup_time, notes, subtotal_cents, status, created_at',
    orderBy: 'created_at DESC',
    statuses: ['received', 'confirmed', 'preparing', 'ready', 'completed', 'cancelled'],
  },
  chat: {
    table: 'chat_logs',
    columns: "id, user_message, reply, fallback, to_jsonb(chat_logs) ->> 'error' AS error, created_at",
    orderBy: 'created_at DESC',
    statuses: null,
  },
};

async function listRecords(req, res, resource) {
  const config = RESOURCES[resource];
  const limit = v.integer(req.query.limit, { min: 1, max: 500 });
  const status = config.statuses ? v.oneOf(req.query.status, config.statuses, { required: false }) : { value: null };
  if (limit.error || status.error) return sendJson(res, 400, { error: limit.error ? `limit ${limit.error}` : `status ${status.error}` });

  const where = status.value ? 'WHERE status = $2' : '';
  const params = status.value ? [limit.value || 100, status.value] : [limit.value || 100];
  const rows = await query(`SELECT ${config.columns} FROM ${config.table} ${where} ORDER BY ${config.orderBy} LIMIT $1`, params);
  sendJson(res, 200, { resource, statuses: config.statuses, records: rows });
}

async function getOrder(res, rawId) {
  const id = v.integer(rawId, { required: true, min: 1, max: Number.MAX_SAFE_INTEGER });
  if (id.error) return sendJson(res, 400, { error: `id ${id.error}` });
  const [order] = await query(`SELECT ${RESOURCES.orders.columns} FROM orders WHERE id = $1`, [id.value]);
  if (!order) return sendJson(res, 404, { error: 'Order not found.' });
  order.items = await query(
    'SELECT item_name, price_label, amount_cents, quantity, notes FROM order_items WHERE order_id = $1 ORDER BY id',
    [id.value],
  );
  sendJson(res, 200, { record: order });
}

async function updateStatus(req, res) {
  const body = readJsonBody(req, res);
  if (!body) return;
  const config = RESOURCES[body.resource];
  if (!config || !config.statuses) return sendJson(res, 400, { error: 'resource must be one with a status.' });
  const id = v.integer(body.id, { required: true, min: 1, max: Number.MAX_SAFE_INTEGER });
  const status = v.oneOf(body.status, config.statuses);
  if (id.error || status.error) return sendJson(res, 400, { error: id.error ? `id ${id.error}` : `status ${status.error}` });

  const rows = await query(
    `UPDATE ${config.table} SET status = $1, updated_at = now() WHERE id = $2 RETURNING id, status`,
    [status.value, id.value],
  );
  if (rows.length === 0) return sendJson(res, 404, { error: 'Record not found.' });
  sendJson(res, 200, { record: rows[0] });
}

async function runSetup(req, res) {
  const body = readJsonBody(req, res);
  if (!body) return;
  if (body.action !== 'setup') return sendJson(res, 400, { error: 'action must be "setup".' });
  const counts = await setupDatabase();
  sendJson(res, 200, { ok: true, ...counts });
}

module.exports = withErrors(async (req, res) => {
  if (!allowMethods(req, res, ['GET', 'PATCH', 'POST'])) return;
  res.setHeader('Cache-Control', 'no-store');
  if (!isAdminConfigured()) {
    return sendJson(res, 503, { error: 'Admin is locked: ADMIN_TOKEN is missing in this deployment or shorter than 24 characters.' });
  }
  if (!requireDatabase(res)) return;
  // Slows down token guessing: a visitor with too many wrong tokens is locked out for an hour.
  if (await isAdminLockedOut(req)) return sendTooManyRequests(res);
  if (!isAdminRequest(req)) {
    await recordFailedAdminLogin(req);
    return sendJson(res, 401, { error: 'Not authorized.' });
  }

  try {
    await routeAdminRequest(req, res);
  } catch (error) {
    // Signed-in staff see the real database error so setup problems can be fixed.
    console.error('Admin database error:', error.message);
    sendJson(res, 500, { error: describeDatabaseError(error) });
  }
});

async function routeAdminRequest(req, res) {
  if (req.method === 'PATCH') return updateStatus(req, res);
  if (req.method === 'POST') return runSetup(req, res);
  const resource = req.query.resource;
  if (!Object.prototype.hasOwnProperty.call(RESOURCES, resource)) {
    return sendJson(res, 400, { error: `resource must be one of: ${Object.keys(RESOURCES).join(', ')}` });
  }
  if (resource === 'orders' && req.query.id) return getOrder(res, req.query.id);
  return listRecords(req, res, resource);
}

// Plain-language hint for common setup problems, followed by the database's own message.
function describeDatabaseError(error) {
  const code = error.code ? ` [${error.code}]` : '';
  const detail = `${error.message}${code}`;
  if (error.code === '42P01') return `The tables don't exist yet. Press "Set up database / reload menu". (${detail})`;
  if (/password authentication failed|Tenant or user not found/i.test(error.message)) {
    return `The database rejected the username or password in the connection string. (${detail})`;
  }
  if (/certificate|SSL|TLS/i.test(error.message)) return `Secure connection to the database failed. (${detail})`;
  if (['ENOTFOUND', 'ENETUNREACH', 'ECONNREFUSED', 'ETIMEDOUT'].includes(error.code)) {
    return `Could not reach the database server. With Supabase, use the pooler connection string (port 6543). (${detail})`;
  }
  return `Database error: ${detail}`;
}
