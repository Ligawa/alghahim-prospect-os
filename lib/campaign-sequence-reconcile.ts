/**
 * Campaigns vs Sequences reconciliation (11 Dec 2026 live check: the
 * same outreach appeared in Campaigns as "Draft, 0 enrolled" while
 * Sequences showed it Active with 5 enrolled and 8 sent).
 *
 * Campaigns and sequences are separate tables; a campaign row created
 * with a sequence's name (the mistaken same-named draft) is a mirror,
 * not the live record. Sequences are the single source of truth for
 * sequence outreach: when a campaign matches a sequence by normalised
 * name in the same workspace, the campaign display carries the
 * sequence's real status/enrolment/send figures and is labelled as
 * managed in Sequences, instead of contradicting it.
 */
export type SequenceSummary = {
  id: string
  name: string
  workspace_id?: string | null
  status: string
  enrolled: number
  sent: number
  steps: number
  description?: string | null
  created_at?: string | null
  updated_at?: string | null
}

export function normalizeOutreachName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ')
}

export function matchSequenceForCampaign<T extends { name: string; workspace_id?: string | null }>(
  campaign: T,
  sequences: SequenceSummary[],
): SequenceSummary | null {
  const target = normalizeOutreachName(campaign.name)
  return sequences.find((sequence) =>
    normalizeOutreachName(sequence.name) === target &&
    (!campaign.workspace_id || !sequence.workspace_id || sequence.workspace_id === campaign.workspace_id),
  ) ?? null
}

export type ReconciledCampaign<T> = T & {
  linkedSequence: SequenceSummary | null
  displayStatus: string
  displaySteps: number
  displayEnrolled: number
  displaySent: number
}

/**
 * Exact mirror: every sequence appears in Campaigns with its real
 * status, step count, enrolment and sends — including drafts with no
 * same-named campaign row (the 11 Dec re-verify gap). Campaigns with
 * no matching sequence keep their own figures.
 */
export function reconcileCampaigns<T extends {
  id?: string
  name: string
  workspace_id?: string | null
  status: string
  campaign_steps?: unknown[]
  campaign_enrollments?: { status: string }[]
}>(
  campaigns: T[],
  sequences: SequenceSummary[],
): ReconciledCampaign<T>[] {
  const matchedSequenceIds = new Set<string>()
  const reconciled = campaigns.map((campaign) => {
    const linkedSequence = matchSequenceForCampaign(campaign, sequences)
    if (linkedSequence) matchedSequenceIds.add(linkedSequence.id)
    return {
      ...campaign,
      linkedSequence,
      displayStatus: linkedSequence ? linkedSequence.status : campaign.status,
      displaySteps: linkedSequence ? linkedSequence.steps : campaign.campaign_steps?.length ?? 0,
      displayEnrolled: linkedSequence ? linkedSequence.enrolled : campaign.campaign_enrollments?.length ?? 0,
      displaySent: linkedSequence
        ? linkedSequence.sent
        : campaign.campaign_enrollments?.filter((item) => item.status !== 'active').length ?? 0,
    }
  })
  for (const sequence of sequences) {
    if (matchedSequenceIds.has(sequence.id)) continue
    reconciled.push({
      id: `sequence:${sequence.id}`,
      workspace_id: sequence.workspace_id ?? null,
      name: sequence.name,
      status: sequence.status,
      channel: 'email',
      description: sequence.description ?? null,
      created_at: sequence.created_at ?? null,
      updated_at: sequence.updated_at ?? null,
      campaign_steps: [],
      campaign_enrollments: [],
      linkedSequence: sequence,
      displayStatus: sequence.status,
      displaySteps: sequence.steps,
      displayEnrolled: sequence.enrolled,
      displaySent: sequence.sent,
    } as unknown as ReconciledCampaign<T>)
  }
  return reconciled
}

/**
 * Count of campaigns as users see them in the mirrored Campaigns view:
 * every campaign row plus every sequence without a same-named campaign
 * row. Admin metrics counted only the raw campaigns table, so Admin
 * showed 2 while Campaigns listed 3 (11 Dec 2026 live verify).
 */
export function mirroredCampaignCount(
  campaigns: { name: string; workspace_id?: string | null; status?: string }[],
  sequences: { id: string; name: string; workspace_id?: string | null; status?: string }[],
): number {
  return reconcileCampaigns(
    campaigns.map((campaign) => ({
      name: campaign.name,
      workspace_id: campaign.workspace_id ?? null,
      status: campaign.status ?? 'draft',
      campaign_steps: [],
      campaign_enrollments: [],
    })),
    sequences.map((sequence) => ({
      id: sequence.id,
      name: sequence.name,
      workspace_id: sequence.workspace_id ?? null,
      status: sequence.status ?? 'draft',
      enrolled: 0,
      sent: 0,
      steps: 0,
    })),
  ).length
}

/** Mirrored campaign counts grouped by workspace, for Admin lists. */
export function mirroredCampaignCountsByWorkspace(
  campaigns: { name: string; workspace_id?: string | null; status?: string }[],
  sequences: { id: string; name: string; workspace_id?: string | null; status?: string }[],
): Record<string, number> {
  const workspaceIds = new Set<string>()
  for (const row of [...campaigns, ...sequences]) {
    if (row.workspace_id) workspaceIds.add(row.workspace_id)
  }
  const counts: Record<string, number> = {}
  for (const workspaceId of workspaceIds) {
    counts[workspaceId] = mirroredCampaignCount(
      campaigns.filter((campaign) => campaign.workspace_id === workspaceId),
      sequences.filter((sequence) => sequence.workspace_id === workspaceId),
    )
  }
  return counts
}
