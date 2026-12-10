'use client'

import { useEffect, useMemo, useState } from 'react'
import { BarChart3, DollarSign, MailCheck, Reply } from 'lucide-react'
import { countEventsInRange, summarizePipeline } from '@/lib/report-utils'

type Contact = { lead_id: string }
type Deal = { lead_id: string; stage: string; deal_value: number | null }
type Analytics = { events: { event_type: string; created_at: string }[] }
const STAGES = ['new', 'contacted', 'qualified', 'proposal', 'negotiation', 'won', 'lost']

export function PipelineAnalytics({ contacts, outcomes, range }: { contacts: Contact[]; outcomes: Deal[]; range: 7 | 30 | 90 }) {
  const [events, setEvents] = useState<Analytics | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    fetch('/api/analytics/pipeline', { cache: 'no-store' }).then(async (response) => {
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'Email analytics unavailable.')
      if (active) setEvents({ events: body.events ?? [] })
    }).catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : 'Email analytics unavailable.') })
    return () => { active = false }
  }, [])

  // Stage counts and totals use the same math as the CRM board, so the two
  // views can never disagree.
  const { byStage, pipelineValue, hasDealValues } = summarizePipeline(contacts, outcomes)
  const eventCounts = useMemo(() => countEventsInRange(events?.events ?? [], range), [events, range])
  return <section className="space-y-4">
    {error && <p role="status" className="rounded-lg border border-border bg-card px-4 py-3 text-xs text-muted-foreground">{error}</p>}
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <div className="rounded-2xl border border-border bg-card p-5"><DollarSign className="size-5 text-primary" /><p className="mt-4 text-2xl font-semibold">{pipelineValue.toLocaleString()}</p><p className="text-sm text-muted-foreground">{hasDealValues ? 'Attributed pipeline value' : 'No deal values entered yet'}</p></div>
      <div className="rounded-2xl border border-border bg-card p-5"><BarChart3 className="size-5 text-primary" /><p className="mt-4 text-2xl font-semibold">{byStage.qualified.count}</p><p className="text-sm text-muted-foreground">Qualified opportunities</p></div>
      <div className="rounded-2xl border border-border bg-card p-5"><MailCheck className="size-5 text-primary" /><p className="mt-4 text-2xl font-semibold">{eventCounts.delivered ?? 0}</p><p className="text-sm text-muted-foreground">Delivered emails · last {range}d</p></div>
      <div className="rounded-2xl border border-border bg-card p-5"><Reply className="size-5 text-primary" /><p className="mt-4 text-2xl font-semibold">{eventCounts.replied ?? 0}</p><p className="text-sm text-muted-foreground">Replies tracked · last {range}d</p></div>
    </div>
    <div className="rounded-2xl border border-border bg-card p-5">
      <h3 className="font-semibold">Pipeline by stage</h3>
      <p className="mt-1 text-xs text-muted-foreground">Counts match saved prospects in your CRM. Prospects without a stage are included in New.</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{STAGES.map((stage) => <div key={stage} className="rounded-xl bg-muted/60 p-4"><p className="text-sm capitalize text-muted-foreground">{stage}</p><p className="mt-2 text-xl font-semibold">{byStage[stage].count}</p><p className="text-xs text-muted-foreground">{byStage[stage].value.toLocaleString()} attributed</p></div>)}</div>
      {!hasDealValues && <p className="mt-3 text-xs text-muted-foreground">No deal values entered yet — add a value to any deal to see pipeline totals here.</p>}
    </div>
  </section>
}
