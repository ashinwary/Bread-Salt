// Chat logic shared by the local Express server (backend/server.js)
// and the Vercel serverless function (api/chat.js).
const fs = require('fs');
const path = require('path');
const Anthropic = require('@anthropic-ai/sdk');
const { logChatExchange } = require('./chatLog');
const { answerFromData } = require('./faqBot');
const { INQUIRY_TOOL, saveInquiry } = require('./chatInquiry');
const { loadPromotionsFile, availablePromotions } = require('./promotions');

const ROOT_DIR = path.join(__dirname, '..');

// Current recommended model per Anthropic's models overview.
const CLAUDE_MODEL = 'claude-opus-5-5';
const MAX_MESSAGE_LENGTH = 2000;
const MAX_HISTORY_MESSAGES = 10; // recent turns only, to keep each request small
// Messages one visitor can send per hour; stops scripts from running up Claude API costs.
const CHAT_RATE_LIMIT_PER_HOUR = 20;
const MAX_TOOL_ROUNDS = 3;
// Sent if an inquiry was saved but the assistant's closing words did not arrive.
const SAVED_REPLY = 'Thank you. Your details have been passed to our staff, who will contact you to confirm.';

const restaurantData = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'data', 'restaurant.json'), 'utf8'));

// Builds the system prompt once: the prompt file with data/restaurant.json and data/menu.json
// filled in as grounding context. The JSON is compacted (no indentation) to save tokens;
// names and price strings are passed through unchanged.
function buildSystemPrompt() {
  const template = fs.readFileSync(path.join(ROOT_DIR, 'prompts', 'system-prompt.md'), 'utf8');
  const menuData = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'data', 'menu.json'), 'utf8'));
  return template
    .replace('{{RESTAURANT_DATA}}', () => JSON.stringify(restaurantData))
    .replace('{{MENU_DATA}}', () => JSON.stringify(menuData));
}

const SYSTEM_PROMPT = buildSystemPrompt();
const PROMOTIONS = loadPromotionsFile();

// Built per request, because eligibility depends on the date and time. Claude only ever
// sees promotions that are active and eligible now, so it can't offer an inactive one.
function buildPromotionsBlock(now = new Date()) {
  const live = availablePromotions(PROMOTIONS.promotions, now, PROMOTIONS.timeZone);
  const localTime = now.toLocaleString('en-CA', { timeZone: PROMOTIONS.timeZone, dateStyle: 'full', timeStyle: 'short' });
  const list = live.length ? JSON.stringify(live, null, 2) : 'None. There are no promotions available right now.';
  return `Current date and time at the restaurant: ${localTime}\n<current_promotions>\n${list}\n</current_promotions>`;
}

// Created on first use so a missing key fails per request (with the built-in answer), not at startup.
let anthropic = null;
function getClient() {
  if (!anthropic) anthropic = new Anthropic(); // reads ANTHROPIC_API_KEY from the environment
  return anthropic;
}

function hasApiKey() {
  return typeof process.env.ANTHROPIC_API_KEY === 'string' && process.env.ANTHROPIC_API_KEY.trim() !== '';
}

// Keeps only well-formed user/assistant text turns, most recent last, starting with a user turn.
function sanitizeHistory(history) {
  const turns = history
    .filter(
      (turn) =>
        turn &&
        (turn.role === 'user' || turn.role === 'assistant') &&
        typeof turn.content === 'string' &&
        turn.content.trim() !== '',
    )
    .slice(-MAX_HISTORY_MESSAGES)
    .map((turn) => ({ role: turn.role, content: turn.content.slice(0, MAX_MESSAGE_LENGTH) }));

  while (turns.length > 0 && turns[0].role !== 'user') {
    turns.shift();
  }
  return turns;
}

// Sends the conversation to Claude and returns the reply text, or null if there is none.
// When Claude asks to pass an inquiry to staff, saves it and lets Claude finish its reply.
async function askClaude(messages, save, client = getClient()) {
  const turns = [...messages];
  let saved = false;
  for (let round = 1; ; round += 1) {
    let response;
    try {
      response = await requestReply(client, turns, round > MAX_TOOL_ROUNDS);
    } catch (error) {
      if (saved) return { text: SAVED_REPLY, problem: null };
      throw error;
    }
    const calls = response.stop_reason === 'tool_use' ? response.content.filter((block) => block.type === 'tool_use') : [];
    if (calls.length === 0 || round > MAX_TOOL_ROUNDS) {
      const result = readReply(response);
      return saved && !result.text ? { text: SAVED_REPLY, problem: null } : result;
    }
    const results = [];
    for (const call of calls) {
      const outcome = call.name === INQUIRY_TOOL.name ? await save(call.input) : { saved: false, message: 'Unknown tool.' };
      saved = saved || outcome.saved;
      results.push({ type: 'tool_result', tool_use_id: call.id, content: outcome.message, is_error: !outcome.saved });
    }
    turns.push({ role: 'assistant', content: response.content }, { role: 'user', content: results });
  }
}

function requestReply(client, messages, isLastRound) {
  return client.beta.messages.create({
    model: CLAUDE_MODEL,
    max_tokens: 16000,
    output_config: { effort: 'low' }, // quick, conversational replies
    // If Claude declines for safety reasons, the API retries on a fallback model automatically.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: [
      // The large, unchanging prompt is cached between requests; the promotions block after it is not.
      { type: 'text', text: SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } },
      { type: 'text', text: buildPromotionsBlock() },
    ],
    tools: [INQUIRY_TOOL],
    tool_choice: { type: isLastRound ? 'none' : 'auto' },
    messages,
  });
}

function readReply(response) {
  if (response.stop_reason === 'refusal') {
    const category = response.stop_details && response.stop_details.category;
    return { text: null, problem: `Claude declined to answer (refusal${category ? `: ${category}` : ''}).` };
  }
  const text = response.content
    .filter((block) => block.type === 'text')
    .map((block) => block.text)
    .join('')
    .trim();
  return text ? { text, problem: null } : { text: null, problem: `Empty reply (stop reason: ${response.stop_reason}).` };
}

// Describes which kind of failure happened, without the request contents.
// Saved to the chat log (staff only) and printed to the server log; never sent to visitors.
function describeClaudeError(error) {
  const detail = error && error.message ? error.message : String(error);
  if (error instanceof Anthropic.AuthenticationError) {
    return `The Claude API rejected ANTHROPIC_API_KEY (401). Check the key in Vercel. ${detail}`;
  }
  if (error instanceof Anthropic.PermissionDeniedError) return `The API key isn't allowed to use this model (403). ${detail}`;
  if (error instanceof Anthropic.NotFoundError) return `Model or endpoint not found (404). ${detail}`;
  if (error instanceof Anthropic.RateLimitError) return `Rate limited by the Claude API (429). ${detail}`;
  if (error instanceof Anthropic.BadRequestError) {
    return /credit balance/i.test(detail)
      ? `The Anthropic account has no credit left. Add credit in the Claude Console billing page. ${detail}`
      : `The Claude API rejected the request (400). ${detail}`;
  }
  if (error instanceof Anthropic.APIConnectionError) return `Could not reach the Claude API. ${detail}`;
  if (error instanceof Anthropic.APIError) return `Claude API error ${error.status}. ${detail}`;
  if (/ANTHROPIC_API_KEY|apiKey/i.test(detail)) return `ANTHROPIC_API_KEY is missing in this deployment. ${detail}`;
  return `Chat error: ${detail}`;
}

// Validates a request body and returns { status, body } for the HTTP response.
// `allowInquiry` is an optional per-visitor limit on inquiries saved from the chat.
// `allowClaude` is the site-wide daily limit; when it says no, the free built-in helper answers.
async function handleChat(requestBody, { allowInquiry, allowClaude = async () => true } = {}) {
  const { message, conversationHistory = [] } = requestBody || {};

  if (typeof message !== 'string' || message.trim() === '') {
    return { status: 400, body: { error: 'A non-empty "message" string is required.' } };
  }
  if (message.length > MAX_MESSAGE_LENGTH) {
    return { status: 400, body: { error: `"message" must be ${MAX_MESSAGE_LENGTH} characters or fewer.` } };
  }
  if (!Array.isArray(conversationHistory)) {
    return { status: 400, body: { error: '"conversationHistory" must be an array.' } };
  }

  const messages = [...sanitizeHistory(conversationHistory), { role: 'user', content: message }];

  let reply = null;
  let problem = null;
  if (!hasApiKey()) {
    problem = 'ANTHROPIC_API_KEY is not set.';
  } else if (!(await allowClaude())) {
    problem = 'The daily AI limit was reached or could not be checked (CHAT_DAILY_LIMIT).';
  } else {
    // Tried on every message, so Claude answers again as soon as the key and credit work.
    try {
      ({ text: reply, problem } = await askClaude(messages, (input) => saveInquiry(input, allowInquiry)));
    } catch (error) {
      problem = describeClaudeError(error);
    }
  }

  if (reply) {
    await logChatExchange(message, reply, false, null);
    return { status: 200, body: { reply, fallback: false } };
  }

  // No Claude reply: answer for free from the restaurant's data files instead.
  console.error('Chat problem:', problem);
  const builtInReply = answerFromData(message);
  await logChatExchange(message, builtInReply, true, `Built-in helper answered. ${problem}`);
  return { status: 200, body: { reply: builtInReply, fallback: true } };
}

module.exports = {
  handleChat,
  askClaude,
  buildSystemPrompt,
  buildPromotionsBlock,
  sanitizeHistory,
  MAX_HISTORY_MESSAGES,
  CHAT_RATE_LIMIT_PER_HOUR,
};
