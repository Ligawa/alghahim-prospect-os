/**
 * Fail-closed server secret (security PR-0, 12 Dec 2026). Token
 * encryption / state signing must never fall back to a known key
 * published in this repo. Live Vercel has both names set (verified
 * name-only 12 Dec); if they disappear, fail loudly instead of
 * silently encrypting with a public key.
 */
export function serverSecret(): string {
  const secret = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_JWT_SECRET
  if (secret) return secret
  if (process.env.NODE_ENV === 'test') return 'test-only-secret'
  throw new Error('SUPABASE_SECRET_KEY (or SUPABASE_JWT_SECRET) is not set; refusing to use a known fallback key.')
}
