// Reads data/promotions.json and decides which promotions the chatbot may mention or apply.
// A promotion is available only when "active" is exactly true and today's date, weekday and
// time (in the restaurant's time zone) meet its eligibility. Anything malformed counts as
// not available, so a typo can never switch a discount on.
const fs = require('fs');
const path = require('path');

const PROMOTIONS_FILE = path.join(__dirname, '..', 'data', 'promotions.json');
const DEFAULT_TIME_ZONE = 'America/Toronto';
const DAY_CODES = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

function loadPromotionsFile(file = PROMOTIONS_FILE) {
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  return {
    timeZone: data.timezone || DEFAULT_TIME_ZONE,
    promotions: Array.isArray(data.promotions) ? data.promotions : [],
  };
}

// Returns today's date ("2026-12-16"), weekday ("wed") and time ("14:05") in the given time zone.
function localNow(date, timeZone) {
  const parts = {};
  const format = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  for (const part of format.formatToParts(date)) parts[part.type] = part.value;
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    day: parts.weekday.slice(0, 3).toLowerCase(),
    time: `${parts.hour}:${parts.minute}`,
  };
}

function isOptional(value, pattern) {
  return value === null || value === undefined || (typeof value === 'string' && pattern.test(value));
}

// Checks the fields the rules depend on, so a malformed entry is never treated as live.
function isWellFormed(promo) {
  if (!promo || typeof promo !== 'object') return false;
  if (typeof promo.id !== 'string' || typeof promo.name !== 'string' || typeof promo.rule !== 'string') return false;
  const discount = promo.discount;
  if (!discount || !['percent', 'fixed_amount'].includes(discount.type) || typeof discount.value !== 'string') {
    return false;
  }
  const e = promo.eligibility;
  if (!e || typeof e !== 'object') return false;
  if (!isOptional(e.start_date, DATE_PATTERN) || !isOptional(e.end_date, DATE_PATTERN)) return false;
  if (!isOptional(e.start_time, TIME_PATTERN) || !isOptional(e.end_time, TIME_PATTERN)) return false;
  if (e.days !== undefined && !(Array.isArray(e.days) && e.days.every((d) => DAY_CODES.includes(d)))) return false;
  return true;
}

// Date range is inclusive; the time window includes the start and excludes the end.
function meetsSchedule(eligibility, now) {
  const { start_date: startDate, end_date: endDate, days, start_time: startTime, end_time: endTime } = eligibility;
  if (startDate && now.date < startDate) return false;
  if (endDate && now.date > endDate) return false;
  if (Array.isArray(days) && days.length > 0 && !days.includes(now.day)) return false;
  if (startTime && now.time < startTime) return false;
  if (endTime && now.time >= endTime) return false;
  return true;
}

function isPromotionAvailable(promo, date = new Date(), timeZone = DEFAULT_TIME_ZONE) {
  if (!isWellFormed(promo) || promo.active !== true) return false;
  return meetsSchedule(promo.eligibility, localNow(date, timeZone));
}

function availablePromotions(promotions, date = new Date(), timeZone = DEFAULT_TIME_ZONE) {
  return promotions.filter((promo) => isPromotionAvailable(promo, date, timeZone));
}

function formatDiscount(discount) {
  return discount.type === 'percent' ? `${discount.value}% off` : `$${discount.value} off`;
}

// The conditions a guest must still meet that can't be checked from the clock alone.
function orderConditions(eligibility) {
  const conditions = [];
  if (Array.isArray(eligibility.menus) && eligibility.menus.length) {
    conditions.push(`applies to: ${eligibility.menus.join(', ')}`);
  }
  if (Array.isArray(eligibility.order_types) && eligibility.order_types.length) {
    conditions.push(`for ${eligibility.order_types.join(' or ')} orders`);
  }
  if (eligibility.min_order_subtotal) conditions.push(`minimum order $${eligibility.min_order_subtotal} before tax`);
  return conditions;
}

function describePromotion(promo) {
  const conditions = orderConditions(promo.eligibility);
  const extra = conditions.length ? ` (${conditions.join('; ')})` : '';
  return `• ${promo.name}: ${formatDiscount(promo.discount)}. ${promo.rule}${extra}`;
}

module.exports = {
  loadPromotionsFile,
  isPromotionAvailable,
  availablePromotions,
  describePromotion,
};
