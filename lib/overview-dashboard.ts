/**
 * Overview dashboard (Phase 3 plan §3.6): ONE fixed dashboard view —
 * no builder, no chart picker (§10 cut).
 *
 * Agreement rule (Phase 0, restated in §3.6): if the dashboard numbers
 * disagree with the board or Reports, the dashboard is wrong. So this
 * module does not invent its own math: pipeline by stage comes from
 * `summarizePipeline` (the Reports/board math) and the forecast from
 * `forecastSummary(forecastDeals(...))` (the Phase 2 forecast math),
 * over the same saved-prospect population. Outreach counts come from
 * `email_events`, the same source Reports' PipelineAnalytics counts.
 * Tasks due/overdue use the task-queue definitions (Africa/Nairobi
 * day). Triage remaining mirrors the triage route (no next step and
 * not archived from triage, plus overdue tasks).
 *
 * Honest coverage (§3.6/§3.7): dataset coverage is counted live from
 * imported_businesses by the overview route and passed in (it was a
 * hardcoded 51,888 / 34.2% / 15.2% constant until 12 Dec 2026, long
 * after the dataset grew past it); null means the live count failed
 * and the UI says so instead of showing a stale figure.
 */

import { forecastDeals, forecastSummary, type ForecastDeal, type ForecastSummary } from '@/lib/deals'
import { summarizePipeline, type StageSummary } from '@/lib/report-utils'

export type DatasetCoverage = { businesses: number; emailPercent: number; namedContactPercent: number }

export type OverviewSavedProspect = {
  id: string
  lead_id: string
  company?: string | null
  emails?: string[] | null
  created_at?: string | null
  updated_at?: string | null
  archived_at?: string | null
}

export type OverviewTask = {
  id: string
  lead_id: string | null
  status: string
  due_at: string | null
}

export type OverviewInput = {
  saved: OverviewSavedProspect[]
  outcomes: (ForecastDeal & { next_action?: string | null })[]
  tasks: OverviewTask[]
  /** email_events rows (sequences + campaigns), same source as Reports. */
  outreachEvents: { event_type: string; created_at?: string | null }[]
  /** contact_enrichment rows; lead_id is the saved_leads row id (PR #40). */
  contacts: { lead_id: string; contact_name?: string | null; email?: string | null }[]
  triageArchivedLeadIds: string[]
  /** Live imported_businesses counts from the route; null if unavailable. */
  datasetCoverage?: DatasetCoverage | null
  now?: Date
}

export type Overview = {
  savedProspects: number
  pipelineByStage: Record<string, StageSummary>
  pipelineValue: number
  hasDealValues: boolean
  forecast: ForecastSummary
  /** Weighted forecast for deals expected to close this month. */
  weightedForecastThisMonth: number
  outreach: { sent: number; opened: number; clicked: number; replied: number }
  tasksDueToday: number
  tasksOverdue: number
  newProspectsThisWeek: number
  triageRemaining: { noNextStep: number; overdueTasks: number; total: number }
  coverage: {
    dataset: DatasetCoverage | null
    savedWithEmailPercent: number
    savedWithNamedContactPercent: number
  }
}

const NAIROBI_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi', year: 'numeric', month: '2-digit', day: '2-digit' })
const OPEN_TASK = (status: string) => !['done', 'completed'].includes(status)

export function buildOverview(input: OverviewInput): Overview {
  const now = input.now ?? new Date()
  // Archived (merged-away) prospects are not counted anywhere on the
  // dashboard — the board excludes them the same way.
  const saved = input.saved.filter((prospect) => !prospect.archived_at)
  const savedLeadIds = saved.map((prospect) => prospect.lead_id)

  const { byStage, pipelineValue, hasDealValues } = summarizePipeline(saved, input.outcomes)
  const forecast = forecastSummary(forecastDeals(savedLeadIds, input.outcomes), now)

  const outreach = { sent: 0, opened: 0, clicked: 0, replied: 0 }
  for (const event of input.outreachEvents) {
    if (event.event_type === 'sent') outreach.sent++
    else if (event.event_type === 'opened') outreach.opened++
    else if (event.event_type === 'clicked') outreach.clicked++
    else if (event.event_type === 'replied') outreach.replied++
  }

  const openTasks = input.tasks.filter((task) => OPEN_TASK(task.status))
  const tasksOverdue = openTasks.filter((task) => task.due_at && new Date(task.due_at) < now).length
  const tasksDueToday = openTasks.filter((task) => {
    if (!task.due_at) return false
    const due = new Date(task.due_at)
    return !Number.isNaN(due.getTime()) && due >= now && NAIROBI_DAY.format(due) === NAIROBI_DAY.format(now)
  }).length

  const weekAgo = now.getTime() - 7 * 86400000
  const newProspectsThisWeek = saved.filter((prospect) => {
    const stamp = prospect.created_at ?? prospect.updated_at
    if (!stamp) return false
    const time = Date.parse(stamp)
    return Number.isFinite(time) && time >= weekAgo
  }).length

  const outcomeByLead = new Map(input.outcomes.map((outcome) => [outcome.lead_id, outcome]))
  const archived = new Set(input.triageArchivedLeadIds)
  const noNextStep = saved.filter((prospect) => {
    const outcome = outcomeByLead.get(prospect.lead_id)
    const hasNextStep = Boolean(outcome?.next_action?.trim() || outcome?.next_action_at)
    return !hasNextStep && !archived.has(prospect.lead_id)
  }).length

  const contactBySavedId = new Map(input.contacts.map((contact) => [contact.lead_id, contact]))
  const withEmail = saved.filter((prospect) =>
    Boolean((prospect.emails ?? []).length || contactBySavedId.get(prospect.id)?.email)).length
  const withNamed = saved.filter((prospect) =>
    Boolean(contactBySavedId.get(prospect.id)?.contact_name?.trim())).length
  const percent = (count: number) => saved.length ? Math.round((count / saved.length) * 1000) / 10 : 0

  return {
    savedProspects: saved.length,
    pipelineByStage: byStage,
    pipelineValue,
    hasDealValues,
    forecast,
    weightedForecastThisMonth: forecast.expectedClosesThisMonth.weightedValue,
    outreach,
    tasksDueToday,
    tasksOverdue,
    newProspectsThisWeek,
    triageRemaining: { noNextStep, overdueTasks: tasksOverdue, total: noNextStep + tasksOverdue },
    coverage: {
      dataset: input.datasetCoverage ?? null,
      savedWithEmailPercent: percent(withEmail),
      savedWithNamedContactPercent: percent(withNamed),
    },
  }
}
