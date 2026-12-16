import { randomUUID } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { BILLING_CONFIG, BILLING_CURRENCY, PLANS, addDays, addMonths, fromSubunit, isPlanKey, planPriceFor, toSubunit, type BillingPeriod, type PlanKey } from '@/lib/billing-plans'
import { getSubscriptionRow, resolveSubscription } from '@/lib/entitlements'
import {
  PayHeroError, buildCallbackUrl, getPayHeroConfig, getTransactionStatus, initiateStkPush, maskPhone,
  parsePayHeroCallback, payHeroFeeForAmount, sameKenyanPhone, toPayHeroPhone, type PayHeroCallback,
} from '@/lib/payhero'
import { sendResendEmail } from '@/lib/resend'
import { receiptEmailHtml, receiptEmailText, receiptFileName, receiptPdf, type ReceiptData } from '@/lib/receipt'
import { recordAdminAuditLog, recordAuditEvent } from '@/lib/audit'
import { ADMIN_EMAIL, isAdminEmail } from '@/lib/admin-identity'
import { applyPromo, claimPromoCode, releasePromoClaim, validatePromoCode, type PromoCodeRow } from '@/lib/promo-codes'
import { claimProviderUsage } from '@/lib/provider-quotas'

export const ADMIN_TEST_PAYMENT_AMOUNT = 1
export const ADMIN_TEST_PAYMENT_PURPOSE = 'admin_test_payment'

type Service = SupabaseClient
type Env = Record<string, string | undefined>

export type PaymentIntent = {
  reference: string
  workspace_id: string
  user_id: string | null
  plan: string
  amount: number
  currency: string
  status: string
  provider?: string | null
  provider_reference?: string | null
  checkout_request_id?: string | null
  phone_number?: string | null
  purpose?: string | null
  period_start?: string | null
  period_end?: string | null
  base_amount?: number | null
  discount_percent?: number | null
  founding_offer?: boolean | null
  seats?: number | null
  mpesa_receipt?: string | null
  created_at?: string | null
  expires_at?: string | null
}


async function getAuthUser(service: Service, userId: string) {
  try {
    const result = await service.auth?.admin?.getUserById(userId)
    return result?.data?.user ?? null
  } catch {
    return null
  }
}

export function payHeroBillingEnabled(env: Env = process.env) {
  return getPayHeroConfig(env).enabled
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] as string)
}

export function formatKes(amount: number) {
  return `KES ${amount.toLocaleString('en-KE')}`
}

/** Workspaces already on the founding offer (paid at least once with it). */
export async function foundingWorkspacesCount(service: Service) {
  const { data, error } = await service
    .from('billing_transactions')
    .select('workspace_id')
    .eq('provider', 'payhero')
    .eq('founding_offer', true)
    .eq('status', 'success')
  if (error) return BILLING_CONFIG.founding.maxWorkspaces // fail closed: no new founding slots on error
  return new Set((data ?? []).map((row: { workspace_id: string }) => row.workspace_id)).size
}

async function foundingEligible(service: Service, workspaceId: string) {
  const { data: existing } = await service
    .from('workspace_subscriptions')
    .select('founding_offer')
    .eq('workspace_id', workspaceId)
    .maybeSingle()
  if (existing?.founding_offer) return true
  return (await foundingWorkspacesCount(service)) < BILLING_CONFIG.founding.maxWorkspaces
}

export type CheckoutInput = {
  workspaceId: string
  userId: string
  userEmail: string | null
  customerName?: string | null
  plan: PlanKey
  phoneNumber: string
  origin: string
  period?: BillingPeriod
  /** Super-admin-only KES 1 live checkout test; forces Starter, 1 seat. */
  testPayment?: boolean
  /**
   * Explicit duration for the KES 1 admin test only. Kept separate from
   * `period` so a normal annual checkout can never be priced at KES 1,
   * and a test checkout can never silently become a real annual charge.
   * Defaults to monthly; 'annual' proves 365-day activation.
   */
  testPaymentPeriod?: BillingPeriod
  promoCode?: string | null
}

export type CheckoutResult = {
  reference: string
  status: string
  amount: number
  baseAmount: number
  discountPercent: number
  foundingOffer: boolean
  maskedPhone: string | null
  periodStart: string
  periodEnd: string
  purpose: string
  scheduled?: boolean
  testPayment?: boolean
  seats?: number
  perSeatAmount?: number
}

/**
 * Create a payment intent and send the M-Pesa STK prompt. The subscription
 * is NOT touched here; activation happens only after PayHero confirms the
 * payment through the status API (callback or polling/reconciliation).
 */
export async function startPayHeroCheckout(
  service: Service,
  input: CheckoutInput,
  options: { env?: Env; fetchImpl?: typeof fetch; now?: Date } = {},
): Promise<CheckoutResult> {
  const env = options.env ?? process.env
  const config = getPayHeroConfig(env)
  if (!config.enabled) throw new PayHeroError('M-Pesa billing is not switched on yet.', 403)
  const testPayment = Boolean(input.testPayment)
  if (testPayment && !isAdminEmail(input.userEmail)) {
    throw new PayHeroError('The KES 1 test payment is restricted to the super-admin account.', 403)
  }
  const plan: PlanKey = testPayment ? 'starter' : input.plan
  const phone = toPayHeroPhone(input.phoneNumber)
  if (!phone) throw new PayHeroError('Enter a valid Kenyan M-Pesa number, for example 0712 345 678.', 400)
  const now = options.now ?? new Date()

  // Security PR-D: atomic daily STK-prompt cap per workspace, so a
  // fake workspace cannot prompt-spam arbitrary phones.
  const stkClaim = await claimProviderUsage(service, input.workspaceId, 'payhero_stk')
  if (!stkClaim.allowed) throw new PayHeroError('Too many M-Pesa payment prompts today. Please try again tomorrow.', 429)

  // Abuse guard: PayHero blocks a phone after repeated failed prompts, so
  // refuse to stack a second live prompt for the same workspace.
  const { data: liveIntents } = await service
    .from('billing_transactions')
    .select('reference, created_at, expires_at')
    .eq('workspace_id', input.workspaceId)
    .eq('provider', 'payhero')
    .eq('status', 'pending')
    .order('created_at', { ascending: false })
    .limit(5)
  const live = (liveIntents ?? []).find((intent: { expires_at?: string | null; created_at?: string | null }) => {
    const expiry = intent.expires_at ? new Date(intent.expires_at) : intent.created_at ? new Date(new Date(intent.created_at).getTime() + BILLING_CONFIG.intentExpiryMinutes * 60_000) : null
    return expiry !== null && expiry > now
  })
  if (live) throw new PayHeroError('A payment prompt is already waiting on your phone. Approve it, or wait a few minutes before trying again.', 409)

  const subscription = await getSubscriptionRow(service, input.workspaceId)
  const resolved = resolveSubscription(subscription, now)
  const period: BillingPeriod = testPayment ? (input.testPaymentPeriod === 'annual' ? 'annual' : 'monthly') : input.period === 'annual' ? 'annual' : 'monthly'
  const PLAN_RANK: PlanKey[] = ['starter', 'growth', 'professional']
  const isDowngrade = !testPayment && Boolean(subscription && isPlanKey(subscription.plan) && PLAN_RANK.indexOf(plan) < PLAN_RANK.indexOf(subscription.plan as PlanKey) && resolved.state === 'active' && subscription.current_period_end && new Date(subscription.current_period_end) > now)
  if (isDowngrade && subscription?.current_period_end) {
    // Downgrades take effect at period end; no charge now, current plan
    // and limits continue until then. Reconcile applies pending_plan.
    await service.from('workspace_subscriptions').update({ pending_plan: plan, pending_plan_at: subscription.current_period_end, updated_at: now.toISOString() }).eq('workspace_id', input.workspaceId)
    await recordAuditEvent(service, { workspaceId: input.workspaceId, actorId: input.userId, eventType: 'billing_downgrade_scheduled', metadata: { from: subscription.plan, to: plan, effectiveAt: subscription.current_period_end } })
    return { reference: '', status: 'scheduled', amount: 0, baseAmount: 0, discountPercent: 0, foundingOffer: false, maskedPhone: maskPhone(phone), periodStart: subscription.current_period_end, periodEnd: subscription.current_period_end, purpose: 'downgrade', scheduled: true }
  }
  const currentPeriodEnd = subscription?.current_period_end ? new Date(subscription.current_period_end) : null
  const isRenewal = !testPayment && Boolean(subscription && subscription.plan === plan && currentPeriodEnd && currentPeriodEnd > now && resolved.state === 'active')
  const periodStart = isRenewal && currentPeriodEnd ? currentPeriodEnd : now
  const periodEnd = addDays(periodStart, period === 'annual' ? BILLING_CONFIG.annualDays : BILLING_CONFIG.cycleDays)
  const purpose = testPayment ? ADMIN_TEST_PAYMENT_PURPOSE : isRenewal ? 'renewal' : resolved.state === 'read_only' || resolved.state === 'grace' ? 'reactivation' : subscription && subscription.plan !== plan && resolved.tier !== 'free' ? 'upgrade' : 'subscription'

  // Per-seat pricing (Wilson, 12 Dec 2026): charge for every current
  // team member. Counted server-side; the client cannot choose seats.
  const { count: memberCount } = await service.from('workspace_members').select('user_id', { count: 'exact', head: true }).eq('workspace_id', input.workspaceId)
  const seats = testPayment ? 1 : Math.max(1, memberCount ?? 1)
  if (!testPayment && seats > PLANS[plan].limits.seats) {
    throw new PayHeroError(`Your workspace has ${seats} team members, more than the ${PLANS[plan].name} plan allows (${PLANS[plan].limits.seats}). Choose a higher plan or remove members before paying.`, 400)
  }
  const founding = testPayment ? false : await foundingEligible(service, input.workspaceId)
  const foundingPaymentsMade = founding
    ? (await service.from('billing_transactions').select('id', { count: 'exact', head: true }).eq('workspace_id', input.workspaceId).eq('provider', 'payhero').eq('founding_offer', true).eq('status', 'success')).count ?? 0
    : 0
  const testBaseAmount = period === 'annual' ? planPriceFor('starter', { period: 'annual', seats: 1 }).baseAmount : PLANS.starter.monthlyPrice
  const basePrice = testPayment
    ? { amount: ADMIN_TEST_PAYMENT_AMOUNT, baseAmount: testBaseAmount, discountPercent: 0, seats: 1, perSeatAmount: testBaseAmount }
    : planPriceFor(plan, { founding, foundingPaymentsMade, period, seats })
  let promo: PromoCodeRow | null = null
  if (!testPayment && input.promoCode) {
    const validated = await validatePromoCode(service, input.promoCode)
    if ('error' in validated) throw new PayHeroError(validated.error, 400)
    promo = validated.row
  }
  // No stacking (PR-D): founding and promo never compound; the larger
  // single discount wins.
  const price = promo && promo.discount_percent > basePrice.discountPercent
    ? { amount: applyPromo(basePrice.baseAmount, promo.discount_percent), baseAmount: basePrice.baseAmount, discountPercent: promo.discount_percent, seats, perSeatAmount: Math.round(applyPromo(basePrice.baseAmount, promo.discount_percent) / seats) }
    : basePrice

  const reference = `pos-ph-${randomUUID()}`
  const expiresAt = new Date(now.getTime() + BILLING_CONFIG.intentExpiryMinutes * 60_000)
  const { error: insertError } = await service.from('billing_transactions').insert({
    reference,
    workspace_id: input.workspaceId,
    user_id: input.userId,
    plan,
    amount: toSubunit(price.amount),
    currency: BILLING_CURRENCY,
    status: 'pending',
    provider: 'payhero',
    phone_number: phone,
    purpose,
    period_start: periodStart.toISOString(),
    period_end: periodEnd.toISOString(),
    base_amount: toSubunit(price.baseAmount),
    discount_percent: price.discountPercent,
    founding_offer: founding && basePrice.discountPercent > 0 && price.discountPercent === basePrice.discountPercent,
    seats,
    ...(promo ? { promo_code: promo.code, promo_discount_percent: promo.discount_percent } : {}),
    expires_at: expiresAt.toISOString(),
  })
  if (insertError) throw new PayHeroError('Could not start checkout. The billing migration may not be applied yet.', 500)
  let promoRedemptionId = ''
  if (promo) {
    const claimed = await claimPromoCode(service, promo.code, input.workspaceId, input.userId, reference)
    if ('error' in claimed) {
      await service.from('billing_transactions').update({ status: 'init_failed', failure_reason: claimed.error, updated_at: now.toISOString() }).eq('reference', reference)
      throw new PayHeroError(claimed.error, 400)
    }
    promoRedemptionId = claimed.redemptionId
  }

  try {
    const stk = await initiateStkPush(
      { amount: price.amount, phoneNumber: phone, externalReference: reference, customerName: input.customerName, callbackUrl: buildCallbackUrl(input.origin, env) },
      { env, fetchImpl: options.fetchImpl },
    )
    await service.from('billing_transactions').update({ provider_reference: stk.reference, checkout_request_id: stk.checkoutRequestId, updated_at: now.toISOString() }).eq('reference', reference)
    await recordAuditEvent(service, { workspaceId: input.workspaceId, actorId: input.userId, eventType: 'billing_checkout_started', metadata: { provider: 'payhero', plan, reference, amount: price.amount, purpose, testPayment } })
    if (testPayment) {
      await recordAdminAuditLog(service, {
        actorEmail: input.userEmail ?? ADMIN_EMAIL,
        workspaceId: input.workspaceId,
        action: 'admin_test_payment_started',
        detail: `KES ${ADMIN_TEST_PAYMENT_AMOUNT} PayHero ${period} test prompt sent; Starter activates for ${period === 'annual' ? BILLING_CONFIG.annualDays : BILLING_CONFIG.cycleDays} days on verified payment.`,
        metadata: { reference, providerReference: stk.reference, amount: price.amount, currency: BILLING_CURRENCY, plan, purpose, period, testPaymentPeriod: period, maskedPhone: maskPhone(phone), periodStart: periodStart.toISOString(), periodEnd: periodEnd.toISOString() },
      })
    }
    return {
      reference, status: 'pending', amount: price.amount, baseAmount: price.baseAmount,
      discountPercent: price.discountPercent, foundingOffer: founding && basePrice.discountPercent > 0 && price.discountPercent === basePrice.discountPercent,
      maskedPhone: maskPhone(phone), periodStart: periodStart.toISOString(), periodEnd: periodEnd.toISOString(), purpose, testPayment, seats, perSeatAmount: price.perSeatAmount,
    }
  } catch (error) {
    await releasePromoClaim(service, promoRedemptionId)
    await service.from('billing_transactions').update({ status: 'init_failed', failure_reason: error instanceof Error ? error.message : 'STK push failed', updated_at: now.toISOString() }).eq('reference', reference)
    if (testPayment) {
      await recordAdminAuditLog(service, {
        actorEmail: input.userEmail ?? ADMIN_EMAIL,
        workspaceId: input.workspaceId,
        action: 'admin_test_payment_prompt_failed',
        detail: error instanceof Error ? error.message : 'STK push failed',
        metadata: { reference, amount: price.amount, currency: BILLING_CURRENCY, plan, purpose, maskedPhone: maskPhone(phone) },
      })
    }
    throw error
  }
}

export type VerifyResult =
  | { ok: true; status: 'success'; duplicate?: boolean; workspaceId: string; plan: PlanKey; periodEnd: string }
  | { ok: false; status: 'pending' | 'failed' | 'expired' | 'unknown' | 'mismatch'; reason: string }

/**
 * Email the beautiful receipt (PDF attached) to the client after a
 * verified payment. Recipient: payer, falling back to the workspace
 * owner/admin. Failure never breaks activation — it is logged and
 * recorded in the admin audit log so it surfaces in the console.
 */
async function sendReceiptEmail(service: Service, intent: PaymentIntent, mpesaReceipt: string | null, periodEnd: string) {
  try {
    let email: string | null = null
    if (intent.user_id) email = (await getAuthUser(service, intent.user_id))?.email ?? null
    if (!email) {
      const { data: owner } = await service.from('workspace_members').select('user_id').eq('workspace_id', intent.workspace_id).eq('role', 'workspace_admin').limit(1).maybeSingle()
      if (owner?.user_id) email = (await getAuthUser(service, owner.user_id))?.email ?? null
    }
    if (!email) throw new Error('No recipient email for receipt (payer and workspace owner missing).')
    const { data: workspace } = await service.from('workspaces').select('name').eq('id', intent.workspace_id).maybeSingle()
    const plan = isPlanKey(intent.plan) ? PLANS[intent.plan] : null
    const dateText = (value: string) => new Date(value).toLocaleDateString('en-KE', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Nairobi' })
    const data: ReceiptData = {
      workspaceName: workspace?.name ?? 'Prospect OS workspace',
      planName: plan?.name ?? intent.plan,
      seats: intent.seats ?? null,
      amountKes: fromSubunit(intent.amount),
      baseAmountKes: intent.base_amount ? fromSubunit(intent.base_amount) : null,
      discountPercent: intent.discount_percent ?? null,
      foundingOffer: Boolean(intent.founding_offer),
      adminTest: intent.purpose === ADMIN_TEST_PAYMENT_PURPOSE,
      mpesaReceipt,
      phoneMasked: maskPhone(intent.phone_number),
      reference: intent.reference,
      paidOn: dateText(new Date().toISOString()),
      paidUntil: dateText(periodEnd),
      providerLabel: 'M-Pesa via PayHero',
    }
    const result = await sendResendEmail(
      {
        from: process.env.BILLING_EMAIL_FROM || 'Alghahim Africa Ltd <info@alghahim.co.ke>',
        to: [email],
        subject: `Prospect OS receipt — ${data.planName} plan (${formatKes(data.amountKes)})`,
        text: receiptEmailText(data),
        html: receiptEmailHtml(data),
        replyTo: 'info@alghahim.co.ke',
        attachments: [{ filename: receiptFileName(data), content: receiptPdf(data).toString('base64') }],
      },
      `billing-receipt/${intent.reference}`,
    )
    if (!result.ok) throw new Error(result.error || 'Receipt email was not accepted.')
    await service.from('billing_transactions').update({ receipt_email_sent_at: new Date().toISOString() }).eq('reference', intent.reference)
  } catch (error) {
    console.error('[payhero-billing] receipt email failed', error)
    await recordAdminAuditLog(service, {
      actorEmail: ADMIN_EMAIL,
      workspaceId: intent.workspace_id,
      action: 'receipt_email_failed',
      detail: `Receipt email failed for ${intent.reference}: ${error instanceof Error ? error.message : 'unknown error'}. Payment activation was not affected; receipt remains available under Settings > Billing.`,
      metadata: { reference: intent.reference, mpesaReceipt },
    }).catch(() => undefined)
  }
}

/**
 * Verify an intent against PayHero and activate exactly once. The period
 * comes from the stored intent, so duplicate callbacks/polls rewrite the
 * same period end instead of extending twice.
 */
export async function verifyAndActivatePayHeroIntent(
  service: Service,
  reference: string,
  options: { env?: Env; fetchImpl?: typeof fetch; now?: Date; callback?: PayHeroCallback | null } = {},
): Promise<VerifyResult> {
  const env = options.env ?? process.env
  const now = options.now ?? new Date()
  const { data: intent } = await service.from('billing_transactions').select('*').eq('reference', reference).maybeSingle()
  if (!intent || intent.provider !== 'payhero' || !isPlanKey(intent.plan)) return { ok: false, status: 'unknown', reason: 'Unknown payment reference.' }
  const row = intent as PaymentIntent
  if (row.status === 'success') {
    return { ok: true, status: 'success', duplicate: true, workspaceId: row.workspace_id, plan: row.plan as PlanKey, periodEnd: row.period_end ?? now.toISOString() }
  }
  if (!row.provider_reference) return { ok: false, status: 'pending', reason: 'Payment prompt has not been sent yet.' }

  if (options.callback) {
    await service.from('billing_transactions').update({
      raw_callback: options.callback.raw,
      callback_received_at: now.toISOString(),
      ...(options.callback.fee !== null ? { provider_fee: options.callback.fee } : {}),
      updated_at: now.toISOString(),
    }).eq('reference', reference)
    const config = getPayHeroConfig(env)
    if (config.channelId && options.callback.channelId !== config.channelId) {
      return { ok: false, status: 'mismatch', reason: 'Callback channel did not match the configured PayHero channel.' }
    }
    if (options.callback.amount !== null && options.callback.amount !== fromSubunit(row.amount)) {
      return { ok: false, status: 'mismatch', reason: 'Callback amount did not match the selected plan.' }
    }
    if (options.callback.source && row.phone_number && !sameKenyanPhone(options.callback.source, row.phone_number)) {
      return { ok: false, status: 'mismatch', reason: 'Callback phone did not match the checkout phone.' }
    }
  }

  const status = await getTransactionStatus(row.provider_reference, { env, fetchImpl: options.fetchImpl })
  if (status.status === 'QUEUED') {
    const expiry = row.expires_at ? new Date(row.expires_at) : row.created_at ? new Date(new Date(row.created_at).getTime() + BILLING_CONFIG.intentExpiryMinutes * 60_000) : null
    if (expiry && expiry < now) {
      await service.from('billing_transactions').update({ status: 'expired', updated_at: now.toISOString() }).eq('reference', reference)
      return { ok: false, status: 'expired', reason: 'The payment prompt expired. Start again to get a fresh prompt.' }
    }
    return { ok: false, status: 'pending', reason: 'Waiting for M-Pesa confirmation.' }
  }
  if (status.status !== 'SUCCESS' || !status.success) {
    await service.from('billing_transactions').update({ status: 'failed', failure_reason: 'PayHero reported the payment as failed.', updated_at: now.toISOString() }).eq('reference', reference)
    return { ok: false, status: 'failed', reason: 'The M-Pesa payment was not completed. No plan change was made.' }
  }

  const expectedKes = fromSubunit(row.amount)
  const paidKes = status.amount ?? options.callback?.amount ?? (getPayHeroConfig(env).testMode ? expectedKes : null)
  if (paidKes === null || paidKes !== expectedKes) {
    await service.from('billing_transactions').update({ status: 'amount_mismatch', updated_at: now.toISOString() }).eq('reference', reference)
    return { ok: false, status: 'mismatch', reason: 'Payment amount did not match the selected plan.' }
  }
  const paidPhone = status.phoneNumber ?? options.callback?.source ?? null
  if (paidPhone && row.phone_number && !sameKenyanPhone(paidPhone, row.phone_number)) {
    await service.from('billing_transactions').update({ status: 'amount_mismatch', failure_reason: 'Paying phone did not match the checkout phone.', updated_at: now.toISOString() }).eq('reference', reference)
    return { ok: false, status: 'mismatch', reason: 'Payment came from a different phone number than checkout.' }
  }
  if (status.externalReference && status.externalReference !== reference) {
    return { ok: false, status: 'mismatch', reason: 'PayHero reference did not match this checkout.' }
  }

  const periodStart = row.period_start && new Date(row.period_start) > now ? new Date(row.period_start) : now
  // Preserve the purchased duration from the intent (annual = 365 days).
  // Previously a non-renewal annual intent fell through to cycleDays (30),
  // charging 10x for 30 days (pen test H4, 15 Dec 2026).
  const intentDurationMs = row.period_start && row.period_end ? new Date(row.period_end).getTime() - new Date(row.period_start).getTime() : 0
  const periodEnd = row.period_start && new Date(row.period_start) > now && row.period_end
    ? new Date(row.period_end)
    : intentDurationMs > 0 ? new Date(periodStart.getTime() + intentDurationMs) : addDays(periodStart, BILLING_CONFIG.cycleDays)
  const billingPeriod: BillingPeriod = intentDurationMs > BILLING_CONFIG.cycleDays * 86_400_000 ? 'annual' : 'monthly'
  const mpesaReceipt = status.providerReference || options.callback?.mpesaReference || null
  const fee = options.callback?.fee ?? payHeroFeeForAmount(expectedKes)

  // Claim the intent first; only the caller that flips it to success
  // activates, so concurrent callback + poll cannot double-apply.
  const { data: claimed } = await service
    .from('billing_transactions')
    .update({
      status: 'success', mpesa_receipt: mpesaReceipt, provider_fee: fee,
      period_start: periodStart.toISOString(), period_end: periodEnd.toISOString(),
      activated_at: now.toISOString(), updated_at: now.toISOString(),
    })
    .eq('reference', reference)
    .neq('status', 'success')
    .select('reference')
    .maybeSingle()
  if (!claimed) {
    return { ok: true, status: 'success', duplicate: true, workspaceId: row.workspace_id, plan: row.plan as PlanKey, periodEnd: periodEnd.toISOString() }
  }

  const { count: foundingPaymentsMade } = await service
    .from('billing_transactions')
    .select('id', { count: 'exact', head: true })
    .eq('workspace_id', row.workspace_id)
    .eq('provider', 'payhero')
    .eq('founding_offer', true)
    .eq('status', 'success')

  const testPayment = row.purpose === ADMIN_TEST_PAYMENT_PURPOSE
  const { data: existingSubscription } = testPayment
    ? await service.from('workspace_subscriptions').select('founding_offer, price_lock_until').eq('workspace_id', row.workspace_id).maybeSingle()
    : { data: null }

  await service.from('workspace_subscriptions').upsert({
    workspace_id: row.workspace_id,
    plan: row.plan,
    status: 'active',
    provider: 'payhero',
    billing_phone: row.phone_number,
    current_period_start: periodStart.toISOString(),
    current_period_end: periodEnd.toISOString(),
    grace_ends_at: null,
    trial_ends_at: null,
    founding_offer: Boolean(row.founding_offer || existingSubscription?.founding_offer),
    founding_payments_made: foundingPaymentsMade ?? 0,
    ...(row.founding_offer
      ? { price_lock_until: addMonths(now, BILLING_CONFIG.founding.priceLockMonths).toISOString() }
      : existingSubscription?.price_lock_until
        ? { price_lock_until: existingSubscription.price_lock_until }
        : {}),
    billing_period: billingPeriod,
    paid_seats: testPayment ? 1 : Math.max(1, row.seats ?? 1),
    ...(testPayment ? { pending_plan: null, pending_plan_at: null, suspended_at: null } : {}),
    last_reference: reference,
    last_payment_at: now.toISOString(),
    updated_at: now.toISOString(),
  }, { onConflict: 'workspace_id' })

  const { data: membership } = await service.from('workspace_members').select('user_id').eq('workspace_id', row.workspace_id).eq('role', 'workspace_admin').limit(1).maybeSingle()
  if (membership?.user_id) {
    const accountUser = await getAuthUser(service, membership.user_id)
    if (accountUser) {
      await service.auth?.admin?.updateUserById(membership.user_id, { app_metadata: { ...accountUser.app_metadata, payment_status: 'paid', paid_plan: row.plan, paid_at: now.toISOString() } })
    }
  }
  await import('@/lib/slack-server').then((m) => m.sendSlackAlert(service as never, row.workspace_id, 'payment', `KES ${expectedKes.toLocaleString()} received for the ${row.plan} plan.`)).catch(() => null)
  await recordAuditEvent(service, { workspaceId: row.workspace_id, actorId: row.user_id ?? membership?.user_id ?? row.workspace_id, eventType: 'billing_payment_confirmed', metadata: { provider: 'payhero', plan: row.plan, reference, amount: expectedKes, purpose: row.purpose ?? null, testPayment } })
  if (testPayment) {
    const actor = row.user_id ? await getAuthUser(service, row.user_id) : null
    await recordAdminAuditLog(service, {
      actorEmail: actor?.email ?? ADMIN_EMAIL,
      workspaceId: row.workspace_id,
      action: 'admin_test_payment_completed',
      detail: `KES ${ADMIN_TEST_PAYMENT_AMOUNT} PayHero ${billingPeriod} test payment verified; Starter active until ${periodEnd.toISOString()}.`,
      metadata: { reference, amount: expectedKes, currency: BILLING_CURRENCY, plan: row.plan, purpose: row.purpose, mpesaReceipt, maskedPhone: maskPhone(row.phone_number), periodStart: periodStart.toISOString(), periodEnd: periodEnd.toISOString() },
    })
  }
  await sendReceiptEmail(service, row, mpesaReceipt, periodEnd.toISOString())
  return { ok: true, status: 'success', workspaceId: row.workspace_id, plan: row.plan as PlanKey, periodEnd: periodEnd.toISOString() }
}

/** Handle a PayHero callback payload. Returns an HTTP-ish outcome. */
export async function handlePayHeroCallback(
  service: Service,
  payload: unknown,
  options: { env?: Env; fetchImpl?: typeof fetch; now?: Date } = {},
) {
  const callback = parsePayHeroCallback(payload)
  if (!callback?.userReference) return { received: true, ignored: true as const }
  const result = await verifyAndActivatePayHeroIntent(service, callback.userReference, { ...options, callback })
  return { received: true, ignored: false as const, result }
}

/** Start the 4-week free pilot (Growth limits, no payment details). */
export async function startPilot(service: Service, workspaceId: string, now = new Date()) {
  const existing = await getSubscriptionRow(service, workspaceId)
  const resolved = resolveSubscription(existing, now)
  if (resolved.state === 'trial' || resolved.state === 'active' || resolved.state === 'grace') {
    return { ok: false as const, reason: 'This workspace already has an active plan or pilot.' }
  }
  const { data: priorTrial } = await service.from('workspace_subscriptions').select('trial_started_at').eq('workspace_id', workspaceId).maybeSingle()
  if (priorTrial?.trial_started_at) return { ok: false as const, reason: 'The free pilot has already been used for this workspace.' }
  const trialEnd = addDays(now, BILLING_CONFIG.pilotDays)
  const { error } = await service.from('workspace_subscriptions').upsert({
    workspace_id: workspaceId,
    plan: BILLING_CONFIG.pilotPlan,
    status: 'trial',
    provider: 'payhero',
    current_period_start: now.toISOString(),
    current_period_end: trialEnd.toISOString(),
    trial_started_at: now.toISOString(),
    trial_ends_at: trialEnd.toISOString(),
    grace_ends_at: addDays(trialEnd, BILLING_CONFIG.graceDays).toISOString(),
    updated_at: now.toISOString(),
  }, { onConflict: 'workspace_id' })
  if (error) return { ok: false as const, reason: 'Could not start the pilot. The billing migration may not be applied yet.' }
  return { ok: true as const, trialEndsAt: trialEnd.toISOString(), plan: BILLING_CONFIG.pilotPlan }
}

/**
 * Daily reconciliation: re-check stale pending intents against PayHero,
 * expire the ones that never completed, and send due renewal reminders
 * (T-5/T-2/T-0). Safe to run repeatedly; reminders are deduplicated in
 * billing_reminders and activation is idempotent.
 */
export async function reconcileBilling(
  service: Service,
  options: { env?: Env; fetchImpl?: typeof fetch; now?: Date; siteUrl?: string } = {},
) {
  const now = options.now ?? new Date()
  const summary = { checked: 0, activated: 0, failed: 0, expired: 0, stillPending: 0, remindersSent: 0, reminderErrors: 0, promptsSent: 0, promptErrors: 0, pastDue: 0, suspended: 0 }

  const staleBefore = new Date(now.getTime() - 60 * 60_000).toISOString()
  const { data: pending } = await service
    .from('billing_transactions')
    .select('reference')
    .eq('provider', 'payhero')
    .eq('status', 'pending')
    .lt('created_at', staleBefore)
    .order('created_at', { ascending: true })
    .limit(100)
  for (const intent of pending ?? []) {
    summary.checked += 1
    try {
      const result = await verifyAndActivatePayHeroIntent(service, intent.reference, { ...options, now })
      if (result.ok) summary.activated += 1
      else if (result.status === 'failed' || result.status === 'mismatch') summary.failed += 1
      else if (result.status === 'expired') summary.expired += 1
      else summary.stillPending += 1
    } catch (error) {
      console.error('[payhero-billing] reconciliation check failed', { reference: intent.reference, error })
      summary.stillPending += 1
    }
  }

  // Renewal reminders for PayHero subscriptions approaching period end.
  const horizon = addDays(now, Math.max(...BILLING_CONFIG.reminderDays) + 1).toISOString()
  const { data: subscriptions } = await service
    .from('workspace_subscriptions')
    .select('workspace_id, plan, status, current_period_end, billing_phone, founding_offer, founding_payments_made')
    .eq('provider', 'payhero')
    .in('status', ['active', 'trial', 'grace', 'past_due'])
    .lte('current_period_end', horizon)
    .gte('current_period_end', addDays(now, -(BILLING_CONFIG.graceDays + 30)).toISOString())
    .limit(200)
  for (const subscription of subscriptions ?? []) {
    if (!subscription.current_period_end || !isPlanKey(subscription.plan)) continue
    const periodEnd = new Date(subscription.current_period_end)
    const daysLeft = Math.ceil((periodEnd.getTime() - now.getTime()) / 86_400_000)
    const offset = BILLING_CONFIG.reminderDays.find((days) => daysLeft <= days && daysLeft > days - 1) ?? (daysLeft <= 0 && daysLeft > -BILLING_CONFIG.graceDays ? 0 : null)
    if (offset === null) continue
    const { data: already } = await service
      .from('billing_reminders')
      .select('id')
      .eq('workspace_id', subscription.workspace_id)
      .eq('period_end', subscription.current_period_end)
      .eq('offset_days', offset)
      .maybeSingle()
    if (already) continue

    const { count: renewalMembers } = await service.from('workspace_members').select('user_id', { count: 'exact', head: true }).eq('workspace_id', subscription.workspace_id)
    const price = planPriceFor(subscription.plan, { founding: Boolean(subscription.founding_offer), foundingPaymentsMade: subscription.founding_payments_made ?? 0, seats: Math.max(1, renewalMembers ?? 1) })
    const { data: membership } = await service.from('workspace_members').select('user_id').eq('workspace_id', subscription.workspace_id).eq('role', 'workspace_admin').limit(1).maybeSingle()
    let emailed = false
    if (membership?.user_id) {
      const accountUser = await getAuthUser(service, membership.user_id)
      const email = accountUser?.email
      if (email) {
        const dateText = periodEnd.toLocaleDateString('en-KE', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Nairobi' })
        const link = options.siteUrl ? `${options.siteUrl.replace(/\/$/, '')}/?view=Billing` : null
        const result = await sendResendEmail(
          {
            from: process.env.BILLING_EMAIL_FROM || 'Alghahim Africa Ltd <info@alghahim.co.ke>',
            to: [email],
            subject: daysLeft <= 0 ? 'Your Prospect OS plan is due — pay by M-Pesa to continue' : `Your Prospect OS plan renews on ${dateText}`,
            text: `Your ${PLANS[subscription.plan].name} plan ${daysLeft <= 0 ? 'was due' : 'renews'} on ${dateText}. Tap to pay ${formatKes(price.amount)} by M-Pesa — we will send a prompt to your phone and you approve it with your PIN. We never charge you silently.${link ? `\n\n${link}` : ''}\n\nAlghahim Africa Ltd`,
            html: `<p>Your ${escapeHtml(PLANS[subscription.plan].name)} plan ${daysLeft <= 0 ? 'was due' : 'renews'} on ${escapeHtml(dateText)}.</p><p>Pay <strong>${formatKes(price.amount)}</strong> by M-Pesa — we send a prompt to your phone and you approve it with your PIN. We never charge you silently.</p>${link ? `<p><a href="${escapeHtml(link)}">Open Billing</a></p>` : ''}<p>Alghahim Africa Ltd</p>`,
            replyTo: 'info@alghahim.co.ke',
          },
          `billing-reminder/${subscription.workspace_id}/${subscription.current_period_end}/${offset}`,
        )
        emailed = result.ok
        if (!result.ok) summary.reminderErrors += 1
      }
    }
    // Record the reminder even if email is unconfigured: the in-app banner
    // covers T-5/T-2/T-0, and this row stops duplicate sends.
    await service.from('billing_reminders').insert({
      workspace_id: subscription.workspace_id,
      period_end: subscription.current_period_end,
      offset_days: offset,
      channel: emailed ? 'email' : 'in_app',
      sent_at: now.toISOString(),
    })
    summary.remindersSent += 1
  }

  // Scheduled payment prompts (Wilson, 11 Dec 2026): on the due date the
  // STK prompt is sent automatically to the billing phone, with one retry
  // during the 2-day grace window. PayHero has no auto-recurring charge —
  // each prompt is a fresh STK the customer approves with their PIN.
  // Deduped in billing_reminders (offset -101 = due prompt, -102 = grace
  // retry). After grace the subscription is marked read_only (suspended);
  // payment reactivates immediately via callback/status verification.
  const dueSubscriptions = (subscriptions ?? []).filter((sub) => sub.current_period_end && new Date(sub.current_period_end) <= now)
  for (const subscription of dueSubscriptions) {
    const { data: pendingRow } = await service.from('workspace_subscriptions').select('pending_plan').eq('workspace_id', subscription.workspace_id).maybeSingle()
    if (pendingRow?.pending_plan && isPlanKey(pendingRow.pending_plan)) {
      await service.from('workspace_subscriptions').update({ plan: pendingRow.pending_plan, pending_plan: null, pending_plan_at: null, updated_at: now.toISOString() }).eq('workspace_id', subscription.workspace_id)
      subscription.plan = pendingRow.pending_plan
    }
  }
  for (const subscription of dueSubscriptions) {
    if (!subscription.current_period_end || !isPlanKey(subscription.plan)) continue
    const periodEnd = new Date(subscription.current_period_end)
    const graceEnd = addDays(periodEnd, BILLING_CONFIG.graceDays)
    if (now > graceEnd) {
      if (subscription.status !== 'read_only') {
        await service.from('workspace_subscriptions').update({ status: 'read_only', grace_ends_at: graceEnd.toISOString(), updated_at: now.toISOString() }).eq('workspace_id', subscription.workspace_id)
        summary.suspended += 1
      }
      continue
    }
    if (subscription.status === 'active' || subscription.status === 'trial') {
      await service.from('workspace_subscriptions').update({ status: 'past_due', grace_ends_at: graceEnd.toISOString(), updated_at: now.toISOString() }).eq('workspace_id', subscription.workspace_id)
      summary.pastDue += 1
    }
    if (!subscription.billing_phone || !options.siteUrl) continue
    const daysPastDue = Math.floor((now.getTime() - periodEnd.getTime()) / 86_400_000)
    const promptOffset = daysPastDue >= 1 ? -102 : -101
    const { data: alreadyPrompted } = await service
      .from('billing_reminders')
      .select('id')
      .eq('workspace_id', subscription.workspace_id)
      .eq('period_end', subscription.current_period_end)
      .eq('offset_days', promptOffset)
      .maybeSingle()
    if (alreadyPrompted) continue
    const { data: membership } = await service.from('workspace_members').select('user_id').eq('workspace_id', subscription.workspace_id).eq('role', 'workspace_admin').limit(1).maybeSingle()
    if (!membership?.user_id) continue
    try {
      await startPayHeroCheckout(service, {
        workspaceId: subscription.workspace_id,
        userId: membership.user_id,
        userEmail: null,
        plan: subscription.plan,
        phoneNumber: subscription.billing_phone,
        origin: options.siteUrl,
      }, { env: options.env, fetchImpl: options.fetchImpl, now })
      await service.from('billing_reminders').insert({
        workspace_id: subscription.workspace_id,
        period_end: subscription.current_period_end,
        offset_days: promptOffset,
        channel: 'stk_prompt',
        sent_at: now.toISOString(),
      })
      summary.promptsSent += 1
    } catch (error) {
      // A live prompt already waiting (409) is not an error worth retrying
      // today; anything else is recorded and retried on the next run.
      if (error instanceof PayHeroError && error.status === 409) {
        await service.from('billing_reminders').insert({
          workspace_id: subscription.workspace_id,
          period_end: subscription.current_period_end,
          offset_days: promptOffset,
          channel: 'stk_prompt',
          sent_at: now.toISOString(),
        })
      } else {
        console.error('[payhero-billing] scheduled prompt failed', { workspaceId: subscription.workspace_id, error })
        summary.promptErrors += 1
      }
    }
  }
  return summary
}
