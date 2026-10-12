import { NextResponse } from 'next/server'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { BILLING_CURRENCY, PLANS, paystackConfigured } from '@/lib/paystack'
import { getWorkspaceEntitlements, getWorkspaceUsage } from '@/lib/entitlements'

export async function GET(request: Request) {
  const workspaceId = new URL(request.url).searchParams.get('workspaceId')
  if (!workspaceId) return NextResponse.json({ error: 'workspaceId is required.' }, { status: 400 })

  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 })

  const service = createServiceClient()
  const { data: membership } = await service.from('workspace_members').select('role').eq('workspace_id', workspaceId).eq('user_id', user.id).maybeSingle()
  if (!membership) return NextResponse.json({ error: 'You are not a member of this workspace.' }, { status: 403 })

  const [{ data: subscription }, { data: transactions }, entitlements, usage] = await Promise.all([
    service.from('workspace_subscriptions').select('plan, status, current_period_end, paystack_subscription_code, updated_at').eq('workspace_id', workspaceId).maybeSingle(),
    service.from('billing_transactions').select('reference, plan, amount, currency, status, created_at').eq('workspace_id', workspaceId).order('created_at', { ascending: false }).limit(5),
    getWorkspaceEntitlements(service, workspaceId),
    getWorkspaceUsage(service, workspaceId, user.id),
  ])

  return NextResponse.json({
    configured: paystackConfigured(),
    webhookUrl: process.env.PAYSTACK_WEBHOOK_URL ?? `${new URL(request.url).origin}/api/billing/webhook`,
    webhookFromEnv: Boolean(process.env.PAYSTACK_WEBHOOK_URL),
    currency: BILLING_CURRENCY,
    canManage: membership.role === 'workspace_admin',
    plans: Object.values(PLANS),
    subscription: subscription
      ? { plan: subscription.plan, status: subscription.status, currentPeriodEnd: subscription.current_period_end, manageable: Boolean(subscription.paystack_subscription_code), updatedAt: subscription.updated_at }
      : { plan: 'free', status: 'inactive', currentPeriodEnd: null, manageable: false, updatedAt: null },
    transactions: transactions ?? [],
    entitlements,
    usage,
  })
}
