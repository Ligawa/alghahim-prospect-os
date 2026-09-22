import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'

export async function GET() {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 })
  const [{ data: outcomes }, { data: tasks }, { data: scores }] = await Promise.all([
    supabase.from('lead_outcomes').select('lead_id, stage, deal_value, next_action, next_action_at, updated_at').eq('user_id', user.id).order('next_action_at', { ascending: true, nullsFirst: false }),
    supabase.from('tasks').select('id, lead_id, title, status, priority, due_at').eq('assigned_to', user.id).not('status', 'in', '(completed,done)').order('due_at', { ascending: true }).limit(50),
    supabase.from('lead_scores').select('lead_id, score, qualification, reasons').eq('user_id', user.id).order('score', { ascending: false }).limit(50),
  ])
  const nextActions = (outcomes ?? []).filter((item) => item.next_action || item.next_action_at).slice(0, 20)
  return NextResponse.json({ nextActions, tasks: tasks ?? [], scores: scores ?? [] })
}

export async function POST(request: Request) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 })
  const body = await request.json()
  if (!body.leadId) return NextResponse.json({ error: 'Lead id is required.' }, { status: 400 })
  const payload = { lead_id: body.leadId, user_id: user.id, stage: body.stage ?? 'new', deal_value: Math.max(0, Number(body.dealValue ?? 0)), source: body.source ?? null, next_action: body.nextAction ?? null, next_action_at: body.nextActionAt ?? null, lost_reason: body.lostReason ?? null, updated_at: new Date().toISOString() }
  const { data, error } = await supabase.from('lead_outcomes').upsert(payload, { onConflict: 'lead_id,user_id' }).select('lead_id, stage, deal_value, source, next_action, next_action_at, updated_at').single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  await supabase.from('activity_events').insert({ lead_id: body.leadId, event_type: 'pipeline_updated', details: { summary: `Pipeline moved to ${payload.stage}`, stage: payload.stage, deal_value: payload.deal_value, actor_id: user.id } })
  return NextResponse.json({ outcome: data })
}
