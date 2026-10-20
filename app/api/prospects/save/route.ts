import { NextRequest, NextResponse } from 'next/server'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { getUserEntitlements, upgradeRequired } from '@/lib/entitlements'

export async function GET(request: NextRequest) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  const leadId = new URL(request.url).searchParams.get('leadId')
  if (!user || !leadId) return NextResponse.json({ error: 'Sign in and provide a prospect.' }, { status: 400 })
  const { data } = await supabase.from('saved_leads').select('emails').eq('user_id', user.id).or(`lead_id.eq.${leadId},place_id.eq.${leadId}`).maybeSingle()
  return NextResponse.json({ emails: data?.emails ?? [] })
}

export async function PUT(request: NextRequest) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in to update prospects.' }, { status: 401 })
  const body = await request.json()
  const emails = Array.isArray(body.emails) ? [...new Set(body.emails.map((value: unknown) => String(value).trim().toLowerCase()).filter((value: string) => /^\S+@\S+\.\S+$/.test(value)))] : []
  if (!body.leadId) return NextResponse.json({ error: 'A prospect is required.' }, { status: 400 })
  const { data, error } = await supabase.from('saved_leads').update({ emails }).eq('user_id', user.id).or(`lead_id.eq.${body.leadId},place_id.eq.${body.leadId}`).select('emails').maybeSingle()
  if (error || !data) return NextResponse.json({ error: 'Save the prospect before adding an email address.' }, { status: 404 })
  return NextResponse.json({ emails: data.emails ?? [] })
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const supabase = await createServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Sign in to save prospects.' }, { status: 401 })
    if (!body.leadId) return NextResponse.json({ error: 'A lead is required.' }, { status: 400 })
    const columns = 'id, place_id, company, industry, location, website, phone, emails, rating, reviews_count, maps_url'
    let leadQuery = await supabase.from('leads').select(columns).eq('id', body.leadId).maybeSingle()
    if (!leadQuery.data) leadQuery = await supabase.from('leads').select(columns).eq('place_id', body.leadId).maybeSingle()
    const { data: lead, error: leadError } = leadQuery
    if (leadError || !lead?.place_id || !lead.company) return NextResponse.json({ error: 'This prospect is incomplete or no longer available. Search again and retry.' }, { status: 404 })
    const { data: existing } = await supabase.from('saved_leads').select('id').eq('user_id', user.id).eq('lead_id', lead.id).maybeSingle()
    if (!existing) {
      const plan = await getUserEntitlements(createServiceClient(), user.id)
      if (plan.savedLeads !== null) {
        const { count: savedCount } = await supabase.from('saved_leads').select('id', { count: 'exact', head: true }).eq('user_id', user.id)
        if ((savedCount ?? 0) >= plan.savedLeads) return upgradeRequired(`${plan.label} includes ${plan.savedLeads.toLocaleString()} saved prospects and you have reached that limit.`)
      }
    }
    const { data, error } = await supabase.from('saved_leads').upsert({ user_id: user.id, lead_id: lead.id, place_id: lead.place_id, company: lead.company, industry: lead.industry, location: lead.location, website: lead.website, phone: lead.phone, emails: lead.emails, rating: lead.rating, reviews_count: lead.reviews_count, maps_url: lead.maps_url, status: 'new' }, { onConflict: 'user_id,lead_id' }).select('id, lead_id, place_id, company, status').single()
    if (error) throw error
    if (!existing) await supabase.from('activity_events').insert({ lead_id: lead.id, event_type: 'prospect_saved', details: { summary: `Saved ${lead.company} to the outreach pipeline.` } })
    return NextResponse.json({ savedLead: data, alreadySaved: Boolean(existing) })
  } catch (error) {
    console.error('[v0] save prospect failed', error)
    return NextResponse.json({ error: 'Unable to save this prospect.' }, { status: 500 })
  }
}
