import { describe, expect, it } from 'vitest'
import { forecastSummary, hasDealValue, probabilityFor, weightedValue } from '@/lib/deals'

describe('probabilityFor', () => {
  it('uses the plan defaults per stage', () => {
    expect(probabilityFor('new')).toBe(10)
    expect(probabilityFor('contacted')).toBe(20)
    expect(probabilityFor('qualified')).toBe(40)
    expect(probabilityFor('proposal')).toBe(60)
    expect(probabilityFor('negotiation')).toBe(80)
    expect(probabilityFor('won')).toBe(100)
    expect(probabilityFor('lost')).toBe(0)
  })

  it('prefers an explicit per-deal override', () => {
    expect(probabilityFor('proposal', 25)).toBe(25)
  })

  it('clamps an override to 0–100', () => {
    expect(probabilityFor('proposal', 150)).toBe(100)
    expect(probabilityFor('proposal', -5)).toBe(0)
  })

  it('falls back to 0 for an unknown stage', () => {
    expect(probabilityFor('mystery')).toBe(0)
  })
})

describe('hasDealValue', () => {
  it('treats null, undefined and zero as no value set', () => {
    expect(hasDealValue(null)).toBe(false)
    expect(hasDealValue(undefined)).toBe(false)
    expect(hasDealValue(0)).toBe(false)
    expect(hasDealValue(1)).toBe(true)
  })
})

describe('weightedValue', () => {
  it('returns 0 when no value is set', () => {
    expect(weightedValue({ lead_id: 'a', stage: 'proposal', deal_value: null })).toBe(0)
    expect(weightedValue({ lead_id: 'a', stage: 'proposal', deal_value: 0 })).toBe(0)
  })

  it('weights by the stage probability by default', () => {
    expect(weightedValue({ lead_id: 'a', stage: 'proposal', deal_value: 100_000 })).toBe(60_000)
  })

  it('prefers an explicit probability over the stage default', () => {
    expect(weightedValue({ lead_id: 'a', stage: 'proposal', deal_value: 100_000, probability: 25 })).toBe(25_000)
  })

  it('a won deal is worth its full value and a lost deal nothing', () => {
    expect(weightedValue({ lead_id: 'a', stage: 'won', deal_value: 50_000 })).toBe(50_000)
    expect(weightedValue({ lead_id: 'a', stage: 'lost', deal_value: 50_000 })).toBe(0)
  })
})

describe('forecastSummary', () => {
  const now = new Date('2026-12-11T09:00:00Z')

  it('sums open pipeline and weighted pipeline, and counts deals without a value', () => {
    const summary = forecastSummary([
      { lead_id: 'a', stage: 'proposal', deal_value: 100_000 },
      { lead_id: 'b', stage: 'qualified', deal_value: 50_000, probability: 25 },
      { lead_id: 'c', stage: 'new', deal_value: null },
    ], now)
    expect(summary.openPipelineValue).toBe(150_000)
    // 100,000 * 60% + 50,000 * 25% (explicit probability wins)
    expect(summary.weightedPipelineValue).toBe(72_500)
    expect(summary.dealsWithNoValue).toBe(1)
  })

  it('counts expected closes this month from the next-action date', () => {
    const summary = forecastSummary([
      { lead_id: 'a', stage: 'proposal', deal_value: 100_000, next_action_at: '2026-12-20T09:00:00Z' },
      { lead_id: 'b', stage: 'proposal', deal_value: 100_000, next_action_at: '2027-01-05T09:00:00Z' },
      { lead_id: 'c', stage: 'won', deal_value: 100_000, next_action_at: '2026-12-20T09:00:00Z' },
    ], now)
    expect(summary.expectedClosesThisMonth.count).toBe(1)
    expect(summary.expectedClosesThisMonth.weightedValue).toBe(60_000)
  })

  it('separates won and lost this quarter by next-action date', () => {
    const summary = forecastSummary([
      { lead_id: 'a', stage: 'won', deal_value: 80_000, next_action_at: '2026-11-15T09:00:00Z' },
      { lead_id: 'b', stage: 'lost', deal_value: 40_000, next_action_at: '2026-10-02T09:00:00Z' },
      { lead_id: 'c', stage: 'won', deal_value: 10_000, next_action_at: '2026-09-30T09:00:00Z' },
    ], now)
    expect(summary.wonThisQuarter).toEqual({ count: 1, value: 80_000 })
    expect(summary.lostThisQuarter).toEqual({ count: 1, value: 40_000 })
  })

  it('reports per-stage totals', () => {
    const summary = forecastSummary([
      { lead_id: 'a', stage: 'proposal', deal_value: 100_000 },
      { lead_id: 'b', stage: 'proposal', deal_value: null },
    ], now)
    const proposal = summary.perStage.find((stage) => stage.stage === 'proposal')
    expect(proposal).toEqual({ stage: 'proposal', count: 2, totalValue: 100_000, weightedValue: 60_000 })
  })
})
