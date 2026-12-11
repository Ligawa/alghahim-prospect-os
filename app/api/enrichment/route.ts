import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { authorizeWorkspace } from '@/lib/workspace-authorization'
import { buildContactEnrichmentRow, CONTACT_ENRICHMENT_SELECT, resolveSavedLeadRowId } from '@/lib/contact-enrichment'
import { activityWarning, recordActivityEvent, type ActivityRecordResult } from '@/lib/activity-events'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export async function POST(request: Request) {
  let stage = 'parse'
  try {
    const body: unknown = await request.json().catch(() => null)
    if (!isRecord(body)) return NextResponse.json({ error: 'Contact details are required.' }, { status: 400 })

    const leadId = typeof body.leadId === 'string' ? body.leadId.trim() : ''
    if (!leadId || leadId.length > 120) return NextResponse.json({ error: 'Lead id is required.' }, { status: 400 })
    const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId.trim() : ''
    if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })

    stage = 'auth'
    const supabase = await createServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 })
    const auth = await authorizeWorkspace(workspaceId, { write: true })
    if ('response' in auth) return auth.response
    const { data: workspace, error: workspaceError } = await auth.service.from('workspaces').select('crm_enabled').eq('id', workspaceId).maybeSingle()
    if (workspaceError) throw workspaceError
    if (workspace?.crm_enabled === false) return NextResponse.json({ error: 'Enable CRM for this workspace before adding a contact.' }, { status: 403 })

    // Lookups run on the service client too: the user-client reads were
    // the remaining throw points after PR #38 (RLS / uuid cast on
    // lead_id for place-id prospects / maybeSingle multi-row errors).
    // Workspace authorisation + user_id scoping are the access control.
    stage = 'saved-lead lookup'
    // The form sends leads.id (or a place id). contact_enrichment.lead_id
    // is an FK to saved_leads.id, so resolve the saved row id here and
    // use it for both the existing-contact lookup and the write.
    const savedLeadRowId = await resolveSavedLeadRowId(auth.service, user.id, leadId)
    if (!savedLeadRowId) return NextResponse.json({ error: 'Save this prospect to your pipeline before adding a contact.' }, { status: 404 })

    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : null
    if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
      return NextResponse.json({ error: 'Enter a valid email address.' }, { status: 400 })
    }
    const hasConsent = body.consent === true
    if (body.emailVerified === true && (!email || !hasConsent)) {
      return NextResponse.json({ error: 'Verified outreach requires a valid email and recorded consent.' }, { status: 400 })
    }

    stage = 'existing-contact lookup'
    const { data: existingRows, error: existingError } = await auth.service
      .from('contact_enrichment')
      .select('email, contact_name, job_title, phone')
      .eq('lead_id', savedLeadRowId)
      .eq('user_id', user.id)
      .limit(1)
    if (existingError) throw existingError
    const existing = existingRows?.[0] ?? null
    const hasExistingContact = Boolean(existing?.email || existing?.contact_name || existing?.job_title || existing?.phone)
    if (hasExistingContact && email && existing?.email?.toLowerCase() !== email && body.replaceExisting !== true) {
      return NextResponse.json({ error: 'A different contact is already saved. Confirm replacing it before continuing.' }, { status: 409 })
    }

    const row = buildContactEnrichmentRow({
      savedLeadId: savedLeadRowId,
      userId: user.id,
      contactName: body.contactName,
      jobTitle: body.jobTitle,
      email,
      emailVerified: body.emailVerified === true,
      consent: hasConsent,
      phone: body.phone,
      source: body.source,
    }, new Date().toISOString())
    // Write through the service client: workspace authorisation and the
    // saved-lead ownership check above are the access control, and
    // user-client writes to contact_enrichment fail live (RLS) — see
    // lib/contact-enrichment.ts. Insert-or-update by explicit lookup
    // rather than an unproven upsert conflict target.
    stage = 'contact write'
    const write = existing
      ? auth.service.from('contact_enrichment').update(row)
        .eq('lead_id', row.lead_id).eq('user_id', row.user_id)
      : auth.service.from('contact_enrichment').insert(row)
    const { data, error } = await write.select(CONTACT_ENRICHMENT_SELECT).single()
    if (error) throw error
    // Timeline event so the dashboard activity chart counts contact
    // saves (it read activity_events, which this route never wrote).
    // activity_events.lead_id is leads.id, so resolve it from the
    // saved row — contact_enrichment.lead_id (saved_leads.id) would
    // key the event to the wrong record. Best-effort: never fail a
    // contact save that already succeeded.
    let activity: ActivityRecordResult | undefined
    try {
      const { data: savedLead } = await auth.service
        .from('saved_leads')
        .select('lead_id, company')
        .eq('id', savedLeadRowId)
        .eq('user_id', user.id)
        .maybeSingle()
      if (savedLead?.lead_id) {
        const contactName = typeof data.contact_name === 'string' ? data.contact_name.trim() : ''
        activity = await recordActivityEvent(auth.service, {
          leadId: savedLead.lead_id,
          savedLeadRowId,
          workspaceId,
          eventType: existing ? 'contact_updated' : 'contact_saved',
          summary: `${existing ? 'Updated' : 'Saved'} contact${contactName ? ` ${contactName}` : ''}${savedLead.company ? ` for ${savedLead.company}` : ''}.`,
          actorId: user.id,
          details: { source: row.source },
        })
      }
    } catch (reason) {
      console.error('[v0] contact activity recording failed', reason)
    }
    return NextResponse.json({ contact: data, activityWarning: activity ? activityWarning(activity) : undefined })
  } catch (error) {
    const dbError = error as { code?: string; message?: string; details?: string; hint?: string }
    console.error('[v0] contact enrichment failed', {
      stage, code: dbError?.code, message: dbError?.message, details: dbError?.details, hint: dbError?.hint,
    })
    // Surface the DB error code/message so a live failure names itself
    // instead of hiding behind a generic message (11 Dec 2026).
    const suffix = dbError?.code || dbError?.message ? ` (${[dbError.code, dbError.message].filter(Boolean).join(': ')})` : ''
    return NextResponse.json({ error: `Unable to save contact details at ${stage}.${suffix}` }, { status: 500 })
  }
}
