import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'

export async function POST(request: Request) {
  try {
    const body = await request.json()
    const supabase = await createServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Sign in to create outreach drafts.' }, { status: 401 })
    const { leadId, subject, draftBody, model } = body
    if (!leadId || !subject || !draftBody) return NextResponse.json({ error: 'Lead, subject, and message are required.' }, { status: 400 })
    const { data: saved } = await supabase.from('saved_leads').select('lead_id').eq('user_id', user.id).eq('lead_id', leadId).maybeSingle()
    if (!saved) return NextResponse.json({ error: 'Save this prospect before creating a draft.' }, { status: 403 })
    const { data, error } = await supabase.from('outreach_drafts').insert({ user_id: user.id, lead_id: leadId, subject, body: draftBody, ai_model: model ?? null, status: 'draft' }).select('id, subject, body, status, lead_id').single()
    if (error) throw error
    const { error: activityError } = await supabase.from('activity_events').insert({ lead_id: leadId, event_type: 'outreach_draft_created', details: { summary: `Created outreach draft: ${subject}`, actor_id: user.id } })
  if (activityError) console.error('[v0] outreach activity recording failed', activityError)
    return NextResponse.json({ draft: data })
  } catch (error) {
    console.error('[v0] draft persistence failed', error)
    return NextResponse.json({ error: 'Unable to save this outreach draft.' }, { status: 500 })
  }
}
