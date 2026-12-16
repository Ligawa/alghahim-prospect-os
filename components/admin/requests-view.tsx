'use client'

import { useState } from 'react'
import useSWR from 'swr'
import { Mail, Phone } from 'lucide-react'
import { Badge, EmptyState, Notice, PageHeader, Skeleton, fetcher, fmtDate, postJson, statusTone } from '@/components/admin/ui'
import { Button } from '@/components/ui/button'

type Meeting = { id: string; starts_at: string; duration_minutes: number; meeting_type: string; name: string; email: string; phone: string | null; company: string | null; notes: string | null; caller_timezone: string | null; status: string; source: string | null; email_status: string | null }
type Inquiry = { id: string; name: string; email: string; company: string | null; phone: string | null; team_size: string | null; plan_interest: string | null; message: string | null; email_status: string | null; email_error: string | null; status?: string | null; handled_by?: string | null; created_at: string }

const TYPE_LABELS: Record<string, string> = { product_demo: 'Product demo', phone_call: 'Phone call', onboarding_session: 'Onboarding session', support_session: 'Support session' }

const HIDDEN_FIELDS = new Set(['id', 'form_id', 'workspace_id', 'prospect_lead_id'])

export function humaniseField(key: string) {
  return key.replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^\w/, (letter) => letter.toUpperCase())
}

/** Flatten a form submission into displayable label/value rows (no raw JSON). */
export function submissionFields(submission: Record<string, unknown>): [string, string][] {
  const rows: [string, string][] = []
  const push = (key: string, value: unknown) => {
    if (value === null || value === undefined || value === '') return
    if (Array.isArray(value)) { if (value.length) rows.push([humaniseField(key), value.map(String).join(', ')]); return }
    if (typeof value === 'object') { for (const [nestedKey, nested] of Object.entries(value as Record<string, unknown>)) push(nestedKey, nested); return }
    rows.push([humaniseField(key), typeof value === 'boolean' ? (value ? 'Yes' : 'No') : String(value)])
  }
  const values = (submission.values && typeof submission.values === 'object' ? submission.values : {}) as Record<string, unknown>
  for (const [key, value] of Object.entries(values)) push(key, value)
  for (const [key, value] of Object.entries(submission)) {
    if (key === 'values' || HIDDEN_FIELDS.has(key)) continue
    if (key === 'visitor_email' && values.email) continue
    if (key === 'created_at') { rows.push(['Submitted', fmtDate(String(value), true)]); continue }
    push(key, value)
  }
  return rows
}

export function RequestsView() {
  const { data, error, isLoading, mutate } = useSWR<{ meetings: Meeting[]; inquiries: Inquiry[]; formSubmissions?: Record<string, unknown>[]; currentUserRole?: string; errors?: string[] }>('/api/admin/requests', fetcher)
  const [tab, setTab] = useState<'meetings' | 'inquiries' | 'forms'>('meetings')
  const [scope, setScope] = useState<'upcoming' | 'past'>('upcoming')
  const [message, setMessage] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<{ kind: 'inquiry' | 'form_submission'; id: string; label: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const canDelete = data?.currentUserRole === 'owner' || data?.currentUserRole === 'admin_manager'

  async function setStatus(id: string, status: string) {
    setMessage(null)
    try {
      await postJson('/api/admin/requests', { id, status }, 'PATCH')
      await mutate()
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : 'Could not update meeting.')
    }
  }

  async function deleteSubmission() {
    if (!deleteTarget) return
    setBusy(true)
    setMessage(null)
    try {
      await postJson('/api/admin/requests', { kind: deleteTarget.kind, id: deleteTarget.id, confirm: true }, 'DELETE')
      setDeleteTarget(null)
      await mutate()
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : 'Could not delete submission.')
    } finally {
      setBusy(false)
    }
  }

  const now = Date.now()
  const meetings = (data?.meetings ?? []).filter((meeting) => (scope === 'upcoming' ? new Date(meeting.starts_at).getTime() >= now && meeting.status === 'confirmed' : new Date(meeting.starts_at).getTime() < now || meeting.status !== 'confirmed'))
  const upcomingCount = (data?.meetings ?? []).filter((meeting) => new Date(meeting.starts_at).getTime() >= now && meeting.status === 'confirmed').length

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Operations" title="Requests" description="Meetings booked and sales inquiries submitted from the public website and the support assistant." />
      {error && <Notice tone="danger">{error.message}</Notice>}
      {message && <Notice tone="danger">{message}</Notice>}
      {(data?.errors ?? []).map((entry) => <Notice key={entry} tone="danger">Some request data could not be loaded: {entry}</Notice>)}

      <div role="tablist" aria-label="Request types" className="flex gap-1 border-b border-border">
        {([['meetings', `Meetings${upcomingCount ? ` (${upcomingCount} upcoming)` : ''}`], ['inquiries', `Sales inquiries${data ? ` (${data.inquiries.length})` : ''}`], ['forms', `Site form submissions${data?.formSubmissions ? ` (${data.formSubmissions.length})` : ''}`]] as const).map(([value, label]) => (
          <button key={value} role="tab" aria-selected={tab === value} onClick={() => setTab(value)} className={`-mb-px whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-medium ${tab === value ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>{label}</button>
        ))}
      </div>

      {isLoading || !data ? <Skeleton className="h-48" /> : tab === 'meetings' ? (
        <>
          <div className="flex gap-1.5" role="group" aria-label="Meeting range">
            {(['upcoming', 'past'] as const).map((value) => (
              <button key={value} aria-pressed={scope === value} onClick={() => setScope(value)} className={`rounded-full border px-3 py-1.5 text-xs font-medium capitalize ${scope === value ? 'border-primary bg-primary text-primary-foreground' : 'border-border text-muted-foreground hover:bg-muted'}`}>{value === 'past' ? 'Past and closed' : 'Upcoming'}</button>
            ))}
          </div>
          {meetings.length === 0 ? <EmptyState>{scope === 'upcoming' ? 'No upcoming meetings.' : 'No past meetings.'}</EmptyState> : (
            <ul className="flex flex-col gap-3">
              {meetings.map((meeting) => (
                <li key={meeting.id} className="rounded-2xl border border-border bg-card p-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2"><p className="font-semibold">{meeting.name}</p><Badge tone="primary">{TYPE_LABELS[meeting.meeting_type] ?? meeting.meeting_type}</Badge><Badge tone={statusTone(meeting.status)}>{meeting.status}</Badge></div>
                      <p className="mt-1 text-sm">{fmtDate(meeting.starts_at, true)} · {meeting.duration_minutes} min{meeting.caller_timezone ? ` · caller timezone ${meeting.caller_timezone}` : ''}</p>
                      <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
                        <a href={`mailto:${meeting.email}`} className="inline-flex items-center gap-1.5 hover:text-foreground"><Mail className="size-3.5" />{meeting.email}</a>
                        {meeting.phone && <a href={`tel:${meeting.phone}`} className="inline-flex items-center gap-1.5 hover:text-foreground"><Phone className="size-3.5" />{meeting.phone}</a>}
                        {meeting.company && <span>{meeting.company}</span>}
                      </p>
                      {meeting.notes && <p className="mt-2 rounded-xl bg-muted/60 px-3 py-2 text-sm">{meeting.notes}</p>}
                    </div>
                    <select aria-label={`Status for ${meeting.name}`} className="h-9 rounded-lg border border-input bg-background px-2 text-sm" value={meeting.status} onChange={(event) => void setStatus(meeting.id, event.target.value)}>
                      <option value="confirmed">Confirmed</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option>
                    </select>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
       ) : tab === 'forms' ? (
        (data.formSubmissions ?? []).length === 0 ? <EmptyState>No site form submissions yet. Contact, demo and CRM form submissions land here.</EmptyState> : (
          <ul className="flex flex-col gap-3">
            {(data.formSubmissions ?? []).map((submission, index) => {
              const values = (submission.values && typeof submission.values === 'object' ? submission.values : {}) as Record<string, unknown>
              const title = String(values.name ?? submission.visitor_email ?? values.email ?? 'Form submission')
              return (
                <li key={String(submission.id ?? index)} className="rounded-2xl border border-border bg-card p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="font-semibold">{title}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {[submission.form_name ? `Form: ${String(submission.form_name)}` : null, submission.workspace_name ? `Workspace: ${String(submission.workspace_name)}` : null, submission.created_at ? fmtDate(String(submission.created_at), true) : null].filter(Boolean).join(' · ') || 'Site form submission'}
                      </p>
                    </div>
                    {canDelete && submission.id ? <Button size="sm" variant="destructive" onClick={() => setDeleteTarget({ kind: 'form_submission', id: String(submission.id), label: title })}>Delete</Button> : null}
                  </div>
                  <dl className="mt-3 grid gap-x-6 gap-y-2 sm:grid-cols-2">
                    {submissionFields(submission).map(([label, value]) => (
                      <div key={label} className="min-w-0">
                        <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</dt>
                        <dd className="mt-0.5 break-words text-sm">{label === 'Source url' || label === 'Source URL' ? <a href={value} className="text-primary hover:underline" target="_blank" rel="noreferrer">{value}</a> : value}</dd>
                      </div>
                    ))}
                  </dl>
                </li>
              )
            })}
          </ul>
        )
      ) : data.inquiries.length === 0 ? <EmptyState>No sales inquiries yet.</EmptyState> : (
        <ul className="flex flex-col gap-3">
          {data.inquiries.map((inquiry) => (
            <li key={inquiry.id} className="rounded-2xl border border-border bg-card p-4">
              <div className="flex flex-wrap items-center gap-2"><p className="font-semibold">{inquiry.name}</p>{inquiry.company && <span className="text-sm text-muted-foreground">{inquiry.company}</span>}{inquiry.plan_interest && <Badge tone="primary">{inquiry.plan_interest}</Badge>}{inquiry.team_size && <Badge>Team: {inquiry.team_size}</Badge>}{inquiry.status && <Badge tone={statusTone(inquiry.status)}>{inquiry.status}</Badge>}{inquiry.email_status && <Badge>Email: {inquiry.email_status}</Badge>}</div>
              <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
                <a href={`mailto:${inquiry.email}`} className="inline-flex items-center gap-1.5 hover:text-foreground"><Mail className="size-3.5" />{inquiry.email}</a>
                {inquiry.phone && <a href={`tel:${inquiry.phone}`} className="inline-flex items-center gap-1.5 hover:text-foreground"><Phone className="size-3.5" />{inquiry.phone}</a>}
                <span>{fmtDate(inquiry.created_at, true)}</span>
              </p>
              {inquiry.message && <p className="mt-2 whitespace-pre-line rounded-xl bg-muted/60 px-3 py-2 text-sm">{inquiry.message}</p>}
              {inquiry.email_error && <p className="mt-2 text-xs text-destructive">Notification email failed: {inquiry.email_error}</p>}
              {canDelete && <div className="mt-3"><Button size="sm" variant="destructive" onClick={() => setDeleteTarget({ kind: 'inquiry', id: inquiry.id, label: `${inquiry.name} (${inquiry.email})` })}>Delete</Button></div>}
            </li>
          ))}
        </ul>
      )}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4" role="presentation" onClick={() => setDeleteTarget(null)}>
          <div role="dialog" aria-modal="true" aria-labelledby="delete-submission-title" className="w-full max-w-md rounded-2xl border border-border bg-card p-5 shadow-lg" onClick={(event) => event.stopPropagation()}>
            <h2 id="delete-submission-title" className="font-semibold text-destructive">Delete submission</h2>
            <p className="mt-2 text-sm text-muted-foreground">Permanently delete the {deleteTarget.kind === 'inquiry' ? 'sales inquiry' : 'site form submission'} from <strong className="text-foreground">{deleteTarget.label}</strong>? This cannot be undone. The deletion is recorded in the audit log.</p>
            <div className="mt-5 flex justify-end gap-2">
              <Button size="sm" variant="outline" disabled={busy} onClick={() => setDeleteTarget(null)}>Cancel</Button>
              <Button size="sm" variant="destructive" disabled={busy} onClick={() => void deleteSubmission()}>{busy ? 'Deleting…' : 'Delete submission'}</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
