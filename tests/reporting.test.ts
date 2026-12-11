import { describe, expect, it } from 'vitest'
import { summarizeReporting, type ReportingInput } from '@/lib/reporting'

const now = new Date('2026-12-12T09:00:00+03:00')
const empty: ReportingInput = {
  tasks: [], saved: [], outcomes: [], drafts: [], activity: [], emailEvents: [],
  bookings: null, sequences: null, sequenceEvents: null, chats: null,
}

describe('summarizeReporting (live rows only, range actually applied)', () => {
  it('honest zeros and unavailable optional widgets on an empty workspace', () => {
    const report = summarizeReporting(empty, 30, now)
    expect(report.metrics).toEqual({
      tasksCreated: 0, tasksCompleted: 0, completionRate: 0, overdueTasks: 0,
      outreachDrafts: 0, prospectsSaved: 0, savedProspects: 0, prospectsWithoutNextStep: 0,
      prospectsWithOpenTaskNoNextAction: 0, triageNoNextStep: 0,
    })
    expect(report.bookings).toBeNull()
    expect(report.sequences).toBeNull()
    expect(report.chats).toBeNull()
    expect(report.taskTypes).toEqual([])
    expect(report.activityByType).toEqual([])
  })

  it('windows tasks/drafts/activity/email/bookings/chats to the selected range', () => {
    const input: ReportingInput = {
      tasks: [
        { lead_id: 'a', status: 'completed', task_type: 'call', due_at: null, created_at: '2026-12-10T09:00:00+03:00', completed_at: '2026-12-11T09:00:00+03:00' },
        { lead_id: 'b', status: 'todo', task_type: 'email', due_at: '2026-12-01T09:00:00+03:00', created_at: '2026-11-01T09:00:00+03:00', completed_at: null },
      ],
      saved: [
        { lead_id: 'a', created_at: '2026-12-10T09:00:00+03:00' },
        { lead_id: 'b', created_at: '2026-10-01T09:00:00+03:00' },
        { lead_id: 'gone', created_at: '2026-12-10T09:00:00+03:00', archived_at: '2026-12-11T09:00:00+03:00' },
      ],
      outcomes: [{ lead_id: 'a', stage: 'qualified', deal_value: 50000, next_action: 'Call', next_action_at: null }],
      drafts: [
        { status: 'draft', created_at: '2026-12-11T09:00:00+03:00' },
        { status: 'draft', created_at: '2026-10-01T09:00:00+03:00' },
        { status: 'sent', created_at: '2026-12-11T09:00:00+03:00' },
      ],
      activity: [
        { event_type: 'stage_changed', created_at: '2026-12-11T09:00:00+03:00' },
        { event_type: 'stage_changed', created_at: '2026-10-01T09:00:00+03:00' },
      ],
      emailEvents: [
        { event_type: 'delivered', created_at: '2026-12-11T09:00:00+03:00' },
        { event_type: 'replied', created_at: '2026-10-01T09:00:00+03:00' },
      ],
      bookings: [
        { status: 'booked', created_at: '2026-12-11T09:00:00+03:00', meeting_date: '2026-12-20' },
        { status: 'cancelled', created_at: '2026-10-01T09:00:00+03:00', meeting_date: '2026-10-05' },
      ],
      sequences: [{ status: 'active' }, { status: 'draft' }],
      sequenceEvents: [{ event_type: 'sent', created_at: '2026-12-11T09:00:00+03:00' }],
      chats: [
        { status: 'open', started_at: '2026-12-11T09:00:00+03:00' },
        { status: 'closed', started_at: '2026-10-01T09:00:00+03:00' },
      ],
    }
    const week = summarizeReporting(input, 7, now)
    expect(week.metrics.tasksCreated).toBe(1)
    expect(week.metrics.tasksCompleted).toBe(1)
    expect(week.metrics.completionRate).toBe(100)
    // Overdue and needing-next-step are current state, not windowed:
    // task b is overdue; prospect b has an open task so only... a has a
    // next action, b has an open task -> 0 needing a next step.
    expect(week.metrics.overdueTasks).toBe(1)
    expect(week.metrics.prospectsWithoutNextStep).toBe(0)
    // Triage reconciliation: b has no next action (Triage counts 1) but
    // has an open task, so the KPI excludes it and says so.
    expect(week.metrics.triageNoNextStep).toBe(1)
    expect(week.metrics.prospectsWithOpenTaskNoNextAction).toBe(1)
    expect(week.metrics.outreachDrafts).toBe(1)
    expect(week.metrics.prospectsSaved).toBe(1)
    expect(week.metrics.savedProspects).toBe(2) // archived excluded
    expect(week.activityByType).toEqual([['stage_changed', 1]])
    expect(week.emailCounts).toEqual({ delivered: 1 })
    expect(week.bookings).toEqual({ inRange: 1, byStatus: [['booked', 1]], upcoming: 1 })
    expect(week.sequences?.total).toBe(2)
    expect(week.sequences?.eventsInRange).toBe(1)
    expect(week.chats).toEqual({ inRange: 1, byStatus: [['open', 1]], openNow: 1 })
    expect(week.contacts).toEqual([{ lead_id: 'a' }, { lead_id: 'b' }])

    const quarter = summarizeReporting(input, 90, now)
    expect(quarter.metrics.tasksCreated).toBe(2)
    expect(quarter.metrics.completionRate).toBe(50)
    expect(quarter.metrics.outreachDrafts).toBe(2)
    expect(quarter.emailCounts).toEqual({ delivered: 1, replied: 1 })
    // Breakdowns window with the range, never all-time under a window label:
    expect(week.bookings?.byStatus).toEqual([['booked', 1]])
    expect(quarter.bookings?.byStatus).toEqual([['booked', 1], ['cancelled', 1]])
    expect(week.chats?.byStatus).toEqual([['open', 1]])
    expect(quarter.chats?.byStatus).toEqual([['open', 1], ['closed', 1]])
    expect(week.sequences?.eventsByType).toEqual([['sent', 1]])
  })
})
