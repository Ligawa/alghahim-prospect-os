'use client'

import { useEffect, useState } from 'react'
import { BarChart3, DollarSign, MailCheck, Reply } from 'lucide-react'

type Contact = { lead_id: string }
type Deal = { lead_id: string; stage: string; deal_value: number | null }
type Analytics = { eventCounts: Record<string, number> }
const STAGES = ['new', 'contacted', 'qualified', 'proposal', 'negotiation', 'won', 'lost']

export function PipelineAnalytics({ contacts, outcomes }: { contacts: Contact[]; outcomes: Deal[] }) {
  const [events, setEvents] = useState<Analytics | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    fetch('/api/analytics/pipeline', { cache: 'no-store' }).then(async (response) => {
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'Email analytics unavailable.')
      if (active) setEvents({ eventCounts: body.eventCounts ?? {} })
    }).catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : 'Email analytics unavailable.') })
    return () => { active = false }
  }, [])

  const outcomesByLead = new Map(outcomes.map((item) => [item.lead_id, item]))
  const byStage = Object.fromEntries(STAGES.map((stage) => [stage, { count: 0, value: 0 }]))
  for (const contact of contacts) {
    const outcome = outcomesByLead.get(contact.lead_id)
    const stage = STAGES.includes(outcome?.stage ?? '') ? outcome!.stage : 'new'
    byStage[stage].count += 1
    byStage[stage].value += Number(outcome?.deal_value ?? 0)
  }
  const pipelineValue = Object.values(byStage).reduce((total, stage) => total + stage.value, 0)
  return <section className="space-y-4">
    {error && <p role="status" className="rounded-lg border border-border bg-card px-4 py-3 text-xs text-muted-foreground">{error}</p>}
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <div className="rounded-2xl border border-border bg-card p-5"><DollarSign className="size-5 text-primary" /><p className="mt-4 text-2xl font-semibold">{pipelineValue.toLocaleString()}</p><p className="text-sm text-muted-foreground">Attributed pipeline value</p></div>
      <div className="rounded-2xl border border-border bg-card p-5"><BarChart3 className="size-5 text-primary" /><p className="mt-4 text-2xl font-semibold">{byStage.qualified.count}</p><p className="text-sm text-muted-foreground">Qualified opportunities</p></div>
      <div className="rounded-2xl border border-border bg-card p-5"><MailCheck className="size-5 text-primary" /><p className="mt-4 text-2xl font-semibold">{events?.eventCounts.delivered ?? 0}</p><p className="text-sm text-muted-foreground">Delivered emails</p></div>
      <div className="rounded-2xl border border-border bg-card p-5"><Reply className="size-5 text-primary" /><p className="mt-4 text-2xl font-semibold">{events?.eventCounts.replied ?? 0}</p><p className="text-sm text-muted-foreground">Replies tracked</p></div>
    </div>
    <div className="rounded-2xl border border-border bg-card p-5">
      <h3 className="font-semibold">Pipeline by stage</h3>
      <p className="mt-1 text-xs text-muted-foreground">Counts match saved prospects in your CRM. Prospects without a stage are included in New.</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{STAGES.map((stage) => <div key={stage} className="rounded-xl bg-muted/60 p-4"><p className="text-sm capitalize text-muted-foreground">{stage}</p><p className="mt-2 text-xl font-semibold">{byStage[stage].count}</p><p className="text-xs text-muted-foreground">{byStage[stage].value.toLocaleString()} attributed</p></div>)}</div>
    </div>
  </section>
}
