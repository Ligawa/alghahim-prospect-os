import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/server'
import { isPlanKey } from '@/lib/billing-plans'
import { recordAuditEvent } from '@/lib/audit'

/**
 * Self-serve signup (Wilson, 11 Dec 2026): pricing CTA -> create account ->
 * land in Settings > Billing to pay by PayHero M-Pesa (or start the free
 * pilot). No contact-form dead end, no legacy Paystack checkout.
 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}))
  const email = String(body.email ?? '').trim().toLowerCase()
  const password = String(body.password ?? '')
  const name = String(body.name ?? '').trim()
  const company = String(body.company ?? '').trim()
  const phone = String(body.phone ?? '').trim()
  const planKey = body.plan
  if (!name || !company || !email || password.length < 8 || !phone || !isPlanKey(planKey)) {
    return NextResponse.json({ error: 'Complete all signup fields and choose a plan.' }, { status: 400 })
  }

  const service = createServiceClient()
  const { data: created, error: userError } = await service.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: name, company_name: company, phone, chosen_plan: planKey },
    app_metadata: { approval_status: 'approved', payment_status: 'pending', chosen_plan: planKey },
  })
  if (userError || !created.user) return NextResponse.json({ error: userError?.message ?? 'Could not create account.' }, { status: 400 })

  const { data: workspace, error: workspaceError } = await service
    .from('workspaces')
    .insert({ created_by: created.user.id, name: company, company_name: company })
    .select('id')
    .single()
  if (workspaceError || !workspace) {
    await service.auth.admin.deleteUser(created.user.id)
    return NextResponse.json({ error: workspaceError?.message ?? 'Could not create workspace.' }, { status: 500 })
  }
  const { error: memberError } = await service.from('workspace_members').insert({ workspace_id: workspace.id, user_id: created.user.id, role: 'workspace_admin' })
  if (memberError) return NextResponse.json({ error: memberError.message }, { status: 500 })

  // Record the chosen plan + billing phone so Settings > Billing and the
  // scheduled due-date prompt know where to send the STK. Access stays
  // free-tier until payment or pilot activation.
  await service.from('workspace_subscriptions').upsert({
    workspace_id: workspace.id,
    plan: planKey,
    status: 'inactive',
    provider: 'payhero',
    billing_phone: phone,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'workspace_id' })

  await recordAuditEvent(service, { actorId: created.user.id, workspaceId: workspace.id, eventType: 'signup_created', metadata: { plan: planKey, company } })
  return NextResponse.json({ ok: true, workspaceId: workspace.id, plan: planKey, redirect: '/?view=Billing' })
}
