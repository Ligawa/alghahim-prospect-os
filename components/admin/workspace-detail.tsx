'use client'

import { useState } from 'react'
import { subscriptionSourceLabel } from '@/lib/admin-workspace-stats'
import { protectedConfirmPhrase, type WorkspaceLifecycleAction } from '@/lib/admin-lifecycle'
import Link from 'next/link'
import useSWR from 'swr'
import { ArrowLeft, Check, Plug, Trash2, UserPlus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge, EmptyState, Field, Notice, PLAN_LABELS, PageHeader, Panel, ROLE_LABELS, Skeleton, StatCard, fetcher, fmtDate, fmtMoney, inputClass, postJson, statusTone, timeAgo } from '@/components/admin/ui'

type Entitlements = { tier: string; label: string; seats: number; workspaces: number; savedLeads: number | null; monthlySms: number; sms: boolean; briefings: boolean; teamTasks: boolean }
type Detail = {
  workspace: Record<string, string | null> & { id: string; name: string; company_name: string; created_at: string; owner_email: string | null; lifecycle_status?: string; protected?: boolean; active_for?: string; subscription_expires_at?: string | null; subscription_expiry_label?: string }
  currentUserRole?: string
  subscription: { plan: string; status: string; current_period_start?: string | null; current_period_end: string | null; trial_started_at?: string | null; trial_ends_at?: string | null; grace_ends_at?: string | null; comp_until?: string | null; price_lock_until?: string | null; last_payment_at?: string | null; provider?: string | null; paystack_subscription_code?: string | null; last_reference?: string | null; updated_at?: string } | null
  entitlements: Entitlements
  plans: Record<string, Entitlements>
  members: { user_id: string; role: string; created_at: string; email: string | null; full_name: string | null; last_sign_in_at: string | null; suspended: boolean }[]
  invitations: { id: string; email: string; role: string; status: string; created_at: string }[]
  onboarding: { id: string; owner_email: string; owner_name: string | null; plan: string; status: string; expires_at: string | null; created_at: string }[]
  transactions: { reference: string; plan: string; amount: number; currency: string; status: string; created_at: string }[]
  audit: { id: string; actor_email: string | null; event_type: string; metadata: Record<string, unknown>; created_at: string }[]
  campaigns: { id: string; name: string; status: string; channel: string; created_at: string }[]
  connections: { provider: string; display_name: string | null; token_expires_at: string | null; created_at: string }[]
  smtp: { host: string; port: number; from_email: string; from_name: string | null; updated_at: string } | null
  usage: { seats: number; savedLeads: number; campaigns: number; tasksOpen: number; tasksTotal: number; briefings: number; discoveries: number; smsMonth: number; smsTotal: number; restaurantBranches: number }
}

const TABS = ['Overview', 'Plan', 'Team', 'Profile', 'Billing', 'Activity'] as const
type Tab = (typeof TABS)[number]

function limitLabel(used: number, limit: number | null) {
  return limit === null ? `${used.toLocaleString()} of unlimited` : `${used.toLocaleString()} of ${limit.toLocaleString()}`
}

function useAction(mutate: () => Promise<unknown>) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ tone: 'primary' | 'danger' | 'warning'; text: string } | null>(null)
  async function run(task: () => Promise<{ warning?: string | null } | void>, success: string) {
    setBusy(true)
    setMessage(null)
    try {
      const result = await task()
      await mutate()
      setMessage(result && result.warning ? { tone: 'warning', text: `${success} ${result.warning}` } : { tone: 'primary', text: success })
    } catch (error) {
      setMessage({ tone: 'danger', text: error instanceof Error ? error.message : 'Something went wrong.' })
    } finally {
      setBusy(false)
    }
  }
  return { busy, message, run }
}

export function WorkspaceDetail({ id }: { id: string }) {
  const { data, error, isLoading, mutate } = useSWR<Detail>(`/api/admin/workspaces/${id}`, fetcher)
  const [tab, setTab] = useState<Tab>('Overview')

  if (error) return <Notice tone="danger">{error.message}</Notice>
  if (isLoading || !data) return <div className="flex flex-col gap-4"><Skeleton className="h-16" /><Skeleton className="h-96" /></div>

  const { workspace, subscription, entitlements } = data
  const manual = subscription?.last_reference?.startsWith('manual-')

  return (
    <div className="flex flex-col gap-6">
      <Link href="/admin/workspaces" className="inline-flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" />All workspaces</Link>
      <PageHeader eyebrow={workspace.company_name} title={workspace.name} description={`Owned by ${workspace.owner_email ?? 'unknown'}. ${workspace.lifecycle_status && workspace.lifecycle_status !== 'active' ? 'Was active' : 'Active for'} ${workspace.active_for ?? '—'} (since ${fmtDate(workspace.created_at)}). ${workspace.subscription_expiry_label ?? ''}`}  actions={
        <>
          <Badge tone={entitlements.tier === 'free' ? 'neutral' : 'primary'}>{PLAN_LABELS[entitlements.tier]}</Badge>
          {subscription && subscription.status !== 'active' && entitlements.tier !== 'free' && <Badge tone={statusTone(subscription.status)}>{subscription.status}</Badge>}
          {manual && <Badge tone="warning">Manual</Badge>}
          {workspace.lifecycle_status && workspace.lifecycle_status !== 'active' && <Badge tone="danger">{workspace.lifecycle_status}</Badge>}
          {workspace.protected && <Badge tone="warning">Protected/internal</Badge>}
        </>
      } />

      <div role="tablist" aria-label="Workspace sections" className="flex gap-1 overflow-x-auto border-b border-border">
        {TABS.map((name) => (
          <button key={name} role="tab" aria-selected={tab === name} onClick={() => setTab(name)} className={`-mb-px whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${tab === name ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>{name}</button>
        ))}
      </div>

      {tab === 'Overview' && <OverviewTab data={data} />}
      {tab === 'Plan' && <PlanTab data={data} id={id} refresh={mutate} />}
      {tab === 'Team' && <TeamTab data={data} id={id} refresh={mutate} />}
      {tab === 'Profile' && <ProfileTab data={data} id={id} refresh={mutate} />}
      {tab === 'Billing' && <BillingTab data={data} />}
      {tab === 'Activity' && <ActivityTab data={data} />}
    </div>
  )
}

function OverviewTab({ data }: { data: Detail }) {
  const { usage, entitlements: e } = data
  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Seats" value={usage.seats} hint={limitLabel(usage.seats, e.seats)} />
        <StatCard label="Saved prospects" value={usage.savedLeads.toLocaleString()} hint={limitLabel(usage.savedLeads, e.savedLeads)} />
        <StatCard label="SMS this month" value={usage.smsMonth.toLocaleString()} hint={e.sms ? limitLabel(usage.smsMonth, e.monthlySms) : 'SMS not on this plan'} />
        <StatCard label="Campaigns" value={usage.campaigns} hint={`${usage.briefings} briefings`} />
        <StatCard label="Open tasks" value={usage.tasksOpen} hint={`${usage.tasksTotal} total`} />
        <StatCard label="Discoveries" value={usage.discoveries} hint="Prospect searches run" />
        <StatCard label="SMS all time" value={usage.smsTotal.toLocaleString()} />
        <StatCard label="Restaurant branches" value={usage.restaurantBranches} />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Integrations" icon={Plug} description="Channels this workspace has connected.">
          <ul className="flex flex-col gap-3 text-sm">
            <li className="flex items-center justify-between gap-3"><span>Custom email (SMTP)</span>{data.smtp ? <span className="truncate text-muted-foreground">{data.smtp.from_email} via {data.smtp.host}</span> : <Badge>Not set</Badge>}</li>
            {['linkedin'].map((provider) => {
              const connection = data.connections.find((item) => item.provider === provider)
              return (
                <li key={provider} className="flex items-center justify-between gap-3">
                  <span>LinkedIn</span>
                  {connection ? <span className="truncate text-muted-foreground">{connection.display_name ?? 'Connected'}{connection.token_expires_at && new Date(connection.token_expires_at) < new Date() ? ' (token expired)' : ''}</span> : <Badge>Not connected</Badge>}
                </li>
              )
            })}
          </ul>
        </Panel>

        <Panel title="Recent campaigns" description="Latest five created in this workspace.">
          {data.campaigns.length === 0 ? <EmptyState>No campaigns yet.</EmptyState> : (
            <ul className="divide-y divide-border text-sm">
              {data.campaigns.slice(0, 5).map((campaign) => (
                <li key={campaign.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0"><p className="truncate font-medium">{campaign.name}</p><p className="text-xs text-muted-foreground">{campaign.channel} · {fmtDate(campaign.created_at)}</p></div>
                  <Badge tone={statusTone(campaign.status)}>{campaign.status}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  )
}

function PlanTab({ data, id, refresh }: { data: Detail; id: string; refresh: () => Promise<unknown> }) {
  const [plan, setPlan] = useState(data.entitlements.tier)
  const [until, setUntil] = useState('')
  const [note, setNote] = useState('')
  const { busy, message, run } = useAction(refresh)
  const { subscription, entitlements: e } = data
  const target = data.plans[plan]
  const changed = plan !== e.tier || (until && subscription?.current_period_end?.slice(0, 10) !== until)

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_1.2fr]">
      <Panel title="Current subscription" description="What this workspace is entitled to right now.">
        <dl className="flex flex-col gap-3 text-sm">
          <Row label="Effective plan"><Badge tone={e.tier === 'free' ? 'neutral' : 'primary'}>{e.label}</Badge></Row>
          <Row label="Status">{subscription ? <Badge tone={statusTone(subscription.status)}>{subscription.status}</Badge> : <span className="text-muted-foreground">No subscription</span>}</Row>
          <Row label="Subscription expiry">{data.workspace.subscription_expires_at ? fmtDate(data.workspace.subscription_expires_at) : 'No expiry'}</Row>
          <Row label="Expiry detail">{data.workspace.subscription_expiry_label ?? '—'}</Row>
          <Row label="Period start">{subscription?.current_period_start ? fmtDate(subscription.current_period_start) : '—'}</Row>
          <Row label="Period ends">{subscription?.current_period_end ? fmtDate(subscription.current_period_end) : 'No end date'}</Row>
          <Row label="Pilot/trial ends">{subscription?.trial_ends_at ? fmtDate(subscription.trial_ends_at) : '—'}</Row>
          <Row label="Grace ends">{subscription?.grace_ends_at ? fmtDate(subscription.grace_ends_at) : '—'}</Row>
          <Row label="Workspace active for">{data.workspace.active_for ?? '—'} (since {fmtDate(data.workspace.created_at)})</Row>
          <Row label="Source">{subscriptionSourceLabel(subscription)}</Row>
          <Row label="Seats">{e.seats}</Row>
          <Row label="Saved prospects">{e.savedLeads === null ? 'Unlimited' : e.savedLeads.toLocaleString()}</Row>
          <Row label="Monthly SMS">{e.sms ? e.monthlySms.toLocaleString() : 'Not included'}</Row>
          <Row label="Briefings">{e.briefings ? 'Included' : 'Not included'}</Row>
          <Row label="Team tasks">{e.teamTasks ? 'Included' : 'Not included'}</Row>
        </dl>
      </Panel>

      <Panel title="Change plan manually" description="Grant, change or revoke a plan without a payment. Recorded in the audit log.">
        <form className="flex flex-col gap-4" onSubmit={(event) => { event.preventDefault(); void run(() => postJson(`/api/admin/workspaces/${id}/subscription`, { plan, until: until || undefined, note }), 'Plan updated.') }}>
          <Field label="Plan">
            <select className={inputClass} value={plan} onChange={(event) => setPlan(event.target.value)}>
              {Object.entries(PLAN_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </Field>
          {target && <p className="rounded-xl bg-muted/60 px-3 py-2 text-xs leading-5 text-muted-foreground">{target.label}: {target.seats} seat{target.seats === 1 ? '' : 's'}, {target.savedLeads === null ? 'unlimited' : target.savedLeads.toLocaleString()} saved prospects, {target.sms ? `${target.monthlySms.toLocaleString()} SMS a month` : 'no SMS'}{target.briefings ? ', briefings' : ''}{target.teamTasks ? ', team tasks' : ''}.</p>}
          {plan !== 'free' && <Field label="Access ends on (optional)" hint="Leave empty for open-ended access. A date makes it a fixed trial that reverts to Free afterwards."><input type="date" className={inputClass} value={until} min={new Date(Date.now() + 86400000).toISOString().slice(0, 10)} onChange={(event) => setUntil(event.target.value)} /></Field>}
          <Field label="Reason (optional)"><input className={inputClass} maxLength={300} placeholder="e.g. Partner trial agreed with sales" value={note} onChange={(event) => setNote(event.target.value)} /></Field>
          {message && <Notice tone={message.tone}>{message.text}</Notice>}
          <Button type="submit" disabled={busy || !changed} className="w-fit"><Check className="size-4" />{busy ? 'Saving...' : plan === 'free' ? 'Revoke paid plan' : 'Apply plan'}</Button>
        </form>
      </Panel>
    </div>
  )
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="flex items-center justify-between gap-4 border-b border-border pb-3 last:border-0 last:pb-0"><dt className="text-muted-foreground">{label}</dt><dd className="text-right font-medium">{children}</dd></div>
}

function TeamTab({ data, id, refresh }: { data: Detail; id: string; refresh: () => Promise<unknown> }) {
  const [email, setEmail] = useState('')
  const [role, setRole] = useState('sdr')
  const { busy, message, run } = useAction(refresh)
  const act = (body: Record<string, string>, success: string) => run(() => postJson(`/api/admin/workspaces/${id}/members`, body), success)

  return (
    <div className="flex flex-col gap-6">
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      <Panel title="Members" description={`${data.members.length} of ${data.entitlements.seats} seats on the ${data.entitlements.label} plan.`}>
        {data.members.length === 0 ? <EmptyState>No members yet.</EmptyState> : (
          <ul className="divide-y divide-border">
            {data.members.map((member) => (
              <li key={member.user_id} className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="truncate font-medium">{member.full_name || member.email || 'Unnamed member'}{member.suspended && <span className="ml-2"><Badge tone="danger">Suspended</Badge></span>}</p>
                  <p className="truncate text-xs text-muted-foreground">{member.email} · last sign-in {timeAgo(member.last_sign_in_at)}</p>
                </div>
                <div className="flex items-center gap-2">
                  <select aria-label={`Role for ${member.email}`} disabled={busy} className="h-9 rounded-lg border border-input bg-background px-2 text-sm" value={member.role} onChange={(event) => void act({ action: 'role', userId: member.user_id, role: event.target.value }, 'Role updated.')}>
                    {Object.entries(ROLE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                  <Button variant="outline" size="sm" disabled={busy} onClick={() => { if (window.confirm(`Remove ${member.email} from this workspace?`)) void act({ action: 'remove', userId: member.user_id }, 'Member removed.') }}><Trash2 className="size-4" /><span className="sr-only">Remove</span></Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title="Add an existing user" icon={UserPlus} description="The person must already have an account. Use New workspace to onboard people who don't.">
        <form className="flex flex-col gap-3 sm:flex-row sm:items-end" onSubmit={(event) => { event.preventDefault(); void act({ action: 'add', email, role }, 'Member added.').then(() => setEmail('')) }}>
          <div className="flex-1"><Field label="Email"><input type="email" required className={inputClass} value={email} onChange={(event) => setEmail(event.target.value)} placeholder="name@company.com" /></Field></div>
          <Field label="Role"><select className={`${inputClass} sm:w-44`} value={role} onChange={(event) => setRole(event.target.value)}>{Object.entries(ROLE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
          <Button type="submit" disabled={busy}>Add member</Button>
        </form>
      </Panel>

      {(data.invitations.length > 0 || data.onboarding.length > 0) && (
        <Panel title="Invitations" description="Pending and past invitations and subscription links.">
          <ul className="divide-y divide-border text-sm">
            {data.invitations.map((invite) => (
              <li key={invite.id} className="flex items-center justify-between gap-3 py-2.5"><div className="min-w-0"><p className="truncate font-medium">{invite.email}</p><p className="text-xs text-muted-foreground">{ROLE_LABELS[invite.role] ?? invite.role} · {fmtDate(invite.created_at)}</p></div><Badge tone={statusTone(invite.status)}>{invite.status}</Badge></li>
            ))}
            {data.onboarding.map((invite) => (
              <li key={invite.id} className="flex items-center justify-between gap-3 py-2.5"><div className="min-w-0"><p className="truncate font-medium">{invite.owner_email}</p><p className="text-xs text-muted-foreground">Onboarding on {PLAN_LABELS[invite.plan] ?? invite.plan}{invite.expires_at ? ` · expires ${fmtDate(invite.expires_at)}` : ''}</p></div><Badge tone={statusTone(invite.status)}>{invite.status}</Badge></li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  )
}

const PROFILE_FIELDS = [
  ['name', 'Workspace name'], ['company_name', 'Company name'], ['description', 'Business description'], ['offer', 'Offer'], ['audience', 'Target audience'], ['geography', 'Geography'], ['tone', 'Brand tone'], ['outreach_rules', 'Outreach rules'],
] as const

function ProfileTab({ data, id, refresh }: { data: Detail; id: string; refresh: () => Promise<unknown> }) {
  const [form, setForm] = useState<Record<string, string>>(() => Object.fromEntries(PROFILE_FIELDS.map(([key]) => [key, data.workspace[key] ?? ''])))
  const { busy, message, run } = useAction(refresh)
  const toBody = () => ({ name: form.name, companyName: form.company_name, description: form.description, offer: form.offer, audience: form.audience, geography: form.geography, tone: form.tone, outreachRules: form.outreach_rules })

  return (
    <div className="flex flex-col gap-6">
      <Panel title="Workspace profile" description="This context feeds AI prospecting and outreach writing for the whole team.">
        <form className="grid gap-4 sm:grid-cols-2" onSubmit={(event) => { event.preventDefault(); void run(() => postJson(`/api/admin/workspaces/${id}`, toBody(), 'PATCH'), 'Profile saved.') }}>
          {PROFILE_FIELDS.map(([key, label]) => {
            const long = ['description', 'offer', 'audience', 'outreach_rules'].includes(key)
            return (
              <div key={key} className={long ? 'sm:col-span-2' : ''}>
                <Field label={label}>
                  {long ? <textarea rows={3} className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" value={form[key]} onChange={(event) => setForm({ ...form, [key]: event.target.value })} /> : <input className={inputClass} value={form[key]} onChange={(event) => setForm({ ...form, [key]: event.target.value })} />}
                </Field>
              </div>
            )
          })}
          <div className="flex flex-col gap-3 sm:col-span-2">
            {message && <Notice tone={message.tone}>{message.text}</Notice>}
            <Button type="submit" disabled={busy} className="w-fit">{busy ? 'Saving...' : 'Save profile'}</Button>
          </div>
        </form>
      </Panel>

      <LifecyclePanel data={data} id={id} refresh={refresh} />
    </div>
  )
}


function LifecyclePanel({ data, id, refresh }: { data: Detail; id: string; refresh: () => Promise<unknown> }) {
  const [action, setAction] = useState<WorkspaceLifecycleAction | null>(null)
  const [confirmName, setConfirmName] = useState('')
  const [confirmProtected, setConfirmProtected] = useState('')
  const { busy, message, run } = useAction(refresh)
  const status = data.workspace.lifecycle_status ?? 'active'
  const isOwner = data.currentUserRole === 'owner'
  if (!isOwner) {
    return (
      <section className="rounded-2xl border border-border bg-card p-5">
        <h2 className="font-semibold">Workspace lifecycle</h2>
        <p className="mt-1 text-sm text-muted-foreground">Status: {status}. Only the platform owner can suspend, reactivate or delete a workspace.</p>
      </section>
    )
  }
  const open = (next: WorkspaceLifecycleAction) => { setAction(next); setConfirmName(next === 'reactivate' ? data.workspace.name : ''); setConfirmProtected('') }
  return (
    <section className="rounded-2xl border border-destructive/30 bg-destructive/5 p-5">
      <h2 className="font-semibold text-destructive">Suspend or delete workspace</h2>
      <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
        Status: <strong className="text-foreground">{status}</strong>. Suspend and soft-delete block member access with a clear message;
        the workspace row, members, subscription, billing history and audit records are preserved, and the owner can reactivate.
        {data.workspace.protected ? ' This is a protected/internal workspace, so an extra safeguard phrase is required.' : ''}
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        {status === 'active'
          ? <Button variant="outline" disabled={busy} onClick={() => open('suspend')}>Suspend workspace</Button>
          : <Button variant="outline" disabled={busy} onClick={() => open('reactivate')}>Reactivate workspace</Button>}
        {status !== 'deleted' && <Button variant="destructive" disabled={busy} onClick={() => open('delete')}>Delete workspace</Button>}
      </div>
      {message && <div className="mt-4"><Notice tone={message.tone}>{message.text}</Notice></div>}
      {action && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4" role="presentation" onClick={() => setAction(null)}>
          <div role="dialog" aria-modal="true" aria-labelledby="workspace-detail-lifecycle-title" className="w-full max-w-md rounded-2xl border border-border bg-card p-5 shadow-lg" onClick={(event) => event.stopPropagation()}>
            <h2 id="workspace-detail-lifecycle-title" className={`font-semibold ${action === 'delete' ? 'text-destructive' : ''}`}>
              {action === 'delete' ? 'Delete workspace' : action === 'suspend' ? 'Suspend workspace' : 'Reactivate workspace'}
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">
              {action === 'reactivate'
                ? <>Restore member access to <strong className="text-foreground">{data.workspace.name}</strong>?</>
                : <>{action === 'delete' ? 'Soft-delete' : 'Suspend'} <strong className="text-foreground">{data.workspace.name}</strong>? Members will be blocked; billing and audit records are preserved.</>}
            </p>
            {action !== 'reactivate' && (
              <label className="mt-4 flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
                Type {data.workspace.name} to confirm
                <input autoFocus className={inputClass} value={confirmName} onChange={(event) => setConfirmName(event.target.value)} placeholder={data.workspace.name} />
              </label>
            )}
            {data.workspace.protected && action !== 'reactivate' && (
              <label className="mt-3 flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
                Type {protectedConfirmPhrase(action)} as an extra safeguard
                <input className={inputClass} value={confirmProtected} onChange={(event) => setConfirmProtected(event.target.value)} placeholder={protectedConfirmPhrase(action)} />
              </label>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <Button size="sm" variant="outline" disabled={busy} onClick={() => setAction(null)}>Cancel</Button>
              <Button size="sm" variant={action === 'delete' ? 'destructive' : 'default'}
                disabled={busy || (action !== 'reactivate' && confirmName.trim() !== data.workspace.name) || Boolean(data.workspace.protected && action !== 'reactivate' && confirmProtected.trim() !== protectedConfirmPhrase(action))}
                onClick={() => { const chosen = action; setAction(null); void run(() => postJson(`/api/admin/workspaces/${id}/lifecycle`, { action: chosen, confirmName, confirmProtected }), chosen === 'delete' ? 'Workspace deleted (soft-delete). Billing and audit records preserved.' : chosen === 'suspend' ? 'Workspace suspended.' : 'Workspace reactivated.') }}>
                {action === 'delete' ? 'Delete workspace' : action === 'suspend' ? 'Suspend workspace' : 'Reactivate workspace'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}

function BillingTab({ data }: { data: Detail }) {
  return (
    <Panel title="Payment history" description="Latest 20 Paystack transactions for this workspace.">
      {data.transactions.length === 0 ? <EmptyState>No payments recorded. Manually granted plans do not create transactions.</EmptyState> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-left text-sm">
            <thead className="text-xs uppercase tracking-wide text-muted-foreground"><tr><th className="pb-2 font-medium">Date</th><th className="pb-2 font-medium">Plan</th><th className="pb-2 font-medium">Reference</th><th className="pb-2 text-right font-medium">Amount</th><th className="pb-2 pl-4 font-medium">Status</th></tr></thead>
            <tbody className="divide-y divide-border">
              {data.transactions.map((transaction) => (
                <tr key={transaction.reference}><td className="py-2.5">{fmtDate(transaction.created_at, true)}</td><td className="py-2.5">{PLAN_LABELS[transaction.plan] ?? transaction.plan}</td><td className="py-2.5 font-mono text-xs text-muted-foreground">{transaction.reference}</td><td className="py-2.5 text-right tabular-nums">{fmtMoney(transaction.amount, transaction.currency)}</td><td className="py-2.5 pl-4"><Badge tone={statusTone(transaction.status)}>{transaction.status}</Badge></td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  )
}

function ActivityTab({ data }: { data: Detail }) {
  return (
    <Panel title="Workspace activity" description="Latest 25 audit events for this workspace.">
      {data.audit.length === 0 ? <EmptyState>No activity recorded yet.</EmptyState> : (
        <ul className="divide-y divide-border">
          {data.audit.map((event) => (
            <li key={event.id} className="flex flex-col gap-1 py-3 text-sm sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0"><p className="font-medium">{event.event_type.replace(/_/g, ' ')}</p><p className="truncate text-xs text-muted-foreground">{event.actor_email ?? 'System'}</p></div>
              <span className="text-xs text-muted-foreground">{fmtDate(event.created_at, true)}</span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}
