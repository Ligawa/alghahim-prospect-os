import { randomUUID } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { getUserEntitlements, upgradeRequired } from '@/lib/entitlements'

const savedLeadColumns = 'id, lead_id, place_id, company, industry, location, website, phone, emails, contact_links, rating, reviews_count, maps_url, status'

export async function GET(request: NextRequest) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  const leadId = new URL(request.url).searchParams.get('leadId')
  if (!user || !leadId) return NextResponse.json({ error: 'Sign in and provide a prospect.' }, { status: 400 })
  const { data, error } = await supabase.from('saved_leads').select('emails, contact_links').eq('user_id', user.id).or(`lead_id.eq.${leadId},place_id.eq.${leadId}`).maybeSingle()
  if (error) return NextResponse.json({ error: 'Unable to load saved prospect contacts.' }, { status: 500 })
  return NextResponse.json({ emails: data?.emails ?? [], contactLinks: data?.contact_links ?? [] })
}

export async function PUT(request: NextRequest) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in to update prospects.' }, { status: 401 })
  const body = await request.json()
  const emails = Array.isArray(body.emails)
    ? [...new Set(body.emails.filter((value: unknown): value is string => typeof value === 'string').map((value: string) => value.trim().toLowerCase()).filter((value: string) => /^\S+@\S+\.\S+$/.test(value)))].slice(0, 20)
    : []
  if (typeof body.leadId !== 'string' || !body.leadId.trim()) return NextResponse.json({ error: 'A prospect is required.' }, { status: 400 })
  const { data, error } = await supabase.from('saved_leads').update({ emails }).eq('user_id', user.id).or(`lead_id.eq.${body.leadId},place_id.eq.${body.leadId}`).select('emails').maybeSingle()
  if (error || !data) return NextResponse.json({ error: 'Save the prospect before adding an email address.' }, { status: 404 })
  return NextResponse.json({ emails: data.emails ?? [] })
}

export async function POST(request: NextRequest) {
  const requestId = randomUUID()
  try {
    const body = await request.json()
    const supabase = await createServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Sign in to save prospects.' }, { status: 401 })
    if (typeof body.leadId !== 'string' || !body.leadId.trim() || body.leadId.length > 256) {
      return NextResponse.json({ error: 'A valid prospect is required.' }, { status: 400 })
    }

    const columns = 'id, place_id, company, industry, location, website, phone, emails, contact_links, rating, reviews_count, maps_url'
    let leadQuery = await supabase.from('leads').select(columns).eq('id', body.leadId).maybeSingle()
    if (!leadQuery.data) leadQuery = await supabase.from('leads').select(columns).eq('place_id', body.leadId).maybeSingle()
    if (leadQuery.error) throw leadQuery.error
    const lead = leadQuery.data
    if (!lead?.place_id || !lead.company) return NextResponse.json({ error: 'This prospect is incomplete or no longer available. Search again and retry.' }, { status: 404 })

    const { data: existing, error: existingError } = await supabase
      .from('saved_leads')
      .select(savedLeadColumns)
      .eq('user_id', user.id)
      .eq('place_id', lead.place_id)
      .maybeSingle()
    if (existingError) throw existingError
    if (existing) return NextResponse.json({ savedLead: existing, alreadySaved: true })

    const plan = await getUserEntitlements(createServiceClient(), user.id)
    if (plan.savedLeads !== null) {
      const { count: savedCount, error: countError } = await supabase.from('saved_leads').select('id', { count: 'exact', head: true }).eq('user_id', user.id)
      if (countError) throw countError
      if ((savedCount ?? 0) >= plan.savedLeads) {
        return upgradeRequired(`${plan.label} includes ${plan.savedLeads.toLocaleString()} saved prospects and you have reached that limit.`)
      }
    }

    const { data, error } = await supabase.from('saved_leads').upsert({
      user_id: user.id,
      lead_id: lead.id,
      place_id: lead.place_id,
      company: lead.company,
      industry: lead.industry,
      location: lead.location,
      website: lead.website,
      phone: lead.phone,
      emails: lead.emails ?? [],
      contact_links: lead.contact_links ?? [],
      rating: lead.rating,
      reviews_count: lead.reviews_count,
      maps_url: lead.maps_url,
      status: 'new',
    }, { onConflict: 'user_id,place_id' }).select(savedLeadColumns).single()
    if (error) throw error

    await supabase.from('activity_events').insert({ lead_id: lead.id, event_type: 'prospect_saved', details: { summary: `Saved ${lead.company} to the outreach pipeline.` } })
    return NextResponse.json({ savedLead: data, alreadySaved: false })
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error ? String((error as { code?: unknown }).code ?? '') : ''
    console.error('[v0] save prospect failed', { requestId, code, message: error instanceof Error ? error.message : 'Unknown save error' })
    return NextResponse.json({
      error: 'Unable to save this prospect. Please try again.',
      code: 'SAVE_FAILED',
      requestId,
    }, { status: 500 })
  }
}
