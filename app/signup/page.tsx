'use client'

import { FormEvent, useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import Link from 'next/link'
import { PLANS, BILLING_CURRENCY } from '@/lib/paystack'

export default function SignupPage() {
  const [form, setForm] = useState({ name: '', company: '', email: '', phone: '', password: '', plan: 'growth', promoCode: '', website: '' })
  const [startedAt] = useState(() => Date.now())
  const [notice, setNotice] = useState('')
  useEffect(() => { const params = new URLSearchParams(window.location.search); const plan = params.get('plan'); const promo = params.get('promo'); setForm((current) => ({ ...current, ...(plan && plan in PLANS ? { plan } : {}), ...(promo ? { promoCode: promo.toUpperCase() } : {}) })) }, [])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError('')
    const response = await fetch('/api/signup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...form, formStartedAt: startedAt, turnstileToken: (window as any).turnstileToken ?? '' }) })
    const body = await response.json().catch(() => ({}))
    if (!response.ok) setError(body.error ?? 'Could not create your account.')
    else if (body.verificationRequired) {
      setNotice('Account created. Check your email and click the verification link, then sign in to continue guided setup and start your free pilot.')
      setBusy(false); return
    } else {
      const supabase = createClient()
      const { error: signInError } = await supabase.auth.signInWithPassword({ email: form.email.trim(), password: form.password })
      const { data: sessionData } = signInError ? { data: { session: null } } : await supabase.auth.getSession()
      if (signInError || !sessionData.session) { setError('Your account was created. Sign in to continue to guided setup.'); setBusy(false); window.setTimeout(() => window.location.assign('/login?next=%2F%3Fview%3DOnboarding'), 1200); return }
      window.location.assign(body.redirect ?? '/?view=Onboarding')
      return
    }
    setBusy(false)
  }
  return <main className="flex min-h-screen items-center justify-center bg-background px-6 py-10"><form onSubmit={submit} className="w-full max-w-2xl rounded-3xl border border-border bg-card p-8 shadow-sm"><p className="font-mono text-xs uppercase tracking-[0.2em] text-primary">Alghahim Prospect OS</p><h1 className="mt-3 text-3xl font-semibold">Create your account</h1><p className="mt-2 text-sm text-muted-foreground">Choose a plan and create your account. You will land in a guided setup that walks you to your first prospects — start the free pilot or pay by M-Pesa from there.</p><div className="mt-8 grid gap-4 sm:grid-cols-2"><label className="text-sm font-medium">Full name<input required autoComplete="name" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} className="mt-2 h-11 w-full rounded-xl border border-border bg-background px-3" /></label><label className="text-sm font-medium">Company<input required autoComplete="organization" value={form.company} onChange={e => setForm({ ...form, company: e.target.value })} className="mt-2 h-11 w-full rounded-xl border border-border bg-background px-3" /></label><label className="text-sm font-medium">Work email<input required type="email" autoComplete="email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} className="mt-2 h-11 w-full rounded-xl border border-border bg-background px-3" /></label><label className="text-sm font-medium">Phone number<input required type="tel" autoComplete="tel" value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} className="mt-2 h-11 w-full rounded-xl border border-border bg-background px-3" /></label><label className="text-sm font-medium sm:col-span-2">Password<input required minLength={12} type="password" autoComplete="new-password" value={form.password} onChange={e => setForm({ ...form, password: e.target.value })} className="mt-2 h-11 w-full rounded-xl border border-border bg-background px-3" /></label></div><fieldset className="mt-6"><legend className="text-sm font-medium">Choose your monthly plan</legend><div className="mt-3 grid gap-3 sm:grid-cols-3">{Object.values(PLANS).map(plan => <label key={plan.key} className={`cursor-pointer rounded-xl border p-4 ${form.plan === plan.key ? 'border-primary bg-primary/5' : 'border-border'}`}><input className="sr-only" type="radio" name="plan" value={plan.key} checked={form.plan === plan.key} onChange={e => setForm({ ...form, plan: e.target.value })} /><span className="font-semibold">{plan.name}</span><span className="mt-1 block text-sm text-muted-foreground">{new Intl.NumberFormat('en-KE', { style: 'currency', currency: BILLING_CURRENCY, maximumFractionDigits: 0 }).format(Math.round(plan.monthlyPrice * 0.8))} / seat / 30 days <span className="line-through">{new Intl.NumberFormat('en-KE', { style: 'currency', currency: BILLING_CURRENCY, maximumFractionDigits: 0 }).format(plan.monthlyPrice)}</span><span className="mt-1 block text-xs font-medium text-primary">Founding: 20% off first 3 months</span></span></label>)}</div></fieldset><label className="mt-6 block text-sm font-medium">Promo code (optional)<input value={form.promoCode} onChange={e => setForm({ ...form, promoCode: e.target.value.toUpperCase() })} placeholder="e.g. PROSPECT-ABC123" autoComplete="off" className="mt-2 h-11 w-full rounded-xl border border-border bg-background px-3 uppercase" /></label><input aria-hidden="true" tabIndex={-1} autoComplete="off" value={form.website} onChange={e => setForm({ ...form, website: e.target.value })} className="hidden" />{notice && <p role="status" className="mt-4 rounded-xl border border-primary/30 bg-primary/10 px-3 py-2 text-sm">{notice}</p>}{error && <p role="alert" className="mt-4 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}<button disabled={busy} className="mt-6 h-11 w-full rounded-xl bg-primary px-4 font-medium text-primary-foreground disabled:opacity-50">{busy ? 'Creating your account…' : 'Create account & start setup'}</button><p className="mt-5 text-center text-sm text-muted-foreground">By creating an account you agree to our <Link href="/terms" className="text-primary underline">Terms &amp; Conditions</Link> and <Link href="/privacy" className="text-primary underline">Privacy Policy</Link>.</p><p className="mt-3 text-center text-sm text-muted-foreground">Already have an account? <Link href="/login" className="text-primary underline">Sign in</Link></p></form></main>
}
