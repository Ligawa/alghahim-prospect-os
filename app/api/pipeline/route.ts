import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'

const STAGES = new Set(['new', 'contacted', 'qualified', 'proposal', 'negotiation', 'won', 'lost'])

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
  const dealValue = Number(body.dealValue ?? 0)
  if (typeof body.leadId !== 'string' || !body.leadId) return NextResponse.json({ error: 'Lead id is required.' }, { status: 400 })
  if (typeof body.stage !== 'string' || !STAGES.has(body.stage)) return NextResponse.json({ error: 'Choose a valid pipeline stage.' }, { status: 400 })
  if (!Number.isFinite(dealValue) || dealValue < 0) return NextResponse.json({ error: 'Deal value must be zero or more.' }, { status: 400 })
  if (body.nextAction != null && typeof body.nextAction !== 'string') return NextResponse.json({ error: 'Next action must be text.' }, { status: 400 })
  if (body.nextActionAt != null && (typeof body.nextActionAt !== 'string' || !Number.isFinite(Date.parse(body.nextActionAt)))) {
    return NextResponse.json({ error: 'Next action date is invalid.' }, { status: 400 })
  }
  const payload = { lead_id: body.leadId, user_id: user.id, stage: body.stage, deal_value: dealValue, source: body.source ?? null, next_action: body.nextAction ?? null, next_action_at: body.nextActionAt ?? null, lost_reason: body.lostReason ?? null, updated_at: new Date().toISOString() }
  const { data, error } = await supabase.from('lead_outcomes').upsert(payload, { onConflict: 'lead_id,user_id' }).select('lead_id, stage, deal_value, source, next_action, next_action_at, updated_at').single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  await supabase.from('activity_events').insert({ lead_id: body.leadId, event_type: 'pipeline_updated', details: { summary: `Pipeline moved to ${payload.stage}`, stage: payload.stage, deal_value: payload.deal_value, actor_id: user.id } })
  return NextResponse.json({ outcome: data })
}
