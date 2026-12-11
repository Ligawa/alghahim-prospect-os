'use client'

import { FormEvent, useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import Link from 'next/link'
import { PLANS, BILLING_CURRENCY } from '@/lib/paystack'

export default function SignupPage() {
  const [form, setForm] = useState({ name: '', company: '', email: '', phone: '', password: '', plan: 'growth' })
  useEffect(() => { const plan = new URLSearchParams(window.location.search).get('plan'); if (plan && plan in PLANS) setForm((current) => ({ ...current, plan })) }, [])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError('')
    const response = await fetch('/api/signup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) })
    const body = await response.json().catch(() => ({}))
    if (!response.ok) setError(body.error ?? 'Could not create your account.')
    else {
      const { error: signInError } = await createClient().auth.signInWithPassword({ email: form.email.trim(), password: form.password })
      window.location.assign(signInError ? '/login' : (body.redirect ?? '/?view=Onboarding'))
      return
    }
    setBusy(false)
  }
  return <main className="flex min-h-screen items-center justify-center bg-background px-6 py-10"><form onSubmit={submit} className="w-full max-w-2xl rounded-3xl border border-border bg-card p-8 shadow-sm"><p className="font-mono text-xs uppercase tracking-[0.2em] text-primary">Alghahim Prospect OS</p><h1 className="mt-3 text-3xl font-semibold">Create your account</h1><p className="mt-2 text-sm text-muted-foreground">Choose a plan and create your account. You will land in a guided setup that walks you to your first prospects — start the free pilot or pay by M-Pesa from there.</p><div className="mt-8 grid gap-4 sm:grid-cols-2"><label className="text-sm font-medium">Full name<input required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} className="mt-2 h-11 w-full rounded-xl border border-border bg-background px-3" /></label><label className="text-sm font-medium">Company<input required value={form.company} onChange={e => setForm({ ...form, company: e.target.value })} className="mt-2 h-11 w-full rounded-xl border border-border bg-background px-3" /></label><label className="text-sm font-medium">Work email<input required type="email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} className="mt-2 h-11 w-full rounded-xl border border-border bg-background px-3" /></label><label className="text-sm font-medium">Phone number<input required type="tel" value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} className="mt-2 h-11 w-full rounded-xl border border-border bg-background px-3" /></label><label className="text-sm font-medium sm:col-span-2">Password<input required minLength={8} type="password" value={form.password} onChange={e => setForm({ ...form, password: e.target.value })} className="mt-2 h-11 w-full rounded-xl border border-border bg-background px-3" /></label></div><fieldset className="mt-6"><legend className="text-sm font-medium">Choose your monthly plan</legend><div className="mt-3 grid gap-3 sm:grid-cols-3">{Object.values(PLANS).map(plan => <label key={plan.key} className={`cursor-pointer rounded-xl border p-4 ${form.plan === plan.key ? 'border-primary bg-primary/5' : 'border-border'}`}><input className="sr-only" type="radio" name="plan" value={plan.key} checked={form.plan === plan.key} onChange={e => setForm({ ...form, plan: e.target.value })} /><span className="font-semibold">{plan.name}</span><span className="mt-1 block text-sm text-muted-foreground">{new Intl.NumberFormat('en-KE', { style: 'currency', currency: BILLING_CURRENCY, maximumFractionDigits: 0 }).format(plan.monthlyPrice)} / 30 days</span></label>)}</div></fieldset>{error && <p role="alert" className="mt-4 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}<button disabled={busy} className="mt-6 h-11 w-full rounded-xl bg-primary px-4 font-medium text-primary-foreground disabled:opacity-50">{busy ? 'Creating your account…' : 'Create account & start setup'}</button><p className="mt-5 text-center text-sm text-muted-foreground">By creating an account you agree to our <Link href="/terms" className="text-primary underline">Terms &amp; Conditions</Link> and <Link href="/privacy" className="text-primary underline">Privacy Policy</Link>.</p><p className="mt-3 text-center text-sm text-muted-foreground">Already have an account? <Link href="/login" className="text-primary underline">Sign in</Link></p></form></main>
}
