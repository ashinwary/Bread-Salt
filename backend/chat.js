// Chat logic shared by the local Express server (backend/server.js)
// and the Vercel serverless function (api/chat.js).
const fs = require('fs');
const path = require('path');
const Anthropic = require('@anthropic-ai/sdk');
const { logChatExchange } = require('./chatLog');

const ROOT_DIR = path.join(__dirname, '..');

// Current recommended model per Anthropic's models overview.
const CLAUDE_MODEL = 'claude-opus-5-5';
const MAX_MESSAGE_LENGTH = 2000;
const MAX_HISTORY_MESSAGES = 20;

const restaurantData = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'data', 'restaurant.json'), 'utf8'));

const FALLBACK_REPLY =
  "Sorry, I'm having trouble answering right now. Please try again in a moment, " +
  `or call us at ${restaurantData.phone} and we'll be happy to help.`;

// Builds the system prompt once: the prompt file with the data files filled in.
function buildSystemPrompt() {
  const template = fs.readFileSync(path.join(ROOT_DIR, 'prompts', 'system-prompt.md'), 'utf8');
  const menuJson = fs.readFileSync(path.join(ROOT_DIR, 'data', 'menu.json'), 'utf8');
  return template
    .replace('{{RESTAURANT_DATA}}', () => JSON.stringify(restaurantData, null, 2))
    .replace('{{MENU_DATA}}', () => menuJson.trim());
}

const SYSTEM_PROMPT = buildSystemPrompt();

// Created on first use so a missing key fails per request (with the fallback reply), not at startup.
let anthropic = null;
function getClient() {
  if (!anthropic) anthropic = new Anthropic(); // reads ANTHROPIC_API_KEY from the environment
  return anthropic;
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
async function askClaude(messages) {
  const response = await getClient().beta.messages.create({
    model: CLAUDE_MODEL,
    max_tokens: 16000,
    output_config: { effort: 'low' }, // quick, conversational replies
    cache_control: { type: 'ephemeral' }, // caches the large system prompt between requests
    // If Claude declines for safety reasons, the API retries on a fallback model automatically.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: SYSTEM_PROMPT,
    messages,
  });

  if (response.stop_reason === 'refusal') {
    return null;
  }
  const text = response.content
    .filter((block) => block.type === 'text')
    .map((block) => block.text)
    .join('')
    .trim();
  return text || null;
}

// Logs which kind of failure happened, without logging the request contents.
function logClaudeError(error) {
  if (error instanceof Anthropic.AuthenticationError) {
    console.error('Claude API: authentication failed. Check ANTHROPIC_API_KEY.');
  } else if (error instanceof Anthropic.RateLimitError) {
    console.error('Claude API: rate limited.');
  } else if (error instanceof Anthropic.APIError) {
    console.error(`Claude API error ${error.status}: ${error.message}`);
  } else {
    console.error('Chat error:', error && error.message ? error.message : error);
  }
}

// Validates a request body and returns { status, body } for the HTTP response.
async function handleChat(requestBody) {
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
  try {
    reply = await askClaude(messages);
  } catch (error) {
    logClaudeError(error);
  }
  await logChatExchange(message, reply || FALLBACK_REPLY, !reply);
  return { status: 200, body: { reply: reply || FALLBACK_REPLY, fallback: !reply } };
}

module.exports = { handleChat };
