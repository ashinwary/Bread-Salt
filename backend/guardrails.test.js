// Run with: cd backend && npm test
const test = require('node:test');
const assert = require('node:assert');
const { alertStaff } = require('./notify');
const { chatDailyLimit, isWithinChatBudget } = require('./http');
const { handleChat } = require('./chat');

const env = { RESEND_API_KEY: 'k', ALERT_FROM: 'a@example.com', ALERT_TO: 'b@example.com, c@example.com' };

test('staff alert goes to every address', async () => {
  let sent;
  const fetchImpl = async (url, options) => { sent = JSON.parse(options.body); return { ok: true }; };
  assert.strictEqual(await alertStaff('New message', { env, fetchImpl }), true);
  assert.deepStrictEqual(sent.to, ['b@example.com', 'c@example.com']);
});

test('a failed or unconfigured alert never throws', async () => {
  const fetchImpl = async () => { throw new Error('down'); };
  assert.strictEqual(await alertStaff('x', { env, fetchImpl }), false);
  assert.strictEqual(await alertStaff('x', { env: {}, fetchImpl }), false);
});

test('daily AI limit has a safe default', () => {
  assert.strictEqual(chatDailyLimit({}), 300);
  assert.strictEqual(chatDailyLimit({ CHAT_DAILY_LIMIT: 'lots' }), 300);
  assert.strictEqual(chatDailyLimit({ CHAT_DAILY_LIMIT: '0' }), 0);
});

test('without a way to check the limit, the AI is not called', async () => {
  const saved = { ...process.env };
  delete process.env.DATABASE_URL;
  delete process.env.POSTGRES_URL;
  process.env.ANTHROPIC_API_KEY = 'not-a-real-key';
  try {
    assert.strictEqual(await isWithinChatBudget(), false);
    const { status, body } = await handleChat({ message: 'What are your hours?' }, { allowClaude: isWithinChatBudget });
    assert.strictEqual(status, 200);
    assert.strictEqual(body.fallback, true);
  } finally {
    process.env = saved;
  }
});
