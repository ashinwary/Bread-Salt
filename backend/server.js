// Bread & Salt backend (local): serves the static frontend, loads environment variables,
// answers chat messages through the shared chat logic in chat.js, and serves the API routes in routes/.
const path = require('path');

// Load .env from the repository root (one level up from backend/).
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const express = require('express');
const { handleChat, CHAT_RATE_LIMIT_PER_HOUR } = require('./chat');
const { checkRateLimitIfPossible, isWithinRateLimit, isWithinChatBudget } = require('./http');

const app = express();
const PORT = process.env.PORT || 3000;
const FRONTEND_DIR = path.join(__dirname, '..', 'frontend');

app.use(express.json({ limit: '100kb' }));
app.use(express.static(FRONTEND_DIR));

app.post('/api/chat', async (req, res) => {
  if (!(await checkRateLimitIfPossible(req, res, 'chat', CHAT_RATE_LIMIT_PER_HOUR))) return;
  const result = await handleChat(req.body, {
    allowInquiry: () => isWithinRateLimit(req, 'enquiry', 5),
    allowClaude: isWithinChatBudget,
  });
  res.status(result.status).json(result.body);
});

// Same handlers as the Vercel functions in api/.
for (const name of ['menu', 'reservations', 'enquiries', 'contact', 'orders', 'admin', 'health']) {
  app.all(`/api/${name}`, require(`./routes/${name}`));
}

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
