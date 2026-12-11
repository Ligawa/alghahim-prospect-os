/**
 * Deal values, stage probabilities and forecasting (Phase 2 plan §3.2).
 *
 * Deals live in `lead_outcomes` (lead_id, stage, deal_value, next_action,
 * next_action_at) — NOT in `crm_deals`, which exists only in the unapplied
 * optional migration 202612090004 and is not used by the app. Phase 2
 * therefore stores the per-deal probability override on `lead_outcomes`
 * (migration 202612110001) and computes forecasts from `lead_outcomes`.
 *
 * Honesty rule (plan §3.2): a deal value is entered by the user, never
 * invented by the system. A deal with no value entered shows "No value
 * set", not KES 0. Forecasts are labelled as forecasts, not revenue.
 *
 * Stage probabilities below are the plan's defaults, mapped onto the app's
 * seven stages (the plan lists a "Demo" stage the app does not have; the
 * app's "Qualified" stage takes its 40%). A per-deal probability overrides
 * the stage default. A workspace-level editor for the defaults is not built
 * in Phase 2 — that is an open follow-up in the PR body.
 */

export const DEAL_STAGES = ['new', 'contacted', 'qualified', 'proposal', 'negotiation', 'won', 'lost'] as const
export type DealStage = (typeof DEAL_STAGES)[number]

export const DEFAULT_STAGE_PROBABILITIES: Record<DealStage, number> = {
  new: 10,
  contacted: 20,
  qualified: 40,
  proposal: 60,
  negotiation: 80,
  won: 100,
  lost: 0,
}

export function isDealStage(value: string): value is DealStage {
  return (DEAL_STAGES as readonly string[]).includes(value)
}

const STAGE_ALIASES: Record<string, DealStage> = {
  negotiations: 'negotiation',
  negotiating: 'negotiation',
  closed_won: 'won',
  closedwon: 'won',
  closed_lost: 'lost',
  closedlost: 'lost',
}

/** Canonical pipeline stage, or null. Accepts labels/aliases users type. */
export function normalizeDealStage(value: unknown): DealStage | null {
  if (typeof value !== 'string') return null
  const key = value.trim().toLowerCase().replace(/[\s-]+/g, '_')
  if (isDealStage(key)) return key
  return STAGE_ALIASES[key] ?? null
}

/** Effective probability: the per-deal override when set, else the stage default. */
export function probabilityFor(stage: string, override?: number | null): number {
  if (override !== null && override !== undefined && Number.isFinite(override)) {
    return Math.min(100, Math.max(0, override))
  }
  return isDealStage(stage) ? DEFAULT_STAGE_PROBABILITIES[stage] : 0
}

/** A deal has a value only when one was entered (null or 0 means not set). */
export function hasDealValue(dealValue: number | null | undefined): boolean {
  return dealValue !== null && dealValue !== undefined && Number(dealValue) > 0
}

export type ForecastDeal = {
  lead_id: string
  stage: string
  deal_value: number | null
  probability?: number | null
  next_action_at?: string | null
}

/**
 * The deal list the forecast counts — the SAME population the CRM board,
 * the sales dashboard and Reports count (see lib/report-utils.ts
 * `summarizePipeline`): one deal per saved prospect. A prospect with a
 * `lead_outcomes` row counts in that row's stage; a prospect without one
 * counts in `new` with no value set, exactly as the board does
 * (`deal?.stage ?? 'new'`). An outcome row for a lead that is no longer
 * saved is dropped, because the board does not show it either, and an
 * outcome in an unknown stage falls back to `new` for the same reason.
 *
 * Before this helper the forecast counted only `lead_outcomes` rows, so
 * with 171 saved prospects and no outcome rows it reported New 0 while
 * the board directly below it showed 171 in New (11 Dec 2026). No
 * `lead_outcomes` row is created when a prospect is saved — only moving a
 * deal in the pipeline creates one — so the forecast must not assume
 * every saved prospect has one.
 */
export function forecastDeals(savedLeadIds: string[], outcomes: ForecastDeal[]): ForecastDeal[] {
  const outcomeByLead = new Map(outcomes.map((outcome) => [outcome.lead_id, outcome]))
  return savedLeadIds.map((lead_id) => {
    const outcome = outcomeByLead.get(lead_id)
    if (outcome) {
      return isDealStage(outcome.stage)
        ? outcome
        : { ...outcome, stage: 'new' as const }
    }
    return { lead_id, stage: 'new' as const, deal_value: null, probability: null, next_action_at: null }
  })
}

export function weightedValue(deal: ForecastDeal): number {
  if (!hasDealValue(deal.deal_value)) return 0
  if (deal.stage === 'won') return Number(deal.deal_value)
  if (deal.stage === 'lost') return 0
  return Number(deal.deal_value) * (probabilityFor(deal.stage, deal.probability) / 100)
}

export type ForecastSummary = {
  openPipelineValue: number
  weightedPipelineValue: number
  dealsWithNoValue: number
  perStage: { stage: DealStage; count: number; totalValue: number; weightedValue: number }[]
  expectedClosesThisMonth: { count: number; weightedValue: number }
  wonThisQuarter: { count: number; value: number }
  lostThisQuarter: { count: number; value: number }
}

function startOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1)
}

function startOfQuarter(date: Date): Date {
  return new Date(date.getFullYear(), Math.floor(date.getMonth() / 3) * 3, 1)
}

/** Forecast from the pipeline's deals. `now` is injectable for tests. */
export function forecastSummary(deals: ForecastDeal[], now = new Date()): ForecastSummary {
  const open = deals.filter((deal) => !['won', 'lost'].includes(deal.stage))
  const monthStart = startOfMonth(now)
  const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 1)
  const quarterStart = startOfQuarter(now)
  const quarterEnd = new Date(quarterStart.getFullYear(), quarterStart.getMonth() + 3, 1)

  const perStage = DEAL_STAGES.map((stage) => {
    const stageDeals = deals.filter((deal) => deal.stage === stage)
    return {
      stage,
      count: stageDeals.length,
      totalValue: stageDeals.reduce((sum, deal) => sum + Number(deal.deal_value ?? 0), 0),
      weightedValue: stageDeals.reduce((sum, deal) => sum + weightedValue(deal), 0),
    }
  })

  const expectedCloses = open.filter((deal) => {
    if (!deal.next_action_at) return false
    const when = new Date(deal.next_action_at)
    return !Number.isNaN(when.getTime()) && when >= monthStart && when < monthEnd
  })
  const wonThisQuarter = deals.filter((deal) => {
    if (deal.stage !== 'won') return false
    if (!deal.next_action_at) return false
    const when = new Date(deal.next_action_at)
    return !Number.isNaN(when.getTime()) && when >= quarterStart && when < quarterEnd
  })
  const lostThisQuarter = deals.filter((deal) => {
    if (deal.stage !== 'lost') return false
    if (!deal.next_action_at) return false
    const when = new Date(deal.next_action_at)
    return !Number.isNaN(when.getTime()) && when >= quarterStart && when < quarterEnd
  })

  return {
    openPipelineValue: open.reduce((sum, deal) => sum + Number(deal.deal_value ?? 0), 0),
    weightedPipelineValue: open.reduce((sum, deal) => sum + weightedValue(deal), 0),
    dealsWithNoValue: deals.filter((deal) => !hasDealValue(deal.deal_value)).length,
    perStage,
    expectedClosesThisMonth: {
      count: expectedCloses.length,
      weightedValue: expectedCloses.reduce((sum, deal) => sum + weightedValue(deal), 0),
    },
    wonThisQuarter: {
      count: wonThisQuarter.length,
      value: wonThisQuarter.reduce((sum, deal) => sum + Number(deal.deal_value ?? 0), 0),
    },
    lostThisQuarter: {
      count: lostThisQuarter.length,
      value: lostThisQuarter.reduce((sum, deal) => sum + Number(deal.deal_value ?? 0), 0),
    },
  }
}
