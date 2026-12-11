import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/server'
import { isPlanKey } from '@/lib/billing-plans'
import { recordAuditEvent } from '@/lib/audit'
import { validatePromoCode, type PromoCodeRow } from '@/lib/promo-codes'

/**
 * Self-serve signup (Wilson, 11 Dec 2026): pricing CTA -> create account ->
 * land in the guided Getting started flow (plan/pilot is step 2). No contact-form dead end, no legacy Paystack checkout.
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
  let promo: PromoCodeRow | null = null
  if (body.promoCode) {
    const validated = await validatePromoCode(service, body.promoCode)
    if ('error' in validated) return NextResponse.json({ error: validated.error }, { status: 400 })
    promo = validated.row
  }
  const { data: created, error: userError } = await service.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: name, company_name: company, phone, chosen_plan: planKey },
    app_metadata: { approval_status: 'approved', payment_status: 'pending', chosen_plan: planKey },
  })
  if (userError || !created.user) {
    const duplicate = /already|exists|registered/i.test(userError?.message ?? '')
    return NextResponse.json({ error: duplicate ? 'An account with this email already exists. Sign in instead, or reset your password.' : (userError?.message ?? 'Could not create account.') }, { status: 400 })
  }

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
  if (memberError) {
    // Roll back so a retry with the same email is not blocked as a
    // duplicate by a half-created account.
    await service.from('workspaces').delete().eq('id', workspace.id)
    await service.auth.admin.deleteUser(created.user.id)
    return NextResponse.json({ error: memberError.message }, { status: 500 })
  }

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

  if (promo) {
    await service.from('promo_redemptions').insert({ promo_code_id: promo.id, code: promo.code, workspace_id: workspace.id, user_id: created.user.id, discount_percent: promo.discount_percent })
    await service.from('promo_codes').update({ uses_count: promo.uses_count + 1, updated_at: new Date().toISOString() }).eq('id', promo.id)
  }
  await recordAuditEvent(service, { actorId: created.user.id, workspaceId: workspace.id, eventType: 'signup_created', metadata: { plan: planKey, company, promoCode: promo?.code ?? null } })
  return NextResponse.json({ ok: true, workspaceId: workspace.id, plan: planKey, redirect: '/?view=Onboarding' })
}
