'use client'

import { BarChart3, MailCheck, Reply, Target } from 'lucide-react'
import { summarizePipeline } from '@/lib/report-utils'
import { formatMoney } from '@/lib/currency'

type Contact = { lead_id: string }
type Deal = { lead_id: string; stage: string; deal_value: number | null }

export function PipelineAnalytics({ contacts, outcomes, emailCounts, range, currencyCode = 'KES' }: { contacts: Contact[]; outcomes: Deal[]; emailCounts: Record<string, number>; range: 7 | 30 | 90; currencyCode?: string }) {
  // Stage counts and totals use the same math as the CRM board, so the two
  // views can never disagree.
  const { byStage, pipelineValue, hasDealValues } = summarizePipeline(contacts, outcomes)
  const eventCounts = emailCounts
  return <section className="space-y-4">
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <div className="rounded-2xl border border-border bg-card p-5"><Target className="size-5 text-primary" /><p className="mt-4 text-2xl font-semibold">{formatMoney(pipelineValue, currencyCode)}</p><p className="text-sm text-muted-foreground">{hasDealValues ? 'Attributed pipeline value · current' : 'No deal values entered yet · current'}</p></div>
      <div className="rounded-2xl border border-border bg-card p-5"><BarChart3 className="size-5 text-primary" /><p className="mt-4 text-2xl font-semibold">{byStage.qualified.count}</p><p className="text-sm text-muted-foreground">Qualified opportunities · current</p></div>
      <div className="rounded-2xl border border-border bg-card p-5"><MailCheck className="size-5 text-primary" /><p className="mt-4 text-2xl font-semibold">{eventCounts.delivered ?? 0}</p><p className="text-sm text-muted-foreground">Delivered emails · last {range}d</p></div>
      <div className="rounded-2xl border border-border bg-card p-5"><Reply className="size-5 text-primary" /><p className="mt-4 text-2xl font-semibold">{eventCounts.replied ?? 0}</p><p className="text-sm text-muted-foreground">Replies tracked · last {range}d</p></div>
    </div>
  </section>
}
