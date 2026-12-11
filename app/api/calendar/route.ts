import { NextResponse } from 'next/server'
import { authorizeWorkspace } from '@/lib/workspace-authorization'

const eventTypes = new Set(['meeting', 'call', 'follow_up', 'other'])

function isValidDate(value: string) {
  return Number.isFinite(Date.parse(value))
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams
  const workspaceId = params.get('workspaceId')?.trim() ?? ''
  const from = params.get('from')?.trim() ?? ''
  const to = params.get('to')?.trim() ?? ''
  if (!workspaceId || !isValidDate(from) || !isValidDate(to) ||
      Date.parse(from) >= Date.parse(to) ||
      Date.parse(to) - Date.parse(from) > 62 * 24 * 60 * 60 * 1000) {
    return NextResponse.json({ error: 'A workspace and valid calendar date range are required.' }, { status: 400 })
  }

  const auth = await authorizeWorkspace(workspaceId)
  if ('response' in auth) return auth.response

  const { data, error } = await auth.service
    .from('crm_calendar_events')
    .select('id, title, description, event_type, starts_at, ends_at, created_by, created_at')
    .eq('workspace_id', workspaceId)
    .gte('starts_at', new Date(from).toISOString())
    .lt('starts_at', new Date(to).toISOString())
    .order('starts_at', { ascending: true })
    .limit(500)

  if (error) {
    console.error('[calendar] event query failed', error)
    const schemaMissing = error.code === 'PGRST205' || error.code === '42P01' || /crm_calendar_events/i.test(error.message)
    return NextResponse.json({
      error: schemaMissing
        ? 'The CRM calendar table is not set up yet. Apply the CRM calendar/documents/OAuth Supabase migration, then reload the calendar.'
        : 'Calendar events could not be loaded. Check workspace access and database connectivity, then try again.',
    }, { status: schemaMissing ? 503 : 500 })
  }
  return NextResponse.json({ events: data ?? [] })
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as Record<string, unknown> | null
  if (!body) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })

  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId.trim() : ''
  const title = typeof body.title === 'string' ? body.title.trim() : ''
  const description = typeof body.description === 'string' ? body.description.trim() : ''
  const eventType = typeof body.eventType === 'string' ? body.eventType : 'meeting'
  const startsAt = typeof body.startsAt === 'string' ? body.startsAt : ''
  const endsAt = typeof body.endsAt === 'string' ? body.endsAt : ''
  if (!workspaceId || !title || title.length > 160 || description.length > 2000 ||
      !eventTypes.has(eventType) || !isValidDate(startsAt) || !isValidDate(endsAt) ||
      Date.parse(endsAt) <= Date.parse(startsAt) ||
      Date.parse(endsAt) - Date.parse(startsAt) < 60 * 1000 ||
      Date.parse(endsAt) - Date.parse(startsAt) > 8 * 60 * 60 * 1000) {
    return NextResponse.json({ error: 'Enter a title, valid event type, and event duration between 1 minute and 8 hours.' }, { status: 400 })
  }

  const auth = await authorizeWorkspace(workspaceId, { write: true })
  if ('response' in auth) return auth.response

  const { data, error } = await auth.service
    .from('crm_calendar_events')
    .insert({
      workspace_id: workspaceId,
      created_by: auth.user.id,
      title,
      description: description || null,
      event_type: eventType,
      starts_at: new Date(startsAt).toISOString(),
      ends_at: new Date(endsAt).toISOString(),
    })
    .select('id, title, description, event_type, starts_at, ends_at, created_by, created_at')
    .single()

  if (error) {
    console.error('[calendar] event creation failed', error)
    const schemaMissing = error.code === 'PGRST205' || error.code === '42P01' || /crm_calendar_events/i.test(error.message)
    return NextResponse.json({
      error: schemaMissing
        ? 'The CRM calendar table is not set up yet. Apply the CRM calendar/documents/OAuth Supabase migration, then retry.'
        : 'The calendar event could not be saved. Check workspace access and database connectivity, then try again.',
    }, { status: schemaMissing ? 503 : 500 })
  }
  return NextResponse.json({ event: data }, { status: 201 })
}
