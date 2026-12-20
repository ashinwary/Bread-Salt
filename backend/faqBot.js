// Free, rule-based chat answers built only from data/restaurant.json, data/menu.json
// and data/promotions.json (active, eligible promotions only).
// Used when the Claude API is not available (no key, no credit, or an error), so the
// chatbot still helps guests without any paid AI call.
const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');
const restaurant = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'restaurant.json'), 'utf8'));
const menuData = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'menu.json'), 'utf8'));
const { loadPromotionsFile, availablePromotions, describePromotion } = require('./promotions');

const PROMOTIONS = loadPromotionsFile();

const MAX_ITEMS_SHOWN = 8;

// Words that say nothing about which dish the guest means.
const STOP_WORDS = new Set(
  ('a an and any are can could do does dish dishes for food from get give have how i im in is it its ' +
    'like list me menu much my of on or please price prices cost costs serve sell show some tell the ' +
    'there this to want what whats which with would you your yours do u r we our about need got halal meat')
    .split(' '),
);

// Guest words mapped to words used in the menu's names.
const SYNONYMS = {
  drink: 'beverage', drinks: 'beverage',
  sweet: 'dessert', sweets: 'dessert',
  kid: 'kids', children: 'kids', child: 'kids',
  vegetarian: 'vegan', veg: 'vegan',
  kebab: 'kabob', kebabs: 'kabob', kabab: 'kabob', kababs: 'kabob', kabobs: 'kabob',
  pulao: 'palow', pilaf: 'palow', pilau: 'palow', palaw: 'palow', rice: 'rice',
  starter: 'appetizer', starters: 'appetizer',
  bbq: 'grill', grilled: 'grill', grills: 'grill',
  korma: 'qorma', wings: 'wing',
};

// Lowercases, drops accents and punctuation, and splits into words.
function words(text) {
  return String(text)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
}

// Reduces a word to a simple base form so "desserts" matches "dessert".
function baseWord(word) {
  const mapped = SYNONYMS[word] || word;
  if (mapped.length > 3 && mapped.endsWith('s') && !mapped.endsWith('ss')) return mapped.slice(0, -1);
  return mapped;
}

function baseWords(text) {
  return words(text).map(baseWord);
}

// Flattens the menu into one list of items that remember their menu and section.
function buildItemIndex() {
  const items = [];
  for (const menu of menuData.menus) {
    for (const section of menu.sections) {
      for (const item of section.items) {
        items.push({
          menu: menu.menu,
          menuNote: menu.note || null,
          section: section.section,
          sectionNote: section.note || null,
          name: item.name,
          prices: Array.isArray(item.prices) ? item.prices : [],
          nameWords: new Set(baseWords(item.name)),
          sectionWords: new Set(baseWords(section.section)),
          menuWords: new Set(baseWords(menu.menu)),
        });
      }
    }
  }
  return items;
}

const ITEMS = buildItemIndex();

function hasAny(text, pattern) {
  return pattern.test(text);
}

function fullAddress() {
  const a = restaurant.address;
  return `${a.street}, ${a.city}, ${a.province} ${a.postal_code}`;
}

// Menus that only run at set times, such as Express Lunch.
function timedMenuNotes() {
  return menuData.menus
    .filter((menu) => menu.note && /\d/.test(menu.note))
    .map((menu) => `${menu.menu}: ${menu.note}.`);
}

function formatPrices(item) {
  return item.prices.length ? item.prices.join(' / ') : `price not listed, please call ${restaurant.phone}`;
}

// Scores every item against the guest's words and returns the best matches.
function findMenuItems(message) {
  const query = baseWords(message).filter((word) => !STOP_WORDS.has(word) && word.length > 1);
  if (query.length === 0) return [];

  const scored = ITEMS.map((item) => {
    let score = 0;
    for (const word of query) {
      // A section name ("Desserts") counts as much as a dish name; a menu name counts less.
      if (item.nameWords.has(word) || item.sectionWords.has(word)) score += 2;
      else if (item.menuWords.has(word)) score += 1;
    }
    return { item, score };
  }).filter((entry) => entry.score > 0);
  if (scored.length === 0) return [];

  const best = Math.max(...scored.map((entry) => entry.score));
  return scored.filter((entry) => entry.score === best).map((entry) => entry.item);
}

// Lists matched items with their prices exactly as written in menu.json.
function describeItems(items) {
  const shown = items.slice(0, MAX_ITEMS_SHOWN);
  const lines = shown.map((item) => `• ${item.name} (${item.menu}, ${item.section}): ${formatPrices(item)}`);
  const notes = new Set();
  for (const item of shown) {
    if (item.menuNote) notes.add(`${item.menu} runs ${item.menuNote}.`);
    if (item.sectionNote) notes.add(`${item.section}: ${item.sectionNote}.`);
  }
  let text = `Here's what I found on our menu (prices in CAD):\n${lines.join('\n')}`;
  if (items.length > shown.length) {
    text += `\n…and ${items.length - shown.length} more. Ask about a specific dish, or see the full menu on this page.`;
  }
  if (notes.size) text += `\n${[...notes].join('\n')}`;
  return text;
}

function menuOverview() {
  const names = menuData.menus.map((menu) => menu.menu).join(', ');
  return `Our menu has: ${names}. Ask me about any of these, or a dish by name, and I'll give you the prices.`;
}

// Lists only promotions that are switched on and valid right now; never invents one.
function promotionsAnswer(now) {
  const live = availablePromotions(PROMOTIONS.promotions, now, PROMOTIONS.timeZone);
  if (live.length === 0) {
    return (
      "We don't have any promotions running right now, so I can't apply a discount or code. " +
      `For any other offer, please ask the restaurant at ${restaurant.phone}.`
    );
  }
  return [
    'Promotions available right now:',
    ...live.map(describePromotion),
    'The restaurant takes the discount off when you pay, if your order meets the conditions, and confirms the final total including tax.',
  ].join('\n');
}

function capabilities() {
  return (
    "I can help with our menu and prices, hours, location, reservations, catering and online ordering. " +
    `For anything else, please call us at ${restaurant.phone}.`
  );
}

// Each rule: a test on the lowercased message and the answer it gives.
const INFO_RULES = [
  {
    test: (t) => hasAny(t, /\b(card|credit|debit|pay|payment|paypal|visa|mastercard)\b/),
    answer: () =>
      "I can't take payments in this chat. You pay at the restaurant, or when you order through our online ordering page.",
  },
  {
    test: (t) => hasAny(t, /\b(hours?|open|opening|close|closing|closed|timings?|today|tonight|late)\b/),
    answer: () => [`We're open ${restaurant.hours}.`, ...timedMenuNotes()].join('\n'),
  },
  {
    test: (t) => hasAny(t, /\b(where|address|location|located|directions?|parking|park|find you|map)\b/),
    answer: () => `We're at ${fullAddress()}. ${restaurant.address.note || ''}`.trim(),
  },
  {
    test: (t) => hasAny(t, /\b(phone|call|number|email|e-mail|contact|reach)\b/),
    answer: () => `You can call us at ${restaurant.phone} or email ${restaurant.email}.`,
  },
  {
    test: (t) => hasAny(t, /\b(reserv\w*|book\w*|table)\b/),
    answer: () =>
      `To reserve a table, use the "Reserve a table" form on this page, or call us at ${restaurant.phone}.`,
  },
  {
    test: (t) => hasAny(t, /\b(cater\w*|event|events|party|parties|wedding|private|large group|function)\b/),
    answer: () =>
      `For catering and private events, use the "Catering & events" form on this page and we'll get back to you, or call ${restaurant.phone}.`,
  },
  {
    test: (t) => hasAny(t, /\b(order\w*|takeout|take out|take-out|pickup|pick up|pick-up|delivery|deliver)\b/),
    answer: (t) => {
      const order = restaurant.online_ordering
        ? `You can order online for pickup here: ${restaurant.online_ordering}\nOr call us at ${restaurant.phone}.`
        : `To order, please call us at ${restaurant.phone}.`;
      return /\bdeliver/.test(t) ? `${order}\nFor delivery, please call us to check what's available.` : order;
    },
  },
  {
    test: (t) => hasAny(t, /\b(promo\w*|deals?|discount\w*|coupons?|vouchers?|codes?|sale|% off)\b/),
    answer: (t, now) => promotionsAnswer(now),
  },
  {
    test: (t) => hasAny(t, /\bhalal\b/),
    answer: () => `${restaurant.halal}`,
  },
  {
    // The data has no allergen, gluten or spice details, so never say a dish is safe.
    test: (t) =>
      hasAny(t, /\b(gluten|nuts?|peanuts?|allerg\w*|dairy|lactose|spicy|spice|ingredients?|celiac|egg|eggs|keto)\b/),
    answer: () =>
      `${restaurant.allergy_notice} You can reach us at ${restaurant.phone}.`,
  },
];

const GREETING = /^(hi|hello|hey|salam|salaam|assalam\w*|good (morning|afternoon|evening)|yo)\b/;
const THANKS = /\b(thanks|thank you|thx|cheers|appreciate)\b/;
const OVERVIEW = /\b(menu|what do you (have|serve|offer)|what kind of food|options|recommend\w*|popular|best)\b/;

const ARABIC_SCRIPT = /[\u0600-\u06FF]/;
const CALL_US = [
  'لطفاً با رستورانت تماس بگیرید',
  'مهرباني وکړئ رستورانت ته زنګ ووهئ',
  'براہ کرم ریسٹورنٹ کو فون کریں',
];

// The keyword rules only read English. For Dari, Pashto and Urdu messages, always include the
// allergy notice and phone number, so an allergy this helper can't read is never passed over.
function answerInOtherScript(text) {
  return [
    /حلال/.test(text) ? restaurant.halal : null,
    ...CALL_US.map((line) => `${line}: ${restaurant.phone}`),
    `I can only give full answers in English right now. ${restaurant.allergy_notice}`,
  ].filter(Boolean).join('\n');
}

// Returns a reply string built only from the data files. Never throws for normal text.
// `now` decides which promotions are eligible; it defaults to the current time.
function answerFromData(message, now = new Date()) {
  const text = String(message || '').toLowerCase();
  if (ARABIC_SCRIPT.test(text)) return answerInOtherScript(text);
  const parts = INFO_RULES.filter((rule) => rule.test(text)).map((rule) => rule.answer(text, now));

  const items = findMenuItems(message);
  if (items.length) parts.push(describeItems(items));

  if (parts.length) return parts.join('\n\n');
  if (THANKS.test(text)) return `You're welcome! If you need anything else, I'm here, or call ${restaurant.phone}.`;
  if (GREETING.test(text.trim())) return `Hello, and welcome to ${restaurant.name}. I'm Sarah, the automated assistant. ${capabilities()}`;
  if (OVERVIEW.test(text)) return menuOverview();
  return `Sorry, I don't have an answer for that. ${capabilities()}`;
}

module.exports = { answerFromData };
