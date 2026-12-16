'use client'

import Link from 'next/link'
import useSWR from 'swr'
import { Activity, AlertTriangle, Building2, CalendarClock, CheckSquare, CreditCard, Inbox, Mail, MessageSquare, Megaphone, Plus, Target, Users } from 'lucide-react'
import { Badge, EmptyState, Notice, PLAN_LABELS, PageHeader, Panel, Skeleton, StatCard, fetcher, fmtMoney, timeAgo } from '@/components/admin/ui'
import { CleanupPanel } from '@/components/admin/cleanup-panel'

type Stats = {
  totals: Record<string, number>
  planBreakdown: Record<string, number>
  signups: { date: string; users: number; workspaces: number }[]
  recentAudit: { id: string; event_type: string; actor_email: string | null; workspace_id: string | null; workspace_name: string | null; created_at: string }[]
  attention: { tone: 'warning' | 'danger' | 'primary'; label: string; href: string }[]
  health?: { billingEnabled: boolean; cycleDays: number; graceDays: number; lastBillingRunAt: string | null; wallet?: { availableBalance: number; currency: string; lowFloat: boolean; thresholdKes: number } | null; walletError?: string | null }
}

export function eventLabel(type: string) {
  return type.replace(/^admin_/, 'Admin: ').replace(/_/g, ' ').replace(/^\w/, (letter) => letter.toUpperCase())
}

export function AdminOverview() {
  const { data, error, isLoading } = useSWR<Stats>('/api/admin/stats', fetcher, { refreshInterval: 30000 })
  const t = data?.totals
  const maxSignup = Math.max(1, ...(data?.signups ?? []).map((day) => day.users + day.workspaces))
  const planTotal = Math.max(1, Object.values(data?.planBreakdown ?? {}).reduce((sum, value) => sum + value, 0))

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Platform console" title="Overview" description="Live health of every workspace, subscription and request on the platform." actions={
        <Link href="/admin/workspaces/new" className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"><Plus className="size-4" />New workspace</Link>
      } />
      {error && <Notice tone="danger">{error.message}</Notice>}
      {data?.health?.wallet?.lowFloat && <Notice tone="danger">PayHero service wallet float is low: {data.health.wallet.currency} {data.health.wallet.availableBalance.toLocaleString()} (warning below {data.health.wallet.currency} {data.health.wallet.thresholdKes.toLocaleString()}). Top up the prepaid wallet or M-Pesa collections may fail.</Notice>}
      {data?.health?.wallet && !data.health.wallet.lowFloat && <Notice tone="primary">PayHero service wallet float: {data.health.wallet.currency} {data.health.wallet.availableBalance.toLocaleString()}.</Notice>}
      {data?.health && !data.health.wallet && <Notice tone="warning">PayHero service wallet float unavailable{data.health.walletError ? `: ${data.health.walletError}` : '.'}</Notice>}

      {data && data.attention.length > 0 && (
        <Panel title="Needs your attention" icon={AlertTriangle} description="Items that may require a manual action.">
          <ul className="flex flex-col gap-2">
            {data.attention.map((item) => (
              <li key={item.label}>
                <Link href={item.href} className="flex items-center justify-between gap-3 rounded-xl border border-border px-4 py-3 text-sm transition-colors hover:bg-muted">
                  <span>{item.label}</span>
                  <Badge tone={item.tone}>Review</Badge>
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {isLoading || !t ? Array.from({ length: 8 }, (_, index) => <Skeleton key={index} className="h-28" />) : (
          <>
            <StatCard icon={Building2} label="Workspaces" value={t.workspaces} hint={`${t.paidWorkspaces} paid, ${t.trials ?? 0} on trial`} />
            <StatCard icon={Users} label="User accounts" value={t.users} hint={`${t.superAdmins} super admin${t.superAdmins === 1 ? '' : 's'}`} />
            <StatCard icon={CreditCard} label="Monthly recurring revenue" value={fmtMoney(t.mrr * 100)} hint="Active paid plans, per-seat founding-aware" />
            <StatCard icon={Mail} label="Pending onboarding" value={t.pendingInvites} hint="Unpaid subscription links" />
            <StatCard icon={Target} label="Saved prospects" value={t.savedLeads.toLocaleString()} hint={`${t.leads.toLocaleString()} leads in database`} />
            <StatCard icon={Megaphone} label="Campaigns" value={t.campaigns.toLocaleString()} hint={`${t.emailEvents.toLocaleString()} email events in 30 days`} />
            <StatCard icon={MessageSquare} label="SMS this month" value={t.smsMonth.toLocaleString()} hint="Across all workspaces" />
            <StatCard icon={CheckSquare} label="Open tasks (all workspaces)" value={t.openTasks.toLocaleString()} hint={`${t.upcomingMeetings} upcoming meeting${t.upcomingMeetings === 1 ? '' : 's'}`} />
            <StatCard icon={CreditCard} label="Revenue collected" value={fmtMoney((t.revenueTotal ?? 0) * 100)} hint={`${fmtMoney((t.revenue30d ?? 0) * 100)} in last 30 days`} />
            <StatCard icon={CalendarClock} label="Pilots / trials" value={t.trials ?? 0} hint={`${t.inGrace ?? 0} in grace, ${t.suspended ?? 0} suspended`} />
            <StatCard icon={Target} label="Dataset businesses" value={(t.datasetBusinesses ?? 0).toLocaleString()} hint="East Africa imported dataset" />
            <Link href="/admin/requests" className="block rounded-2xl transition-opacity hover:opacity-90" aria-label="View form submissions and sales inquiries in Requests"><StatCard icon={Inbox} label="Form submissions" value={(t.formSubmissions ?? 0).toLocaleString()} hint={`${(t.salesInquiries7d ?? 0).toLocaleString()} sales ${(t.salesInquiries7d ?? 0) === 1 ? 'inquiry' : 'inquiries'} this week · view details in Requests`} /></Link>
          </>
        )}
      </div>

      <CleanupPanel />

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <Panel title="New accounts, last 14 days" icon={CalendarClock} description="Users and workspaces created per day.">
          {data ? (
            <>
              <div className="flex h-40 items-end gap-1.5" role="img" aria-label="Bar chart of daily new users and workspaces">
                {data.signups.map((day) => (
                  <div key={day.date} className="group flex h-full flex-1 flex-col justify-end gap-0.5" title={`${new Date(day.date).toLocaleDateString()}: ${day.users} users, ${day.workspaces} workspaces`}>
                    <div className="w-full rounded-t bg-primary/40" style={{ height: `${(day.workspaces / maxSignup) * 100}%` }} />
                    <div className="w-full rounded-t bg-primary" style={{ height: `${(day.users / maxSignup) * 100}%` }} />
                  </div>
                ))}
              </div>
              <div className="mt-3 flex items-center gap-4 text-xs text-muted-foreground">
                <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-primary" />Users</span>
                <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-primary/40" />Workspaces</span>
              </div>
            </>
          ) : <Skeleton className="h-48" />}
        </Panel>

        <Panel title="Plan distribution" icon={CreditCard} description="Workspaces by effective plan.">
          {data ? (
            <ul className="flex flex-col gap-4">
              {Object.entries(data.planBreakdown).map(([plan, value]) => (
                <li key={plan}>
                  <div className="mb-1.5 flex items-center justify-between text-sm"><span>{PLAN_LABELS[plan] ?? plan}</span><span className="tabular-nums text-muted-foreground">{value}</span></div>
                  <div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${(value / planTotal) * 100}%` }} /></div>
                </li>
              ))}
            </ul>
          ) : <Skeleton className="h-40" />}
        </Panel>
      </div>

      <Panel title="Recent activity" icon={Activity} description="Latest audit events across the platform." actions={<Link href="/admin/audit" className="text-sm font-medium text-primary hover:underline">View all</Link>}>
        {!data ? <Skeleton className="h-32" /> : data.recentAudit.length === 0 ? <EmptyState>No activity recorded yet.</EmptyState> : (
          <ul className="divide-y divide-border">
            {data.recentAudit.map((event) => (
              <li key={event.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                <div className="min-w-0">
                  <p className="font-medium">{eventLabel(event.event_type)}</p>
                  <p className="truncate text-xs text-muted-foreground">{event.actor_email ?? 'System'}{event.workspace_name ? ` in ${event.workspace_name}` : ''}</p>
                </div>
                <span className="text-xs text-muted-foreground">{timeAgo(event.created_at)}</span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  )
}
