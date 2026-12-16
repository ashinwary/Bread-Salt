// Run with: cd backend && npm test
const test = require('node:test');
const assert = require('node:assert');
const menu = require('../data/menu.json');
const restaurant = require('../data/restaurant.json');
const { buildSystemPrompt, sanitizeHistory, MAX_HISTORY_MESSAGES } = require('./chat');

test('system prompt includes the full menu and restaurant data, unchanged', () => {
  const prompt = buildSystemPrompt();
  const menuBlock = prompt.match(/<menu_data>\n([\s\S]*?)\n<\/menu_data>/);
  const restaurantBlock = prompt.match(/<restaurant_data>\n([\s\S]*?)\n<\/restaurant_data>/);
  assert.ok(menuBlock, 'menu data block is present');
  assert.ok(restaurantBlock, 'restaurant data block is present');
  assert.deepStrictEqual(JSON.parse(menuBlock[1]), menu);
  assert.deepStrictEqual(JSON.parse(restaurantBlock[1]), restaurant);
  assert.ok(!prompt.includes('{{'), 'no placeholders left');
});

test('system prompt tells the bot never to invent items or prices', () => {
  const prompt = buildSystemPrompt();
  assert.match(prompt, /Never invent anything/);
  assert.match(prompt, /don't guess/);
});

test('only the most recent messages are sent', () => {
  const history = Array.from({ length: 30 }, (_, i) => ({
    role: i % 2 === 0 ? 'user' : 'assistant',
    content: `message ${i}`,
  }));
  const turns = sanitizeHistory(history);
  assert.ok(turns.length <= MAX_HISTORY_MESSAGES);
  assert.strictEqual(turns[0].role, 'user');
  assert.strictEqual(turns[turns.length - 1].content, 'message 29');
});
