import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { authorizeWorkspace } from '@/lib/workspace-authorization'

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

    const optionalText = (value: unknown, limit: number) => typeof value === 'string' ? value.trim().slice(0, limit) || null : null
    const verified = body.emailVerified === true && hasConsent
    const { data, error } = await supabase.from('contact_enrichment').upsert({
      lead_id: savedLeadResult.data.lead_id,
      user_id: user.id,
      contact_name: optionalText(body.contactName, 120),
      job_title: optionalText(body.jobTitle, 120),
      email,
      email_verified: verified,
      phone: optionalText(body.phone, 80),
      source: optionalText(body.source, 120) ?? 'manual',
      verified_at: verified ? new Date().toISOString() : null,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'lead_id' }).select('lead_id, contact_name, job_title, email, email_verified, phone, source, verified_at').single()
    if (error) throw error
    return NextResponse.json({ contact: data })
  } catch (error) {
    console.error('[v0] contact enrichment failed', error)
    return NextResponse.json({ error: 'Unable to save contact details.' }, { status: 500 })
  }
}
