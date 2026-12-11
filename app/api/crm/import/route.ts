import { createHash } from 'node:crypto'
import { NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { authorizeWorkspace } from '@/lib/workspace-authorization'
import {
  MAX_IMPORT_ROWS,
  classifyImportRows,
  confirmedImportRows,
  emptyExistingImportSets,
  normaliseImportRows,
  type ExistingImportSets,
  type ImportPreview,
  type NormalisedImportRow,
} from '@/lib/import-dedupe'
import { buildImportLeadRow, buildImportSavedLeadRow } from '@/lib/import-rows'
import { normalizeCompanyName, normalizePhone } from '@/lib/search-utils'

/**
 * Phase 1 §3.5 — dedupe on CSV import.
 *
 * No CSV import route existed in `main` before this file: the only csv
 * mentions were document uploads (app/api/documents/route.ts). This is
 * therefore the minimal import handler for `saved_leads`, with the dedupe
 * built in — it does not extend any existing import.
 *
 * POST { workspaceId, rows, previewOnly?: true } → preview only, writes
 *   nothing. `rows` is the raw parsed CSV including the header row.
 * POST { workspaceId, rows, confirmed: true, keepProbable?: number[] } →
 *   inserts only confirmed-new rows (+ kept probables) into saved_leads
 *   in batches of 100 and returns the counts.
 *
 * DESIGN DECISION: imported rows have no Google place_id, so a stable
 * place_id is generated as `csv:` + sha256 hex of
 * (normalised company + '|' + city + '|' + normalised phone-or-email).
 * Confirm upserts a `leads` row per imported business first
 * (onConflict place_id, like places search) and copies the returned
 * lead id into saved_leads. The original version invented a random
 * UUID lead_id; that violated the saved_leads.lead_id → leads(id)
 * foreign key and every confirmed import failed live on 11 Dec 2026
 * ("Import stopped after 0 of 5 new rows were saved"). See
 * lib/import-rows.ts. Re-importing the same file detects every row as
 * an exact duplicate via place_id.
 * Nothing is ever auto-deleted or auto-merged.
 */

const IMPORT_SCAN_PAGE_SIZE = 1000
const IMPORT_SCAN_TIMEOUT_MS = 15000
const INSERT_BATCH_SIZE = 100

/** Stable place_id for a CSV row — deterministic, so re-imports match. */
export function buildCsvPlaceId(row: NormalisedImportRow): string {
  const contactKey = row.phoneKey || row.emailKey || ''
  const material = `${normalizeCompanyName(row.company)}|${row.city.trim().toLowerCase()}|${contactKey}`
  return `csv:${createHash('sha256').update(material).digest('hex')}`
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : []
}

function cityFromLocation(location: string): string {
  return location.split(',')[0]?.trim().toLowerCase() ?? ''
}

async function countRows(service: SupabaseClient, table: string, userId?: string): Promise<number> {
  let query = service.from(table).select('id', { count: 'exact', head: true })
  if (userId) query = query.eq('user_id', userId)
  const { count, error } = await query.abortSignal(AbortSignal.timeout(IMPORT_SCAN_TIMEOUT_MS))
  if (error) throw new Error(`Could not count ${table}.`)
  return count ?? 0
}

async function scanTable(
  service: SupabaseClient,
  table: string,
  columns: string,
  total: number,
  userId?: string,
): Promise<Array<Record<string, unknown>>> {
  const rows: Array<Record<string, unknown>> = []
  const pageCount = Math.ceil(total / IMPORT_SCAN_PAGE_SIZE)
  for (let page = 0; page < pageCount; page += 1) {
    let query = service
      .from(table)
      .select(columns)
      .order('id', { ascending: true })
    if (userId) query = query.eq('user_id', userId)
    const { data, error } = await query
      .range(page * IMPORT_SCAN_PAGE_SIZE, (page + 1) * IMPORT_SCAN_PAGE_SIZE - 1)
      .abortSignal(AbortSignal.timeout(IMPORT_SCAN_TIMEOUT_MS))
    if (error) throw new Error(`Could not read ${table}.`)
    rows.push(...((data ?? []) as unknown as Array<Record<string, unknown>>))
  }
  return rows
}

/**
 * Build the existing sets the classifier needs, from both sources:
 * the user's saved_leads and imported_businesses (51,888 rows, so the
 * dataset scan is count-first and paged in 1,000-row pages, like the
 * §3.2 filter-options scan).
 */
async function loadExistingSets(service: SupabaseClient, userId: string): Promise<ExistingImportSets> {
  const sets = emptyExistingImportSets()
  const [savedTotal, datasetTotal] = await Promise.all([
    countRows(service, 'saved_leads', userId),
    countRows(service, 'imported_businesses'),
  ])
  const [savedRows, datasetRows] = await Promise.all([
    scanTable(service, 'saved_leads', 'place_id, company, location, phone, emails', savedTotal, userId),
    scanTable(service, 'imported_businesses', 'dataset_key, business_name, city, email, phone', datasetTotal),
  ])
  for (const saved of savedRows) {
    const placeId = asString(saved.place_id)
    if (placeId) sets.placeIds.add(placeId)
    for (const email of asStringArray(saved.emails)) {
      const lowered = email.trim().toLowerCase()
      if (lowered) sets.emails.add(lowered)
    }
    const phoneKey = normalizePhone(asString(saved.phone))
    if (phoneKey) sets.phones.add(phoneKey)
    const company = asString(saved.company)
    const city = cityFromLocation(asString(saved.location))
    if (company && city) sets.nameCityKeys.add(`${normalizeCompanyName(company)}|${city}`)
  }
  for (const business of datasetRows) {
    const datasetKey = asString(business.dataset_key)
    if (datasetKey) sets.datasetKeys.add(datasetKey)
    const email = asString(business.email).trim().toLowerCase()
    if (email) sets.emails.add(email)
    const phoneKey = normalizePhone(asString(business.phone))
    if (phoneKey) sets.phones.add(phoneKey)
    const company = asString(business.business_name)
    const city = asString(business.city).trim().toLowerCase()
    if (company && city) sets.nameCityKeys.add(`${normalizeCompanyName(company)}|${city}`)
  }
  return sets
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function previewResponse(preview: ImportPreview) {
  return {
    total: preview.total,
    newCount: preview.newCount,
    exactDuplicates: preview.exactDuplicates,
    probableDuplicates: preview.probableDuplicates,
    skippedNoContact: preview.skippedNoContact,
    skippedNoName: preview.skippedNoName,
    skippedInvalid: preview.skippedInvalid,
    rows: preview.rows.map((entry) => ({
      index: entry.index,
      status: entry.status,
      reason: entry.reason,
      company: entry.row.company,
      email: entry.row.email,
      phone: entry.row.phone,
      city: entry.row.city,
      category: entry.row.category,
    })),
  }
}

function importError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status })
}

export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null)
  if (!isRecord(body)) return importError('Import details are required.', 400)

  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId.trim() : ''
  if (!workspaceId) return importError('Workspace id is required.', 400)

  const rawRows = body.rows
  if (
    !Array.isArray(rawRows) ||
    rawRows.length === 0 ||
    !rawRows.every(
      (row): row is string[] => Array.isArray(row) && row.every((cell) => typeof cell === 'string'),
    )
  ) {
    return importError('Rows are required as an array of string arrays, including the header row.', 400)
  }
  const header = rawRows[0]
  const dataRows = rawRows.slice(1)
  if (dataRows.length > MAX_IMPORT_ROWS) {
    return importError(`Import is limited to ${MAX_IMPORT_ROWS.toLocaleString()} rows per file. Split the file and import it in parts.`, 400)
  }

  const auth = await authorizeWorkspace(workspaceId, { write: true })
  if ('response' in auth) return auth.response

  let preview: ImportPreview
  try {
    const existing = await loadExistingSets(auth.service, auth.user.id)
    const normalised = normaliseImportRows(header, dataRows)
    preview = classifyImportRows(normalised, existing, buildCsvPlaceId)
  } catch (reason) {
    console.error('[crm-import] failed to build import preview', reason)
    return importError('The import preview could not be built. Please try again.', 500)
  }

  const previewOnly = body.previewOnly === true
  const confirmed = body.confirmed === true
  if (previewOnly || !confirmed) {
    // Preview only — nothing is written.
    return NextResponse.json({ preview: previewResponse(preview) })
  }

  const keepProbable = Array.isArray(body.keepProbable)
    ? body.keepProbable.filter((value): value is number => typeof value === 'number')
    : []
  const toInsert = confirmedImportRows(preview, keepProbable)
  const skipped = preview.total - toInsert.length

  let inserted = 0
  try {
    for (let start = 0; start < toInsert.length; start += INSERT_BATCH_SIZE) {
      const rows = toInsert.slice(start, start + INSERT_BATCH_SIZE)
      const nowIso = new Date().toISOString()
      // saved_leads.lead_id references leads(id): upsert the leads rows
      // first and copy their ids, exactly like prospect save does.
      const leadRows = rows.map((row) => buildImportLeadRow(row, buildCsvPlaceId(row), nowIso))
      const { data: leads, error: leadError } = await auth.service
        .from('leads')
        .upsert(leadRows, { onConflict: 'place_id' })
        .select('id, place_id')
      if (leadError) throw leadError
      const leadIdByPlaceId = new Map((leads ?? []).map((lead) => [lead.place_id as string, lead.id as string]))
      const batch = rows.map((row) => {
        const placeId = buildCsvPlaceId(row)
        const leadId = leadIdByPlaceId.get(placeId)
        if (!leadId) throw new Error(`Lead row was not created for imported business "${row.company}".`)
        return buildImportSavedLeadRow(row, placeId, leadId, auth.user.id)
      })
      const { error } = await auth.service
        .from('saved_leads')
        .upsert(batch, { onConflict: 'user_id,place_id' })
      if (error) throw error
      inserted += batch.length
    }
  } catch (reason) {
    const detail = reason && typeof reason === 'object'
      ? { code: 'code' in reason ? String((reason as { code?: unknown }).code ?? '') : '', message: reason instanceof Error ? reason.message : String((reason as { message?: unknown }).message ?? '') }
      : { code: '', message: String(reason) }
    console.error('[crm-import] batch insert failed', detail)
    return NextResponse.json(
      {
        error: `Import stopped after ${inserted.toLocaleString()} of ${toInsert.length.toLocaleString()} new rows were saved. The remaining rows were not imported — review the file and try again.`,
        inserted,
        skipped,
        preview: previewResponse(preview),
      },
      { status: 500 },
    )
  }

  return NextResponse.json({
    inserted,
    skipped,
    preview: previewResponse(preview),
  })
}
