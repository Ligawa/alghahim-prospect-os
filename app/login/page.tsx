'use client'

import { FormEvent, useEffect, useRef, useState } from 'react'
import { TurnstileWidget, type TurnstileWidgetHandle } from '@/components/turnstile-widget'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { needsMfaStep, normalizeTotpCode, pickVerifiedTotpFactor, safeNextPath } from '@/lib/auth-flow'
import { INACTIVE_ACCOUNT_MESSAGE, isInactiveAccount } from '@/lib/admin-lifecycle'

export default function LoginPage() {
  const router = useRouter()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [busy, setBusy] = useState(false)
  // MFA challenge step (security leftovers, 12 Dec 2026): shown only when
  // the signed-in user has a verified TOTP factor and the session is still
  // aal1. Users without a factor never see it.
  const [mfaFactorId, setMfaFactorId] = useState('')
  const [mfaCode, setMfaCode] = useState('')
  // Turnstile on login (Wilson, 19 Dec 2026): same widget/keys as signup,
  // verified server-side fail-closed before Supabase sign-in.
  const turnstileSiteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY
  const [turnstileToken, setTurnstileToken] = useState('')
  const turnstileRef = useRef<TurnstileWidgetHandle | null>(null)

  function nextPath() {
    return safeNextPath(new URLSearchParams(window.location.search).get('next'))
  }

  function finishLogin() {
    setSuccess('Login successful. Opening your workspace…')
    window.setTimeout(() => router.replace(nextPath()), 700)
  }

  /**
   * 'step' = code prompt shown; 'no-factor' = password-only session with no
   * verified factor to raise it (Admin would bounce this user);
   * 'verified' = already aal2.
   */
  async function checkMfa(): Promise<'step' | 'no-factor' | 'verified'> {
    const supabase = createClient()
    const { data: aal, error: aalError } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
    if (aalError) throw aalError
    if (aal?.currentLevel === 'aal2') return 'verified'
    if (!needsMfaStep(aal?.currentLevel, aal?.nextLevel)) return 'no-factor'
    const { data: factors, error: factorsError } = await supabase.auth.mfa.listFactors()
    if (factorsError) throw factorsError
    const factor = pickVerifiedTotpFactor(factors?.all)
    if (!factor) return 'no-factor'
    setMfaFactorId(factor.id)
    setMfaCode('')
    return 'step'
  }

  // Arriving here already signed in at aal1 (e.g. bounced from Admin when
  // ADMIN_REQUIRE_MFA is on): go straight to the code prompt instead of
  // asking for the password again.
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const supabase = createClient()
        const { data: sessionData } = await supabase.auth.getSession()
        if (new URLSearchParams(window.location.search).get('inactive') === '1' || isInactiveAccount(sessionData.session?.user?.app_metadata)) {
          if (sessionData.session) { try { await supabase.auth.signOut() } catch { /* already signed out */ } }
          if (!cancelled) setError(INACTIVE_ACCOUNT_MESSAGE)
          return
        }
        if (cancelled || !sessionData.session) return
        const mfaState = await checkMfa()
        if (!cancelled && new URLSearchParams(window.location.search).get('mfa') === 'required') {
          // Already aal2 (e.g. verified in another tab): continue to the
          // requested page instead of leaving the password form up.
          if (mfaState === 'verified') { router.replace(nextPath()); return }
          if (mfaState === 'step') setError('Complete two-factor sign-in to continue.')
          else if (mfaState === 'no-factor') setError('Admin requires two-factor sign-in, but this account has no authenticator enrolled yet. Open your workspace, go to Settings > Account > Two-factor authentication, enrol, then sign in again.')
        }
      } catch { /* fall through to the normal password form */ }
    })()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (turnstileSiteKey && !turnstileToken) {
      setError('Please complete the verification check before signing in.')
      return
    }
    setBusy(true)
    setError('')
    setSuccess('')
    try {
      const verifyResponse = await fetch('/api/login/verify-turnstile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ turnstileToken }),
      })
      if (!verifyResponse.ok) {
        turnstileRef.current?.reset()
        setError('Verification check failed. Please try again.')
        return
      }
      const supabase = createClient()
      const { data: signInData, error: signInError } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
      if (signInError) {
        // Soft-deleted (and suspended) accounts are banned in Auth; surface
        // the clear inactive message instead of Supabase's generic ban text.
        turnstileRef.current?.reset()
        setError(/banned/i.test(signInError.message) ? INACTIVE_ACCOUNT_MESSAGE : signInError.message || 'Unable to sign in. Check your email and password.')
        return
      }
      if (isInactiveAccount(signInData.user?.app_metadata)) {
        try { await supabase.auth.signOut() } catch { /* already signed out */ }
        setError(INACTIVE_ACCOUNT_MESSAGE)
        return
      }
      if ((await checkMfa()) === 'step') return
      finishLogin()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to sign in. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  async function submitMfa(event: FormEvent) {
    event.preventDefault()
    const code = normalizeTotpCode(mfaCode)
    if (!code) {
      setError('Enter the 6-digit code from your authenticator app.')
      return
    }
    setBusy(true)
    setError('')
    setSuccess('')
    try {
      const supabase = createClient()
      const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({ factorId: mfaFactorId, code })
      if (verifyError) {
        setError('That code was not accepted. Wait for the next code in your authenticator app and try again.')
        return
      }
      setMfaFactorId('')
      finishLogin()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Two-factor verification failed. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  async function cancelMfa() {
    // Backing out of the challenge must not leave a half-signed-in session.
    try { await createClient().auth.signOut() } catch { /* already signed out */ }
    setMfaFactorId('')
    setMfaCode('')
    setError('')
    setPassword('')
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-6">
      {mfaFactorId ? (
        <form onSubmit={submitMfa} className="w-full max-w-md rounded-3xl border border-border bg-card p-8 shadow-sm">
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-primary">Alghahim Prospect OS</p>
          <h1 className="mt-3 text-3xl font-semibold">Two-factor sign-in</h1>
          <p className="mt-2 text-sm text-muted-foreground">Enter the 6-digit code from your authenticator app to finish signing in.</p>
          <div className="mt-8 flex flex-col gap-4">
            <label className="text-sm font-medium">Authenticator code
              <input required inputMode="numeric" autoComplete="one-time-code" autoFocus maxLength={7} value={mfaCode} onChange={(e) => setMfaCode(e.target.value)} placeholder="000000" className="mt-2 h-11 w-full rounded-xl border border-border bg-background px-3 tracking-[0.3em] outline-none focus:ring-2 focus:ring-ring" />
            </label>
            {error && <p role="alert" aria-live="assertive" className="rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
            {success && <p role="status" aria-live="polite" className="rounded-xl border border-primary/30 bg-primary/10 px-3 py-2 text-sm text-primary">{success}</p>}
            <Button type="submit" disabled={busy} className="h-11">{busy ? 'Verifying…' : 'Verify and sign in'}</Button>
            <Button type="button" variant="outline" disabled={busy} className="h-11" onClick={() => void cancelMfa()}>Cancel and sign out</Button>
          </div>
        </form>
      ) : (
        <form onSubmit={submit} className="w-full max-w-md rounded-3xl border border-border bg-card p-8 shadow-sm">
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-primary">Alghahim Prospect OS</p>
          <h1 className="mt-3 text-3xl font-semibold">Welcome back</h1>
          <p className="mt-2 text-sm text-muted-foreground">Sign in to your marketing workspace.</p>
          <div className="mt-8 flex flex-col gap-4">
            <label className="text-sm font-medium">Email<input required type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className="mt-2 h-11 w-full rounded-xl border border-border bg-background px-3 outline-none focus:ring-2 focus:ring-ring" /></label>
            <label className="text-sm font-medium">Password<input required type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className="mt-2 h-11 w-full rounded-xl border border-border bg-background px-3 outline-none focus:ring-2 focus:ring-ring" /></label>
            {error && <p role="alert" aria-live="assertive" className="rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
            {turnstileSiteKey && <TurnstileWidget ref={turnstileRef} siteKey={turnstileSiteKey} onToken={setTurnstileToken} />}
            {success && <p role="status" aria-live="polite" className="rounded-xl border border-primary/30 bg-primary/10 px-3 py-2 text-sm text-primary">{success}</p>}
            <Button type="submit" disabled={busy || Boolean(turnstileSiteKey && !turnstileToken)} className="h-11">{busy ? 'Signing in…' : 'Sign in'}</Button>
          </div>
          <p className="mt-4 text-center text-sm"><a href="/forgot-password" className="text-primary underline">Forgot your password?</a></p>
        </form>
      )}
    </main>
  )
}
