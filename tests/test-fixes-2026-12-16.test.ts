import { describe, expect, it } from 'vitest'
import { summarizeReporting, type ReportingInput } from '@/lib/reporting'
import { summarizePipeline } from '@/lib/report-utils'
import { nairobiDate, subscriptionExpiry } from '@/lib/admin-lifecycle'

const empty: ReportingInput = {
  tasks: [], saved: [], outcomes: [], drafts: [], activity: [], emailEvents: [],
  bookings: null, sequences: null, sequenceEvents: null, chats: null,
}

describe('16 Dec 2026 live-test fixes', () => {
  it('reporting normalises outcome lead_id from saved row id (stage/value match board)', () => {
    const report = summarizeReporting({
      ...empty,
      saved: [{ id: 'saved-row-1', lead_id: 'lead-1', created_at: null }],
      outcomes: [{ lead_id: 'saved-row-1', stage: 'qualified', deal_value: 5000 }],
    }, 30, new Date('2026-12-16T12:00:00+03:00'))
    const pipeline = summarizePipeline(report.contacts, report.outcomes)
    expect(pipeline.byStage.qualified).toEqual({ count: 1, value: 5000 })
    expect(pipeline.byStage.new.count).toBe(0)
    expect(pipeline.pipelineValue).toBe(5000)
  })

  it('expiry label uses Nairobi date, not UTC (no off-by-one)', () => {
    // 22:30 UTC = 01:30 next day in Nairobi.
    expect(nairobiDate('2027-01-15T22:30:00.000Z')).toBe('2027-01-16')
    const expiry = subscriptionExpiry(
      { status: 'active', current_period_end: '2027-01-15T22:30:00.000Z' },
      null,
      new Date('2026-12-16T12:00:00+03:00'),
    )
    expect(expiry.label).toContain('2027-01-16')
  })
})
