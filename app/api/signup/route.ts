import { randomUUID } from 'node:crypto'
import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/server'
import { BILLING_CURRENCY, PLANS, ensurePlan, initializeSubscriptionCheckout, isPlanKey, paystackConfigured, toSubunit } from '@/lib/paystack'

function origin(request: Request) {
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host')
  const proto = request.headers.get('x-forwarded-proto') ?? 'https'
  return host ? `${proto}://${host}` : new URL(request.url).origin
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}))
  const email = String(body.email ?? '').trim().toLowerCase()
  const password = String(body.password ?? '')
  const name = String(body.name ?? '').trim()
  const company = String(body.company ?? '').trim()
  const phone = String(body.phone ?? '').trim()
  const planKey = body.plan
  if (!name || !company || !email || password.length < 8 || !phone || !isPlanKey(planKey)) return NextResponse.json({ error: 'Complete all signup fields and choose a plan.' }, { status: 400 })
  if (!paystackConfigured()) return NextResponse.json({ error: 'Payments are not configured yet.' }, { status: 503 })

  const service = createServiceClient()
  const { data: created, error: userError } = await service.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: name, company_name: company, phone }, app_metadata: { approval_status: 'pending', payment_status: 'pending' } })
  if (userError || !created.user) return NextResponse.json({ error: userError?.message ?? 'Could not create account.' }, { status: 400 })
  const { data: workspace, error: workspaceError } = await service.from('workspaces').insert({ created_by: created.user.id, name: company, company_name: company }).select('id').single()
  if (workspaceError || !workspace) return NextResponse.json({ error: workspaceError?.message ?? 'Could not create workspace.' }, { status: 500 })
  const { error: memberError } = await service.from('workspace_members').insert({ workspace_id: workspace.id, user_id: created.user.id, role: 'workspace_admin' })
  if (memberError) return NextResponse.json({ error: memberError.message }, { status: 500 })

  const plan = PLANS[planKey]
  const reference = `signup-${randomUUID()}`
  const amount = toSubunit(plan.monthlyPrice)
  try {
    const paystackPlan = await ensurePlan(plan.key)
    await service.from('billing_transactions').insert({ reference, workspace_id: workspace.id, user_id: created.user.id, plan: plan.key, amount, currency: BILLING_CURRENCY })
    const checkout = await initializeSubscriptionCheckout({ email, planCode: paystackPlan.code, amount, reference, callbackUrl: `${origin(request)}/api/billing/callback`, metadata: { workspace_id: workspace.id, plan: plan.key, user_id: created.user.id, signup: 'true' } })
    return NextResponse.json({ checkoutUrl: checkout.authorization_url })
  } catch (error) {
    await service.auth.admin.deleteUser(created.user.id)
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Could not start payment.' }, { status: 502 })
  }
}
