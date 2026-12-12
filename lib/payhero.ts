import { createHash, timingSafeEqual } from 'node:crypto'
import { normalizeKenyanMobile } from '@/lib/phone'

/**
 * PayHero (Pay Hero Kenya) M-Pesa client.
 *
 * Official docs (verified 11 Dec 2026):
 * - Authorization: https://docs.payhero.co.ke/docs/authorization
 * - STK push:      https://docs.payhero.co.ke/docs/post-initiate-mpesa-stk-push-request
 * - Callback:      https://docs.payhero.co.ke/docs/payment-callback
 * - Status:        https://docs.payhero.co.ke/docs/get-transaction-status
 * - Wallet:        https://docs.payhero.co.ke/docs/get-service-wallet-balance
 * - Fees:          https://docs.payhero.co.ke/docs/get-transaction-fees
 * - Introduction:  https://docs.payhero.co.ke/docs/introduction-pay-hero-developer-apis
 *
 * The public docs describe no callback signature/HMAC. Callbacks are
 * therefore treated as hints only: activation always re-verifies through
 * the authenticated transaction-status endpoint and matches amount, phone
 * and external reference against the stored payment intent.
 */

export const PAYHERO_DOCS = {
  authorization: 'https://docs.payhero.co.ke/docs/authorization',
  stkPush: 'https://docs.payhero.co.ke/docs/post-initiate-mpesa-stk-push-request',
  callback: 'https://docs.payhero.co.ke/docs/payment-callback',
  transactionStatus: 'https://docs.payhero.co.ke/docs/get-transaction-status',
  serviceWallet: 'https://docs.payhero.co.ke/docs/get-service-wallet-balance',
  transactionFees: 'https://docs.payhero.co.ke/docs/get-transaction-fees',
  introduction: 'https://docs.payhero.co.ke/docs/introduction-pay-hero-developer-apis',
} as const

type Env = Record<string, string | undefined>

export type PayHeroConfig = {
  enabled: boolean
  testMode: boolean
  baseUrl: string
  authToken: string | null
  channelId: number | null
  callbackUrl: string | null
  callbackSecret: string | null
  lowFloatThresholdKes: number
}

function truthy(value: string | undefined) {
  return ['1', 'true', 'yes', 'on'].includes((value ?? '').trim().toLowerCase())
}

export function getPayHeroConfig(env: Env = process.env): PayHeroConfig {
  const username = env.PAYHERO_API_USERNAME?.trim()
  const password = env.PAYHERO_API_PASSWORD
  const token = env.PAYHERO_API_TOKEN?.trim()
  const authToken = token || (username && password ? Buffer.from(`${username}:${password}`).toString('base64') : null)
  const channelId = Number(env.PAYHERO_CHANNEL_ID)
  const threshold = Number(env.PAYHERO_LOW_FLOAT_THRESHOLD_KES)
  return {
    // Feature switch: OFF unless Wilson explicitly switches it on.
    enabled: truthy(env.PAYHERO_BILLING_ENABLED),
    testMode: truthy(env.PAYHERO_TEST_MODE),
    baseUrl: (env.PAYHERO_API_BASE_URL?.trim() || 'https://backend.payhero.co.ke').replace(/\/$/, ''),
    authToken,
    channelId: Number.isInteger(channelId) && channelId > 0 ? channelId : null,
    callbackUrl: env.PAYHERO_CALLBACK_URL?.trim() || null,
    callbackSecret: env.PAYHERO_CALLBACK_SECRET?.trim() || null,
    lowFloatThresholdKes: Number.isFinite(threshold) && threshold >= 0 ? threshold : 500,
  }
}

export function payHeroConfigured(env: Env = process.env) {
  const config = getPayHeroConfig(env)
  return config.testMode || Boolean(config.authToken && config.channelId)
}

/** Mock mode must never be able to activate plans in production. */
export function payHeroMockAllowed(env: Env = process.env) {
  return getPayHeroConfig(env).testMode && env.NODE_ENV !== 'production'
}

export class PayHeroError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) {
    super(message)
  }
}

export type StkPushResult = { success: boolean; status: string; reference: string; checkoutRequestId: string | null }
export type PayHeroTransactionStatus = {
  status: 'QUEUED' | 'SUCCESS' | 'FAILED' | string
  success: boolean
  amount: number | null
  phoneNumber: string | null
  externalReference: string | null
  providerReference: string | null
  reference: string | null
  checkoutRequestId: string | null
  transactionDate: string | null
  raw: Record<string, unknown>
}
export type ServiceWallet = { availableBalance: number; currency: string; walletType: string }

type FetchLike = typeof fetch

async function payHeroRequest<T>(path: string, init: RequestInit, config: PayHeroConfig, fetchImpl: FetchLike): Promise<T> {
  if (!config.authToken) throw new PayHeroError('PayHero is not configured. Add PAYHERO_API_USERNAME/PAYHERO_API_PASSWORD or PAYHERO_API_TOKEN.', 500)
  let response: Response
  try {
    response = await fetchImpl(`${config.baseUrl}${path}`, {
      ...init,
      headers: { Authorization: `Basic ${config.authToken}`, 'Content-Type': 'application/json', ...init.headers },
      cache: 'no-store',
    })
  } catch {
    throw new PayHeroError('Could not reach PayHero. Please try again.', 502)
  }
  const body = (await response.json().catch(() => null)) as Record<string, unknown> | null
  if (!response.ok || body?.error_code) {
    const message = typeof body?.error_message === 'string' ? body.error_message : typeof body?.message === 'string' ? body.message : `PayHero request failed with status ${response.status}.`
    throw new PayHeroError(message, response.status, typeof body?.error_code === 'string' ? body.error_code : undefined)
  }
  return body as T
}

/** PayHero examples use the local 07…/01… format. */
export function toPayHeroPhone(raw: string) {
  const normalized = normalizeKenyanMobile(raw)
  if (!normalized.ok) return null
  return `0${normalized.e164.slice(4)}`
}

export function maskPhone(raw: string | null | undefined) {
  const local = raw ? toPayHeroPhone(raw) : null
  if (!local) return null
  return `${local.slice(0, 4)}***${local.slice(-3)}`
}

export function sameKenyanPhone(a: string | null | undefined, b: string | null | undefined) {
  const left = a ? toPayHeroPhone(a) : null
  const right = b ? toPayHeroPhone(b) : null
  return Boolean(left && right && left === right)
}

export async function initiateStkPush(
  input: { amount: number; phoneNumber: string; externalReference: string; customerName?: string | null; callbackUrl: string },
  options: { env?: Env; fetchImpl?: FetchLike } = {},
): Promise<StkPushResult> {
  const env = options.env ?? process.env
  const config = getPayHeroConfig(env)
  const phone = toPayHeroPhone(input.phoneNumber)
  if (!phone) throw new PayHeroError('Enter a valid Kenyan M-Pesa number, for example 0712 345 678.', 400)
  if (!Number.isInteger(input.amount) || input.amount <= 0) throw new PayHeroError('Payment amount must be a whole number of shillings.', 400)

  if (config.testMode) {
    if (!payHeroMockAllowed(env)) throw new PayHeroError('PayHero test mode is disabled in production.', 500)
    return { success: true, status: 'QUEUED', reference: `mock-${input.externalReference}`, checkoutRequestId: `mock-checkout-${input.externalReference}` }
  }
  if (!config.channelId) throw new PayHeroError('PayHero is not configured. Add PAYHERO_CHANNEL_ID.', 500)

  const body = await payHeroRequest<Record<string, unknown>>('/api/v2/payments', {
    method: 'POST',
    body: JSON.stringify({
      amount: input.amount,
      phone_number: phone,
      channel_id: config.channelId,
      provider: 'm-pesa',
      external_reference: input.externalReference,
      ...(input.customerName ? { customer_name: input.customerName } : {}),
      callback_url: input.callbackUrl,
    }),
  }, config, options.fetchImpl ?? fetch)

  const reference = typeof body.reference === 'string' ? body.reference : ''
  if (body.success !== true || !reference) {
    throw new PayHeroError(typeof body.message === 'string' ? body.message : 'PayHero did not accept the payment request.', 502)
  }
  return {
    success: true,
    status: typeof body.status === 'string' ? body.status : 'QUEUED',
    reference,
    checkoutRequestId: typeof body.CheckoutRequestID === 'string' ? body.CheckoutRequestID : null,
  }
}

export async function getTransactionStatus(reference: string, options: { env?: Env; fetchImpl?: FetchLike } = {}): Promise<PayHeroTransactionStatus> {
  const env = options.env ?? process.env
  const config = getPayHeroConfig(env)
  if (config.testMode) {
    if (!payHeroMockAllowed(env)) throw new PayHeroError('PayHero test mode is disabled in production.', 500)
    const externalReference = reference.startsWith('mock-') ? reference.slice(5) : reference
    return {
      status: 'SUCCESS', success: true, amount: null, phoneNumber: null,
      externalReference, providerReference: `MOCK${createHash('sha256').update(reference).digest('hex').slice(0, 8).toUpperCase()}`,
      reference, checkoutRequestId: null, transactionDate: new Date().toISOString(), raw: { mock: true },
    }
  }
  const body = await payHeroRequest<Record<string, unknown>>(`/api/v2/transaction-status?reference=${encodeURIComponent(reference)}`, { method: 'GET' }, config, options.fetchImpl ?? fetch)
  return {
    status: typeof body.status === 'string' ? body.status : 'QUEUED',
    success: body.success === true,
    amount: typeof body.amount === 'number' ? body.amount : null,
    phoneNumber: typeof body.phone_number === 'string' ? body.phone_number : null,
    externalReference: typeof body.external_reference === 'string' ? body.external_reference : null,
    providerReference: typeof body.provider_reference === 'string' && body.provider_reference ? body.provider_reference : typeof body.third_party_reference === 'string' ? body.third_party_reference : null,
    reference: typeof body.reference === 'string' ? body.reference : null,
    checkoutRequestId: typeof body.CheckoutRequestID === 'string' ? body.CheckoutRequestID : null,
    transactionDate: typeof body.transaction_date === 'string' ? body.transaction_date : null,
    raw: body,
  }
}

export async function getServiceWalletBalance(options: { env?: Env; fetchImpl?: FetchLike } = {}): Promise<ServiceWallet> {
  const env = options.env ?? process.env
  const config = getPayHeroConfig(env)
  if (config.testMode) {
    if (!payHeroMockAllowed(env)) throw new PayHeroError('PayHero test mode is disabled in production.', 500)
    return { availableBalance: 2000, currency: 'KES', walletType: 'service_wallet' }
  }
  const body = await payHeroRequest<Record<string, unknown>>('/api/v2/wallets?wallet_type=service_wallet', { method: 'GET' }, config, options.fetchImpl ?? fetch)
  return {
    availableBalance: typeof body.available_balance === 'number' ? body.available_balance : 0,
    currency: typeof body.currency === 'string' ? body.currency : 'KES',
    walletType: typeof body.wallet_type === 'string' ? body.wallet_type : 'service_wallet',
  }
}

export type PayHeroCallback = {
  status: boolean
  userReference: string | null
  transactionReference: string | null
  mpesaReference: string | null
  amount: number | null
  source: string | null
  channelId: number | null
  fee: number | null
  serviceWalletBalance: number | null
  transactionDate: string | null
  raw: Record<string, unknown>
}

export function parsePayHeroCallback(payload: unknown): PayHeroCallback | null {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return null
  const root = payload as Record<string, unknown>
  const response = typeof root.response === 'object' && root.response !== null ? (root.response as Record<string, unknown>) : {}
  const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : null)
  const number = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null)
  return {
    status: root.status === true,
    userReference: text(response.User_Reference),
    transactionReference: text(response.Transaction_Reference),
    mpesaReference: text(response.MPESA_Reference),
    amount: number(response.Amount),
    source: text(response.Source),
    channelId: number(response.channel_id),
    fee: number(response.fee),
    serviceWalletBalance: number(response.ServiceWalletBalance),
    transactionDate: text(response.Transaction_Date),
    raw: root,
  }
}

/**
 * Optional shared-secret check for the callback URL. PayHero documents no
 * signature, so when PAYHERO_CALLBACK_SECRET is set we append it to the
 * callback URL we hand PayHero and require it back. Status-API verification
 * remains the real proof of payment either way.
 */
export function callbackSecretMatches(provided: string | null, env: Env = process.env) {
  const secret = getPayHeroConfig(env).callbackSecret
  // Security PR-D: fail closed. Without PAYHERO_CALLBACK_SECRET the
  // callback route refuses everything; status polling/reconciliation
  // still activates verified payments. Set the secret in Vercel
  // (all environments) before/with this merge.
  if (!secret) return false
  if (!provided) return false
  const a = Buffer.from(provided)
  const b = Buffer.from(secret)
  return a.length === b.length && timingSafeEqual(a, b)
}

export function buildCallbackUrl(origin: string, env: Env = process.env) {
  const config = getPayHeroConfig(env)
  // Always hand PayHero the canonical callback route on this deployment,
  // per request. PAYHERO_CALLBACK_URL / the PayHero profile callback are
  // deliberately NOT used: a stale value (e.g. /pay/callback, which
  // redirects to login) would silently swallow payment callbacks. The
  // route is public in proxy.ts and verifies via the status API.
  const base = `${origin.replace(/\/$/, '')}/api/billing/payhero/callback`
  if (!config.callbackSecret) return base
  const url = new URL(base)
  url.searchParams.set('secret', config.callbackSecret)
  return url.toString()
}

/** Published PayHero fee bands (docs/get-transaction-fees, verified 11 Dec 2026). */
const FEE_BANDS: [number, number, number][] = [
  [1, 10, 0], [11, 49, 1], [50, 499, 6], [500, 999, 10], [1000, 1499, 15],
  [1500, 2499, 20], [2500, 3499, 25], [3500, 4999, 30], [5000, 7499, 40],
  [7500, 9999, 45], [10000, 14999, 50], [15000, 19999, 55], [20000, 34999, 80],
  [35000, 49999, 105], [50000, 149999, 130], [150000, 249999, 160],
  [250000, 349999, 195], [350000, 549999, 230], [550000, 749999, 275], [750000, 999999, 320],
]

export function payHeroFeeForAmount(amount: number): number | null {
  const band = FEE_BANDS.find(([from, to]) => amount >= from && amount <= to)
  return band ? band[2] : null
}
