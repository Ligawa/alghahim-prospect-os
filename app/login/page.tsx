'use client'

import { FormEvent, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'

export default function LoginPage() {
  const router = useRouter()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setSuccess('')
    try {
      const supabase = createClient()
      const { error: signInError } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
      if (signInError) {
        setError(signInError.message || 'Unable to sign in. Check your email and password.')
        return
      }
      setSuccess('Login successful. Opening your workspace…')
      window.setTimeout(() => router.replace('/'), 700)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to sign in. Please try again.')
    } finally {
      setBusy(false)
    }
  }
  return <main className="flex min-h-screen items-center justify-center bg-background px-6"><form onSubmit={submit} className="w-full max-w-md rounded-3xl border border-border bg-card p-8 shadow-sm"><p className="font-mono text-xs uppercase tracking-[0.2em] text-primary">Alghahim Prospect OS</p><h1 className="mt-3 text-3xl font-semibold">Welcome back</h1><p className="mt-2 text-sm text-muted-foreground">Sign in to your marketing workspace.</p><div className="mt-8 flex flex-col gap-4"><label className="text-sm font-medium">Email<input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="mt-2 h-11 w-full rounded-xl border border-border bg-background px-3 outline-none focus:ring-2 focus:ring-ring" /></label><label className="text-sm font-medium">Password<input required type="password" value={password} onChange={(e) => setPassword(e.target.value)} className="mt-2 h-11 w-full rounded-xl border border-border bg-background px-3 outline-none focus:ring-2 focus:ring-ring" /></label>{error && <p role="alert" aria-live="assertive" className="rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}{success && <p role="status" aria-live="polite" className="rounded-xl border border-primary/30 bg-primary/10 px-3 py-2 text-sm text-primary">{success}</p>}<Button type="submit" disabled={busy} className="h-11">{busy ? 'Signing in…' : 'Sign in'}</Button></div><p className="mt-4 text-center text-sm"><a href="/forgot-password" className="text-primary underline">Forgot your password?</a></p></form></main>
}
