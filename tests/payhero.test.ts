import { describe, expect, it, vi } from 'vitest'
import {
  buildCallbackUrl, callbackSecretMatches, getPayHeroConfig, getServiceWalletBalance, getTransactionStatus,
  initiateStkPush, maskPhone, parsePayHeroCallback, payHeroConfigured, payHeroFeeForAmount, sameKenyanPhone, toPayHeroPhone,
} from '@/lib/payhero'
import { BILLING_CONFIG, PLANS, planPriceFor } from '@/lib/billing-plans'
import { resolveSubscription, usageLevel } from '@/lib/entitlements'

const env = {
  PAYHERO_BILLING_ENABLED: 'true',
  PAYHERO_API_USERNAME: 'api-user',
  PAYHERO_API_PASSWORD: 'api-pass',
  PAYHERO_CHANNEL_ID: '133',
  NODE_ENV: 'test',
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

describe('plan config', () => {
  it('uses the recommended per-workspace prices in one place', () => {
    expect(PLANS.starter.monthlyPrice).toBe(1499)
    expect(PLANS.growth.monthlyPrice).toBe(2999)
    expect(PLANS.professional.monthlyPrice).toBe(5999)
    expect(BILLING_CONFIG.pilotDays).toBe(28)
    expect(BILLING_CONFIG.graceDays).toBe(2)
    expect(BILLING_CONFIG.cycleDays).toBe(30)
    expect(BILLING_CONFIG.reminderDays).toEqual([5, 2, 0])
  })

  it('applies the founding discount for three payments only', () => {
    expect(planPriceFor('starter', { founding: true, foundingPaymentsMade: 0 })).toEqual({ amount: 1199, baseAmount: 1499, discountPercent: 20, seats: 1, perSeatAmount: 1199 })
    expect(planPriceFor('growth', { founding: true, foundingPaymentsMade: 2 }).amount).toBe(2399)
    expect(planPriceFor('growth', { founding: true, foundingPaymentsMade: 3 }).amount).toBe(2999)
    expect(planPriceFor('professional', {})).toEqual({ amount: 5999, baseAmount: 5999, discountPercent: 0, seats: 1, perSeatAmount: 5999 })
  })
})

describe('PayHero config', () => {
  it('is off by default and builds Basic auth from username/password', () => {
    expect(getPayHeroConfig({}).enabled).toBe(false)
    const config = getPayHeroConfig(env)
    expect(config.enabled).toBe(true)
    expect(config.authToken).toBe(Buffer.from('api-user:api-pass').toString('base64'))
    expect(config.channelId).toBe(133)
    expect(payHeroConfigured(env)).toBe(true)
    expect(payHeroConfigured({ PAYHERO_BILLING_ENABLED: 'true' })).toBe(false)
  })

  it('accepts a copied Basic token instead of the pair', () => {
    expect(getPayHeroConfig({ PAYHERO_API_TOKEN: 'tok123' }).authToken).toBe('tok123')
  })

  it('normalises and masks Kenyan numbers in PayHero local format', () => {
    expect(toPayHeroPhone('+254 712 345 678')).toBe('0712345678')
    expect(toPayHeroPhone('0712345678')).toBe('0712345678')
    expect(toPayHeroPhone('0201234567')).toBeNull()
    expect(maskPhone('0712345678')).toBe('0712***678')
    expect(sameKenyanPhone('+254712345678', '0712 345 678')).toBe(true)
    expect(sameKenyanPhone('0712345678', '0722345678')).toBe(false)
  })

  it('matches published fee bands for the plan prices', () => {
    expect(payHeroFeeForAmount(1499)).toBe(15)
    expect(payHeroFeeForAmount(2999)).toBe(25)
    expect(payHeroFeeForAmount(5999)).toBe(40)
    expect(payHeroFeeForAmount(1199)).toBe(15)
  })
})

describe('PayHero API client', () => {
  it('initiates an STK push with the documented payload', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ success: true, status: 'QUEUED', reference: 'E8UWT7CLUW', CheckoutRequestID: 'ws_CO_1' }))
    const result = await initiateStkPush(
      { amount: 2999, phoneNumber: '+254712345678', externalReference: 'pos-ph-1', customerName: 'Test', callbackUrl: 'https://example.com/callback' },
      { env, fetchImpl: fetchImpl as unknown as typeof fetch },
    )
    expect(result).toEqual({ success: true, status: 'QUEUED', reference: 'E8UWT7CLUW', checkoutRequestId: 'ws_CO_1' })
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://backend.payhero.co.ke/api/v2/payments')
    expect(JSON.parse(String(init.body))).toEqual({
      amount: 2999, phone_number: '0712345678', channel_id: 133, provider: 'm-pesa',
      external_reference: 'pos-ph-1', customer_name: 'Test', callback_url: 'https://example.com/callback',
    })
    expect((init.headers as Record<string, string>).Authorization).toBe(`Basic ${Buffer.from('api-user:api-pass').toString('base64')}`)
  })

  it('reads transaction status and service wallet balance', async () => {
    const statusFetch = vi.fn(async () => jsonResponse({
      status: 'SUCCESS', success: true, amount: 2999, phone_number: '0712345678',
      external_reference: 'pos-ph-1', provider_reference: 'UL3PB4DAYY', reference: 'UL3PB4DAYY', CheckoutRequestID: '',
    }))
    const status = await getTransactionStatus('E8UWT7CLUW', { env, fetchImpl: statusFetch as unknown as typeof fetch })
    expect(status).toMatchObject({ status: 'SUCCESS', success: true, amount: 2999, externalReference: 'pos-ph-1', providerReference: 'UL3PB4DAYY' })

    const walletFetch = vi.fn(async () => jsonResponse({ wallet_type: 'service_wallet', currency: 'KES', available_balance: 15101.36 }))
    await expect(getServiceWalletBalance({ env, fetchImpl: walletFetch as unknown as typeof fetch }))
      .resolves.toEqual({ availableBalance: 15101.36, currency: 'KES', walletType: 'service_wallet' })
  })

  it('mock mode never calls the network and is refused in production', async () => {
    const fetchImpl = vi.fn()
    const mockEnv = { PAYHERO_BILLING_ENABLED: 'true', PAYHERO_TEST_MODE: 'true', NODE_ENV: 'test' }
    const stk = await initiateStkPush({ amount: 1499, phoneNumber: '0712345678', externalReference: 'pos-ph-mock', callbackUrl: 'https://example.com/cb' }, { env: mockEnv, fetchImpl: fetchImpl as unknown as typeof fetch })
    expect(stk.reference).toBe('mock-pos-ph-mock')
    expect(fetchImpl).not.toHaveBeenCalled()
    await expect(initiateStkPush(
      { amount: 1499, phoneNumber: '0712345678', externalReference: 'x', callbackUrl: 'https://example.com/cb' },
      { env: { ...mockEnv, NODE_ENV: 'production' }, fetchImpl: fetchImpl as unknown as typeof fetch },
    )).rejects.toThrow(/disabled in production/)
  })
})

describe('callback parsing', () => {
  it('parses the documented success and failure shapes', () => {
    const success = parsePayHeroCallback({
      status: true,
      response: { Source: '0793860811', Amount: 2999, MPESA_Reference: 'UL8PB50OHA', Transaction_Reference: 'UL8PB50OHA', User_Reference: 'pos-ph-1', channel_id: 133, fee: 25, ServiceWalletBalance: 1000 },
      sent_at: '2026-12-11T09:15:24Z',
    })
    expect(success).toMatchObject({ status: true, userReference: 'pos-ph-1', mpesaReference: 'UL8PB50OHA', amount: 2999, channelId: 133, fee: 25 })

    const failure = parsePayHeroCallback({ status: false, response: { Source: '0708344101', Amount: 500, MPESA_Reference: '', Transaction_Reference: '', User_Reference: 'pos-ph-2', woocommerce_payment_status: 'completed' } })
    expect(failure?.status).toBe(false)
    expect(failure?.mpesaReference).toBeNull()
    expect(parsePayHeroCallback('nope')).toBeNull()
  })

  it('supports an optional callback shared secret', () => {
    const secretEnv = { PAYHERO_CALLBACK_SECRET: 's3cret' }
    expect(buildCallbackUrl('https://app.example.com', secretEnv)).toBe('https://app.example.com/api/billing/payhero/callback?secret=s3cret')
    expect(callbackSecretMatches('s3cret', secretEnv)).toBe(true)
    expect(callbackSecretMatches('wrong', secretEnv)).toBe(false)
    expect(callbackSecretMatches(null, {})).toBe(false) // PR-D: fail closed without a secret
    // A stale PAYHERO_CALLBACK_URL must never override the canonical route.
    expect(buildCallbackUrl('https://prospect.alghahim.co.ke', { PAYHERO_CALLBACK_URL: 'https://prospect.alghahim.co.ke/pay/callback' }))
      .toBe('https://prospect.alghahim.co.ke/api/billing/payhero/callback')
  })
})

describe('subscription state resolution', () => {
  const now = new Date('2026-12-11T12:00:00Z')
  it('keeps an active plan, then grace, then read-only without deleting data', () => {
    const sub = { plan: 'growth', status: 'active', current_period_end: '2026-12-20T00:00:00Z' }
    expect(resolveSubscription(sub, now)).toMatchObject({ tier: 'growth', state: 'active', readOnly: false })
    expect(resolveSubscription({ ...sub, current_period_end: '2026-12-10T00:00:00Z' }, now)).toMatchObject({ tier: 'growth', state: 'grace', readOnly: false })
    expect(resolveSubscription({ ...sub, current_period_end: '2026-11-20T00:00:00Z' }, now)).toMatchObject({ tier: 'free', state: 'read_only', readOnly: true })
  })

  it('resolves pilot trial and expiry', () => {
    const trial = { plan: 'growth', status: 'trial', current_period_end: '2027-01-08T00:00:00Z', trial_ends_at: '2027-01-08T00:00:00Z' }
    expect(resolveSubscription(trial, now)).toMatchObject({ tier: 'growth', state: 'trial' })
    expect(resolveSubscription({ ...trial, current_period_end: '2026-12-01T00:00:00Z', trial_ends_at: '2026-12-01T00:00:00Z' }, now).state).toBe('read_only')
  })

  it('warns at 80% and hard-stops at 100%', () => {
    expect(usageLevel(399, 500).level).toBe('ok')
    expect(usageLevel(400, 500)).toEqual({ percent: 80, level: 'warning' })
    expect(usageLevel(500, 500).level).toBe('at_limit')
    expect(usageLevel(9999, null).level).toBe('ok')
  })
})
