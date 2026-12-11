'use client'

import { useEffect, useState } from 'react'
import { Activity, CheckCircle2, Clock3, LifeBuoy, Workflow } from 'lucide-react'

type Summary = {
  tickets: {
    total: number
    open: number
    waiting: number
    resolved: number
    byStatus: Record<string, number>
    byPriority: Record<string, number>
    averageResolutionHours: number | null
  }
  activityByType: Record<string, number>
  activityInRange: number
  range: number
  automations: { total: number; enabled: number }
  generatedAt: string
}

export function CrmReportSummary({ workspaceId, range }: { workspaceId: string | null; range: 7 | 30 | 90 }) {
  const [loaded, setLoaded] = useState<{ range: number; summary: Summary } | null>(null)
  const summary = loaded && loaded.range === range && loaded.summary.range === range ? loaded.summary : null
  const [error, setError] = useState('')

  useEffect(() => {
    if (!workspaceId) {
      setError('Select a workspace to load CRM reporting.')
      return
    }
    const controller = new AbortController()
    setError('')
    fetch(`/api/crm/reports?workspaceId=${encodeURIComponent(workspaceId)}&range=${range}`, { cache: 'no-store', signal: controller.signal })
      .then(async (response) => {
        const body = await response.json()
        if (!response.ok) throw new Error(body.error ?? 'CRM reporting could not be loaded.')
        if (controller.signal.aborted) return
        if (body.range !== range) throw new Error('CRM reporting returned for the wrong range.')
        setLoaded({ range, summary: body })
      })
      .catch((reason) => {
        if (controller.signal.aborted) return
        setError(reason instanceof Error ? reason.message : 'CRM reporting could not be loaded.')
      })
    return () => { controller.abort() }
  }, [workspaceId, range])

  return <section className="space-y-4 rounded-2xl border border-border bg-card p-5">
    <div><p className="font-mono text-xs uppercase tracking-[0.16em] text-primary">Support & operations</p><h3 className="mt-1 text-lg font-semibold">CRM health</h3><p className="mt-1 text-sm text-muted-foreground">Ticket counts are current; CRM events below are for the last {range} days.</p></div>
    {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">{error}</p>}
    {summary && <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Metric icon={LifeBuoy} label="Open tickets" value={summary.tickets.open} detail={`${summary.tickets.total} total`} />
        <Metric icon={Clock3} label="Waiting" value={summary.tickets.waiting} detail="Needs a customer or team response" />
        <Metric icon={CheckCircle2} label="Resolved" value={summary.tickets.resolved} detail={summary.tickets.averageResolutionHours === null ? 'No resolution time yet' : `Average ${summary.tickets.averageResolutionHours} hours`} />
        <Metric icon={Workflow} label="Enabled automations" value={summary.automations.enabled} detail={`${summary.automations.total} workspace rules`} />
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <CountList title="Tickets by priority · current" values={summary.tickets.byPriority} empty="No tickets to report." />
        <CountList title="Tickets by status · current" values={summary.tickets.byStatus} empty="No tickets to report." />
      </div>
      <p className="flex items-center gap-2 text-xs text-muted-foreground"><Activity className="size-3.5" />{summary.activityInRange} CRM events in the last {summary.range} days · Updated {new Date(summary.generatedAt).toLocaleString()}</p>
    </>}
    {!summary && !error && <p className="text-sm text-muted-foreground">Loading CRM health for the last {range} days…</p>}
  </section>
}

function Metric({ icon: Icon, label, value, detail }: { icon: typeof LifeBuoy; label: string; value: number; detail: string }) {
  return <div className="rounded-xl border border-border bg-background p-4"><Icon className="size-4 text-primary" /><p className="mt-3 text-2xl font-semibold">{value}</p><p className="text-sm font-medium">{label}</p><p className="mt-1 text-xs text-muted-foreground">{detail}</p></div>
}

function CountList({ title, values, empty }: { title: string; values: Record<string, number>; empty: string }) {
  const entries = Object.entries(values).sort(([, first], [, second]) => second - first)
  return <div className="rounded-xl border border-border bg-background p-4"><h4 className="mb-3 text-sm font-semibold">{title}</h4>{entries.length ? <div className="space-y-2">{entries.map(([key, count]) => <div key={key} className="flex justify-between gap-4 text-sm"><span className="capitalize text-muted-foreground">{key.replaceAll('_', ' ')}</span><span className="font-medium">{count}</span></div>)}</div> : <p className="text-sm text-muted-foreground">{empty}</p>}</div>
}
