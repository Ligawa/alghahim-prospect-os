import { createHash } from 'node:crypto'
import { isAdminEmail } from '@/lib/admin-identity'

/** Signup abuse guard (security PR-A, 12 Dec 2026). Pure helpers. */

const DISPOSABLE = new Set([
  'mailinator.com', 'guerrillamail.com', 'guerrillamail.net', '10minutemail.com',
  'tempmail.com', 'temp-mail.org', 'throwawaymail.com', 'yopmail.com',
  'sharklasers.com', 'getnada.com', 'nada.email', 'maildrop.cc',
  'dispostable.com', 'fakeinbox.com', 'trashmail.com', 'mintemail.com',
  'mohmal.com', 'emailondeck.com', 'tmpmail.org', 'tmpmail.net',
  'burnermail.io', 'inboxkitten.com', 'mailnesia.com', 'spamgourmet.com',
  'mytemp.email', 'tempinbox.com', 'discard.email', 'mailcatch.com',
  'tempr.email', 'throwaway.email', 'getairmail.com', 'filzmail.com',
])

export function emailDomain(email: string): string {
  return email.trim().toLowerCase().split('@').pop() ?? ''
}

export function isDisposableEmail(email: string): boolean {
  const domain = emailDomain(email)
  if (DISPOSABLE.has(domain)) return true
  return [...DISPOSABLE].some((d) => domain.endsWith(`.${d}`))
}

export function isBlockedSignupEmail(email: string): boolean {
  return isAdminEmail(email) || isDisposableEmail(email)
}

/** Normalise Kenyan/East-African phone to digits with country code. */
export function normalizePhone(phone: string): string {
  let digits = phone.replace(/\D/g, '')
  if (digits.startsWith('0')) digits = `254${digits.slice(1)}`
  return digits
}

export function hashForRateLimit(value: string): string {
  return createHash('sha256').update(value.trim().toLowerCase()).digest('hex')
}

export const SIGNUP_LIMITS = { perIpPerHour: 5, perEmailPerHour: 3, perPhonePerDay: 3 } as const

/** Honeypot + minimum fill time (captcha-equivalent baseline). */
export function looksAutomated(body: Record<string, unknown>, now = Date.now()): boolean {
  if (typeof body.website === 'string' && body.website.trim()) return true
  const startedAt = Number(body.formStartedAt ?? 0)
  return Boolean(startedAt) && now - startedAt < 2000
}

/** Turnstile when configured; fail closed if secret set but token bad. */
export async function verifyTurnstile(token: unknown, ip: string): Promise<boolean> {
  const secret = process.env.TURNSTILE_SECRET_KEY
  if (!secret) {
    // Misconfiguration: widget shown (site key set) but server cannot
    // verify — fail closed in production instead of silently passing.
    if (process.env.NODE_ENV === 'production' && process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY) return false
    return true
  }
  if (typeof token !== 'string' || !token) return false
  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret, response: token, remoteip: ip }),
    })
    const data = (await res.json().catch(() => ({}))) as { success?: boolean }
    return data.success === true
  } catch {
    return false
  }
}
