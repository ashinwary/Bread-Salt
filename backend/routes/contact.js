// POST /api/contact: a general message to the restaurant.
const { query } = require('../db');
const { sendJson, allowMethods, readJsonBody, requireDatabase, checkRateLimit, withErrors } = require('../http');
const { alertStaff } = require('../notify');
const v = require('../validate');

module.exports = withErrors(async (req, res) => {
  if (!allowMethods(req, res, ['POST'])) return;
  const body = readJsonBody(req, res);
  if (!body) return;
  if (v.isHoneypotFilled(body)) return sendJson(res, 201, { status: 'new' });
  if (!requireDatabase(res)) return;

  const { values, errors } = v.validateFields({
    name: () => v.text(body.name, { required: true, max: 100 }),
    phone: () => v.phone(body.phone),
    email: () => v.email(body.email),
    message: () => v.text(body.message, { required: true, max: 3000 }),
  });
  if (errors) return sendJson(res, 400, { error: 'Please check the highlighted fields.', fields: errors });
  if (!values.phone && !values.email) {
    return sendJson(res, 400, { error: 'Please give a phone number or an email address.', fields: { phone: 'phone or email is required' } });
  }
  if (!(await checkRateLimit(req, res, 'contact', 5))) return;

  const [row] = await query(
    'INSERT INTO contact_messages (name, phone, email, message) VALUES ($1, $2, $3, $4) RETURNING id, status',
    [values.name, values.phone, values.email, values.message],
  );
  await alertStaff('New message');
  sendJson(res, 201, { id: row.id, status: row.status, message: 'Thanks for your message! We will get back to you soon.' });
});
