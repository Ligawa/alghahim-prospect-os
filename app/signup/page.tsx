'use client'

import { FormEvent, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'

export default function SignupPage() {
  const router = useRouter()
  const [form, setForm] = useState({ name: '', company: '', email: '', phone: '', password: '' })
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(''); setSuccess('')
    const supabase = createClient()
    const { error: signupError } = await supabase.auth.signUp({ email: form.email.trim().toLowerCase(), password: form.password, options: { data: { full_name: form.name.trim(), company_name: form.company.trim(), phone: form.phone.trim(), approval_status: 'pending' } } })
    if (signupError) setError(signupError.message)
    else { setSuccess('Your application has been submitted. We will notify you once an administrator approves your account.'); setTimeout(() => router.replace('/pending-approval'), 900) }
    setBusy(false)
  }
  return <main className="flex min-h-screen items-center justify-center bg-background px-6 py-10"><form onSubmit={submit} className="w-full max-w-lg rounded-3xl border border-border bg-card p-8 shadow-sm"><p className="font-mono text-xs uppercase tracking-[0.2em] text-primary">Alghahim Prospect OS</p><h1 className="mt-3 text-3xl font-semibold">Request access</h1><p className="mt-2 text-sm text-muted-foreground">Tell us about yourself and your business. An administrator reviews every new account before access is enabled.</p><div className="mt-8 grid gap-4 sm:grid-cols-2"><label className="text-sm font-medium">Full name<input required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} className="mt-2 h-11 w-full rounded-xl border border-border bg-background px-3" /></label><label className="text-sm font-medium">Company<input required value={form.company} onChange={e => setForm({ ...form, company: e.target.value })} className="mt-2 h-11 w-full rounded-xl border border-border bg-background px-3" /></label><label className="text-sm font-medium">Work email<input required type="email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} className="mt-2 h-11 w-full rounded-xl border border-border bg-background px-3" /></label><label className="text-sm font-medium">Phone number<input required type="tel" value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} className="mt-2 h-11 w-full rounded-xl border border-border bg-background px-3" /></label><label className="text-sm font-medium sm:col-span-2">Password<input required minLength={8} type="password" value={form.password} onChange={e => setForm({ ...form, password: e.target.value })} className="mt-2 h-11 w-full rounded-xl border border-border bg-background px-3" /></label></div>{error && <p role="alert" className="mt-4 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}{success && <p role="status" className="mt-4 rounded-xl border border-primary/30 bg-primary/10 px-3 py-2 text-sm text-primary">{success}</p>}<Button disabled={busy} className="mt-6 h-11 w-full">{busy ? 'Submitting…' : 'Submit application'}</Button><p className="mt-5 text-center text-sm text-muted-foreground">Already approved? <Link href="/login" className="font-medium text-primary hover:underline">Sign in</Link></p></form></main>
}
