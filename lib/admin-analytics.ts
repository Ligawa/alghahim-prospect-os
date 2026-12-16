import type { SupabaseClient } from '@supabase/supabase-js'
import { datasetCountsNeon } from '@/lib/dataset-db'
import { resolveSubscription, type SubscriptionRow } from '@/lib/entitlements'

type Service = SupabaseClient
const DAY = 86_400_000

/**
 * Admin analytics — every figure is a live count/sum from the named table
 * (Wilson, 11 Dec 2026: graphs must tally with the database; no estimates,
 * honest zeros). Each series carries its source for display/export.
 */
const PAGE_SIZE = 1000

/**
 * PostgREST caps every response at 1,000 rows regardless of .limit(), so a
 * single select('country').limit(60000) silently returned the first 1,000
 * dataset rows (Kenya 994 + Rwanda 6) against a 51,888 headline. Page
 * through with .range() until a short page arrives so totals tally.
 */
export async function fetchAllRows<T>(query: () => any): Promise<T[]> {
  const rows: T[] = []
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await query().range(from, from + PAGE_SIZE - 1)
    if (error || !data?.length) break
    rows.push(...data)
    if (data.length < PAGE_SIZE) break
  }
  return rows
}

export function countByCountry(rows: { country: string | null }[]) {
  const counts = new Map<string, number>()
  for (const row of rows) {
    const country = (row.country ?? '').trim() || 'Unknown'
    counts.set(country, (counts.get(country) ?? 0) + 1)
  }
  return [...counts.entries()].map(([country, businesses]) => ({ country, businesses })).sort((a, b) => b.businesses - a.businesses)
}

/**
 * Replace scan-derived country counts with exact head counts per country
 * (11 Dec 2026 live check: labels/counts appeared shifted and the chart
 * total disagreed with the table while a bulk import was running). The
 * scan only discovers which countries exist; every displayed number is
 * an exact count for its own label, so the series tallies with the live
 * table at whatever size it currently is.
 */
export async function exactCountryCounts(
  service: Service,
  discovered: { country: string; businesses: number }[],
): Promise<{ country: string; businesses: number }[]> {
  const exact = await Promise.all(discovered.map(async (entry) => {
    if (entry.country === 'Unknown') return entry
    const { count, error } = await service
      .from('imported_businesses')
      .select('id', { count: 'exact', head: true })
      .ilike('country', entry.country)
    return error || typeof count !== 'number' ? entry : { country: entry.country, businesses: count }
  }))
  return exact.sort((a, b) => b.businesses - a.businesses)
}


export type SubscriptionPlanRow = { plan: string; active: number; trial: number; pastDue: number; suspended: number; other: number; total: number }

/**
 * Bucket subscriptions by RESOLVED state, not raw status (16 Dec 2026:
 * Analytics showed all zeros). Raw-status counting missed every row whose
 * status is inactive (signup chosen-plan / unpaid onboard), attention,
 * non-renewing (manual grant with an end date), trialing, cancelled or
 * completed, and mis-bucketed active/trial rows past their period end.
 * resolveSubscription is the same source of truth Admin Workspaces,
 * Billing and Overview use. `other` keeps inactive/cancelled/free rows
 * visible instead of silently dropping them; plan/status are normalised
 * so casing/whitespace variants cannot fall out of the table.
 */
export function subscriptionsByPlan(subs: SubscriptionRow[], now = new Date()): SubscriptionPlanRow[] {
  return ['free', 'starter', 'growth', 'professional'].map((plan) => {
    const rows = subs.filter((sub) => String(sub.plan ?? '').trim().toLowerCase() === plan)
    const bucket = { plan, active: 0, trial: 0, pastDue: 0, suspended: 0, other: 0, total: rows.length }
    for (const sub of rows) {
      const resolved = resolveSubscription({ ...sub, plan, status: String(sub.status ?? '').trim().toLowerCase() }, now)
      if (resolved.state === 'active' || resolved.state === 'non_renewing') bucket.active += 1
      else if (resolved.state === 'trial') bucket.trial += 1
      else if (resolved.state === 'grace' || resolved.state === 'attention') bucket.pastDue += 1
      else if (resolved.state === 'read_only') bucket.suspended += 1
      else bucket.other += 1
    }
    return bucket
  })
}

export function subscriptionTotals(subs: SubscriptionRow[], now = new Date()) {
  const rows = subscriptionsByPlan(subs, now)
  return {
    trials: rows.reduce((sum, row) => sum + row.trial, 0),
    pastDue: rows.reduce((sum, row) => sum + row.pastDue, 0),
    suspended: rows.reduce((sum, row) => sum + row.suspended, 0),
  }
}

export async function getAdminAnalytics(service: Service) {
  const now = Date.now()
  const since30 = new Date(now - 30 * DAY).toISOString()
  const count = async (table: string, filter?: (q: any) => any) => {
    const base = service.from(table).select('*', { count: 'exact', head: true })
    const { count: total, error } = await (filter ? filter(base) : base)
    return error ? 0 : total ?? 0
  }

  // Full subscription columns, with the same legacy fallback
  // getSubscriptionRow uses: selecting a not-yet-migrated column
  // (trial_ends_at/grace_ends_at) fails the WHOLE query, and the old code
  // swallowed that error as subs=[] — every plan bucket showed a false
  // "verified zero". Surface any remaining error instead of hiding it.
  let subscriptions = await service.from('workspace_subscriptions').select('plan, status, current_period_start, current_period_end, trial_ends_at, grace_ends_at')
  if (subscriptions.error && (subscriptions.error.code === '42703' || subscriptions.error.code === 'PGRST204')) {
    subscriptions = await service.from('workspace_subscriptions').select('plan, status, current_period_end') as typeof subscriptions
  }
  const subscriptionsError = subscriptions.error ? subscriptions.error.message : null
  const [transactions, workspaces, inquiries, formSubs, datasetByCountry] = await Promise.all([
    fetchAllRows<any>(() => service.from('billing_transactions').select('amount, status, plan, created_at').order('created_at', { ascending: true })),
    service.from('workspaces').select('id, created_at'),
    service.from('sales_inquiries').select('id, created_at'),
    service.from('form_submissions').select('id, created_at'),
    fetchAllRows<{ country: string | null }>(() => service.from('imported_businesses').select('country').order('id', { ascending: true })),
  ])

  const paid = transactions.filter((row) => row.status === 'success')
  const revenueByDay = Array.from({ length: 30 }, (_, i) => {
    const start = new Date(now - (29 - i) * DAY); start.setUTCHours(0, 0, 0, 0)
    const end = start.getTime() + DAY
    const rows = paid.filter((row) => { const t = new Date(row.created_at).getTime(); return t >= start.getTime() && t < end })
    return { date: start.toISOString().slice(0, 10), revenueKes: rows.reduce((sum, row) => sum + (row.amount ?? 0), 0) / 100, payments: rows.length }
  })

  const subs = (subscriptions.data ?? []) as SubscriptionRow[]
  const byPlan = subscriptionsByPlan(subs, new Date(now))
  const subTotals = subscriptionTotals(subs, new Date(now))
  const byStatus = [...new Set(subs.map((s) => String(s.status ?? '').trim().toLowerCase() || 'unknown'))].map((status) => ({ status, count: subs.filter((s) => (String(s.status ?? '').trim().toLowerCase() || 'unknown') === status).length }))

  const signupsByDay = Array.from({ length: 30 }, (_, i) => {
    const start = new Date(now - (29 - i) * DAY); start.setUTCHours(0, 0, 0, 0)
    const end = start.getTime() + DAY
    return { date: start.toISOString().slice(0, 10), workspaces: (workspaces.data ?? []).filter((w) => { const t = new Date(w.created_at).getTime(); return t >= start.getTime() && t < end }).length }
  })

  const formsByDay = Array.from({ length: 30 }, (_, i) => {
    const start = new Date(now - (29 - i) * DAY); start.setUTCHours(0, 0, 0, 0)
    const end = start.getTime() + DAY
    const within = (rows: { created_at: string }[]) => rows.filter((r) => { const t = new Date(r.created_at).getTime(); return t >= start.getTime() && t < end }).length
    return { date: start.toISOString().slice(0, 10), inquiries: within(inquiries.data ?? []), formSubmissions: within(formSubs.data ?? []) }
  })

  const neonCounts = await datasetCountsNeon().catch(() => null)
  const datasetCountries = neonCounts?.byCountry
    ?? await exactCountryCounts(service, countByCountry(datasetByCountry))

  const [datasetTotal, datasetWithEmail, datasetWithPhone, activity7d, usersTotal] = await Promise.all([
    neonCounts ? Promise.resolve(neonCounts.total) : count('imported_businesses'),
    neonCounts ? Promise.resolve(neonCounts.withEmail) : count('imported_businesses', (q) => q.not('email', 'is', null).neq('email', '')),
    neonCounts ? Promise.resolve(neonCounts.withPhone) : count('imported_businesses', (q) => q.not('phone', 'is', null).neq('phone', '')),
    count('activity_events', (q) => q.gte('created_at', new Date(now - 7 * DAY).toISOString())),
    count('profiles'),
  ])

  return {
    generatedAt: new Date(now).toISOString(),
    sources: {
      revenueByDay: 'billing_transactions where status=success (amount in cents /100)',
      subscriptionsByPlan: 'workspace_subscriptions grouped by plan + resolved state (active/non-renewing, trial, grace/attention, read-only/suspended, other incl. inactive/cancelled)',
      subscriptionsByStatus: 'workspace_subscriptions grouped by status',
      signupsByDay: 'workspaces.created_at per day',
      formsByDay: 'sales_inquiries + form_submissions per day',
      datasetCountries: 'imported_businesses grouped by country',
      totals: 'exact head counts per named table',
    },
    totals: {
      revenueTotalKes: paid.reduce((sum, row) => sum + (row.amount ?? 0), 0) / 100,
      revenue30dKes: paid.filter((row) => row.created_at >= since30).reduce((sum, row) => sum + (row.amount ?? 0), 0) / 100,
      successfulPayments: paid.length,
      workspaces: (workspaces.data ?? []).length,
      profiles: usersTotal,
      trials: subTotals.trials,
      pastDue: subTotals.pastDue,
      suspended: subTotals.suspended,
      subscriptions: subs.length,
      datasetBusinesses: datasetTotal,
      datasetWithEmail,
      datasetWithPhone,
      activityEvents7d: activity7d,
      salesInquiries: (inquiries.data ?? []).length,
      formSubmissions: (formSubs.data ?? []).length,
    },
    subscriptionsError,
    revenueByDay,
    subscriptionsByPlan: byPlan,
    subscriptionsByStatus: byStatus,
    signupsByDay,
    formsByDay,
    datasetCountries,
  }
}
