'use client'

import { useEffect, useState } from 'react'
import { BarChart3, DollarSign, MailCheck, Reply } from 'lucide-react'

type Analytics = { pipelineValue: number; byStage: Record<string, { count: number; value: number }>; eventCounts: Record<string, number> }

export function PipelineAnalytics() {
  const [data, setData] = useState<Analytics | null>(null)
  const [error, setError] = useState('')
  useEffect(() => { fetch('/api/analytics/pipeline', { cache: 'no-store' }).then(async (response) => { const body = await response.json(); if (!response.ok) throw new Error(body.error ?? 'Analytics unavailable.'); setData(body) }).catch((reason) => setError(reason instanceof Error ? reason.message : 'Analytics unavailable.')) }, [])
  if (error) return <section className="rounded-2xl border border-destructive/30 bg-destructive/5 p-5 text-sm text-destructive">{error}</section>
  if (!data) return <section className="rounded-2xl border border-border bg-card p-5 text-sm text-muted-foreground">Loading pipeline analytics…</section>
  return <section className="space-y-4"><div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"><div className="rounded-2xl border border-border bg-card p-5"><DollarSign className="size-5 text-primary" /><p className="mt-4 text-2xl font-semibold">{data.pipelineValue.toLocaleString()}</p><p className="text-sm text-muted-foreground">Attributed pipeline value</p></div><div className="rounded-2xl border border-border bg-card p-5"><BarChart3 className="size-5 text-primary" /><p className="mt-4 text-2xl font-semibold">{data.byStage.qualified?.count ?? 0}</p><p className="text-sm text-muted-foreground">Qualified opportunities</p></div><div className="rounded-2xl border border-border bg-card p-5"><MailCheck className="size-5 text-primary" /><p className="mt-4 text-2xl font-semibold">{data.eventCounts.delivered ?? 0}</p><p className="text-sm text-muted-foreground">Delivered emails</p></div><div className="rounded-2xl border border-border bg-card p-5"><Reply className="size-5 text-primary" /><p className="mt-4 text-2xl font-semibold">{data.eventCounts.replied ?? 0}</p><p className="text-sm text-muted-foreground">Replies tracked</p></div></div><div className="rounded-2xl border border-border bg-card p-5"><h3 className="font-semibold">Pipeline by stage</h3><div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{Object.entries(data.byStage).map(([stage, value]) => <div key={stage} className="rounded-xl bg-muted/60 p-4"><p className="text-sm capitalize text-muted-foreground">{stage}</p><p className="mt-2 text-xl font-semibold">{value.count}</p><p className="text-xs text-muted-foreground">{value.value.toLocaleString()} attributed</p></div>)}</div></div></section>
}
