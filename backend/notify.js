// Emails staff when a customer request is saved, using Resend (https://resend.com).
// Needs RESEND_API_KEY, ALERT_FROM and ALERT_TO; without them nothing is sent. The email holds no names, phone
// numbers or messages, only what kind of request it is: staff read the details on the admin page.
// Never throws: the request is already saved, so a failed email must not show the customer an error.
const SEND_TIMEOUT_MS = 5000;

async function alertStaff(summary, { fetchImpl = fetch, env = process.env } = {}) {
  const { RESEND_API_KEY: key, ALERT_FROM: from, ALERT_TO: to } = env;
  if (!key || !from || !to) return false;
  try {
    const response = await fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from,
        to: to.split(',').map((address) => address.trim()).filter(Boolean),
        subject: `Bread & Salt website: ${summary}`,
        text: `${summary}\n\nOpen the staff admin page (/admin.html) to see the details and reply to the customer.`,
      }),
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
    if (!response.ok) console.error(`Staff alert not sent: email service answered ${response.status}`);
    return response.ok;
  } catch (error) {
    console.error('Staff alert not sent:', error.message);
    return false;
  }
}

module.exports = { alertStaff };
