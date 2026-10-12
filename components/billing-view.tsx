'use client'

import { useState } from 'react'
import useSWR from 'swr'
import { Check, CreditCard, ExternalLink, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'

type Plan = { key: string; name: string; monthlyPrice: number; tagline: string; features: string[] }
type Subscription = { plan: string; status: string; currentPeriodEnd: string | null; manageable: boolean }
type Transaction = { reference: string; plan: string; amount: number; currency: string; status: string; created_at: string }
type Entitlements = { label: string; seats: number; workspaces: number; savedLeads: number | null; monthlySms: number; sms: boolean; briefings: boolean; teamTasks: boolean }
type Usage = { seats: number; smsThisMonth: number; savedLeads: number; workspaces: number }
type BillingData = { configured: boolean; webhookUrl: string; webhookFromEnv: boolean; currency: string; canManage: boolean; plans: Plan[]; subscription: Subscription; transactions: Transaction[]; entitlements: Entitlements; usage: Usage }

function UsageMeter({ label, used, limit }: { label: string; used: number; limit: number | null }) {
  const percent = limit === null ? 0 : limit === 0 ? 100 : Math.min(100, Math.round((used / limit) * 100))
  const atLimit = limit !== null && used >= limit
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className="font-medium">{label}</span>
        <span className={atLimit ? 'text-destructive' : 'text-muted-foreground'}>{used.toLocaleString()} / {limit === null ? 'Unlimited' : limit.toLocaleString()}</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
        <div className={`h-full rounded-full ${atLimit ? 'bg-destructive' : 'bg-primary'}`} style={{ width: `${limit === null ? 4 : percent}%` }} />
      </div>
    </div>
  )
}

const fetcher = async (url: string) => {
  const response = await fetch(url)
  const body = await response.json()
  if (!response.ok) throw new Error(body.error ?? 'Could not load billing.')
  return body as BillingData
}

const statusLabels: Record<string, string> = {
  active: 'Active',
  'non-renewing': 'Ends at period close',
  attention: 'Payment issue',
  cancelled: 'Cancelled',
  completed: 'Completed',
  inactive: 'No paid plan',
}

const returnMessages: Record<string, { tone: 'success' | 'error' | 'info'; text: string }> = {
  success: { tone: 'success', text: 'Payment confirmed. Your plan is now active.' },
  failed: { tone: 'error', text: 'The payment was not completed. No plan change was made.' },
  pending: { tone: 'info', text: 'We are still confirming your payment with Paystack. This page will update shortly.' },
}

function formatMoney(amount: number, currency: string) {
  return new Intl.NumberFormat('en-KE', { style: 'currency', currency, maximumFractionDigits: 0 }).format(amount)
}

function openExternal(url: string) {
  if (window.self !== window.top) window.open(url, '_blank', 'noopener,noreferrer')
  else window.location.href = url
}

export function BillingView({ workspaceId, returnStatus }: { workspaceId: string | null; returnStatus: string | null }) {
  const { data, error, isLoading, mutate } = useSWR(workspaceId ? `/api/billing?workspaceId=${workspaceId}` : null, fetcher, {
    refreshInterval: returnStatus === 'pending' ? 5000 : 0,
  })
  const [pendingPlan, setPendingPlan] = useState<string | null>(null)
  const [actionError, setActionError] = useState('')
  const [managing, setManaging] = useState(false)

  async function startCheckout(plan: string) {
    if (!workspaceId) return
    setPendingPlan(plan)
    setActionError('')
    try {
      const response = await fetch('/api/billing/checkout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ workspaceId, plan }) })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error)
      openExternal(body.url)
      mutate()
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : 'Could not start checkout.')
    } finally {
      setPendingPlan(null)
    }
  }

  async function manageSubscription() {
    if (!workspaceId) return
    setManaging(true)
    setActionError('')
    try {
      const response = await fetch('/api/billing/manage', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ workspaceId }) })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error)
      openExternal(body.url)
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : 'Could not open subscription management.')
    } finally {
      setManaging(false)
    }
  }

  if (!workspaceId) return <p className="text-sm text-muted-foreground">Select a workspace to view billing.</p>
  if (isLoading) return <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Loading billing...</div>
  if (error || !data) return <p className="text-sm text-destructive" role="alert">{error instanceof Error ? error.message : 'Could not load billing.'}</p>

  const current = data.subscription
  const currentPlan = data.plans.find((plan) => plan.key === current.plan)
  const returnMessage = returnStatus ? returnMessages[returnStatus] : null

  return (
    <div className="flex flex-col gap-6">
      <div>
        <p className="font-mono text-xs uppercase tracking-[0.2em] text-primary">Billing</p>
        <h2 className="mt-2 text-3xl font-semibold text-balance">Plans and payments</h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">Subscriptions are billed monthly in Kenyan shillings through Paystack. You can pay by card or M-Pesa at checkout.</p>
      </div>

      {returnMessage && (
        <div role="status" className={`rounded-xl border px-4 py-3 text-sm ${returnMessage.tone === 'success' ? 'border-primary/20 bg-primary/5 text-primary' : returnMessage.tone === 'error' ? 'border-destructive/30 bg-destructive/5 text-destructive' : 'border-border bg-muted text-foreground'}`}>
          {returnMessage.text}
        </div>
      )}
      {!data.configured && <div role="alert" className="rounded-xl border border-border bg-muted px-4 py-3 text-sm">Paystack is not connected yet. Add <code className="font-mono">PAYSTACK_SECRET_KEY</code> in project variables to enable checkout.</div>}
      {actionError && <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">{actionError}</div>}

      <section aria-labelledby="current-plan" className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-6 md:flex-row md:items-center md:justify-between">
        <div className="flex items-start gap-4">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground"><CreditCard className="size-5" /></span>
          <div>
            <h3 id="current-plan" className="text-lg font-semibold">{currentPlan ? `${currentPlan.name} plan` : 'Free workspace'}</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              {statusLabels[current.status] ?? current.status}
              {current.currentPeriodEnd && ` · Next billing ${new Date(current.currentPeriodEnd).toLocaleDateString('en-KE', { day: 'numeric', month: 'short', year: 'numeric' })}`}
            </p>
            {current.status === 'attention' && <p className="mt-2 text-sm text-destructive">Your last renewal failed. Update your payment method to keep the plan active.</p>}
          </div>
        </div>
        {data.canManage && current.manageable && (
          <Button variant="outline" onClick={manageSubscription} disabled={managing}>
            {managing ? <Loader2 className="size-4 animate-spin" /> : <ExternalLink className="size-4" />}
            Manage subscription
          </Button>
        )}
      </section>

      <section aria-labelledby="plan-usage" className="rounded-2xl border border-border bg-card p-6">
        <h3 id="plan-usage" className="text-lg font-semibold">Usage this month</h3>
        <p className="mt-1 text-sm text-muted-foreground">Limits for the {data.entitlements.label} package. Usage resets on the 1st of each month (UTC).</p>
        <div className="mt-5 grid gap-5 md:grid-cols-2">
          <UsageMeter label="Team seats" used={data.usage.seats} limit={data.entitlements.seats} />
          <UsageMeter label="Saved prospects" used={data.usage.savedLeads} limit={data.entitlements.savedLeads} />
          <UsageMeter label="SMS sent" used={data.usage.smsThisMonth} limit={data.entitlements.monthlySms} />
          <UsageMeter label="Workspaces you own" used={data.usage.workspaces} limit={data.entitlements.workspaces} />
        </div>
        <ul className="mt-5 flex flex-wrap gap-2 text-sm">
          {[
            ['SMS campaigns', data.entitlements.sms],
            ['Daily AI briefings', data.entitlements.briefings],
            ['Team task assignment', data.entitlements.teamTasks],
          ].map(([label, included]) => (
            <li key={String(label)} className={`rounded-full border px-3 py-1 ${included ? 'border-primary/30 bg-primary/5 text-primary' : 'border-border text-muted-foreground line-through'}`}>
              {label}<span className="sr-only">{included ? ' included' : ' not included'}</span>
            </li>
          ))}
        </ul>
      </section>

      <section aria-label="Available plans" className="grid gap-4 lg:grid-cols-3">
        {data.plans.map((plan) => {
          const isCurrent = plan.key === current.plan && current.status !== 'cancelled' && current.status !== 'completed'
          const featured = plan.key === 'growth'
          return (
            <article key={plan.key} className={`flex flex-col gap-5 rounded-2xl border bg-card p-6 ${featured ? 'border-primary shadow-sm' : 'border-border'}`}>
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-lg font-semibold">{plan.name}</h3>
                  {featured && <span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">Most popular</span>}
                </div>
                <p className="mt-1 text-sm text-muted-foreground">{plan.tagline}</p>
              </div>
              <p className="flex items-baseline gap-1"><span className="text-3xl font-semibold">{formatMoney(plan.monthlyPrice, data.currency)}</span><span className="text-sm text-muted-foreground">/ month</span></p>
              <ul className="flex flex-1 flex-col gap-2.5">
                {plan.features.map((feature) => <li key={feature} className="flex items-start gap-2 text-sm"><Check className="mt-0.5 size-4 shrink-0 text-primary" />{feature}</li>)}
              </ul>
              <Button variant={featured ? 'default' : 'outline'} disabled={isCurrent || !data.canManage || !data.configured || pendingPlan !== null} onClick={() => startCheckout(plan.key)}>
                {pendingPlan === plan.key && <Loader2 className="size-4 animate-spin" />}
                {isCurrent ? 'Current plan' : `Choose ${plan.name}`}
              </Button>
            </article>
          )
        })}
      </section>
      {!data.canManage && <p className="text-sm text-muted-foreground">Only the Workspace Owner/Admin can change the plan.</p>}

      {data.canManage && (
        <section aria-labelledby="paystack-webhook" className="rounded-2xl border border-border bg-card p-6">
          <h3 id="paystack-webhook" className="text-lg font-semibold">Paystack webhook</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            {data.webhookFromEnv ? 'Paystack sends renewal and cancellation events to this URL, set by PAYSTACK_WEBHOOK_URL.' : 'Add PAYSTACK_WEBHOOK_URL in project variables if your Paystack webhook points to a different domain.'}
          </p>
          <code className="mt-3 block overflow-x-auto rounded-lg bg-muted px-3 py-2 font-mono text-sm">{data.webhookUrl}</code>
        </section>
      )}

      {data.transactions.length > 0 && (
        <section aria-labelledby="payment-history" className="rounded-2xl border border-border bg-card p-6">
          <h3 id="payment-history" className="text-lg font-semibold">Recent payments</h3>
          <ul className="mt-4 divide-y divide-border">
            {data.transactions.map((transaction) => (
              <li key={transaction.reference} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                <span className="font-medium capitalize">{transaction.plan}</span>
                <span className="text-muted-foreground">{new Date(transaction.created_at).toLocaleDateString('en-KE')}</span>
                <span>{formatMoney(transaction.amount / 100, transaction.currency)}</span>
                <span className="rounded-full bg-muted px-2.5 py-1 text-xs capitalize">{transaction.status.replace('_', ' ')}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
