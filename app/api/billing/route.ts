import { NextResponse } from 'next/server'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { BILLING_CONFIG, BILLING_CURRENCY, PLANS, isPlanKey, planPriceFor } from '@/lib/billing-plans'
import { paystackConfigured } from '@/lib/paystack'
import {getSubscriptionRow, getWorkspaceEntitlements, getWorkspaceUsage, resolveSubscription, canManageWorkspace } from '@/lib/entitlements'
import { getPayHeroConfig, maskPhone, payHeroConfigured } from '@/lib/payhero'
import { ADMIN_TEST_PAYMENT_AMOUNT, foundingWorkspacesCount } from '@/lib/payhero-billing'
import { isAdminEmail } from '@/lib/admin-identity'

export async function GET(request: Request) {
  const workspaceId = new URL(request.url).searchParams.get('workspaceId')
  if (!workspaceId) return NextResponse.json({ error: 'workspaceId is required.' }, { status: 400 })

  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 })

  const service = createServiceClient()
  const { data: membership } = await service.from('workspace_members').select('role').eq('workspace_id', workspaceId).eq('user_id', user.id).maybeSingle()
  if (!membership) return NextResponse.json({ error: 'You are not a member of this workspace.' }, { status: 403 })

  const payHero = getPayHeroConfig()
  const [subscriptionRow, entitlements, usage] = await Promise.all([
    getSubscriptionRow(service, workspaceId),
    getWorkspaceEntitlements(service, workspaceId),
    getWorkspaceUsage(service, workspaceId, user.id),
  ])
  const resolved = resolveSubscription(subscriptionRow)

  // Transaction history tolerates the pre-migration schema.
  const fullTransactions = await service
    .from('billing_transactions')
    .select('reference, plan, amount, currency, status, created_at, provider, mpesa_receipt, period_end, purpose, discount_percent')
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: false })
    .limit(10)
  const transactions = fullTransactions.error
    ? (await service.from('billing_transactions').select('reference, plan, amount, currency, status, created_at').eq('workspace_id', workspaceId).order('created_at', { ascending: false }).limit(10)).data ?? []
    : fullTransactions.data ?? []

  const { data: subscriptionExtra } = await service
    .from('workspace_subscriptions')
    .select('paystack_subscription_code, billing_phone, founding_offer, founding_payments_made, price_lock_until, trial_started_at, updated_at')
    .eq('workspace_id', workspaceId)
    .maybeSingle()

  const foundingOffer = Boolean(subscriptionExtra?.founding_offer)
  const foundingPaymentsMade = subscriptionExtra?.founding_payments_made ?? 0
  const foundingSlotsLeft = payHero.enabled ? Math.max(0, BILLING_CONFIG.founding.maxWorkspaces - (await foundingWorkspacesCount(service).catch(() => BILLING_CONFIG.founding.maxWorkspaces))) : 0
  const foundingEligible = foundingOffer || foundingSlotsLeft > 0

  const periodEnd = resolved.periodEnd ? new Date(resolved.periodEnd) : null
  const daysUntilRenewal = periodEnd ? Math.ceil((periodEnd.getTime() - Date.now()) / 86_400_000) : null
  const renewalDue = Boolean(periodEnd && daysUntilRenewal !== null && daysUntilRenewal <= Math.max(...BILLING_CONFIG.reminderDays))
  const currentPlanKey = subscriptionRow && isPlanKey(subscriptionRow.plan) ? subscriptionRow.plan : null
  const { count: memberCount } = await service.from('workspace_members').select('user_id', { count: 'exact', head: true }).eq('workspace_id', workspaceId)
  const seats = Math.max(1, memberCount ?? 1)
  const renewalPrice = currentPlanKey ? planPriceFor(currentPlanKey, { founding: foundingOffer, foundingPaymentsMade, seats }) : null

  return NextResponse.json({
    configured: paystackConfigured(),
    payhero: {
      enabled: payHero.enabled,
      configured: payHeroConfigured(),
      testMode: payHero.testMode,
      callbackUrl: `${new URL(request.url).origin}/api/billing/payhero/callback`,
    },
    webhookUrl: process.env.PAYSTACK_WEBHOOK_URL ?? `${new URL(request.url).origin}/api/billing/webhook`,
    webhookFromEnv: Boolean(process.env.PAYSTACK_WEBHOOK_URL),
    currency: BILLING_CURRENCY,
    seats,
    pricingUnit: 'per_seat',
    canManage: canManageWorkspace(membership.role),
    // Server-decided visibility: only the super-admin ever receives this flag.
    adminTestPayment: isAdminEmail(user.email) && payHero.enabled
      ? { available: true, amount: ADMIN_TEST_PAYMENT_AMOUNT, plan: 'starter', days: BILLING_CONFIG.cycleDays }
      : { available: false },
    plans: Object.values(PLANS).map((plan) => ({
      ...plan,
      priceDue: planPriceFor(plan.key, { founding: foundingEligible, foundingPaymentsMade, seats }),
    })),
    billingConfig: {
      pilotDays: BILLING_CONFIG.pilotDays,
      graceDays: BILLING_CONFIG.graceDays,
      reminderDays: BILLING_CONFIG.reminderDays,
      softWarnPercent: BILLING_CONFIG.softWarnPercent,
      founding: { ...BILLING_CONFIG.founding, slotsLeft: foundingSlotsLeft, eligible: foundingEligible },
    },
    pilot: {
      available: payHero.enabled && resolved.state === 'free' && !subscriptionExtra?.trial_started_at,
      days: BILLING_CONFIG.pilotDays,
    },
    subscription: subscriptionRow
      ? {
          plan: subscriptionRow.plan,
          status: subscriptionRow.status,
          state: resolved.state,
          readOnly: resolved.readOnly,
          currentPeriodEnd: resolved.periodEnd,
          graceEndsAt: resolved.graceEndsAt,
          trialEndsAt: resolved.trialEndsAt,
          provider: subscriptionRow.provider ?? null,
          billingPhoneMasked: maskPhone(subscriptionExtra?.billing_phone),
          foundingOffer,
          priceLockUntil: subscriptionExtra?.price_lock_until ?? null,
          manageable: Boolean(subscriptionExtra?.paystack_subscription_code),
          updatedAt: subscriptionExtra?.updated_at ?? null,
        }
      : { plan: 'free', status: 'inactive', state: 'free', readOnly: false, currentPeriodEnd: null, graceEndsAt: null, trialEndsAt: null, provider: null, billingPhoneMasked: null, foundingOffer: false, priceLockUntil: null, manageable: false, updatedAt: null },
    renewal: renewalDue && currentPlanKey
      ? { due: true, daysUntilRenewal, plan: currentPlanKey, amount: renewalPrice?.amount ?? PLANS[currentPlanKey].monthlyPrice, periodEnd: resolved.periodEnd }
      : { due: false, daysUntilRenewal, plan: currentPlanKey, amount: renewalPrice?.amount ?? null, periodEnd: resolved.periodEnd },
    transactions,
    entitlements,
    usage,
  })
}
