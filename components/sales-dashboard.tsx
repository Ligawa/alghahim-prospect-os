'use client'

import { type FormEvent, type ReactNode, useMemo, useState } from 'react'
import { Activity, ArrowUpRight, BadgeCheck, Building2, CheckCircle2, CircleDollarSign, Clock3, Mail, MapPin, Search, Target, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { activityByDay } from '@/lib/activity-events'
import { DASHBOARD_STAGES, summarizeDashboardWidgets } from '@/lib/dashboard-widgets'
import { formatMoney } from '@/lib/currency'

type Lead = {
  id: string
  place_id?: string | null
  company: string
  industry: string | null
  location: string | null
  website: string | null
  phone: string | null
  rating: number | null
  emails?: string[] | null
  contact_links?: string[] | null
  maps_url: string | null
}

type SavedLead = {
  lead_id: string
  place_id?: string | null
  company?: string | null
  industry?: string | null
  location?: string | null
}

type Deal = {
  lead_id: string
  stage: string
  deal_value: number | null
  next_action: string | null
  next_action_at: string | null
  updated_at: string
}

type Task = {
  id: string
  title: string
  status: string
  priority: string
  due_at: string | null
  assigned_to: string | null
  created_at: string
}

type DashboardData = {
  workspace?: { id: string; currency?: string } | null
  leads: Lead[]
  savedLeads: SavedLead[]
  outcomes: Deal[]
  tasks: Task[]
  activity: { id: string; event_type: string; details: Record<string, string>; created_at: string }[]
  members: { user_id: string; display_name: string | null; role: string }[]
  metrics: {
    businesses: number
    saved: number
    openTasks: number
    completedTasks: number
    overdueTasks: number
    unassignedTasks: number
    completionRate: number
    drafts: number
  }
}

type Stage = { id: string; label: string; color: string }

const stages: Stage[] = [...DASHBOARD_STAGES]

function money(value: number, currencyCode?: string) {
  return formatMoney(value, currencyCode)
}

function stageFor(id: string) {
  return stages.find((stage) => stage.id === id) ?? stages[0]
}

function Panel({ title, action, children, className = '' }: { title: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={`min-w-0 overflow-hidden rounded-lg border border-border bg-card ${className}`}>
    <div className="flex min-h-11 items-center justify-between gap-3 border-b border-border px-4 py-3">
      <h2 className="text-sm font-semibold">{title}</h2>
      {action}
    </div>
    <div className="p-4">{children}</div>
  </section>
}

function MetricCard({ title, value, caption, icon: Icon, tone }: { title: string; value: string; caption: string; icon: typeof Users; tone: string }) {
  return <article className="rounded-lg border border-border bg-card px-4 py-3.5">
    <div className="flex items-center justify-between gap-2">
      <p className="text-xs font-medium text-muted-foreground">{title}</p>
      <span className="flex size-7 items-center justify-center rounded-md" style={{ backgroundColor: `${tone}16`, color: tone }}><Icon className="size-4" /></span>
    </div>
    <p className="mt-2 text-[1.65rem] font-semibold leading-none tracking-tight">{value}</p>
    <p className="mt-2 truncate text-[11px] text-muted-foreground">{caption}</p>
  </article>
}

export function SalesDashboard({ data, onNavigate, onOpenProspect, crmEnabled = true, loading = false, currencyCode }: { data: DashboardData | null; onNavigate: (view: 'CRM' | 'Prospects' | 'Tasks' | 'Team' | 'Reports') => void; onOpenProspect: (leadId: string) => void; crmEnabled?: boolean; loading?: boolean; currencyCode?: string }) {
  const money = (value: number) => formatMoney(value, currencyCode ?? data?.workspace?.currency)
  const [query, setQuery] = useState('')
  const [location, setLocation] = useState('')
  const [searchResults, setSearchResults] = useState<Lead[] | null>(null)
  const [resultsPage, setResultsPage] = useState(0)
  const [searchSummary, setSearchSummary] = useState('')
  const [searchError, setSearchError] = useState('')
  const [searching, setSearching] = useState(false)
  const [savingId, setSavingId] = useState('')
  const [savedLocally, setSavedLocally] = useState<Set<string>>(new Set())

  const savedIds = useMemo(() => new Set([
    ...(data?.savedLeads ?? []).flatMap((lead) => [lead.lead_id, lead.place_id].filter((id): id is string => Boolean(id))),
    ...savedLocally,
  ]), [data?.savedLeads, savedLocally])

  // Every widget aggregates the saved prospects joined to outcomes —
  // the same population as the board/forecast. (11 Dec 2026 audit:
  // "New prospects" and industry previously read discovered search
  // results, so 176 imported/dataset prospects showed as 0/empty.)
  const widgets = useMemo(
    () => summarizeDashboardWidgets(data?.savedLeads ?? [], data?.outcomes ?? []),
    [data?.savedLeads, data?.outcomes],
  )
  const { records, byStage, activeDeals, topOpportunities, wonDeals, lostDeals, valuedDeals, newProspects, pipelineValue, wonValue, topIndustries } = widgets
  const closedCount = wonDeals.length + lostDeals.length
  const winRate = closedCount ? Math.round((wonDeals.length / closedCount) * 100) : 0
  const averageDeal = valuedDeals.length
    ? Math.round(valuedDeals.reduce((sum, { deal }) => sum + Number(deal?.deal_value ?? 0), 0) / valuedDeals.length)
    : 0
  const maxIndustryCount = Math.max(...topIndustries.map(([, count]) => count), 1)

  // Bucketed by Africa/Nairobi calendar day (not the viewer's browser
  // timezone), matching the window the dashboard API loads.
  const activitySeries = activityByDay(data?.activity ?? [], new Date())
  const maxActivity = Math.max(...activitySeries.map((item) => item.count), 1)
  const activityTotal = activitySeries.reduce((sum, item) => sum + item.count, 0)

  async function searchBusinesses(event: FormEvent) {
    event.preventDefault()
    if (!query.trim() || !location.trim()) {
      setSearchError('Enter a business type and location to search.')
      return
    }
    setSearching(true)
    setSearchError('')
    setSearchSummary('')
    try {
      const response = await fetch(`/api/places/search?query=${encodeURIComponent(query)}&location=${encodeURIComponent(location)}&limit=50`, {
        cache: 'no-store',
        signal: AbortSignal.timeout(15000),
      })
      const contentType = response.headers.get('content-type') ?? ''
      const body = contentType.includes('application/json')
        ? await response.json()
        : { error: `Prospect search returned an unexpected response (${response.status}).` }
      if (!response.ok) throw new Error(body.error ?? 'Business search failed.')
      const places = Array.isArray(body.places) ? body.places as Lead[] : []
      const unique = Array.from(new Map(places.map((lead) => [lead.id, lead])).values())
      setSearchResults(unique)
      setResultsPage(0)

      if (unique.length && data?.workspace?.id) {
        const discoveryResponse = await fetch('/api/prospects/discover', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            workspaceId: data.workspace.id,
            query: query.trim(),
            location: location.trim(),
            leadIds: unique.map((lead) => lead.id),
          }),
        })
        const discoveryBody = await discoveryResponse.json()
        if (!discoveryResponse.ok) throw new Error(discoveryBody.error ?? 'Could not save search results to this workspace.')
      }

      const warnings = Array.isArray(body.warnings)
        ? body.warnings.filter((warning: unknown): warning is string => typeof warning === 'string')
        : []
      setSearchSummary(unique.length
        ? `${unique.length} businesses found · ${Number(body.datasetCount ?? 0)} regional, ${Number(body.directoryCount ?? 0)} directory, ${Number(body.googleCount ?? 0)} Google${warnings.length ? ` · ${warnings.join(' ')}` : ''}`
        : `No businesses found in ${location.trim()}.${warnings.length ? ` ${warnings.join(' ')}` : ''}`)
    } catch (reason) {
      setSearchError(reason instanceof DOMException && reason.name === 'TimeoutError'
        ? 'Search timed out after 15 seconds. Please retry.'
        : reason instanceof Error ? reason.message : 'Business search failed.')
    } finally {
      setSearching(false)
    }
  }

  async function saveLead(lead: Lead) {
    setSavingId(lead.id)
    setSearchError('')
    try {
      const response = await fetch('/api/prospects/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ leadId: lead.id }),
      })
      const body = await response.json()
      if (!response.ok) {
        throw new Error(body.requestId
          ? `${body.error ?? 'Unable to save prospect.'} Reference: ${body.requestId}.`
          : body.error ?? 'Unable to save prospect.')
      }
      setSavedLocally((current) => new Set([...current, lead.id, lead.place_id].filter((id): id is string => Boolean(id))))
      window.dispatchEvent(new Event('crm-dashboard-refresh'))
    } catch (reason) {
      setSearchError(reason instanceof Error ? reason.message : 'Unable to save prospect.')
    } finally {
      setSavingId('')
    }
  }

  const displayLeads = searchResults ?? (data?.leads ?? []).slice(0, 3)
  const resultPageCount = Math.ceil(displayLeads.length / 3)
  const visibleLeads = displayLeads.slice(resultsPage * 3, resultsPage * 3 + 3)

  // First paint used to show 0s everywhere before the dashboard data arrived.
  if (loading && !data) return <div className="space-y-4" aria-label="Loading dashboard">
    <div className="h-8 w-48 animate-pulse rounded-lg bg-muted" />
    <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">{[0, 1, 2, 3, 4, 5].map((index) => <div key={index} className="h-24 animate-pulse rounded-lg bg-muted" />)}</div>
    <div className="h-64 animate-pulse rounded-lg bg-muted" />
    <p className="text-sm text-muted-foreground">Loading your dashboard…</p>
  </div>

  return <div className="space-y-4">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-primary">Sales workspace</p>
        <h2 className="mt-1 text-2xl font-semibold tracking-tight">Dashboard</h2>
        <p className="mt-1 text-sm text-muted-foreground">Pipeline health and business discovery, together.</p>
      </div>
      <div className="flex gap-2">
        {crmEnabled && <Button size="sm" variant="outline" onClick={() => onNavigate('CRM')}>Open CRM<ArrowUpRight data-icon="inline-end" /></Button>}
        {crmEnabled && <Button size="sm" variant="outline" onClick={() => onNavigate('Reports')}>Reports</Button>}
      </div>
    </div>

    <Panel title="Find new prospects" action={<span className="text-xs text-muted-foreground">Search East Africa businesses and directory listings</span>}>
      <form onSubmit={searchBusinesses} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
        <label className="relative">
          <Building2 className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <span className="sr-only">Business type</span>
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Business type, e.g. dental clinic" className="h-10 w-full rounded-md border border-input bg-background pl-9 pr-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" />
        </label>
        <label className="relative">
          <MapPin className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <span className="sr-only">Location</span>
          <input value={location} onChange={(event) => setLocation(event.target.value)} placeholder="City or region, e.g. Nairobi" className="h-10 w-full rounded-md border border-input bg-background pl-9 pr-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" />
        </label>
        <Button type="submit" className="h-10" disabled={searching}>{searching ? 'Searching...' : <><Search data-icon="inline-start" />Search prospects</>}</Button>
      </form>
      {searchError && <p role="alert" className="mt-3 text-sm text-destructive">{searchError}</p>}
      {searchSummary && <p role="status" className="mt-3 text-sm text-muted-foreground">{searchSummary}</p>}
      <div className="mt-4 grid gap-2 md:grid-cols-3">
        {visibleLeads.length ? visibleLeads.map((lead) => {
          const isSaved = savedIds.has(lead.id) || Boolean(lead.place_id && savedIds.has(lead.place_id))
          return <article key={lead.id} className="flex min-w-0 items-center justify-between gap-3 rounded-md border border-border px-3 py-2.5">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{lead.company}</p>
              <p className="mt-0.5 truncate text-xs text-muted-foreground">{lead.industry || 'Business'}{lead.location ? ` · ${lead.location}` : ''}</p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Button size="sm" variant="outline" onClick={() => onOpenProspect(lead.id)}>Open</Button>
              {isSaved
                ? <span className="text-xs font-medium text-emerald-700">{crmEnabled ? 'In CRM' : 'Saved'}</span>
                : <Button size="sm" variant="outline" disabled={Boolean(savingId)} onClick={() => void saveLead(lead)}>{savingId === lead.id ? 'Saving...' : 'Save'}</Button>}
            </div>
          </article>
        }) : <p className="text-sm text-muted-foreground md:col-span-3">{searchResults ? 'No matching prospects yet. Try a broader search.' : `Run a search to find businesses${crmEnabled ? ' to add to your CRM' : ''}.`}</p>}
      </div>
      {searchResults && resultPageCount > 1 && <div className="mt-3 flex items-center justify-between border-t border-border pt-3">
        <p className="text-xs text-muted-foreground">Showing {resultsPage * 3 + 1}–{Math.min(resultsPage * 3 + visibleLeads.length, searchResults.length)} of {searchResults.length}</p>
        <div className="flex gap-2">
          <Button type="button" size="sm" variant="outline" disabled={resultsPage === 0} onClick={() => setResultsPage((page) => page - 1)}>Previous</Button>
          <Button type="button" size="sm" variant="outline" disabled={resultsPage + 1 === resultPageCount} onClick={() => setResultsPage((page) => page + 1)}>Next</Button>
        </div>
      </div>}
    </Panel>

    {crmEnabled ? <section className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6" aria-label="Sales performance metrics">
      <MetricCard title="New prospects" value={String(newProspects)} caption="Saved prospects not yet contacted" icon={Building2} tone="#3972e6" />
      <MetricCard title="Opportunities" value={String(activeDeals.length)} caption="Saved contacts still in progress" icon={Target} tone="#22a88a" />
      <MetricCard title="Pipeline value" value={money(pipelineValue)} caption={valuedDeals.length ? `${valuedDeals.length} deals with a value set` : 'No deal values set yet'} icon={CircleDollarSign} tone="#8f58bd" />
      <MetricCard title="Won opportunities" value={String(wonDeals.length)} caption={`${money(wonValue)} closed revenue`} icon={BadgeCheck} tone="#1eaa8b" />
      <MetricCard title="Win rate" value={`${winRate}%`} caption={`${closedCount} closed opportunities`} icon={CheckCircle2} tone="#e8ad16" />
      <MetricCard title="Average deal size" value={money(averageDeal)} caption={`${valuedDeals.length} deals with a value`} icon={CircleDollarSign} tone="#eb853d" />
    </section> : <section className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4" aria-label="Prospecting and outreach metrics">
      <MetricCard title="New prospects" value={String(newProspects)} caption="Saved prospects not yet contacted" icon={Building2} tone="#3972e6" />
      <MetricCard title="Saved prospects" value={String(data?.metrics.saved ?? 0)} caption="Available for outreach" icon={Users} tone="#22a88a" />
      <MetricCard title="Draft emails" value={String(data?.metrics.drafts ?? 0)} caption="Ready for review" icon={Mail} tone="#8f58bd" />
      <MetricCard title="Recent activity" value={String(data?.activity.length ?? 0)} caption="Events in the last 7 days" icon={Activity} tone="#eb853d" />
    </section>}

    {crmEnabled && <div className="grid gap-3 xl:grid-cols-[1.1fr_1.1fr_.8fr]">
      <Panel title="Pipeline analysis" action={<button type="button" onClick={() => onNavigate('CRM')} className="text-xs font-medium text-primary hover:underline">View pipeline</button>}>
        <div className="space-y-2.5">
          {byStage.map((stage) => {
            const share = records.length ? Math.max((stage.count / records.length) * 100, stage.count ? 4 : 0) : 0
            return <div key={stage.id} className="grid grid-cols-[82px_1fr_28px_92px] items-center gap-2 text-xs">
              <span className="truncate text-muted-foreground">{stage.label}</span>
              <div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full" style={{ width: `${share}%`, backgroundColor: stage.color }} /></div>
              <span className="text-right font-medium">{stage.count}</span>
              <span className="truncate text-right text-muted-foreground">{money(stage.value)}</span>
            </div>
          })}
          <div className="flex justify-between border-t border-border pt-2 text-xs font-semibold"><span>{records.length} saved contacts</span><span>{money(pipelineValue + wonValue)}</span></div>
        </div>
      </Panel>

      <Panel title="Opportunity value by stage">
        {records.length ? <div className="flex h-40 items-end gap-2 border-b border-border px-1 pb-1">
          {byStage.map((stage) => {
            const max = Math.max(...byStage.map((item) => item.value), 1)
            const height = stage.value > 0 ? Math.max((stage.value / max) * 100, 8) : 3
            return <div key={stage.id} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
              <span className="max-w-full truncate text-[10px] text-muted-foreground">{stage.value ? money(stage.value) : '—'}</span>
              <div className="flex w-full flex-1 items-end"><div className="w-full rounded-t-sm" style={{ height: `${height}%`, backgroundColor: stage.color }} /></div>
              <span className="w-full truncate text-center text-[10px] text-muted-foreground">{stage.label}</span>
            </div>
          })}
        </div> : <EmptyState text="Save a prospect to see opportunity counts and values by stage." />}
        {records.length > 0 && <div className="mt-3 space-y-1.5">
          {byStage.map((stage) => <div key={stage.id} className="flex items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 text-muted-foreground"><span className="size-2 rounded-sm" style={{ backgroundColor: stage.color }} />{stage.label}</span>
            <span className="text-muted-foreground">{stage.count} opportunit{stage.count === 1 ? 'y' : 'ies'}</span>
            <span className="font-medium">{money(stage.value)}</span>
          </div>)}
          {!valuedDeals.length && <p className="border-t border-border pt-2 text-[11px] text-muted-foreground">No deal values set yet — add values on the pipeline and stage totals will appear here.</p>}
        </div>}
      </Panel>

      <Panel title="Closed deal conversion">
        <div className="flex items-center justify-center gap-5 py-3">
          <div className="grid size-32 shrink-0 place-items-center rounded-full" style={{ background: closedCount ? `conic-gradient(var(--primary) 0 ${winRate}%, #df5c5c ${winRate}% 100%)` : 'conic-gradient(var(--muted) 0 100%)' }}>
            <div className="grid size-24 place-items-center rounded-full bg-card text-center">
              <div><p className="text-2xl font-semibold">{winRate}%</p><p className="text-[10px] text-muted-foreground">Win rate</p></div>
            </div>
          </div>
          <div className="space-y-3 text-xs">
            <Legend color="var(--primary)" label="Won" value={String(wonDeals.length)} />
            <Legend color="#df5c5c" label="Lost" value={String(lostDeals.length)} />
            <Legend color="#94a3b8" label="Still open" value={String(activeDeals.length)} />
          </div>
        </div>
        {!closedCount && <p className="text-center text-xs text-muted-foreground">Close a deal to start measuring conversion.</p>}
      </Panel>
    </div>}

    <div className={`grid gap-3 ${crmEnabled ? 'xl:grid-cols-[.9fr_1.1fr_1fr]' : 'xl:grid-cols-2'}`}>
      <Panel title="Prospecting by industry" action={<button type="button" onClick={() => onNavigate('Prospects')} className="text-xs font-medium text-primary hover:underline">Explore</button>}>
        {topIndustries.length ? <div className="space-y-3">
          {topIndustries.map(([industry, count], index) => <div key={industry}>
            <div className="mb-1 flex justify-between gap-3 text-xs"><span className="truncate">{industry}</span><span className="text-muted-foreground">{count}</span></div>
            <div className="h-1.5 rounded-full bg-muted"><div className="h-1.5 rounded-full" style={{ width: `${(count / maxIndustryCount) * 100}%`, backgroundColor: ['#3972e6', '#22a88a', '#e8ad16', '#8f58bd', '#eb853d'][index] }} /></div>
          </div>)}
          <p className="border-t border-border pt-2 text-[11px] text-muted-foreground">{records.length} saved prospects</p>
        </div> : <EmptyState text="Save prospects to see your prospect mix by industry." />}
      </Panel>

      {crmEnabled && <Panel title="Team activity" action={<button type="button" onClick={() => onNavigate('Team')} className="text-xs font-medium text-primary hover:underline">Team</button>}>
        {(data?.members ?? []).length ? <div className="overflow-x-auto">
          <table className="w-full min-w-[380px] text-left text-xs">
            <thead className="text-[10px] uppercase tracking-wide text-muted-foreground"><tr><th className="pb-2 font-medium">Owner</th><th className="pb-2 font-medium">Open</th><th className="pb-2 font-medium">Done</th><th className="pb-2 font-medium">Overdue</th></tr></thead>
            <tbody className="divide-y divide-border">
              {data?.members.map((member) => {
                const owned = (data.tasks ?? []).filter((task) => task.assigned_to === member.user_id)
                const open = owned.filter((task) => !['done', 'completed'].includes(task.status))
                const done = owned.length - open.length
                const overdue = open.filter((task) => task.due_at && new Date(task.due_at) < new Date()).length
                return <tr key={member.user_id}>
                  <td className="max-w-40 truncate py-2.5 font-medium">{member.display_name || member.role}</td>
                  <td className="py-2.5">{open.length}</td><td className="py-2.5">{done}</td>
                  <td className={`py-2.5 ${overdue ? 'font-semibold text-rose-600' : ''}`}>{overdue}</td>
                </tr>
              })}
            </tbody>
          </table>
        </div> : <EmptyState text="Team assignments will appear here when members join." />}
      </Panel>}

      <Panel title="Recent activity">
        {crmEnabled && <div className="mb-3 flex items-center justify-between rounded-md bg-muted/50 px-3 py-2">
          <span className="inline-flex items-center gap-2 text-xs"><Clock3 className="size-3.5 text-muted-foreground" />Overdue follow-ups</span>
          <span className={`rounded px-2 py-0.5 text-xs font-semibold ${(data?.metrics.overdueTasks ?? 0) ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-200' : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-200'}`}>{data?.metrics.overdueTasks ?? 0}</span>
        </div>}
        {data?.activity.length ? <div className="space-y-2.5">
          {data.activity.slice(0, 4).map((item) => <div key={item.id} className="flex gap-2.5">
            <Activity className="mt-0.5 size-3.5 shrink-0 text-primary" />
            <div className="min-w-0 flex-1"><p className="truncate text-xs font-medium">{item.details?.summary || item.event_type.replaceAll('_', ' ')}</p><p className="mt-0.5 text-[10px] text-muted-foreground">{new Date(item.created_at).toLocaleString()}</p></div>
          </div>)}
        </div> : <EmptyState text="New saves, outreach, and follow-ups appear here." />}
      </Panel>
    </div>

    {crmEnabled && <div className="grid gap-3 lg:grid-cols-2 xl:grid-cols-3">
      <Panel title="Top opportunities" action={<span className="text-xs text-muted-foreground">{activeDeals.length} open</span>}>
        <DealTable records={topOpportunities.slice(0, 4)} empty="No open opportunities yet — save a prospect to start your pipeline." onOpenProspect={onOpenProspect} />
        {activeDeals.length > 0 && !valuedDeals.length && <p className="pt-2 text-[11px] text-muted-foreground">No deal values set yet, so these are ordered by most recent activity. Add values on the pipeline to rank by value.</p>}
      </Panel>
      <Panel title="Top won opportunities" action={<span className="text-xs text-muted-foreground">{wonDeals.length} won</span>}>
        <DealTable records={wonDeals.slice(0, 4)} empty={`No won deals yet — ${activeDeals.length} opportunities still open.`} onOpenProspect={onOpenProspect} />
      </Panel>
      <Panel title="Top lost opportunities" action={<span className="text-xs text-muted-foreground">{lostDeals.length} lost</span>}>
        <DealTable records={lostDeals.slice(0, 4)} empty={`No lost deals yet — ${activeDeals.length} opportunities still open.`} onOpenProspect={onOpenProspect} />
      </Panel>
    </div>}

    <Panel title="Activity by day (last 7 days)" action={<span className="text-xs text-muted-foreground">{activityTotal} event{activityTotal === 1 ? '' : 's'}</span>}>
      {activityTotal ? <div className="flex h-24 items-end gap-2 sm:gap-4">
        {activitySeries.map((item) => <div key={item.dayKey} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
          <span className="text-[10px] text-muted-foreground">{item.count || ''}</span>
          <div className="flex w-full flex-1 items-end"><div className="w-full rounded-t bg-primary/80" style={{ height: `${item.count ? Math.max((item.count / maxActivity) * 100, 5) : 2}%` }} /></div>
          <span className="text-[10px] text-muted-foreground">{item.label}</span>
        </div>)}
      </div> : <EmptyState text="No activity recorded in the last 7 days yet. Saving prospects and contacts, enrolling them in sequences, sending sequence steps and creating tasks will show up here." />}
    </Panel>
  </div>
}

function Legend({ color, label, value }: { color: string; label: string; value: string }) {
  return <div className="flex items-center gap-2.5"><span className="size-2 rounded-sm" style={{ backgroundColor: color }} /><span className="text-muted-foreground">{label}</span><span className="font-medium text-foreground">{value}</span></div>
}

const STAGE_PROBABILITY: Record<string, number> = {
  new: 10, contacted: 20, qualified: 40, proposal: 60, negotiation: 80, won: 100, lost: 0,
}

function DealTable({ records, empty, onOpenProspect }: { records: { lead: SavedLead; deal: Deal | null }[]; empty: string; onOpenProspect: (leadId: string) => void }) {
  if (!records.length) return <p className="py-4 text-xs leading-5 text-muted-foreground">{empty}</p>
  return <ul className="divide-y divide-border">
    {records.map(({ lead, deal }) => {
      const stage = stageFor(deal?.stage ?? 'new')
      const probability = STAGE_PROBABILITY[stage.id]
      const dateLabel = deal?.next_action_at
        ? `Next step ${new Date(deal.next_action_at).toLocaleDateString()}`
        : deal?.updated_at ? `Updated ${new Date(deal.updated_at).toLocaleDateString()}` : null
      return <li key={lead.lead_id} className="min-w-0 py-3 first:pt-0 last:pb-0">
        <div className="flex min-w-0 items-start justify-between gap-3">
          <button type="button" title={lead.company || 'Business'} className="min-w-0 flex-1 truncate text-left text-sm font-medium leading-5 hover:text-primary" onClick={() => onOpenProspect(lead.lead_id)}>
            {lead.company || 'Business'}
          </button>
          <span className="shrink-0 whitespace-nowrap text-sm font-semibold tabular-nums">{money(Number(deal?.deal_value ?? 0))}</span>
        </div>
        <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[11px] leading-4 text-muted-foreground">
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-muted px-2 py-0.5 font-medium text-foreground">
            <span className="size-1.5 rounded-full" style={{ backgroundColor: stage.color }} />
            {stage.label}{probability !== undefined ? ` · ${probability}%` : ''}
          </span>
          {lead.industry && <span className="min-w-0 max-w-full truncate" title={lead.industry}>{lead.industry}</span>}
          {dateLabel && <span className="shrink-0 whitespace-nowrap">{dateLabel}</span>}
        </div>
      </li>
    })}
  </ul>
}

function EmptyState({ text }: { text: string }) {
  return <p className="py-6 text-center text-xs leading-5 text-muted-foreground">{text}</p>
}
