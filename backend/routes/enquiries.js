// POST /api/enquiries: catering or private event enquiry.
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
    type: () => v.oneOf(body.type, ['catering', 'private_event']),
    name: () => v.text(body.name, { required: true, max: 100 }),
    phone: () => v.phone(body.phone),
    email: () => v.email(body.email),
    eventDate: () => v.futureDate(body.eventDate, { maxDaysAhead: 730 }),
    guests: () => v.integer(body.guests, { min: 1, max: 2000 }),
    details: () => v.text(body.details, { required: true, max: 3000 }),
  });
  if (errors) return sendJson(res, 400, { error: 'Please check the highlighted fields.', fields: errors });
  if (!values.phone && !values.email) {
    return sendJson(res, 400, { error: 'Please give a phone number or an email address.', fields: { phone: 'phone or email is required' } });
  }
  if (!(await checkRateLimit(req, res, 'enquiry', 5))) return;

  const [row] = await query(
    `INSERT INTO enquiries (type, name, phone, email, event_date, guests, details)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, status`,
    [values.type, values.name, values.phone, values.email, values.eventDate, values.guests, values.details],
  );
  await alertStaff(values.type === 'catering' ? 'New catering enquiry' : 'New private event enquiry');
  sendJson(res, 201, { id: row.id, status: row.status, message: 'Thanks! Our events team will be in touch soon.' });
});
