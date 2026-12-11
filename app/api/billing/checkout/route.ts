import { randomUUID } from 'node:crypto'
import { NextResponse } from 'next/server'
import { canManageWorkspace } from '@/lib/entitlements'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { BILLING_CURRENCY, PLANS, PaystackError, ensurePlan, initializeSubscriptionCheckout, isPlanKey, paystackConfigured, toSubunit } from '@/lib/paystack'
import { recordAuditEvent } from '@/lib/audit'

function requestOrigin(request: Request) {
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host')
  const proto = request.headers.get('x-forwarded-proto') ?? 'https'
  return host ? `${proto}://${host}` : new URL(request.url).origin
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}))
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId : ''
  const planKey: unknown = body.plan
  if (!workspaceId || !isPlanKey(planKey)) return NextResponse.json({ error: 'Choose a valid plan.' }, { status: 400 })
  if (!paystackConfigured()) return NextResponse.json({ error: 'Paystack is not configured yet. Add PAYSTACK_SECRET_KEY.' }, { status: 400 })

  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user?.email) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 })

  const service = createServiceClient()
  const { data: membership } = await service.from('workspace_members').select('role').eq('workspace_id', workspaceId).eq('user_id', user.id).maybeSingle()
  if (!canManageWorkspace(membership?.role)) return NextResponse.json({ error: 'Only the Workspace Owner/Admin can change the plan.' }, { status: 403 })

  const { data: current } = await service.from('workspace_subscriptions').select('plan, status').eq('workspace_id', workspaceId).maybeSingle()
  const plan = PLANS[planKey]
  if (current && current.plan === planKey && current.status === 'active') return NextResponse.json({ error: `This workspace is already on the ${plan.name} plan.` }, { status: 409 })

  const amount = toSubunit(plan.monthlyPrice)
  const reference = `pos-${randomUUID()}`

  try {
    const paystackPlan = await ensurePlan(plan.key)
    await service.from('billing_transactions').insert({ reference, workspace_id: workspaceId, user_id: user.id, plan: plan.key, amount, currency: BILLING_CURRENCY })
    const checkout = await initializeSubscriptionCheckout({
      email: user.email,
      planCode: paystackPlan.code,
      amount,
      reference,
      callbackUrl: `${requestOrigin(request)}/api/billing/callback`,
      metadata: { workspace_id: workspaceId, plan: plan.key, user_id: user.id },
    })
    await recordAuditEvent(service, { workspaceId, actorId: user.id, eventType: 'billing_checkout_started', metadata: { plan: plan.key, reference } })
    return NextResponse.json({ url: checkout.authorization_url, reference })
  } catch (error) {
    await service.from('billing_transactions').update({ status: 'init_failed', updated_at: new Date().toISOString() }).eq('reference', reference)
    const message = error instanceof Error ? error.message : 'Could not start checkout.'
    return NextResponse.json({ error: message }, { status: error instanceof PaystackError && error.status < 500 ? 400 : 502 })
  }
}
