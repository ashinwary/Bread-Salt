// Bread & Salt backend: serves the static frontend, loads environment variables,
// and answers chat messages with Claude using the restaurant's own data.
const fs = require('fs');
const path = require('path');

// Load .env from the repository root (one level up from backend/).
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const express = require('express');
const Anthropic = require('@anthropic-ai/sdk');

const app = express();
const PORT = process.env.PORT || 3000;
const ROOT_DIR = path.join(__dirname, '..');
const FRONTEND_DIR = path.join(ROOT_DIR, 'frontend');

// Current recommended model per Anthropic's models overview.
const CLAUDE_MODEL = 'claude-opus-5-5';
const MAX_MESSAGE_LENGTH = 2000;
const MAX_HISTORY_MESSAGES = 20;

const restaurantData = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'data', 'restaurant.json'), 'utf8'));

const FALLBACK_REPLY =
  "Sorry, I'm having trouble answering right now. Please try again in a moment, " +
  `or call us at ${restaurantData.phone} and we'll be happy to help.`;

// Builds the system prompt once at startup: the prompt file with the data files filled in.
function buildSystemPrompt() {
  const template = fs.readFileSync(path.join(ROOT_DIR, 'prompts', 'system-prompt.md'), 'utf8');
  const menuJson = fs.readFileSync(path.join(ROOT_DIR, 'data', 'menu.json'), 'utf8');
  return template
    .replace('{{RESTAURANT_DATA}}', () => JSON.stringify(restaurantData, null, 2))
    .replace('{{MENU_DATA}}', () => menuJson.trim());
}

const SYSTEM_PROMPT = buildSystemPrompt();

// Reads ANTHROPIC_API_KEY (or another configured credential) from the environment.
const anthropic = new Anthropic();

// Keeps only well-formed user/assistant text turns, most recent first, starting with a user turn.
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
  const response = await anthropic.beta.messages.create({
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

// Logs which kind of API failure happened, without logging the request contents.
function logClaudeError(error) {
  if (error instanceof Anthropic.AuthenticationError) {
    console.error('Claude API: authentication failed. Check ANTHROPIC_API_KEY in .env.');
  } else if (error instanceof Anthropic.RateLimitError) {
    console.error('Claude API: rate limited.');
  } else if (error instanceof Anthropic.APIError) {
    console.error(`Claude API error ${error.status}: ${error.message}`);
  } else {
    console.error('Chat error:', error && error.message ? error.message : error);
  }
}

app.use(express.json({ limit: '100kb' }));
app.use(express.static(FRONTEND_DIR));

app.post('/api/chat', async (req, res) => {
  const { message, conversationHistory = [] } = req.body || {};

  if (typeof message !== 'string' || message.trim() === '') {
    return res.status(400).json({ error: 'A non-empty "message" string is required.' });
  }
  if (message.length > MAX_MESSAGE_LENGTH) {
    return res.status(400).json({ error: `"message" must be ${MAX_MESSAGE_LENGTH} characters or fewer.` });
  }
  if (!Array.isArray(conversationHistory)) {
    return res.status(400).json({ error: '"conversationHistory" must be an array.' });
  }

  const messages = [...sanitizeHistory(conversationHistory), { role: 'user', content: message }];

  try {
    const reply = await askClaude(messages);
    res.json({ reply: reply || FALLBACK_REPLY, fallback: !reply });
  } catch (error) {
    logClaudeError(error);
    res.json({ reply: FALLBACK_REPLY, fallback: true });
  }
});

// Return JSON (not an HTML error page) for malformed request bodies.
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Request body must be valid JSON.' });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request body is too large.' });
  }
  console.error(err);
  res.status(500).json({ error: 'Something went wrong.' });
});

app.listen(PORT, () => {
  console.log(`Bread & Salt server running at http://localhost:${PORT}`);
});
