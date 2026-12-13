'use client'

import { useEffect, useState } from 'react'
import { CalendarClock, Inbox, MailCheck, Target, TrendingUp, Users } from 'lucide-react'
import { formatMoney } from '@/lib/currency'

type Overview = {
  savedProspects: number
  pipelineByStage: Record<string, { count: number; value: number }>
  pipelineValue: number
  hasDealValues: boolean
  weightedForecastThisMonth: number
  forecast: { weightedPipelineValue: number; openPipelineValue: number; dealsWithNoValue: number; expectedClosesThisMonth: { count: number; weightedValue: number } }
  outreach: { sent: number; opened: number; clicked: number; replied: number }
  tasksDueToday: number
  tasksOverdue: number
  newProspectsThisWeek: number
  triageRemaining: { noNextStep: number; overdueTasks: number; total: number }
  coverage: { dataset: { businesses: number; emailPercent: number; namedContactPercent: number } | null; savedWithEmailPercent: number; savedWithNamedContactPercent: number }
}

const STAGES = ['new', 'contacted', 'qualified', 'proposal', 'negotiation', 'won', 'lost']


/**
 * The one fixed Overview dashboard (§3.6 — no builder). Numbers come
 * from /api/analytics/overview, built with the board/Reports/forecast
 * math over the same saved prospects, so the views agree.
 */
export function OverviewDashboard({ workspaceId, currencyCode = 'KES' }: { workspaceId: string | null; currencyCode?: string }) {
  const money = (value: number) => formatMoney(value, currencyCode)
  const [overview, setOverview] = useState<Overview | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!workspaceId) return
    let active = true
    fetch(`/api/analytics/overview?workspaceId=${encodeURIComponent(workspaceId)}`, { cache: 'no-store' })
      .then(async (response) => {
        const body = await response.json()
        if (!response.ok) throw new Error(body.error ?? 'Overview unavailable.')
        if (active) setOverview(body.overview)
      })
      .catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : 'Overview unavailable.') })
    return () => { active = false }
  }, [workspaceId])

  if (!workspaceId) return null
  if (error) return <p role="status" className="rounded-lg border border-border bg-card px-4 py-3 text-xs text-muted-foreground">{error}</p>
  if (!overview) return <div className="h-40 animate-pulse rounded-2xl bg-muted" aria-label="Loading overview" />

  const cards = [
    { icon: Users, value: overview.savedProspects.toLocaleString(), label: 'Saved prospects', note: `${overview.newProspectsThisWeek} new this week` },
    { icon: Target, value: overview.hasDealValues ? money(overview.pipelineValue) : 'No values set', label: 'Pipeline value (all stages)', note: `${overview.forecast.dealsWithNoValue} deals with no value entered` },
    { icon: TrendingUp, value: money(overview.weightedForecastThisMonth), label: 'Weighted forecast, closing this month', note: `${overview.forecast.expectedClosesThisMonth.count} expected closes · forecast, not revenue` },
    { icon: CalendarClock, value: `${overview.tasksDueToday} due · ${overview.tasksOverdue} overdue`, label: 'Tasks today', note: 'Africa/Nairobi day' },
    { icon: Inbox, value: overview.triageRemaining.total.toLocaleString(), label: 'Triage remaining', note: `${overview.triageRemaining.noNextStep} with no next step · ${overview.triageRemaining.overdueTasks} overdue tasks` },
    { icon: MailCheck, value: `${overview.outreach.sent} sent`, label: 'Outreach (sequences + campaigns)', note: `${overview.outreach.opened} opens · ${overview.outreach.clicked} clicks · ${overview.outreach.replied} replies` },
  ]

  return <section className="space-y-4" aria-label="Overview dashboard">
    <div>
      <h2 className="text-2xl font-semibold tracking-tight">Overview</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Pipeline, forecast, outreach, tasks and triage — the same numbers as the board and Reports.{' '}
        {overview.coverage.dataset
          ? <>Coverage, honestly: the {overview.coverage.dataset.businesses.toLocaleString()}-business dataset has an email for {overview.coverage.dataset.emailPercent}% and a named contact for {overview.coverage.dataset.namedContactPercent}%; </>
          : <>Dataset coverage could not be counted live just now; </>}
        your saved prospects have an email for {overview.coverage.savedWithEmailPercent}% and a named contact for {overview.coverage.savedWithNamedContactPercent}%.
      </p>
    </div>
    {(overview.savedProspects === 0 || overview.outreach.sent === 0) && (
      <div className="rounded-2xl border border-primary/30 bg-primary/5 p-5">
        <h3 className="font-semibold">Getting started</h3>
        <ol className="mt-3 space-y-2 text-sm">
          <li>{overview.savedProspects > 0 ? '✓' : '1.'} Search the East Africa dataset and save prospects in your market.</li>
          <li>{overview.outreach.sent > 0 ? '✓' : '2.'} Connect your sending email in Settings, then build a sequence — sends are manual, you press send.</li>
          <li>3. Duplicate-outreach protection blocks businesses already contacted by another workspace or opted out.</li>
          <li>4. Book demos from replies; every stage move and send is tracked here.</li>
        </ol>
        {overview.savedProspects === 0 && (
          <p className="mt-3 text-sm text-muted-foreground">No saved prospects yet — start with a search like “dental clinics” in “Nairobi, Kenya”.</p>
        )}
      </div>
    )}
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {cards.map(({ icon: Icon, value, label, note }) => <div key={label} className="rounded-2xl border border-border bg-card p-5">
        <Icon className="size-5 text-primary" />
        <p className="mt-4 text-2xl font-semibold">{value}</p>
        <p className="text-sm text-muted-foreground">{label}</p>
        <p className="mt-1 text-xs text-muted-foreground">{note}</p>
      </div>)}
    </div>
    <div className="rounded-2xl border border-border bg-card p-5">
      <h3 className="font-semibold">Pipeline by stage</h3>
      <p className="mt-1 text-xs text-muted-foreground">Counts and values match the CRM board. Prospects without a stage are included in New. Weighted open pipeline: {money(overview.forecast.weightedPipelineValue)} of {money(overview.forecast.openPipelineValue)} open.</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {STAGES.map((stage) => <div key={stage} className="rounded-xl bg-muted/60 p-4">
          <p className="text-sm capitalize text-muted-foreground">{stage}</p>
          <p className="mt-2 text-xl font-semibold">{overview.pipelineByStage[stage]?.count ?? 0}</p>
          <p className="text-xs text-muted-foreground">{money(overview.pipelineByStage[stage]?.value ?? 0)}</p>
        </div>)}
      </div>
    </div>
  </section>
}
