import { createHash, createHmac } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeSupabase } from './helpers/fake-supabase'

const state = { service: fakeSupabase() }
const activateFromReference = vi.fn()

vi.mock('@/lib/supabase/server', () => ({ createServiceClient: () => state.service.client }))
vi.mock('@/lib/billing', () => ({ activateFromReference: (...args: unknown[]) => activateFromReference(...args) }))

import { POST } from '@/app/api/billing/webhook/route'

const SECRET = 'sk_test_secret'

function request(payload: unknown, signature?: string | null) {
  const raw = typeof payload === 'string' ? payload : JSON.stringify(payload)
  const headers = new Headers()
  const value = signature === undefined ? createHmac('sha512', SECRET).update(raw).digest('hex') : signature
  if (value) headers.set('x-paystack-signature', value)
  return new Request('http://localhost/api/billing/webhook', { method: 'POST', body: raw, headers })
}

beforeEach(() => {
  process.env.PAYSTACK_SECRET_KEY = SECRET
  process.env.PAYSTACK_WEBHOOK_ENABLED = 'true' // legacy webhook explicitly re-enabled for these tests
  activateFromReference.mockReset()
  activateFromReference.mockResolvedValue({ ok: true, workspaceId: 'ws-1' })
  state.service = fakeSupabase()
})

describe('billing webhook security', () => {
  it('returns 503 when Paystack is not configured', async () => {
    delete process.env.PAYSTACK_SECRET_KEY
    expect((await POST(request({ event: 'charge.success', data: {} }, 'x'))).status).toBe(503)
  })

  it('rejects a missing signature', async () => {
    const response = await POST(request({ event: 'charge.success', data: { reference: 'pos-1' } }, null))
    expect(response.status).toBe(401)
    expect(activateFromReference).not.toHaveBeenCalled()
  })

  it('rejects a forged signature and changes nothing', async () => {
    const response = await POST(request({ event: 'subscription.disable', data: { subscription_code: 'SUB_1' } }, 'f'.repeat(128)))
    expect(response.status).toBe(401)
    expect(state.service.writes).toHaveLength(0)
  })

  it('ignores a replayed event', async () => {
    const raw = JSON.stringify({ event: 'charge.success', data: { reference: 'pos-1' } })
    const eventKey = `charge.success:${createHash('sha256').update(raw).digest('hex')}`
    state.service = fakeSupabase({ billing_webhook_events: { rows: [{ event_key: eventKey }] } })
    const response = await POST(request(raw))
    expect(await response.json()).toEqual({ received: true, duplicate: true })
    expect(activateFromReference).not.toHaveBeenCalled()
    expect(state.service.writesTo('workspace_subscriptions')).toHaveLength(0)
  })
})

describe('billing webhook events', () => {
  it('activates the plan on charge.success', async () => {
    const response = await POST(request({ event: 'charge.success', data: { reference: 'pos-1', customer: { customer_code: 'CUS_abc' } } }))
    expect(response.status).toBe(200)
    expect(activateFromReference).toHaveBeenCalledWith(state.service.client, 'pos-1')
    expect(state.service.writesTo('billing_webhook_events', 'insert')).toHaveLength(1)
  })

  it('does not extend access when charge.success has no reference', async () => {
    await POST(request({ event: 'charge.success', data: {} }))
    expect(activateFromReference).not.toHaveBeenCalled()
    expect(state.service.writesTo('workspace_subscriptions')).toHaveLength(0)
  })

  it('does not renew access for a known customer when the reference is unknown', async () => {
    activateFromReference.mockResolvedValue({ ok: false, reason: 'Unknown billing reference.' })
    await POST(request({ event: 'charge.success', data: { reference: 'renewal-1', customer: { customer_code: 'CUS_abc' } } }))
    expect(state.service.writesTo('workspace_subscriptions')).toHaveLength(0)
  })

  it('stores subscription details on subscription.create', async () => {
    await POST(request({ event: 'subscription.create', data: { subscription_code: 'SUB_1', email_token: 'tok', next_payment_date: '2026-11-15', customer: { customer_code: 'CUS_abc' } } }))
    expect(state.service.writesTo('workspace_subscriptions', 'update')[0].payload).toMatchObject({ status: 'active', paystack_subscription_code: 'SUB_1', paystack_email_token: 'tok', current_period_end: '2026-11-15' })
  })

  it('marks the workspace as needing attention when a payment fails', async () => {
    await POST(request({ event: 'invoice.payment_failed', data: { subscription: { subscription_code: 'SUB_1' }, subscription_code: 'SUB_1' } }))
    expect(state.service.writesTo('workspace_subscriptions', 'update')[0].payload).toMatchObject({ status: 'attention' })
  })

  it('extends the period when an invoice is paid', async () => {
    await POST(request({ event: 'invoice.update', data: { status: 'success', subscription_code: 'SUB_1', subscription: { next_payment_date: '2026-12-15' } } }))
    expect(state.service.writesTo('workspace_subscriptions', 'update')[0].payload).toMatchObject({ status: 'active', current_period_end: '2026-12-15' })
  })

  it('does not reactivate on an unpaid invoice update', async () => {
    await POST(request({ event: 'invoice.update', data: { status: 'failed', subscription_code: 'SUB_1' } }))
    expect(state.service.writesTo('workspace_subscriptions')).toHaveLength(0)
  })

  it('marks a plan as non-renewing', async () => {
    await POST(request({ event: 'subscription.not_renew', data: { subscription_code: 'SUB_1' } }))
    expect(state.service.writesTo('workspace_subscriptions', 'update')[0].payload).toMatchObject({ status: 'non-renewing' })
  })

  it('downgrades to free when the subscription is disabled', async () => {
    await POST(request({ event: 'subscription.disable', data: { subscription_code: 'SUB_1', status: 'cancelled' } }))
    expect(state.service.writesTo('workspace_subscriptions', 'update')[0].payload).toMatchObject({ plan: 'free', status: 'cancelled' })
  })

  it('records completed subscriptions separately from cancelled ones', async () => {
    await POST(request({ event: 'subscription.disable', data: { subscription_code: 'SUB_1', status: 'complete' } }))
    expect(state.service.writesTo('workspace_subscriptions', 'update')[0].payload).toMatchObject({ plan: 'free', status: 'completed' })
  })

  it('acknowledges unknown events without writing subscriptions', async () => {
    const response = await POST(request({ event: 'customeridentification.success', data: {} }))
    expect(response.status).toBe(200)
    expect(state.service.writesTo('workspace_subscriptions')).toHaveLength(0)
  })
})
