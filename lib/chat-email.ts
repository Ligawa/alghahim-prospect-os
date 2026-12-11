import { sendResendEmail } from '@/lib/resend'

/**
 * Visitor-facing chat/ticket email (Wilson, 11 Dec 2026).
 * Replies must land in the monitored inbox, and the team gets a copy:
 * reply-to and cc are info@alghahim.co.ke on every chat/ticket email.
 * (prospects@alghahim.co.ke is the sending address only — unmonitored.)
 */
export const SUPPORT_INBOX = 'info@alghahim.co.ke'
export const CHAT_SENDER = 'Alghahim Africa <prospects@alghahim.co.ke>'

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

/** Warm, plain, professional HTML shell — reads like a person wrote it. */
export function chatEmailHtml(input: {
  heading: string
  paragraphs: string[]
  highlight?: { label: string; value: string } | null
  signOffName?: string | null
}): string {
  const paragraphs = input.paragraphs
    .map((p) => `<p style="margin:0 0 16px;font-size:15px;line-height:1.65;color:#374151;">${escapeHtml(p)}</p>`)
    .join('')
  const highlight = input.highlight
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:4px 0 20px;"><tr>
         <td style="background:#fff7ed;border:1px solid #fed7aa;border-radius:10px;padding:14px 20px;">
           <div style="font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:#9a3412;margin-bottom:4px;">${escapeHtml(input.highlight.label)}</div>
           <div style="font-size:20px;font-weight:700;color:#7c2d12;">${escapeHtml(input.highlight.value)}</div>
         </td></tr></table>`
    : ''
  const signOff = input.signOffName ? escapeHtml(input.signOffName) : 'The Alghahim Africa team'
  return `<!doctype html>
<html><body style="margin:0;padding:0;background:#f9fafb;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f9fafb;padding:32px 16px;">
<tr><td align="center">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border:1px solid #e5e7eb;border-radius:14px;overflow:hidden;">
<tr><td style="background:#ea580c;padding:20px 28px;">
  <div style="font-size:18px;font-weight:700;color:#ffffff;">Alghahim Africa</div>
  <div style="font-size:12px;color:#ffedd5;margin-top:2px;">We are glad to help</div>
</td></tr>
<tr><td style="padding:28px;">
  <h1 style="margin:0 0 16px;font-size:19px;line-height:1.4;color:#111827;">${escapeHtml(input.heading)}</h1>
  ${paragraphs}
  ${highlight}
  <p style="margin:0 0 4px;font-size:15px;line-height:1.65;color:#374151;">Warm regards,</p>
  <p style="margin:0;font-size:15px;line-height:1.65;color:#111827;font-weight:600;">${signOff}</p>
</td></tr>
<tr><td style="padding:18px 28px;border-top:1px solid #f3f4f6;background:#fcfcfd;">
  <p style="margin:0;font-size:12px;line-height:1.6;color:#6b7280;">Just reply to this email if you need anything else — it reaches us at
  <a href="mailto:${SUPPORT_INBOX}" style="color:#ea580c;text-decoration:none;">${SUPPORT_INBOX}</a>.</p>
</td></tr>
</table>
</td></tr></table>
</body></html>`
}

export type ChatEmailContent = { subject: string; html: string; text: string }

/** Send with reply-to + cc to the monitored inbox. Idempotency key required. */
export function sendChatEmail(to: string, email: ChatEmailContent, idempotencyKey: string) {
  return sendResendEmail(
    {
      from: CHAT_SENDER,
      to: [to],
      cc: [SUPPORT_INBOX],
      replyTo: SUPPORT_INBOX,
      subject: email.subject,
      html: email.html,
      text: email.text,
    },
    idempotencyKey,
  )
}

/** Genuinely unanswered chat (no agent ever replied). */
export function buildMissedChatEmail(input: {
  workspaceName: string | null
  visitorName?: string | null
}): ChatEmailContent {
  const name = input.workspaceName ?? 'Alghahim Africa'
  const greeting = input.visitorName?.trim() ? `Hello ${input.visitorName.trim()},` : 'Hello,'
  const paragraphs = [
    greeting,
    `Thank you for your message on the ${name} website chat. We are sorry we missed you — nobody was available to reply just then.`,
    'Your message has been saved, and a member of our team will reply to this email address as soon as they can. If it is urgent, simply reply to this email and we will pick it up from there.',
  ]
  return {
    subject: `Sorry we missed your chat — ${name}`,
    html: chatEmailHtml({ heading: 'Sorry we missed you', paragraphs }),
    text: [...paragraphs, '', 'Warm regards,', 'The Alghahim Africa team', '', `Reply to this email any time — it reaches us at ${SUPPORT_INBOX}.`].join('\n'),
  }
}

/** Chat ended after being answered — a proper thank-you, never "missed you". */
export function buildChatClosingEmail(input: {
  workspaceName: string | null
  visitorName?: string | null
  ticketNumber?: string | null
}): ChatEmailContent {
  const name = input.workspaceName ?? 'Alghahim Africa'
  const greeting = input.visitorName?.trim() ? `Hello ${input.visitorName.trim()},` : 'Hello,'
  const paragraphs = [
    greeting,
    `Thank you for chatting with us at ${name}. We were glad to help, and this chat is now closed.`,
    input.ticketNumber
      ? `If anything else comes up, reply to this email and quote your ticket number below so we can find your request quickly.`
      : 'If anything else comes up, just reply to this email and we will be happy to continue from there.',
  ]
  return {
    subject: `Thank you for chatting with ${name}`,
    html: chatEmailHtml({
      heading: 'Thank you for chatting with us',
      paragraphs,
      highlight: input.ticketNumber ? { label: 'Your ticket number', value: input.ticketNumber } : null,
    }),
    text: [
      ...paragraphs,
      ...(input.ticketNumber ? ['', `Your ticket number: ${input.ticketNumber}`] : []),
      '', 'Warm regards,', 'The Alghahim Africa team', '',
      `Reply to this email any time — it reaches us at ${SUPPORT_INBOX}.`,
    ].join('\n'),
  }
}
