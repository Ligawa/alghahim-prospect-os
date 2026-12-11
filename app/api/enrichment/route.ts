import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { authorizeWorkspace } from '@/lib/workspace-authorization'
import { buildContactEnrichmentRow, CONTACT_ENRICHMENT_SELECT } from '@/lib/contact-enrichment'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export async function POST(request: Request) {
  try {
    const body: unknown = await request.json().catch(() => null)
    if (!isRecord(body)) return NextResponse.json({ error: 'Contact details are required.' }, { status: 400 })

    const leadId = typeof body.leadId === 'string' ? body.leadId.trim() : ''
    if (!leadId || leadId.length > 120) return NextResponse.json({ error: 'Lead id is required.' }, { status: 400 })
    const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId.trim() : ''
    if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })

    const supabase = await createServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 })
    const auth = await authorizeWorkspace(workspaceId)
    if ('response' in auth) return auth.response
    const { data: workspace, error: workspaceError } = await auth.service.from('workspaces').select('crm_enabled').eq('id', workspaceId).maybeSingle()
    if (workspaceError) throw workspaceError
    if (workspace?.crm_enabled === false) return NextResponse.json({ error: 'Enable CRM for this workspace before adding a contact.' }, { status: 403 })

    let savedLeadResult = await supabase.from('saved_leads').select('lead_id').eq('user_id', user.id).eq('lead_id', leadId).maybeSingle()
    if (savedLeadResult.error) throw savedLeadResult.error
    if (!savedLeadResult.data) {
      savedLeadResult = await supabase.from('saved_leads').select('lead_id').eq('user_id', user.id).eq('place_id', leadId).maybeSingle()
      if (savedLeadResult.error) throw savedLeadResult.error
    }
    if (!savedLeadResult.data?.lead_id) return NextResponse.json({ error: 'Save this prospect to your pipeline before adding a contact.' }, { status: 404 })

    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : null
    if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
      return NextResponse.json({ error: 'Enter a valid email address.' }, { status: 400 })
    }
    const hasConsent = body.consent === true
    if (body.emailVerified === true && (!email || !hasConsent)) {
      return NextResponse.json({ error: 'Verified outreach requires a valid email and recorded consent.' }, { status: 400 })
    }

    const { data: existing, error: existingError } = await supabase
      .from('contact_enrichment')
      .select('email, contact_name, job_title, phone')
      .eq('lead_id', savedLeadResult.data.lead_id)
      .eq('user_id', user.id)
      .maybeSingle()
    if (existingError) throw existingError
    const hasExistingContact = Boolean(existing?.email || existing?.contact_name || existing?.job_title || existing?.phone)
    if (hasExistingContact && email && existing?.email?.toLowerCase() !== email && body.replaceExisting !== true) {
      return NextResponse.json({ error: 'A different contact is already saved. Confirm replacing it before continuing.' }, { status: 409 })
    }

    const row = buildContactEnrichmentRow({
      leadId: savedLeadResult.data.lead_id,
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
    const write = existing
      ? auth.service.from('contact_enrichment').update(row)
        .eq('lead_id', row.lead_id).eq('user_id', row.user_id)
      : auth.service.from('contact_enrichment').insert(row)
    const { data, error } = await write.select(CONTACT_ENRICHMENT_SELECT).single()
    if (error) throw error
    return NextResponse.json({ contact: data })
  } catch (error) {
    const dbError = error as { code?: string; message?: string; details?: string; hint?: string }
    console.error('[v0] contact enrichment failed', {
      code: dbError?.code, message: dbError?.message, details: dbError?.details, hint: dbError?.hint,
    })
    return NextResponse.json({ error: 'Unable to save contact details.' }, { status: 500 })
  }
}
