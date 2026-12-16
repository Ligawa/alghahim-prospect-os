'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import useSWR from 'swr'
import { ChevronRight, Plus, Search } from 'lucide-react'
import { Badge, EmptyState, Notice, PLAN_LABELS, PageHeader, Skeleton, fetcher, fmtDate, inputClass, postJson, statusTone } from '@/components/admin/ui'
import { Button } from '@/components/ui/button'
import { protectedConfirmPhrase, type WorkspaceLifecycleAction } from '@/lib/admin-lifecycle'

type Row = {
  id: string; name: string; company_name: string; created_at: string; owner_email: string | null
  plan: string; subscription_status: string | null; current_period_end: string | null; manual: boolean; members: number; campaigns: number
  lifecycle_status?: string; protected?: boolean; active_for?: string
  subscription_expires_at?: string | null; subscription_expiry_label?: string; grace_ends_at?: string | null
}

export function WorkspacesList() {
  const { data, error, isLoading, mutate } = useSWR<{ workspaces: Row[]; currentUserRole?: string }>('/api/admin/workspaces', fetcher)
  const [query, setQuery] = useState('')
  const [plan, setPlan] = useState('all')
  const [message, setMessage] = useState<{ tone: 'primary' | 'danger'; text: string } | null>(null)
  const [target, setTarget] = useState<{ row: Row; action: WorkspaceLifecycleAction } | null>(null)
  const [confirmName, setConfirmName] = useState('')
  const [confirmProtected, setConfirmProtected] = useState('')
  const [busy, setBusy] = useState(false)
  const isOwner = data?.currentUserRole === 'owner'

  async function runLifecycle() {
    if (!target) return
    setBusy(true)
    setMessage(null)
    try {
      const result = await postJson(`/api/admin/workspaces/${target.row.id}/lifecycle`, { action: target.action, confirmName, confirmProtected })
      setTarget(null); setConfirmName(''); setConfirmProtected('')
      await mutate()
      setMessage({ tone: 'primary', text: result.message ?? 'Workspace updated.' })
    } catch (caught) {
      setMessage({ tone: 'danger', text: caught instanceof Error ? caught.message : 'Action failed.' })
    } finally { setBusy(false) }
  }

  const rows = useMemo(() => {
    const term = query.trim().toLowerCase()
    return (data?.workspaces ?? []).filter((row) => (plan === 'all' || row.plan === plan) && (!term || [row.name, row.company_name, row.owner_email ?? ''].some((value) => value.toLowerCase().includes(term))))
  }, [data, query, plan])

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Platform" title="Workspaces" description="Every company on the platform, how long it has been active, and when its subscription expires. Open a workspace to change its plan, manage its team and review its usage." actions={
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
      {message && <Notice tone={message.tone}>{message.text}</Notice>}

      {isLoading ? <Skeleton className="h-64" /> : rows.length === 0 ? <EmptyState>No workspaces match your filters.</EmptyState> : (
        <div className="overflow-hidden rounded-2xl border border-border bg-card">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1080px] text-left text-sm">
              <thead className="border-b border-border bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground">
                <tr><th className="px-4 py-3 font-medium">Workspace</th><th className="px-4 py-3 font-medium">Owner</th><th className="px-4 py-3 font-medium">Plan</th><th className="px-4 py-3 text-right font-medium">Seats</th><th className="px-4 py-3 text-right font-medium">Campaigns</th><th className="px-4 py-3 font-medium">Active for</th><th className="px-4 py-3 font-medium">Subscription expiry</th>{isOwner && <th className="px-4 py-3 font-medium">Actions</th>}<th className="w-8 px-4 py-3"><span className="sr-only">Open</span></th></tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((row) => (
                  <tr key={row.id} className="transition-colors hover:bg-muted/40">
                    <td className="px-4 py-3">
                      <Link href={`/admin/workspaces/${row.id}`} className="font-medium hover:text-primary hover:underline">{row.name}</Link>
                      <p className="text-xs text-muted-foreground">{row.company_name}</p>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {row.lifecycle_status && row.lifecycle_status !== 'active' && <Badge tone="danger">{row.lifecycle_status}</Badge>}
                        {row.protected && <Badge tone="warning">Protected/internal</Badge>}
                      </div>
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
                    <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">{row.lifecycle_status && row.lifecycle_status !== 'active' ? 'Was active ' : 'Active for '}{row.active_for ?? '—'}<p className="text-xs">since {fmtDate(row.created_at)}</p></td>
                    <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">{row.subscription_expires_at ? fmtDate(row.subscription_expires_at) : 'No expiry'}<p className="text-xs">{row.subscription_expiry_label ?? ''}</p></td>
                    {isOwner && (
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1.5">
                          {row.lifecycle_status === 'active' || !row.lifecycle_status ? (
                            <Button size="sm" variant="outline" onClick={() => { setTarget({ row, action: 'suspend' }); setConfirmName(''); setConfirmProtected('') }}>Suspend workspace</Button>
                          ) : (
                            <Button size="sm" variant="outline" onClick={() => { setTarget({ row, action: 'reactivate' }); setConfirmName(row.name); setConfirmProtected('') }}>Reactivate</Button>
                          )}
                          {row.lifecycle_status !== 'deleted' && (
                            <Button size="sm" variant="destructive" onClick={() => { setTarget({ row, action: 'delete' }); setConfirmName(''); setConfirmProtected('') }}>Delete workspace</Button>
                          )}
                        </div>
                      </td>
                    )}
                    <td className="px-4 py-3"><Link href={`/admin/workspaces/${row.id}`} aria-label={`Open ${row.name}`}><ChevronRight className="size-4 text-muted-foreground" /></Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="border-t border-border px-4 py-2.5 text-xs text-muted-foreground">{rows.length} of {data?.workspaces.length} workspaces</p>
        </div>
      )}
      {target && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4" role="presentation" onClick={() => setTarget(null)}>
          <div role="dialog" aria-modal="true" aria-labelledby="workspace-lifecycle-title" className="w-full max-w-md rounded-2xl border border-border bg-card p-5 shadow-lg" onClick={(event) => event.stopPropagation()}>
            <h2 id="workspace-lifecycle-title" className={`font-semibold ${target.action === 'delete' ? 'text-destructive' : ''}`}>
              {target.action === 'delete' ? 'Delete workspace' : target.action === 'suspend' ? 'Suspend workspace' : 'Reactivate workspace'}
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">
              {target.action === 'reactivate'
                ? <>Restore member access to <strong className="text-foreground">{target.row.name}</strong>?</>
                : <>{target.action === 'delete' ? 'Soft-delete' : 'Suspend'} <strong className="text-foreground">{target.row.name}</strong>? Members will be blocked with a clear message. Billing, subscription and audit records are preserved{target.action === 'delete' ? ' and the workspace can be reactivated by the owner' : ''}.</>}
              {target.row.protected && target.action !== 'reactivate' ? ' This is a protected/internal workspace, so an extra safeguard phrase is required.' : ''}
            </p>
            {target.action !== 'reactivate' && (
              <label className="mt-4 flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
                Type {target.row.name} to confirm
                <input autoFocus className={inputClass} value={confirmName} onChange={(event) => setConfirmName(event.target.value)} placeholder={target.row.name} />
              </label>
            )}
            {target.row.protected && target.action !== 'reactivate' && (
              <label className="mt-3 flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
                Type {protectedConfirmPhrase(target.action)} as an extra safeguard
                <input className={inputClass} value={confirmProtected} onChange={(event) => setConfirmProtected(event.target.value)} placeholder={protectedConfirmPhrase(target.action)} />
              </label>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <Button size="sm" variant="outline" disabled={busy} onClick={() => setTarget(null)}>Cancel</Button>
              <Button size="sm" variant={target.action === 'delete' ? 'destructive' : 'default'} disabled={busy || (target.action !== 'reactivate' && confirmName.trim() !== target.row.name) || Boolean(target.row.protected && target.action !== 'reactivate' && confirmProtected.trim() !== protectedConfirmPhrase(target.action))} onClick={() => void runLifecycle()}>
                {busy ? 'Working…' : target.action === 'delete' ? 'Delete workspace' : target.action === 'suspend' ? 'Suspend workspace' : 'Reactivate workspace'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
