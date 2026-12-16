import { NextResponse } from 'next/server'
import { listAllAuthUsers, requireAdminApi } from '@/lib/admin-auth'
import { PLANS } from '@/lib/paystack'
import { BILLING_CONFIG, addDays, planPriceFor, type PlanKey } from '@/lib/billing-plans'
import { payHeroBillingEnabled } from '@/lib/payhero-billing'
import { planBreakdownKey, resolveSubscription } from '@/lib/entitlements'
import { getPayHeroConfig, getServiceWalletBalance, payHeroConfigured } from '@/lib/payhero'
import { mirroredCampaignCount } from '@/lib/campaign-sequence-reconcile'
import { datasetCountsNeon } from '@/lib/dataset-db'

const DAY = 86_400_000

export async function GET() {
  const auth = await requireAdminApi('analytics')
  if ('error' in auth) return auth.error
  const { service } = auth

  const since30 = new Date(Date.now() - 30 * DAY).toISOString()
  const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1)).toISOString()
  const count = async (table: string, filter?: (query: any) => any) => {
    const base = service.from(table).select('*', { count: 'exact', head: true })
    const { count: total } = await (filter ? filter(base) : base)
    return total ?? 0
  }

  const [users, workspaces, subscriptions, admins, invites, audit, leads, savedLeads, campaigns, emailEvents, smsMonth, openTasks, upcomingMeetings, inquiries7d, pendingListings] = await Promise.all([
    listAllAuthUsers(service),
    service.from('workspaces').select('id, created_at'),
    service.from('workspace_subscriptions').select('workspace_id, plan, status, current_period_end, trial_ends_at, grace_ends_at, paid_seats, billing_period, founding_offer, founding_payments_made'),
    count('app_admin_roles'),
    service.from('onboarding_invites').select('workspace_id, status, expires_at').in('status', ['pending', 'password_set']),
    service.from('workspace_audit_events').select('id, workspace_id, actor_id, event_type, metadata, created_at').order('created_at', { ascending: false }).limit(8),
    count('leads'),
    count('saved_leads'),
    // Mirrored count: Campaigns lists every sequence too, so counting
    // only the campaigns table under-reported (Admin 2 vs Campaigns 3).
    Promise.all([
      service.from('campaigns').select('name, workspace_id, status'),
      service.from('sequences').select('id, name, workspace_id, status'),
    ]).then(([campaignRows, sequenceRows]) =>
      mirroredCampaignCount(campaignRows.data ?? [], sequenceRows.data ?? [])),
    count('email_events', (query) => query.gte('created_at', since30)),
    count('sms_messages', (query) => query.gte('created_at', monthStart)),
    count('tasks', (query) => query.neq('status', 'done').neq('status', 'completed').neq('status', 'cancelled')),
    // Upcoming meetings live in two tables: legacy meeting_requests and
    // Phase 3 booking-page meeting_bookings (11 Dec 2026: Admin showed
    // 0 upcoming despite 5 future bookings because only the legacy
    // table was counted).
    Promise.all([
      count('meeting_requests', (query) => query.eq('status', 'confirmed').gte('starts_at', new Date().toISOString())),
      count('meeting_bookings', (query) => query.eq('status', 'booked').gte('meeting_date', new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Nairobi' }))),
    ]).then(([legacy, bookings]) => legacy + bookings),
    count('sales_inquiries', (query) => query.gte('created_at', new Date(Date.now() - 7 * DAY).toISOString())),
    count('business_listings', (query) => query.eq('status', 'pending')),
  ])
  const [revenueRows, datasetCount, formSubmissions, lastCron] = await Promise.all([
    service.from('billing_transactions').select('amount, status, created_at').eq('status', 'success').limit(5000),
    // Dataset lives in Neon since the 16 Dec 2026 cutover; the Supabase
    // table was dropped, so counting it always returned 0.
    datasetCountsNeon().then((counts) => counts?.total ?? null).catch(() => null)
      .then((total) => total ?? count('imported_businesses')),
    count('form_submissions'),
    service.from('billing_reminders').select('sent_at').order('sent_at', { ascending: false }).limit(1).maybeSingle(),
  ])
  const revenueTotal = (revenueRows.data ?? []).reduce((sum, row) => sum + (row.amount ?? 0), 0) / 100
  const revenue30d = (revenueRows.data ?? []).filter((row) => row.created_at >= since30).reduce((sum, row) => sum + (row.amount ?? 0), 0) / 100
  const trials = (subscriptions.data ?? []).filter((sub) => sub.status === 'trial').length
  const inGrace = (subscriptions.data ?? []).filter((sub) => sub.status === 'past_due' || sub.status === 'grace').length
  const suspended = (subscriptions.data ?? []).filter((sub) => sub.status === 'read_only').length

  const workspaceRows = workspaces.data ?? []
  const subRows = subscriptions.data ?? []
  const now = Date.now()
  const subByWorkspace = new Map(subRows.map((sub) => [sub.workspace_id, sub]))
  const planBreakdown = {} as Record<string, number>
  let mrr = 0
  let paidWorkspaces = 0
  for (const workspace of workspaceRows) {
    const sub = subByWorkspace.get(workspace.id) ?? null
    const key = planBreakdownKey(sub)
    planBreakdown[key] = (planBreakdown[key] ?? 0) + 1
    const resolved = resolveSubscription(sub)
    if (resolved.state === 'active' && resolved.tier !== 'free') {
      paidWorkspaces += 1
      const seats = Math.max(1, sub?.paid_seats ?? 1)
      const price = planPriceFor(resolved.tier as PlanKey, { founding: Boolean(sub?.founding_offer), foundingPaymentsMade: sub?.founding_payments_made ?? 0, seats })
      // Annual pays 10x for 365 days; monthly equivalent is amount*10/12 of the 30-day price.
      mrr += sub?.billing_period === 'annual' ? Math.round(price.amount * BILLING_CONFIG.annualMultiplier / 12) : price.amount
    }
  }

  const signups = Array.from({ length: 14 }, (_, index) => {
    const start = new Date(); start.setUTCHours(0, 0, 0, 0); start.setTime(start.getTime() - (13 - index) * DAY)
    const end = start.getTime() + DAY
    const within = (value: string) => { const time = new Date(value).getTime(); return time >= start.getTime() && time < end }
    return { date: start.toISOString(), users: users.filter((user) => within(user.created_at)).length, workspaces: workspaceRows.filter((workspace) => within(workspace.created_at)).length }
  })

  const emailById = new Map(users.map((user) => [user.id, user.email ?? 'Unknown']))
  const events = audit.data ?? []
  const workspaceIds = [...new Set(events.map((event) => event.workspace_id).filter(Boolean))] as string[]
  const names = workspaceIds.length ? (await service.from('workspaces').select('id, name').in('id', workspaceIds)).data ?? [] : []
  const nameById = new Map(names.map((workspace) => [workspace.id, workspace.name]))
  const recentAudit = events.map((event) => ({ ...event, actor_email: emailById.get(event.actor_id) ?? null, workspace_name: event.workspace_id ? nameById.get(event.workspace_id) ?? null : null }))

  const inviteRows = invites.data ?? []
  const expiredInvites = inviteRows.filter((invite) => new Date(invite.expires_at).getTime() < now).length
  const attention: { tone: 'warning' | 'danger' | 'primary'; label: string; href: string }[] = []
  const pastDue = subRows.filter((sub) => sub.status === 'attention').length
  const expiring = subRows.filter((sub) => sub.status === 'non-renewing' && sub.current_period_end && new Date(sub.current_period_end).getTime() > now && new Date(sub.current_period_end).getTime() < now + 7 * DAY).length
  if (pastDue) attention.push({ tone: 'danger', label: `${pastDue} subscription${pastDue === 1 ? '' : 's'} need payment attention`, href: '/admin/billing' })
  if (expiring) attention.push({ tone: 'warning', label: `${expiring} subscription${expiring === 1 ? '' : 's'} end within 7 days`, href: '/admin/billing' })
  if (expiredInvites) attention.push({ tone: 'warning', label: `${expiredInvites} onboarding link${expiredInvites === 1 ? '' : 's'} expired unpaid`, href: '/admin/workspaces/new' })
  if (pendingListings) attention.push({ tone: 'primary', label: `${pendingListings} directory listing${pendingListings === 1 ? '' : 's'} awaiting review`, href: '/admin/directory' })
  if (inquiries7d) attention.push({ tone: 'primary', label: `${inquiries7d} new sales inquir${inquiries7d === 1 ? 'y' : 'ies'} this week`, href: '/admin/requests' })
  if (upcomingMeetings) attention.push({ tone: 'primary', label: `${upcomingMeetings} upcoming meeting${upcomingMeetings === 1 ? '' : 's'} booked`, href: '/admin/requests' })
  // PayHero service-wallet float on the Overview too (11 Dec 2026: the
  // warning only existed on Admin Billing, so a low float was invisible
  // where Wilson actually looks). Honest unavailable state on failure.
  const payHeroConfig = getPayHeroConfig()
  let wallet: { availableBalance: number; currency: string; lowFloat: boolean; thresholdKes: number } | null = null
  let walletError: string | null = null
  if (payHeroConfig.enabled && payHeroConfigured()) {
    try {
      const balance = await getServiceWalletBalance()
      wallet = { availableBalance: balance.availableBalance, currency: balance.currency, lowFloat: balance.availableBalance < payHeroConfig.lowFloatThresholdKes, thresholdKes: payHeroConfig.lowFloatThresholdKes }
    } catch (error) {
      walletError = error instanceof Error ? error.message : 'Could not read the PayHero service wallet.'
    }
  } else {
    walletError = 'PayHero wallet balance unavailable — billing is not configured.'
  }
  if (wallet?.lowFloat) attention.push({ tone: 'danger', label: `PayHero service wallet float is low: ${wallet.currency} ${wallet.availableBalance.toLocaleString()} — top up or M-Pesa collections may fail`, href: '/admin/billing' })

  return NextResponse.json({
    totals: { workspaces: workspaceRows.length, users: users.length, superAdmins: admins, paidWorkspaces, mrr, pendingInvites: inviteRows.length, leads, savedLeads, campaigns, emailEvents, smsMonth, openTasks, upcomingMeetings, pendingListings, revenueTotal, revenue30d, trials, inGrace, suspended, datasetBusinesses: datasetCount, formSubmissions, salesInquiries7d: inquiries7d },
    health: { billingEnabled: payHeroBillingEnabled(), cycleDays: BILLING_CONFIG.cycleDays, graceDays: BILLING_CONFIG.graceDays, lastBillingRunAt: lastCron.data?.sent_at ?? null, wallet, walletError },
    planBreakdown, signups, recentAudit, attention,
  })
}
