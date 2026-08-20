import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'

export async function GET(request: Request) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 })
  const leadId = new URL(request.url).searchParams.get('leadId')
  if (!leadId) return NextResponse.json({ error: 'Lead id is required.' }, { status: 400 })
  const { data, error } = await supabase.from('activity_events').select('id, event_type, details, created_at').eq('lead_id', leadId).order('created_at', { ascending: false }).limit(50)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ activities: data ?? [] })
}

export async function POST(request: Request) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 })
  const body = await request.json()
  if (!body.leadId || !body.eventType) return NextResponse.json({ error: 'Lead and event type are required.' }, { status: 400 })
  const { data, error } = await supabase.from('activity_events').insert({ lead_id: body.leadId, event_type: body.eventType, details: { ...(body.details ?? {}), actor_id: user.id } }).select('id, event_type, details, created_at').single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ activity: data })
}
