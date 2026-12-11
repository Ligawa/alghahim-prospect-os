import { describe, expect, it } from 'vitest'
import { scoreProspect, sortByScore } from '@/lib/lead-score'

describe('scoreProspect', () => {
  it('scores a prospect with nothing at 0, with every part unearned', () => {
    const result = scoreProspect({ hasEmail: false, hasWebsite: false, hasNamedContact: false, hasPhone: false, openedSequenceEmail: false, clickedSequenceEmail: false, repliedToSequenceEmail: false })
    expect(result.score).toBe(0)
    expect(result.breakdown).toHaveLength(7)
    expect(result.breakdown.every((part) => !part.earned)).toBe(true)
  })

  it('uses the plan weights for business details', () => {
    const result = scoreProspect({ hasEmail: true, hasWebsite: true, hasNamedContact: true, hasPhone: true, openedSequenceEmail: false, clickedSequenceEmail: false, repliedToSequenceEmail: false })
    // 20 + 10 + 15 + 10
    expect(result.score).toBe(55)
    const earned = result.breakdown.filter((part) => part.earned)
    expect(earned.map((part) => part.label)).toEqual(['Has a business email', 'Has a website', 'Has a named contact person', 'Has a phone'])
    expect(earned.map((part) => part.points)).toEqual([20, 10, 15, 10])
  })

  it('adds engagement points and caps at 100', () => {
    const result = scoreProspect({ hasEmail: true, hasWebsite: true, hasNamedContact: true, hasPhone: true, openedSequenceEmail: true, clickedSequenceEmail: true, repliedToSequenceEmail: true })
    // 55 + 15 + 15 + 15 = 100 (capped)
    expect(result.score).toBe(100)
  })

  it('a reply alone scores 15', () => {
    const result = scoreProspect({ hasEmail: false, hasWebsite: false, hasNamedContact: false, hasPhone: false, openedSequenceEmail: false, clickedSequenceEmail: false, repliedToSequenceEmail: true })
    expect(result.score).toBe(15)
    expect(result.breakdown.filter((part) => part.earned)).toEqual([{ label: 'Replied to a sequence email', points: 15, earned: true }])
  })
})

describe('sortByScore', () => {
  it('orders highest score first and keeps unscored items last', () => {
    const items = [
      { leadId: 'a' },
      { leadId: 'b' },
      { leadId: 'c' },
    ]
    const scores = new Map([['b', 80], ['a', 40]])
    expect(sortByScore(items, scores).map((item) => item.leadId)).toEqual(['b', 'a', 'c'])
  })
})
