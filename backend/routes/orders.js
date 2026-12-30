// POST /api/orders: place a pickup order (no online payment; the customer pays at the restaurant).
// GET  /api/orders?id=..&token=..: check an order's status with the token returned when it was placed.
const crypto = require('crypto');
const { query, withTransaction } = require('../db');
const { sendJson, allowMethods, readJsonBody, requireDatabase, checkRateLimit, withErrors } = require('../http');
const v = require('../validate');

const MAX_LINES = 30;

function formatCad(cents) {
  return `$${(cents / 100).toFixed(2)}`;
}

// Validates the items array: [{ priceId, quantity, notes? }]. Returns { lines } or { error }.
function validateLines(rawItems) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) return { error: 'items must be a non-empty list' };
  if (rawItems.length > MAX_LINES) return { error: `items can have at most ${MAX_LINES} lines` };
  const lines = [];
  for (const [index, raw] of rawItems.entries()) {
    if (!raw || typeof raw !== 'object') return { error: `items[${index}] must be an object` };
    const priceId = v.integer(raw.priceId, { required: true, min: 1, max: 2147483647 });
    const quantity = v.integer(raw.quantity, { required: true, min: 1, max: 50 });
    const notes = v.text(raw.notes, { max: 200 });
    const failed = [['priceId', priceId], ['quantity', quantity], ['notes', notes]].find(([, r]) => r.error);
    if (failed) return { error: `items[${index}].${failed[0]} ${failed[1].error}` };
    lines.push({ priceId: priceId.value, quantity: quantity.value, notes: notes.value });
  }
  return { lines };
}

// Looks up the current, orderable menu prices for the requested lines.
async function pricesById(priceIds) {
  const rows = await query(
    `SELECT p.id, p.label, p.amount_cents, i.name AS item_name
       FROM menu_item_prices p
       JOIN menu_items i ON i.id = p.item_id AND i.active
      WHERE p.id = ANY($1::int[]) AND p.amount_cents IS NOT NULL`,
    [priceIds],
  );
  return new Map(rows.map((row) => [row.id, row]));
}

async function placeOrder(req, res) {
  const body = readJsonBody(req, res);
  if (!body) return;
  if (v.isHoneypotFilled(body)) return sendJson(res, 201, { status: 'received' });
  if (!requireDatabase(res)) return;

  const { values, errors } = v.validateFields({
    name: () => v.text(body.name, { required: true, max: 100 }),
    phone: () => v.phone(body.phone, { required: true }),
    email: () => v.email(body.email),
    pickupTime: () => v.timeOfDay(body.pickupTime),
    notes: () => v.text(body.notes, { max: 1000 }),
  });
  const { lines, error: itemsError } = validateLines(body.items);
  if (errors || itemsError) {
    return sendJson(res, 400, { error: 'Please check your order.', fields: { ...errors, ...(itemsError && { items: itemsError }) } });
  }

  const prices = await pricesById(lines.map((line) => line.priceId));
  const missing = lines.filter((line) => !prices.has(line.priceId));
  if (missing.length > 0) {
    return sendJson(res, 400, {
      error: 'Some items are not available to order online.',
      fields: { items: `unavailable priceId: ${missing.map((line) => line.priceId).join(', ')}` },
    });
  }
  if (!(await checkRateLimit(req, res, 'order', 10))) return;

  const priced = lines.map((line) => ({ ...line, ...prices.get(line.priceId) }));
  const subtotalCents = priced.reduce((sum, line) => sum + line.amount_cents * line.quantity, 0);
  const lookupToken = crypto.randomBytes(18).toString('base64url');

  const order = await withTransaction(async (client) => {
    // Pickup time is today, restaurant time (America/Toronto); null means as soon as possible.
    const { rows } = await client.query(
      `INSERT INTO orders (lookup_token, name, phone, email, pickup_time, notes, subtotal_cents)
       VALUES ($1, $2, $3, $4,
               CASE WHEN $5::text IS NULL THEN NULL
                    ELSE ((now() AT TIME ZONE 'America/Toronto')::date + $5::time) AT TIME ZONE 'America/Toronto' END,
               $6, $7)
       RETURNING id, status, pickup_time, created_at`,
      [lookupToken, values.name, values.phone, values.email, values.pickupTime, values.notes, subtotalCents],
    );
    for (const line of priced) {
      await client.query(
        `INSERT INTO order_items (order_id, price_id, item_name, price_label, amount_cents, quantity, notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [rows[0].id, line.id, line.item_name, line.label, line.amount_cents, line.quantity, line.notes],
      );
    }
    return rows[0];
  });

  sendJson(res, 201, {
    id: order.id,
    lookupToken,
    status: order.status,
    pickupTime: order.pickup_time,
    items: priced.map((line) => ({ name: line.item_name, price: line.label, quantity: line.quantity, notes: line.notes })),
    subtotal: formatCad(subtotalCents),
    message: 'Order received. The subtotal is before tax; please pay when you pick up. We will call if anything changes.',
  });
}

async function getOrderStatus(req, res) {
  if (!requireDatabase(res)) return;
  const id = v.integer(req.query.id, { required: true, min: 1, max: Number.MAX_SAFE_INTEGER });
  const token = v.text(req.query.token, { required: true, max: 64 });
  if (id.error || token.error) return sendJson(res, 400, { error: 'id and token are required.' });

  const [order] = await query(
    'SELECT id, status, pickup_time, subtotal_cents, created_at FROM orders WHERE id = $1 AND lookup_token = $2',
    [id.value, token.value],
  );
  if (!order) return sendJson(res, 404, { error: 'Order not found.' });
  const items = await query(
    'SELECT item_name, price_label, quantity, notes FROM order_items WHERE order_id = $1 ORDER BY id',
    [order.id],
  );
  sendJson(res, 200, {
    id: order.id,
    status: order.status,
    pickupTime: order.pickup_time,
    createdAt: order.created_at,
    subtotal: formatCad(order.subtotal_cents),
    items: items.map((item) => ({ name: item.item_name, price: item.price_label, quantity: item.quantity, notes: item.notes })),
  });
}

// The site sends customers to the restaurant's own ordering page, so this stays closed unless ORDERS_ENABLED is "true".
const isOrderingOpen = () => (process.env.ORDERS_ENABLED || '').trim() === 'true';

module.exports = withErrors(async (req, res) => {
  if (!allowMethods(req, res, ['GET', 'POST'])) return;
  if (!isOrderingOpen()) return sendJson(res, 404, { error: 'Online ordering is not available here. Please call the restaurant.' });
  if (req.method === 'POST') return placeOrder(req, res);
  return getOrderStatus(req, res);
});
