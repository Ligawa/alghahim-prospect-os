import type { SupabaseClient } from '@supabase/supabase-js'
import { isUuid } from '@/lib/uuid'

/**
 * ID convention for `contact_enrichment` (11 Dec 2026 live FK failure).
 *
 * Despite its name, `contact_enrichment.lead_id` is a foreign key to
 * `saved_leads.id` — the saved-lead ROW id for one user's saved company.
 * It is NOT `leads.id` (also stored as `saved_leads.lead_id`) and it is
 * NOT `saved_leads.place_id`.
 *
 * That distinction is the root cause of the live 23503 failure:
 * `contact_enrichment_lead_id_fkey` rejected every manual contact save
 * and every dataset-contact seed because the code wrote `leads.id`.
 * Every writer and reader must therefore resolve the saved-lead row id
 * server-side and use that value as `contact_enrichment.lead_id`.
 * Other tables (outcomes, tasks, lists, sequence/campaign enrolments)
 * continue to key by `leads.id`; do not change those joins.
 *
 * Writes also go through the service client after workspace
 * authorisation and the saved-lead ownership check: user-client writes
 * to this table fail live (RLS), only columns proven by live reads are
 * written, and insert-or-update is done by explicit lookup rather than
 * an unproven upsert conflict target. `email_verified` is the gate
 * sequence sending checks; no verification timestamp is written because
 * nothing reads one and no migration in this repo defines it.
 */

/**
 * Resolve the `saved_leads.id` row id that `contact_enrichment.lead_id`
 * must contain, from the identity a client/enrolment legitimately holds:
 * `leads.id`, a place id, or (defensively) the saved row id itself.
 * The lookup is always scoped to the owning user. Returns null when the
 * user has not saved that prospect; throws on a database error so API
 * callers can name the failing stage.
 */
export async function resolveSavedLeadRowId(
  client: Pick<SupabaseClient, 'from'>,
  userId: string,
  identity: string,
): Promise<string | null> {
  const columns = isUuid(identity) ? ['lead_id', 'id', 'place_id'] : ['place_id']
  for (const column of columns) {
    const { data, error } = await client
      .from('saved_leads')
      .select('id')
      .eq('user_id', userId)
      .eq(column, identity)
      .limit(1)
    if (error) throw error
    const row = Array.isArray(data) ? data[0] : data
    if (row && typeof row.id === 'string' && row.id) return row.id
  }
  return null
}

export type ContactEnrichmentRow = {
  lead_id: string
  user_id: string
  contact_name: string | null
  job_title: string | null
  email: string | null
  email_verified: boolean
  phone: string | null
  source: string
  updated_at: string
}

export type ContactEnrichmentInput = {
  /** `saved_leads.id` — see the ID convention above. Never `leads.id`. */
  savedLeadId: string
  userId: string
  contactName?: unknown
  jobTitle?: unknown
  email: string | null
  emailVerified: boolean
  consent: boolean
  phone?: unknown
  source?: unknown
}

const optionalText = (value: unknown, limit: number): string | null =>
  typeof value === 'string' ? value.trim().slice(0, limit) || null : null

export function buildContactEnrichmentRow(input: ContactEnrichmentInput, now: string): ContactEnrichmentRow {
  return {
    // FK target is saved_leads.id, despite the column name.
    lead_id: input.savedLeadId,
    user_id: input.userId,
    contact_name: optionalText(input.contactName, 120),
    job_title: optionalText(input.jobTitle, 120),
    email: input.email,
    // Verified only with a recorded consent and an email to verify.
    email_verified: input.emailVerified && input.consent && Boolean(input.email),
    phone: optionalText(input.phone, 80),
    source: optionalText(input.source, 120) ?? 'manual',
    updated_at: now,
  }
}

/** Columns safe to select back — every one is read live elsewhere. */
export const CONTACT_ENRICHMENT_SELECT =
  'lead_id, contact_name, job_title, email, email_verified, phone, source'
