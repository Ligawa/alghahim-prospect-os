'use client'

import { type FormEvent, use, useEffect, useState } from 'react'
import { CheckCircle2, LifeBuoy, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { TICKET_CATEGORIES, TICKET_CONSENT_TEXT } from '@/lib/tickets'

/**
 * Public support page (share link): customers create a ticket for the
 * workspace without signing in. Branded, mandatory consent, honeypot.
 */
const inputClass = 'h-11 w-full rounded-xl border border-input bg-background px-3 text-sm text-foreground'

export default function PublicSupportPage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = use(params)
  const [workspaceName, setWorkspaceName] = useState<string | null>(null)
  const [loadError, setLoadError] = useState('')
  const [form, setForm] = useState({ name: '', email: '', subject: '', category: 'General', message: '' })
  const [consent, setConsent] = useState(false)
  const [honeypot, setHoneypot] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const [ticketNumber, setTicketNumber] = useState('')

  useEffect(() => {
    fetch(`/api/tickets/public?workspaceId=${encodeURIComponent(workspaceId)}`, { cache: 'no-store' })
      .then(async (response) => {
        const body = await response.json().catch(() => ({}))
        if (!response.ok) throw new Error(body.error ?? 'This support page is not available.')
        setWorkspaceName(body.workspaceName ?? null)
      })
      .catch((reason) => setLoadError(reason instanceof Error ? reason.message : 'This support page is not available.'))
  }, [workspaceId])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/api/tickets/public', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId, source: 'share_link', ...form, consent, website: honeypot }),
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body.error ?? 'Your ticket could not be created. Please try again.')
      setDone(body.message ?? 'Thank you. Your ticket has been received.')
      if (typeof body.ticketNumber === 'string') setTicketNumber(body.ticketNumber)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Your ticket could not be created. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-xl flex-col justify-center px-4 py-10">
      <header className="rounded-3xl bg-gradient-to-r from-rose-700 via-orange-600 to-amber-500 p-6 text-white shadow-lg shadow-orange-900/10 sm:p-8">
        <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-orange-100">
          <LifeBuoy className="size-4" /> Support
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">
          {workspaceName ? `Contact ${workspaceName}` : 'Contact support'}
        </h1>
        <p className="mt-2 text-sm text-orange-50">
          Create a support ticket and we will reply to your email address.
        </p>
      </header>

      {loadError
        ? <p role="alert" className="mt-5 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">{loadError}</p>
        : done
          ? (
            <section className="mt-5 rounded-2xl border border-border bg-card p-8 text-center">
              <CheckCircle2 className="mx-auto size-10 text-emerald-600" />
              {ticketNumber && (
                <div className="mx-auto mt-4 max-w-xs rounded-2xl border border-dashed border-orange-500 bg-orange-50 px-4 py-3 dark:bg-orange-950">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-orange-800 dark:text-orange-200">Ticket number</p>
                  <p className="text-2xl font-extrabold tracking-wide text-orange-700 dark:text-orange-300">{ticketNumber}</p>
                </div>
              )}
              <p className="mt-3 font-medium">{done}</p>
            </section>
          )
          : (
            <form onSubmit={submit} className="mt-5 grid gap-3 rounded-2xl border border-border bg-card p-5 sm:grid-cols-2">
              {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive sm:col-span-2">{error}</p>}
              <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">Your name
                <input required maxLength={120} className={inputClass} value={form.name}
                  onChange={(e) => setForm((c) => ({ ...c, name: e.target.value }))} />
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">Email
                <input required type="email" maxLength={254} className={inputClass} value={form.email}
                  onChange={(e) => setForm((c) => ({ ...c, email: e.target.value }))} />
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground sm:col-span-2">Subject
                <input required minLength={3} maxLength={200} className={inputClass} value={form.subject}
                  placeholder="Briefly describe the issue"
                  onChange={(e) => setForm((c) => ({ ...c, subject: e.target.value }))} />
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground sm:col-span-2">Category
                <select className={inputClass} value={form.category}
                  onChange={(e) => setForm((c) => ({ ...c, category: e.target.value }))}>
                  {TICKET_CATEGORIES.map((category) => <option key={category} value={category}>{category}</option>)}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground sm:col-span-2">How can we help?
                <textarea required minLength={5} maxLength={5000} rows={5}
                  className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm text-foreground"
                  value={form.message} onChange={(e) => setForm((c) => ({ ...c, message: e.target.value }))} />
              </label>
              {/* Honeypot: hidden from humans, bots fill it. */}
              <input aria-hidden="true" tabIndex={-1} autoComplete="off" className="hidden" value={honeypot}
                onChange={(e) => setHoneypot(e.target.value)} placeholder="Website" />
              <label className="flex items-start gap-2 text-sm sm:col-span-2">
                <input required type="checkbox" className="mt-1" checked={consent}
                  onChange={(e) => setConsent(e.target.checked)} />
                <span>{TICKET_CONSENT_TEXT}</span>
              </label>
              <div className="sm:col-span-2">
                <Button type="submit" disabled={busy || !consent} className="w-full">
                  {busy ? <><Loader2 className="animate-spin" />Sending…</> : 'Create ticket'}
                </Button>
              </div>
            </form>
          )}
      <p className="mt-4 text-center text-xs text-muted-foreground">Powered by Prospect OS</p>
    </main>
  )
}
