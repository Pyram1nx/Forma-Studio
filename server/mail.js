// Outgoing email, through Brevo's HTTP API (free plan: 300 emails a day, no domain needed).
// Env: BREVO_API_KEY, MAIL_FROM (a sender address verified in Brevo). See docs/deployment.md.

/** A function that sends { to, subject, text, html }, or null when email is not set up. */
export function envMailer(env, fetchFn = fetch) {
  const key = env.BREVO_API_KEY?.trim()
  const from = env.MAIL_FROM?.trim()
  if (!key || !from) return null
  return async ({ to, subject, text, html }) => {
    const res = await fetchFn('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': key, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ sender: { name: 'Forma Studio', email: from }, to: [{ email: to }], subject, textContent: text, htmlContent: html }),
      signal: AbortSignal.timeout(8000),
    })
    // Brevo's answer says what is wrong with the setup (key, sender, blocked IP), never who the mail was for.
    if (!res.ok) throw new Error(`Brevo refused the email (${res.status}): ${(await res.text().catch(() => '')).slice(0, 300)}`)
  }
}

/** The password reset email. */
export function resetEmail(to, code, minutes) {
  const shown = `${code.slice(0, 4)} ${code.slice(4)}`
  const ignore = 'If you did not ask for this, ignore this email. Your password stays the same. Never share the code with anyone.'
  return {
    to,
    subject: 'Your Forma Studio password reset code',
    text: `Your Forma Studio password reset code is ${shown}\n\nEnter it in Forma Studio within ${minutes} minutes to choose a new password.\n\n${ignore}\n`,
    html:
      '<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#18191b;max-width:440px;margin:0 auto;padding:24px">' +
      '<p style="font-weight:bold;letter-spacing:2px;margin:0 0 24px">FORMA STUDIO</p>' +
      '<p>Your password reset code is</p>' +
      `<p style="font-size:30px;font-weight:bold;letter-spacing:4px;margin:16px 0">${shown}</p>` +
      `<p>Enter it in Forma Studio within ${minutes} minutes to choose a new password.</p>` +
      `<p style="font-size:13px;color:#6b6e76;margin-top:24px">${ignore}</p></div>`,
  }
}
