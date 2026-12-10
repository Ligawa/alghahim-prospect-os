/**
 * Pure helpers for prospect lists and saved searches (Phase 1 §3.3/§3.4).
 * Kept free of framework/DB imports so they are unit-testable, in the same
 * style as lib/dataset-filters.ts and lib/contacts.ts.
 *
 * Lists are per-user in Phase 1 (plan §3.3/§3.4). A prospect may belong to
 * more than one list. Deleting a list removes only its membership rows —
 * never the prospects themselves. A saved search is a query, not a
 * snapshot: re-running it restores the same query, location and filter set.
 */

import { NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { coerceDatasetFilters, type DatasetFilters } from '@/lib/dataset-filters'

export const LIST_NAME_MAX_LENGTH = 100

/** Validate a list or saved-search name. Returns an error message, or null when valid. */
export function validateListName(name: unknown): string | null {
  if (typeof name !== 'string') return 'A name is required.'
  const trimmed = name.trim()
  if (trimmed.length < 1) return 'A name is required.'
  if (trimmed.length > LIST_NAME_MAX_LENGTH) return `Keep the name to ${LIST_NAME_MAX_LENGTH} characters or fewer.`
  return null
}

/** Trim a name to the stored form (validation must pass first). */
export function normalizeListName(name: string): string {
  return name.trim()
}

/** The member lead ids of one list, in the order they were added. */
export type ListMembers = string[]

export function addListMember(members: ListMembers, leadId: string): { members: ListMembers; added: boolean } {
  // Adding a prospect that is already on the list is a no-op success:
  // the list is unchanged and no duplicate row is created.
  if (members.includes(leadId)) return { members, added: false }
  return { members: [...members, leadId], added: true }
}

export function removeListMember(members: ListMembers, leadId: string): { members: ListMembers; removed: boolean } {
  if (!members.includes(leadId)) return { members, removed: false }
  return { members: members.filter((member) => member !== leadId), removed: true }
}

/**
 * Deleting a list removes the list and its membership rows only. The
 * prospects themselves are untouched — modelled here as the prospect
 * collection being returned unchanged.
 */
export function deleteListKeepsProspects<T>(prospects: T[]): T[] {
  return prospects
}

/** What a saved search stores: the query text plus the location and the §3.2 filter set. */
export type SavedSearchPayload = {
  query: string
  location: string
  filters: DatasetFilters
}

/**
 * The filters column of `saved_searches` holds the §3.2 filter set plus
 * the location, as one JSON object. The query text lives in its own column.
 */
export function buildSavedSearchFilters(payload: SavedSearchPayload): Record<string, unknown> {
  const filters: Record<string, unknown> = { ...payload.filters }
  if (payload.location.trim()) filters.location = payload.location.trim()
  return filters
}

/** Restore a saved search exactly: query, location and the full filter set. */
export function parseSavedSearchFilters(value: unknown): { location: string; filters: DatasetFilters } {
  if (!value || typeof value !== 'object') return { location: '', filters: {} }
  const record = value as Record<string, unknown>
  return {
    location: typeof record.location === 'string' ? record.location : '',
    filters: coerceDatasetFilters(record),
  }
}

/** Serialise a saved search for storage, and restore it, without loss. */
export function roundTripSavedSearch(payload: SavedSearchPayload): SavedSearchPayload {
  const stored = buildSavedSearchFilters(payload)
  const restored = parseSavedSearchFilters(stored)
  return { query: payload.query, location: restored.location, filters: restored.filters }
}

/* ------------------------------------------------------------------ */
/* Server helpers (used by the /api/lists and /api/saved-searches      */
/* routes). Ownership is always checked in code against user_id: a     */
/* list or saved search belonging to someone else reads as 404, never  */
/* as a 403 with details.                                              */
/* ------------------------------------------------------------------ */

export type ProspectListRow = {
  id: string
  user_id: string
  name: string
  description: string | null
  workspace_id: string | null
  created_at: string
  updated_at: string
}

export type SavedSearchRow = {
  id: string
  user_id: string
  name: string
  query: string
  filters: Record<string, unknown>
  created_at: string
  updated_at: string
}

/** Fetch a list by id and return it only when it belongs to `userId`. */
export async function fetchOwnedList(
  service: SupabaseClient,
  userId: string,
  listId: string,
): Promise<ProspectListRow | null> {
  const { data, error } = await service
    .from('prospect_lists')
    .select('id, user_id, name, description, workspace_id, created_at, updated_at')
    .eq('id', listId)
    .maybeSingle()
  if (error || !data) return null
  if ((data as ProspectListRow).user_id !== userId) return null
  return data as ProspectListRow
}

/** Fetch a saved search by id and return it only when it belongs to `userId`. */
export async function fetchOwnedSavedSearch(
  service: SupabaseClient,
  userId: string,
  searchId: string,
): Promise<SavedSearchRow | null> {
  const { data, error } = await service
    .from('saved_searches')
    .select('id, user_id, name, query, filters, created_at, updated_at')
    .eq('id', searchId)
    .maybeSingle()
  if (error || !data) return null
  if ((data as SavedSearchRow).user_id !== userId) return null
  return data as SavedSearchRow
}

/**
 * Honest error for a failed list/search store call. A missing table (the
 * Phase 1 migration has not been applied yet) is a 503 that says so; every
 * other failure is a generic 500 — never a stack trace.
 */
export function listStoreError(error: { code?: string | null }, fallback: string) {
  const missingTable = error.code === '42P01' || error.code === '42703' || error.code === 'PGRST204' || error.code === 'PGRST205'
  return NextResponse.json(
    { error: missingTable ? 'Lists are not set up yet. Apply the Phase 1 lists migration, then try again.' : fallback },
    { status: missingTable ? 503 : 500 },
  )
}

/** The 404 returned for a list or saved search that does not exist or belongs to someone else. */
export function listNotFound(what: 'list' | 'saved search') {
  return NextResponse.json({ error: `This ${what} was not found.` }, { status: 404 })
}
