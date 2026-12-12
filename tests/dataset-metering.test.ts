import { describe, expect, it, vi } from 'vitest'
import { maskPhone, maskPlaceContact, claimDatasetReveal } from '@/lib/dataset-metering'
import { ENTITLEMENTS } from '@/lib/entitlements'
import { PLANS, FREE_LIMITS } from '@/lib/billing-plans'

describe('dataset metering (PR-B)', () => {
  it('masks phone, email, contact person and links', () => {
    const masked = maskPlaceContact({
      company: 'Acme', phone: '+254712345678', emails: ['info@acme.co.ke'],
      contactLinks: ['https://acme.co.ke/contact'], contactPerson: 'Jane Doe',
    })
    expect(masked.phone).not.toContain('712345')
    expect(masked.emails).toEqual([])
    expect(masked.contactLinks).toEqual([])
    expect(masked.contactPerson).toBeNull()
    expect(masked.hasEmail).toBe(true)
    expect(masked.hasContactPerson).toBe(true)
    expect(maskPhone('')).toBe('')
  })

  it('plan reveal/export caps are far below dataset size', () => {
    for (const limits of [FREE_LIMITS, ...Object.values(PLANS).map((p) => p.limits)]) {
      expect(limits.revealsPerDay).toBeLessThanOrEqual(2000)
      expect(limits.exportsPerDay).toBeLessThanOrEqual(1000)
      expect(limits.revealsPerDay * 30).toBeLessThan(153799)
    }
    expect(ENTITLEMENTS.growth.revealsPerDay).toBe(500)
  })

  function fakeService(rpcResult: unknown) {
    const inserted = { id: 'reveal-1' }
    const chain = {
      select: vi.fn(() => chain), eq: vi.fn(() => chain),
      maybeSingle: vi.fn(async () => ({ data: null, error: null })),
      insert: vi.fn(() => ({ select: () => ({ single: async () => ({ data: inserted, error: null }) }) })),
      delete: vi.fn(() => ({ eq: vi.fn(async () => ({ error: null })) })),
    }
    return { from: vi.fn(() => chain), rpc: vi.fn(async () => rpcResult), chain }
  }

  it('fails closed when claim RPC is unavailable and rolls back reveal row', async () => {
    const service = fakeService({ data: null, error: { message: 'function missing' } })
    const result = await claimDatasetReveal(service as never, 'ws-1', 'user-1', 'east-africa:x', ENTITLEMENTS.growth)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.reason).toBe('unavailable')
    expect(service.chain.delete).toHaveBeenCalled()
  })

  it('denies at daily cap', async () => {
    const service = fakeService({ data: { allowed: false, used: 500 }, error: null })
    const result = await claimDatasetReveal(service as never, 'ws-1', 'user-1', 'east-africa:x', ENTITLEMENTS.growth)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.reason).toBe('limit')
  })

  it('allows within cap', async () => {
    const service = fakeService({ data: { allowed: true, used: 12 }, error: null })
    const result = await claimDatasetReveal(service as never, 'ws-1', 'user-1', 'east-africa:x', ENTITLEMENTS.growth)
    expect(result).toEqual({ ok: true, alreadyRevealed: false, used: 12, limit: 500 })
  })
})
