import { NextResponse } from 'next/server'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { emitWorkflowEvent } from '@/lib/workflows'

const EVENT_TYPES = ['sent', 'delivered', 'opened', 'clicked', 'replied', 'bounced', 'unsubscribed']
const id = (v: unknown) => (typeof v === 'string' && v.trim() && v.length <= 128 ? v.trim() : null)

/**
 * M11: self-reported events are only accepted for leads/campaigns/
 * sequences/enrolments the caller owns — otherwise any signed-in user
 * could poison another workspace's suppression list or timelines.
 */
export async function POST(request: Request) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 })
  const body = await request.json().catch(() => null)
  if (!body || !EVENT_TYPES.includes(body.eventType)) return NextResponse.json({ error: 'Valid event type is required.' }, { status: 400 })
  const leadId = id(body.leadId); const campaignId = id(body.campaignId)
  const enrollmentId = id(body.enrollmentId); const sequenceId = id(body.sequenceId)
  const recipient = typeof body.recipient === 'string' ? body.recipient.slice(0, 254) : null
  const metadata = body.metadata && typeof body.metadata === 'object' && JSON.stringify(body.metadata).length <= 4096 ? body.metadata : {}
  const service = createServiceClient()

  if (leadId) {
    let lead = null
    for (const column of ['id', 'lead_id', 'place_id'] as const) {
      const { data } = await service.from('saved_leads').select('id').eq('user_id', user.id).eq(column, leadId).maybeSingle()
      if (data) { lead = data; break }
    }
    if (!lead && (body.eventType === 'bounced' || body.eventType === 'unsubscribed')) {
      return NextResponse.json({ error: 'That prospect is not in your workspace.' }, { status: 403 })
    }
  }
  let sequenceWorkspace: string | null = null
  if (sequenceId || enrollmentId) {
    if (!sequenceId || !enrollmentId) return NextResponse.json({ error: 'Sequence and enrolment must be supplied together.' }, { status: 400 })
    const { data: sequence } = await service.from('sequences').select('id, workspace_id, user_id').eq('id', sequenceId).maybeSingle()
    const { data: enrollment } = await service.from('sequence_enrollments').select('id, sequence_id').eq('id', enrollmentId).maybeSingle()
    const { data: membership } = sequence?.workspace_id
      ? await service.from('workspace_members').select('workspace_id').eq('workspace_id', sequence.workspace_id).eq('user_id', user.id).maybeSingle()
      : { data: null }
    if (!sequence || !enrollment || enrollment.sequence_id !== sequenceId || (sequence.user_id !== user.id && !membership)) {
      return NextResponse.json({ error: 'That sequence is not in your workspace.' }, { status: 403 })
    }
    sequenceWorkspace = sequence.workspace_id ?? null
  }

  const { data, error } = await supabase.from('email_events').insert({ user_id: user.id, lead_id: leadId, campaign_id: campaignId, enrollment_id: enrollmentId, event_type: body.eventType, recipient, metadata }).select('id, event_type, created_at').single()
  if (error) { console.error('[email-events]', error); return NextResponse.json({ error: 'Event could not be recorded.' }, { status: 500 }) }
  if (sequenceId && enrollmentId && EVENT_TYPES.includes(body.eventType)) {
    const step = Number((metadata as Record<string, unknown>)?.step ?? 0)
    await supabase.from('sequence_events').insert({ enrollment_id: enrollmentId, sequence_id: sequenceId, user_id: user.id, lead_id: leadId, event_type: body.eventType, variant: null, detail: { step, channel: 'email' } })
    if (body.eventType === 'replied') {
      await supabase.from('sequence_enrollments').update({ status: 'replied', next_send_at: null, updated_at: new Date().toISOString() }).eq('id', enrollmentId).eq('sequence_id', sequenceId)
      if (sequenceWorkspace) await emitWorkflowEvent(service, { trigger: 'sequence_replied', workspaceId: sequenceWorkspace, userId: user.id, leadId, enrollmentId, sequenceId })
    }
  }
  if ((body.eventType === 'bounced' || body.eventType === 'unsubscribed') && leadId) {
    await supabase.from('contact_preferences').upsert({ lead_id: leadId, user_id: user.id, email_status: body.eventType === 'bounced' ? 'bounced' : 'unsubscribed', unsubscribed_at: body.eventType === 'unsubscribed' ? new Date().toISOString() : null, updated_at: new Date().toISOString() }, { onConflict: 'lead_id' })
  }
  return NextResponse.json({ event: data }, { status: 201 })
}

export async function GET() {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 })
  const { data, error } = await supabase.from('email_events').select('event_type, campaign_id, lead_id, created_at').eq('user_id', user.id).order('created_at', { ascending: false }).limit(200)
  if (error) return NextResponse.json({ error: 'Events could not be loaded.' }, { status: 500 })
  return NextResponse.json({ events: data ?? [] })
}
