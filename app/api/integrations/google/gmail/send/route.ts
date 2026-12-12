import { NextResponse } from 'next/server'
import { recordAuditEvent } from '@/lib/audit'
import { GOOGLE_GMAIL_SEND_URL, gmailRawMessage, googleConfigured, googleSetupMessage, validateGmailSend } from '@/lib/google-integration'
import { authorizeWorkspaceMember, validAccessToken } from '@/lib/integration-server'
import { authorizeEmailSend } from '@/lib/email-send-gate'

/** Send email as the user (gmail.send only; inbox is never read). */
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}))
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId : null
  const auth = await authorizeWorkspaceMember(workspaceId)
  if ('response' in auth) return auth.response
  if (!googleConfigured()) return NextResponse.json({ error: googleSetupMessage(), status: 'setup_required' }, { status: 503 })
  const validated = validateGmailSend(body)
  if (!validated.ok) return NextResponse.json({ error: validated.error }, { status: validated.status })
  const gate = await authorizeEmailSend(auth.service, { workspaceId, recipients: [validated.to], channel: 'gmail' })
  if (!gate.allowed) return NextResponse.json({ error: gate.error, code: gate.code }, { status: gate.status })
  const token = await validAccessToken(auth.service, 'google', workspaceId!, auth.user.id)
  if ('error' in token) return NextResponse.json({ error: token.error, status: token.code }, { status: token.status })
  const response = await fetch(GOOGLE_GMAIL_SEND_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ raw: gmailRawMessage(validated) }),
  })
  if (response.status === 401) return NextResponse.json({ error: 'Google rejected the saved connection. Reconnect to continue.', status: 'expired' }, { status: 401 })
  if (!response.ok) return NextResponse.json({ error: `Gmail returned an error (${response.status}).` }, { status: 502 })
  const sent = await response.json().catch(() => ({}))
  await recordAuditEvent(auth.service, {
    workspaceId: workspaceId!, actorId: auth.user.id, eventType: 'gmail_message_sent',
    metadata: { messageId: sent.id ?? null, threadId: sent.threadId ?? null, scope: 'per_user' },
  })
  return NextResponse.json({ ok: true, id: sent.id ?? null, threadId: sent.threadId ?? null })
}
