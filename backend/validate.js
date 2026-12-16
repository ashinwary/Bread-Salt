// Input validation for form submissions. Each field function returns { value } or { error }.
// validateFields runs a set of rules and collects every error so the form can show them together.

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_PATTERN = /^[0-9+()\-.\s]{7,25}$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

// Trims, strips control characters (keeping line breaks) and enforces length.
function text(raw, { required = false, max = 200 } = {}) {
  if (raw === undefined || raw === null || raw === '') {
    return required ? { error: 'is required' } : { value: null };
  }
  if (typeof raw !== 'string') return { error: 'must be text' };
  // eslint-disable-next-line no-control-regex
  const value = raw.replace(/[\u0000-\u0009\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
  if (value === '') return required ? { error: 'is required' } : { value: null };
  if (value.length > max) return { error: `must be ${max} characters or fewer` };
  return { value };
}

function email(raw, { required = false } = {}) {
  const result = text(raw, { required, max: 254 });
  if (result.error || result.value === null) return result;
  return EMAIL_PATTERN.test(result.value) ? { value: result.value.toLowerCase() } : { error: 'must be a valid email address' };
}

function phone(raw, { required = false } = {}) {
  const result = text(raw, { required, max: 25 });
  if (result.error || result.value === null) return result;
  const digits = result.value.replace(/\D/g, '');
  return PHONE_PATTERN.test(result.value) && digits.length >= 7 && digits.length <= 15
    ? { value: result.value }
    : { error: 'must be a valid phone number' };
}

function integer(raw, { required = false, min, max } = {}) {
  if (raw === undefined || raw === null || raw === '') {
    return required ? { error: 'is required' } : { value: null };
  }
  const value = typeof raw === 'string' && /^\d+$/.test(raw.trim()) ? Number(raw) : raw;
  if (!Number.isInteger(value) || value < min || value > max) {
    return { error: `must be a whole number from ${min} to ${max}` };
  }
  return { value };
}

function oneOf(raw, allowed, { required = true } = {}) {
  if (raw === undefined || raw === null || raw === '') {
    return required ? { error: 'is required' } : { value: null };
  }
  return allowed.includes(raw) ? { value: raw } : { error: `must be one of: ${allowed.join(', ')}` };
}

// Today's date in the restaurant's time zone, as YYYY-MM-DD.
function todayInToronto() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto' }).format(new Date());
}

// A YYYY-MM-DD date from today up to maxDaysAhead days out.
function futureDate(raw, { required = false, maxDaysAhead = 365 } = {}) {
  const result = text(raw, { required, max: 10 });
  if (result.error || result.value === null) return result;
  if (!DATE_PATTERN.test(result.value)) return { error: 'must be a date in YYYY-MM-DD format' };
  const parsed = new Date(`${result.value}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== result.value) {
    return { error: 'must be a real date' };
  }
  const today = new Date(`${todayInToronto()}T00:00:00Z`);
  const daysAhead = (parsed - today) / 86400000;
  if (daysAhead < 0) return { error: 'cannot be in the past' };
  if (daysAhead > maxDaysAhead) return { error: `must be within ${maxDaysAhead} days` };
  return { value: result.value };
}

function timeOfDay(raw, { required = false } = {}) {
  const result = text(raw, { required, max: 5 });
  if (result.error || result.value === null) return result;
  return TIME_PATTERN.test(result.value) ? { value: result.value } : { error: 'must be a time in HH:MM (24-hour) format' };
}

// Runs { field: () => result } rules. Returns { values } or { errors: { field: message } }.
function validateFields(rules) {
  const values = {};
  const errors = {};
  for (const [field, rule] of Object.entries(rules)) {
    const result = rule();
    if (result.error) errors[field] = `${field} ${result.error}`;
    else values[field] = result.value;
  }
  return Object.keys(errors).length > 0 ? { errors } : { values };
}

// Bots tend to fill every field; real visitors never see the hidden "website" field.
function isHoneypotFilled(body) {
  return typeof body.website === 'string' && body.website.trim() !== '';
}

module.exports = { text, email, phone, integer, oneOf, futureDate, timeOfDay, validateFields, isHoneypotFilled, todayInToronto };
