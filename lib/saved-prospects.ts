/**
 * Loading a user's saved prospects, paginated, with the Phase 3
 * archive columns when they exist.
 *
 * `saved_leads.archived_at` / `archived_reason` / `merged_into_lead_id`
 * and `created_at` are not in every database yet (migration
 * 202612110002 is file-only until Wilson approves applying it), and
 * selecting a missing column fails the whole query (the 11 Dec
 * dashboard outage). So the full column set is tried first and the
 * loader falls back to the columns that have always existed; archived
 * filtering then simply has nothing to filter.
 */

import type { SupabaseClient } from '@supabase/supabase-js'

export type SavedProspectRow = {
  id: string
  lead_id: string
  place_id?: string | null
  company?: string | null
  industry?: string | null
  location?: string | null
  website?: string | null
  phone?: string | null
  emails?: string[] | null
  contact_links?: unknown
  rating?: number | null
  reviews_count?: number | null
  maps_url?: string | null
  status?: string | null
  notes?: string | null
  created_at?: string | null
  updated_at?: string | null
  archived_at?: string | null
  archived_reason?: string | null
  merged_into_lead_id?: string | null
}

const FULL_COLUMNS = 'id, lead_id, place_id, company, industry, location, website, phone, emails, contact_links, rating, reviews_count, maps_url, status, notes, created_at, updated_at, archived_at, archived_reason, merged_into_lead_id'
const BASE_COLUMNS = 'id, lead_id, place_id, company, industry, location, website, phone, emails, contact_links, rating, reviews_count, maps_url, status, notes, updated_at'

function isMissingColumn(error: { code?: string } | null): boolean {
  return error?.code === '42703' || error?.code === 'PGRST204'
}

export async function loadSavedProspects(
  supabase: SupabaseClient,
  userId: string | string[],
): Promise<{ rows: SavedProspectRow[]; archiveColumnsPresent: boolean }> {
  const pageSize = 1000
  for (const columns of [FULL_COLUMNS, BASE_COLUMNS]) {
    const rows: SavedProspectRow[] = []
    let missing = false
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await supabase
        .from('saved_leads')
        .select(columns)
        .in('user_id', Array.isArray(userId) ? userId : [userId])
        .order('updated_at', { ascending: false })
        .range(offset, offset + pageSize - 1)
      if (error) {
        if (isMissingColumn(error) && columns === FULL_COLUMNS) { missing = true; break }
        throw error
      }
      const page = (data ?? []) as unknown as SavedProspectRow[]
      rows.push(...page)
      if (page.length < pageSize) break
    }
    if (!missing) return { rows, archiveColumnsPresent: columns === FULL_COLUMNS }
  }
  return { rows: [], archiveColumnsPresent: false }
}
