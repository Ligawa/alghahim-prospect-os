/**
 * Data hygiene (Phase 3 plan §3.7): duplicate detection and stale
 * flags over SAVED prospects only. It does not clean the
 * 51,888-business dataset, and it deletes nothing.
 *
 * - Possible duplicates: same normalised business name + same city,
 *   or same email, or same phone (the Phase 1 §3.5 rules). Pairs are
 *   shown side by side with sources and dates; merging is manual only.
 * - Merge: the keeper is retained, the other record is ARCHIVED
 *   (archived_at / archived_reason / merged_into_lead_id — never
 *   deleted, findable and restorable), and its timeline and tasks move
 *   to the keeper. No auto-merge, ever; nothing here runs on a timer.
 * - Stale: "Needs review" when contact details have not been
 *   confirmed or updated in 6 months, or the only source is an old
 *   directory/dataset listing. The flag is a label, not a deletion and
 *   not a re-verification claim.
 */

import { recordActivityEvent } from '@/lib/activity-events'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { SavedProspectRow } from '@/lib/saved-prospects'

export type HygieneProspect = SavedProspectRow & {
  contactName?: string | null
  contactEmail?: string | null
  contactPhone?: string | null
  source?: string | null
  stage?: string | null
}

const NAME_SUFFIXES = new Set(['ltd', 'limited', 'company', 'co', 'inc', 'llc', 'plc', 'the', 'and', '&'])

export function normalizeBusinessName(name: string | null | undefined): string {
  return (name ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((word) => word && !NAME_SUFFIXES.has(word))
    .join(' ')
    .trim()
}

const COUNTRY_SEGMENTS = new Set(['kenya', 'uganda', 'tanzania', 'rwanda', 'ethiopia', 'burundi', 'south sudan'])

/**
 * City segments ("Westlands, Nairobi" → {westlands, nairobi}) for
 * duplicate matching. Country segments are dropped, or every Kenyan
 * business would "share a city" with every other.
 */
export function locationSegments(location: string | null | undefined): Set<string> {
  return new Set((location ?? '')
    .toLowerCase()
    .split(',')
    .map((part) => part.replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim())
    .filter((segment) => segment && !COUNTRY_SEGMENTS.has(segment)))
}

export function normalizeEmail(email: string | null | undefined): string {
  return (email ?? '').trim().toLowerCase()
}

/** Canonical phone: last 9 digits, so +254 7xx… and 07xx… match. */
export function normalizePhone(phone: string | null | undefined): string {
  const digits = (phone ?? '').replace(/\D/g, '')
  return digits.length >= 9 ? digits.slice(-9) : ''
}

function emailsOf(prospect: HygieneProspect): Set<string> {
  const emails = new Set<string>()
  for (const email of prospect.emails ?? []) {
    const normalized = normalizeEmail(email)
    if (normalized) emails.add(normalized)
  }
  const contact = normalizeEmail(prospect.contactEmail)
  if (contact) emails.add(contact)
  return emails
}

function phonesOf(prospect: HygieneProspect): Set<string> {
  const phones = new Set<string>()
  for (const phone of [prospect.phone, prospect.contactPhone]) {
    const normalized = normalizePhone(phone)
    if (normalized) phones.add(normalized)
  }
  return phones
}

export type DuplicatePair = {
  a: HygieneProspect
  b: HygieneProspect
  reasons: string[]
}

/** Possible-duplicate pairs among active (non-archived) saved prospects. */
export function findDuplicatePairs(prospects: HygieneProspect[]): DuplicatePair[] {
  const active = prospects.filter((prospect) => !prospect.archived_at)
  const pairs: DuplicatePair[] = []
  for (let i = 0; i < active.length; i++) {
    for (let j = i + 1; j < active.length; j++) {
      const a = active[i]
      const b = active[j]
      const reasons: string[] = []
      const nameA = normalizeBusinessName(a.company)
      const nameB = normalizeBusinessName(b.company)
      if (nameA && nameA === nameB) {
        const segmentsA = locationSegments(a.location)
        const sharedCity = [...locationSegments(b.location)].some((segment) => segmentsA.has(segment))
        if (sharedCity) reasons.push('Same normalised name and city')
      }
      const emailsA = emailsOf(a)
      if ([...emailsOf(b)].some((email) => emailsA.has(email))) reasons.push('Same email')
      const phonesA = phonesOf(a)
      if ([...phonesOf(b)].some((phone) => phonesA.has(phone))) reasons.push('Same phone')
      if (reasons.length) pairs.push({ a, b, reasons })
    }
  }
  return pairs
}

export const STALE_AFTER_MS = 6 * 30.44 * 86400000 // ~6 months

export type StaleFlag = { needsReview: boolean; reasons: string[] }

/** "Needs review" label (§3.7). A label only — never a deletion. */
export function staleFlag(
  prospect: HygieneProspect & { contactUpdatedAt?: string | null },
  now = new Date(),
): StaleFlag {
  const reasons: string[] = []
  const stamps = [prospect.updated_at, prospect.contactUpdatedAt, prospect.created_at]
    .map((stamp) => (stamp ? Date.parse(stamp) : NaN))
    .filter((time) => Number.isFinite(time))
  const lastConfirmed = stamps.length ? Math.max(...stamps) : null
  if (lastConfirmed === null) {
    reasons.push('No confirmed or updated date on record')
  } else if (now.getTime() - lastConfirmed > STALE_AFTER_MS) {
    reasons.push('Contact details not confirmed or updated in 6 months')
  }
  const source = (prospect.source ?? '').toLowerCase()
  if (/dataset|directory|import/.test(source) &&
    (lastConfirmed === null || now.getTime() - lastConfirmed > STALE_AFTER_MS)) {
    reasons.push('Only source is an old directory/dataset listing')
  }
  return { needsReview: reasons.length > 0, reasons }
}

export type MergeSummary = {
  keeperLeadId: string
  archivedLeadId: string
  tasksMoved: number
  timelineEventsMoved: number
  enrollmentsMoved: number
  enrollmentsPaused: number
  contactMoved: boolean
  dealMoved: boolean
  customValuesMoved: number
}

export class HygieneError extends Error {
  status: number
  constructor(message: string, status = 400) {
    super(message)
    this.status = status
  }
}

async function loadOwned(supabase: SupabaseClient, userId: string, leadId: string): Promise<SavedProspectRow> {
  const full = await supabase
    .from('saved_leads')
    .select('id, lead_id, company, archived_at, merged_into_lead_id')
    .eq('user_id', userId)
    .eq('lead_id', leadId)
    .maybeSingle()
  if (full.error && (full.error.code === '42703' || full.error.code === 'PGRST204')) {
    throw new HygieneError('Merging needs the Phase 3 migration (202612110002) applied first, so the merged-away record can be archived instead of deleted.', 503)
  }
  if (full.error) throw new HygieneError('The prospect could not be loaded.', 500)
  if (!full.data) throw new HygieneError('Save this prospect to your workspace before merging it.', 404)
  return full.data as SavedProspectRow
}

/**
 * Manual merge (§3.7): keeper retained, other archived (never
 * deleted), timeline and tasks move to the keeper. Enrolments move
 * where the keeper is not already enrolled in that sequence (a
 * conflicting enrolment is paused, not deleted). The named contact,
 * deal and custom-field values move only where the keeper has none —
 * nothing of the keeper's is overwritten.
 */
export async function mergeProspects(
  supabase: SupabaseClient,
  input: { userId: string; workspaceId: string; keeperLeadId: string; otherLeadId: string },
): Promise<MergeSummary> {
  const { userId, workspaceId, keeperLeadId, otherLeadId } = input
  if (!keeperLeadId || !otherLeadId || keeperLeadId === otherLeadId) {
    throw new HygieneError('Choose two different prospects and which one to keep.')
  }
  const keeper = await loadOwned(supabase, userId, keeperLeadId)
  const other = await loadOwned(supabase, userId, otherLeadId)
  if (keeper.archived_at) throw new HygieneError('The keeper is archived. Restore it first, or keep the other record.', 409)
  if (other.archived_at) throw new HygieneError('That prospect is already archived.', 409)

  const now = new Date().toISOString()

  const { data: movedTasks, error: taskError } = await supabase
    .from('tasks')
    .update({ lead_id: keeperLeadId, updated_at: now })
    .eq('lead_id', otherLeadId)
    .eq('workspace_id', workspaceId)
    .select('id')
  if (taskError) throw new HygieneError('Tasks could not be moved; nothing was archived.', 500)

  const { data: movedEvents, error: eventError } = await supabase
    .from('activity_events')
    .update({ lead_id: keeperLeadId })
    .eq('lead_id', otherLeadId)
    .select('id')
  if (eventError) throw new HygieneError('The timeline could not be moved; nothing was archived.', 500)

  // Enrolments: move where no conflict, pause conflicting ones.
  let enrollmentsMoved = 0
  let enrollmentsPaused = 0
  const { data: otherEnrollments } = await supabase
    .from('sequence_enrollments')
    .select('id, sequence_id, status')
    .eq('user_id', userId)
    .eq('lead_id', otherLeadId)
  const { data: keeperEnrollments } = await supabase
    .from('sequence_enrollments')
    .select('sequence_id')
    .eq('user_id', userId)
    .eq('lead_id', keeperLeadId)
  const keeperSequences = new Set(((keeperEnrollments ?? []) as { sequence_id: string }[]).map((row) => row.sequence_id))
  for (const enrollment of (otherEnrollments ?? []) as { id: string; sequence_id: string; status: string }[]) {
    if (keeperSequences.has(enrollment.sequence_id)) {
      if (enrollment.status === 'active') {
        await supabase.from('sequence_enrollments')
          .update({ status: 'paused', next_send_at: null, updated_at: now })
          .eq('id', enrollment.id)
        enrollmentsPaused++
      }
    } else {
      const { error } = await supabase.from('sequence_enrollments')
        .update({ lead_id: keeperLeadId, updated_at: now })
        .eq('id', enrollment.id)
      if (!error) enrollmentsMoved++
    }
  }

  // Named contact: contact_enrichment.lead_id is the saved_leads row
  // id (PR #40). Move only when the keeper has no contact row.
  let contactMoved = false
  const { data: keeperContact } = await supabase
    .from('contact_enrichment').select('id').eq('user_id', userId).eq('lead_id', keeper.id).maybeSingle()
  if (!keeperContact) {
    const { data: moved, error } = await supabase
      .from('contact_enrichment')
      .update({ lead_id: keeper.id, updated_at: now })
      .eq('user_id', userId)
      .eq('lead_id', other.id)
      .select('id')
    contactMoved = !error && Boolean(moved?.length)
  }

  // Deal: move only when the keeper has no outcome row.
  let dealMoved = false
  const { data: keeperDeal } = await supabase
    .from('lead_outcomes').select('lead_id').eq('user_id', userId).eq('lead_id', keeperLeadId).maybeSingle()
  if (!keeperDeal) {
    const { data: moved, error } = await supabase
      .from('lead_outcomes')
      .update({ lead_id: keeperLeadId, updated_at: now })
      .eq('user_id', userId)
      .eq('lead_id', otherLeadId)
      .select('lead_id')
    dealMoved = !error && Boolean(moved?.length)
  }

  // Custom-field values: move where the keeper has no value for that field.
  let customValuesMoved = 0
  const { data: otherValues } = await supabase
    .from('custom_field_values')
    .select('id, definition_id')
    .eq('workspace_id', workspaceId)
    .eq('entity_id', otherLeadId)
  const { data: keeperValues } = await supabase
    .from('custom_field_values')
    .select('definition_id')
    .eq('workspace_id', workspaceId)
    .eq('entity_id', keeperLeadId)
  const keeperDefinitions = new Set(((keeperValues ?? []) as { definition_id: string }[]).map((row) => row.definition_id))
  for (const value of (otherValues ?? []) as { id: string; definition_id: string }[]) {
    if (keeperDefinitions.has(value.definition_id)) continue
    const { error } = await supabase.from('custom_field_values')
      .update({ entity_id: keeperLeadId, updated_at: now })
      .eq('id', value.id)
    if (!error) customValuesMoved++
  }

  // Archive the other record — never delete it.
  const { error: archiveError } = await supabase
    .from('saved_leads')
    .update({
      archived_at: now,
      archived_reason: `Merged into ${keeper.company ?? keeperLeadId} on ${now.slice(0, 10)} (manual duplicate merge)`,
      merged_into_lead_id: keeperLeadId,
      updated_at: now,
    })
    .eq('user_id', userId)
    .eq('lead_id', otherLeadId)
  if (archiveError) throw new HygieneError('The duplicate could not be archived; it has not been deleted.', 500)

  // Also hide it from triage/queue through the existing archive.
  await supabase.from('triage_archive').upsert(
    { lead_id: otherLeadId, user_id: userId, reason: `Merged into ${keeper.company ?? keeperLeadId} (duplicate)`, archived_at: now },
    { onConflict: 'lead_id,user_id' },
  )

  await recordActivityEvent(supabase, {
    leadId: keeperLeadId,
    workspaceId,
    eventType: 'duplicate_merged',
    summary: `Merged duplicate "${other.company ?? otherLeadId}" into this record. The duplicate is archived (not deleted) and can be restored from Data hygiene.`,
    actorId: userId,
    details: { archived_lead_id: otherLeadId },
  })

  return {
    keeperLeadId,
    archivedLeadId: otherLeadId,
    tasksMoved: movedTasks?.length ?? 0,
    timelineEventsMoved: movedEvents?.length ?? 0,
    enrollmentsMoved,
    enrollmentsPaused,
    contactMoved,
    dealMoved,
    customValuesMoved,
  }
}

/** Restore an archived (merged-away) prospect. Moved tasks/timeline stay with the keeper. */
export async function restoreProspect(
  supabase: SupabaseClient,
  input: { userId: string; leadId: string },
): Promise<{ restored: true }> {
  const prospect = await loadOwned(supabase, input.userId, input.leadId)
  if (!prospect.archived_at) throw new HygieneError('That prospect is not archived.', 409)
  const { error } = await supabase
    .from('saved_leads')
    .update({ archived_at: null, archived_reason: null, merged_into_lead_id: null, updated_at: new Date().toISOString() })
    .eq('user_id', input.userId)
    .eq('lead_id', input.leadId)
  if (error) throw new HygieneError('The prospect could not be restored.', 500)
  await supabase.from('triage_archive').delete().eq('user_id', input.userId).eq('lead_id', input.leadId)
  await recordActivityEvent(supabase, {
    leadId: input.leadId,
    eventType: 'prospect_restored',
    summary: 'Restored from archive (was merged as a duplicate). Tasks and timeline moved at merge time stay with the keeper.',
    actorId: input.userId,
  })
  return { restored: true }
}
