/**
 * Pure auth-flow helpers (security leftovers, 12 Dec 2026): the MFA
 * enrol/challenge UI and the login step share these decisions so they can
 * be unit-tested without a live Supabase session.
 */

/** True when the session is password-only but a verified factor can raise it. */
export function needsMfaStep(
  currentLevel: string | null | undefined,
  nextLevel: string | null | undefined,
): boolean {
  return currentLevel === 'aal1' && nextLevel === 'aal2'
}

export type MfaFactorLike = {
  id: string
  factor_type?: string
  status?: string
  friendly_name?: string
  created_at?: string
}

/** First verified TOTP factor, or null. Unverified factors never challenge. */
export function pickVerifiedTotpFactor<T extends MfaFactorLike>(factors: readonly T[] | null | undefined): T | null {
  if (!factors) return null
  return factors.find((factor) => factor.factor_type === 'totp' && factor.status === 'verified') ?? null
}

/** Normalise a typed authenticator code; returns '' when not 6 digits. */
export function normalizeTotpCode(value: string): string {
  const digits = value.replace(/[\s-]/g, '')
  return /^\d{6}$/.test(digits) ? digits : ''
}

/**
 * Post-login redirect target from a `next` query param. Internal paths
 * only — anything absolute, protocol-relative or backslash-smuggled falls
 * back, so the login page can never be used as an open redirect.
 */
export function safeNextPath(value: string | null | undefined, fallback = '/'): string {
  if (!value) return fallback
  const candidate = value.trim()
  if (!candidate.startsWith('/') || candidate.startsWith('//') || candidate.includes('\\')) return fallback
  if (/[\u0000-\u001f\u007f]/.test(candidate)) return fallback
  return candidate
}
