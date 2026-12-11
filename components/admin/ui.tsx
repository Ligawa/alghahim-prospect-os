import type { ComponentType, ReactNode } from 'react'

export const fetcher = async (url: string) => {
  const response = await fetch(url, { cache: 'no-store' })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.error ?? 'Request failed.')
  return body
}

export async function postJson(url: string, body: unknown, method = 'POST') {
  const response = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data.error ?? 'Request failed.')
  return data
}

export const inputClass = 'h-10 w-full rounded-xl border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring'

export const PLAN_LABELS: Record<string, string> = { free: 'Free', starter: 'Starter', growth: 'Growth', professional: 'Professional', starter_trial: 'Starter trial', growth_trial: 'Growth trial', professional_trial: 'Professional trial', starter_grace: 'Starter (grace)', growth_grace: 'Growth (grace)', professional_grace: 'Professional (grace)' }
export const ROLE_LABELS: Record<string, string> = { workspace_admin: 'Workspace Admin', manager: 'Manager', sdr: 'Sales rep' }

export function fmtDate(value?: string | null, withTime = false) {
  if (!value) return '—'
  return new Date(value).toLocaleString(undefined, withTime ? { dateStyle: 'medium', timeStyle: 'short' } : { dateStyle: 'medium' })
}

export function fmtMoney(minor: number, currency = 'KES') {
  return `${currency} ${(minor / 100).toLocaleString(undefined, { maximumFractionDigits: 0 })}`
}

export function timeAgo(value?: string | null) {
  if (!value) return 'Never'
  const seconds = Math.max(1, Math.round((Date.now() - new Date(value).getTime()) / 1000))
  const steps: [number, string][] = [[60, 's'], [3600, 'm'], [86400, 'h'], [2592000, 'd']]
  let divisor = 1
  for (const [limit, unit] of steps) {
    if (seconds < limit) return `${Math.floor(seconds / divisor)}${unit} ago`
    divisor = limit
  }
  return fmtDate(value)
}

export function PageHeader({ eyebrow, title, description, actions }: { eyebrow?: string; title: string; description?: string; actions?: ReactNode }) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow && <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.18em] text-primary">{eyebrow}</p>}
        <h1 className="mt-1 text-balance text-2xl font-semibold tracking-tight md:text-3xl">{title}</h1>
        {description && <p className="mt-2 max-w-2xl text-pretty text-sm leading-6 text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

export function Panel({ title, description, icon: Icon, actions, children, className = '' }: { title?: string; description?: string; icon?: ComponentType<{ className?: string }>; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl border border-border bg-card ${className}`}>
      {(title || actions) && (
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4">
          <div className="flex min-w-0 items-start gap-3">
            {Icon && <Icon className="mt-0.5 size-5 shrink-0 text-primary" />}
            <div className="min-w-0">
              {title && <h2 className="font-semibold">{title}</h2>}
              {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
            </div>
          </div>
          {actions}
        </div>
      )}
      <div className="p-5">{children}</div>
    </section>
  )
}

export function StatCard({ label, value, hint, icon: Icon }: { label: string; value: string | number; hint?: string; icon?: ComponentType<{ className?: string }> }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        {Icon && <Icon className="size-4 text-primary" />}
      </div>
      <p className="mt-2 text-2xl font-semibold tabular-nums">{value}</p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

const TONES = {
  neutral: 'bg-muted text-muted-foreground',
  primary: 'bg-primary/10 text-primary',
  success: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
  warning: 'bg-amber-500/15 text-amber-700 dark:text-amber-400',
  danger: 'bg-destructive/10 text-destructive',
}

export function Badge({ tone = 'neutral', children }: { tone?: keyof typeof TONES; children: ReactNode }) {
  return <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${TONES[tone]}`}>{children}</span>
}

export function statusTone(status: string): keyof typeof TONES {
  if (['active', 'confirmed', 'completed', 'approved', 'delivered', 'success', 'sent'].includes(status)) return 'success'
  if (['attention', 'non-renewing', 'pending', 'abandoned'].includes(status)) return 'warning'
  if (['cancelled', 'rejected', 'failed', 'inactive', 'suspended'].includes(status)) return 'danger'
  return 'neutral'
}

export function Notice({ tone = 'primary', children }: { tone?: 'primary' | 'danger' | 'warning'; children: ReactNode }) {
  const styles = { primary: 'border-primary/20 bg-primary/5 text-primary', danger: 'border-destructive/30 bg-destructive/5 text-destructive', warning: 'border-amber-500/40 bg-amber-500/10 text-foreground' }
  return <div role={tone === 'danger' ? 'alert' : 'status'} className={`rounded-xl border px-4 py-3 text-sm ${styles[tone]}`}>{children}</div>
}

export function EmptyState({ children }: { children: ReactNode }) {
  return <p className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">{children}</p>
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`animate-pulse rounded-xl bg-muted ${className}`} />
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
      {label}
      {children}
      {hint && <span className="text-[11px] font-normal">{hint}</span>}
    </label>
  )
}
