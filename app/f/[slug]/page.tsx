'use client'

import { use, useEffect, useState } from 'react'
import { CheckCircle2, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'

/**
 * The one hosted landing-page template (§3.3): workspace name, a
 * headline, a short description and the form. Fixed layout — no
 * drag-and-drop editor and no second template in Phase 3. A form that
 * is switched off (§9 Q11 default) shows "not available".
 */

type Field = { key: string; label: string; type: string; required: boolean; options?: string[] }
type PageData = {
  workspaceName: string
  name: string
  headline: string | null
  description: string | null
  fields: Field[]
  thankYouText: string
  consentText: string
}

const inputClass = 'h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground'

export default function PublicFormPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params)
  const [page, setPage] = useState<PageData | null>(null)
  const [loadError, setLoadError] = useState('')
  const [values, setValues] = useState<Record<string, string>>({})
  const [consent, setConsent] = useState(false)
  const [honeypot, setHoneypot] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')

  useEffect(() => {
    fetch(`/api/forms/${slug}`, { cache: 'no-store' })
      .then(async (response) => {
        const body = await response.json().catch(() => null)
        if (!response.ok) throw new Error(body?.error ?? 'This form is not available.')
        setPage(body)
      })
      .catch((reason) => setLoadError(reason instanceof Error ? reason.message : 'This form is not available.'))
  }, [slug])

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const response = await fetch(`/api/forms/${slug}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          values,
          consent,
          company_website: honeypot,
          sourceUrl: window.location.href,
        }),
      })
      const body = await response.json().catch(() => null)
      if (!response.ok) {
        setError(body?.error ?? 'Your enquiry could not be sent. Please try again.')
        return
      }
      setDone(body.thankYouText ?? 'Thank you. We will be in touch.')
    } finally {
      setBusy(false)
    }
  }

  if (loadError) {
    return (
      <main className="mx-auto flex min-h-screen max-w-xl items-center px-4">
        <section className="w-full rounded-2xl border bg-card p-8 text-center shadow-sm">
          <h1 className="text-xl font-semibold">Form not available</h1>
          <p className="mt-2 text-sm text-muted-foreground">{loadError}</p>
        </section>
      </main>
    )
  }
  if (!page) {
    return <main className="flex min-h-screen items-center justify-center"><Loader2 className="size-6 animate-spin" /></main>
  }
  if (done) {
    return (
      <main className="mx-auto flex min-h-screen max-w-xl items-center px-4">
        <section className="w-full rounded-2xl border bg-card p-8 text-center shadow-sm">
          <CheckCircle2 className="mx-auto size-10 text-primary" />
          <h1 className="mt-4 text-xl font-semibold">{done}</h1>
          <p className="mt-2 text-sm text-muted-foreground">{page.workspaceName}</p>
        </section>
      </main>
    )
  }

  return (
    <main className="mx-auto max-w-2xl px-4 py-10">
      <p className="text-sm font-semibold uppercase tracking-[0.14em] text-muted-foreground">{page.workspaceName}</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight">{page.headline || page.name}</h1>
      {page.description && <p className="mt-3 text-muted-foreground">{page.description}</p>}
      <section className="mt-8 rounded-2xl border bg-card p-6 shadow-sm sm:p-8">
        <form onSubmit={submit} className="grid gap-4">
          {page.fields.map((field) => (
            <label key={field.key} className="grid gap-1.5 text-sm font-medium">
              {field.label}{field.required ? ' *' : ''}
              {field.type === 'long_text' ? (
                <textarea
                  required={field.required}
                  className="min-h-24 rounded-lg border border-input bg-background px-3 py-2 text-sm"
                  value={values[field.key] ?? ''}
                  onChange={(event) => setValues({ ...values, [field.key]: event.target.value })}
                />
              ) : field.type === 'single_select' ? (
                <select
                  required={field.required}
                  className={inputClass}
                  value={values[field.key] ?? ''}
                  onChange={(event) => setValues({ ...values, [field.key]: event.target.value })}
                >
                  <option value="">Choose…</option>
                  {(field.options ?? []).map((option) => <option key={option} value={option}>{option}</option>)}
                </select>
              ) : (
                <input
                  required={field.required}
                  type={field.type === 'email' ? 'email' : field.type === 'phone' ? 'tel' : 'text'}
                  className={inputClass}
                  value={values[field.key] ?? ''}
                  onChange={(event) => setValues({ ...values, [field.key]: event.target.value })}
                />
              )}
            </label>
          ))}
          {/* Honeypot: hidden from people, filled by bots. */}
          <label className="hidden" aria-hidden="true">
            Company website
            <input tabIndex={-1} autoComplete="off" value={honeypot} onChange={(event) => setHoneypot(event.target.value)} />
          </label>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              required
              className="mt-0.5"
              checked={consent}
              onChange={(event) => setConsent(event.target.checked)}
            />
            <span>{page.consentText}</span>
          </label>
          {error && <p className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
          <Button type="submit" disabled={busy}>
            {busy && <Loader2 className="animate-spin" />}
            Send enquiry
          </Button>
        </form>
      </section>
    </main>
  )
}
