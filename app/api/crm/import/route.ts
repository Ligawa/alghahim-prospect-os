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
import { getWorkspaceEntitlements } from '@/lib/entitlements'
import { claimProviderUsage } from '@/lib/provider-quotas'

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

const INSERT_BATCH_SIZE = 100
const LOOKUP_CHUNK = 200
const MAX_HEADER_CELLS = 50
const MAX_CELL_LENGTH = 2000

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

function chunks<T>(values: T[], size = LOOKUP_CHUNK): T[][] {
  const out: T[][] = []
  for (let i = 0; i < values.length; i += size) out.push(values.slice(i, i + size))
  return out
}

/**
 * Build the existing sets from the user's OWN saved_leads only, via
 * targeted indexed lookups on the candidate keys (place_id, emails,
 * phone, company). Security PR-D: the previous version scanned the
 * whole imported_businesses dataset on every import — expensive, and
 * a membership oracle that told any user whether an email/phone/name
 * existed in the 153,799-record dataset. Dataset rows are no longer
 * consulted: importing a business that exists in the dataset but is
 * not saved by this user is simply a new saved prospect, still bound
 * by the plan saved-prospect cap and the daily import-row quota.
 */
async function loadExistingSets(
  service: SupabaseClient,
  userId: string,
  normalised: NormalisedImportRow[],
): Promise<ExistingImportSets> {
  const sets = emptyExistingImportSets()
  const placeIds = [...new Set(normalised.map((row) => buildCsvPlaceId(row)))]
  const emails = [...new Set(normalised.map((row) => row.emailKey).filter(Boolean))]
  const phones = [...new Set(normalised.map((row) => row.phone.trim()).filter(Boolean))]
  const companies = [...new Set(normalised.map((row) => row.company.trim()).filter(Boolean))]

  const queries: Array<PromiseLike<{ data: unknown; error: unknown }>> = []
  const select = 'place_id, company, location, phone, emails'
  for (const chunk of chunks(placeIds)) {
    queries.push(service.from('saved_leads').select(select).eq('user_id', userId).in('place_id', chunk))
  }
  for (const chunk of chunks(emails)) {
    queries.push(service.from('saved_leads').select(select).eq('user_id', userId).overlaps('emails', chunk))
  }
  for (const chunk of chunks(phones)) {
    queries.push(service.from('saved_leads').select(select).eq('user_id', userId).in('phone', chunk))
  }
  for (const chunk of chunks(companies)) {
    queries.push(service.from('saved_leads').select(select).eq('user_id', userId).in('company', chunk))
  }
  const results = await Promise.all(queries)
  const seen = new Set<string>()
  for (const result of results) {
    if (result.error) throw new Error('Could not read saved prospects for import dedupe.')
    for (const saved of (result.data ?? []) as Array<Record<string, unknown>>) {
      const key = `${asString(saved.place_id)}|${asString(saved.company)}|${asString(saved.phone)}`
      if (seen.has(key)) continue
      seen.add(key)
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
  if (header.length > MAX_HEADER_CELLS || rawRows.some((row) => row.length > MAX_HEADER_CELLS || row.some((cell) => cell.length > MAX_CELL_LENGTH))) {
    return importError('Import file has too many columns or oversized cells.', 400)
  }

  const auth = await authorizeWorkspace(workspaceId, { write: true })
  if ('response' in auth) return auth.response

  let preview: ImportPreview
  try {
    const normalised = normaliseImportRows(header, dataRows)
    const existing = await loadExistingSets(auth.service, auth.user.id, normalised)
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

  // Security PR-D: plan saved-prospect cap + atomic daily import-row
  // quota. Repeat imports can no longer grow saved_leads without bound.
  if (toInsert.length > 0) {
    const plan = await getWorkspaceEntitlements(auth.service, workspaceId)
    if (plan.savedLeads !== null) {
      const { count, error: countError } = await auth.service
        .from('saved_leads')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', auth.user.id)
      if (countError) return importError('Could not verify your saved-prospect limit. Please try again.', 503)
      if ((count ?? 0) + toInsert.length > plan.savedLeads) {
        return importError(
          `This import would exceed your ${plan.label} limit of ${plan.savedLeads.toLocaleString()} saved prospects (${(count ?? 0).toLocaleString()} already saved). Upgrade your plan in Billing to import more.`,
          402,
        )
      }
    }
    const claim = await claimProviderUsage(auth.service, workspaceId, 'import', toInsert.length)
    if (!claim.allowed) return claim.response
  }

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
