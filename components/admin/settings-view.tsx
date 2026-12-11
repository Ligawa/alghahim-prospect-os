'use client'

import Link from 'next/link'
import useSWR from 'swr'
import { CheckCircle2, CircleAlert, CircleDashed, Check, X } from 'lucide-react'
import { Badge, Notice, PageHeader, Panel, Skeleton, fetcher, fmtDate, fmtMoney } from '@/components/admin/ui'
import { SharedAccounts } from '@/components/admin/shared-accounts'
import { PromoCodes } from '@/components/admin/promo-codes'
import { maskedAccountNumber } from '@/lib/account-number'

type Settings = {
  integrations: { group: string; description: string; required: boolean; configured: boolean; partial: boolean; missing: string[]; vars: string[] }[]
  plans: { key: string; name: string; price: number; tagline: string; limits: { seats: number; workspaces: number; savedLeads: number | null; monthlySms: number; sms: boolean; briefings: boolean; teamTasks: boolean } }[]
  currency: string
  superAdmins: { user_id: string; email: string | null; since: string }[]
  platform: { payheroCallback: string | null; environment: string; region: string | null; commit: string | null }
}

function Flag({ on }: { on: boolean }) {
  return on ? <Check className="size-4 text-primary" aria-label="Included" /> : <X className="size-4 text-muted-foreground/60" aria-label="Not included" />
}

export function SettingsView() {
  const { data, error, isLoading } = useSWR<Settings>('/api/admin/settings', fetcher)
  const problems = data?.integrations.filter((integration) => !integration.configured && integration.required).length ?? 0

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Platform" title="System settings" description="Integration health, the plan catalog and platform administrators. Secrets are never displayed; only whether each one is set." />
      {error && <Notice tone="danger">{error.message}</Notice>}
      {isLoading || !data ? <Skeleton className="h-96" /> : (
        <>
          {problems > 0 ? <Notice tone="warning">{problems} required integration{problems > 1 ? 's are' : ' is'} not fully configured. Add the missing variables in the project Vars settings.</Notice> : <Notice tone="primary">All required integrations are configured.</Notice>}

          <SharedAccounts />
          <PromoCodes />

          <Panel title="Integration health" description="Checked against the server environment right now.">
            <ul className="grid gap-3 md:grid-cols-2">
              {data.integrations.map((integration) => {
                const Icon = integration.configured ? CheckCircle2 : integration.partial || integration.required ? CircleAlert : CircleDashed
                const tone = integration.configured ? 'text-primary' : integration.required ? 'text-destructive' : 'text-muted-foreground'
                return (
                  <li key={integration.group} className="flex gap-3 rounded-xl border border-border p-3">
                    <Icon className={`mt-0.5 size-5 shrink-0 ${tone}`} />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2"><p className="text-sm font-semibold">{integration.group}</p>{integration.required ? <Badge>Required</Badge> : <Badge>Optional</Badge>}</div>
                      <p className="mt-0.5 text-xs text-muted-foreground">{integration.description}</p>
                      {integration.configured
                        ? <p className="mt-1.5 text-xs font-medium text-primary">Configured</p>
                        : <p className="mt-1.5 break-words font-mono text-[11px] text-muted-foreground">Missing: {integration.missing.join(', ')}</p>}
                    </div>
                  </li>
                )
              })}
            </ul>
          </Panel>

          <Panel title="Plan catalog" description={`What each tier includes. Prices are in ${data.currency} per month. Change a workspace's plan from its page.`}>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead className="text-xs uppercase tracking-wide text-muted-foreground">
                  <tr><th className="pb-2 font-medium">Plan</th><th className="pb-2 font-medium">Price</th><th className="pb-2 font-medium">Seats</th><th className="pb-2 font-medium">Workspaces</th><th className="pb-2 font-medium">Saved prospects</th><th className="pb-2 font-medium">SMS / month</th><th className="pb-2 text-center font-medium">Briefings</th><th className="pb-2 text-center font-medium">Team tasks</th></tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.plans.map((plan) => (
                    <tr key={plan.key}>
                      <td className="py-3"><p className="font-semibold">{plan.name}</p><p className="max-w-[220px] text-xs text-muted-foreground">{plan.tagline}</p></td>
                      <td className="py-3 tabular-nums">{plan.price === 0 ? 'Free' : fmtMoney(plan.price * 100, data.currency)}</td>
                      <td className="py-3 tabular-nums">{plan.limits.seats}</td>
                      <td className="py-3 tabular-nums">{plan.limits.workspaces}</td>
                      <td className="py-3 tabular-nums">{plan.limits.savedLeads === null ? 'Unlimited' : plan.limits.savedLeads.toLocaleString()}</td>
                      <td className="py-3 tabular-nums">{plan.limits.sms ? plan.limits.monthlySms.toLocaleString() : 'None'}</td>
                      <td className="py-3"><span className="flex justify-center"><Flag on={plan.limits.briefings} /></span></td>
                      <td className="py-3"><span className="flex justify-center"><Flag on={plan.limits.teamTasks} /></span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>

          <div className="grid gap-6 lg:grid-cols-2">
            <Panel title="Super admins" description="Full platform access. Manage from Users & roles.">
              <ul className="flex flex-col divide-y divide-border">
                {data.superAdmins.map((admin) => (
                  <li key={admin.user_id} className="flex items-center justify-between gap-3 py-2.5 text-sm"><span className="truncate font-medium">{admin.email ?? `Account ID ${maskedAccountNumber(admin.user_id)}`}</span><span className="shrink-0 text-xs text-muted-foreground">Since {fmtDate(admin.since)}</span></li>
                ))}
              </ul>
              <Link href="/admin/users" className="mt-3 inline-block text-sm font-medium text-primary hover:underline">Manage users and roles</Link>
            </Panel>
            <Panel title="Platform" description="Runtime details useful when troubleshooting.">
              <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2.5 text-sm">
                <dt className="text-muted-foreground">Environment</dt><dd className="font-medium capitalize">{data.platform.environment}</dd>
                <dt className="text-muted-foreground">Region</dt><dd className="font-medium">{data.platform.region ?? 'Not reported'}</dd>
                <dt className="text-muted-foreground">Build</dt><dd className="font-mono font-medium">{data.platform.commit ?? 'Local'}</dd>
                <dt className="text-muted-foreground">PayHero callback</dt><dd className="break-all font-mono text-xs font-medium">{data.platform.payheroCallback ?? 'Not set'}</dd>
              </dl>
            </Panel>
          </div>
        </>
      )}
    </div>
  )
}
