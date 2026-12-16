'use client'

import { useEffect, useState } from 'react'
import { BarChart3, CalendarCheck, CheckCircle2, Clock3, Download, Mail, MessagesSquare, TrendingUp, Workflow } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PipelineAnalytics } from '@/components/pipeline-analytics'
import { CrmReportSummary } from '@/components/crm-report-summary'
import { OverviewDashboard } from '@/components/overview-dashboard'
import type { ReportingSummary } from '@/lib/reporting'

type LegacyReports = { metrics: unknown; reports: unknown }
type Contact = { lead_id: string }
type Deal = { lead_id: string; stage: string; deal_value: number | null }

function Bars({ entries, labels = {}, empty }: { entries: [string, number][]; labels?: Record<string, string>; empty: string }) {
  const max = Math.max(...entries.map(([, value]) => value), 1)
  if (entries.length === 0) return <p className="text-sm text-muted-foreground">{empty}</p>
  return (
    <div className="flex flex-col gap-3">
      {entries.map(([key, value]) => (
        <div key={key}>
          <div className="mb-1 flex justify-between gap-3 text-xs">
            <span className="capitalize text-muted-foreground">{labels[key] ?? key.replaceAll('_', ' ')}</span>
            <span className="font-medium">{value}</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-primary" style={{ width: `${(value / max) * 100}%` }} />
          </div>
        </div>
      ))}
    </div>
  )
}

function downloadReport(report: ReportingSummary, range: 1 | 7 | 30) {
  const rows = report.activityByType
    .map(([type, count]) => `<tr><td>${type.replaceAll('_', ' ')}</td><td>${count}</td></tr>`)
    .join('')
  const title = range === 1 ? 'Daily activity report' : range === 7 ? 'Weekly activity report' : 'Monthly activity report'
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title><style>body{font-family:Arial,sans-serif;color:#17202a;max-width:900px;margin:40px auto;padding:0 24px}h1{margin-bottom:4px}p{color:#667085}.summary{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin:28px 0}.card{border:1px solid #d9e0e7;border-radius:10px;padding:16px}.value{font-size:28px;font-weight:700;margin-top:8px}table{width:100%;border-collapse:collapse;margin-top:18px}th,td{text-align:left;padding:11px;border-bottom:1px solid #e5e7eb;text-transform:capitalize}</style></head><body><h1>${title}</h1><p>Alghahim Prospect OS · Generated ${new Date(report.generatedAt).toLocaleString()} · Previous ${range} day${range === 1 ? '' : 's'} · Live workspace data</p><div class="summary"><div class="card">Tasks completed<div class="value">${report.metrics.tasksCompleted}</div></div><div class="card">Completion rate (tasks created in window)<div class="value">${report.metrics.completionRate}%</div></div><div class="card">Overdue tasks (current)<div class="value">${report.metrics.overdueTasks}</div></div></div><h2>Activity by type</h2><table><thead><tr><th>Activity</th><th>Count</th></tr></thead><tbody>${rows || '<tr><td colspan="2">No activity recorded in this window</td></tr>'}</tbody></table></body></html>`
  const blob = new Blob([html], { type: 'text/html' })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = `prospect-os-${range === 1 ? 'daily' : range === 7 ? 'weekly' : 'monthly'}-report.html`
  link.click()
  URL.revokeObjectURL(link.href)
}

async function fetchReport(workspaceId: string, range: number, signal?: AbortSignal): Promise<ReportingSummary> {
  const response = await fetch(
    `/api/analytics/reporting?workspaceId=${encodeURIComponent(workspaceId)}&range=${range}`,
    { cache: 'no-store', signal },
  )
  const body = await response.json()
  if (!response.ok) throw new Error(body.error ?? 'Reporting data could not be loaded.')
  return body.report as ReportingSummary
}

const TASK_LABELS: Record<string, string> = {
  email: 'Email', call: 'Calls', research: 'Research', enrichment: 'Enrichment',
  follow_up: 'Follow-ups', internal: 'Internal', linkedin: 'LinkedIn',
}

/**
 * Reporting & analytics. All figures come from
 * /api/analytics/reporting (live workspace rows for the selected
 * range) plus the Overview and CRM-health endpoints. The legacy
 * dashboard `data`/`contacts`/`outcomes` props are accepted for the
 * shell's call site but no longer displayed: they were all-time
 * counts capped at 100 tasks / 50 drafts, mislabelled with the
 * selected range (12 Dec 2026).
 */
export function ReportsView({ workspaceId, loading = false, currencyCode = 'KES' }: {
  data: LegacyReports | null
  contacts: Contact[]
  outcomes: Deal[]
  workspaceId: string | null
  loading?: boolean
  currencyCode?: string
}) {
  const [range, setRange] = useState<7 | 30 | 90>(30)
  // Keyed by range: a previous range's figures must never render under
  // the newly selected range's label while the fetch is in flight
  // (live bug 12 Dec 2026 — 30d values relabelled as 7d/90d).
  const [loaded, setLoaded] = useState<{ range: number; report: ReportingSummary } | null>(null)
  const [error, setError] = useState('')
  const [downloading, setDownloading] = useState<number | null>(null)
  const report = loaded && loaded.range === range && loaded.report.rangeDays === range ? loaded.report : null

  useEffect(() => {
    if (!workspaceId) return
    const controller = new AbortController()
    setError('')
    fetchReport(workspaceId, range, controller.signal)
      .then((next) => {
        if (controller.signal.aborted) return
        if (next.rangeDays !== range) throw new Error('Reporting data returned for the wrong range.')
        setLoaded({ range, report: next })
      })
      .catch((reason) => {
        if (controller.signal.aborted) return
        setError(reason instanceof Error ? reason.message : 'Reporting data could not be loaded.')
      })
    return () => { controller.abort() }
  }, [workspaceId, range])

  const download = async (days: 1 | 7 | 30) => {
    if (!workspaceId) return
    setDownloading(days)
    try {
      // Fetch that exact window live — never relabel another range's data.
      downloadReport(days === range && report ? report : await fetchReport(workspaceId, days), days)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Report download failed.')
    } finally {
      setDownloading(null)
    }
  }

  if (!workspaceId) {
    return <div className="rounded-2xl border border-dashed border-border bg-card p-10 text-center"><p className="font-medium">Select a workspace</p><p className="mt-2 text-sm text-muted-foreground">Reporting shows live data for the selected workspace.</p></div>
  }
  const summary = range === 7 ? 'last 7 days' : range === 90 ? 'last 90 days' : 'last 30 days'
  const kpis = !report ? [] : [
    { icon: CheckCircle2, value: `${report.metrics.completionRate}%`, label: `Task completion · ${summary}`, note: `${report.metrics.tasksCompleted} completed · ${report.metrics.tasksCreated} created` },
    { icon: Clock3, value: String(report.metrics.overdueTasks), label: 'Overdue tasks · current', note: 'Open tasks past their due date' },
    { icon: Mail, value: String(report.metrics.outreachDrafts), label: `Outreach drafts · ${summary}`, note: 'Drafts created in this window' },
    { icon: TrendingUp, value: String(report.metrics.prospectsWithoutNextStep), label: 'Prospects needing next step · current', note: `No next action and no open task · ${report.metrics.prospectsWithOpenTaskNoNextAction} more have an open task (${report.metrics.triageNoNextStep} with no next action in Triage) · ${report.metrics.savedProspects} saved` },
  ]

  return (
    <div className="flex flex-col gap-6">
      <OverviewDashboard workspaceId={workspaceId} currencyCode={currencyCode} />
      <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-primary">Reports</p>
          <h2 className="mt-2 text-3xl font-semibold tracking-tight">Understand what is moving your pipeline.</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            {report ? <>Live workspace data for the {summary} · updated {new Date(report.generatedAt).toLocaleString()}</> : <>Loading live workspace data for the {summary}…</>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {([1, 7, 30] as const).map((days) => (
            <Button key={days} size="sm" variant="outline" disabled={downloading !== null} onClick={() => download(days)}>
              <Download className="size-4" />{days === 1 ? 'Daily' : days === 7 ? 'Weekly' : 'Monthly'}
            </Button>
          ))}
          {([7, 30, 90] as const).map((value) => (
            <Button key={value} size="sm" variant={range === value ? 'default' : 'outline'} onClick={() => setRange(value)}>{value}d</Button>
          ))}
        </div>
      </div>
      {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">{error}</p>}
      {(loading || !report) && !error && (
        <div className="space-y-4" aria-label={`Loading reports for the ${summary}`}>
          <p className="text-sm text-muted-foreground">Loading live reporting data for the {summary}…</p>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{[0, 1, 2, 3].map((index) => <div key={index} className="h-24 animate-pulse rounded-2xl bg-muted" />)}</div>
        </div>
      )}
      {!report && error && (
        <div className="rounded-2xl border border-dashed border-border bg-card p-10 text-center"><p className="font-medium">Reports could not be loaded for the {summary}</p><p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">Pick another range or reload the page to try again.</p></div>
      )}
      {report && <>
      <PipelineAnalytics contacts={report.contacts} outcomes={report.outcomes} emailCounts={report.emailCounts} range={range} currencyCode={currencyCode} />
      <CrmReportSummary workspaceId={workspaceId} range={range} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map(({ icon: Icon, value, label, note }) => (
          <div key={label} className="rounded-2xl border border-border bg-card p-5">
            <Icon className="size-5 text-primary" />
            <p className="mt-4 text-3xl font-semibold">{value}</p>
            <p className="mt-1 text-sm text-muted-foreground">{label}</p>
            <p className="mt-1 text-xs text-muted-foreground">{note}</p>
          </div>
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-border bg-card p-6">
          <div className="mb-5 flex items-center gap-3"><BarChart3 className="size-5 text-primary" /><div><h3 className="font-semibold">Work mix</h3><p className="text-sm text-muted-foreground">Tasks created in the {summary}, by type</p></div></div>
          <Bars entries={report.taskTypes} labels={TASK_LABELS} empty={`No tasks created in the ${summary}.`} />
        </section>
        <section className="rounded-2xl border border-border bg-card p-6">
          <div className="mb-5 flex items-center gap-3"><TrendingUp className="size-5 text-primary" /><div><h3 className="font-semibold">Activity signals</h3><p className="text-sm text-muted-foreground">{report.activityInRange} pipeline events in the {summary}</p></div></div>
          <Bars entries={report.activityByType} empty={`No activity recorded in the ${summary}.`} />
        </section>
        <section className="rounded-2xl border border-border bg-card p-6">
          <div className="mb-5 flex items-center gap-3"><CalendarCheck className="size-5 text-primary" /><div><h3 className="font-semibold">Bookings</h3><p className="text-sm text-muted-foreground">{report.bookings ? `${report.bookings.inRange} booked in the ${summary} (status breakdown for the same window) · ${report.bookings.upcoming} upcoming · current` : 'Booking data is not set up for this workspace yet.'}</p></div></div>
          {report.bookings && <Bars entries={report.bookings.byStatus} empty={`No bookings in the ${summary}.`} />}
        </section>
        <section className="rounded-2xl border border-border bg-card p-6">
          <div className="mb-5 flex items-center gap-3"><Workflow className="size-5 text-primary" /><div><h3 className="font-semibold">Sequences</h3><p className="text-sm text-muted-foreground">{report.sequences ? `${report.sequences.total} sequences · current · ${report.sequences.eventsInRange} events in the ${summary} (breakdown for the same window)` : 'Sequence data is not set up for this workspace yet.'}</p></div></div>
          {report.sequences && <Bars entries={report.sequences.eventsByType} empty={`No sequence events in the ${summary}.`} />}
          {report.sequences && <p className="mt-4 text-xs text-muted-foreground">“Sent” counts sequence steps marked sent in Prospect OS in the {summary}. Tracked delivery/opens/replies appear under Email events.</p>}
        </section>
        <section className="rounded-2xl border border-border bg-card p-6">
          <div className="mb-5 flex items-center gap-3"><MessagesSquare className="size-5 text-primary" /><div><h3 className="font-semibold">Live chat</h3><p className="text-sm text-muted-foreground">{report.chats ? `${report.chats.inRange} conversations started in the ${summary} (status breakdown for the same window) · ${report.chats.openNow} open now · current` : 'Live chat data is not set up for this workspace yet.'}</p></div></div>
          {report.chats && <Bars entries={report.chats.byStatus} empty={`No chat conversations in the ${summary}.`} />}
        </section>
        <section className="rounded-2xl border border-border bg-card p-6">
          <div className="mb-5 flex items-center gap-3"><Mail className="size-5 text-primary" /><div><h3 className="font-semibold">Email events</h3><p className="text-sm text-muted-foreground">Tracked email events in the {summary}</p></div></div>
          <Bars entries={Object.entries(report.emailCounts).sort((a, b) => b[1] - a[1]) as [string, number][]} empty={`No email events tracked in the ${summary}.`} />
          <p className="mt-4 text-xs text-muted-foreground">Provider-tracked delivery, opens and replies. Sequence steps marked sent are counted under Sequences, not here — so sequence “sent” can be above zero while tracked email events are zero.</p>
        </section>
      </div>
      </>}
    </div>
  )
}
