/**
 * Single source of truth for Prospect OS plan pricing and limits.
 *
 * Wilson's final pricing decision is still pending. The values below are the
 * recommended defaults from the 11 Dec 2026 billing pack; change them here
 * and every surface (pricing page, Billing tab, checkout, entitlements,
 * admin) follows. Prices are PER SEAT (per team member) per 30 days, in KES (Wilson, 12 Dec 2026).
 */
export const BILLING_CURRENCY = 'KES'

export type PlanKey = 'starter' | 'growth' | 'professional'
export type Tier = 'free' | PlanKey

export type PlanLimits = {
  seats: number
  workspaces: number
  /** Saved prospects / contacts. null = unlimited. */
  contacts: number | null
  /** Sequences a workspace may keep. null = unlimited. */
  sequences: number | null
  monthlySms: number
  /** Prospect searches per day. */
  searchesPerDay: number
  /** Distinct dataset records whose contact details may be revealed per day. */
  revealsPerDay: number
  /** Saved-prospect rows that may be exported per day. */
  exportsPerDay: number
  /** Sequence emails sent per 30 days (legacy display; gate uses emailSendsPerMonth). */
  sequenceSendsPerMonth: number
  /** All outreach email (draft/campaign/Gmail/Outlook/sequence) per day. */
  emailSendsPerDay: number
  /** All outreach email per rolling 30 days. */
  emailSendsPerMonth: number
  /** Paid AI generations (draft/focus/briefing) per day. */
  aiRequestsPerDay: number
  /** Hunter decision-maker lookups (cache misses) per day. */
  hunterLookupsPerDay: number
  /** Twilio outbound calls per day. */
  twilioCallsPerDay: number
  /** CSV rows confirmed-imported per day. */
  importRowsPerDay: number
  sms: boolean
  briefings: boolean
  teamTasks: boolean
}

export type PlanDefinition = {
  key: PlanKey
  name: string
  /** Legacy Paystack plan name, kept so existing Paystack plans still match. */
  paystackName: string
  monthlyPrice: number
  tagline: string
  features: string[]
  limits: PlanLimits
}

export const PLANS: Record<PlanKey, PlanDefinition> = {
  starter: {
    key: 'starter',
    name: 'Starter',
    paystackName: 'Starter Plan',
    monthlyPrice: 1499,
    tagline: 'For a single founder testing outbound.',
    features: ['1 team member included in seat count', 'Up to 500 saved prospects', 'Up to 5 sequences', 'AI outreach drafts', '50 prospect searches per day', '100 contact reveals per day', '500 email sends per 30 days (50/day)', 'Email campaigns through your SMTP', 'Workspace assistant'],
    limits: { seats: 1, workspaces: 1, contacts: 500, sequences: 5, monthlySms: 0, searchesPerDay: 50, revealsPerDay: 100, exportsPerDay: 100, sequenceSendsPerMonth: 500, emailSendsPerDay: 50, emailSendsPerMonth: 500, aiRequestsPerDay: 25, hunterLookupsPerDay: 5, twilioCallsPerDay: 5, importRowsPerDay: 500, sms: false, briefings: false, teamTasks: false },
  },
  growth: {
    key: 'growth',
    name: 'Growth',
    paystackName: 'Growth Plan',
    monthlyPrice: 2999,
    tagline: 'For small sales teams running weekly campaigns.',
    features: ['Everything in Starter', 'Up to 5 team members (priced per seat)', 'Up to 5,000 saved prospects', 'Up to 20 sequences', '2,000 SMS per month to Kenya', '250 prospect searches per day', '500 contact reveals per day', '5,000 email sends per 30 days (250/day)', 'Team task assignment', 'Daily AI briefings'],
    limits: { seats: 5, workspaces: 1, contacts: 5000, sequences: 20, monthlySms: 2000, searchesPerDay: 250, revealsPerDay: 500, exportsPerDay: 500, sequenceSendsPerMonth: 5000, emailSendsPerDay: 250, emailSendsPerMonth: 5000, aiRequestsPerDay: 100, hunterLookupsPerDay: 25, twilioCallsPerDay: 25, importRowsPerDay: 5000, sms: true, briefings: true, teamTasks: true },
  },
  professional: {
    key: 'professional',
    name: 'Professional',
    paystackName: 'Professional',
    monthlyPrice: 5999,
    tagline: 'For agencies and multi-team organizations.',
    features: ['Everything in Growth', 'Up to 25 team members (priced per seat)', 'Unlimited saved prospects', 'Up to 100 sequences', '10,000 SMS per month', '1,000 prospect searches per day', '2,000 contact reveals per day', '25,000 email sends per 30 days (1,000/day)', 'Up to 5 workspaces', 'Priority support'],
    limits: { seats: 25, workspaces: 5, contacts: null, sequences: 100, monthlySms: 10000, searchesPerDay: 1000, revealsPerDay: 2000, exportsPerDay: 1000, sequenceSendsPerMonth: 25000, emailSendsPerDay: 1000, emailSendsPerMonth: 25000, aiRequestsPerDay: 500, hunterLookupsPerDay: 100, twilioCallsPerDay: 100, importRowsPerDay: 10000, sms: true, briefings: true, teamTasks: true },
  },
}

export const FREE_LIMITS: PlanLimits = { seats: 1, workspaces: 1, contacts: 25, sequences: 1, monthlySms: 0, searchesPerDay: 10, revealsPerDay: 25, exportsPerDay: 25, sequenceSendsPerMonth: 50, emailSendsPerDay: 10, emailSendsPerMonth: 50, aiRequestsPerDay: 5, hunterLookupsPerDay: 0, twilioCallsPerDay: 0, importRowsPerDay: 25, sms: false, briefings: false, teamTasks: false }

export const BILLING_CONFIG = {
  /** Free pilot length and the plan whose limits apply during it. */
  pilotDays: 28,
  pilotPlan: 'growth' as PlanKey,
  /** Founding offer hooks: first N paying workspaces. */
  founding: { maxWorkspaces: 10, discountPercent: 20, discountMonths: 3, priceLockMonths: 12 },
  /** Paid period length in days (Wilson, 11 Dec 2026: paid every 30 days). */
  cycleDays: 30,
  /** Annual billing: pay 10x the 30-day price for 365 days (2 months free). Wilson to confirm. */
  annualMultiplier: 10,
  annualDays: 365,
  /** Full access continues this many days after the due date, then suspended. */
  graceDays: 2,
  /** Renewal reminder offsets in days before period end. */
  reminderDays: [5, 2, 0] as const,
  /** Usage soft-warning threshold. Hard stop is always 100%. */
  softWarnPercent: 80,
  /** A payment intent with no final status after this long is expired. */
  intentExpiryMinutes: 30,
} as const

export function isPlanKey(value: unknown): value is PlanKey {
  return typeof value === 'string' && Object.hasOwn(PLANS, value)
}

/** Amounts in billing_transactions are stored in subunits (cents). */
export function toSubunit(amount: number) {
  return Math.round(amount * 100)
}

export function fromSubunit(amount: number) {
  return amount / 100
}

/**
 * Price a workspace actually pays for a plan in a given month, applying the
 * founding discount while it lasts. Rounded to whole KES because PayHero
 * STK amounts are integers.
 */
export type BillingPeriod = 'monthly' | 'annual'
export function planPriceFor(plan: PlanKey, options: { founding?: boolean; foundingPaymentsMade?: number; period?: BillingPeriod; seats?: number } = {}) {
  // Per-seat pricing (Wilson, 12 Dec 2026): monthlyPrice is the price for
  // ONE team member. seats defaults to 1 so display surfaces show the
  // per-seat price; checkout passes the workspace member count.
  const seats = Math.max(1, Math.floor(options.seats ?? 1))
  const base = PLANS[plan].monthlyPrice * seats * (options.period === 'annual' ? BILLING_CONFIG.annualMultiplier : 1)
  const discounted = Boolean(options.founding) && (options.foundingPaymentsMade ?? 0) < BILLING_CONFIG.founding.discountMonths
  if (!discounted) return { amount: base, baseAmount: base, discountPercent: 0, seats, perSeatAmount: PLANS[plan].monthlyPrice }
  // Discount the 30-day price first, then apply the annual multiplier, so the
  // charged annual founding price matches the displayed one (Starter
  // KES 1,199 x 10 = 11,990, not round(14,990 x 0.8) = 11,992).
  const monthlyDiscounted = Math.round(PLANS[plan].monthlyPrice * (1 - BILLING_CONFIG.founding.discountPercent / 100))
  const amount = monthlyDiscounted * seats * (options.period === 'annual' ? BILLING_CONFIG.annualMultiplier : 1)
  return { amount, baseAmount: base, discountPercent: BILLING_CONFIG.founding.discountPercent, seats, perSeatAmount: monthlyDiscounted }
}

export function addMonths(date: Date, months: number) {
  const next = new Date(date)
  const day = next.getUTCDate()
  next.setUTCDate(1)
  next.setUTCMonth(next.getUTCMonth() + months)
  const lastDay = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate()
  next.setUTCDate(Math.min(day, lastDay))
  return next
}

export function addDays(date: Date, days: number) {
  return new Date(date.getTime() + days * 86_400_000)
}
