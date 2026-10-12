'use client'

import { FormEvent, ReactNode, useEffect, useState } from 'react'
import { Building2, Mail, ShieldCheck, UserPlus, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DirectoryReview } from '@/components/directory-review'
import { DIRECTORY_CATEGORIES, DIRECTORY_COUNTRIES } from '@/lib/directory'

type AdminData = {
  workspaces: { id: string; name: string; company_name: string; created_at: string }[]
  members: { workspace_id: string; user_id: string; role: string }[]
  profiles: { id: string; full_name: string | null }[]
  subscriptions: { workspace_id: string; plan: string; status: string }[]
  emails: Record<string, string>
  invites: PendingInvite[]
}

type PendingInvite = { id: string; workspace_id: string; owner_email: string; owner_name: string; plan: string; status: 'pending' | 'password_set'; expires_at: string; expired: boolean }

type Mode = 'business' | 'user'

const PLAN_OPTIONS = [
  { value: 'free', label: 'Free' },
  { value: 'starter', label: 'Starter' },
  { value: 'growth', label: 'Growth' },
  { value: 'professional', label: 'Professional' },
]

const ROLE_LABELS: Record<string, string> = { workspace_admin: 'Workspace Admin', manager: 'Manager', sdr: 'Sales rep' }

const EMPTY_BUSINESS = { companyName: '', workspaceName: '', description: '', ownerName: '', ownerEmail: '', password: '', accountSetup: 'subscription_link', plan: 'starter', sendWelcome: true, listInDirectory: false, listingConsent: false, category: DIRECTORY_CATEGORIES[0] as string, town: '', country: 'Kenya', phone: '', website: '' }
const EMPTY_USER = { workspaceId: '', displayName: '', email: '', password: '', role: 'sdr', sendWelcome: true }

const inputClass = 'h-11 rounded-xl border border-input bg-background px-3 text-sm'

export function AdminControlCenter() {
  const [data, setData] = useState<AdminData | null>(null)
  const [mode, setMode] = useState<Mode>('business')
  const [business, setBusiness] = useState(EMPTY_BUSINESS)
  const [user, setUser] = useState(EMPTY_USER)
  const [status, setStatus] = useState('')
  const [credentials, setCredentials] = useState<{ email: string; password: string } | null>(null)
  const [linkNotice, setLinkNotice] = useState<{ email: string; url: string } | null>(null)
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)

  async function load() {
    const response = await fetch('/api/admin/overview', { cache: 'no-store' })
    if (!response.ok) throw new Error('Unable to load platform administration.')
    setData(await response.json())
  }
  useEffect(() => { load().catch((error) => setStatus(error.message)) }, [])

  async function submit(event: FormEvent, payload: Record<string, unknown>, email: string, successMessage: string, reset: () => void) {
    event.preventDefault()
    setBusy(true)
    setStatus('')
    setCredentials(null)
    setLinkNotice(null)
    try {
      const response = await fetch('/api/admin/onboard', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'Onboarding failed.')
      const notes: string[] = Array.isArray(body.warnings) ? body.warnings : []
      const emailNote = body.emailed ? (body.subscriptionLink ? 'A subscription link was emailed to the owner.' : 'A welcome email with sign-in details was sent.') : ''
      setStatus([successMessage, emailNote, ...notes].filter(Boolean).join(' '))
      if (body.temporaryPassword) setCredentials({ email, password: body.temporaryPassword })
      if (body.subscriptionLink) setLinkNotice({ email, url: body.subscriptionLink })
      reset()
      await load()
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Onboarding failed.')
    } finally {
      setBusy(false)
    }
  }

  function onboardBusiness(event: FormEvent) {
    const payload = {
      type: 'business',
      companyName: business.companyName,
      workspaceName: business.workspaceName,
      description: business.description,
      ownerName: business.ownerName,
      ownerEmail: business.ownerEmail,
      password: business.password,
      accountSetup: business.accountSetup,
      plan: business.plan,
      sendWelcome: business.sendWelcome,
      listInDirectory: business.listInDirectory,
      listingConsent: business.listingConsent,
      listing: { category: business.category, town: business.town, country: business.country, phone: business.phone, website: business.website },
    }
    const planLabel = PLAN_OPTIONS.find((plan) => plan.value === business.plan)?.label
    const message = useLink
      ? `${business.companyName} was set up. The ${planLabel} plan activates once the owner pays.`
      : `${business.companyName} was onboarded on the ${planLabel} plan.`
    return submit(event, payload, business.ownerEmail, message, () => setBusiness(EMPTY_BUSINESS))
  }

  async function inviteAction(inviteId: string, action: 'resend' | 'revoke', email: string) {
    setBusy(true)
    setStatus('')
    setCredentials(null)
    setLinkNotice(null)
    try {
      const response = await fetch('/api/admin/onboard/invite', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ inviteId, action }) })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'Unable to update the subscription link.')
      if (action === 'revoke') setStatus('The subscription link was cancelled.')
      else {
        const notes: string[] = Array.isArray(body.warnings) ? body.warnings : []
        setStatus([body.emailed ? `A new subscription link was emailed to ${email}.` : 'A new subscription link was created.', ...notes].join(' '))
        setLinkNotice({ email, url: body.link })
      }
      await load()
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Unable to update the subscription link.')
    } finally {
      setBusy(false)
    }
  }

  async function copyLink(url: string) {
    await navigator.clipboard.writeText(url)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 2000)
  }

  const useLink = business.accountSetup === 'subscription_link'
  const planChoices = useLink ? PLAN_OPTIONS.filter((plan) => plan.value !== 'free') : PLAN_OPTIONS

  function onboardUser(event: FormEvent) {
    return submit(event, { type: 'user', ...user }, user.email, `${user.displayName} was added to the workspace.`, () => setUser({ ...EMPTY_USER, workspaceId: user.workspaceId, role: user.role }))
  }

  const profileName = (id: string) => data?.profiles.find((profile) => profile.id === id)?.full_name || 'Workspace member'
  const planFor = (workspaceId: string) => {
    const subscription = data?.subscriptions.find((item) => item.workspace_id === workspaceId)
    const active = subscription && ['active', 'attention', 'non-renewing'].includes(subscription.status)
    return PLAN_OPTIONS.find((plan) => plan.value === (active ? subscription.plan : 'free'))?.label ?? 'Free'
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <p className="font-mono text-xs uppercase tracking-[0.2em] text-primary">Platform administration</p>
        <h2 className="mt-2 text-3xl font-semibold tracking-tight">Control Center</h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">Onboard businesses and users, assign plans, and manage isolated SME workspaces from one secure platform view.</p>
      </div>

      {status && <div className="rounded-xl border border-primary/20 bg-primary/5 px-4 py-3 text-sm text-primary" role="status">{status}</div>}
      {credentials && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm" role="alert">
          <p className="font-medium">Share these sign-in details with the user. The password will not be shown again.</p>
          <p className="mt-1 font-mono text-xs">{credentials.email} / {credentials.password}</p>
        </div>
      )}

      {linkNotice && (
        <div className="flex flex-col gap-2 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3 text-sm" role="status">
          <p className="font-medium">Subscription link for {linkNotice.email}. It is valid for 7 days and shown only now, so copy it if you need to share it another way.</p>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <code className="min-w-0 flex-1 break-all rounded-lg bg-background px-3 py-2 font-mono text-xs">{linkNotice.url}</code>
            <Button type="button" variant="outline" className="h-9 shrink-0 rounded-lg" onClick={() => copyLink(linkNotice.url)}>{copied ? 'Copied' : 'Copy link'}</Button>
          </div>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <Stat icon={Building2} label="Workspaces" value={data?.workspaces.length ?? 0} />
        <Stat icon={Users} label="Memberships" value={data?.members.length ?? 0} />
        <Stat icon={ShieldCheck} label="Your role" value="Super Admin" />
      </div>

      <div className="grid gap-6 xl:grid-cols-[1fr_1fr]">
        <section className="rounded-2xl border border-border bg-card p-6">
          <div className="mb-5 flex items-center gap-3">
            <UserPlus className="size-5 text-primary" />
            <div>
              <h3 className="font-semibold">Onboard</h3>
              <p className="text-sm text-muted-foreground">Set up a new business or add a person to an existing one.</p>
            </div>
          </div>
          <div className="mb-5 grid grid-cols-2 gap-1 rounded-xl bg-muted p-1" role="tablist" aria-label="Onboarding type">
            {([['business', 'New business'], ['user', 'New user']] as const).map(([value, label]) => (
              <button key={value} type="button" role="tab" aria-selected={mode === value} onClick={() => setMode(value)} className={`h-9 rounded-lg text-sm font-medium transition-colors ${mode === value ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}>{label}</button>
            ))}
          </div>

          {mode === 'business' ? (
            <form onSubmit={onboardBusiness} className="flex flex-col gap-3">
              <input className={inputClass} placeholder="Company name" aria-label="Company name" value={business.companyName} onChange={(event) => setBusiness({ ...business, companyName: event.target.value })} required />
              <input className={inputClass} placeholder="Workspace name (defaults to company name)" aria-label="Workspace name" value={business.workspaceName} onChange={(event) => setBusiness({ ...business, workspaceName: event.target.value })} />
              <textarea className="min-h-20 rounded-xl border border-input bg-background px-3 py-2 text-sm" placeholder="What the business does (optional)" aria-label="Business description" value={business.description} onChange={(event) => setBusiness({ ...business, description: event.target.value })} />
              <div className="grid gap-3 sm:grid-cols-2">
                <input className={inputClass} placeholder="Owner full name" aria-label="Owner full name" value={business.ownerName} onChange={(event) => setBusiness({ ...business, ownerName: event.target.value })} required />
                <input className={inputClass} type="email" placeholder="Owner email" aria-label="Owner email" value={business.ownerEmail} onChange={(event) => setBusiness({ ...business, ownerEmail: event.target.value })} required />
              </div>
              <Field label="Account setup">
                <select className={`${inputClass} w-full`} value={business.accountSetup} onChange={(event) => setBusiness({ ...business, accountSetup: event.target.value, plan: event.target.value === 'subscription_link' && business.plan === 'free' ? 'starter' : business.plan })}>
                  <option value="subscription_link">Email a subscription link (owner sets password and pays)</option>
                  <option value="temporary_password">Create the account now with a password</option>
                </select>
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Plan">
                  <select className={`${inputClass} w-full`} value={business.plan} onChange={(event) => setBusiness({ ...business, plan: event.target.value })}>
                    {planChoices.map((plan) => <option key={plan.value} value={plan.value}>{plan.label}</option>)}
                  </select>
                </Field>
                {!useLink && (
                  <Field label="Password">
                    <input className={`${inputClass} w-full`} type="text" placeholder="Leave blank to generate" autoComplete="off" value={business.password} onChange={(event) => setBusiness({ ...business, password: event.target.value })} />
                  </Field>
                )}
              </div>
              {useLink ? (
                <p className="rounded-xl bg-muted/50 px-3 py-2 text-xs leading-5 text-muted-foreground">The owner receives an email with a personal link. They choose their password and pay through Paystack, and the plan activates once payment is confirmed.</p>
              ) : (
                <Toggle checked={business.sendWelcome} onChange={(checked) => setBusiness({ ...business, sendWelcome: checked })}>Email the owner their sign-in details</Toggle>
              )}
              <Toggle checked={business.listInDirectory} onChange={(checked) => setBusiness({ ...business, listInDirectory: checked })}>Also publish this business in the directory</Toggle>
              {business.listInDirectory && (
                <div className="flex flex-col gap-3 rounded-xl border border-border bg-muted/30 p-4">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Category">
                      <select className={`${inputClass} w-full`} value={business.category} onChange={(event) => setBusiness({ ...business, category: event.target.value })}>
                        {DIRECTORY_CATEGORIES.map((category) => <option key={category} value={category}>{category}</option>)}
                      </select>
                    </Field>
                    <Field label="Country">
                      <select className={`${inputClass} w-full`} value={business.country} onChange={(event) => setBusiness({ ...business, country: event.target.value })}>
                        {DIRECTORY_COUNTRIES.map((country) => <option key={country} value={country}>{country}</option>)}
                      </select>
                    </Field>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <input className={inputClass} placeholder="Town or city" aria-label="Town or city" value={business.town} onChange={(event) => setBusiness({ ...business, town: event.target.value })} required />
                    <input className={inputClass} placeholder="Phone (optional)" aria-label="Phone" value={business.phone} onChange={(event) => setBusiness({ ...business, phone: event.target.value })} />
                  </div>
                  <input className={inputClass} placeholder="Website (optional)" aria-label="Website" value={business.website} onChange={(event) => setBusiness({ ...business, website: event.target.value })} />
                  <Toggle checked={business.listingConsent} onChange={(checked) => setBusiness({ ...business, listingConsent: checked })}>The business agreed to be listed and contacted by other businesses</Toggle>
                </div>
              )}
              <Button type="submit" disabled={busy} className="h-11 rounded-xl">{busy ? 'Onboarding...' : useLink ? 'Onboard and send subscription link' : 'Onboard business'}</Button>
            </form>
          ) : (
            <form onSubmit={onboardUser} className="flex flex-col gap-3">
              <Field label="Workspace">
                <select className={`${inputClass} w-full`} value={user.workspaceId} onChange={(event) => setUser({ ...user, workspaceId: event.target.value })} required>
                  <option value="">Choose a workspace</option>
                  {data?.workspaces.map((workspace) => <option key={workspace.id} value={workspace.id}>{workspace.name} ({planFor(workspace.id)})</option>)}
                </select>
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <input className={inputClass} placeholder="Full name" aria-label="Full name" value={user.displayName} onChange={(event) => setUser({ ...user, displayName: event.target.value })} required />
                <input className={inputClass} type="email" placeholder="Email" aria-label="Email" value={user.email} onChange={(event) => setUser({ ...user, email: event.target.value })} required />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Role">
                  <select className={`${inputClass} w-full`} value={user.role} onChange={(event) => setUser({ ...user, role: event.target.value })}>
                    {Object.entries(ROLE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </Field>
                <Field label="Password">
                  <input className={`${inputClass} w-full`} type="text" placeholder="Leave blank to generate" autoComplete="off" value={user.password} onChange={(event) => setUser({ ...user, password: event.target.value })} />
                </Field>
              </div>
              <Toggle checked={user.sendWelcome} onChange={(checked) => setUser({ ...user, sendWelcome: checked })}>Email the user their sign-in details</Toggle>
              <Button type="submit" disabled={busy} className="h-11 rounded-xl">{busy ? 'Adding...' : 'Add user'}</Button>
            </form>
          )}
        </section>

        <section className="rounded-2xl border border-border bg-card p-6">
          <div className="mb-5 flex items-center gap-3">
            <Building2 className="size-5 text-primary" />
            <div>
              <h3 className="font-semibold">Workspace directory</h3>
              <p className="text-sm text-muted-foreground">Every company stays isolated in its own workspace.</p>
            </div>
          </div>
          <div className="flex flex-col gap-3">
            {data?.workspaces.map((workspace) => {
              const members = data.members.filter((member) => member.workspace_id === workspace.id)
              return (
                <div key={workspace.id} className="rounded-xl border border-border bg-muted/30 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate font-medium">{workspace.name}</p>
                      <p className="truncate text-sm text-muted-foreground">{workspace.company_name}</p>
                    </div>
                    <span className="shrink-0 rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">{planFor(workspace.id)}</span>
                  </div>
                  <ul className="mt-3 flex flex-col gap-1.5 border-t border-border pt-3">
                    {members.map((member) => (
                      <li key={member.user_id} className="flex items-center justify-between gap-3 text-sm">
                        <span className="min-w-0 truncate">{profileName(member.user_id)}<span className="text-muted-foreground">{data.emails[member.user_id] ? ` · ${data.emails[member.user_id]}` : ''}</span></span>
                        <span className="shrink-0 text-xs text-muted-foreground">{ROLE_LABELS[member.role] ?? member.role}</span>
                      </li>
                    ))}
                    {!members.length && <li className="text-sm text-muted-foreground">No members yet.</li>}
                  </ul>
                </div>
              )
            })}
            {!data?.workspaces.length && <p className="text-sm text-muted-foreground">No workspaces created yet.</p>}
          </div>
        </section>
      </div>

      {!!data?.invites?.length && (
        <section className="rounded-2xl border border-border bg-card p-6">
          <div className="mb-5 flex items-center gap-3">
            <Mail className="size-5 text-primary" />
            <div>
              <h3 className="font-semibold">Awaiting subscription</h3>
              <p className="text-sm text-muted-foreground">Businesses that have a link but have not paid yet.</p>
            </div>
          </div>
          <ul className="flex flex-col gap-3">
            {data.invites.map((invite) => {
              const workspace = data.workspaces.find((item) => item.id === invite.workspace_id)
              const plan = PLAN_OPTIONS.find((item) => item.value === invite.plan)?.label ?? invite.plan
              const state = invite.expired ? 'Link expired' : invite.status === 'password_set' ? 'Password set, awaiting payment' : 'Awaiting password and payment'
              return (
                <li key={invite.id} className="flex flex-col gap-3 rounded-xl border border-border bg-muted/30 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{workspace?.company_name ?? workspace?.name ?? 'Business'} <span className="text-sm font-normal text-muted-foreground">· {plan}</span></p>
                    <p className="truncate text-sm text-muted-foreground">{invite.owner_name} · {invite.owner_email}</p>
                    <p className={`mt-1 text-xs ${invite.expired ? 'text-destructive' : 'text-muted-foreground'}`}>{state}</p>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <Button type="button" variant="outline" disabled={busy} className="h-9 rounded-lg" onClick={() => inviteAction(invite.id, 'resend', invite.owner_email)}>Resend link</Button>
                    <Button type="button" variant="ghost" disabled={busy} className="h-9 rounded-lg text-destructive hover:text-destructive" onClick={() => inviteAction(invite.id, 'revoke', invite.owner_email)}>Cancel</Button>
                  </div>
                </li>
              )
            })}
          </ul>
        </section>
      )}

      <DirectoryReview />
    </div>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">{label}{children}</label>
}

function Toggle({ checked, onChange, children }: { checked: boolean; onChange: (checked: boolean) => void; children: ReactNode }) {
  return (
    <label className="flex items-start gap-2.5 text-sm">
      <input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span>{children}</span>
    </label>
  )
}

function Stat({ icon: Icon, label, value }: { icon: typeof Building2; label: string; value: string | number }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-5">
      <Icon className="size-5 text-primary" />
      <p className="mt-4 text-2xl font-semibold">{value}</p>
      <p className="text-sm text-muted-foreground">{label}</p>
    </div>
  )
}
