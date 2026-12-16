// Vercel serverless function for POST /api/chat. Uses the same logic as the local Express server.
// ANTHROPIC_API_KEY comes from the Vercel project's environment variables.
const { handleChat } = require('../backend/chat');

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

  const result = await handleChat(body);
  res.status(result.status).json(result.body);
};
