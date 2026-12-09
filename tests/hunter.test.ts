import { describe, expect, it } from 'vitest'
import { normalizeCompanyDomain, parseHunterDecisionMakers } from '@/lib/hunter'

describe('Hunter contact discovery', () => {
  it('normalizes a saved business website host', () => {
    expect(normalizeCompanyDomain('https://www.example.co.ke/about?ref=maps')).toBe('example.co.ke')
    expect(normalizeCompanyDomain('example.com/contact')).toBe('example.com')
  })

  it('rejects invalid and non-domain website values', () => {
    expect(normalizeCompanyDomain('')).toBeNull()
    expect(normalizeCompanyDomain('localhost:3000')).toBeNull()
    expect(normalizeCompanyDomain('javascript:alert(1)')).toBeNull()
  })

  it('keeps only valid Hunter decision-maker contacts and their public source', () => {
    expect(parseHunterDecisionMakers({
      data: {
        domain: 'example.com',
        organization: 'Example',
        emails: [
          {
            value: 'owner@example.com',
            first_name: 'Ada',
            last_name: 'Owner',
            position: 'Managing Director',
            decision_maker: true,
            confidence: 110,
            verification: { status: 'valid' },
            sources: [{ uri: 'https://example.com/team' }],
          },
          { value: 'staff@example.com', decision_maker: false },
          { value: 'not-an-email', decision_maker: true },
        ],
      },
    })).toEqual({
      domain: 'example.com',
      organization: 'Example',
      candidates: [{
        email: 'owner@example.com',
        contactName: 'Ada Owner',
        jobTitle: 'Managing Director',
        seniority: null,
        department: null,
        confidence: 100,
        verificationStatus: 'valid',
        sourceUrl: 'https://example.com/team',
      }],
    })
  })
})
