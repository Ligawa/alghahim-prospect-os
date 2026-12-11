/**
 * Lead scoring (Phase 2 plan §3.3).
 * A transparent score (0–100) per saved prospect from facts the system
 * already holds. No hidden factors, no third-party data. The weights below
 * are the plan's defaults — Wilson confirms or changes them (§9 question 6).
 */

export const LEAD_SCORE_WEIGHTS = {
  hasEmail: 20,
  hasWebsite: 10,
  hasNamedContact: 15,
  hasPhone: 10,
  openedSequenceEmail: 15,
  clickedSequenceEmail: 15,
  repliedToSequenceEmail: 15,
} as const

export type LeadScoreFacts = {
  hasEmail: boolean
  hasWebsite: boolean
  hasNamedContact: boolean
  hasPhone: boolean
  openedSequenceEmail: boolean
  clickedSequenceEmail: boolean
  repliedToSequenceEmail: boolean
}

export type LeadScoreBreakdown = {
  label: string
  points: number
  earned: boolean
}[]

export type LeadScore = {
  score: number
  breakdown: LeadScoreBreakdown
}

const FACT_LABELS: { key: keyof LeadScoreFacts; label: string }[] = [
  { key: 'hasEmail', label: 'Has a business email' },
  { key: 'hasWebsite', label: 'Has a website' },
  { key: 'hasNamedContact', label: 'Has a named contact person' },
  { key: 'hasPhone', label: 'Has a phone' },
  { key: 'openedSequenceEmail', label: 'Opened a sequence email' },
  { key: 'clickedSequenceEmail', label: 'Clicked a sequence email' },
  { key: 'repliedToSequenceEmail', label: 'Replied to a sequence email' },
]

/** Score a prospect from its facts. The breakdown shows every part. */
export function scoreProspect(facts: LeadScoreFacts): LeadScore {
  const breakdown: LeadScoreBreakdown = FACT_LABELS.map(({ key, label }) => ({
    label,
    points: LEAD_SCORE_WEIGHTS[key],
    earned: facts[key],
  }))
  const score = breakdown.reduce((sum, part) => sum + (part.earned ? part.points : 0), 0)
  return { score: Math.min(100, score), breakdown }
}

/** Sort queue items by score, highest first; unscored items keep their order. */
export function sortByScore<T extends { leadId: string }>(items: T[], scores: Map<string, number>): T[] {
  return [...items].sort((a, b) => (scores.get(b.leadId) ?? 0) - (scores.get(a.leadId) ?? 0))
}
