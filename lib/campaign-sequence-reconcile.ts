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

export function reconcileCampaigns<T extends { name: string; workspace_id?: string | null; status: string }>(
  campaigns: T[],
  sequences: SequenceSummary[],
): (T & { linkedSequence: SequenceSummary | null; displayStatus: string })[] {
  return campaigns.map((campaign) => {
    const linkedSequence = matchSequenceForCampaign(campaign, sequences)
    return {
      ...campaign,
      linkedSequence,
      displayStatus: linkedSequence ? linkedSequence.status : campaign.status,
    }
  })
}
