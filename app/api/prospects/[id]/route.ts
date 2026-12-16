import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { isPlaceholderEmail } from '@/lib/email-utils'
import { isUuid } from '@/lib/uuid'
import { authorizeWorkspace } from '@/lib/workspace-authorization'
import { maskPlaceContact } from '@/lib/dataset-metering'
import { datasetByKeyNeon } from '@/lib/dataset-db'
import {withProbabilityFallback, outcomeLeadIdCandidates } from '@/lib/lead-outcomes'

const LEAD_FIELDS = 'id, lead_id, place_id, company, industry, location, website, phone, emails, contact_links, rating, reviews_count, maps_url, status, notes'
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
  // `saved_leads.lead_id` is a uuid column. Search results are addressed by
  // their place id instead (an East Africa dataset row's
  // `east-africa:<dataset_key>`, a Google place id), and comparing one of
  // those against a uuid column throws Postgres error 22P02 — which used to
  // surface as "This prospect could not be loaded." for every unsaved
  // dataset prospect. Only compare against `lead_id` for UUID-shaped ids;
  // `place_id` is text, so it is safe for every id shape.
  if (isUuid(id)) {
    const byLeadId = await supabase.from('saved_leads').select(LEAD_FIELDS).eq('user_id', userId).eq('lead_id', id).maybeSingle()
    if (byLeadId.error) throw byLeadId.error
    if (byLeadId.data) return byLeadId.data
  }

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
      // Unsaved prospects are addressed two ways. A UUID id is a `leads.id`
      // value: keep the original behaviour — the prospect must have been
      // discovered in this workspace, then it is read by `id`. Any other id
      // is a search-result place id (an East Africa dataset row's
      // `east-africa:<dataset_key>`, a Google place id). The search flow
      // persists every result into `leads` keyed by `place_id`, so that is
      // the lookup. The discovery gate is skipped for place ids: the search
      // API already returns these rows to any signed-in user, so the gate
      // adds no protection for them — and comparing a non-UUID id against
      // `prospect_discoveries.lead_id` risks the same 22P02 error that used
      // to break this page.
      if (isUuid(id)) {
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
      } else {
        const { data: discoveredLead, error: leadError } = await auth.service
          .from('leads')
          .select(BUSINESS_FIELDS)
          .eq('place_id', id)
          .maybeSingle()
        if (leadError) throw leadError
        if (!discoveredLead) return NextResponse.json({ error: 'This prospect is no longer available.' }, { status: 404 })
        lead = { ...discoveredLead, lead_id: discoveredLead.id, status: 'discovered', notes: null }
      }
    }

    // `probability` only exists once migration 202612110001 has applied;
    // fall back to the same query without it when it does not, so a saved
    // prospect still opens (its stage default applies instead).
    const [outcomeResult, contactResult] = saved
      ? await Promise.all([
        withProbabilityFallback({
          with: () => auth.service.from('lead_outcomes').select('stage, deal_value, probability, next_action, next_action_at, updated_at').in('lead_id', outcomeLeadIdCandidates(saved.lead_id, saved.id)).eq('user_id', auth.user.id).limit(1).maybeSingle(),
          without: () => auth.service.from('lead_outcomes').select('stage, deal_value, next_action, next_action_at, updated_at').in('lead_id', outcomeLeadIdCandidates(saved.lead_id, saved.id)).eq('user_id', auth.user.id).limit(1).maybeSingle(),
        }),
        auth.service.from('contact_enrichment').select('contact_name, job_title, email, phone, email_verified, source').eq('lead_id', saved.id).eq('user_id', auth.user.id).maybeSingle(),
      ])
      : [{ data: null, error: null }, { data: null, error: null }]
    if (outcomeResult.error) throw outcomeResult.error
    if (contactResult.error) throw contactResult.error

    // Phase 1 §3.1, extended here: return the dataset row's published
    // contact person / email / phone so the detail page can show it without
    // inventing a contact. This applies to saved dataset prospects as well
    // as unsaved ones — a prospect saved before Phase 1 (or whose contact
    // seed failed) has no `contact_enrichment` row, and without this
    // fallback it wrongly shows "No named contact on file" even though the
    // dataset publishes a contact person. The detail page merges this with
    // the stored contact and never lists the same person twice.
    let datasetContact: { contactPerson: string | null; email: string | null; phone: string | null; sourceUrl: string | null } | null = null
    if (lead) {
      const placeId = typeof lead.place_id === 'string' ? lead.place_id : ''
      if (placeId.startsWith('east-africa:')) {
        const neonRow = await datasetByKeyNeon(placeId.slice('east-africa:'.length)).catch(() => undefined)
        let datasetRow: { contact_person: string | null; email: string | null; phone: string | null; source_url: string | null } | null
        if (neonRow !== undefined) {
          datasetRow = neonRow
        } else {
          const { data, error: datasetError } = await auth.service
            .from('imported_businesses')
            .select('contact_person, email, phone, source_url')
            .eq('dataset_key', placeId.slice('east-africa:'.length))
            .maybeSingle()
          if (datasetError) throw datasetError
          datasetRow = data
        }
        if (datasetRow) {
          const datasetEmail = typeof datasetRow.email === 'string' ? datasetRow.email.trim() : ''
          datasetContact = {
            contactPerson: typeof datasetRow.contact_person === 'string' ? datasetRow.contact_person.trim() || null : null,
            // A placeholder address from the dataset is never a real
            // contact point, so it is dropped here — not just in the UI.
            email: datasetEmail && !isPlaceholderEmail(datasetEmail) ? datasetEmail : null,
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

    // PR-B + security leftovers (12 Dec 2026): unsaved prospects stay
    // masked until this workspace reveals (or saves) them. A record the
    // workspace already revealed — from search cards or this page — comes
    // back unmasked with no second charge; the masked response carries
    // has* flags so the detail page can offer the Reveal button honestly
    // instead of showing misleading "no contact" emptiness.
    let alreadyRevealed = false
    if (!saved && lead && typeof lead.place_id === 'string' && lead.place_id) {
      const { data: revealRow, error: revealError } = await auth.service
        .from('dataset_reveals')
        .select('id')
        .eq('workspace_id', workspaceId)
        .eq('place_id', lead.place_id)
        .maybeSingle()
      // Fail closed: a lookup error keeps the record masked.
      if (revealError) console.error('[prospects] reveal lookup failed; keeping contact masked', revealError)
      else alreadyRevealed = Boolean(revealRow)
    }
    const contactVisible = Boolean(saved) || alreadyRevealed
    const leadEmails = lead && Array.isArray(lead.emails) ? lead.emails : []
    const hasPhone = Boolean((lead && typeof lead.phone === 'string' && lead.phone.trim()) || datasetContact?.phone)
    const hasEmail = leadEmails.some((email) => typeof email === 'string' && email.trim() && !isPlaceholderEmail(email)) || Boolean(datasetContact?.email)
    const hasContactPerson = Boolean(datasetContact?.contactPerson)
    const visibleLead = !lead ? lead : contactVisible
      ? { ...lead, contactMasked: false, hasPhone, hasEmail, hasContactPerson }
      : { ...maskPlaceContact({ ...(lead as Record<string, unknown>), contactPerson: datasetContact?.contactPerson ?? null } as never), hasPhone, hasEmail, hasContactPerson }
    const visibleDatasetContact = contactVisible ? datasetContact : datasetContact ? { contactPerson: null, email: null, phone: null, sourceUrl: datasetContact.sourceUrl } : null
    return NextResponse.json({ prospect: visibleLead, saved: Boolean(saved), outcome: outcomeResult.data, contact: contactResult.data, datasetContact: visibleDatasetContact, crmEnabled: workspace?.crm_enabled !== false, discoveredWebsite, contactMasked: Boolean(lead) && !contactVisible, hasPhone, hasEmail, hasContactPerson })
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
  const auth = await authorizeWorkspace(workspaceId, { write: true })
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
