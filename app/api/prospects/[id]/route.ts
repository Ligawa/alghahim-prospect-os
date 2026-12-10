import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { authorizeWorkspace } from '@/lib/workspace-authorization'

const LEAD_FIELDS = 'lead_id, company, industry, location, website, phone, emails, contact_links, rating, reviews_count, maps_url, status, notes'
const BUSINESS_FIELDS = 'id, place_id, company, industry, location, website, phone, emails, contact_links, rating, reviews_count, maps_url'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function optionalText(value: unknown, limit: number) {
  if (typeof value !== 'string') return null
  const text = value.trim()
  return text ? text.slice(0, limit) : null
}

function validHttpUrl(value: unknown) {
  if (typeof value !== 'string' || !value.trim()) return null
  const text = value.trim()
  const candidate = /^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : `https://${text}`
  try {
    const url = new URL(candidate)
    return ['http:', 'https:'].includes(url.protocol) && url.hostname.includes('.') ? url.toString() : null
  } catch {
    return null
  }
}

async function findSavedProspect(supabase: Awaited<ReturnType<typeof createServerClient>>, userId: string, id: string) {
  const byLeadId = await supabase.from('saved_leads').select(LEAD_FIELDS).eq('user_id', userId).eq('lead_id', id).maybeSingle()
  if (byLeadId.error) throw byLeadId.error
  if (byLeadId.data) return byLeadId.data

  const byPlaceId = await supabase.from('saved_leads').select(LEAD_FIELDS).eq('user_id', userId).eq('place_id', id).maybeSingle()
  if (byPlaceId.error) throw byPlaceId.error
  return byPlaceId.data
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!id.trim() || id.length > 256) return NextResponse.json({ error: 'A valid prospect id is required.' }, { status: 400 })

  const workspaceId = new URL(request.url).searchParams.get('workspaceId')?.trim() ?? ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })
  const auth = await authorizeWorkspace(workspaceId)
  if ('response' in auth) return auth.response

  try {
    const { data: workspace, error: workspaceError } = await auth.service.from('workspaces').select('crm_enabled').eq('id', workspaceId).maybeSingle()
    if (workspaceError) throw workspaceError
    const saved = await findSavedProspect(auth.service, auth.user.id, id)
    let lead: Record<string, unknown> | null = saved
    if (!saved) {
      const { data: discovery, error: discoveryError } = await auth.service
        .from('prospect_discoveries')
        .select('lead_id')
        .eq('user_id', auth.user.id)
        .eq('lead_id', id)
        .eq('workspace_id', workspaceId)
        .limit(1)
        .maybeSingle()
      if (discoveryError) throw discoveryError
      if (!discovery) return NextResponse.json({ error: 'This prospect was not found in your workspace.' }, { status: 404 })

      const { data: discoveredLead, error: leadError } = await auth.service
        .from('leads')
        .select(BUSINESS_FIELDS)
        .eq('id', id)
        .maybeSingle()
      if (leadError) throw leadError
      if (!discoveredLead) return NextResponse.json({ error: 'This prospect is no longer available.' }, { status: 404 })
      lead = { ...discoveredLead, lead_id: discoveredLead.id, status: 'discovered', notes: null }
    }

    const [outcomeResult, contactResult] = saved
      ? await Promise.all([
        auth.service.from('lead_outcomes').select('stage, deal_value, next_action, next_action_at, updated_at').eq('lead_id', saved.lead_id).eq('user_id', auth.user.id).maybeSingle(),
        auth.service.from('contact_enrichment').select('contact_name, job_title, email, phone, email_verified, source').eq('lead_id', saved.lead_id).eq('user_id', auth.user.id).maybeSingle(),
      ])
      : [{ data: null, error: null }, { data: null, error: null }]
    if (outcomeResult.error) throw outcomeResult.error
    if (contactResult.error) throw contactResult.error

    // Phase 1 §3.1: for an unsaved dataset prospect, also return the
    // dataset row's published contact person / email / phone so the detail
    // page can show it without inventing a contact. Saved prospects get
    // their named contact from contact_enrichment instead (seeded on save).
    let datasetContact: { contactPerson: string | null; email: string | null; phone: string | null; sourceUrl: string | null } | null = null
    if (!saved && lead) {
      const placeId = typeof lead.place_id === 'string' ? lead.place_id : ''
      if (placeId.startsWith('east-africa:')) {
        const { data: datasetRow, error: datasetError } = await auth.service
          .from('imported_businesses')
          .select('contact_person, email, phone, source_url')
          .eq('dataset_key', placeId.slice('east-africa:'.length))
          .maybeSingle()
        if (datasetError) throw datasetError
        if (datasetRow) {
          datasetContact = {
            contactPerson: typeof datasetRow.contact_person === 'string' ? datasetRow.contact_person.trim() || null : null,
            email: typeof datasetRow.email === 'string' ? datasetRow.email.trim() || null : null,
            phone: typeof datasetRow.phone === 'string' ? datasetRow.phone.trim() || null : null,
            sourceUrl: typeof datasetRow.source_url === 'string' ? datasetRow.source_url.trim() || null : null,
          }
        }
      }
    }

    // The saved record is the source of truth, but the discovered website may
    // differ (an edit, or a newer listing). Surface it so the detail page can
    // show "Also listed as: …" instead of silently replacing the saved value.
    let discoveredWebsite: string | null = null
    if (saved) {
      const { data: discovered, error: discoveredError } = await auth.service.from('leads').select('website').eq('id', saved.lead_id).maybeSingle()
      if (discoveredError) throw discoveredError
      const candidate = typeof discovered?.website === 'string' ? discovered.website.trim() : ''
      const normalize = (value: string) => value.trim().toLowerCase().replace(/\/+$/, '')
      const savedWebsite = typeof saved.website === 'string' ? saved.website : ''
      if (candidate && normalize(candidate) !== normalize(savedWebsite)) discoveredWebsite = candidate
    }

    return NextResponse.json({ prospect: lead, saved: Boolean(saved), outcome: outcomeResult.data, contact: contactResult.data, datasetContact, crmEnabled: workspace?.crm_enabled !== false, discoveredWebsite })
  } catch (error) {
    console.error('[prospects] failed to load prospect', error)
    return NextResponse.json({ error: 'This prospect could not be loaded.' }, { status: 500 })
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!id.trim() || id.length > 256) return NextResponse.json({ error: 'A valid prospect id is required.' }, { status: 400 })
  const body: unknown = await request.json().catch(() => null)
  if (!isRecord(body)) return NextResponse.json({ error: 'Prospect updates are required.' }, { status: 400 })

  const workspaceId = new URL(request.url).searchParams.get('workspaceId')?.trim() ?? ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })
  const auth = await authorizeWorkspace(workspaceId)
  if ('response' in auth) return auth.response

  try {
    const { data: workspace, error: workspaceError } = await auth.service.from('workspaces').select('crm_enabled').eq('id', workspaceId).maybeSingle()
    if (workspaceError) throw workspaceError
    if (workspace?.crm_enabled === false) return NextResponse.json({ error: 'Enable CRM for this workspace before editing CRM records.' }, { status: 403 })

    const saved = await findSavedProspect(auth.service, auth.user.id, id)
    if (!saved) return NextResponse.json({ error: 'Add this prospect to your CRM before editing it.' }, { status: 404 })

    const update: Record<string, unknown> = {}
    if ('company' in body) {
      const company = optionalText(body.company, 200)
      if (!company) return NextResponse.json({ error: 'Company name is required.' }, { status: 400 })
      update.company = company
    }
    for (const [field, limit] of [['industry', 120], ['location', 200], ['phone', 80], ['notes', 5000]] as const) {
      if (field in body) update[field] = optionalText(body[field], limit)
    }
    if ('website' in body) {
      const website = optionalText(body.website, 2048)
      if (website && !validHttpUrl(website)) return NextResponse.json({ error: 'Enter a valid website URL.' }, { status: 400 })
      update.website = website ? validHttpUrl(website) : null
    }
    if ('emails' in body) {
      if (!Array.isArray(body.emails) || body.emails.length > 20 || body.emails.some((email) => typeof email !== 'string' || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))) {
        return NextResponse.json({ error: 'Enter up to 20 valid email addresses.' }, { status: 400 })
      }
      update.emails = [...new Set(body.emails.map((email) => (email as string).trim().toLowerCase()))]
    }
    if ('contact_links' in body) {
      if (!Array.isArray(body.contact_links) || body.contact_links.length > 20 || body.contact_links.some((link) => typeof link !== 'string' || !validHttpUrl(link))) {
        return NextResponse.json({ error: 'Enter valid contact links.' }, { status: 400 })
      }
      update.contact_links = [...new Set(body.contact_links.map((link) => validHttpUrl(link as string)))]
    }
    if (!Object.keys(update).length) return NextResponse.json({ error: 'No editable prospect fields were provided.' }, { status: 400 })

    const { data, error } = await auth.service
      .from('saved_leads')
      .update(update)
      .eq('user_id', auth.user.id)
      .eq('lead_id', saved.lead_id)
      .select(LEAD_FIELDS)
      .single()
    if (error) throw error
    return NextResponse.json({ prospect: data })
  } catch (error) {
    console.error('[prospects] failed to update prospect', error)
    return NextResponse.json({ error: 'Prospect changes could not be saved.' }, { status: 500 })
  }
}
