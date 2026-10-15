import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeSupabase } from './helpers/fake-supabase'

const verifyTransaction = vi.fn()
const findCustomerSubscription = vi.fn()

vi.mock('@/lib/paystack', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/paystack')>()),
  verifyTransaction: (reference: string) => verifyTransaction(reference),
  findCustomerSubscription: (customerId: number, planId: number) => findCustomerSubscription(customerId, planId),
}))

import { activateFromReference } from '@/lib/billing'

const pending = { workspace_id: 'ws-1', plan: 'growth', status: 'pending' }
const transaction = (overrides: Record<string, unknown> = {}) => ({
  status: 'success',
  reference: 'pos-1',
  amount: 299900,
  currency: 'KES',
  customer: { id: 7, customer_code: 'CUS_abc', email: 'owner@example.com' },
  plan_object: { id: 99, plan_code: 'PLN_growth' },
  ...overrides,
})

beforeEach(() => {
  verifyTransaction.mockReset()
  findCustomerSubscription.mockReset()
  findCustomerSubscription.mockResolvedValue({ subscription_code: 'SUB_1', email_token: 'tok', status: 'active', next_payment_date: '2026-11-15T00:00:00.000Z' })
})

describe('activateFromReference', () => {
  it('rejects an unknown reference without calling Paystack', async () => {
    const { client, writes } = fakeSupabase({ billing_transactions: { rows: [] } })
    const result = await activateFromReference(client, 'nope')
    expect(result).toEqual({ ok: false, reason: 'Unknown billing reference.' })
    expect(verifyTransaction).not.toHaveBeenCalled()
    expect(writes).toHaveLength(0)
  })

  it('rejects a reference whose stored plan is invalid', async () => {
    const { client } = fakeSupabase({ billing_transactions: { rows: [{ ...pending, plan: 'free' }] } })
    expect((await activateFromReference(client, 'pos-1')).ok).toBe(false)
    expect(verifyTransaction).not.toHaveBeenCalled()
  })

  it('does not activate when the payment did not succeed', async () => {
    verifyTransaction.mockResolvedValue(transaction({ status: 'failed' }))
    const { client, writesTo } = fakeSupabase({ billing_transactions: { rows: [pending] } })
    const result = await activateFromReference(client, 'pos-1')
    expect(result).toEqual({ ok: false, reason: 'Payment failed.' })
    expect(writesTo('workspace_subscriptions')).toHaveLength(0)
    expect(writesTo('billing_transactions', 'update')[0].payload).toMatchObject({ status: 'failed' })
  })

  it('rejects an underpayment and flags it', async () => {
    verifyTransaction.mockResolvedValue(transaction({ amount: 99900 }))
    const { client, writesTo } = fakeSupabase({ billing_transactions: { rows: [pending] } })
    const result = await activateFromReference(client, 'pos-1')
    expect(result.ok).toBe(false)
    expect(writesTo('workspace_subscriptions')).toHaveLength(0)
    expect(writesTo('billing_transactions', 'update')[0].payload).toMatchObject({ status: 'amount_mismatch' })
  })

  it('rejects a payment in the wrong currency', async () => {
    verifyTransaction.mockResolvedValue(transaction({ currency: 'USD' }))
    const { client, writesTo } = fakeSupabase({ billing_transactions: { rows: [pending] } })
    expect((await activateFromReference(client, 'pos-1')).ok).toBe(false)
    expect(writesTo('workspace_subscriptions')).toHaveLength(0)
  })

  it('activates the plan on an exact payment', async () => {
    verifyTransaction.mockResolvedValue(transaction())
    const { client, writesTo } = fakeSupabase({ billing_transactions: { rows: [pending] } })
    const result = await activateFromReference(client, 'pos-1')
    expect(result).toEqual({ ok: true, workspaceId: 'ws-1' })
    expect(writesTo('workspace_subscriptions', 'upsert')[0].payload).toMatchObject({
      workspace_id: 'ws-1',
      plan: 'growth',
      status: 'active',
      paystack_customer_code: 'CUS_abc',
      paystack_subscription_code: 'SUB_1',
      paystack_email_token: 'tok',
      current_period_end: '2026-11-15T00:00:00.000Z',
      last_reference: 'pos-1',
    })
    expect(writesTo('billing_transactions', 'update')[0].payload).toMatchObject({ status: 'success' })
  })

  it('accepts an overpayment', async () => {
    verifyTransaction.mockResolvedValue(transaction({ amount: 400000 }))
    const { client } = fakeSupabase({ billing_transactions: { rows: [pending] } })
    expect((await activateFromReference(client, 'pos-1')).ok).toBe(true)
  })

  it('still activates when the subscription lookup fails', async () => {
    verifyTransaction.mockResolvedValue(transaction())
    findCustomerSubscription.mockRejectedValue(new Error('network'))
    const { client, writesTo } = fakeSupabase({ billing_transactions: { rows: [pending] } })
    expect((await activateFromReference(client, 'pos-1')).ok).toBe(true)
    expect(writesTo('workspace_subscriptions', 'upsert')[0].payload).toMatchObject({ paystack_subscription_code: null, current_period_end: null })
  })

  it('charges the plan from the server record, not from the payload', async () => {
    verifyTransaction.mockResolvedValue(transaction({ amount: 99900 }))
    const { client } = fakeSupabase({ billing_transactions: { rows: [{ ...pending, plan: 'professional' }] } })
    expect((await activateFromReference(client, 'pos-1')).ok).toBe(false)
  })
})
