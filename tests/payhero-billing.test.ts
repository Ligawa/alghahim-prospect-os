import { describe, expect, it, vi } from 'vitest'
import { statefulSupabase } from './helpers/stateful-supabase'

vi.mock('@/lib/resend', () => ({
  isResendConfigured: () => true,
  sendResendEmail: vi.fn(async () => ({ ok: true, id: 'email-1' })),
}))

import { handlePayHeroCallback, reconcileBilling, startPayHeroCheckout, startPilot, verifyAndActivatePayHeroIntent } from '@/lib/payhero-billing'
import { sendResendEmail } from '@/lib/resend'

const env = {
  PAYHERO_BILLING_ENABLED: 'true',
  PAYHERO_API_USERNAME: 'api-user',
  PAYHERO_API_PASSWORD: 'api-pass',
  PAYHERO_CHANNEL_ID: '133',
  NODE_ENV: 'test',
}
const now = new Date('2026-12-11T12:00:00Z')

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

function payHeroFetch(statusBody: Record<string, unknown>) {
  return vi.fn(async (url: string) => {
    if (String(url).includes('/api/v2/payments')) return jsonResponse({ success: true, status: 'QUEUED', reference: 'PHREF1', CheckoutRequestID: 'ws_CO_1' })
    if (String(url).includes('/api/v2/transaction-status')) return jsonResponse(statusBody)
    throw new Error(`unexpected ${url}`)
  }) as unknown as typeof fetch
}

const successStatus = (reference: string, overrides: Record<string, unknown> = {}) => ({
  status: 'SUCCESS', success: true, amount: 1199, phone_number: '0712345678',
  external_reference: reference, provider_reference: 'MPESA123', reference: 'MPESA123', ...overrides,
})

async function checkout(seed: Record<string, Record<string, unknown>[]> = {}) {
  const db = statefulSupabase({
    workspace_members: [{ workspace_id: 'ws-1', user_id: 'user-1', role: 'workspace_admin' }],
    ...seed,
  })
  ;(db.client as unknown as { auth: unknown }).auth = {
    admin: {
      getUserById: async (id: string) => ({ data: { user: { id, email: 'owner@example.com', app_metadata: {} } } }),
      updateUserById: async () => ({ data: { user: null } }),
    },
  }
  const fetchImpl = payHeroFetch({})
  const result = await startPayHeroCheckout(db.client, {
    workspaceId: 'ws-1', userId: 'user-1', userEmail: 'owner@example.com',
    plan: 'starter', phoneNumber: '0712 345 678', origin: 'https://app.example.com',
  }, { env, fetchImpl, now })
  return { db, result }
}

describe('PayHero checkout + activation', () => {
  it('creates a founding-priced intent and activates only after status verification', async () => {
    const { db, result } = await checkout()
    expect(result.amount).toBe(1199) // founding -20% on Starter 1,499
    expect(result.discountPercent).toBe(20)
    expect(db.rows('workspace_subscriptions')).toHaveLength(0)

    const verified = await verifyAndActivatePayHeroIntent(db.client, result.reference, { env, fetchImpl: payHeroFetch(successStatus(result.reference)), now })
    expect(verified).toMatchObject({ ok: true, status: 'success', plan: 'starter' })
    const subscription = db.rows('workspace_subscriptions')[0]
    expect(subscription).toMatchObject({ workspace_id: 'ws-1', plan: 'starter', status: 'active', provider: 'payhero', founding_offer: true, founding_payments_made: 1 })
    expect(subscription.current_period_end).toBe('2027-01-10T12:00:00.000Z')
    expect(db.rows('billing_transactions')[0]).toMatchObject({ status: 'success', mpesa_receipt: 'MPESA123', provider_fee: 15 })
    expect(sendResendEmail).toHaveBeenCalled()
  })

  it('is idempotent: duplicate verification does not extend twice', async () => {
    const { db, result } = await checkout()
    const fetchImpl = payHeroFetch(successStatus(result.reference))
    await verifyAndActivatePayHeroIntent(db.client, result.reference, { env, fetchImpl, now })
    const again = await verifyAndActivatePayHeroIntent(db.client, result.reference, { env, fetchImpl, now: new Date('2026-12-20T12:00:00Z') })
    expect(again).toMatchObject({ ok: true, duplicate: true })
    expect(db.rows('workspace_subscriptions')).toHaveLength(1)
    expect(db.rows('workspace_subscriptions')[0].current_period_end).toBe('2027-01-10T12:00:00.000Z')
    expect(db.rows('workspace_subscriptions')[0].founding_payments_made).toBe(1)
  })

  it('does not activate on a failed or queued payment', async () => {
    const { db, result } = await checkout()
    const queued = await verifyAndActivatePayHeroIntent(db.client, result.reference, { env, fetchImpl: payHeroFetch({ status: 'QUEUED', success: false }), now })
    expect(queued).toMatchObject({ ok: false, status: 'pending' })
    const failed = await verifyAndActivatePayHeroIntent(db.client, result.reference, { env, fetchImpl: payHeroFetch({ status: 'FAILED', success: false }), now })
    expect(failed).toMatchObject({ ok: false, status: 'failed' })
    expect(db.rows('workspace_subscriptions')).toHaveLength(0)
    expect(db.rows('billing_transactions')[0].status).toBe('failed')
  })

  it('rejects amount and phone mismatches', async () => {
    const first = await checkout()
    const underpaid = await verifyAndActivatePayHeroIntent(first.db.client, first.result.reference, {
      env, fetchImpl: payHeroFetch(successStatus(first.result.reference, { amount: 100 })), now,
    })
    expect(underpaid).toMatchObject({ ok: false, status: 'mismatch' })
    expect(first.db.rows('workspace_subscriptions')).toHaveLength(0)

    const second = await checkout()
    const wrongPhone = await verifyAndActivatePayHeroIntent(second.db.client, second.result.reference, {
      env, fetchImpl: payHeroFetch(successStatus(second.result.reference, { phone_number: '0799999999' })), now,
    })
    expect(wrongPhone).toMatchObject({ ok: false, status: 'mismatch' })
  })

  it('handles the documented callback by verifying through the status API', async () => {
    const { db, result } = await checkout()
    const outcome = await handlePayHeroCallback(db.client, {
      status: true,
      response: { Source: '0712345678', Amount: 1199, MPESA_Reference: 'MPESA123', Transaction_Reference: 'MPESA123', User_Reference: result.reference, channel_id: 133, fee: 15, ServiceWalletBalance: 500 },
      sent_at: '2026-12-11T12:01:00Z',
    }, { env, fetchImpl: payHeroFetch(successStatus(result.reference)), now })
    expect(outcome.ignored).toBe(false)
    expect(db.rows('workspace_subscriptions')[0]).toMatchObject({ status: 'active', plan: 'starter' })
    expect(db.rows('billing_transactions')[0].raw_callback).toBeTruthy()
  })

  it('refuses checkout while the feature switch is off and stacks no second live prompt', async () => {
    const db = statefulSupabase({ workspace_members: [{ workspace_id: 'ws-1', user_id: 'user-1', role: 'workspace_admin' }] })
    await expect(startPayHeroCheckout(db.client, {
      workspaceId: 'ws-1', userId: 'user-1', userEmail: null, plan: 'growth', phoneNumber: '0712345678', origin: 'https://app.example.com',
    }, { env: { ...env, PAYHERO_BILLING_ENABLED: 'false' }, fetchImpl: payHeroFetch({}), now })).rejects.toThrow(/not switched on/)

    const { db: db2 } = await checkout()
    await expect(startPayHeroCheckout(db2.client, {
      workspaceId: 'ws-1', userId: 'user-1', userEmail: null, plan: 'growth', phoneNumber: '0712345678', origin: 'https://app.example.com',
    }, { env, fetchImpl: payHeroFetch({}), now })).rejects.toThrow(/already waiting/)
  })
})

describe('pilot and reconciliation', () => {
  it('starts a 4-week pilot once', async () => {
    const db = statefulSupabase({})
    const first = await startPilot(db.client, 'ws-1', now)
    expect(first).toMatchObject({ ok: true, plan: 'growth', trialEndsAt: '2027-01-08T12:00:00.000Z' })
    const second = await startPilot(db.client, 'ws-1', now)
    expect(second.ok).toBe(false)
  })

  it('reconciles stale intents and sends one deduplicated T-5 reminder', async () => {
    const db = statefulSupabase({
      workspace_members: [{ workspace_id: 'ws-1', user_id: 'user-1', role: 'workspace_admin' }],
      workspace_subscriptions: [{
        workspace_id: 'ws-1', plan: 'growth', status: 'active', provider: 'payhero',
        current_period_end: '2026-12-16T12:00:00.000Z', founding_offer: false, founding_payments_made: 0,
      }],
      billing_transactions: [{
        reference: 'pos-ph-stale', workspace_id: 'ws-1', user_id: 'user-1', plan: 'growth', amount: 299900,
        currency: 'KES', status: 'pending', provider: 'payhero', provider_reference: 'PHREF9',
        phone_number: '0712345678', period_start: '2026-12-16T12:00:00.000Z', period_end: '2027-01-16T12:00:00.000Z',
        created_at: '2026-12-11T08:00:00.000Z', expires_at: '2026-12-11T08:30:00.000Z',
      }],
    })
    const fetchImpl = payHeroFetch({ status: 'FAILED', success: false })
    const summary = await reconcileBilling(db.client, { env, fetchImpl, now, siteUrl: 'https://app.example.com' })
    expect(summary).toMatchObject({ checked: 1, failed: 1, remindersSent: 1 })
    expect(db.rows('billing_reminders')).toHaveLength(1)
    expect(db.rows('billing_reminders')[0]).toMatchObject({ offset_days: 5 })

    const again = await reconcileBilling(db.client, { env, fetchImpl, now, siteUrl: 'https://app.example.com' })
    expect(again.remindersSent).toBe(0)
    expect(db.rows('billing_reminders')).toHaveLength(1)
  })
})

describe('annual billing + paid seats (15 Dec 2026 defects)', () => {
  it('annual checkout charges 10x and activates 365 days, storing paid_seats/billing_period', async () => {
    const db = statefulSupabase({ workspace_members: [
      { workspace_id: 'ws-1', user_id: 'user-1', role: 'workspace_admin' },
      { workspace_id: 'ws-1', user_id: 'user-2', role: 'sdr' },
    ] })
    ;(db.client as unknown as { auth: unknown }).auth = { admin: {
      getUserById: async (id: string) => ({ data: { user: { id, email: 'owner@example.com', app_metadata: {} } } }),
      updateUserById: async () => ({ data: { user: null } }),
    } }
    const result = await startPayHeroCheckout(db.client, {
      workspaceId: 'ws-1', userId: 'user-1', userEmail: 'owner@example.com',
      plan: 'growth', phoneNumber: '0712 345 678', origin: 'https://app.example.com', period: 'annual',
    }, { env, fetchImpl: payHeroFetch({}), now })
    expect(result.amount).toBe(2399 * 2 * 10)
    expect(result.seats).toBe(2)
    const verified = await verifyAndActivatePayHeroIntent(db.client, result.reference, {
      env, fetchImpl: payHeroFetch(successStatus(result.reference, { amount: result.amount })), now,
    })
    expect(verified.ok).toBe(true)
    const sub = db.rows('workspace_subscriptions')[0]
    expect(sub.current_period_end).toBe('2027-12-11T12:00:00.000Z')
    expect(sub).toMatchObject({ billing_period: 'annual', paid_seats: 2 })
  })
})
