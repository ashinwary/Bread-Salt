// Saves each chatbot exchange so staff can review questions from the admin page.
// Logging never blocks or breaks the chat: it is skipped without a database and errors are only logged.
const { isDatabaseConfigured, query } = require('./db');

async function logChatExchange(userMessage, reply, fallback) {
  if (!isDatabaseConfigured()) return;
  try {
    await query('INSERT INTO chat_logs (user_message, reply, fallback) VALUES ($1, $2, $3)', [userMessage, reply, fallback]);
  } catch (error) {
    console.error('Chat log not saved:', error.message);
  }
}

module.exports = { logChatExchange };
