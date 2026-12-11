/**
 * Overview dashboard aggregations (11 Dec 2026 widget audit).
 *
 * Wilson's walkthrough found widgets that did not reflect the database:
 * "New prospects" showed 0 while Pipeline analysis showed 176 in New,
 * and "Prospecting by industry" asked him to search despite 176 saved
 * prospects. Root cause: both widgets read `data.leads` — the
 * *discovered* leads for the workspace (`prospect_discoveries`, capped
 * at 100 in the dashboard route) — while the pipeline widgets read the
 * *saved* prospects. Prospects saved by CSV import or from the dataset
 * never pass through discovery, so a workspace with 176 saved prospects
 * and no searches showed 0 / empty. Every widget below therefore
 * aggregates the saved prospects (the same population the board,
 * forecast and Reports count), joined to outcomes by `leads.id` after
 * `normaliseOutcomeLeadIds`.
 */

export const DASHBOARD_STAGES = [
  { id: 'new', label: 'New', color: '#3972e6' },
  { id: 'contacted', label: 'Contacted', color: '#22a88a' },
  { id: 'qualified', label: 'Qualified', color: '#e8ad16' },
  { id: 'proposal', label: 'Proposal', color: '#8f58bd' },
  { id: 'negotiation', label: 'Negotiation', color: '#eb853d' },
  { id: 'won', label: 'Won', color: '#1eaa8b' },
  { id: 'lost', label: 'Lost', color: '#df5c5c' },
] as const

export type DashboardSavedLead = {
  lead_id: string
  company?: string | null
  industry?: string | null
  updated_at?: string | null
}

export type DashboardDeal = {
  lead_id: string
  stage: string
  deal_value: number | null
  updated_at?: string
}

export type DashboardRecord<L extends DashboardSavedLead = DashboardSavedLead, D extends DashboardDeal = DashboardDeal> = {
  lead: L
  deal: D | null
}

export function dashboardRecords<L extends DashboardSavedLead, D extends DashboardDeal>(
  savedLeads: L[],
  outcomes: D[],
): DashboardRecord<L, D>[] {
  const outcomeById = new Map(outcomes.map((deal) => [deal.lead_id, deal]))
  return savedLeads.map((lead) => ({ lead, deal: outcomeById.get(lead.lead_id) ?? null }))
}

export function stageOf(record: DashboardRecord): string {
  const stage = record.deal?.stage ?? 'new'
  return DASHBOARD_STAGES.some((item) => item.id === stage) ? stage : 'new'
}

export function summarizeDashboardWidgets<L extends DashboardSavedLead, D extends DashboardDeal>(
  savedLeads: L[],
  outcomes: D[],
) {
  const records = dashboardRecords(savedLeads, outcomes)
  const byStage = DASHBOARD_STAGES.map((stage) => {
    const matches = records.filter((record) => stageOf(record) === stage.id)
    return {
      ...stage,
      count: matches.length,
      value: matches.reduce((sum, item) => sum + Number(item.deal?.deal_value ?? 0), 0),
    }
  })
  const activeDeals = records.filter((record) => !['won', 'lost'].includes(stageOf(record)))
  const byValueDesc = (a: DashboardRecord<L, D>, b: DashboardRecord<L, D>) =>
    Number(b.deal?.deal_value ?? 0) - Number(a.deal?.deal_value ?? 0)
  const wonDeals = records.filter((record) => stageOf(record) === 'won').sort(byValueDesc)
  const lostDeals = records.filter((record) => stageOf(record) === 'lost').sort(byValueDesc)
  // Top open opportunities: highest deal value first, most recently
  // touched breaking ties (outcome update, else saved-prospect update).
  const recency = (record: DashboardRecord<L, D>) =>
    new Date(record.deal?.updated_at ?? record.lead.updated_at ?? 0).getTime() || 0
  const topOpportunities = [...activeDeals].sort(
    (a, b) => byValueDesc(a, b) || recency(b) - recency(a),
  )
  const valuedDeals = records.filter((record) => Number(record.deal?.deal_value ?? 0) > 0)
  const industryCounts = savedLeads.reduce<Record<string, number>>((counts, lead) => {
    const industry = lead.industry?.trim() || 'Other'
    counts[industry] = (counts[industry] ?? 0) + 1
    return counts
  }, {})
  const topIndustries = Object.entries(industryCounts).sort((a, b) => b[1] - a[1]).slice(0, 5)
  return {
    records,
    byStage,
    activeDeals,
    topOpportunities,
    wonDeals,
    lostDeals,
    valuedDeals,
    /** Prospects still in the New stage — the "New prospects" card. */
    newProspects: byStage.find((stage) => stage.id === 'new')?.count ?? 0,
    pipelineValue: activeDeals.reduce((sum, item) => sum + Number(item.deal?.deal_value ?? 0), 0),
    wonValue: wonDeals.reduce((sum, item) => sum + Number(item.deal?.deal_value ?? 0), 0),
    topIndustries,
  }
}
