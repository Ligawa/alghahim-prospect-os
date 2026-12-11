import { NextResponse } from 'next/server'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { emitWorkflowEvent } from '@/lib/workflows'

export async function POST(request: Request) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 })
  const body = await request.json()
  if (!body.eventType || !['sent', 'delivered', 'opened', 'clicked', 'replied', 'bounced', 'unsubscribed'].includes(body.eventType)) return NextResponse.json({ error: 'Valid event type is required.' }, { status: 400 })
  const { data, error } = await supabase.from('email_events').insert({ user_id: user.id, lead_id: body.leadId ?? null, campaign_id: body.campaignId ?? null, enrollment_id: body.enrollmentId ?? null, event_type: body.eventType, recipient: body.recipient ?? null, metadata: body.metadata ?? {} }).select('id, event_type, created_at').single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  // Phase 2: sequence opens / clicks / replies also land on the enrollment
  // timeline (sequence_events) so the sequence summary can show them.
  if (body.sequenceId && body.enrollmentId && ['sent', 'opened', 'clicked', 'replied', 'bounced', 'unsubscribed'].includes(body.eventType)) {
    const step = Number((body.metadata as Record<string, unknown> | null)?.step ?? 0)
    await supabase.from('sequence_events').insert({ enrollment_id: body.enrollmentId, sequence_id: body.sequenceId, user_id: user.id, lead_id: body.leadId ?? null, event_type: body.eventType, variant: null, detail: { step, channel: 'email' } })
    if (body.eventType === 'replied') {
      await supabase.from('sequence_enrollments').update({ status: 'replied', next_send_at: null, updated_at: new Date().toISOString() }).eq('id', body.enrollmentId)
      // Phase 3 §3.1: sequence-replied workflow trigger (pause + notify
      // owner starter rule). The enrolment is already stopped above;
      // rules never email the prospect.
      const { data: sequence } = await supabase.from('sequences').select('workspace_id').eq('id', body.sequenceId).maybeSingle()
      if (sequence?.workspace_id) {
        await emitWorkflowEvent(createServiceClient(), { trigger: 'sequence_replied', workspaceId: sequence.workspace_id, userId: user.id, leadId: body.leadId ?? null, enrollmentId: body.enrollmentId, sequenceId: body.sequenceId })
      }
    }
  }
  if (body.eventType === 'bounced' || body.eventType === 'unsubscribed') await supabase.from('contact_preferences').upsert({ lead_id: body.leadId, user_id: user.id, email_status: body.eventType === 'bounced' ? 'bounced' : 'unsubscribed', unsubscribed_at: body.eventType === 'unsubscribed' ? new Date().toISOString() : null, updated_at: new Date().toISOString() }, { onConflict: 'lead_id' })
  return NextResponse.json({ event: data }, { status: 201 })
}

export async function GET() {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 })
  const { data, error } = await supabase.from('email_events').select('event_type, campaign_id, lead_id, created_at').eq('user_id', user.id).order('created_at', { ascending: false }).limit(200)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ events: data ?? [] })
}
