import { createHmac } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ENTITLEMENTS } from '@/lib/entitlements'
import { BILLING_CURRENCY, PLANS, isPlanKey, isValidPaystackSignature, paystackConfigured, toSubunit } from '@/lib/paystack'

describe('plan catalogue', () => {
  it('bills in KES', () => {
    expect(BILLING_CURRENCY).toBe('KES')
  })

  it('converts prices to subunits without float drift', () => {
    expect(toSubunit(999)).toBe(99900)
    expect(toSubunit(2999)).toBe(299900)
    expect(toSubunit(7999)).toBe(799900)
    expect(toSubunit(19.99)).toBe(1999)
    expect(Number.isInteger(toSubunit(0.1 + 0.2))).toBe(true)
  })

  it('prices plans in ascending order', () => {
    expect(PLANS.starter.monthlyPrice).toBeLessThan(PLANS.growth.monthlyPrice)
    expect(PLANS.growth.monthlyPrice).toBeLessThan(PLANS.professional.monthlyPrice)
  })

  it('has an entitlement definition for every plan', () => {
    for (const key of Object.keys(PLANS)) expect(ENTITLEMENTS).toHaveProperty(key)
  })

  it('recognises only real plan keys', () => {
    expect(isPlanKey('growth')).toBe(true)
    expect(isPlanKey('free')).toBe(false)
    expect(isPlanKey('enterprise')).toBe(false)
    expect(isPlanKey('__proto__')).toBe(false)
    expect(isPlanKey('toString')).toBe(false)
    expect(isPlanKey(undefined)).toBe(false)
    expect(isPlanKey(42)).toBe(false)
  })
})

describe('webhook signature', () => {
  const original = process.env.PAYSTACK_SECRET_KEY
  const body = JSON.stringify({ event: 'charge.success', data: { reference: 'pos-1' } })

  beforeEach(() => {
    process.env.PAYSTACK_SECRET_KEY = 'sk_test_secret'
  })

  afterEach(() => {
    if (original === undefined) delete process.env.PAYSTACK_SECRET_KEY
    else process.env.PAYSTACK_SECRET_KEY = original
  })

  it('accepts a correct HMAC-SHA512 signature', () => {
    const signature = createHmac('sha512', 'sk_test_secret').update(body).digest('hex')
    expect(isValidPaystackSignature(body, signature)).toBe(true)
  })

  it('rejects a missing signature', () => {
    expect(isValidPaystackSignature(body, null)).toBe(false)
    expect(isValidPaystackSignature(body, '')).toBe(false)
  })

  it('rejects a signature made with another key', () => {
    const signature = createHmac('sha512', 'other').update(body).digest('hex')
    expect(isValidPaystackSignature(body, signature)).toBe(false)
  })

  it('rejects a tampered body', () => {
    const signature = createHmac('sha512', 'sk_test_secret').update(body).digest('hex')
    expect(isValidPaystackSignature(body.replace('pos-1', 'pos-2'), signature)).toBe(false)
  })

  it('rejects a wrong-length signature without throwing', () => {
    expect(isValidPaystackSignature(body, 'abc')).toBe(false)
  })

  it('reports whether Paystack is configured', () => {
    expect(paystackConfigured()).toBe(true)
    delete process.env.PAYSTACK_SECRET_KEY
    expect(paystackConfigured()).toBe(false)
  })
})
