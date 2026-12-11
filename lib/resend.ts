const RESEND_API_URL = 'https://api.resend.com/emails'

type ResendEmail = {
  from: string
  to: string[]
  subject: string
  html: string
  text: string
  replyTo?: string
  cc?: string[]
  attachments?: { filename: string; content: string }[]
}

type ResendResult = { ok: true; id: string } | { ok: false; error: string; notConfigured?: boolean }

export function isResendConfigured() {
  return Boolean(process.env.RESEND_API_KEY)
}

export async function sendResendEmail(email: ResendEmail, idempotencyKey: string): Promise<ResendResult> {
  const apiKey = process.env.RESEND_API_KEY
  if (!apiKey) return { ok: false, error: 'RESEND_API_KEY is not set', notConfigured: true }

  const response = await fetch(RESEND_API_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify({
      from: email.from,
      to: email.to,
      subject: email.subject,
      html: email.html,
      text: email.text,
      ...(email.replyTo ? { reply_to: email.replyTo } : {}),
      ...(email.cc?.length ? { cc: email.cc } : {}),
      ...(email.attachments?.length ? { attachments: email.attachments } : {}),
    }),
  })

  const payload = (await response.json().catch(() => null)) as { id?: string; message?: string; name?: string } | null
  if (!response.ok || !payload?.id) {
    return { ok: false, error: `Resend ${response.status}: ${payload?.message ?? payload?.name ?? 'request failed'}` }
  }
  return { ok: true, id: payload.id }
}
