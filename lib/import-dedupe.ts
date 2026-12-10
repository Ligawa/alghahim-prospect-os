/**
 * Pure helpers for CSV import dedupe (Phase 1 §3.5). Kept free of
 * framework/DB imports so they are unit-testable — same style as
 * lib/search-utils.ts. The CSV parser is also used client-side by
 * components/csv-import.tsx, so this file must never import node-only
 * modules (no node:crypto here — the stable place_id lives in the import
 * route, which is server-only).
 */
import { isPlaceholderEmail } from '@/lib/email-utils'
import { normalizeCompanyName, normalizePhone } from '@/lib/search-utils'

export const MAX_IMPORT_ROWS = 5000
export const MAX_COMPANY_NAME_LENGTH = 200
export const MAX_PHONE_LENGTH = 80

const EMAIL_SHAPE = /^\S+@\S+\.\S+$/

/**
 * Minimal quoted-CSV parser: quoted fields, embedded commas, embedded
 * newlines inside quoted fields, CRLF and LF line endings, and a header
 * row. A leading BOM is stripped. Fully-empty lines are dropped. The
 * first non-empty row is the header; the rest are data rows.
 */
export function parseCsv(text: string): { header: string[]; rows: string[][] } {
  const input = text.replace(/^\uFEFF/, '')
  const rawRows: string[][] = []
  let field = ''
  let row: string[] = []
  let inQuotes = false
  let i = 0
  while (i < input.length) {
    const ch = input[i]
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"'
          i += 2
          continue
        }
        inQuotes = false
        i += 1
        continue
      }
      field += ch
      i += 1
      continue
    }
    if (ch === '"' && field === '') {
      inQuotes = true
      i += 1
      continue
    }
    if (ch === ',') {
      row.push(field)
      field = ''
      i += 1
      continue
    }
    if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && input[i + 1] === '\n') i += 1
      row.push(field)
      field = ''
      rawRows.push(row)
      row = []
      i += 1
      continue
    }
    field += ch
    i += 1
  }
  if (field !== '' || row.length > 0) {
    row.push(field)
    rawRows.push(row)
  }
  const nonEmpty = rawRows.filter((candidate) => candidate.some((cell) => cell.trim() !== ''))
  if (!nonEmpty.length) return { header: [], rows: [] }
  return { header: nonEmpty[0].map((cell) => cell.trim()), rows: nonEmpty.slice(1) }
}

/** A parsed CSV row normalised onto the fields the import cares about. */
export type NormalisedImportRow = {
  /** 0-based index within the data rows (the header is not counted). */
  index: number
  company: string
  email: string
  phone: string
  website: string
  social: string
  city: string
  country: string
  region: string
  locality: string
  category: string
  expertise: string
  contactPerson: string
  sourceUrl: string
  datasetKey: string
  /** Lowercased email, '' when absent. */
  emailKey: string
  /** Phone collapsed with normalizePhone, '' when absent. */
  phoneKey: string
  /** `${normalised company}|${lowercased city}` — the probable-duplicate key. */
  nameCityKey: string
}

type RowField =
  | 'company'
  | 'email'
  | 'phone'
  | 'social'
  | 'country'
  | 'region'
  | 'city'
  | 'locality'
  | 'category'
  | 'expertise'
  | 'website'
  | 'contactPerson'
  | 'sourceUrl'
  | 'datasetKey'

/**
 * Header names matched case-insensitively. Accepts the dataset's 13
 * column names plus a plain "company" fallback and a "dataset_key" column
 * (present when a row is re-exported from imported_businesses).
 */
const HEADER_ALIASES: Record<string, RowField> = {
  'business name': 'company',
  business: 'company',
  company: 'company',
  name: 'company',
  email: 'email',
  'email address': 'email',
  phone: 'phone',
  'phone number': 'phone',
  telephone: 'phone',
  'social media': 'social',
  social: 'social',
  country: 'country',
  region: 'region',
  city: 'city',
  locality: 'locality',
  'business category': 'category',
  category: 'category',
  'area of expertise': 'expertise',
  'what they do': 'expertise',
  expertise: 'expertise',
  website: 'website',
  'contact person': 'contactPerson',
  'source url': 'sourceUrl',
  source: 'sourceUrl',
  dataset_key: 'datasetKey',
  'dataset key': 'datasetKey',
}

function normalizeHeaderCell(cell: string): string {
  return cell.trim().toLowerCase().replace(/_/g, ' ').replace(/\s+/g, ' ')
}

function cleanCell(value: string | undefined): string {
  return (value ?? '').trim()
}

/**
 * Map parsed rows (header + data rows) onto NormalisedImportRow values.
 * Unknown headers are ignored; a missing header leaves that field empty.
 * Empty strings are dropped. Rows are NOT validated here — see
 * cleanImportRow and classifyImportRows.
 */
export function normaliseImportRows(header: string[], rows: string[][]): NormalisedImportRow[] {
  const columnByField = new Map<RowField, number>()
  header.forEach((cell, position) => {
    const field = HEADER_ALIASES[normalizeHeaderCell(cell)]
    if (field && !columnByField.has(field)) columnByField.set(field, position)
  })
  const pick = (row: string[], field: RowField): string => {
    const position = columnByField.get(field)
    return position === undefined ? '' : cleanCell(row[position])
  }
  return rows.map((row, index) => {
    const company = pick(row, 'company')
    const email = pick(row, 'email').toLowerCase()
    const phone = pick(row, 'phone')
    const city = pick(row, 'city')
    return {
      index,
      company,
      email,
      phone,
      website: pick(row, 'website'),
      social: pick(row, 'social'),
      city,
      country: pick(row, 'country'),
      region: pick(row, 'region'),
      locality: pick(row, 'locality'),
      category: pick(row, 'category'),
      expertise: pick(row, 'expertise'),
      contactPerson: pick(row, 'contactPerson'),
      sourceUrl: pick(row, 'sourceUrl'),
      datasetKey: pick(row, 'datasetKey'),
      emailKey: email,
      phoneKey: normalizePhone(phone),
      nameCityKey: `${normalizeCompanyName(company)}|${city.toLowerCase()}`,
    }
  })
}

/** Normalise a bare website value to a full http(s) URL, or '' when invalid. */
export function normalizeWebsiteUrl(value: string): string {
  const trimmed = value.trim()
  if (!trimmed || /\s/.test(trimmed)) return ''
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
  try {
    const url = new URL(candidate)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return ''
    if (!url.hostname) return ''
    return url.href
  } catch {
    return ''
  }
}

/**
 * Validate one normalised row and clean it for storage. Returns an error
 * reason when the row must never be inserted, otherwise the cleaned row.
 * A placeholder email is NOT an error — it is treated as no email
 * (isPlaceholderEmail), so the row is judged on its remaining contact
 * points instead. Company name is required (checked by the classifier,
 * not here) and capped at 200 characters.
 */
export function cleanImportRow(row: NormalisedImportRow): { row: NormalisedImportRow; error: string | null } {
  if (row.company.length > MAX_COMPANY_NAME_LENGTH) {
    return { row, error: `Company name is longer than ${MAX_COMPANY_NAME_LENGTH} characters.` }
  }
  if (row.phone.length > MAX_PHONE_LENGTH) {
    return { row, error: `Phone number is longer than ${MAX_PHONE_LENGTH} characters.` }
  }
  let email = row.email
  if (email) {
    if (!EMAIL_SHAPE.test(email)) return { row, error: 'Email address is not valid.' }
    if (isPlaceholderEmail(email)) email = ''
  }
  let website = row.website
  if (website) {
    website = normalizeWebsiteUrl(website)
    if (!website) return { row, error: 'Website is not a valid http(s) URL.' }
  }
  if (email === row.email && website === row.website) return { row, error: null }
  return { row: { ...row, email, emailKey: email, website }, error: null }
}

export type ImportRowStatus =
  | 'new'
  | 'exact-duplicate'
  | 'probable-duplicate'
  | 'skipped-no-contact'
  | 'skipped-no-name'
  | 'skipped-invalid'

export type ClassifiedImportRow = {
  index: number
  status: ImportRowStatus
  /** Human-readable reason for every status except 'new'. */
  reason: string | null
  row: NormalisedImportRow
}

export type ImportPreview = {
  total: number
  newCount: number
  exactDuplicates: number
  probableDuplicates: number
  skippedNoContact: number
  skippedNoName: number
  skippedInvalid: number
  rows: ClassifiedImportRow[]
}

/** Everything the classifier needs to know about already-stored data. */
export type ExistingImportSets = {
  /** Lowercased emails from saved_leads and imported_businesses. */
  emails: Set<string>
  /** Phones collapsed with normalizePhone, from both sources. */
  phones: Set<string>
  /** dataset_key values from imported_businesses. */
  datasetKeys: Set<string>
  /** place_id values from saved_leads (includes `csv:` ids from past imports). */
  placeIds: Set<string>
  /** `${normalised company}|${lowercased city}` from both sources. */
  nameCityKeys: Set<string>
}

export function emptyExistingImportSets(): ExistingImportSets {
  return { emails: new Set(), phones: new Set(), datasetKeys: new Set(), placeIds: new Set(), nameCityKeys: new Set() }
}

/**
 * Classify normalised rows against the existing sets. Order matters:
 * no company name → invalid → no contact point → exact duplicate →
 * probable duplicate → new. Nothing here deletes or merges an existing
 * row; duplicates are only ever reported, never written.
 *
 * Exact duplicate: email (case-insensitive) OR phone (digits only,
 * Kenyan formats collapsed) OR dataset_key OR the stable `csv:` place_id
 * the row would be stored under. Probable duplicate: same normalised
 * business name + same city, with no exact match. Rows with no contact
 * point at all (no email, phone, website or social link) are skipped —
 * the dataset rule from the 9 Dec build.
 */
export function classifyImportRows(
  rows: NormalisedImportRow[],
  existing: ExistingImportSets,
  placeIdForRow: (row: NormalisedImportRow) => string,
): ImportPreview {
  const classified: ClassifiedImportRow[] = []
  for (const input of rows) {
    if (!input.company) {
      classified.push({ index: input.index, status: 'skipped-no-name', reason: 'No company name.', row: input })
      continue
    }
    const { row, error } = cleanImportRow(input)
    if (error) {
      classified.push({ index: row.index, status: 'skipped-invalid', reason: error, row })
      continue
    }
    if (!row.email && !row.phone && !row.website && !row.social) {
      classified.push({ index: row.index, status: 'skipped-no-contact', reason: 'No email, phone, website or social link.', row })
      continue
    }
    const exactByEmail = row.emailKey ? existing.emails.has(row.emailKey) : false
    const exactByPhone = row.phoneKey ? existing.phones.has(row.phoneKey) : false
    const exactByDatasetKey = row.datasetKey ? existing.datasetKeys.has(row.datasetKey) : false
    const exactByPlaceId = existing.placeIds.has(placeIdForRow(row))
    if (exactByEmail || exactByPhone || exactByDatasetKey || exactByPlaceId) {
      const matched = [
        exactByEmail ? 'email' : '',
        exactByPhone ? 'phone' : '',
        exactByDatasetKey ? 'dataset key' : '',
        exactByPlaceId ? 'previous import' : '',
      ]
        .filter(Boolean)
        .join(', ')
      classified.push({ index: row.index, status: 'exact-duplicate', reason: `Already saved (matched on ${matched}).`, row })
      continue
    }
    if (row.nameCityKey.split('|')[0] && existing.nameCityKeys.has(row.nameCityKey)) {
      classified.push({ index: row.index, status: 'probable-duplicate', reason: 'Same business name and city as a saved business — review before importing.', row })
      continue
    }
    classified.push({ index: row.index, status: 'new', reason: null, row })
  }
  const count = (status: ImportRowStatus) => classified.filter((entry) => entry.status === status).length
  return {
    total: rows.length,
    newCount: count('new'),
    exactDuplicates: count('exact-duplicate'),
    probableDuplicates: count('probable-duplicate'),
    skippedNoContact: count('skipped-no-contact'),
    skippedNoName: count('skipped-no-name'),
    skippedInvalid: count('skipped-invalid'),
    rows: classified,
  }
}

/**
 * The rows a confirmed import would write: every 'new' row plus the
 * probable duplicates the user explicitly chose to keep (by row index).
 * Invalid / skipped / exact-duplicate rows are never returned here.
 */
export function confirmedImportRows(preview: ImportPreview, keepProbable: number[]): NormalisedImportRow[] {
  const kept = new Set(keepProbable)
  return preview.rows
    .filter((entry) => entry.status === 'new' || (entry.status === 'probable-duplicate' && kept.has(entry.index)))
    .map((entry) => entry.row)
}
