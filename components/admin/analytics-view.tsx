'use client'

import useSWR from 'swr'
import { BarChart3, Download } from 'lucide-react'
import { EmptyState, Notice, PageHeader, Panel, Skeleton, fetcher } from '@/components/admin/ui'

type Analytics = {
  generatedAt: string
  sources: Record<string, string>
  totals: Record<string, number>
  revenueByDay: { date: string; revenueKes: number; payments: number }[]
  subscriptionsByPlan: { plan: string; active: number; trial: number; pastDue: number; suspended: number; other?: number; total?: number }[]
  subscriptionsError?: string | null
  subscriptionsByStatus: { status: string; count: number }[]
  signupsByDay: { date: string; workspaces: number }[]
  formsByDay: { date: string; inquiries: number; formSubmissions: number }[]
  datasetCountries: { country: string; businesses: number }[]
}

const COLORS = ['#ea580c', '#f59e0b', '#0ea5e9', '#22c55e', '#a855f7', '#ef4444', '#64748b']

function BarChart({ data, label }: { data: { label: string; value: number }[]; label: string }) {
  const max = Math.max(1, ...data.map((d) => d.value))
  if (data.every((d) => d.value === 0)) return <EmptyState>No {label} recorded in this period yet — verified zero from the database.</EmptyState>
  return (
    <div className="flex h-44 items-end gap-1" role="img" aria-label={label}>
      {data.map((d) => (
        <div key={d.label} className="group flex h-full flex-1 flex-col justify-end" title={`${d.label}: ${d.value.toLocaleString()}`}>
          <div className="w-full rounded-t bg-primary transition-all group-hover:bg-primary/70" style={{ height: `${Math.max(2, (d.value / max) * 100)}%` }} />
        </div>
      ))}
    </div>
  )
}

function PieChart({ data, label }: { data: { label: string; value: number }[]; label: string }) {
  const total = data.reduce((sum, d) => sum + d.value, 0)
  if (!total) return <EmptyState>No {label} yet — verified zero from the database.</EmptyState>
  let offset = 0
  const slices = data.filter((d) => d.value > 0).map((d, i) => {
    const fraction = d.value / total
    const slice = { ...d, color: COLORS[i % COLORS.length], dash: `${fraction * 100} ${100 - fraction * 100}`, offset: 25 - offset * 100 }
    offset += fraction
    return slice
  })
  return (
    <div className="flex items-center gap-6">
      <svg viewBox="0 0 42 42" className="size-36 shrink-0" role="img" aria-label={label}>
        {slices.map((s) => <circle key={s.label} cx="21" cy="21" r="15.915" fill="none" stroke={s.color} strokeWidth="7" strokeDasharray={s.dash} strokeDashoffset={s.offset} />)}
      </svg>
      <ul className="flex flex-col gap-1.5 text-sm">
        {slices.map((s) => <li key={s.label} className="flex items-center gap-2"><span className="size-3 rounded-sm" style={{ background: s.color }} />{s.label}: <strong>{s.value.toLocaleString()}</strong></li>)}
      </ul>
    </div>
  )
}

function ExportButtons({ report }: { report: string }) {
  return (
    <span className="flex gap-1.5">
      {(['csv', 'xls', 'pdf'] as const).map((format) => (
        <a key={format} href={`/api/admin/export?report=${report}&format=${format}`} target={format === 'pdf' ? '_blank' : undefined} className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium hover:bg-muted">
          <Download className="size-3.5" />{format === 'xls' ? 'Excel' : format.toUpperCase()}
        </a>
      ))}
    </span>
  )
}

export function AnalyticsView() {
  const { data, error, isLoading } = useSWR<Analytics>('/api/admin/analytics', fetcher, { refreshInterval: 60000 })
  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Platform console" title="Analytics" description="Every figure is a live count from the database table named under each chart. No estimates." actions={<ExportButtons report="analytics" />} />
      {error && <Notice tone="danger">{error.message}</Notice>}
      {data?.subscriptionsError && <Notice tone="danger">Subscription figures could not be loaded ({data.subscriptionsError}). The zeros below are NOT verified — check the workspace_subscriptions schema/migrations.</Notice>}
      {isLoading || !data ? <Skeleton className="h-96" /> : (
        <>
          <div className="grid gap-6 lg:grid-cols-2">
            <Panel title="Revenue by day — last 30 days (KES)" icon={BarChart3} description={`Source: ${data.sources.revenueByDay}`} actions={<ExportButtons report="transactions" />}>
              <BarChart label="revenue" data={data.revenueByDay.map((d) => ({ label: d.date, value: d.revenueKes }))} />
            </Panel>
            <Panel title="Subscriptions by status" description={`Source: ${data.sources.subscriptionsByStatus}`} actions={<ExportButtons report="subscriptions" />}>
              <PieChart label="subscriptions" data={data.subscriptionsByStatus.map((d) => ({ label: d.status, value: d.count }))} />
            </Panel>
            <Panel title="Subscriptions by plan" description={`Source: ${data.sources.subscriptionsByPlan}`}>
              <div className="overflow-x-auto"><table className="w-full text-left text-sm">
                <thead className="text-xs uppercase tracking-wide text-muted-foreground"><tr><th className="pb-2">Plan</th><th className="pb-2">Active</th><th className="pb-2">Pilot/trial</th><th className="pb-2">Past due/grace</th><th className="pb-2">Suspended</th><th className="pb-2">Inactive/other</th><th className="pb-2">Total</th></tr></thead>
                <tbody className="divide-y divide-border">{data.subscriptionsByPlan.map((row) => (
                  <tr key={row.plan}><td className="py-2.5 font-medium capitalize">{row.plan}</td><td>{row.active}</td><td>{row.trial}</td><td>{row.pastDue}</td><td>{row.suspended}</td><td>{row.other ?? 0}</td><td>{row.total ?? row.active + row.trial + row.pastDue + row.suspended + (row.other ?? 0)}</td></tr>
                ))}</tbody>
              </table></div>
            </Panel>
            <Panel title="Dataset coverage by country" description={`Source: ${data.sources.datasetCountries} · ${data.totals.datasetBusinesses.toLocaleString()} businesses, ${data.totals.datasetWithEmail.toLocaleString()} with email, ${data.totals.datasetWithPhone.toLocaleString()} with phone`}>
              <PieChart label="dataset businesses" data={data.datasetCountries.map((d) => ({ label: d.country, value: d.businesses }))} />
            </Panel>
            <Panel title="New workspaces by day — last 30 days" description={`Source: ${data.sources.signupsByDay}`}>
              <BarChart label="workspace signups" data={data.signupsByDay.map((d) => ({ label: d.date, value: d.workspaces }))} />
            </Panel>
            <Panel title="Form submissions by day — last 30 days" description={`Source: ${data.sources.formsByDay}`}>
              <BarChart label="form submissions" data={data.formsByDay.map((d) => ({ label: d.date, value: d.inquiries + d.formSubmissions }))} />
            </Panel>
          </div>
          <p className="text-xs text-muted-foreground">Generated {new Date(data.generatedAt).toLocaleString('en-KE', { timeZone: 'Africa/Nairobi' })} EAT · Activity events (7d): {data.totals.activityEvents7d.toLocaleString()} · Exports contain these same verified figures.</p>
        </>
      )}
    </div>
  )
}
