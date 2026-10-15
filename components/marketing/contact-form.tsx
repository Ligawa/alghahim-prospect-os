'use client'

import { useState, type FormEvent } from 'react'
import { CheckCircle2, Loader2 } from 'lucide-react'

type PlanOption = { value: string; label: string }

const TEAM_SIZES = ['Just me', '2–5', '6–20', '21–50', '50+']

const inputClass = 'h-10 w-full rounded-md border border-input bg-card px-3 text-sm text-foreground outline-none transition-shadow placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring'

export type ContactPrefill = { name?: string; email?: string; company?: string; phone?: string; message?: string }

export function ContactForm({ planOptions, defaultPlan, prefill = {} }: { planOptions: PlanOption[]; defaultPlan: string; prefill?: ContactPrefill }) {
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle')
  const [error, setError] = useState('')

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    setStatus('sending')
    setError('')
    try {
      const response = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(Object.fromEntries(new FormData(form))),
      })
      const body = (await response.json().catch(() => ({}))) as { error?: string }
      if (!response.ok) throw new Error(body.error ?? 'We could not send your message. Please try again.')
      form.reset()
      setStatus('sent')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'We could not send your message. Please try again.')
      setStatus('error')
    }
  }

  if (status === 'sent') {
    return (
      <div role="status" className="flex flex-col items-start gap-3 rounded-2xl border border-border bg-card p-8">
        <CheckCircle2 aria-hidden="true" className="size-8 text-primary" />
        <h2 className="text-xl font-semibold">Thanks, we&apos;ve got your message</h2>
        <p className="text-sm leading-relaxed text-muted-foreground">Our sales team will reply from info@alghahim.co.ke within one business day.</p>
        <button type="button" onClick={() => setStatus('idle')} className="mt-2 text-sm font-medium text-primary hover:underline">
          Send another message
        </button>
      </div>
    )
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-5 rounded-2xl border border-border bg-card p-6 sm:p-8" noValidate={false}>
      <div className="grid gap-5 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Full name
          <input name="name" defaultValue={prefill.name} required maxLength={120} autoComplete="name" className={inputClass} />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Work email
          <input name="email" type="email" defaultValue={prefill.email} required maxLength={200} autoComplete="email" className={inputClass} />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Company
          <input name="company" defaultValue={prefill.company} required maxLength={160} autoComplete="organization" className={inputClass} />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Phone <span className="font-normal text-muted-foreground">(optional)</span>
          <input name="phone" type="tel" defaultValue={prefill.phone} maxLength={40} autoComplete="tel" placeholder="+254 7XX XXX XXX" className={inputClass} />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Team size
          <select name="teamSize" defaultValue="" className={inputClass}>
            <option value="" disabled>Select team size</option>
            {TEAM_SIZES.map((size) => <option key={size} value={size}>{size}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Plan of interest
          <select name="plan" defaultValue={defaultPlan} className={inputClass}>
            {planOptions.map((plan) => <option key={plan.value} value={plan.value}>{plan.label}</option>)}
          </select>
        </label>
      </div>
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        How can we help?
        <textarea name="message" defaultValue={prefill.message} required minLength={10} maxLength={4000} rows={5} placeholder="Tell us who you sell to and what you want to achieve." className={`${inputClass} h-auto py-2`} />
      </label>
      <div className="hidden" aria-hidden="true">
        <label>
          Leave this field empty
          <input name="website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>
      {status === 'error' && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <button type="submit" disabled={status === 'sending'} className="inline-flex h-11 items-center justify-center gap-2 rounded-md bg-primary px-5 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-60">
        {status === 'sending' && <Loader2 aria-hidden="true" className="size-4 animate-spin" />}
        {status === 'sending' ? 'Sending…' : 'Contact sales'}
      </button>
      <p className="text-xs text-muted-foreground">We only use these details to reply to your enquiry.</p>
    </form>
  )
}
