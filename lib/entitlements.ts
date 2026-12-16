import { NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { BILLING_CONFIG, FREE_LIMITS, PLANS, addDays, type PlanKey, type Tier } from '@/lib/billing-plans'

export type { Tier }

export type Entitlements = {
  tier: Tier
  label: string
  seats: number
  workspaces: number
  savedLeads: number | null
  contacts: number | null
  sequences: number | null
  monthlySms: number
  searchesPerDay: number
  revealsPerDay: number
  exportsPerDay: number
  sequenceSendsPerMonth: number
  emailSendsPerDay: number
  emailSendsPerMonth: number
  aiRequestsPerDay: number
  hunterLookupsPerDay: number
  twilioCallsPerDay: number
  importRowsPerDay: number
  sms: boolean
  briefings: boolean
  teamTasks: boolean
}

function entitlementsFor(tier: Tier): Entitlements {
  const limits = tier === 'free' ? FREE_LIMITS : PLANS[tier].limits
  return {
    tier,
    label: tier === 'free' ? 'Free' : PLANS[tier].name,
    seats: limits.seats,
    workspaces: limits.workspaces,
    savedLeads: limits.contacts,
    contacts: limits.contacts,
    sequences: limits.sequences,
    monthlySms: limits.monthlySms,
    searchesPerDay: limits.searchesPerDay,
    revealsPerDay: limits.revealsPerDay,
    exportsPerDay: limits.exportsPerDay,
    sequenceSendsPerMonth: limits.sequenceSendsPerMonth,
    emailSendsPerDay: limits.emailSendsPerDay,
    emailSendsPerMonth: limits.emailSendsPerMonth,
    aiRequestsPerDay: limits.aiRequestsPerDay,
    hunterLookupsPerDay: limits.hunterLookupsPerDay,
    twilioCallsPerDay: limits.twilioCallsPerDay,
    importRowsPerDay: limits.importRowsPerDay,
    sms: limits.sms,
    briefings: limits.briefings,
    teamTasks: limits.teamTasks,
  }
}

export const ENTITLEMENTS: Record<Tier, Entitlements> = {
  free: entitlementsFor('free'),
  starter: entitlementsFor('starter'),
  growth: entitlementsFor('growth'),
  professional: entitlementsFor('professional'),
}

const TIER_RANK: Tier[] = ['free', 'starter', 'growth', 'professional']

export type SubscriptionRow = {
  plan: string
  status: string
  current_period_end: string | null
  current_period_start?: string | null
  trial_ends_at?: string | null
  grace_ends_at?: string | null
  provider?: string | null
  paid_seats?: number | null
  billing_period?: string | null
  founding_offer?: boolean | null
  founding_payments_made?: number | null
}

export type BillingState = 'free' | 'trial' | 'active' | 'grace' | 'read_only' | 'attention' | 'non_renewing'

export type ResolvedSubscription = {
  tier: Tier
  state: BillingState
  /** True once grace has passed: data stays visible/exportable, writes pause. */
  readOnly: boolean
  /** Suspended = grace passed unpaid (Wilson, 11 Dec 2026). Same as readOnly. */
  suspended: boolean
  periodEnd: string | null
  graceEndsAt: string | null
  trialEndsAt: string | null
}

const PAID_STATUSES = new Set(['active', 'attention', 'non-renewing', 'trial', 'trialing', 'grace', 'past_due', 'read_only'])

/**
 * Resolve what a subscription row means right now. PayHero has no
 * auto-recurring charge, so an active plan whose period has ended enters
 * the 2-day grace window automatically, then read-only. Data is never
 * deleted for non-payment; paying reactivates immediately.
 */
export function resolveSubscription(subscription: SubscriptionRow | null, now = new Date()): ResolvedSubscription {
  const empty: ResolvedSubscription = { tier: 'free', state: 'free', readOnly: false, suspended: false, periodEnd: null, graceEndsAt: null, trialEndsAt: null }
  if (!subscription || !(subscription.plan in PLANS) || !PAID_STATUSES.has(subscription.status)) return empty
  const plan = subscription.plan as PlanKey
  const periodEnd = subscription.current_period_end ? new Date(subscription.current_period_end) : null
  const trialEndsAt = subscription.trial_ends_at ?? null

  if (subscription.status === 'trial' || subscription.status === 'trialing') {
    const trialEnd = trialEndsAt ? new Date(trialEndsAt) : periodEnd
    if (trialEnd && trialEnd < now) {
      const graceEnd = addDays(trialEnd, BILLING_CONFIG.graceDays)
      if (now <= graceEnd) return { tier: plan, state: 'grace', readOnly: false, suspended: false, periodEnd: trialEnd.toISOString(), graceEndsAt: graceEnd.toISOString(), trialEndsAt }
      return { tier: 'free', state: 'read_only', readOnly: true, suspended: true, periodEnd: trialEnd.toISOString(), graceEndsAt: graceEnd.toISOString(), trialEndsAt }
    }
    // M9: a trial with no end date must not run forever — cap it at
    // 28 days from period start, and fail closed if neither is known.
    if (!trialEnd) {
      const start = subscription.current_period_start ? new Date(subscription.current_period_start) : null
      if (!start || addDays(start, 28) < now) return { tier: 'free', state: 'read_only', readOnly: true, suspended: true, periodEnd: null, graceEndsAt: null, trialEndsAt }
      return { tier: plan, state: 'trial', readOnly: false, suspended: false, periodEnd: addDays(start, 28).toISOString(), graceEndsAt: null, trialEndsAt }
    }
    return { tier: plan, state: 'trial', readOnly: false, suspended: false, periodEnd: periodEnd?.toISOString() ?? trialEndsAt, graceEndsAt: null, trialEndsAt }
  }

  if (subscription.status === 'non-renewing') {
    if (periodEnd && periodEnd < now) return { tier: 'free', state: 'free', readOnly: false, suspended: false, periodEnd: periodEnd.toISOString(), graceEndsAt: null, trialEndsAt }
    if (!periodEnd) return { tier: 'free', state: 'read_only', readOnly: true, suspended: true, periodEnd: null, graceEndsAt: null, trialEndsAt }
    return { tier: plan, state: 'non_renewing', readOnly: false, suspended: false, periodEnd: periodEnd.toISOString(), graceEndsAt: null, trialEndsAt }
  }

  if (subscription.status === 'attention') {
    // M9: attention is a payment problem, not a lifetime pass — it ends
    // at grace_ends_at, else period end + grace, else it is suspended.
    const attentionEnd = subscription.grace_ends_at ? new Date(subscription.grace_ends_at) : periodEnd ? addDays(periodEnd, BILLING_CONFIG.graceDays) : null
    if (!attentionEnd || now > attentionEnd) return { tier: 'free', state: 'read_only', readOnly: true, suspended: true, periodEnd: periodEnd?.toISOString() ?? null, graceEndsAt: attentionEnd?.toISOString() ?? null, trialEndsAt }
    return { tier: plan, state: 'attention', readOnly: false, suspended: false, periodEnd: periodEnd?.toISOString() ?? null, graceEndsAt: attentionEnd.toISOString(), trialEndsAt }
  }
  if (subscription.status === 'read_only') {
    // M9: an explicit read_only status suspends even with a future end.
    return { tier: 'free', state: 'read_only', readOnly: true, suspended: true, periodEnd: periodEnd?.toISOString() ?? null, graceEndsAt: subscription.grace_ends_at ?? null, trialEndsAt }
  }

  // active / grace / past_due / read_only: derive from the period end so a
  // missed renewal degrades gracefully even if no job has run yet.
  if (!periodEnd) {
    // M9: active with no period end caps at period start + 31 days;
    // with no start either it cannot be verified, so it suspends.
    const start = subscription.current_period_start ? new Date(subscription.current_period_start) : null
    if (!start || addDays(start, 31) < now) return { tier: 'free', state: 'read_only', readOnly: true, suspended: true, periodEnd: null, graceEndsAt: null, trialEndsAt }
    return { tier: plan, state: 'active', readOnly: false, suspended: false, periodEnd: addDays(start, 31).toISOString(), graceEndsAt: null, trialEndsAt }
  }
  if (periodEnd >= now) {
    return { tier: plan, state: 'active', readOnly: false, suspended: false, periodEnd: periodEnd.toISOString(), graceEndsAt: null, trialEndsAt }
  }
  const graceEnd = subscription.grace_ends_at ? new Date(subscription.grace_ends_at) : addDays(periodEnd, BILLING_CONFIG.graceDays)
  if (now <= graceEnd) return { tier: plan, state: 'grace', readOnly: false, suspended: false, periodEnd: periodEnd.toISOString(), graceEndsAt: graceEnd.toISOString(), trialEndsAt }
  return { tier: 'free', state: 'read_only', readOnly: true, suspended: true, periodEnd: periodEnd.toISOString(), graceEndsAt: graceEnd.toISOString(), trialEndsAt }
}

/**
 * Display label for a subscription row, e.g. "Growth trial". Admin Overview,
 * Workspaces list, Billing and Analytics must all derive plan labelling from
 * workspace_subscriptions through resolveSubscription — trial/grace workspaces
 * were previously shown as "Free" in some views and "Growth trial" in others.
 */
export function planDisplayLabel(subscription: SubscriptionRow | null, now = new Date()): string {
  const resolved = resolveSubscription(subscription, now)
  if (resolved.tier === 'free') return 'Free'
  const name = PLANS[resolved.tier].name
  if (resolved.state === 'trial') return `${name} trial`
  if (resolved.state === 'grace') return `${name} (grace)`
  if (resolved.state === 'read_only') return `${name} (suspended)`
  return name
}

/** Breakdown key matching planDisplayLabel, e.g. "growth_trial". */
export function planBreakdownKey(subscription: SubscriptionRow | null, now = new Date()): string {
  const resolved = resolveSubscription(subscription, now)
  if (resolved.tier === 'free') return 'free'
  return resolved.state === 'trial' || resolved.state === 'grace' ? `${resolved.tier}_${resolved.state}` : resolved.tier
}

function resolveTier(subscription: SubscriptionRow | null): Tier {
  return resolveSubscription(subscription).tier
}

type Service = SupabaseClient

const SUBSCRIPTION_COLUMNS = 'plan, status, current_period_end, current_period_start, trial_ends_at, grace_ends_at, provider, paid_seats, billing_period, founding_offer, founding_payments_made'
const LEGACY_SUBSCRIPTION_COLUMNS = 'plan, status, current_period_end'

/**
 * Read a subscription tolerating the pre-PayHero schema: if the migration
 * has not been applied yet, the new columns do not exist and we fall back
 * to the legacy column set instead of failing every entitlement check.
 */
export async function getSubscriptionRow(service: Service, workspaceId: string): Promise<SubscriptionRow | null> {
  const full = await service.from('workspace_subscriptions').select(SUBSCRIPTION_COLUMNS).eq('workspace_id', workspaceId).maybeSingle()
  if (!full.error) return (full.data as SubscriptionRow | null) ?? null
  const legacy = await service.from('workspace_subscriptions').select(LEGACY_SUBSCRIPTION_COLUMNS).eq('workspace_id', workspaceId).maybeSingle()
  return (legacy.data as SubscriptionRow | null) ?? null
}

export async function getWorkspaceEntitlements(service: Service, workspaceId: string) {
  return ENTITLEMENTS[resolveTier(await getSubscriptionRow(service, workspaceId))]
}

/** Paid-seat cap: members may not exceed seats actually paid for (per-seat
 * pricing), bounded by plan limit. Trial/free use plan limit. Legacy rows
 * without paid_seats fall back to plan limit until next payment. */
export function seatCapFor(subscription: SubscriptionRow | null, now = new Date()): number {
  const resolved = resolveSubscription(subscription, now)
  const planCap = ENTITLEMENTS[resolved.tier].seats
  if (resolved.state === 'active' && subscription?.paid_seats) return Math.min(planCap, Math.max(1, subscription.paid_seats))
  return planCap
}

export async function getWorkspaceBillingState(service: Service, workspaceId: string) {
  return resolveSubscription(await getSubscriptionRow(service, workspaceId))
}

export async function getUserEntitlements(service: Service, userId: string, roles?: string[]) {
  let query = service.from('workspace_members').select('workspace_id, role').eq('user_id', userId)
  if (roles) query = query.in('role', roles)
  const { data: memberships } = await query
  const ids = (memberships ?? []).map((membership) => membership.workspace_id)
  if (!ids.length) return ENTITLEMENTS.free
  const full = await service.from('workspace_subscriptions').select(SUBSCRIPTION_COLUMNS).in('workspace_id', ids)
  const subscriptions = full.error
    ? (await service.from('workspace_subscriptions').select(LEGACY_SUBSCRIPTION_COLUMNS).in('workspace_id', ids)).data
    : full.data
  const best = ((subscriptions ?? []) as SubscriptionRow[]).map(resolveTier).reduce<Tier>((top, tier) => (TIER_RANK.indexOf(tier) > TIER_RANK.indexOf(top) ? tier : top), 'free')
  return ENTITLEMENTS[best]
}

function startOfMonth() {
  const now = new Date()
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString()
}

export async function countMonthlySms(service: Service, workspaceId: string) {
  const { count } = await service.from('sms_messages').select('id', { count: 'exact', head: true }).eq('workspace_id', workspaceId).neq('status', 'sending_failed').gte('created_at', startOfMonth())
  return count ?? 0
}

/**
 * Workspaces counting against the owner's plan limit: those the user belongs
 * to as owner/admin — the same set Workspace settings lists. Counting
 * workspaces.created_by instead included workspaces the user created for
 * others / no longer belongs to (Billing showed 3/1 while Settings listed 1).
 */
export async function countOwnedWorkspaces(service: Service, userId: string): Promise<number> {
  const { data } = await service.from('workspace_members').select('workspace_id, role').eq('user_id', userId)
  const ids = new Set((data ?? []).filter((m) => canManageWorkspace(m.role)).map((m) => m.workspace_id))
  return ids.size
}

export async function getWorkspaceUsage(service: Service, workspaceId: string, userId: string) {
  const [{ count: seats }, smsThisMonth, { count: savedLeads }, workspaces, sequences] = await Promise.all([
    service.from('workspace_members').select('user_id', { count: 'exact', head: true }).eq('workspace_id', workspaceId),
    countMonthlySms(service, workspaceId),
    service.from('saved_leads').select('id', { count: 'exact', head: true }).eq('user_id', userId),
    countOwnedWorkspaces(service, userId),
    service.from('sequences').select('id', { count: 'exact', head: true }).eq('workspace_id', workspaceId),
  ])
  const [searches, sequenceSends] = await Promise.all([
    checkUsageLimit(service, workspaceId, 'searches', Number.MAX_SAFE_INTEGER, 1),
    checkUsageLimit(service, workspaceId, 'sequence_sends', Number.MAX_SAFE_INTEGER, 30),
  ])
  return {
    seats: seats ?? 0,
    smsThisMonth,
    savedLeads: savedLeads ?? 0,
    contacts: savedLeads ?? 0,
    sequences: sequences.count ?? 0,
    workspaces,
    searchesToday: searches.used,
    sequenceSends30Days: sequenceSends.used,
  }
}

export type UsageLevel = 'ok' | 'warning' | 'at_limit'

export function usageLevel(used: number, limit: number | null): { percent: number; level: UsageLevel } {
  if (limit === null) return { percent: 0, level: 'ok' }
  if (limit === 0) return { percent: 100, level: used > 0 ? 'at_limit' : 'ok' }
  const percent = Math.min(100, Math.round((used / limit) * 100))
  if (used >= limit) return { percent, level: 'at_limit' }
  if ((used / limit) * 100 >= BILLING_CONFIG.softWarnPercent) return { percent, level: 'warning' }
  return { percent, level: 'ok' }
}

export function upgradeRequired(message: string) {
  return NextResponse.json({ error: `${message} Upgrade your plan in Billing to continue.`, upgradeRequired: true }, { status: 402 })
}

export function readOnlyResponse() {
  return NextResponse.json(
    { error: 'This workspace is suspended because the 30-day period and 2-day grace window have ended unpaid. Your data is safe — pay in Settings > Billing to restore access immediately.', readOnly: true, suspended: true, upgradeRequired: true },
    { status: 402 },
  )
}

/**
 * Guard for write paths. Only bites when PayHero billing is switched on and
 * the workspace has passed period end + grace; otherwise returns null.
 */
export async function billingWriteGuard(service: Service, workspaceId: string) {
  if (!['1', 'true', 'yes', 'on'].includes((process.env.PAYHERO_BILLING_ENABLED ?? '').trim().toLowerCase())) return null
  const state = await getWorkspaceBillingState(service, workspaceId)
  return state.readOnly ? readOnlyResponse() : null
}

/** Roles allowed to manage billing / workspace settings. */
export const WORKSPACE_MANAGER_ROLES = ['owner', 'admin', 'workspace_owner', 'workspace_admin']
export function canManageWorkspace(role: string | null | undefined): boolean {
  return WORKSPACE_MANAGER_ROLES.includes(String(role ?? '').trim().toLowerCase())
}

export type UsageMetric = 'searches' | 'sequence_sends' | 'dataset_reveals' | 'dataset_exports' | 'email_sends_day' | 'email_sends_month' | 'ai_requests' | 'hunter_lookups' | 'twilio_calls' | 'sms_sends' | 'import_rows' | 'payhero_stk_prompts' | 'dataset_filters'

/**
 * Atomically claim metered usage (security PR-B). The claim_usage RPC
 * (migration 202612120003) serialises per workspace+metric with an
 * advisory lock and only inserts when the window total stays within the
 * limit, closing the check-then-record race. FAILS CLOSED: if the RPC is
 * unavailable (migration not applied) or errors, nothing is allowed —
 * dataset access must never fall open.
 */
export async function claimUsage(service: Service, workspaceId: string, metric: UsageMetric, quantity: number, limit: number, windowDays: number) {
  let data: unknown
  let error: unknown
  try {
    ;({ data, error } = await service.rpc('claim_usage', {
      p_workspace_id: workspaceId, p_metric: metric,
      p_quantity: Math.max(1, Math.floor(quantity)), p_limit: limit, p_window_days: windowDays,
    }))
  } catch {
    return { allowed: false, used: limit, limit, unavailable: true as const }
  }
  if (error || !data || typeof data !== 'object') return { allowed: false, used: limit, limit, unavailable: true as const }
  const row = data as { allowed?: unknown; used?: unknown }
  return { allowed: row.allowed === true, used: typeof row.used === 'number' ? row.used : limit, limit, unavailable: false as const }
}

/** Read-only usage count. Fails closed (reports at-limit) on error. */
export async function checkUsageLimit(service: Service, workspaceId: string, metric: UsageMetric, limit: number, windowDays: number) {
  const since = new Date(Date.now() - windowDays * 86_400_000).toISOString()
  const { data, error } = await service.from('usage_counters').select('quantity').eq('workspace_id', workspaceId).eq('metric', metric).gte('created_at', since)
  if (error) return { allowed: false, used: limit, limit }
  const used = (data ?? []).reduce((sum, row) => sum + (typeof row.quantity === 'number' ? row.quantity : 1), 0)
  return { allowed: used < limit, used, limit }
}
export async function recordUsage(service: Service, workspaceId: string, metric: UsageMetric, quantity = 1) {
  await service.from('usage_counters').insert({ workspace_id: workspaceId, metric, quantity: Math.max(1, Math.floor(quantity)) })
}
