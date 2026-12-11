import { NextResponse } from 'next/server'
import { recordAuditEvent } from '@/lib/audit'
import { parseIcalEvents, validateIcalFeedUrl } from '@/lib/calendar-sync'
import { authorizeWorkspaceMember } from '@/lib/integration-server'
import { encryptSmtpPassword } from '@/lib/smtp-crypto'

const MIGRATION_HINT = 'Apply migration 202612110013_user_google_connections.sql, then add the feed again.'
const isMissing = (e: { code?: string; message?: string } | null) =>
  Boolean(e && (e.code === '42P01' || e.code === 'PGRST205' || /user_ical_feeds/.test(e.message ?? '')))

export async function GET(request: Request) {
  const workspaceId = new URL(request.url).searchParams.get('workspaceId')
  const auth = await authorizeWorkspaceMember(workspaceId)
  if ('response' in auth) return auth.response
  const { data, error } = await auth.service.from('user_ical_feeds')
    .select('id, name, enabled, last_checked_at, last_event_count, created_at')
    .eq('workspace_id', workspaceId!).eq('user_id', auth.user.id).order('created_at')
  if (isMissing(error)) return NextResponse.json({ status: 'migration_required', setupMessage: MIGRATION_HINT, feeds: [] })
  if (error) return NextResponse.json({ error: 'Calendar feeds could not be loaded.' }, { status: 502 })
  return NextResponse.json({ status: 'ok', feeds: data ?? [] })
}

/** Subscribe to an iCal feed URL (Google/Outlook/Apple secret address). */
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}))
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId : null
  const auth = await authorizeWorkspaceMember(workspaceId)
  if ('response' in auth) return auth.response
  const validated = validateIcalFeedUrl(body.url)
  if (!validated.ok) return NextResponse.json({ error: validated.error }, { status: 400 })
  const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 80) : 'Calendar feed'

  // Verify the feed before saving: fetch once and count events.
  let eventCount: number
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 8000)
    const response = await fetch(validated.url, { signal: controller.signal, headers: { Accept: 'text/calendar' } })
      .finally(() => clearTimeout(timer))
    if (!response.ok) return NextResponse.json({ error: `That feed returned an error (${response.status}). Check the URL is the secret iCal address.` }, { status: 400 })
    const text = (await response.text()).slice(0, 2_000_000)
    if (!text.includes('BEGIN:VCALENDAR')) return NextResponse.json({ error: 'That URL did not return a calendar feed.' }, { status: 400 })
    eventCount = parseIcalEvents(text).length
  } catch {
    return NextResponse.json({ error: 'That feed could not be reached. Check the URL and try again.' }, { status: 400 })
  }

  const { data, error } = await auth.service.from('user_ical_feeds').insert({
    workspace_id: workspaceId!, user_id: auth.user.id, name,
    feed_url_encrypted: encryptSmtpPassword(validated.url),
    last_checked_at: new Date().toISOString(), last_event_count: eventCount,
  }).select('id, name, enabled, last_checked_at, last_event_count, created_at').single()
  if (isMissing(error)) return NextResponse.json({ error: MIGRATION_HINT, status: 'migration_required' }, { status: 503 })
  if (error) return NextResponse.json({ error: 'The feed could not be saved.' }, { status: 502 })
  await recordAuditEvent(auth.service, { workspaceId: workspaceId!, actorId: auth.user.id, eventType: 'ical_feed_subscribed', metadata: { feedId: data.id, eventCount, scope: 'per_user' } })
  return NextResponse.json({ ok: true, feed: data })
}

export async function DELETE(request: Request) {
  const body = await request.json().catch(() => ({}))
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId : null
  const feedId = typeof body.feedId === 'string' ? body.feedId : null
  const auth = await authorizeWorkspaceMember(workspaceId)
  if ('response' in auth) return auth.response
  if (!feedId) return NextResponse.json({ error: 'Choose a feed to remove.' }, { status: 400 })
  const { error } = await auth.service.from('user_ical_feeds').delete()
    .eq('id', feedId).eq('workspace_id', workspaceId!).eq('user_id', auth.user.id)
  if (error) return NextResponse.json({ error: 'The feed could not be removed.' }, { status: 502 })
  await recordAuditEvent(auth.service, { workspaceId: workspaceId!, actorId: auth.user.id, eventType: 'ical_feed_removed', metadata: { feedId, scope: 'per_user' } })
  return NextResponse.json({ ok: true })
}
