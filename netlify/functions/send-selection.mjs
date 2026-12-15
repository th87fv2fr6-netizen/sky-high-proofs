// Emails a client's photo selection straight to Jayce, so picks never get stuck
// in Netlify Forms' spam filter. The gallery page still also posts to Netlify
// Forms as a backup record.
//
// Set ONE of these in Netlify > Project configuration > Environment variables:
//   RESEND_API_KEY      - sends through Resend (https://resend.com)
//   GMAIL_APP_PASSWORD  - sends through Gmail SMTP as GMAIL_USER
// Optional:
//   SELECTION_TO   (default jayce@skyhighphotography.com.au)
//   GMAIL_USER     (default = SELECTION_TO)
//   RESEND_FROM    (default "Sky High Proofs <onboarding@resend.dev>")

const TO = process.env.SELECTION_TO || 'jayce@skyhighphotography.com.au';
const EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const clip = (s, n) => String(s ?? '').slice(0, n).trim();
const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const json = (status, obj) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } });

export default async (req) => {
  if (req.method !== 'POST') return json(405, { ok: false });
  let d;
  try { d = await req.json(); } catch { return json(400, { ok: false }); }
  if (d['bot-field']) return json(200, { ok: true }); // honeypot: quietly drop bots

  const property = clip(d.property, 200);
  const name = clip(d.name, 120);
  const email = clip(d.email, 200);
  const note = clip(d.note, 2000);
  const count = clip(d.count, 10);
  const selection = clip(d.selection, 20000);
  if (!property || !name || !selection) return json(400, { ok: false });

  const subject = `Photo picks: ${property} (${count} photos) from ${name}`;
  const text = [
    `Property: ${property}`,
    `Name: ${name}`,
    `Email: ${email || '(not given)'}`,
    `Count: ${count}`,
    note ? `Note: ${note}` : null,
    '',
    selection,
  ].filter(l => l !== null).join('\n');
  const html = `<pre style="font:14px/1.5 ui-monospace,Menlo,monospace;white-space:pre-wrap">${esc(text)}</pre>`;
  const replyTo = EMAIL_RE.test(email) ? email : undefined;

  try {
    if (process.env.RESEND_API_KEY) {
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: process.env.RESEND_FROM || 'Sky High Proofs <onboarding@resend.dev>',
          to: [TO], subject, text, html, ...(replyTo && { reply_to: replyTo }),
        }),
      });
      if (!r.ok) throw new Error(`Resend ${r.status}: ${await r.text()}`);
    } else if (process.env.GMAIL_APP_PASSWORD) {
      const { default: nodemailer } = await import('nodemailer');
      const user = process.env.GMAIL_USER || TO;
      const t = nodemailer.createTransport({ service: 'gmail', auth: { user, pass: process.env.GMAIL_APP_PASSWORD } });
      await t.sendMail({ from: `"Sky High Proofs" <${user}>`, to: TO, subject, text, html, replyTo });
    } else {
      throw new Error('No email provider configured (set RESEND_API_KEY or GMAIL_APP_PASSWORD)');
    }
    return json(200, { ok: true });
  } catch (err) {
    console.error('send-selection failed:', err.message);
    return json(502, { ok: false });
  }
};

export const config = { path: '/api/send-selection' };
