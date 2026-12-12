'use client'

import { useCallback, useEffect, useState } from 'react'
import { ShieldCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { createClient } from '@/lib/supabase/client'
import { normalizeTotpCode, pickVerifiedTotpFactor, type MfaFactorLike } from '@/lib/auth-flow'

type PendingEnrolment = { factorId: string; qrCode: string; secret: string }

/**
 * Two-factor (TOTP) enrolment for the signed-in user (security leftovers,
 * 12 Dec 2026). This is the missing half of the ADMIN_REQUIRE_MFA gate in
 * lib/admin-auth.ts: admins enrol here first, prove the login challenge
 * works, and only then is the flag switched on. Enrolling is opt-in and
 * changes nothing for users without a factor; once a verified factor
 * exists, the login page asks for a code on every sign-in.
 */
export function MfaSettings() {
  const [loading, setLoading] = useState(true)
  const [factors, setFactors] = useState<MfaFactorLike[]>([])
  const [pending, setPending] = useState<PendingEnrolment | null>(null)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [removeFactorId, setRemoveFactorId] = useState('')
  const [removePassword, setRemovePassword] = useState('')
  const [removeCode, setRemoveCode] = useState('')

  const load = useCallback(async () => {
    try {
      const supabase = createClient()
      const { data, error: listError } = await supabase.auth.mfa.listFactors()
      if (listError) throw listError
      setFactors(data?.all ?? [])
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Two-factor status could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])

  const verifiedFactor = pickVerifiedTotpFactor(factors)

  async function startEnrolment() {
    setBusy(true); setError(''); setNotice('')
    try {
      const supabase = createClient()
      // Clear abandoned unverified factors first — a half-finished enrolment
      // otherwise blocks a fresh one with a duplicate-factor error.
      for (const factor of factors) {
        if (factor.factor_type === 'totp' && factor.status !== 'verified') {
          await supabase.auth.mfa.unenroll({ factorId: factor.id })
        }
      }
      const { data, error: enrolError } = await supabase.auth.mfa.enroll({
        factorType: 'totp',
        friendlyName: 'Prospect OS',
        issuer: 'Prospect OS',
      })
      if (enrolError) throw enrolError
      if (!data?.totp) throw new Error('Authenticator setup could not be started. Please retry.')
      const qr = data.totp.qr_code
      setPending({
        factorId: data.id,
        qrCode: qr.startsWith('data:') ? qr : `data:image/svg+xml;utf-8,${encodeURIComponent(qr)}`,
        secret: data.totp.secret,
      })
      setCode('')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Authenticator setup could not be started.')
    } finally {
      setBusy(false)
    }
  }

  async function cancelEnrolment() {
    if (!pending) return
    setBusy(true); setError('')
    try {
      const supabase = createClient()
      await supabase.auth.mfa.unenroll({ factorId: pending.factorId })
    } catch { /* best-effort: an unverified factor challenges nobody */ }
    setPending(null); setCode(''); setBusy(false)
    void load()
  }

  async function verifyEnrolment() {
    if (!pending) return
    const normalized = normalizeTotpCode(code)
    if (!normalized) { setError('Enter the 6-digit code from your authenticator app.'); return }
    setBusy(true); setError(''); setNotice('')
    try {
      const supabase = createClient()
      const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({ factorId: pending.factorId })
      if (challengeError) throw challengeError
      const { error: verifyError } = await supabase.auth.mfa.verify({
        factorId: pending.factorId,
        challengeId: challenge.id,
        code: normalized,
      })
      if (verifyError) throw verifyError
      setPending(null); setCode('')
      setNotice('Two-factor authentication is on. Sign out and back in to confirm the code prompt works before relying on it.')
      await load()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'That code could not be verified. Check the app and try the next code.')
    } finally {
      setBusy(false)
    }
  }

  async function removeFactor() {
    if (!removeFactorId) return
    if (!removePassword) { setError('Enter your password to confirm removing two-factor authentication.'); return }
    const normalizedRemoveCode = normalizeTotpCode(removeCode)
    if (!normalizedRemoveCode) { setError('Enter the 6-digit code from your authenticator app to confirm removal.'); return }
    setBusy(true); setError(''); setNotice('')
    try {
      const supabase = createClient()
      const { data: userData } = await supabase.auth.getUser()
      const email = userData.user?.email
      if (!email) throw new Error('Sign in again before changing two-factor authentication.')
      // Password + code re-confirmation: a hijacked session alone must not
      // be able to strip the second factor. Supabase also requires an aal2
      // session to unenroll a verified factor, and the password sign-in
      // drops the session to aal1 — so verify a fresh code before unenroll.
      const { error: signInError } = await supabase.auth.signInWithPassword({ email, password: removePassword })
      if (signInError) throw new Error('That password is not correct.')
      const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({ factorId: removeFactorId, code: normalizedRemoveCode })
      if (verifyError) throw new Error('That authenticator code was not accepted. Wait for the next code and try again.')
      const { error: unenrollError } = await supabase.auth.mfa.unenroll({ factorId: removeFactorId })
      if (unenrollError) throw unenrollError
      setRemoveFactorId(''); setRemovePassword(''); setRemoveCode('')
      setNotice('Two-factor authentication removed. Your next sign-in will only ask for your password.')
      await load()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Two-factor authentication could not be removed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="max-w-xl rounded-2xl border border-border bg-card p-6">
      <div className="flex items-center gap-3">
        <span className="grid size-10 place-items-center rounded-xl bg-primary/10 text-primary"><ShieldCheck className="size-5" /></span>
        <div>
          <h3 className="font-semibold">Two-factor authentication</h3>
          <p className="text-xs text-muted-foreground">Authenticator-app codes (TOTP) on top of your password.</p>
        </div>
      </div>

      {error && <p role="alert" className="mt-4 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
      {notice && <p role="status" className="mt-4 rounded-xl border border-primary/30 bg-primary/10 px-3 py-2 text-sm">{notice}</p>}

      {loading ? (
        <p className="mt-4 text-sm text-muted-foreground">Loading two-factor status…</p>
      ) : pending ? (
        <div className="mt-4 flex flex-col gap-4">
          <p className="text-sm text-muted-foreground">Scan this QR code with your authenticator app (Google Authenticator, Authy, 1Password…), then enter the 6-digit code it shows to finish.</p>
          {/* Supabase returns the QR as an SVG data URI for this enrolment only. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={pending.qrCode} alt="QR code to enrol your authenticator app" className="size-44 rounded-xl border border-border bg-white p-2" />
          <p className="text-xs text-muted-foreground">Cannot scan? Enter this secret manually: <span className="break-all font-mono text-foreground">{pending.secret}</span></p>
          <label className="flex flex-col gap-1 text-sm">6-digit code
            <input inputMode="numeric" autoComplete="one-time-code" maxLength={7} className="h-10 w-40 rounded-lg border border-border bg-background px-3 tracking-[0.3em]" value={code} onChange={(e) => setCode(e.target.value)} placeholder="000000" />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={busy} onClick={() => void verifyEnrolment()}>{busy ? 'Verifying…' : 'Verify and turn on'}</Button>
            <Button type="button" variant="outline" disabled={busy} onClick={() => void cancelEnrolment()}>Cancel setup</Button>
          </div>
        </div>
      ) : verifiedFactor ? (
        <div className="mt-4 flex flex-col gap-4">
          <p className="text-sm"><span className="font-medium text-primary">Two-factor authentication is on.</span> <span className="text-muted-foreground">Sign-in asks for your password, then a code from your authenticator app.</span></p>
          {removeFactorId === verifiedFactor.id ? (
            <div className="flex flex-col gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4">
              <p className="text-sm">Removing two-factor authentication means your password alone protects this account. Enter your password and a current authenticator code to confirm.</p>
              <label className="flex flex-col gap-1 text-sm">Password
                <input type="password" autoComplete="current-password" className="h-10 rounded-lg border border-border bg-background px-3" value={removePassword} onChange={(e) => setRemovePassword(e.target.value)} />
              </label>
              <label className="flex flex-col gap-1 text-sm">6-digit code
                <input inputMode="numeric" autoComplete="one-time-code" maxLength={7} className="h-10 w-40 rounded-lg border border-border bg-background px-3 tracking-[0.3em]" value={removeCode} onChange={(e) => setRemoveCode(e.target.value)} placeholder="000000" />
              </label>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="destructive" disabled={busy} onClick={() => void removeFactor()}>{busy ? 'Removing…' : 'Remove two-factor authentication'}</Button>
                <Button type="button" variant="outline" disabled={busy} onClick={() => { setRemoveFactorId(''); setRemovePassword(''); setRemoveCode('') }}>Keep it</Button>
              </div>
            </div>
          ) : (
            <div><Button type="button" variant="outline" disabled={busy} onClick={() => setRemoveFactorId(verifiedFactor.id)}>Remove two-factor authentication</Button></div>
          )}
        </div>
      ) : (
        <div className="mt-4 flex flex-col gap-4">
          <p className="text-sm text-muted-foreground">Not enrolled. Admin team members should enrol before two-factor sign-in is required for Admin.</p>
          <div><Button type="button" disabled={busy} onClick={() => void startEnrolment()}>{busy ? 'Starting…' : 'Set up authenticator app'}</Button></div>
        </div>
      )}
    </section>
  )
}
