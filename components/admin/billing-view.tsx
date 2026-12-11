'use client'

import { useState } from 'react'
import Link from 'next/link'
import useSWR from 'swr'
import { AlertTriangle, CreditCard, Receipt, TrendingUp } from 'lucide-react'
import { Badge, EmptyState, Notice, PLAN_LABELS, PageHeader, Panel, Skeleton, StatCard, fetcher, fmtDate, fmtMoney, statusTone } from '@/components/admin/ui'

type Billing = {
  payhero?: { enabled: boolean; configured: boolean; testMode: boolean; wallet: { availableBalance: number; currency: string; lowFloat: boolean; thresholdKes: number } | null; walletError: string | null }
  summary: { collected: number; collectedThisMonth: number; successful: number; failed: number; pending: number; activeSubscriptions: number; trialSubscriptions?: number; manualSubscriptions: number; atRisk: number }
  transactions: { reference: string; workspace_id: string; plan: string; amount: number; currency: string; status: string; created_at: string; workspace_name: string; user_email: string | null; provider?: string | null; mpesa_receipt?: string | null }[]
  subscriptions: { workspace_id: string; workspace_name: string; plan: string; status: string; current_period_end: string | null; trial_ends_at?: string | null; grace_ends_at?: string | null; manual: boolean; provider?: string | null }[]
  workspaces: { id: string; name: string }[]
}

export function BillingView() {
  const { data, error, isLoading, mutate } = useSWR<Billing>('/api/admin/billing', fetcher)
  const [actionWorkspace, setActionWorkspace] = useState('')
  const [action, setAction] = useState('grant_pilot')
  const [actionDays, setActionDays] = useState(28)
  const [actionPlan, setActionPlan] = useState('growth')
  const [actionNotice, setActionNotice] = useState('')
  async function runAction() {
    setActionNotice('')
    const response = await fetch('/api/admin/billing/actions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ workspaceId: actionWorkspace, action, days: actionDays, plan: actionPlan }) })
    const body = await response.json().catch(() => ({}))
    setActionNotice(response.ok ? (body.detail ?? 'Done.') : (body.error ?? 'Action failed.'))
    if (response.ok) mutate()
  }
  const [tab, setTab] = useState<'subscriptions' | 'transactions'>('subscriptions')
  const s = data?.summary

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Revenue" title="Billing" description="Subscriptions and payments across every workspace. To change a plan, open the workspace." />
      {error && <Notice tone="danger">{error.message}</Notice>}
      {data?.payhero?.enabled && !data.payhero.configured && <Notice tone="warning">PayHero billing is switched on but API credentials/channel are missing in environment variables.</Notice>}
      {data?.payhero?.wallet?.lowFloat && <Notice tone="danger">PayHero service wallet float is low: {data.payhero.wallet.currency} {data.payhero.wallet.availableBalance.toLocaleString()} (warning below {data.payhero.wallet.currency} {data.payhero.wallet.thresholdKes.toLocaleString()}). Top up the prepaid wallet or M-Pesa collections may fail.</Notice>}
      {data?.payhero?.wallet && !data.payhero.wallet.lowFloat && <Notice tone="primary">PayHero service wallet float: {data.payhero.wallet.currency} {data.payhero.wallet.availableBalance.toLocaleString()}.</Notice>}
      {data?.payhero?.walletError && <Notice tone="warning">Could not read the PayHero service wallet: {data.payhero.walletError}</Notice>}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {isLoading || !s ? Array.from({ length: 4 }, (_, index) => <Skeleton key={index} className="h-28" />) : (
          <>
            <StatCard icon={TrendingUp} label="Collected all time" value={fmtMoney(s.collected)} hint={`${s.successful} successful payments`} />
            <StatCard icon={CreditCard} label="Collected this month" value={fmtMoney(s.collectedThisMonth)} />
            <StatCard icon={Receipt} label="Active paid plans" value={s.activeSubscriptions} hint={`${s.trialSubscriptions ?? 0} on trial · ${s.manualSubscriptions} granted manually`} />
            <StatCard icon={AlertTriangle} label="Needs attention" value={s.atRisk + s.failed} hint={`${s.atRisk} at risk, ${s.failed} failed payments`} />
          </>
        )}
      </div>

      <Panel title="Pilot & billing actions" description="Grant or extend a free pilot, convert to paid, extend grace, mark paid/comp, suspend or reactivate. Every action is audited. 30-day cycle, 2-day grace, then suspended until payment.">
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-sm">Workspace
            <select value={actionWorkspace} onChange={(e) => setActionWorkspace(e.target.value)} className="h-10 min-w-52 rounded-lg border border-border bg-background px-3">
              <option value="">Choose workspace…</option>
              {(data?.workspaces ?? []).map((workspace) => <option key={workspace.id} value={workspace.id}>{workspace.name}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">Action
            <select value={action} onChange={(e) => setAction(e.target.value)} className="h-10 rounded-lg border border-border bg-background px-3">
              <option value="grant_pilot">Grant pilot</option>
              <option value="extend_pilot">Extend pilot</option>
              <option value="end_pilot">End pilot (start grace)</option>
              <option value="convert_pilot_stk">Convert pilot — send STK prompt</option>
              <option value="convert_pilot_comp">Convert pilot — comp 30 days</option>
              <option value="extend_grace">Extend grace</option>
              <option value="mark_paid">Mark paid / comp 30 days</option>
              <option value="suspend">Suspend now</option>
              <option value="reactivate">Reactivate</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">Plan
            <select value={actionPlan} onChange={(e) => setActionPlan(e.target.value)} className="h-10 rounded-lg border border-border bg-background px-3">
              <option value="starter">Starter — KES 1,499</option>
              <option value="growth">Growth — KES 2,999</option>
              <option value="professional">Professional — KES 5,999</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">Days (pilot/grace)
            <input type="number" min={1} max={365} value={actionDays} onChange={(e) => setActionDays(Number(e.target.value))} className="h-10 w-24 rounded-lg border border-border bg-background px-3" />
          </label>
          <button type="button" disabled={!actionWorkspace} onClick={runAction} className="h-10 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground disabled:opacity-50">Apply action</button>
        </div>
        {actionNotice && <p role="status" className="mt-3 text-sm text-muted-foreground">{actionNotice}</p>}
      </Panel>

      <div role="tablist" aria-label="Billing sections" className="flex gap-1 border-b border-border">
        {([['subscriptions', 'Subscriptions'], ['transactions', 'Transactions']] as const).map(([value, label]) => (
          <button key={value} role="tab" aria-selected={tab === value} onClick={() => setTab(value)} className={`-mb-px border-b-2 px-4 py-2.5 text-sm font-medium ${tab === value ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>{label}</button>
        ))}
      </div>

      {!data ? <Skeleton className="h-48" /> : tab === 'subscriptions' ? (
        <Panel>
          {data.subscriptions.length === 0 ? <EmptyState>No paid subscriptions yet. Upgrade a workspace from its page or send a subscription link from New workspace.</EmptyState> : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-left text-sm">
                <thead className="text-xs uppercase tracking-wide text-muted-foreground"><tr><th className="pb-2 font-medium">Workspace</th><th className="pb-2 font-medium">Plan</th><th className="pb-2 font-medium">Status</th><th className="pb-2 font-medium">Source</th><th className="pb-2 font-medium">Period / pilot ends</th><th className="pb-2 font-medium">Grace ends</th></tr></thead>
                <tbody className="divide-y divide-border">
                  {data.subscriptions.map((sub) => (
                    <tr key={sub.workspace_id}>
                      <td className="py-3"><Link href={`/admin/workspaces/${sub.workspace_id}`} className="font-medium hover:text-primary hover:underline">{sub.workspace_name}</Link></td>
                      <td className="py-3">{PLAN_LABELS[sub.plan] ?? sub.plan}</td>
                      <td className="py-3"><Badge tone={statusTone(sub.status)}>{sub.status}</Badge></td>
                      <td className="py-3">{sub.manual ? <Badge tone="warning">Manual</Badge> : <span className="text-muted-foreground">{sub.provider === 'payhero' ? 'PayHero M-Pesa' : 'Paystack'}</span>}</td>
                      <td className="py-3 text-muted-foreground">{sub.status === 'trial' && sub.trial_ends_at ? `Pilot to ${fmtDate(sub.trial_ends_at)}` : sub.current_period_end ? fmtDate(sub.current_period_end) : 'Open-ended'}</td><td className="py-3 text-muted-foreground">{sub.grace_ends_at ? fmtDate(sub.grace_ends_at) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      ) : (
        <Panel>
          {data.transactions.length === 0 ? <EmptyState>No transactions recorded yet.</EmptyState> : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead className="text-xs uppercase tracking-wide text-muted-foreground"><tr><th className="pb-2 font-medium">Date</th><th className="pb-2 font-medium">Workspace</th><th className="pb-2 font-medium">Payer</th><th className="pb-2 font-medium">Plan</th><th className="pb-2 text-right font-medium">Amount</th><th className="pb-2 pl-4 font-medium">Status</th></tr></thead>
                <tbody className="divide-y divide-border">
                  {data.transactions.map((transaction) => (
                    <tr key={transaction.reference}>
                      <td className="whitespace-nowrap py-3">{fmtDate(transaction.created_at, true)}</td>
                      <td className="py-3"><Link href={`/admin/workspaces/${transaction.workspace_id}`} className="font-medium hover:text-primary hover:underline">{transaction.workspace_name}</Link></td>
                      <td className="max-w-[180px] truncate py-3 text-muted-foreground">{transaction.user_email ?? '—'}</td>
                      <td className="py-3">{PLAN_LABELS[transaction.plan] ?? transaction.plan}</td>
                      <td className="py-3 text-right tabular-nums">{fmtMoney(transaction.amount, transaction.currency)}</td>
                      <td className="py-3 pl-4"><Badge tone={statusTone(transaction.status)}>{transaction.status}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      )}
    </div>
  )
}
