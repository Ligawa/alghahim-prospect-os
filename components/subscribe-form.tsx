'use client'

import { FormEvent, useState } from 'react'
import { Button } from '@/components/ui/button'

export function SubscribeForm({ token, needsPassword, email }: { token: string; needsPassword: boolean; email: string }) {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [passwordSaved, setPasswordSaved] = useState(!needsPassword)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setError('')
    if (!passwordSaved) {
      if (password.length < 12) return setError('Choose a password with at least 12 characters.')
      if (password !== confirm) return setError('The two passwords do not match.')
    }
    setBusy(true)
    try {
      const response = await fetch(`/api/subscribe/${encodeURIComponent(token)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(passwordSaved ? {} : { password }) })
      const body = await response.json().catch(() => ({}))
      if (body.passwordSet) setPasswordSaved(true)
      if (!response.ok || !body.url) throw new Error(body.error ?? 'Unable to continue. Please try again.')
      window.location.assign(body.url)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to continue. Please try again.')
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div className="rounded-xl border border-border bg-muted/40 px-3 py-2 text-sm">
        <span className="text-muted-foreground">Sign-in email: </span>
        <span className="font-medium">{email}</span>
      </div>
      {passwordSaved ? (
        <p className="rounded-xl border border-primary/30 bg-primary/10 px-3 py-2 text-sm text-primary" role="status">Your password is saved. Continue to payment to activate your workspace.</p>
      ) : (
        <>
          <label className="text-sm font-medium">Create password
            <input required type="password" autoComplete="new-password" minLength={12} value={password} onChange={(event) => setPassword(event.target.value)} className="mt-2 h-11 w-full rounded-xl border border-border bg-background px-3 outline-none focus:ring-2 focus:ring-ring" />
          </label>
          <label className="text-sm font-medium">Confirm password
            <input required type="password" autoComplete="new-password" minLength={12} value={confirm} onChange={(event) => setConfirm(event.target.value)} className="mt-2 h-11 w-full rounded-xl border border-border bg-background px-3 outline-none focus:ring-2 focus:ring-ring" />
          </label>
        </>
      )}
      {error && <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
      <Button type="submit" disabled={busy} className="h-11">{busy ? 'Redirecting to Paystack...' : passwordSaved ? 'Continue to payment' : 'Save password and continue to payment'}</Button>
      <p className="text-center text-xs text-muted-foreground">Payments are processed securely by Paystack. You can cancel anytime from Billing.</p>
    </form>
  )
}
