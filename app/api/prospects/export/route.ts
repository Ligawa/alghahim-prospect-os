import { NextResponse } from 'next/server'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { claimUsage, getUserEntitlements, getWorkspaceBillingState, upgradeRequired } from '@/lib/entitlements'

function csvCell(value: unknown) {
  const text = String(value ?? '')
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

/**
 * Export the user's own saved prospects as CSV, capped per day by plan
 * (security PR-B). Rows exported claim atomically against exportsPerDay;
 * only saved (already revealed) records can ever leave this way.
 */
export async function GET() {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 })
  const service = createServiceClient()
  const { data: membership } = await service.from('workspace_members').select('workspace_id').eq('user_id', user.id).limit(1).maybeSingle()
  if (!membership?.workspace_id) return NextResponse.json({ error: 'Join or create a workspace first.' }, { status: 403 })
  const billing = await getWorkspaceBillingState(service, membership.workspace_id)
  if (billing.suspended) return NextResponse.json({ error: 'Your workspace plan is suspended.' }, { status: 403 })
  const plan = await getUserEntitlements(service, user.id)

  const { data: rows, error } = await service.from('saved_leads')
    .select('company, industry, location, website, phone, emails, status, created_at')
    .eq('user_id', user.id).order('created_at', { ascending: true }).limit(plan.exportsPerDay)
  if (error) return NextResponse.json({ error: 'Export could not be prepared.' }, { status: 503 })
  const exportRows = rows ?? []
  if (!exportRows.length) return NextResponse.json({ error: 'No saved prospects to export yet.' }, { status: 404 })

  const claim = await claimUsage(service, membership.workspace_id, 'dataset_exports', exportRows.length, plan.exportsPerDay, 1)
  if (!claim.allowed) {
    return claim.unavailable
      ? NextResponse.json({ error: 'Export is temporarily unavailable. Please retry shortly.' }, { status: 503 })
      : upgradeRequired(`${plan.label} includes ${plan.exportsPerDay.toLocaleString()} exported prospects per day and you have used them all.`)
  }

  const header = 'company,industry,location,website,phone,emails,status,saved_at'
  const lines = exportRows.map((row) => [
    row.company, row.industry, row.location, row.website, row.phone,
    Array.isArray(row.emails) ? row.emails.join('; ') : '', row.status, row.created_at,
  ].map(csvCell).join(','))
  return new Response([header, ...lines].join('\n'), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="prospect-os-saved-prospects.csv"',
      'X-Export-Rows': String(exportRows.length),
      'X-Export-Limit': String(plan.exportsPerDay),
    },
  })
}
