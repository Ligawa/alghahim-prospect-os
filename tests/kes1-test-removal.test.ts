import { describe, expect, it, vi } from 'vitest'
import { statefulSupabase } from './helpers/stateful-supabase'

vi.mock('@/lib/resend', () => ({
  isResendConfigured: () => true,
  sendResendEmail: vi.fn(async () => ({ ok: true, id: 'email-1' })),
}))

import {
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
const now = new Date('2026-12-16T15:20:00Z')

function jsonResponse(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
}

function seededDb(extra: Record<string, unknown[]> = {}) {
  const db = statefulSupabase({
    workspace_members: [{ workspace_id: 'ws-1', user_id: 'admin-1', role: 'workspace_admin' }],
    workspace_subscriptions: [{
      workspace_id: 'ws-1', plan: 'growth', status: 'trial', provider: 'payhero',
      current_period_start: '2026-12-11T12:28:49.000Z', current_period_end: '2027-01-10T12:28:49.000Z',
      founding_offer: true, founding_payments_made: 0, price_lock_until: '2027-12-11T12:00:00.000Z',
    }],
    ...extra,
  })
  ;(db.client as unknown as { auth: unknown }).auth = {
    admin: {
      getUserById: async (id: string) => ({ data: { user: { id, email: 'info@alghahim.co.ke', app_metadata: {} } } }),
      updateUserById: async () => ({ data: { user: null } }),
    },
  }
  return db
}

describe('KES 1 test checkout removal', () => {
  it('normal checkout always charges the real plan price, never KES 1', async () => {
    const db = seededDb()
    const stkBodies: Record<string, unknown>[] = []
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      stkBodies.push(JSON.parse(String(init?.body ?? '{}')))
      return jsonResponse({ success: true, status: 'QUEUED', reference: 'PHREF-1', CheckoutRequestID: 'ws_CO_1' })
    }) as unknown as typeof fetch

    const result = await startPayHeroCheckout(db.client, {
      workspaceId: 'ws-1', userId: 'admin-1', userEmail: 'info@alghahim.co.ke',
      plan: 'starter', period: 'annual', phoneNumber: '0716 319 763',
      origin: 'https://prospect.alghahim.co.ke',
    }, { env, fetchImpl, now })

    expect(result.amount).toBeGreaterThan(1)
    expect(result.purpose).not.toBe(ADMIN_TEST_PAYMENT_PURPOSE)
    expect(stkBodies[0].amount).toBe(result.amount)
    expect(db.rows('billing_transactions')[0]).toMatchObject({ plan: 'starter', status: 'pending' })
    expect(db.rows('billing_transactions')[0].purpose).not.toBe(ADMIN_TEST_PAYMENT_PURPOSE)
  })

  it('historical annual KES 1 intent still verifies to 365 days', async () => {
    const reference = 'pos-ph-historical-annual-test'
    const db = seededDb({
      billing_transactions: [{
        reference, workspace_id: 'ws-1', user_id: 'admin-1', plan: 'starter',
        amount: 100, base_amount: 1499000, currency: 'KES', status: 'pending',
        provider: 'payhero', provider_reference: 'PHREF-HIST', phone_number: '0716319763',
        purpose: ADMIN_TEST_PAYMENT_PURPOSE, seats: 1, founding_offer: false,
        period_start: '2026-12-16T15:20:00.000Z', period_end: '2027-12-16T15:20:00.000Z',
        expires_at: '2026-12-16T15:35:00.000Z',
      }],
    })
    const fetchImpl = vi.fn(async () => jsonResponse({
      status: 'SUCCESS', success: true, amount: 1, phone_number: '0716319763',
      external_reference: reference, provider_reference: 'MPESATEST1', reference: 'MPESATEST1',
    })) as unknown as typeof fetch

    const verified = await verifyAndActivatePayHeroIntent(db.client, reference, { env, fetchImpl, now })
    expect(verified).toMatchObject({ ok: true, status: 'success', plan: 'starter', periodEnd: '2027-12-16T15:20:00.000Z' })
    expect(db.rows('workspace_subscriptions')[0]).toMatchObject({
      plan: 'starter', status: 'active', billing_period: 'annual', paid_seats: 1,
      current_period_end: '2027-12-16T15:20:00.000Z',
    })
  })
})
