/**
 * Prospect linking for public booking pages (§3.2) and form submissions
 * (§3.3): exact-email dedupe first (Phase 1 rules), otherwise create the
 * prospect — never a duplicate.
 *
 * Identity conventions (see lib/contact-enrichment.ts):
 * - `saved_leads.lead_id` references `leads.id`; tasks, activity_events,
 *   meeting_bookings.prospect_lead_id and form_submissions.prospect_lead_id
 *   all key by `leads.id`.
 * - `contact_enrichment.lead_id` is an FK to `saved_leads.id` (the saved
 *   row), NOT leads.id. The seed below uses the saved row id.
 *
 * A created prospect gets a deterministic place_id
 * (`<source>:<sha256(owner|email)>`) so a repeat booking/submission from
 * the same email upserts the same leads/saved_leads rows instead of
 * duplicating, exactly like the CSV import's `csv:` place_ids. The
 * source and date are labelled on the saved prospect's notes and on the
 * timeline: this is self-reported data, fresher than directory data.
 */

import { createHash } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { isPlaceholderEmail } from '@/lib/email-utils'

export type ProspectLinkInput = {
  /** The user who owns the saved prospect (booking-page / form owner). */
  ownerId: string
  name: string
  email: string
  phone?: string | null
  company?: string | null
  /** Short source key, e.g. 'booking' or 'form'. */
  source: string
  /** Human source label with date, e.g. `Form "Demo request" submitted 11 Dec 2026`. */
  sourceLabel: string
}

export type ProspectLinkResult = {
  /** leads.id — the id tasks/timeline/bookings/submissions key by. */
  leadId: string
  /** saved_leads.id — only for contact_enrichment.lead_id. */
  savedLeadRowId: string
  created: boolean
}

export function normaliseEmail(value: string): string {
  return value.trim().toLowerCase()
}

/** Deterministic place_id for a self-reported prospect; repeat visits match. */
export function selfReportedPlaceId(source: string, ownerId: string, email: string): string {
  const material = `${ownerId}|${normaliseEmail(email)}`
  return `${source}:${createHash('sha256').update(material).digest('hex')}`
}

/**
 * Find the owner's saved prospect whose emails contain this exact email.
 * Returns null when there is none. Placeholder emails never match.
 */
export async function findSavedProspectByEmail(
  service: SupabaseClient,
  ownerId: string,
  email: string,
): Promise<{ id: string; lead_id: string; company: string | null } | null> {
  const normalised = normaliseEmail(email)
  if (!normalised || isPlaceholderEmail(normalised)) return null
  const { data, error } = await service
    .from('saved_leads')
    .select('id, lead_id, company')
    .eq('user_id', ownerId)
    .contains('emails', [normalised])
    .limit(1)
    .maybeSingle()
  if (error) throw error
  return (data as { id: string; lead_id: string; company: string | null } | null) ?? null
}

/**
 * Exact-email match first; otherwise create leads + saved_leads rows
 * (upserted on the deterministic place_id, so a race or a repeat still
 * yields one prospect) and seed the named contact. Never overwrites an
 * existing contact row.
 */
export async function linkOrCreateProspect(
  service: SupabaseClient,
  input: ProspectLinkInput,
): Promise<ProspectLinkResult> {
  const email = normaliseEmail(input.email)
  const existing = await findSavedProspectByEmail(service, input.ownerId, email)
  if (existing) {
    return { leadId: existing.lead_id, savedLeadRowId: existing.id, created: false }
  }

  const placeId = selfReportedPlaceId(input.source, input.ownerId, email)
  const company = (input.company?.trim() || input.name.trim() || email).slice(0, 200)
  const nowIso = new Date().toISOString()

  // saved_leads.lead_id references leads(id): upsert the leads row first
  // and copy its id (the Phase 1 import lesson — never invent a lead id).
  const { data: lead, error: leadError } = await service
    .from('leads')
    .upsert(
      {
        place_id: placeId,
        company,
        industry: 'Business',
        location: null,
        address: null,
        phone: input.phone?.trim() || null,
        website: null,
        emails: [email],
        contact_links: [],
        rating: null,
        reviews_count: 0,
        maps_url: null,
        last_enriched_at: nowIso,
      },
      { onConflict: 'place_id' },
    )
    .select('id')
    .single()
  if (leadError) throw leadError

  const { data: saved, error: savedError } = await service
    .from('saved_leads')
    .upsert(
      {
        user_id: input.ownerId,
        lead_id: lead.id,
        place_id: placeId,
        company,
        industry: 'Business',
        location: null,
        website: null,
        phone: input.phone?.trim() || null,
        emails: [email],
        contact_links: [],
        rating: null,
        reviews_count: 0,
        maps_url: null,
        status: 'new',
        notes: `Source: ${input.sourceLabel}. Self-reported contact details.`,
      },
      { onConflict: 'user_id,place_id' },
    )
    .select('id, lead_id')
    .single()
  if (savedError) throw savedError

  // Seed the named contact only when none exists; contact_enrichment
  // keys by saved_leads.id, not leads.id.
  const { data: contact } = await service
    .from('contact_enrichment')
    .select('lead_id')
    .eq('lead_id', saved.id)
    .eq('user_id', input.ownerId)
    .maybeSingle()
  if (!contact) {
    const { error: contactError } = await service.from('contact_enrichment').insert({
      lead_id: saved.id,
      user_id: input.ownerId,
      contact_name: input.name.trim().slice(0, 120) || null,
      email: isPlaceholderEmail(email) ? null : email,
      phone: input.phone?.trim() || null,
      email_verified: false,
      source: input.source,
      updated_at: nowIso,
    })
    if (contactError) console.error('[prospect-linking] contact seed failed', contactError)
  }

  return { leadId: saved.lead_id as string, savedLeadRowId: saved.id as string, created: true }
}
