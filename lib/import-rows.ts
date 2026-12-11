/**
 * Row builders for the CSV import confirm path (Phase 1 §3.5).
 *
 * Root cause of the 11 Dec 2026 live failure ("Import stopped after 0 of
 * 5 new rows were saved"): the import inserted into `saved_leads` with an
 * invented random-UUID `lead_id`. Every other path that creates a
 * saved_leads row (prospect save, directory publish) first upserts a
 * `leads` row and copies its id — `saved_leads.lead_id` references
 * `leads(id)`, so the invented id violated the foreign key and the whole
 * batch insert failed. The import must therefore upsert `leads` first
 * (onConflict place_id, exactly like places search and directory
 * publish) and use the returned lead ids.
 *
 * The leads row shape mirrors lib/directory.ts `leadRowFromListing` and
 * the places-search upsert. `source` is deliberately omitted: the base
 * table predates the repo migrations, its allowed source values cannot
 * be confirmed from code, and omitting lets any column default apply
 * instead of risking a check-constraint rejection on a new value.
 */
import type { NormalisedImportRow } from '@/lib/import-dedupe'

export function importLocation(row: NormalisedImportRow): string | null {
  return [row.city, row.country].filter(Boolean).join(', ') || null
}

/** Row for the `leads` upsert that must precede the saved_leads insert. */
export function buildImportLeadRow(row: NormalisedImportRow, placeId: string, nowIso: string) {
  return {
    place_id: placeId,
    company: row.company,
    industry: row.category || 'Business',
    location: importLocation(row),
    address: importLocation(row),
    phone: row.phone || null,
    website: row.website || null,
    emails: row.email ? [row.email] : [],
    contact_links: row.social ? [row.social] : [],
    rating: null,
    reviews_count: 0,
    maps_url: null,
    last_enriched_at: nowIso,
  }
}

/**
 * Row for `saved_leads`. `leadId` MUST be the id of an existing leads
 * row (from buildImportLeadRow's upsert) — never an invented UUID.
 * Shape mirrors the working prospect-save upsert
 * (app/api/prospects/save/route.ts), including maps_url null rather
 * than ''.
 */
export function buildImportSavedLeadRow(
  row: NormalisedImportRow,
  placeId: string,
  leadId: string,
  userId: string,
) {
  return {
    user_id: userId,
    lead_id: leadId,
    place_id: placeId,
    company: row.company,
    industry: row.category || 'Business',
    location: importLocation(row),
    website: row.website || null,
    phone: row.phone || null,
    emails: row.email ? [row.email] : [],
    contact_links: row.social ? [row.social] : [],
    rating: null,
    reviews_count: 0,
    maps_url: null,
    status: 'new',
  }
}
