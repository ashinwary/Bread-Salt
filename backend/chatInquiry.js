// Lets the chat assistant pass a catering, event or general inquiry to staff.
// Rows go to the same tables as the website forms, so staff see them on the admin page.
const { isDatabaseConfigured, query } = require('./db');
const { alertStaff } = require('./notify');
const v = require('./validate');

const INQUIRY_TOOL = {
  name: 'pass_to_staff',
  description:
    'Save a customer inquiry so restaurant staff can see it and contact the customer. Use it for catering, private events, ' +
    'or a question you cannot answer, and only with details the customer gave in this chat. Write details in English.',
  input_schema: {
    type: 'object',
    properties: {
      type: { type: 'string', enum: ['catering', 'private_event', 'question'] },
      name: { type: 'string' },
      phone: { type: 'string' },
      event_date: { type: 'string', description: 'YYYY-MM-DD. Required for catering and private_event.' },
      guests: { type: 'integer', description: 'Required for catering and private_event.' },
      details: { type: 'string', description: 'Type of event and any requests, or the question.' },
    },
    required: ['type', 'name', 'phone', 'details'],
  },
};

const NOT_SAVED = 'NOT saved. Tell the customer it could not be sent, and ask them to call the restaurant.';

// Returns { saved, message }; the message is for the assistant, not the customer. Never throws.
// `allowInquiry` applies the per-visitor limit and is only called for a valid, new inquiry.
async function saveInquiry(input, allowInquiry = async () => true, db = { isDatabaseConfigured, query }) {
  const raw = input && typeof input === 'object' ? input : {};
  const isEvent = raw.type !== 'question';
  const { values, errors } = v.validateFields({
    type: () => v.oneOf(raw.type, ['catering', 'private_event', 'question']),
    name: () => v.text(raw.name, { required: true, max: 100 }),
    phone: () => v.phone(raw.phone, { required: true }),
    event_date: () => (isEvent ? v.futureDate(raw.event_date, { required: true, maxDaysAhead: 730 }) : { value: null }),
    guests: () => (isEvent ? v.integer(raw.guests, { required: true, min: 1, max: 2000 }) : { value: null }),
    details: () => v.text(raw.details, { required: true, max: 2900 }),
  });
  if (errors) return { saved: false, message: `NOT saved. Ask the customer to correct this: ${Object.values(errors).join('; ')}.` };
  if (!db.isDatabaseConfigured()) return { saved: false, message: NOT_SAVED };

  const details = `[From website chat] ${values.details}`;
  try {
    const duplicates = isEvent
      ? await db.query(
        `SELECT id FROM enquiries WHERE phone = $1 AND type = $2 AND event_date = $3 AND guests = $4 AND details = $5
         AND created_at > now() - interval '1 day' LIMIT 1`,
        [values.phone, values.type, values.event_date, values.guests, details],
      )
      : await db.query(
        `SELECT id FROM contact_messages WHERE phone = $1 AND message = $2 AND created_at > now() - interval '1 day' LIMIT 1`,
        [values.phone, details],
      );
    if (duplicates.length) return { saved: true, message: 'Already saved earlier. Do not save it again.' };
    if (!(await allowInquiry())) return { saved: false, message: NOT_SAVED };

    if (isEvent) {
      await db.query(
        `INSERT INTO enquiries (type, name, phone, event_date, guests, details) VALUES ($1, $2, $3, $4, $5, $6)`,
        [values.type, values.name, values.phone, values.event_date, values.guests, details],
      );
    } else {
      await db.query('INSERT INTO contact_messages (name, phone, message) VALUES ($1, $2, $3)', [values.name, values.phone, details]);
    }
    await alertStaff(isEvent ? 'New event or catering enquiry from the chat' : 'New question from the chat');
    return { saved: true, message: 'Saved for staff.' };
  } catch (error) {
    console.error('Chat inquiry not saved:', error.message);
    return { saved: false, message: NOT_SAVED };
  }
}

module.exports = { INQUIRY_TOOL, saveInquiry };
