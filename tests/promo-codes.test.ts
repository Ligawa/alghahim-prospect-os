import { describe, expect, it } from 'vitest'
import { applyPromo, generatePromoCode, normalizePromoCode, promoError } from '@/lib/promo-codes'
describe('promo codes', () => {
  it('normalizes and generates unique-looking codes', () => {
    expect(normalizePromoCode(' prospect-abc123 ')).toBe('PROSPECT-ABC123')
    expect(generatePromoCode()).toMatch(/^PROSPECT-[A-Z0-9]{6}$/)
  })
  it('applies percent discount with floor of 1', () => {
    expect(applyPromo(2999, 20)).toBe(2399)
    expect(applyPromo(10, 90)).toBe(1)
  })
  it('rejects inactive, expired and exhausted codes', () => {
    const base = { id: '1', code: 'X', discount_percent: 10, max_uses: null, uses_count: 0, expires_at: null, active: true }
    expect(promoError(base)).toBeNull()
    expect(promoError({ ...base, active: false })).toMatch(/no longer active/)
    expect(promoError({ ...base, expires_at: '2020-01-01' })).toMatch(/expired/)
    expect(promoError({ ...base, max_uses: 2, uses_count: 2 })).toMatch(/usage limit/)
    expect(promoError(null)).toMatch(/not valid/)
  })
})
