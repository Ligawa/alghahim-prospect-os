import { NextResponse } from 'next/server'
import { recordAuditEvent } from '@/lib/audit'
import { validateCalendarEvent } from '@/lib/google-integration'
import { OUTLOOK_CREATE_EVENT_URL, OUTLOOK_EVENTS_URL, outlookConfigured, outlookEventPayload, outlookSetupMessage } from '@/lib/outlook-integration'
import { authorizeWorkspaceMember, validAccessToken } from '@/lib/integration-server'

export async function GET(request: Request) {
  const url = new URL(request.url)
  const workspaceId = url.searchParams.get('workspaceId')
  const auth = await authorizeWorkspaceMember(workspaceId)
  if ('response' in auth) return auth.response
  if (!outlookConfigured()) return NextResponse.json({ error: outlookSetupMessage(), status: 'setup_required' }, { status: 503 })
  const token = await validAccessToken(auth.service, 'outlook', workspaceId!, auth.user.id)
  if ('error' in token) return NextResponse.json({ error: token.error, status: token.code }, { status: token.status })
  const days = Math.min(60, Math.max(1, Number(url.searchParams.get('days') ?? 14) || 14))
  const params = new URLSearchParams({
    startDateTime: new Date().toISOString(),
    endDateTime: new Date(Date.now() + days * 86400000).toISOString(),
    $top: '50', $orderby: 'start/dateTime', $select: 'subject,start,end,isCancelled,webLink',
  })
  const response = await fetch(`${OUTLOOK_EVENTS_URL}?${params}`, {
    headers: { Authorization: `Bearer ${token.token}`, Prefer: 'outlook.timezone="UTC"' },
  })
  if (response.status === 401) return NextResponse.json({ error: 'Microsoft rejected the saved connection. Reconnect to continue.', status: 'expired' }, { status: 401 })
  if (!response.ok) return NextResponse.json({ error: `Outlook Calendar returned an error (${response.status}).` }, { status: 502 })
  const body = await response.json().catch(() => ({}))
  return NextResponse.json({
    events: (body.value ?? []).filter((e: Record<string, unknown>) => !e.isCancelled).map((e: Record<string, unknown>) => ({
      id: e.id, title: e.subject ?? '(no title)',
      start: (e.start as { dateTime?: string })?.dateTime, end: (e.end as { dateTime?: string })?.dateTime,
      htmlLink: e.webLink ?? null,
    })),
  })
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}))
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId : null
  const auth = await authorizeWorkspaceMember(workspaceId)
  if ('response' in auth) return auth.response
  if (!outlookConfigured()) return NextResponse.json({ error: outlookSetupMessage(), status: 'setup_required' }, { status: 503 })
  const validated = validateCalendarEvent(body)
  if (!validated.ok) return NextResponse.json({ error: validated.error }, { status: validated.status })
  const token = await validAccessToken(auth.service, 'outlook', workspaceId!, auth.user.id)
  if ('error' in token) return NextResponse.json({ error: token.error, status: token.code }, { status: token.status })
  const response = await fetch(OUTLOOK_CREATE_EVENT_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(outlookEventPayload(validated)),
  })
  if (response.status === 401) return NextResponse.json({ error: 'Microsoft rejected the saved connection. Reconnect to continue.', status: 'expired' }, { status: 401 })
  if (!response.ok) return NextResponse.json({ error: `Outlook Calendar returned an error (${response.status}).` }, { status: 502 })
  const created = await response.json().catch(() => ({}))
  await recordAuditEvent(auth.service, { workspaceId: workspaceId!, actorId: auth.user.id, eventType: 'outlook_calendar_event_created', metadata: { eventId: created.id ?? null, scope: 'per_user' } })
  return NextResponse.json({ ok: true, id: created.id ?? null, htmlLink: created.webLink ?? null })
}
