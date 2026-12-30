// Vercel serverless function for POST /api/chat. Uses the same logic as the local Express server.
// ANTHROPIC_API_KEY comes from the Vercel project's environment variables.
const { handleChat, CHAT_RATE_LIMIT_PER_HOUR } = require('../backend/chat');
const { checkRateLimitIfPossible, isWithinRateLimit, isWithinChatBudget } = require('../backend/http');

module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  let body;
  try {
    body = req.body; // Vercel parses JSON bodies; reading an invalid one throws
  } catch {
    return res.status(400).json({ error: 'Request body must be valid JSON.' });
  }
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      return res.status(400).json({ error: 'Request body must be valid JSON.' });
    }
  }

  if (!(await checkRateLimitIfPossible(req, res, 'chat', CHAT_RATE_LIMIT_PER_HOUR))) return;

  const result = await handleChat(body, {
    allowInquiry: () => isWithinRateLimit(req, 'enquiry', 5),
    allowClaude: isWithinChatBudget,
  });
  res.status(result.status).json(result.body);
};
