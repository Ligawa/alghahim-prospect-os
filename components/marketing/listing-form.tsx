'use client'

import { FormEvent, useState } from 'react'
import { CheckCircle2, Loader2 } from 'lucide-react'
import { DIRECTORY_CATEGORIES, DIRECTORY_COUNTRIES } from '@/lib/directory'

const fieldClass = 'h-11 w-full rounded-md border border-input bg-background px-3 text-sm outline-none transition focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/20'
const labelClass = 'text-sm font-medium'

export function ListingForm() {
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle')
  const [error, setError] = useState('')

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    const form = new FormData(event.currentTarget)
    const payload = Object.fromEntries(form.entries())
    setState('sending')
    try {
      const response = await fetch('/api/directory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, consent: form.get('consent') === 'on' }),
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body.error ?? 'We could not submit your listing.')
      setState('sent')
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'We could not submit your listing.')
      setState('idle')
    }
  }

  if (state === 'sent') {
    return (
      <div role="status" className="flex flex-col items-start gap-3 rounded-2xl border border-border bg-card p-8">
        <CheckCircle2 aria-hidden="true" className="size-8 text-primary" />
        <h2 className="text-xl font-semibold">Thanks, your listing was received</h2>
        <p className="leading-relaxed text-muted-foreground">Our team reviews every submission. Once it is approved, your business appears in the public directory and in lead search for sales teams on the platform.</p>
      </div>
    )
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-5 rounded-2xl border border-border bg-card p-6 sm:p-8" noValidate>
      <div className="grid gap-5 sm:grid-cols-2">
        <div className="flex flex-col gap-2 sm:col-span-2">
          <label htmlFor="businessName" className={labelClass}>Business name</label>
          <input id="businessName" name="businessName" required maxLength={120} autoComplete="organization" className={fieldClass} />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="category" className={labelClass}>Category</label>
          <select id="category" name="category" required defaultValue="" className={fieldClass}>
            <option value="" disabled>Choose a category</option>
            {DIRECTORY_CATEGORIES.map((category) => <option key={category} value={category}>{category}</option>)}
          </select>
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="country" className={labelClass}>Country</label>
          <select id="country" name="country" required defaultValue="Kenya" className={fieldClass}>
            {DIRECTORY_COUNTRIES.map((country) => <option key={country} value={country}>{country}</option>)}
          </select>
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="town" className={labelClass}>Town or city</label>
          <input id="town" name="town" required maxLength={80} placeholder="e.g. Nairobi" className={fieldClass} />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="address" className={labelClass}>Street address <span className="font-normal text-muted-foreground">(optional)</span></label>
          <input id="address" name="address" maxLength={200} autoComplete="street-address" className={fieldClass} />
        </div>
        <div className="flex flex-col gap-2 sm:col-span-2">
          <label htmlFor="description" className={labelClass}>What does your business do? <span className="font-normal text-muted-foreground">(optional)</span></label>
          <textarea id="description" name="description" rows={4} maxLength={1000} className="w-full rounded-md border border-input bg-background px-3 py-2.5 text-sm outline-none transition focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/20" />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="contactName" className={labelClass}>Contact person</label>
          <input id="contactName" name="contactName" required maxLength={120} autoComplete="name" className={fieldClass} />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="email" className={labelClass}>Business email</label>
          <input id="email" name="email" type="email" required maxLength={160} autoComplete="email" className={fieldClass} />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="phone" className={labelClass}>Phone <span className="font-normal text-muted-foreground">(optional)</span></label>
          <input id="phone" name="phone" type="tel" maxLength={30} autoComplete="tel" placeholder="+254 7XX XXX XXX" className={fieldClass} />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="website" className={labelClass}>Website <span className="font-normal text-muted-foreground">(optional)</span></label>
          <input id="website" name="website" maxLength={200} autoComplete="url" placeholder="yourbusiness.co.ke" className={fieldClass} />
        </div>
      </div>

      <div aria-hidden="true" className="hidden">
        <label htmlFor="company_website">Leave this empty</label>
        <input id="company_website" name="company_website" tabIndex={-1} autoComplete="off" />
      </div>

      <label className="flex items-start gap-3 text-sm leading-relaxed text-muted-foreground">
        <input type="checkbox" name="consent" required className="mt-1 size-4 accent-primary" />
        <span>I confirm I represent this business and agree that verified sales teams on Alghahim Prospect OS may contact us about relevant products and services.</span>
      </label>

      {error && <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}

      <button type="submit" disabled={state === 'sending'} className="inline-flex h-11 items-center justify-center gap-2 self-start rounded-md bg-primary px-6 text-sm font-medium text-primary-foreground shadow-sm transition-opacity hover:opacity-90 disabled:opacity-60">
        {state === 'sending' && <Loader2 aria-hidden="true" className="size-4 animate-spin" />}
        {state === 'sending' ? 'Submitting...' : 'Submit listing'}
      </button>
    </form>
  )
}
