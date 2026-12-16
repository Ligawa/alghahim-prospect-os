import { describe, expect, it } from 'vitest'
import { buildOverview } from '@/lib/overview-dashboard'
import { summarizePipeline } from '@/lib/report-utils'
import { forecastDeals, forecastSummary } from '@/lib/deals'
import { normaliseOutcomeLeadIds } from '@/lib/lead-outcomes'

const now = new Date('2026-12-11T09:00:00+03:00')

const saved = [
  { id: 'saved-1', lead_id: 'lead-1', company: 'Alpha', emails: ['a@alpha.example'], created_at: '2026-12-10T09:00:00+03:00', updated_at: '2026-12-10T09:00:00+03:00' },
  { id: 'saved-2', lead_id: 'lead-2', company: 'Beta', emails: [], created_at: '2026-11-01T09:00:00+03:00', updated_at: '2026-11-01T09:00:00+03:00' },
  { id: 'saved-3', lead_id: 'lead-3', company: 'Gamma', emails: ['g@gamma.example'], created_at: '2026-12-11T08:00:00+03:00', updated_at: '2026-12-11T08:00:00+03:00' },
  // Merged-away duplicate: archived, must not be counted anywhere.
  { id: 'saved-4', lead_id: 'lead-4', company: 'Alpha (duplicate)', emails: [], created_at: '2026-12-10T09:00:00+03:00', updated_at: '2026-12-10T09:00:00+03:00', archived_at: '2026-12-11T08:30:00+03:00' },
]
const outcomes = [
  { lead_id: 'lead-1', stage: 'proposal', deal_value: 100000, probability: null, next_action: 'Send proposal', next_action_at: '2026-12-20T09:00:00+03:00' },
  { lead_id: 'lead-3', stage: 'won', deal_value: 50000, probability: null, next_action: null, next_action_at: '2026-12-05T09:00:00+03:00' },
  // Outcome for a lead that is no longer saved: board drops it, so must we.
  { lead_id: 'lead-gone', stage: 'negotiation', deal_value: 999999, probability: null, next_action: null, next_action_at: null },
]
const tasks = [
  { id: 't1', lead_id: 'lead-1', status: 'todo', due_at: '2026-12-11T15:00:00+03:00' },
  { id: 't2', lead_id: 'lead-2', status: 'todo', due_at: '2026-12-09T15:00:00+03:00' },
  { id: 't3', lead_id: 'lead-2', status: 'completed', due_at: '2026-12-09T15:00:00+03:00' },
]
const outreachEvents = [
  { event_type: 'sent' }, { event_type: 'sent' }, { event_type: 'opened' },
  { event_type: 'clicked' }, { event_type: 'replied' }, { event_type: 'delivered' },
]
// contact_enrichment.lead_id is the saved_leads row id (PR #40).
const contacts = [
  { lead_id: 'saved-1', contact_name: 'Anne Example', email: 'anne@alpha.example' },
  { lead_id: 'saved-2', contact_name: null, email: null },
]

function overview() {
  return buildOverview({ saved, outcomes, tasks, outreachEvents, contacts, triageArchivedLeadIds: [], now })
}

describe('overview dashboard agreement (§3.6: dashboard wrong if it disagrees)', () => {
  it('pipeline by stage and value match Reports/board math on the same population', () => {
    const active = saved.filter((prospect) => !prospect.archived_at)
    const reports = summarizePipeline(active, outcomes)
    const result = overview()
    expect(result.pipelineByStage).toEqual(reports.byStage)
    expect(result.pipelineValue).toBe(reports.pipelineValue)
    expect(result.pipelineByStage.new.count).toBe(1) // Beta, no outcome row
    expect(result.pipelineByStage.proposal).toEqual({ count: 1, value: 100000 })
    expect(result.savedProspects).toBe(3) // archived duplicate excluded
  })

  it('outcomes keyed by saved_leads.id join after normalisation (embedded Reporting overview)', () => {
    // Regression 16 Dec 2026: analytics/overview passed raw outcomes to
    // buildOverview, so saved-row-keyed outcomes never joined and the
    // embedded overview showed every prospect New / no value.
    const rowKeyed = outcomes.map((outcome) => {
      const row = saved.find((prospect) => prospect.lead_id === outcome.lead_id)
      return row ? { ...outcome, lead_id: row.id } : outcome
    })
    const result = buildOverview({ saved, outcomes: normaliseOutcomeLeadIds(rowKeyed, saved), tasks, outreachEvents, contacts, triageArchivedLeadIds: [], now })
    expect(result.pipelineByStage).toEqual(overview().pipelineByStage)
    expect(result.pipelineValue).toBe(overview().pipelineValue)
    expect(result.pipelineByStage.new.count).toBe(1)
  })

  it('forecast matches the Phase 2 forecast math', () => {
    const activeIds = saved.filter((prospect) => !prospect.archived_at).map((prospect) => prospect.lead_id)
    const forecast = forecastSummary(forecastDeals(activeIds, outcomes), now)
    const result = overview()
    expect(result.forecast).toEqual(forecast)
    // Proposal 100,000 at 60% expected this month.
    expect(result.weightedForecastThisMonth).toBe(60000)
  })

  it('outreach, tasks, new-this-week and triage counts', () => {
    const result = overview()
    expect(result.outreach).toEqual({ sent: 2, opened: 1, clicked: 1, replied: 1 })
    expect(result.tasksDueToday).toBe(1)
    expect(result.tasksOverdue).toBe(1)
    expect(result.newProspectsThisWeek).toBe(2)
    // Beta has no next step; Alpha has one; Gamma won with a date.
    expect(result.triageRemaining.noNextStep).toBe(1)
    expect(result.triageRemaining.total).toBe(2)
  })

  it('coverage is workspace-only: no dataset size is exposed to users', () => {
    const result = overview()
    expect(result.coverage).not.toHaveProperty('dataset')
    expect(result.coverage.savedWithEmailPercent).toBe(66.7)
    expect(result.coverage.savedWithNamedContactPercent).toBe(33.3)
  })
})
