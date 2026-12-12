/**
 * Resend webhook verification + bounce/complaint handling (PR-C).
 * Resend signs webhooks with Svix: svix-id / svix-timestamp /
 * svix-signature headers, secret is `whsec_<base64>`. Fail closed:
 * no secret, stale timestamp or bad signature = reject.
 */
import crypto from 'node:crypto'
import { normalizeEmail } from '@/lib/data-hygiene'

export function verifyResendSignature(input: {
  secret: string | undefined
  id: string | null
  timestamp: string | null
  signature: string | null
  payload: string
  nowMs?: number
}): boolean {
  const { secret, id, timestamp, signature, payload } = input
  if (!secret || !id || !timestamp || !signature) return false
  const ts = Number(timestamp)
  if (!Number.isFinite(ts)) return false
  const nowSeconds = Math.floor((input.nowMs ?? Date.now()) / 1000)
  if (Math.abs(nowSeconds - ts) > 300) return false
  const key = secret.startsWith('whsec_')
    ? Buffer.from(secret.slice('whsec_'.length), 'base64')
    : Buffer.from(secret, 'utf8')
  const expected = crypto.createHmac('sha256', key)
    .update(`${id}.${timestamp}.${payload}`).digest('base64')
  return signature.split(' ').some((part) => {
    const value = part.includes(',') ? part.split(',')[1] : part
    const a = Buffer.from(value ?? '')
    const b = Buffer.from(expected)
    return a.length === b.length && crypto.timingSafeEqual(a, b)
  })
}

export type ResendEvent = {
  type?: string
  data?: { to?: string[] | string; email_id?: string; bounce?: { type?: string } }
}

export function suppressionForResendEvent(event: ResendEvent): { email: string; reason: string }[] {
  if (event.type !== 'email.bounced' && event.type !== 'email.complained') return []
  // Only hard bounces suppress; transient/soft bounces retry normally.
  if (event.type === 'email.bounced' && event.data?.bounce?.type && event.data.bounce.type !== 'Permanent') return []
  const to = Array.isArray(event.data?.to) ? event.data.to : event.data?.to ? [event.data.to] : []
  const reason = event.type === 'email.complained'
    ? 'Spam complaint reported by provider — do not contact'
    : 'Hard bounce reported by provider — do not contact'
  return to.map((email) => normalizeEmail(email)).filter(Boolean).map((email) => ({ email, reason }))
}
