// Run with: cd backend && npm test
const test = require('node:test');
const assert = require('node:assert');
const { saveInquiry } = require('./chatInquiry');
const { askClaude } = require('./chat');
const { answerFromData } = require('./faqBot');
const { todayInToronto } = require('./validate');

const INQUIRY = { type: 'catering', name: 'Test Guest', phone: '905-555-0100', event_date: todayInToronto(), guests: 80, details: 'Wedding' };

function fakeDb(existing = []) {
  const calls = [];
  return {
    calls,
    isDatabaseConfigured: () => true,
    query: async (sql, params) => { calls.push({ sql, params }); return sql.startsWith('SELECT') ? existing : []; },
  };
}
const inserts = (db) => db.calls.filter((c) => c.sql.includes('INSERT'));

test('saves a complete catering inquiry', async () => {
  const db = fakeDb();
  assert.strictEqual((await saveInquiry(INQUIRY, async () => true, db)).saved, true);
  assert.match(inserts(db)[0].sql, /INTO enquiries/);
  assert.deepStrictEqual(inserts(db)[0].params.slice(0, 5), ['catering', 'Test Guest', '905-555-0100', todayInToronto(), 80]);
});

test('saves a question as a contact message', async () => {
  const db = fakeDb();
  const question = { type: 'question', name: 'Test Guest', phone: '905-555-0100', details: 'Is there sesame in the naan?' };
  assert.strictEqual((await saveInquiry(question, async () => true, db)).saved, true);
  assert.match(inserts(db)[0].sql, /INTO contact_messages/);
});

test('does not save incomplete, repeated or rate-limited inquiries', async () => {
  for (const missing of ['name', 'phone', 'event_date', 'guests', 'details']) {
    const db = fakeDb();
    const result = await saveInquiry({ ...INQUIRY, [missing]: undefined }, async () => true, db);
    assert.strictEqual(result.saved, false, missing);
    assert.match(result.message, new RegExp(missing));
    assert.strictEqual(db.calls.length, 0);
  }
  const repeated = fakeDb([{ id: 1 }]);
  assert.strictEqual((await saveInquiry(INQUIRY, async () => true, repeated)).saved, true);
  assert.strictEqual(inserts(repeated).length, 0);
  const limited = fakeDb();
  assert.strictEqual((await saveInquiry(INQUIRY, async () => false, limited)).saved, false);
  assert.strictEqual(inserts(limited).length, 0);
});

test('a database error is reported as not saved', async () => {
  const db = { isDatabaseConfigured: () => true, query: async () => { throw new Error('down'); } };
  assert.strictEqual((await saveInquiry(INQUIRY, async () => true, db)).saved, false);
});

function fakeClient(responses) {
  const requests = [];
  const create = async (request) => {
    requests.push({ ...request, messages: [...request.messages] });
    const next = responses.shift();
    if (next instanceof Error) throw next;
    return next;
  };
  return { requests, beta: { messages: { create } } };
}
const TOOL_CALL = { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't1', name: 'pass_to_staff', input: INQUIRY }] };

test('passes the inquiry to staff, then returns the closing reply', async () => {
  const client = fakeClient([TOOL_CALL, { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Staff will contact you.' }] }]);
  const received = [];
  const result = await askClaude([{ role: 'user', content: 'hi' }], async (i) => { received.push(i); return { saved: true, message: 'Saved.' }; }, client);
  assert.strictEqual(result.text, 'Staff will contact you.');
  assert.deepStrictEqual(received, [INQUIRY]);
  assert.strictEqual(client.requests[1].messages[2].content[0].tool_use_id, 't1');
});

test('still confirms a saved inquiry when the closing reply fails', async () => {
  const save = async () => ({ saved: true, message: 'Saved.' });
  const result = await askClaude([{ role: 'user', content: 'hi' }], save, fakeClient([TOOL_CALL, new Error('timeout')]));
  assert.match(result.text, /passed to our staff/);
});

test('stops after a few tool rounds', async () => {
  const client = fakeClient([TOOL_CALL, TOOL_CALL, TOOL_CALL, { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Done.' }] }]);
  const result = await askClaude([{ role: 'user', content: 'hi' }], async () => ({ saved: false, message: 'NOT saved.' }), client);
  assert.strictEqual(result.text, 'Done.');
  assert.strictEqual(client.requests[3].tool_choice.type, 'none');
});

test('built-in answers: halal is confirmed, allergies are never called safe', () => {
  assert.match(answerFromData('Is the meat halal?'), /All meat is halal/);
  const allergy = answerFromData('I have a nut allergy');
  assert.match(allergy, /confirm with the restaurant before ordering/);
  assert.doesNotMatch(allergy, /\bsafe\b|free of/);
});

test('built-in answers: a Dari, Pashto or Urdu message always gets the allergy notice and phone number', () => {
  for (const message of ['آیا گوشت شما حلال است؟ من به بادام هم حساسیت دارم', 'زه حساسیت لرم', 'مجھے بادام سے الرجی ہے']) {
    const reply = answerFromData(message);
    assert.match(reply, /confirm with the restaurant before ordering/);
    assert.match(reply, /905-277-2521/);
  }
  assert.match(answerFromData('آیا گوشت شما حلال است؟'), /All meat is halal/);
});
