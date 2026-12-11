'use client'
import { FormEvent, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setMessage('')
    const { error } = await createClient().auth.resetPasswordForEmail(email.trim(), { redirectTo: `${window.location.origin}/login` })
    setMessage(error ? error.message : 'If that email has an account, a password reset link is on its way.')
    setBusy(false)
  }
  return <main className="flex min-h-screen items-center justify-center bg-background px-6"><form onSubmit={submit} className="w-full max-w-md rounded-3xl border border-border bg-card p-8">
    <h1 className="text-2xl font-semibold">Forgot your password?</h1>
    <p className="mt-2 text-sm text-muted-foreground">Enter your account email and we will send a reset link.</p>
    <label className="mt-6 flex flex-col gap-1 text-sm">Email<input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="h-11 rounded-xl border border-border bg-background px-3" /></label>
    {message && <p role="status" className="mt-4 text-sm text-muted-foreground">{message}</p>}
    <button disabled={busy} className="mt-6 h-11 w-full rounded-xl bg-primary font-medium text-primary-foreground disabled:opacity-50">{busy ? 'Sending…' : 'Send reset link'}</button>
    <p className="mt-4 text-center text-sm"><Link href="/login" className="text-primary underline">Back to sign in</Link></p>
  </form></main>
}
