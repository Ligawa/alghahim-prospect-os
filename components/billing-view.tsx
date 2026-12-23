'use client'

import { useEffect, useRef, useState } from 'react'
import useSWR from 'swr'
import { AlertTriangle, Check, CreditCard, Download, ExternalLink, Loader2, Receipt, Smartphone } from 'lucide-react'
import { Button } from '@/components/ui/button'

type PriceDue = { amount: number; baseAmount: number; discountPercent: number; seats?: number; perSeatAmount?: number }
type Plan = { key: string; name: string; monthlyPrice: number; tagline: string; features: string[]; priceDue?: PriceDue; limits?: { seats: number; workspaces: number; contacts: number | null; sequences: number | null; monthlySms: number; searchesPerDay: number; sequenceSendsPerMonth: number } }
type Subscription = {
  plan: string; status: string; state?: string; readOnly?: boolean; currentPeriodEnd: string | null
  graceEndsAt?: string | null; trialEndsAt?: string | null; provider?: string | null
  billingPhoneMasked?: string | null; foundingOffer?: boolean; priceLockUntil?: string | null; manageable: boolean
}
type Transaction = { reference: string; plan: string; amount: number; currency: string; status: string; created_at: string; provider?: string | null; mpesa_receipt?: string | null; period_end?: string | null; purpose?: string | null; discount_percent?: number | null }
type Entitlements = { label: string; seats: number; workspaces: number; savedLeads: number | null; contacts?: number | null; sequences?: number | null; monthlySms: number; searchesPerDay?: number; sequenceSendsPerMonth?: number; sms: boolean; briefings: boolean; teamTasks: boolean }
type Usage = { seats: number; smsThisMonth: number; savedLeads: number; contacts?: number; sequences?: number; workspaces: number; searchesToday?: number; sequenceSends30Days?: number }
type BillingData = {
  configured: boolean
  payhero?: { enabled: boolean; configured: boolean; testMode: boolean; callbackUrl: string }
  lomi?: { enabled: boolean; configured: boolean }
  webhookUrl: string; webhookFromEnv: boolean; currency: string; canManage: boolean
  seats?: number; plans: Plan[]; subscription: Subscription; transactions: Transaction[]; entitlements: Entitlements; usage: Usage
  billingConfig?: { pilotDays: number; graceDays: number; softWarnPercent: number; founding: { discountPercent: number; discountMonths: number; priceLockMonths: number; slotsLeft: number; eligible: boolean } }
  pilot?: { available: boolean; days: number }
  renewal?: { due: boolean; daysUntilRenewal: number | null; plan: string | null; amount: number | null; periodEnd: string | null }
}

const paymentMethods = [
  { name: 'M-Pesa', mark: <span className="font-bold italic text-green-600">M-PESA</span> },
  { name: 'Visa', mark: <span className="font-bold italic tracking-wide text-[#1a1f71]">VISA</span> },
  { name: 'Mastercard', mark: (<svg viewBox="0 0 36 22" className="h-4 w-7" aria-hidden="true"><circle cx="14" cy="11" r="9" fill="#eb001b" /><circle cx="22" cy="11" r="9" fill="#f79e1b" fillOpacity="0.85" /></svg>) },
  { name: 'Amex', mark: <span className="rounded-sm bg-[#2e77bc] px-1 font-bold tracking-wide text-white">AMEX</span> },
  { name: 'Wave', mark: <span className="font-bold text-sky-500">wave</span> },
  { name: 'Airtel Money', mark: <span className="font-bold text-red-600">airtel <span className="font-semibold text-black">money</span></span> },
  { name: 'PayPal', mark: <span className="font-bold italic text-[#003087]">Pay<span className="text-[#0079c1]">Pal</span></span> },
  { name: 'Apple Pay', mark: <span className="font-semibold"> Pay</span> },
  { name: 'Google Pay', mark: <span className="font-semibold"><span className="text-blue-500">G</span> Pay</span> },
  { name: 'WeChat Pay', mark: <span className="font-bold text-green-600">WeChat <span className="font-semibold text-black">Pay</span></span> },
  { name: 'Alipay', mark: <span className="rounded-sm bg-[#1677ff] px-1 font-bold text-white">Alipay</span> },
  { name: 'iDEAL', mark: <span className="font-bold tracking-wide text-[#cc0066]">iDEAL</span> },
  { name: 'Bancontact', mark: <span className="font-bold text-[#005498]">bancontact</span> },
]

function PaymentMethodBadges() {
  return (
    <ul aria-label="Accepted payment methods" className="flex flex-wrap items-center justify-center gap-1.5">
      {paymentMethods.map((method) => (
        <li key={method.name} title={method.name} className="flex h-7 items-center rounded-md border border-border bg-white px-2 text-[11px] leading-none text-black">
          {method.mark}<span className="sr-only">{method.name}</span>
        </li>
      ))}
    </ul>
  )
}

function UsageMeter({ label, used, limit, softWarnPercent = 80 }: { label: string; used: number; limit: number | null; softWarnPercent?: number }) {
  const percent = limit === null ? 0 : limit === 0 ? 100 : Math.min(100, Math.round((used / limit) * 100))
  const atLimit = limit !== null && used >= limit
  const warning = !atLimit && limit !== null && percent >= softWarnPercent
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className="font-medium">{label}</span>
        <span className={atLimit ? 'text-destructive' : warning ? 'text-amber-600 dark:text-amber-400' : 'text-muted-foreground'}>
          {used.toLocaleString()} / {limit === null ? 'Unlimited' : limit.toLocaleString()}
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
        <div className={`h-full rounded-full ${atLimit ? 'bg-destructive' : warning ? 'bg-amber-500' : 'bg-primary'}`} style={{ width: `${limit === null ? 4 : percent}%` }} />
      </div>
      {atLimit && <p className="text-xs text-destructive">Limit reached. <a href="#billing-plans" className="font-medium underline">Upgrade your plan</a> to add more.</p>}
      {warning && <p className="text-xs text-amber-600 dark:text-amber-400">{percent}% used — consider upgrading before you hit the limit.</p>}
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
  trial: 'Free pilot',
  grace: 'Grace period — payment due',
  read_only: 'Suspended — payment due',
  'non-renewing': 'Ends at period close',
  attention: 'Payment issue',
  cancelled: 'Cancelled',
  completed: 'Completed',
  inactive: 'No paid plan',
  free: 'Free workspace',
}

const returnMessages: Record<string, { tone: 'success' | 'error' | 'info'; text: string }> = {
  success: { tone: 'success', text: 'Payment confirmed. Your plan is now active.' },
  failed: { tone: 'error', text: 'The payment was not completed. No plan change was made.' },
  pending: { tone: 'info', text: 'We are still confirming your payment. This page will update shortly.' },
}

function formatMoney(amount: number, currency: string) {
  return new Intl.NumberFormat('en-KE', { style: 'currency', currency, maximumFractionDigits: 0 }).format(amount)
}

function formatDate(value: string | null | undefined) {
  return value ? new Date(value).toLocaleDateString('en-KE', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Nairobi' }) : null
}

const purposeLabels: Record<string, string> = {
  admin_test_payment: 'Admin test payment',
  renewal: 'Renewal',
  upgrade: 'Upgrade',
  downgrade: 'Downgrade',
  reactivation: 'Reactivation',
  subscription: 'New subscription',
}

function transactionDescription(transaction: Transaction) {
  const parts = [purposeLabels[transaction.purpose ?? ''] ?? 'Subscription payment']
  if (transaction.discount_percent && transaction.discount_percent > 0) parts.push(`Founding offer −${transaction.discount_percent}%`)
  return parts.join(' · ')
}

function transactionStatus(status: string): { label: string; className: string } {
  switch (status) {
    case 'success':
    case 'completed':
      return { label: 'Success', className: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' }
    case 'failed':
    case 'expired':
    case 'cancelled':
      return { label: status === 'failed' ? 'Failed' : status[0].toUpperCase() + status.slice(1), className: 'border-destructive/30 bg-destructive/5 text-destructive' }
    case 'pending':
    case 'processing':
      return { label: 'Pending', className: 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300' }
    default:
      return { label: status.replaceAll('_', ' '), className: 'border-border bg-muted text-muted-foreground' }
  }
}

function openExternal(url: string) {
  if (window.self !== window.top) window.open(url, '_blank', 'noopener,noreferrer')
  else window.location.href = url
}

type PendingPayment = { reference: string; amount: number; maskedPhone: string | null; planName: string }

export function BillingView({ workspaceId, returnStatus }: { workspaceId: string | null; returnStatus: string | null }) {
  const { data, error, isLoading, mutate } = useSWR(workspaceId ? `/api/billing?workspaceId=${workspaceId}` : null, fetcher, {
    refreshInterval: returnStatus === 'pending' ? 5000 : 0,
  })
  const [pendingPlan, setPendingPlan] = useState<string | null>(null)
  const [pendingLomiPlan, setPendingLomiPlan] = useState<string | null>(null)
  const [selectedPlan, setSelectedPlan] = useState<string | null>(null)
  const [billingPeriod, setBillingPeriod] = useState<'monthly' | 'annual'>('monthly')
  const [phone, setPhone] = useState('')
  const [promoCode, setPromoCode] = useState('')
  const [pendingPayment, setPendingPayment] = useState<PendingPayment | null>(null)
  const [paymentMessage, setPaymentMessage] = useState('')
  const [actionError, setActionError] = useState('')
  const [managing, setManaging] = useState(false)
  const [startingPilot, setStartingPilot] = useState(false)
  const confirmRef = useRef<HTMLDivElement>(null)

  // Poll PayHero status while an STK prompt is outstanding.
  useEffect(() => {
    if (!pendingPayment) return
    let cancelled = false
    let attempts = 0
    const timer = window.setInterval(async () => {
      attempts += 1
      try {
        const response = await fetch(`/api/billing/payhero/status?reference=${encodeURIComponent(pendingPayment.reference)}`)
        const body = await response.json()
        if (cancelled) return
        if (body.ok && body.status === 'success') {
          setPendingPayment(null)
          setSelectedPlan(null)
          setPaymentMessage('Payment confirmed. Your plan is now active — a receipt is in your payment history below.')
          mutate()
        } else if (body.status === 'failed' || body.status === 'expired' || body.status === 'mismatch') {
          setPendingPayment(null)
          setActionError(body.reason ?? 'The M-Pesa payment was not completed. You can try again.')
          mutate()
        } else if (attempts >= 40) {
          setPendingPayment(null)
          setPaymentMessage('We have not received confirmation yet. If you approved the prompt, refresh this page in a minute — your payment will still be applied.')
          mutate()
        }
      } catch {
        // Keep polling; the callback and daily reconciliation also apply payments.
      }
    }, 3000)
    return () => { cancelled = true; window.clearInterval(timer) }
  }, [pendingPayment, mutate])

  async function startLegacyCheckout(plan: string) {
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

  async function startLomiCheckout(plan: string) {
    if (!workspaceId) return
    setPendingLomiPlan(plan)
    setActionError('')
    try {
      const response = await fetch('/api/billing/lomi/checkout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ workspaceId, plan, period: billingPeriod }) })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'Could not start checkout. Please try again.')
      if (!body.checkoutUrl) throw new Error('Checkout did not return a payment link. Please try again.')
      try {
        const { loadLomiCheckout } = await import('@lomi./embed')
        loadLomiCheckout({
          checkoutUrl: body.checkoutUrl,
          mode: 'modal',
          onComplete: () => {
            setPaymentMessage('Payment confirmed. Your plan is now active — a receipt is in your payment history below.')
            mutate()
          },
          onError: () => openExternal(body.checkoutUrl),
        })
      } catch {
        openExternal(body.checkoutUrl)
      }
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : 'Could not start checkout. Please try again.')
    } finally {
      setPendingLomiPlan(null)
    }
  }

  function choosePlan(plan: string) {
    setSelectedPlan(plan)
    setActionError('')
    setPaymentMessage('')
    window.setTimeout(() => confirmRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50)
  }

  async function confirmMpesaPayment() {
    if (!workspaceId || !selectedPlan || !data) return
    setPendingPlan(selectedPlan)
    setActionError('')
    try {
      const response = await fetch('/api/billing/payhero/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId, plan: selectedPlan, period: billingPeriod, phoneNumber: phone, promoCode: promoCode.trim() || undefined }),
      })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error)
      const planName = data.plans.find((plan) => plan.key === selectedPlan)?.name ?? selectedPlan
      if (body.scheduled) { setPaymentMessage(`Downgrade to ${planName} scheduled for ${formatDate(body.periodStart)}. Your current plan continues until then; no charge now.`); setSelectedPlan(null); mutate(); return }
      setPendingPayment({ reference: body.reference, amount: body.amount, maskedPhone: body.maskedPhone, planName })
      setPaymentMessage('')
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : 'Could not send the M-Pesa prompt.')
    } finally {
      setPendingPlan(null)
    }
  }


  async function startPilot() {
    if (!workspaceId) return
    setStartingPilot(true)
    setActionError('')
    try {
      const response = await fetch('/api/billing/pilot', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ workspaceId }) })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error)
      setPaymentMessage(`Your free ${data?.pilot?.days ?? 28}-day pilot is active until ${formatDate(body.trialEndsAt)}. No payment details needed.`)
      mutate()
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : 'Could not start the pilot.')
    } finally {
      setStartingPilot(false)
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
  const payHeroEnabled = Boolean(data.payhero?.enabled)
  const lomiEnabled = Boolean(data.lomi?.enabled)
  const state = current.state ?? current.status
  const selected = data.plans.find((plan) => plan.key === selectedPlan) ?? null
  const softWarn = data.billingConfig?.softWarnPercent ?? 80

  return (
    <div className="flex flex-col gap-6">
      <div>
        <p className="font-mono text-xs uppercase tracking-[0.2em] text-primary">Billing</p>
        <h2 className="mt-2 text-3xl font-semibold text-balance">Plans and payments</h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
          {payHeroEnabled
            ? 'Plans are billed per seat (per team member) every 30 days in Kenyan shillings. Pay by M-Pesa: we send a prompt to your phone and you approve every payment with your PIN. We never charge you silently.'
            : 'Subscriptions are billed monthly in Kenyan shillings through Paystack. You can pay by card or M-Pesa at checkout.'}
        </p>
      </div>

      {returnMessage && (
        <div role="status" className={`rounded-xl border px-4 py-3 text-sm ${returnMessage.tone === 'success' ? 'border-primary/20 bg-primary/5 text-primary' : returnMessage.tone === 'error' ? 'border-destructive/30 bg-destructive/5 text-destructive' : 'border-border bg-muted text-foreground'}`}>
          {returnMessage.text}
        </div>
      )}
      {paymentMessage && <div role="status" className="rounded-xl border border-primary/20 bg-primary/5 px-4 py-3 text-sm text-primary">{paymentMessage}</div>}
      {payHeroEnabled && !data.payhero?.configured && (
        <div role="alert" className="rounded-xl border border-border bg-muted px-4 py-3 text-sm">M-Pesa billing is switched on but PayHero credentials are not configured yet. Add the PayHero environment variables to enable checkout.</div>
      )}
      {!payHeroEnabled && !data.configured && <div role="alert" className="rounded-xl border border-border bg-muted px-4 py-3 text-sm">Paystack is not connected yet. Add <code className="font-mono">PAYSTACK_SECRET_KEY</code> in project variables to enable checkout.</div>}
      {actionError && <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">{actionError}</div>}

      {state === 'read_only' && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm">
          <span className="flex items-start gap-2"><AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" />This workspace is suspended because the 30-day period and 2-day grace window ended unpaid. Your data is safe — pay below and access is restored immediately.</span>
          {data.renewal?.plan && data.canManage && <Button size="sm" onClick={() => choosePlan(data.renewal?.plan as string)}>Pay {data.renewal.amount ? formatMoney(data.renewal.amount, data.currency) : ''} with M-Pesa</Button>}
        </div>
      )}
      {state === 'grace' && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm">
          <span>Your plan period has ended. You have full access until {formatDate(current.graceEndsAt)} — pay before then to avoid suspension.</span>
          {data.renewal?.plan && data.canManage && <Button size="sm" onClick={() => choosePlan(data.renewal?.plan as string)}>Pay with M-Pesa</Button>}
        </div>
      )}
      {state === 'trial' && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/20 bg-primary/5 px-4 py-3 text-sm">
          <span>Free pilot active until {formatDate(current.trialEndsAt ?? current.currentPeriodEnd)}. Choose a plan and pay by M-Pesa whenever you are ready to continue.</span>
        </div>
      )}
      {payHeroEnabled && data.renewal?.due && state === 'active' && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted px-4 py-3 text-sm">
          <span>Your plan renews on {formatDate(data.renewal.periodEnd)}{data.renewal.amount ? ` — ${formatMoney(data.renewal.amount, data.currency)}` : ''}. One tap sends a fresh M-Pesa prompt.</span>
          {data.renewal.plan && data.canManage && <Button size="sm" variant="outline" onClick={() => choosePlan(data.renewal?.plan as string)}>Renew with M-Pesa</Button>}
        </div>
      )}

      {data.pilot?.available && data.canManage && (
        <section aria-labelledby="free-pilot" className="flex flex-col gap-3 rounded-2xl border border-primary/30 bg-primary/5 p-6 md:flex-row md:items-center md:justify-between">
          <div>
            <h3 id="free-pilot" className="text-lg font-semibold">Start with a free {Math.round((data.pilot.days ?? 28) / 7)}-week pilot</h3>
            <p className="mt-1 text-sm text-muted-foreground">Full Growth features, no payment details required. At the end, choose a plan and pay by M-Pesa, or your workspace becomes read-only — your data stays available.</p>
          </div>
          <Button onClick={startPilot} disabled={startingPilot}>{startingPilot && <Loader2 className="size-4 animate-spin" />}Start free pilot</Button>
        </section>
      )}

      <section aria-labelledby="current-plan" className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-6 md:flex-row md:items-center md:justify-between">
        <div className="flex items-start gap-4">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground"><CreditCard className="size-5" /></span>
          <div>
            <h3 id="current-plan" className="text-lg font-semibold">{currentPlan ? `${currentPlan.name} plan` : 'Free workspace'}</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              {statusLabels[state] ?? statusLabels[current.status] ?? current.status}
              {current.currentPeriodEnd && ` · ${state === 'trial' ? 'Pilot ends' : 'Paid until'} ${formatDate(current.currentPeriodEnd)}`}
              {current.billingPhoneMasked && ` · M-Pesa ${current.billingPhoneMasked}`}
              {current.foundingOffer && ' · Founding offer'}
              {current.priceLockUntil && ` · Price locked until ${formatDate(current.priceLockUntil)}`}
            </p>
            {current.status === 'attention' && <p className="mt-2 text-sm text-destructive">Your last renewal failed. Update your payment method to keep the plan active.</p>}
            <p className="mt-2 text-sm text-muted-foreground">Billing cycle: every 30 days. If payment is late you keep full access for a 2-day grace period after the due date; after that access is suspended until payment, and paying restores it immediately. Your data is never deleted.</p>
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
        <h3 id="plan-usage" className="text-lg font-semibold">Usage</h3>
        <p className="mt-1 text-sm text-muted-foreground">Limits for the {data.entitlements.label} package. We warn you at {softWarn}% and stop new additions at 100% — existing data is never deleted.</p>
        <div className="mt-5 grid gap-5 md:grid-cols-2">
          <UsageMeter label="Contacts (saved prospects)" used={data.usage.contacts ?? data.usage.savedLeads} limit={data.entitlements.contacts ?? data.entitlements.savedLeads} softWarnPercent={softWarn} />
          <UsageMeter label="Sequences" used={data.usage.sequences ?? 0} limit={data.entitlements.sequences ?? null} softWarnPercent={softWarn} />
          <UsageMeter label="Team seats" used={data.usage.seats} limit={data.entitlements.seats} softWarnPercent={softWarn} />
          <UsageMeter label="SMS sent this month" used={data.usage.smsThisMonth} limit={data.entitlements.monthlySms} softWarnPercent={softWarn} />
          <UsageMeter label="Workspaces you own" used={data.usage.workspaces} limit={data.entitlements.workspaces} softWarnPercent={softWarn} />
          <UsageMeter label="Prospect searches today" used={data.usage.searchesToday ?? 0} limit={data.entitlements.searchesPerDay ?? null} softWarnPercent={softWarn} />
          <UsageMeter label="Sequence sends (30 days)" used={data.usage.sequenceSends30Days ?? 0} limit={data.entitlements.sequenceSendsPerMonth ?? null} softWarnPercent={softWarn} />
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


      <div className="flex items-center gap-2" role="group" aria-label="Billing period">
        {([['monthly', 'Every 30 days'], ['annual', 'Annual — 2 months free']] as const).map(([value, label]) => (
          <button key={value} type="button" aria-pressed={billingPeriod === value} onClick={() => setBillingPeriod(value)} className={`rounded-full border px-4 py-2 text-sm font-medium ${billingPeriod === value ? 'border-primary bg-primary text-primary-foreground' : 'border-border hover:bg-muted'}`}>{label}</button>
        ))}
        <span className="text-xs text-muted-foreground">Upgrades apply immediately. Downgrades take effect at period end, no charge now.</span>
      </div>
      <section id="billing-plans" aria-label="Available plans" className="grid gap-4 lg:grid-cols-3">
        {data.plans.map((plan) => {
          const isCurrent = plan.key === current.plan && ['active', 'trial', 'grace'].includes(state)
          const featured = plan.key === 'growth'
          const due = plan.priceDue
          return (
            <article key={plan.key} className={`flex flex-col gap-5 rounded-2xl border bg-card p-6 ${featured ? 'border-primary shadow-sm' : 'border-border'}`}>
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-lg font-semibold">{plan.name}</h3>
                  {featured && <span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">Most popular</span>}
                </div>
                <p className="mt-1 text-sm text-muted-foreground">{plan.tagline}</p>
              </div>
              <div>
                <p className="flex items-baseline gap-1"><span className="text-3xl font-semibold">{formatMoney((due?.amount ?? plan.monthlyPrice) * (billingPeriod === 'annual' ? 10 : 1), data.currency)}</span><span className="text-sm text-muted-foreground">/ {due?.seats ?? data.seats ?? 1} seat{(due?.seats ?? data.seats ?? 1) === 1 ? '' : 's'} / {billingPeriod === 'annual' ? 'year' : '30 days'}</span></p>
                {due && due.discountPercent > 0 && (
                  <p className="mt-1 text-sm text-primary">Founding offer: {due.discountPercent}% off (normally {formatMoney(due.baseAmount * (billingPeriod === 'annual' ? 10 : 1), data.currency)}{billingPeriod === 'annual' ? ' per year' : ''}){billingPeriod === 'annual' ? ' on your first annual payment' : ` for your first ${data.billingConfig?.founding.discountMonths ?? 3} months`}, price locked for {data.billingConfig?.founding.priceLockMonths ?? 12} months.</p>
                )}
              </div>
              <ul className="flex flex-1 flex-col gap-2.5">
                {plan.features.map((feature) => <li key={feature} className="flex items-start gap-2 text-sm"><Check className="mt-0.5 size-4 shrink-0 text-primary" />{feature}</li>)}
              </ul>
              {plan.limits && (
                <dl className="grid grid-cols-2 gap-2 rounded-xl bg-muted/60 p-3 text-xs">
                  <div><dt className="text-muted-foreground">Searches / day</dt><dd className="font-semibold">{plan.limits.searchesPerDay.toLocaleString()}</dd></div>
                  <div><dt className="text-muted-foreground">Sequence sends / 30 days</dt><dd className="font-semibold">{plan.limits.sequenceSendsPerMonth.toLocaleString()}</dd></div>
                  <div><dt className="text-muted-foreground">Saved prospects</dt><dd className="font-semibold">{plan.limits.contacts === null ? 'Unlimited' : plan.limits.contacts.toLocaleString()}</dd></div>
                  <div><dt className="text-muted-foreground">Seats · Sequences</dt><dd className="font-semibold">{plan.limits.seats} · {plan.limits.sequences ?? 'Unlimited'}</dd></div>
                </dl>
              )}
              <div className="mt-auto space-y-3 border-t border-border pt-5">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-sm text-muted-foreground">{isCurrent ? 'Renewal total' : 'Total due'}</span>
                  <span className="text-lg font-semibold">{formatMoney((due?.amount ?? plan.monthlyPrice) * (billingPeriod === 'annual' ? 10 : 1), data.currency)}<span className="ml-1 text-xs font-normal text-muted-foreground">/ {billingPeriod === 'annual' ? 'year' : '30 days'}</span></span>
                </div>
                <Button
                  className="h-11 w-full"
                  variant={featured ? 'default' : 'outline'}
                  disabled={!data.canManage || pendingPlan !== null || pendingLomiPlan !== null || Boolean(pendingPayment) || (payHeroEnabled ? !data.payhero?.configured : !data.configured)}
                  onClick={() => (payHeroEnabled ? choosePlan(plan.key) : startLegacyCheckout(plan.key))}
                >
                  {pendingPlan === plan.key ? <Loader2 className="size-4 animate-spin" /> : <Smartphone className="size-4" />}
                  {payHeroEnabled ? (isCurrent ? 'Renew with M-Pesa' : 'Pay with M-Pesa') : isCurrent ? 'Current plan' : `Choose ${plan.name}`}
                </Button>
                {lomiEnabled && (
                  <Button
                    className="h-11 w-full"
                    variant="outline"
                    disabled={!data.canManage || pendingPlan !== null || pendingLomiPlan !== null || Boolean(pendingPayment) || !data.lomi?.configured}
                    onClick={() => startLomiCheckout(plan.key)}
                  >
                    {pendingLomiPlan === plan.key ? <Loader2 className="size-4 animate-spin" /> : <CreditCard className="size-4" />}
                    Pay by card or mobile money
                  </Button>
                )}
                <PaymentMethodBadges />
                <p className="text-center text-xs text-muted-foreground">Secure checkout. Nothing is charged until you approve.</p>
              </div>
            </article>
          )
        })}
      </section>
      {!data.canManage && <p className="text-sm text-muted-foreground">Only the Workspace Owner/Admin can change the plan.</p>}

      {payHeroEnabled && selected && !pendingPayment && (
        <section ref={confirmRef} aria-labelledby="mpesa-confirm" className="rounded-2xl border border-primary/30 bg-card p-6">
          <h3 id="mpesa-confirm" className="flex items-center gap-2 text-lg font-semibold"><Smartphone className="size-5 text-primary" />Confirm M-Pesa payment</h3>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            {selected.name} plan — <strong className="text-foreground">{formatMoney((selected.priceDue?.amount ?? selected.monthlyPrice) * (billingPeriod === 'annual' ? 10 : 1), data.currency)}</strong> for {selected.priceDue?.seats ?? data.seats ?? 1} seat{(selected.priceDue?.seats ?? data.seats ?? 1) === 1 ? '' : 's'} ({formatMoney(selected.priceDue?.perSeatAmount ?? selected.monthlyPrice, data.currency)} per team member) for {billingPeriod === 'annual' ? 'one year (365 days)' : '30 days'}.
            We will send a payment prompt to the number below. Enter your M-Pesa PIN on your phone to confirm. Nothing is charged until you approve.
          </p>
          <label className="mt-4 block max-w-sm text-sm font-medium">
            M-Pesa phone number
            <input
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder="0712 345 678"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              className="mt-2 h-11 w-full rounded-xl border border-border bg-background px-3"
            />
          </label>
          <label className="mt-4 block max-w-sm text-sm font-medium">
            Promo code (optional)
            <input value={promoCode} onChange={(event) => setPromoCode(event.target.value.toUpperCase())} placeholder="e.g. PROSPECT-ABC123" autoComplete="off" className="mt-2 h-11 w-full rounded-xl border border-border bg-background px-3 uppercase" />
            <span className="mt-1 block text-xs font-normal text-muted-foreground">Validated on the server; the M-Pesa prompt shows the discounted amount.</span>
          </label>
          <div className="mt-5 flex flex-wrap gap-3">
            <Button onClick={confirmMpesaPayment} disabled={pendingPlan !== null || phone.trim().length < 9}>
              {pendingPlan === selected.key && <Loader2 className="size-4 animate-spin" />}
              Send M-Pesa prompt
            </Button>
            <Button variant="outline" onClick={() => setSelectedPlan(null)} disabled={pendingPlan !== null}>Cancel</Button>
          </div>
        </section>
      )}

      {pendingPayment && (
        <section aria-live="polite" className="rounded-2xl border border-primary/30 bg-primary/5 p-6">
          <h3 className="flex items-center gap-2 text-lg font-semibold"><Loader2 className="size-5 animate-spin text-primary" />Check your phone</h3>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            We sent an M-Pesa prompt for <strong className="text-foreground">{formatMoney(pendingPayment.amount, data.currency)}</strong> ({pendingPayment.planName})
            {pendingPayment.maskedPhone ? ` to ${pendingPayment.maskedPhone}` : ''}. Enter your PIN to confirm — this page updates automatically.
          </p>
        </section>
      )}

      {data.canManage && !payHeroEnabled && (
        <section aria-labelledby="paystack-webhook" className="rounded-2xl border border-border bg-card p-6">
          <h3 id="paystack-webhook" className="text-lg font-semibold">Paystack webhook</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            {data.webhookFromEnv ? 'Paystack sends renewal and cancellation events to this URL, set by PAYSTACK_WEBHOOK_URL.' : 'Add PAYSTACK_WEBHOOK_URL in project variables if your Paystack webhook points to a different domain.'}
          </p>
          <code className="mt-3 block overflow-x-auto rounded-lg bg-muted px-3 py-2 font-mono text-sm">{data.webhookUrl}</code>
        </section>
      )}

      <section aria-labelledby="payment-history" className="overflow-hidden rounded-2xl border border-border bg-card">
        <div className="flex flex-wrap items-end justify-between gap-2 px-6 pt-6">
          <div>
            <h3 id="payment-history" className="text-lg font-semibold">Previous invoices & payment history</h3>
            <p className="mt-1 text-sm text-muted-foreground">Every payment for this workspace, newest first. Receipts stay here for future reference.</p>
          </div>
          {data.transactions.length > 0 && (
            <span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">
              {data.transactions.length} {data.transactions.length === 1 ? 'payment' : 'payments'}
            </span>
          )}
        </div>

        {data.transactions.length === 0 ? (
          <div className="px-6 py-10 text-center">
            <span className="mx-auto flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary"><Receipt className="size-5" /></span>
            <p className="mt-3 text-sm font-medium">No payments yet</p>
            <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">When you pay for a plan by M-Pesa, the invoice and receipt will appear here and be emailed to you.</p>
          </div>
        ) : (
          <div className="mt-5">
            <div aria-hidden="true" className="hidden grid-cols-[minmax(0,1.7fr)_minmax(0,1.1fr)_minmax(0,1fr)_7rem_6.5rem_10rem] items-center gap-4 border-y border-border bg-muted/50 px-6 py-2.5 text-xs font-medium uppercase tracking-wide text-muted-foreground lg:grid">
              <span>Invoice</span>
              <span>Date & period</span>
              <span>Method</span>
              <span className="text-right">Amount</span>
              <span>Status</span>
              <span className="text-right">Receipt</span>
            </div>
            <ul className="divide-y divide-border">
              {data.transactions.map((transaction) => {
                const status = transactionStatus(transaction.status)
                const planName = data.plans.find((plan) => plan.key === transaction.plan)?.name ?? transaction.plan
                const paidOn = formatDate(transaction.created_at)
                const paidUntil = formatDate(transaction.period_end)
                return (
                  <li key={transaction.reference} className="grid grid-cols-2 items-center gap-x-4 gap-y-3 px-6 py-4 text-sm lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1.1fr)_minmax(0,1fr)_7rem_6.5rem_10rem]">
                    <div className="col-span-2 min-w-0 lg:col-span-1">
                      <p className="flex flex-wrap items-center gap-2 font-medium">
                        {planName} plan
                        {transaction.purpose === 'admin_test_payment' && (
                          <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-300">Admin test</span>
                        )}
                      </p>
                      <p className="mt-0.5 text-muted-foreground">{transactionDescription(transaction)}</p>
                      <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground" title={transaction.reference}>Ref {transaction.reference}</p>
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground lg:hidden">Date & period</p>
                      <p className="mt-0.5 lg:mt-0">{paidOn}</p>
                      {paidUntil && <p className="mt-0.5 text-muted-foreground">Paid until {paidUntil}</p>}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground lg:hidden">Method</p>
                      <p className="mt-0.5 lg:mt-0">{transaction.provider === 'payhero' ? 'M-Pesa' : transaction.provider === 'lomi' ? 'Card / mobile money' : 'Card'}</p>
                      {transaction.mpesa_receipt && (
                        <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground" title={transaction.mpesa_receipt}>{transaction.mpesa_receipt}</p>
                      )}
                    </div>
                    <div className="text-left lg:text-right">
                      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground lg:hidden">Amount</p>
                      <p className="mt-0.5 font-semibold tabular-nums lg:mt-0">{formatMoney(transaction.amount / 100, transaction.currency)}</p>
                    </div>
                    <div>
                      <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground lg:hidden">Status</p>
                      <span className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-medium capitalize ${status.className}`}>{status.label}</span>
                    </div>
                    <div className="flex items-center gap-2 lg:justify-end">
                      {transaction.status === 'success' ? (
                        <>
                          <a
                            href={`/api/billing/receipt?reference=${encodeURIComponent(transaction.reference)}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium hover:bg-muted"
                          >
                            <Receipt className="size-3.5 text-primary" />Receipt
                          </a>
                          <a
                            href={`/api/billing/receipt?reference=${encodeURIComponent(transaction.reference)}&format=pdf`}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-primary/30 bg-primary/5 px-2.5 py-1.5 text-xs font-medium text-primary hover:bg-primary/10"
                          >
                            <Download className="size-3.5" />PDF
                          </a>
                        </>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>
          </div>
        )}
      </section>
    </div>
  )
}
