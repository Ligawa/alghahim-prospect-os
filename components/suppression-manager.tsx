'use client'

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Ban, Loader2, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'

type Suppression = {
  id: string
  email: string | null
  phone: string | null
  domain: string | null
  leadId: string | null
  reason: string | null
  createdAt: string | null
}

/**
 * Do-not-contact list management. Entries block sequence enrolment
 * and sending across every workspace; this workspace only sees and
 * removes entries it created.
 */
export function SuppressionManager({ workspaceId }: { workspaceId: string | null }) {
  const [rows, setRows] = useState<Suppression[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [confirmingId, setConfirmingId] = useState<string | null>(null)
  const [removingId, setRemovingId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [form, setForm] = useState({ email: '', phone: '', domain: '', reason: '' })

  const load = useCallback(async () => {
    if (!workspaceId) { setLoading(false); return }
    setLoading(true)
    try {
      const response = await fetch(
        `/api/outreach/suppressions?workspaceId=${encodeURIComponent(workspaceId)}`,
        { cache: 'no-store' },
      )
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body.error ?? 'The do-not-contact list could not be loaded.')
      setRows(body.suppressions ?? [])
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The do-not-contact list could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [workspaceId])

  useEffect(() => { void load() }, [load])

  async function add(event: FormEvent) {
    event.preventDefault()
    if (!workspaceId) return
    setBusy(true); setError(''); setNotice('')
    try {
      const response = await fetch('/api/outreach/suppressions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId, ...form }),
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body.error ?? 'The entry could not be added.')
      setForm({ email: '', phone: '', domain: '', reason: '' })
      setNotice('Added to the do-not-contact list. Outreach to it is now blocked everywhere.')
      await load()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The entry could not be added.')
    } finally {
      setBusy(false)
    }
  }

  async function remove(row: Suppression) {
    if (!workspaceId) return
    const label = row.email || row.domain || row.phone || 'this entry'
    setRemovingId(row.id); setError(''); setNotice('')
    try {
      const response = await fetch(
        `/api/outreach/suppressions?workspaceId=${encodeURIComponent(workspaceId)}&id=${encodeURIComponent(row.id)}`,
        { method: 'DELETE' },
      )
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body.error ?? 'The entry could not be removed.')
      setRows((current) => current.filter((candidate) => candidate.id !== row.id))
      setConfirmingId(null)
      setNotice(`Removed ${label} from the do-not-contact list. Outreach to it is allowed again.`)
      await load()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The entry could not be removed.')
    } finally {
      setRemovingId(null)
    }
  }

  const field = (
    label: string,
    key: keyof typeof form,
    placeholder: string,
    type = 'text',
  ) => (
    <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
      {label}
      <input
        type={type}
        className="h-10 rounded-lg border border-border bg-background px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring"
        value={form[key]}
        onChange={(event) => setForm((current) => ({ ...current, [key]: event.target.value }))}
        placeholder={placeholder}
      />
    </label>
  )

  return (
    <section aria-label="Do-not-contact list" className="rounded-2xl border border-border bg-card p-5">
      <p className="flex items-center gap-2 text-sm font-semibold">
        <Ban className="size-4 text-primary" /> Do-not-contact list
      </p>
      <p className="mt-1 text-sm text-muted-foreground">
        Anyone listed here is blocked from sequence enrolment and sending in every workspace.
        You only see and remove entries this workspace added; opt-outs recorded elsewhere stay in force.
      </p>

      {error && <p role="alert" className="mt-3 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">{error}</p>}
      {notice && <p role="status" className="mt-3 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-sm text-primary">{notice}</p>}

      <form onSubmit={add} className="mt-4 grid gap-3 md:grid-cols-2">
        {field('Email', 'email', 'e.g. info@example.co.ke', 'email')}
        {field('Domain', 'domain', 'e.g. example.co.ke')}
        {field('Phone', 'phone', 'e.g. +254 712 345 678', 'tel')}
        {field('Reason', 'reason', 'e.g. Asked not to be contacted')}
        <div className="md:col-span-2">
          <Button type="submit" size="sm" disabled={busy || !workspaceId}>
            {busy ? <Loader2 className="animate-spin" data-icon="inline-start" /> : <Plus data-icon="inline-start" />}
            Add to do-not-contact list
          </Button>
        </div>
      </form>

      <div className="mt-5">
        {loading ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Loading entries…</p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">No entries added by this workspace yet.</p>
        ) : (
          <ul className="divide-y divide-border">
            {rows.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{row.email || row.domain || row.phone || 'Suppressed prospect'}</p>
                  <p className="text-xs text-muted-foreground">
                    {[row.email && row.domain ? row.domain : null, row.phone, row.reason]
                      .filter(Boolean).join(' · ')}
                    {row.createdAt ? ` · added ${new Date(row.createdAt).toLocaleDateString()}` : ''}
                  </p>
                </div>
                {confirmingId === row.id ? (
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-xs text-muted-foreground">Allow outreach again?</span>
                    <Button type="button" variant="destructive" size="sm" disabled={removingId === row.id} onClick={() => void remove(row)}>
                      {removingId === row.id ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
                      Confirm removal
                    </Button>
                    <Button type="button" variant="outline" size="sm" disabled={removingId === row.id} onClick={() => setConfirmingId(null)}>
                      Cancel
                    </Button>
                  </span>
                ) : (
                  <Button type="button" variant="outline" size="sm" disabled={busy || removingId !== null} onClick={() => { setError(''); setNotice(''); setConfirmingId(row.id) }}>
                    <Trash2 className="size-3.5" /> Remove
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}
