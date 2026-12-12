import { NextResponse } from 'next/server'
import { recordAuditEvent } from '@/lib/audit'
import { OUTLOOK_SEND_MAIL_URL, outlookSendMailPayload } from '@/lib/outlook-integration'
import { authorizeWorkspaceMember, validAccessToken } from '@/lib/integration-server'
import { authorizeEmailSend } from '@/lib/email-send-gate'

/** Send mail from the user's OWN connected Microsoft account (Mail.Send). */
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}))
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId : null
  const auth = await authorizeWorkspaceMember(workspaceId)
  if ('response' in auth) return auth.response
  const to = Array.isArray(body.to) ? body.to.filter((v: unknown) => typeof v === 'string' && v.includes('@')).slice(0, 20) : []
  const subject = typeof body.subject === 'string' ? body.subject.trim().slice(0, 300) : ''
  const text = typeof body.body === 'string' ? body.body.slice(0, 100_000) : ''
  if (!to.length || !subject || !text) return NextResponse.json({ error: 'Recipient, subject and message are required.' }, { status: 400 })
  const gate = await authorizeEmailSend(auth.service, { workspaceId, recipients: to, channel: 'outlook' })
  if (!gate.allowed) return NextResponse.json({ error: gate.error, code: gate.code }, { status: gate.status })
  const token = await validAccessToken(auth.service, 'outlook', workspaceId!, auth.user.id)
  if ('error' in token) return NextResponse.json({ error: token.error, code: token.code }, { status: token.status })
  const response = await fetch(OUTLOOK_SEND_MAIL_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(outlookSendMailPayload({ to, subject, body: text, html: body.html === true })),
  })
  if (!response.ok) return NextResponse.json({ error: `Microsoft could not send that mail (${response.status}). Reconnect Microsoft to grant Mail.Send.` }, { status: 502 })
  await recordAuditEvent(auth.service, { workspaceId: workspaceId!, actorId: auth.user.id, eventType: 'microsoft_mail_sent', metadata: { recipients: to.length, scope: 'per_user' } })
  return NextResponse.json({ ok: true })
}
