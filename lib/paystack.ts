import { createHmac, timingSafeEqual } from 'node:crypto'

const PAYSTACK_API = 'https://api.paystack.co'

export const BILLING_CURRENCY = 'KES'

export type PlanKey = 'starter' | 'growth' | 'professional'

export type PlanDefinition = {
  key: PlanKey
  name: string
  paystackName: string
  monthlyPrice: number
  tagline: string
  features: string[]
}

export const PLANS: Record<PlanKey, PlanDefinition> = {
  starter: {
    key: 'starter',
    name: 'Starter',
    paystackName: 'Starter Plan',
    monthlyPrice: 999,
    tagline: 'For a single founder testing outbound.',
    features: ['1 user seat', 'Up to 500 saved prospects', 'AI outreach drafts', 'Email campaigns through your SMTP', 'Workspace assistant'],
  },
  growth: {
    key: 'growth',
    name: 'Growth',
    paystackName: 'Growth Plan',
    monthlyPrice: 2999,
    tagline: 'For small sales teams running weekly campaigns.',
    features: ['Everything in Starter', 'Up to 5 user seats', 'Up to 5,000 saved prospects', '2,000 SMS per month to Kenya', 'Team task assignment', 'Daily AI briefings'],
  },
  professional: {
    key: 'professional',
    name: 'Professional',
    paystackName: 'Professional',
    monthlyPrice: 7999,
    tagline: 'For agencies and multi-team organizations.',
    features: ['Everything in Growth', 'Up to 25 user seats', 'Unlimited saved prospects', '10,000 SMS per month', 'Up to 5 workspaces', 'Priority support'],
  },
}

export function isPlanKey(value: unknown): value is PlanKey {
  return typeof value === 'string' && Object.hasOwn(PLANS, value)
}

export function toSubunit(amount: number) {
  return Math.round(amount * 100)
}

export class PaystackError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

export function paystackConfigured() {
  return Boolean(process.env.PAYSTACK_SECRET_KEY)
}

function secretKey() {
  const key = process.env.PAYSTACK_SECRET_KEY
  if (!key) throw new PaystackError('Paystack is not configured. Add PAYSTACK_SECRET_KEY.', 500)
  return key
}

async function paystack<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${PAYSTACK_API}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${secretKey()}`, 'Content-Type': 'application/json', ...init.headers },
    cache: 'no-store',
  })
  const body = (await response.json().catch(() => null)) as { status?: boolean; message?: string; data?: T } | null
  if (!response.ok || !body?.status) {
    throw new PaystackError(body?.message ?? `Paystack request failed with status ${response.status}.`, response.status)
  }
  return body.data as T
}

type PaystackPlan = { id: number; name: string; plan_code: string; amount: number; currency: string; interval: string }

const planCodeCache = new Map<PlanKey, { id: number; code: string }>()

export async function ensurePlan(key: PlanKey) {
  const cached = planCodeCache.get(key)
  if (cached) return cached
  const plan = PLANS[key]
  const amount = toSubunit(plan.monthlyPrice)
  const existing = await paystack<PaystackPlan[]>('/plan?perPage=100')
  const match = existing.find((item) => item.name.trim().toLowerCase() === plan.paystackName.toLowerCase() && item.amount === amount && item.currency === BILLING_CURRENCY && item.interval === 'monthly')
  const resolved = match ?? (await paystack<PaystackPlan>('/plan', {
    method: 'POST',
    body: JSON.stringify({ name: plan.paystackName, interval: 'monthly', amount, currency: BILLING_CURRENCY }),
  }))
  const entry = { id: resolved.id, code: resolved.plan_code }
  planCodeCache.set(key, entry)
  return entry
}

export async function initializeSubscriptionCheckout(input: { email: string; planCode: string; amount: number; reference: string; callbackUrl: string; metadata: Record<string, string> }) {
  return paystack<{ authorization_url: string; access_code: string; reference: string }>('/transaction/initialize', {
    method: 'POST',
    body: JSON.stringify({
      email: input.email,
      amount: String(input.amount),
      currency: BILLING_CURRENCY,
      plan: input.planCode,
      reference: input.reference,
      callback_url: input.callbackUrl,
      metadata: JSON.stringify(input.metadata),
    }),
  })
}

export type VerifiedTransaction = {
  status: string
  reference: string
  amount: number
  currency: string
  customer: { id: number; customer_code: string; email: string }
  plan_object?: { id?: number; plan_code?: string } | null
}

export async function verifyTransaction(reference: string) {
  return paystack<VerifiedTransaction>(`/transaction/verify/${encodeURIComponent(reference)}`)
}

type PaystackSubscription = { subscription_code: string; email_token: string; status: string; next_payment_date: string | null; plan?: { id?: number } }

export async function findCustomerSubscription(customerId: number, planId: number) {
  const subscriptions = await paystack<PaystackSubscription[]>(`/subscription?customer=${customerId}&plan=${planId}&perPage=10`)
  return subscriptions.find((item) => item.status === 'active') ?? subscriptions[0] ?? null
}

export async function getSubscriptionManageLink(subscriptionCode: string) {
  const data = await paystack<{ link: string }>(`/subscription/${encodeURIComponent(subscriptionCode)}/manage/link`)
  return data.link
}

export function isValidPaystackSignature(rawBody: string, signature: string | null) {
  if (!signature) return false
  const expected = createHmac('sha512', secretKey()).update(rawBody).digest('hex')
  const provided = Buffer.from(signature, 'utf8')
  const computed = Buffer.from(expected, 'utf8')
  return provided.length === computed.length && timingSafeEqual(provided, computed)
}
