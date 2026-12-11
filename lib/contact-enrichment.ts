/**
 * Row shape for `contact_enrichment` writes (11 Dec 2026 live failure).
 *
 * Saving a person contact failed on every attempt ("Unable to save
 * contact details") while reads of the same table worked. The write
 * differed from every proven path in three ways:
 *   1. it went through the user (RLS-bound) client, while the dataset
 *      contact seed — also user-client, also silently failing (Contacts
 *      stayed empty) — suggests RLS blocks authenticated writes here;
 *   2. it included `verified_at`, a column no reader selects and no
 *      migration in this repo defines, so its existence live is
 *      unproven — PostgREST rejects the whole payload if it is absent;
 *   3. it upserted with `onConflict: 'lead_id'`, guessing a unique
 *      constraint shape that is likewise unproven live.
 *
 * The fix writes through the service client (after workspace
 * authorisation and the saved-lead ownership check), with only columns
 * proven to exist by live reads (dashboard/hunter/detail selects), and
 * insert-or-update by explicit lookup instead of a conflict target.
 * `email_verified` is the gate sequence sending checks; nothing reads
 * a verification timestamp, so none is written.
 */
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
  leadId: string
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
    lead_id: input.leadId,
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
