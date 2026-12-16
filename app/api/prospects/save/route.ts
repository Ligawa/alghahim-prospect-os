import { randomUUID } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { getWorkspaceEntitlements, upgradeRequired } from '@/lib/entitlements'
import { claimDatasetReveal } from '@/lib/dataset-metering'
import { isPlaceholderEmail } from '@/lib/email-utils'
import { activityWarning, recordActivityEvent } from '@/lib/activity-events'
import { datasetByKeyNeon } from '@/lib/dataset-db'

const savedLeadColumns = 'id, lead_id, place_id, company, industry, location, website, phone, emails, contact_links, rating, reviews_count, maps_url, status'

/**
 * Phase 1 §3.1: copy the dataset's published named contact into
 * contact_enrichment when a dataset prospect is saved — but only when the
 * user has no contact row for this lead yet. Never overwrites an existing
 * contact, never stores a placeholder email, and inserts nothing when the
 * dataset row has no contact person. `contact_enrichment` holds one row
 * per lead, so this is the single primary contact for the business.
 */
async function seedDatasetContact(
  service: ReturnType<typeof createServiceClient>,
  userId: string,
  // contact_enrichment.lead_id is an FK to saved_leads.id (the saved row),
  // not leads.id — passing the lead id is what made every seed fail live.
  savedLeadRowId: string,
  placeId: string,
) {
  const { data: existing, error: existingError } = await service
    .from('contact_enrichment')
    .select('lead_id')
    .eq('lead_id', savedLeadRowId)
    .eq('user_id', userId)
    .maybeSingle()
  if (existingError) throw existingError
  if (existing) return

  const datasetKey = placeId.slice('east-africa:'.length)
  const neonRow = await datasetByKeyNeon(datasetKey).catch(() => undefined)
  let row: { contact_person: string | null; email: string | null; phone: string | null } | null
  if (neonRow !== undefined) {
    row = neonRow
  } else {
    const { data, error: rowError } = await service
      .from('imported_businesses')
      .select('contact_person, email, phone')
      .eq('dataset_key', datasetKey)
      .maybeSingle()
    if (rowError) throw rowError
    row = data
  }
  const contactName = typeof row?.contact_person === 'string' ? row.contact_person.trim() : ''
  if (!contactName) return

  const email = typeof row?.email === 'string' ? row.email.trim().toLowerCase() : ''
  // Service client, not the user client: user-client writes to
  // contact_enrichment fail live (RLS) — see lib/contact-enrichment.ts.
  // The caller has already established this user saved this lead.
  const { error: insertError } = await service.from('contact_enrichment').insert({
    lead_id: savedLeadRowId,
    user_id: userId,
    contact_name: contactName,
    email: email && !isPlaceholderEmail(email) ? email : null,
    phone: typeof row?.phone === 'string' ? row.phone.trim() || null : null,
    email_verified: false,
    source: 'dataset',
    updated_at: new Date().toISOString(),
  })
  if (insertError) throw insertError
}

export async function GET(request: NextRequest) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  const leadId = new URL(request.url).searchParams.get('leadId')
  if (!user || !leadId) return NextResponse.json({ error: 'Sign in and provide a prospect.' }, { status: 400 })
  // M4: never interpolate user input into a PostgREST .or() filter string.
  let lookup = await supabase.from('saved_leads').select('emails, contact_links').eq('user_id', user.id).eq('lead_id', leadId).maybeSingle()
  if (!lookup.data) lookup = await supabase.from('saved_leads').select('emails, contact_links').eq('user_id', user.id).eq('place_id', leadId).maybeSingle()
  const { data, error } = lookup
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
  let update = await supabase.from('saved_leads').update({ emails }).eq('user_id', user.id).eq('lead_id', body.leadId).select('emails').maybeSingle()
  if (!update.data) update = await supabase.from('saved_leads').update({ emails }).eq('user_id', user.id).eq('place_id', body.leadId).select('emails').maybeSingle()
  const { data, error } = update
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

    const service = createServiceClient()
    const { data: membership } = await service.from('workspace_members').select('workspace_id').eq('user_id', user.id).limit(1).maybeSingle()
    if (!membership?.workspace_id) return NextResponse.json({ error: 'Join or create a workspace first.' }, { status: 403 })
    // H1: limits come from the workspace being charged, never the best
    // tier across every workspace the user belongs to.
    const plan = await getWorkspaceEntitlements(service, membership.workspace_id)
    if (plan.savedLeads !== null) {
      const { count: savedCount, error: countError } = await supabase.from('saved_leads').select('id', { count: 'exact', head: true }).eq('user_id', user.id)
      if (countError) throw countError
      if ((savedCount ?? 0) >= plan.savedLeads) {
        return upgradeRequired(`${plan.label} includes ${plan.savedLeads.toLocaleString()} saved prospects and you have reached that limit.`)
      }
    }

    // Saving reveals the full contact record, so it counts against the
    // daily reveal cap (PR-B) unless already revealed for this workspace.
    const reveal = await claimDatasetReveal(service, membership.workspace_id, user.id, lead.place_id, plan)
    if (!reveal.ok) {
      return reveal.reason === 'unavailable'
        ? NextResponse.json({ error: 'Saving is temporarily unavailable. Please retry shortly.' }, { status: 503 })
        : upgradeRequired(`${plan.label} includes ${plan.revealsPerDay.toLocaleString()} contact reveals per day and you have used them all.`)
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

    // Seed the dataset's named contact for this prospect. A failure here
    // must not fail the save itself — the prospect is already saved.
    if (lead.place_id.startsWith('east-africa:')) {
      try {
        await seedDatasetContact(createServiceClient(), user.id, data.id, lead.place_id)
      } catch (reason) {
        console.error('[v0] dataset contact seed failed', { requestId, message: reason instanceof Error ? reason.message : 'Unknown error' })
      }
    }

    // Service client, not the user client, and failures are logged:
    // the previous user-client insert ignored its error, so an RLS
    // refusal (the failure mode proven live for contact_enrichment)
    // silently left no timeline row for the dashboard activity chart.
    try { const svc = createServiceClient(); const { data: m } = await svc.from('workspace_members').select('workspace_id').eq('user_id', user.id).limit(1).maybeSingle(); if (m?.workspace_id) { const { sendSlackAlert } = await import('@/lib/slack-server'); await sendSlackAlert(svc, m.workspace_id, 'lead', `${lead.company} saved to the pipeline.`) } } catch {}
    const activity = await recordActivityEvent(createServiceClient(), {
      leadId: lead.id,
      savedLeadRowId: data.id,
      eventType: 'prospect_saved',
      summary: `Saved ${lead.company} to the outreach pipeline.`,
      actorId: user.id,
    })
    return NextResponse.json({ savedLead: data, alreadySaved: false, activityWarning: activityWarning(activity) })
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
