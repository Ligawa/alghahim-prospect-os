import { describe, expect, it } from 'vitest'
import { countEventsInRange, filterRowsByRange, summarizePipeline } from '@/lib/report-utils'

describe('summarizePipeline', () => {
  const contacts = [
    { lead_id: 'a' },
    { lead_id: 'b' },
    { lead_id: 'c' },
    { lead_id: 'd' },
  ]
  const outcomes = [
    { lead_id: 'a', stage: 'new', deal_value: null },
    { lead_id: 'b', stage: 'qualified', deal_value: 50000 },
    { lead_id: 'c', stage: 'won', deal_value: 120000 },
    // d has no outcome: counts as New, like the CRM board does.
  ]

  it('matches the CRM board stage counts from the same inputs', () => {
    const { byStage, pipelineValue, hasDealValues } = summarizePipeline(contacts, outcomes)
    expect(byStage.new.count).toBe(2)
    expect(byStage.qualified.count).toBe(1)
    expect(byStage.won.count).toBe(1)
    expect(byStage.contacted.count).toBe(0)
    expect(byStage.qualified.value).toBe(50000)
    expect(byStage.won.value).toBe(120000)
    expect(pipelineValue).toBe(170000)
    expect(hasDealValues).toBe(true)
  })

  it('reports no deal values when every value is empty or zero', () => {
    const { pipelineValue, hasDealValues } = summarizePipeline(
      [{ lead_id: 'a' }, { lead_id: 'b' }],
      [{ lead_id: 'a', stage: 'new', deal_value: 0 }],
    )
    expect(pipelineValue).toBe(0)
    expect(hasDealValues).toBe(false)
  })

  it('treats unknown stages as New', () => {
    const { byStage } = summarizePipeline(
      [{ lead_id: 'a' }],
      [{ lead_id: 'a', stage: 'mystery', deal_value: null }],
    )
    expect(byStage.new.count).toBe(1)
  })
})

describe('filterRowsByRange', () => {
  const now = new Date('2026-12-10T12:00:00Z').getTime()
  const rows = [
    { created_at: '2026-12-09T12:00:00Z' },
    { created_at: '2026-12-01T12:00:00Z' },
    { created_at: '2026-10-01T12:00:00Z' },
  ]

  it('keeps only rows inside the window', () => {
    expect(filterRowsByRange(rows, 7, now)).toHaveLength(1)
    expect(filterRowsByRange(rows, 30, now)).toHaveLength(2)
    expect(filterRowsByRange(rows, 90, now)).toHaveLength(3)
  })
})

describe('countEventsInRange', () => {
  const now = new Date('2026-12-10T12:00:00Z').getTime()
  const events = [
    { event_type: 'delivered', created_at: '2026-12-09T10:00:00Z' },
    { event_type: 'delivered', created_at: '2026-12-08T10:00:00Z' },
    { event_type: 'replied', created_at: '2026-11-01T10:00:00Z' },
  ]

  it('counts only events inside the window', () => {
    expect(countEventsInRange(events, 7, now)).toEqual({ delivered: 2 })
    expect(countEventsInRange(events, 90, now)).toEqual({ delivered: 2, replied: 1 })
  })
})
