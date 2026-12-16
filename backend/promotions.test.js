// Run with: cd backend && npm test
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { loadPromotionsFile, isPromotionAvailable, availablePromotions } = require('./promotions');
const { answerFromData } = require('./faqBot');

const TZ = 'America/Toronto';
// Wednesday 16 December 2026, 12:30 pm in Mississauga (EST, UTC-5).
const WEDNESDAY_LUNCH = new Date('2026-12-16T17:30:00Z');
// Saturday 19 December 2026, 12:30 pm in Mississauga.
const SATURDAY_LUNCH = new Date('2026-12-19T17:30:00Z');

function lunchPromo(overrides = {}) {
  return {
    id: 'test-lunch',
    name: 'Test Lunch Deal',
    rule: '10% off Express Lunch on weekdays.',
    discount: { type: 'percent', value: '10' },
    eligibility: {
      start_date: null,
      end_date: null,
      days: ['mon', 'tue', 'wed', 'thu', 'fri'],
      start_time: '11:00',
      end_time: '15:00',
      menus: ['Express Lunch'],
      order_types: [],
      min_order_subtotal: null,
    },
    active: true,
    ...overrides,
  };
}

test('an active promotion inside its days and hours is available', () => {
  assert.strictEqual(isPromotionAvailable(lunchPromo(), WEDNESDAY_LUNCH, TZ), true);
});

test('an inactive promotion is never available, even when eligible', () => {
  assert.strictEqual(isPromotionAvailable(lunchPromo({ active: false }), WEDNESDAY_LUNCH, TZ), false);
});

test('only the exact value true switches a promotion on', () => {
  for (const active of ['true', 1, 'yes', undefined, null]) {
    assert.strictEqual(isPromotionAvailable(lunchPromo({ active }), WEDNESDAY_LUNCH, TZ), false, String(active));
  }
});

test('an active promotion outside its eligibility is not available', () => {
  assert.strictEqual(isPromotionAvailable(lunchPromo(), SATURDAY_LUNCH, TZ), false, 'wrong day');
  const evening = new Date('2026-12-16T21:00:00Z'); // 4:00 pm Wednesday
  assert.strictEqual(isPromotionAvailable(lunchPromo(), evening, TZ), false, 'after end time');
  const ended = lunchPromo();
  ended.eligibility = { ...ended.eligibility, end_date: '2026-12-15' };
  assert.strictEqual(isPromotionAvailable(ended, WEDNESDAY_LUNCH, TZ), false, 'past end date');
});

test('a malformed promotion is treated as not available', () => {
  assert.strictEqual(isPromotionAvailable(lunchPromo({ discount: { type: 'bogus', value: '50' } }), WEDNESDAY_LUNCH, TZ), false);
  assert.strictEqual(isPromotionAvailable(lunchPromo({ eligibility: null }), WEDNESDAY_LUNCH, TZ), false);
});

test('availablePromotions keeps only active, eligible ones', () => {
  const list = [lunchPromo({ id: 'on' }), lunchPromo({ id: 'off', active: false })];
  assert.deepStrictEqual(availablePromotions(list, WEDNESDAY_LUNCH, TZ).map((p) => p.id), ['on']);
});

test('the shipped sample promotions are all switched off', () => {
  const { promotions } = loadPromotionsFile(path.join(__dirname, '..', 'data', 'promotions.json'));
  assert.strictEqual(promotions.length, 3);
  for (const promo of promotions) assert.strictEqual(promo.active, false, promo.id);
});

test('the built-in chatbot offers no discount while every promotion is off', () => {
  const newYear = new Date('2026-12-28T17:00:00Z'); // inside the sample New Year dates
  for (const question of ['Any discounts today?', 'Do you have a promo code?', 'any deals for lunch?']) {
    const reply = answerFromData(question, newYear);
    assert.match(reply, /don't have any promotions running right now/, question);
    assert.doesNotMatch(reply, /SAMPLE|% off|\$10\.00 off/, question);
  }
});
