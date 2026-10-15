import { describe, expect, it } from 'vitest'
import { createUnsubscribeToken, readUnsubscribeToken, unsubscribeUrl } from '@/lib/unsubscribe'

describe('unsubscribe links', () => {
  it('creates and verifies a signed lead token', () => {
    const token = createUnsubscribeToken('lead-123')
    expect(readUnsubscribeToken(token)).toEqual({ leadId: 'lead-123' })
  })

  it('rejects tampered tokens', () => {
    const token = createUnsubscribeToken('lead-123')
    expect(readUnsubscribeToken(`${token}x`)).toBeNull()
    expect(readUnsubscribeToken(token.replace('lead-123', 'lead-456'))).toBeNull()
  })

  it('builds an absolute unsubscribe URL without duplicate slashes', () => {
    expect(unsubscribeUrl('https://example.com/', 'lead-123')).toMatch(/^https:\/\/example\.com\/api\/unsubscribe\/v1\.lead-123\./)
  })
})
