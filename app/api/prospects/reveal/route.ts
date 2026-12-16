import { NextRequest, NextResponse } from 'next/server'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { getWorkspaceEntitlements, getWorkspaceBillingState, upgradeRequired } from '@/lib/entitlements'
import { claimDatasetReveal } from '@/lib/dataset-metering'
import { isPlaceholderEmail } from '@/lib/email-utils'
import { datasetByKeyNeon } from '@/lib/dataset-db'

/**
 * Reveal one record's contact details (security PR-B). Counts once per
 * distinct record per workspace against the plan daily reveal cap,
 * atomically and fail-closed. Already-saved prospects are free.
 */
export async function POST(request: NextRequest) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 })
  const body = await request.json().catch(() => ({}))
  const leadId = typeof body.leadId === 'string' ? body.leadId.trim() : ''
  if (!leadId || leadId.length > 256) return NextResponse.json({ error: 'A valid prospect is required.' }, { status: 400 })

  const service = createServiceClient()
  // The reveal is metered per workspace, so charge the workspace the user
  // is actually in (security leftovers, 12 Dec 2026). Callers that know it
  // (prospect detail, search cards) send workspaceId and membership is
  // verified; older callers without one fall back to the first membership.
  const requestedWorkspaceId = typeof body.workspaceId === 'string' ? body.workspaceId.trim() : ''
  let membershipQuery = service.from('workspace_members').select('workspace_id').eq('user_id', user.id)
  if (requestedWorkspaceId) membershipQuery = membershipQuery.eq('workspace_id', requestedWorkspaceId)
  const { data: membership } = await membershipQuery.limit(1).maybeSingle()
  if (!membership?.workspace_id) {
    return NextResponse.json(
      { error: requestedWorkspaceId ? 'You do not have access to this workspace.' : 'Join or create a workspace first.' },
      { status: 403 },
    )
  }
  const billing = await getWorkspaceBillingState(service, membership.workspace_id)
  if (billing.suspended) return NextResponse.json({ error: 'Your workspace plan is suspended. Renew billing to reveal contacts.' }, { status: 403 })

  const columns = 'id, place_id, company, phone, emails, contact_links'
  let leadQuery = await service.from('leads').select(columns).eq('place_id', leadId).maybeSingle()
  if (!leadQuery.data) leadQuery = await service.from('leads').select(columns).eq('id', leadId).maybeSingle()
  const lead = leadQuery.data
  if (!lead?.place_id) return NextResponse.json({ error: 'This prospect is no longer available. Search again.' }, { status: 404 })

  const { data: saved } = await service.from('saved_leads').select('id').eq('user_id', user.id).eq('place_id', lead.place_id).maybeSingle()
  const plan = await getWorkspaceEntitlements(service, membership.workspace_id)
  if (!saved) {
    const reveal = await claimDatasetReveal(service, membership.workspace_id, user.id, lead.place_id, plan)
    if (!reveal.ok) {
      return reveal.reason === 'unavailable'
        ? NextResponse.json({ error: 'Contact reveal is temporarily unavailable. Please retry shortly.' }, { status: 503 })
        : upgradeRequired(`${plan.label} includes ${plan.revealsPerDay.toLocaleString()} contact reveals per day and you have used them all.`)
    }
  }

  let contactPerson: string | null = null
  if (lead.place_id.startsWith('east-africa:')) {
    const key = lead.place_id.slice('east-africa:'.length)
    const neonRow = await datasetByKeyNeon(key).catch(() => undefined)
    const row = neonRow !== undefined ? neonRow : (await service.from('imported_businesses')
      .select('contact_person').eq('dataset_key', key).maybeSingle()).data
    contactPerson = typeof row?.contact_person === 'string' ? row.contact_person.trim() || null : null
  }
  const emails = (Array.isArray(lead.emails) ? lead.emails : []).filter((e: string) => e && !isPlaceholderEmail(e))
  return NextResponse.json({
    contact: { phone: lead.phone ?? '', emails, contactLinks: lead.contact_links ?? [], contactPerson },
    revealsPerDay: plan.revealsPerDay,
  })
}
