// Bread & Salt backend: serves the static frontend and loads environment variables.
const path = require('path');

// Load .env from the repository root (one level up from backend/).
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const express = require('express');

const app = express();
const PORT = process.env.PORT || 3000;
const FRONTEND_DIR = path.join(__dirname, '..', 'frontend');

app.use(express.json({ limit: '100kb' }));
app.use(express.static(FRONTEND_DIR));

const MAX_MESSAGE_LENGTH = 2000;

// Placeholder chat endpoint. Does not call the Claude API yet.
app.post('/api/chat', (req, res) => {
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

  res.json({
    reply: 'Thanks for your message! Our chat assistant is coming soon.',
    placeholder: true,
  });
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
