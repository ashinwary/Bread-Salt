// Saves each chatbot exchange so staff can review questions from the admin page.
// Logging never blocks or breaks the chat: it is skipped without a database and errors are only logged.
const { isDatabaseConfigured, query } = require('./db');

const UNDEFINED_COLUMN = '42703';

// `problem` is the reason a fallback reply was sent (staff-only), or null.
async function logChatExchange(userMessage, reply, fallback, problem = null) {
  if (!isDatabaseConfigured()) return;
  try {
    await query(
      'INSERT INTO chat_logs (user_message, reply, fallback, error) VALUES ($1, $2, $3, $4)',
      [userMessage, reply, fallback, problem ? problem.slice(0, 1000) : null],
    );
  } catch (error) {
    if (error.code === UNDEFINED_COLUMN) {
      // Database not yet updated with the error column: save without it.
      await query('INSERT INTO chat_logs (user_message, reply, fallback) VALUES ($1, $2, $3)', [userMessage, reply, fallback])
        .catch((retryError) => console.error('Chat log not saved:', retryError.message));
      return;
    }
    console.error('Chat log not saved:', error.message);
  }
}

module.exports = { logChatExchange };
