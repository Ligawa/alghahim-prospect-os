import { describe, expect, it } from 'vitest'
import { DEAL_STAGES, forecastDeals, forecastSummary, hasDealValue, normalizeDealStage, probabilityFor, weightedValue } from '@/lib/deals'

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

describe('forecastDeals', () => {
  it('counts every saved prospect, defaulting to New with no value set when it has no outcome row', () => {
    // The live 11 Dec 2026 case: 171 saved prospects, no outcome rows.
    // The board showed 171 in New; the forecast showed New 0.
    const savedLeadIds = Array.from({ length: 171 }, (_, index) => `lead-${index}`)
    const deals = forecastDeals(savedLeadIds, [])
    expect(deals).toHaveLength(171)
    expect(deals.every((deal) => deal.stage === 'new' && deal.deal_value === null)).toBe(true)
    const summary = forecastSummary(deals, new Date('2026-12-11T09:00:00Z'))
    expect(summary.perStage.find((stage) => stage.stage === 'new')?.count).toBe(171)
    expect(summary.dealsWithNoValue).toBe(171)
    expect(summary.openPipelineValue).toBe(0)
  })

  it('prefers the outcome row stage and value when one exists', () => {
    const deals = forecastDeals(['a', 'b'], [
      { lead_id: 'a', stage: 'proposal', deal_value: 100_000, probability: 25 },
    ])
    expect(deals).toEqual([
      { lead_id: 'a', stage: 'proposal', deal_value: 100_000, probability: 25 },
      { lead_id: 'b', stage: 'new', deal_value: null, probability: null, next_action_at: null },
    ])
  })

  it('drops outcome rows for leads that are no longer saved, as the board does', () => {
    const deals = forecastDeals(['a'], [
      { lead_id: 'a', stage: 'new', deal_value: null },
      { lead_id: 'orphan', stage: 'won', deal_value: 50_000 },
    ])
    expect(deals.map((deal) => deal.lead_id)).toEqual(['a'])
  })

  it('falls back to New for an outcome in an unknown stage', () => {
    const deals = forecastDeals(['a'], [
      { lead_id: 'a', stage: 'mystery', deal_value: null },
    ])
    expect(deals[0]?.stage).toBe('new')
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

describe('normalizeDealStage', () => {
  it('accepts every canonical stage', () => {
    for (const stage of DEAL_STAGES) expect(normalizeDealStage(stage)).toBe(stage)
  })
  it('maps negotiations and labels to negotiation', () => {
    expect(normalizeDealStage('negotiations')).toBe('negotiation')
    expect(normalizeDealStage('Negotiation')).toBe('negotiation')
    expect(normalizeDealStage(' closed won ')).toBe('won')
  })
  it('rejects unknown stages', () => {
    expect(normalizeDealStage('mystery')).toBeNull()
    expect(normalizeDealStage(null)).toBeNull()
  })
})
