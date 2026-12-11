import { NextResponse } from 'next/server'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { recordActivityEvent } from '@/lib/activity-events'

/**
 * Prospect activity timeline.
 *
 * Events may be keyed by `leads.id` or by `saved_leads.id` depending
 * on which convention the live `activity_events` table enforces (it
 * was created outside the migrations; see lib/activity-events.ts).
 * The previous read queried only the id the page passed (`leads.id`)
 * through the user client, so rows keyed by the saved row id — or
 * hidden by RLS — showed as "No activity recorded yet" even when
 * they existed. Reads now resolve both ids for a prospect this user
 * saved and query through the service client, scoped to that
 * prospect; writes go through the adaptive recorder and failures
 * return an error instead of looking like success.
 */
async function resolveCandidates(userId: string, leadId: string) {
  const service = createServiceClient()
  const { data: saved } = await service
    .from('saved_leads')
    .select('id, lead_id')
    .eq('user_id', userId)
    .or(`lead_id.eq.${leadId},id.eq.${leadId},place_id.eq.${leadId}`)
    .limit(1)
    .maybeSingle()
  const candidates = [...new Set([leadId, saved?.id, saved?.lead_id].filter((value): value is string => Boolean(value)))]
  return { service, saved: saved ?? null, candidates }
}

export async function GET(request: Request) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 })
  const leadId = new URL(request.url).searchParams.get('leadId')
  if (!leadId) return NextResponse.json({ error: 'Lead id is required.' }, { status: 400 })
  const { service, saved, candidates } = await resolveCandidates(user.id, leadId)
  const { data, error } = await service
    .from('activity_events')
    .select('id, event_type, details, created_at')
    .in('lead_id', candidates)
    .order('created_at', { ascending: false })
    .limit(50)
  if (error) {
    console.error('[activities] timeline load failed', error)
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
  // Without a saved prospect of their own, a user only sees events
  // they personally caused — never another workspace's timeline.
  const activities = saved
    ? (data ?? [])
    : (data ?? []).filter((row) => (row.details as { actor_id?: string } | null)?.actor_id === user.id)
  return NextResponse.json({ activities })
}

export async function POST(request: Request) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 })
  const body = await request.json()
  if (!body.leadId || !body.eventType) return NextResponse.json({ error: 'Lead and event type are required.' }, { status: 400 })
  const { service, saved, candidates } = await resolveCandidates(user.id, String(body.leadId))
  if (!saved) return NextResponse.json({ error: 'Save this prospect before recording activity on it.' }, { status: 403 })
  const details = (body.details ?? {}) as Record<string, unknown>
  const result = await recordActivityEvent(service, {
    leadId: saved.lead_id,
    savedLeadRowId: saved.id,
    workspaceId: typeof body.workspaceId === 'string' ? body.workspaceId : null,
    eventType: String(body.eventType),
    summary: typeof details.summary === 'string' ? details.summary : 'Activity recorded for this prospect.',
    actorId: user.id,
    details,
  })
  if (!result.recorded) {
    return NextResponse.json({
      error: `Activity could not be recorded${result.error?.code ? ` (${result.error.code})` : ''}: ${result.error?.message ?? 'unknown database error'}`,
    }, { status: 500 })
  }
  const { data } = await service
    .from('activity_events')
    .select('id, event_type, details, created_at')
    .in('lead_id', candidates)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  return NextResponse.json({ activity: data })
}
