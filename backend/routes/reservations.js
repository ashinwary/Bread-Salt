// POST /api/reservations: a table request. Staff confirm it from the admin page.
const { query } = require('../db');
const { sendJson, allowMethods, readJsonBody, requireDatabase, checkRateLimit, withErrors } = require('../http');
const { alertStaff } = require('../notify');
const v = require('../validate');

module.exports = withErrors(async (req, res) => {
  if (!allowMethods(req, res, ['POST'])) return;
  const body = readJsonBody(req, res);
  if (!body) return;
  if (v.isHoneypotFilled(body)) return sendJson(res, 201, { status: 'pending' });
  if (!requireDatabase(res)) return;

  const { values, errors } = v.validateFields({
    name: () => v.text(body.name, { required: true, max: 100 }),
    phone: () => v.phone(body.phone, { required: true }),
    email: () => v.email(body.email),
    partySize: () => v.integer(body.partySize, { required: true, min: 1, max: 50 }),
    date: () => v.futureDate(body.date, { required: true, maxDaysAhead: 180 }),
    time: () => v.timeOfDay(body.time, { required: true }),
    notes: () => v.text(body.notes, { max: 1000 }),
  });
  if (errors) return sendJson(res, 400, { error: 'Please check the highlighted fields.', fields: errors });
  if (!(await checkRateLimit(req, res, 'reservation', 5))) return;

  const [row] = await query(
    `INSERT INTO reservations (name, phone, email, party_size, date, time, notes)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, status`,
    [values.name, values.phone, values.email, values.partySize, values.date, values.time, values.notes],
  );
  await alertStaff(`New table request for ${values.partySize} on ${values.date} at ${values.time}`);
  sendJson(res, 201, {
    id: row.id,
    status: row.status,
    message: 'Thanks! Your request is received. We will call or email you to confirm your table.',
  });
});
