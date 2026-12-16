import { describe, expect, it, vi } from 'vitest'
import { statefulSupabase } from './helpers/stateful-supabase'

vi.mock('@/lib/resend', () => ({
  isResendConfigured: () => true,
  sendResendEmail: vi.fn(async () => ({ ok: true, id: 'email-1' })),
}))

import {
  ADMIN_TEST_PAYMENT_AMOUNT,
  ADMIN_TEST_PAYMENT_PURPOSE,
  startPayHeroCheckout,
  verifyAndActivatePayHeroIntent,
} from '@/lib/payhero-billing'

const env = {
  PAYHERO_BILLING_ENABLED: 'true',
  PAYHERO_API_USERNAME: 'api-user',
  PAYHERO_API_PASSWORD: 'api-pass',
  PAYHERO_CHANNEL_ID: '133',
  NODE_ENV: 'test',
}
const now = new Date('2026-12-11T12:38:00Z')

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

function payHeroFetch(reference: () => string, stkBodies: Record<string, unknown>[] = []) {
  return vi.fn(async (url: string, init?: RequestInit) => {
    if (String(url).includes('/api/v2/payments')) {
      stkBodies.push(JSON.parse(String(init?.body ?? '{}')))
      return jsonResponse({ success: true, status: 'QUEUED', reference: 'PHREF-TEST-1', CheckoutRequestID: 'ws_CO_test_1' })
    }
    if (String(url).includes('/api/v2/transaction-status')) {
      return jsonResponse({
        status: 'SUCCESS', success: true, amount: 1, phone_number: '0716319763',
        external_reference: reference(), provider_reference: 'MPESATEST1', reference: 'MPESATEST1',
      })
    }
    throw new Error(`unexpected ${url}`)
  }) as unknown as typeof fetch
}

function seededDb() {
  const db = statefulSupabase({
    workspace_members: [{ workspace_id: 'ws-1', user_id: 'admin-1', role: 'workspace_admin' }],
    workspace_subscriptions: [{
      workspace_id: 'ws-1', plan: 'growth', status: 'trial', provider: 'payhero',
      current_period_start: '2026-12-11T12:28:49.000Z', current_period_end: '2027-01-10T12:28:49.000Z',
      founding_offer: true, founding_payments_made: 0, price_lock_until: '2027-12-11T12:00:00.000Z',
      pending_plan: 'growth', pending_plan_at: '2027-01-10T12:28:49.000Z',
    }],
  })
  ;(db.client as unknown as { auth: unknown }).auth = {
    admin: {
      getUserById: async (id: string) => ({ data: { user: { id, email: 'info@alghahim.co.ke', app_metadata: {} } } }),
      updateUserById: async () => ({ data: { user: null } }),
    },
  }
  return db
}

describe('admin-only KES 1 test payment', () => {
  it('forces Starter/monthly/KES 1, marks and audits it, then activates Starter for 30 days', async () => {
    const db = seededDb()
    const stkBodies: Record<string, unknown>[] = []
    let reference = ''
    const fetchImpl = payHeroFetch(() => reference, stkBodies)

    const result = await startPayHeroCheckout(db.client, {
      workspaceId: 'ws-1',
      userId: 'admin-1',
      userEmail: 'info@alghahim.co.ke',
      // Deliberately wrong client choices: the server must force the test terms.
      plan: 'professional',
      period: 'annual',
      phoneNumber: '0716 319 763',
      origin: 'https://prospect.alghahim.co.ke',
      testPayment: true,
    }, { env, fetchImpl, now })
    reference = result.reference

    expect(result).toMatchObject({
      amount: ADMIN_TEST_PAYMENT_AMOUNT,
      baseAmount: 1499,
      discountPercent: 0,
      foundingOffer: false,
      purpose: ADMIN_TEST_PAYMENT_PURPOSE,
      testPayment: true,
      periodStart: '2026-12-11T12:38:00.000Z',
      periodEnd: '2027-01-10T12:38:00.000Z',
    })
    expect(stkBodies).toHaveLength(1)
    expect(stkBodies[0]).toMatchObject({ amount: 1, phone_number: '0716319763', external_reference: reference })
    expect(db.rows('billing_transactions')[0]).toMatchObject({
      plan: 'starter', amount: 100, base_amount: 149900, discount_percent: 0,
      founding_offer: false, purpose: ADMIN_TEST_PAYMENT_PURPOSE, status: 'pending',
    })
    expect(db.rows('admin_audit_log')).toEqual([
      expect.objectContaining({
        actor_email: 'info@alghahim.co.ke', workspace_id: 'ws-1',
        action: 'admin_test_payment_started',
        metadata: expect.objectContaining({ reference, amount: 1, plan: 'starter', purpose: ADMIN_TEST_PAYMENT_PURPOSE }),
      }),
    ])
    // No activation before verified payment.
    expect(db.rows('workspace_subscriptions')[0]).toMatchObject({ plan: 'growth', status: 'trial' })

    const verified = await verifyAndActivatePayHeroIntent(db.client, reference, { env, fetchImpl, now })
    expect(verified).toMatchObject({ ok: true, status: 'success', plan: 'starter', periodEnd: '2027-01-10T12:38:00.000Z' })
    expect(db.rows('billing_transactions')[0]).toMatchObject({
      status: 'success', amount: 100, purpose: ADMIN_TEST_PAYMENT_PURPOSE, mpesa_receipt: 'MPESATEST1',
    })
    expect(db.rows('workspace_subscriptions')[0]).toMatchObject({
      plan: 'starter', status: 'active', provider: 'payhero', billing_period: 'monthly',
      current_period_start: '2026-12-11T12:38:00.000Z',
      current_period_end: '2027-01-10T12:38:00.000Z',
      founding_offer: true, founding_payments_made: 0,
      price_lock_until: '2027-12-11T12:00:00.000Z',
      pending_plan: null, pending_plan_at: null,
    })
    expect(db.rows('admin_audit_log').map((row) => row.action)).toEqual([
      'admin_test_payment_started',
      'admin_test_payment_completed',
    ])
    expect(db.rows('admin_audit_log')[1]).toMatchObject({
      actor_email: 'info@alghahim.co.ke',
      metadata: expect.objectContaining({ reference, amount: 1, mpesaReceipt: 'MPESATEST1' }),
    })

    // Duplicate callback/poll cannot audit or extend twice.
    const duplicate = await verifyAndActivatePayHeroIntent(db.client, reference, { env, fetchImpl, now: new Date('2026-12-20T12:38:00Z') })
    expect(duplicate).toMatchObject({ ok: true, duplicate: true })
    expect(db.rows('admin_audit_log')).toHaveLength(2)
    expect(db.rows('workspace_subscriptions')[0].current_period_end).toBe('2027-01-10T12:38:00.000Z')
  })


  it('annual variant: KES 1 prompt, Starter for 365 days, billing_period annual', async () => {
    const db = seededDb()
    const stkBodies: Record<string, unknown>[] = []
    let reference = ''
    const fetchImpl = payHeroFetch(() => reference, stkBodies)

    const result = await startPayHeroCheckout(db.client, {
      workspaceId: 'ws-1',
      userId: 'admin-1',
      userEmail: 'info@alghahim.co.ke',
      plan: 'professional',
      // Normal period must not drive the test price/duration; only the
      // explicit testPaymentPeriod may select the annual test.
      period: 'monthly',
      testPaymentPeriod: 'annual',
      phoneNumber: '0716 319 763',
      origin: 'https://prospect.alghahim.co.ke',
      testPayment: true,
    }, { env, fetchImpl, now })
    reference = result.reference

    expect(result).toMatchObject({
      amount: 1,
      baseAmount: 14990,
      purpose: ADMIN_TEST_PAYMENT_PURPOSE,
      testPayment: true,
      periodStart: '2026-12-11T12:38:00.000Z',
      periodEnd: '2027-12-11T12:38:00.000Z',
    })
    expect(stkBodies[0]).toMatchObject({ amount: 1, external_reference: reference })
    expect(db.rows('billing_transactions')[0]).toMatchObject({
      plan: 'starter', amount: 100, base_amount: 1499000, purpose: ADMIN_TEST_PAYMENT_PURPOSE, status: 'pending',
      period_end: '2027-12-11T12:38:00.000Z',
    })
    expect(db.rows('admin_audit_log')[0]).toMatchObject({
      action: 'admin_test_payment_started',
      metadata: expect.objectContaining({ amount: 1, period: 'annual', testPaymentPeriod: 'annual' }),
    })

    const verified = await verifyAndActivatePayHeroIntent(db.client, reference, { env, fetchImpl, now })
    expect(verified).toMatchObject({ ok: true, status: 'success', plan: 'starter', periodEnd: '2027-12-11T12:38:00.000Z' })
    expect(db.rows('workspace_subscriptions')[0]).toMatchObject({
      plan: 'starter', status: 'active', billing_period: 'annual', paid_seats: 1,
      current_period_start: '2026-12-11T12:38:00.000Z',
      current_period_end: '2027-12-11T12:38:00.000Z',
    })
  })

  it('rejects every non-super-admin before creating an intent or sending an STK prompt', async () => {
    const db = seededDb()
    const fetchImpl = vi.fn(async () => jsonResponse({ success: true })) as unknown as typeof fetch

    await expect(startPayHeroCheckout(db.client, {
      workspaceId: 'ws-1',
      userId: 'user-2',
      userEmail: 'ceo@alghahim.co.ke',
      plan: 'starter',
      phoneNumber: '0716319763',
      origin: 'https://prospect.alghahim.co.ke',
      testPayment: true,
    }, { env, fetchImpl, now })).rejects.toThrow(/restricted to the super-admin/)

    expect(fetchImpl).not.toHaveBeenCalled()
    expect(db.rows('billing_transactions')).toHaveLength(0)
    expect(db.rows('admin_audit_log')).toHaveLength(0)
  })
})
