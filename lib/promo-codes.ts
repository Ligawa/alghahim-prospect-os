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
  const capped = Math.min(90, Math.max(0, discountPercent))
  return Math.max(1, Math.round(amount * (1 - capped / 100)))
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

export type PromoClaim = { promo: PromoCodeRow; redemptionId: string }

/**
 * Security PR-D: atomically claim one promo use via claim_promo_code
 * (migration 202612120005). The RPC locks the code row, re-checks
 * active/expiry/max_uses, enforces one redemption per workspace per
 * code, increments uses_count and inserts the redemption in one
 * transaction — parallel checkouts can no longer overshoot max_uses
 * or reuse a code across workspaces they control. Fail-closed.
 */
export async function claimPromoCode(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  service: any,
  rawCode: unknown,
  workspaceId: string,
  userId: string | null,
  transactionReference: string | null,
): Promise<PromoClaim | { error: string }> {
  const code = normalizePromoCode(rawCode)
  if (!code) return { error: 'Enter a promo code.' }
  const { data, error } = await service.rpc('claim_promo_code', {
    p_code: code,
    p_workspace_id: workspaceId,
    p_user_id: userId,
    p_transaction_reference: transactionReference,
  })
  if (error || !data || typeof data !== 'object') {
    return { error: 'Promo codes are temporarily unavailable. Please try again shortly.' }
  }
  const row = data as { ok?: unknown; error?: unknown; promo?: PromoCodeRow; redemption_id?: unknown }
  if (row.ok !== true || !row.promo) {
    return { error: typeof row.error === 'string' ? row.error : 'That promo code is not valid.' }
  }
  return { promo: row.promo, redemptionId: String(row.redemption_id ?? '') }
}

/** Release a claim whose payment never started (STK push failed). */
export async function releasePromoClaim(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  service: any,
  redemptionId: string,
): Promise<void> {
  if (!redemptionId) return
  try {
    await service.rpc('release_promo_claim', { p_redemption_id: redemptionId })
  } catch {
    // Best-effort: a stuck claim only costs one promo use.
  }
}

/**
 * No stacking (PR-D): founding discount and a promo code never
 * combine. The customer gets whichever single discount is larger —
 * previously 20% founding + 90% promo compounded to ~92% off.
 */
export function bestDiscountPrice(
  baseAmount: number,
  foundingDiscountPercent: number,
  promoDiscountPercent: number | null,
): { amount: number; discountPercent: number } {
  const founding = Math.min(90, Math.max(0, foundingDiscountPercent))
  const promo = promoDiscountPercent === null ? 0 : Math.min(90, Math.max(0, promoDiscountPercent))
  const discountPercent = Math.max(founding, promo)
  return { amount: Math.max(1, Math.round(baseAmount * (1 - discountPercent / 100))), discountPercent }
}
