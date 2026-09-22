import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'

export async function GET() {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 })

  const [{ data: outcomes, error: outcomesError }, { data: events, error: eventsError }] = await Promise.all([
    supabase.from('lead_outcomes').select('stage, deal_value, lead_id, updated_at').eq('user_id', user.id),
    supabase.from('email_events').select('event_type, campaign_id, lead_id, created_at').eq('user_id', user.id),
  ])
  if (outcomesError || eventsError) return NextResponse.json({ error: outcomesError?.message ?? eventsError?.message ?? 'Analytics unavailable.' }, { status: 500 })

  const byStage = (outcomes ?? []).reduce<Record<string, { count: number; value: number }>>((acc, row) => {
    const current = acc[row.stage] ?? { count: 0, value: 0 }
    current.count += 1
    current.value += Number(row.deal_value ?? 0)
    acc[row.stage] = current
    return acc
  }, {})
  const eventCounts = (events ?? []).reduce<Record<string, number>>((acc, row) => { acc[row.event_type] = (acc[row.event_type] ?? 0) + 1; return acc }, {})
  const pipelineValue = Object.values(byStage).reduce((sum, item) => sum + item.value, 0)
  return NextResponse.json({ byStage, eventCounts, pipelineValue, outcomes: outcomes ?? [], events: events ?? [] })
}

export const dynamic = 'force-dynamic'
