export type PromoCodeRow = { id: string; code: string; discount_percent: number; max_uses: number | null; uses_count: number; expires_at: string | null; active: boolean }
export function normalizePromoCode(value: unknown): string {
  return String(value ?? '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 40)
}
export function generatePromoCode(prefix = 'PROSPECT'): string {
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
  let suffix = ''
  const bytes = new Uint8Array(6)
  globalThis.crypto.getRandomValues(bytes)
  for (const b of bytes) suffix += alphabet[b % alphabet.length]
  const clean = normalizePromoCode(prefix) || 'PROSPECT'
  return `${clean}-${suffix}`
}
export function promoError(row: PromoCodeRow | null, now = new Date()): string | null {
  if (!row) return 'That promo code is not valid.'
  if (!row.active) return 'That promo code is no longer active.'
  if (row.expires_at && new Date(row.expires_at) <= now) return 'That promo code has expired.'
  if (row.max_uses !== null && row.uses_count >= row.max_uses) return 'That promo code has reached its usage limit.'
  return null
}
export function applyPromo(amount: number, discountPercent: number): number {
  return Math.max(1, Math.round(amount * (1 - discountPercent / 100)))
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function validatePromoCode(service: any, rawCode: unknown): Promise<{ row: PromoCodeRow } | { error: string }> {
  const code = normalizePromoCode(rawCode)
  if (!code) return { error: 'Enter a promo code.' }
  const { data, error } = await service.from('promo_codes').select('id, code, discount_percent, max_uses, uses_count, expires_at, active').eq('code', code).maybeSingle()
  if (error) return { error: 'Promo codes are not set up yet. Ask the admin to apply the promo migration.' }
  const problem = promoError(data as PromoCodeRow | null)
  if (problem) return { error: problem }
  return { row: data as PromoCodeRow }
}
