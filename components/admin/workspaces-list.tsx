'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import useSWR from 'swr'
import { ChevronRight, Plus, Search } from 'lucide-react'
import { Badge, EmptyState, Notice, PLAN_LABELS, PageHeader, Skeleton, fetcher, fmtDate, inputClass, statusTone } from '@/components/admin/ui'

type Row = {
  id: string; name: string; company_name: string; created_at: string; owner_email: string | null
  plan: string; subscription_status: string | null; current_period_end: string | null; manual: boolean; members: number; campaigns: number
}

export function WorkspacesList() {
  const { data, error, isLoading } = useSWR<{ workspaces: Row[] }>('/api/admin/workspaces', fetcher)
  const [query, setQuery] = useState('')
  const [plan, setPlan] = useState('all')

  const rows = useMemo(() => {
    const term = query.trim().toLowerCase()
    return (data?.workspaces ?? []).filter((row) => (plan === 'all' || row.plan === plan) && (!term || [row.name, row.company_name, row.owner_email ?? ''].some((value) => value.toLowerCase().includes(term))))
  }, [data, query, plan])

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Platform" title="Workspaces" description="Every company on the platform. Open a workspace to change its plan, manage its team and review its usage." actions={
        <Link href="/admin/workspaces/new" className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"><Plus className="size-4" />New workspace</Link>
      } />
      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input className={`${inputClass} pl-9`} placeholder="Search by workspace, company or owner email" aria-label="Search workspaces" value={query} onChange={(event) => setQuery(event.target.value)} />
        </div>
        <select className={`${inputClass} sm:w-48`} aria-label="Filter by plan" value={plan} onChange={(event) => setPlan(event.target.value)}>
          <option value="all">All plans</option>
          {Object.entries(PLAN_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </div>
      {error && <Notice tone="danger">{error.message}</Notice>}

      {isLoading ? <Skeleton className="h-64" /> : rows.length === 0 ? <EmptyState>No workspaces match your filters.</EmptyState> : (
        <div className="overflow-hidden rounded-2xl border border-border bg-card">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="border-b border-border bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground">
                <tr><th className="px-4 py-3 font-medium">Workspace</th><th className="px-4 py-3 font-medium">Owner</th><th className="px-4 py-3 font-medium">Plan</th><th className="px-4 py-3 text-right font-medium">Seats</th><th className="px-4 py-3 text-right font-medium">Campaigns</th><th className="px-4 py-3 font-medium">Created</th><th className="w-8 px-4 py-3"><span className="sr-only">Open</span></th></tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((row) => (
                  <tr key={row.id} className="transition-colors hover:bg-muted/40">
                    <td className="px-4 py-3">
                      <Link href={`/admin/workspaces/${row.id}`} className="font-medium hover:text-primary hover:underline">{row.name}</Link>
                      <p className="text-xs text-muted-foreground">{row.company_name}</p>
                    </td>
                    <td className="max-w-[200px] truncate px-4 py-3 text-muted-foreground">{row.owner_email ?? '—'}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge tone={row.plan === 'free' ? 'neutral' : 'primary'}>{PLAN_LABELS[row.plan] ?? row.plan}</Badge>
                        {row.subscription_status && row.plan !== 'free' && row.subscription_status !== 'active' && <Badge tone={statusTone(row.subscription_status)}>{row.subscription_status}</Badge>}
                        {row.manual && <Badge tone="warning">Manual</Badge>}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">{row.members}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{row.campaigns}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">{fmtDate(row.created_at)}</td>
                    <td className="px-4 py-3"><Link href={`/admin/workspaces/${row.id}`} aria-label={`Open ${row.name}`}><ChevronRight className="size-4 text-muted-foreground" /></Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="border-t border-border px-4 py-2.5 text-xs text-muted-foreground">{rows.length} of {data?.workspaces.length} workspaces</p>
        </div>
      )}
    </div>
  )
}
