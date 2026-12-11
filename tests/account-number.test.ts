import { describe, expect, it } from 'vitest'
import { maskedAccountNumber } from '@/lib/account-number'

describe('maskedAccountNumber', () => {
  it('is a stable 9-digit number, grouped, never the raw UUID', () => {
    const id = '56f53217-3e2d-49c0-bb68-31dfa706e75e'
    const masked = maskedAccountNumber(id)
    expect(masked).toMatch(/^[1-9]\d{2} \d{3} \d{3}$/)
    expect(maskedAccountNumber(id)).toBe(masked)
    expect(masked).not.toContain('56f53217')
  })
  it('differs for different accounts', () => {
    const numbers = new Set(
      Array.from({ length: 500 }, (_, index) =>
        maskedAccountNumber(`00000000-0000-4000-8000-${String(index).padStart(12, '0')}`)),
    )
    expect(numbers.size).toBeGreaterThan(490)
  })
})
