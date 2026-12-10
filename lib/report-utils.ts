/**
 * Pure helpers for pipeline reporting. The stage-count math here mirrors the
 * CRM board logic (a contact counts in its outcome stage, defaulting to
 * `new`; deal values sum per stage), so Reports and the board can be checked
 * against each other with the same inputs.
 */

export const REPORT_STAGES = ['new', 'contacted', 'qualified', 'proposal', 'negotiation', 'won', 'lost'] as const

export type ReportContact = { lead_id: string }
export type ReportOutcome = {
  lead_id: string
  stage: string
  deal_value: number | null
  updated_at?: string | null
  created_at?: string | null
}

export type StageSummary = { count: number; value: number }

export function summarizePipeline(
  contacts: ReportContact[],
  outcomes: ReportOutcome[],
): { byStage: Record<string, StageSummary>; pipelineValue: number; hasDealValues: boolean } {
  const outcomesByLead = new Map(outcomes.map((item) => [item.lead_id, item]))
  const byStage: Record<string, StageSummary> = Object.fromEntries(
    REPORT_STAGES.map((stage) => [stage, { count: 0, value: 0 }]),
  )
  let hasDealValues = false
  for (const contact of contacts) {
    const outcome = outcomesByLead.get(contact.lead_id)
    const stage = REPORT_STAGES.includes(outcome?.stage as (typeof REPORT_STAGES)[number])
      ? (outcome!.stage as (typeof REPORT_STAGES)[number])
      : 'new'
    const value = Number(outcome?.deal_value ?? 0)
    if (value > 0) hasDealValues = true
    byStage[stage].count += 1
    byStage[stage].value += value
  }
  const pipelineValue = Object.values(byStage).reduce((total, stage) => total + stage.value, 0)
  return { byStage, pipelineValue, hasDealValues }
}

/** Cutoff instant for a 7 / 30 / 90 day reporting window. */
export function rangeCutoff(rangeDays: 7 | 30 | 90, now = Date.now()): Date {
  return new Date(now - rangeDays * 86400000)
}

/** Keep only rows whose `created_at` (falling back to `updated_at`) is inside the window. */
export function filterRowsByRange<T extends { created_at?: string | null; updated_at?: string | null }>(
  rows: T[],
  rangeDays: 7 | 30 | 90,
  now = Date.now(),
): T[] {
  const cutoff = rangeCutoff(rangeDays, now).getTime()
  return rows.filter((row) => {
    const stamp = row.created_at ?? row.updated_at
    if (!stamp) return false
    const time = Date.parse(stamp)
    return Number.isFinite(time) && time >= cutoff
  })
}

/** Count email events per type inside a reporting window. */
export function countEventsInRange(
  events: { event_type: string; created_at?: string | null }[],
  rangeDays: 7 | 30 | 90,
  now = Date.now(),
): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const event of filterRowsByRange(events, rangeDays, now)) {
    counts[event.event_type] = (counts[event.event_type] ?? 0) + 1
  }
  return counts
}
