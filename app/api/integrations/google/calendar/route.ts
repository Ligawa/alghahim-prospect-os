import { NextResponse } from 'next/server'
import { recordAuditEvent } from '@/lib/audit'
import { GOOGLE_CALENDAR_EVENTS_URL, calendarEventPayload, googleConfigured, googleSetupMessage, validateCalendarEvent } from '@/lib/google-integration'
import { findConflicts } from '@/lib/calendar-sync'
import { authorizeWorkspaceMember, externalBusyIntervals, validAccessToken } from '@/lib/integration-server'

/**
 * GET: upcoming primary-calendar events.
 * GET ?checkStart=&checkEnd=: booking conflict check across Google,
 * Outlook and iCal feeds the user connected.
 */
export async function GET(request: Request) {
  const url = new URL(request.url)
  const workspaceId = url.searchParams.get('workspaceId')
  const auth = await authorizeWorkspaceMember(workspaceId)
  if ('response' in auth) return auth.response
  if (!googleConfigured()) return NextResponse.json({ error: googleSetupMessage(), status: 'setup_required' }, { status: 503 })

  const checkStart = url.searchParams.get('checkStart')
  const checkEnd = url.searchParams.get('checkEnd')
  if (checkStart && checkEnd) {
    if (!Number.isFinite(Date.parse(checkStart)) || !Number.isFinite(Date.parse(checkEnd)) || Date.parse(checkEnd) <= Date.parse(checkStart)) {
      return NextResponse.json({ error: 'checkEnd must be after checkStart.' }, { status: 400 })
    }
    const busy = await externalBusyIntervals(auth.service, workspaceId!, auth.user.id, checkStart, checkEnd)
    const conflicts = findConflicts(busy, checkStart, checkEnd)
    return NextResponse.json({ free: conflicts.length === 0, conflicts })
  }

  const token = await validAccessToken(auth.service, 'google', workspaceId!, auth.user.id)
  if ('error' in token) return NextResponse.json({ error: token.error, status: token.code }, { status: token.status })
  const days = Math.min(60, Math.max(1, Number(url.searchParams.get('days') ?? 14) || 14))
  const params = new URLSearchParams({
    timeMin: new Date().toISOString(),
    timeMax: new Date(Date.now() + days * 86400000).toISOString(),
    singleEvents: 'true', orderBy: 'startTime', maxResults: '50',
  })
  const response = await fetch(`${GOOGLE_CALENDAR_EVENTS_URL}?${params}`, { headers: { Authorization: `Bearer ${token.token}` } })
  if (response.status === 401) return NextResponse.json({ error: 'Google rejected the saved connection. Reconnect to continue.', status: 'expired' }, { status: 401 })
  if (!response.ok) return NextResponse.json({ error: `Google Calendar returned an error (${response.status}).` }, { status: 502 })
  const body = await response.json().catch(() => ({}))
  const events = (body.items ?? []).map((e: Record<string, unknown>) => ({
    id: e.id, title: e.summary ?? '(no title)', status: e.status,
    start: (e.start as { dateTime?: string; date?: string })?.dateTime ?? (e.start as { date?: string })?.date,
    end: (e.end as { dateTime?: string; date?: string })?.dateTime ?? (e.end as { date?: string })?.date,
    htmlLink: e.htmlLink ?? null,
  }))
  return NextResponse.json({ events })
}

/** Create an event on the user's own primary calendar (confirmed only). */
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}))
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId : null
  const auth = await authorizeWorkspaceMember(workspaceId)
  if ('response' in auth) return auth.response
  if (!googleConfigured()) return NextResponse.json({ error: googleSetupMessage(), status: 'setup_required' }, { status: 503 })
  const validated = validateCalendarEvent(body)
  if (!validated.ok) return NextResponse.json({ error: validated.error }, { status: validated.status })
  const token = await validAccessToken(auth.service, 'google', workspaceId!, auth.user.id)
  if ('error' in token) return NextResponse.json({ error: token.error, status: token.code }, { status: token.status })
  const response = await fetch(GOOGLE_CALENDAR_EVENTS_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(calendarEventPayload(validated)),
  })
  if (response.status === 401) return NextResponse.json({ error: 'Google rejected the saved connection. Reconnect to continue.', status: 'expired' }, { status: 401 })
  if (!response.ok) return NextResponse.json({ error: `Google Calendar returned an error (${response.status}).` }, { status: 502 })
  const created = await response.json().catch(() => ({}))
  await recordAuditEvent(auth.service, { workspaceId: workspaceId!, actorId: auth.user.id, eventType: 'google_calendar_event_created', metadata: { eventId: created.id ?? null, scope: 'per_user' } })
  return NextResponse.json({ ok: true, id: created.id ?? null, htmlLink: created.htmlLink ?? null })
}
