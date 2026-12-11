/**
 * Dataset cleaning code path (market readiness, Wilson 11 Dec 2026).
 * Canonical categories (~2,925 raw labels → stable set), phone
 * normalisation and quarantine flags for imported_businesses.
 * Pure functions; the admin cleanup route applies them in audited
 * batches. Nothing is deleted — quarantined rows are flagged and
 * excluded from prospecting until reviewed.
 */

const CATEGORY_RULES: [RegExp, string][] = [
  [/dental|dentist|orthodont/i, 'Dental clinic'],
  [/hospital|medical|clinic|health|pharmacy|chemist|laborator/i, 'Hospital & medical'],
  [/primary school|nursery|kindergarten/i, 'Primary school'],
  [/secondary school|high school/i, 'Secondary school'],
  [/school|college|university|training|education|academy|institute/i, 'Education'],
  [/hotel|lodge|resort|guest ?house|accommodation/i, 'Hotel & accommodation'],
  [/restaurant|cafe|coffee|bakery|food|catering/i, 'Restaurant & food'],
  [/safari|tour|travel|trek/i, 'Tours & travel'],
  [/bank|microfinance|sacco|insurance|finance|loan/i, 'Finance & insurance'],
  [/law|advocat|legal/i, 'Legal services'],
  [/real estate|property|realtor/i, 'Real estate'],
  [/construction|building|contractor|hardware/i, 'Construction'],
  [/logistics|transport|freight|shipping|courier/i, 'Logistics & transport'],
  [/agricultur|farm|agro|seed|fertili/i, 'Agriculture'],
  [/software|technology|it services|computer|digital|internet/i, 'Technology'],
  [/retail|shop|store|supermarket|wholesale/i, 'Retail & wholesale'],
  [/manufactur|factory|industr/i, 'Manufacturing'],
  [/ngo|foundation|charity|orphan|church|ministry|mosque/i, 'NGO & faith'],
  [/salon|barber|beauty|spa/i, 'Beauty & personal care'],
  [/garage|auto|motor|vehicle/i, 'Automotive'],
  [/media|marketing|advertis|printing|design/i, 'Media & marketing'],
  [/consult/i, 'Consulting'],
  [/energy|solar|power|petrol|fuel/i, 'Energy'],
  [/security/i, 'Security'],
  [/cleaning|laundry/i, 'Cleaning services'],
]

export function canonicalCategory(category: string | null | undefined, expertise?: string | null): string {
  const haystack = `${category ?? ''} ${expertise ?? ''}`.trim()
  if (!haystack) return 'Other'
  for (const [pattern, label] of CATEGORY_RULES) {
    if (pattern.test(haystack)) return label
  }
  const cleaned = (category ?? '').trim().replace(/\s+/g, ' ')
  return cleaned
    ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1).toLowerCase()
    : 'Other'
}

const COUNTRY_DIAL: Record<string, string> = {
  kenya: '254', uganda: '256', tanzania: '255', rwanda: '250',
  ethiopia: '251', burundi: '257', 'south sudan': '211',
}

/** E.164-ish normalisation; null when the number cannot be trusted. */
export function normalizeDatasetPhone(
  phone: string | null | undefined,
  country?: string | null,
): string | null {
  const digits = (phone ?? '').replace(/\D/g, '')
  if (!digits) return null
  const dial = COUNTRY_DIAL[(country ?? '').trim().toLowerCase()]
  let normalized = digits
  if (digits.startsWith('00')) normalized = digits.slice(2)
  else if (dial && digits.startsWith('0')) normalized = dial + digits.slice(1)
  else if (dial && digits.length === 9) normalized = dial + digits
  if (normalized.length < 10 || normalized.length > 15) return null
  return `+${normalized}`
}

export type DatasetRowLike = {
  business_name?: string | null
  email?: string | null
  phone?: string | null
  website?: string | null
  country?: string | null
  category?: string | null
  expertise?: string | null
  source_url?: string | null
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Quarantine = flag for review, never delete. */
export function quarantineReason(row: DatasetRowLike): string | null {
  const reasons: string[] = []
  if (!row.business_name?.trim()) reasons.push('missing business name')
  const email = row.email?.trim().toLowerCase()
  if (email && !EMAIL_PATTERN.test(email)) reasons.push('invalid email')
  if (email && /@(gamil|gmial|yaho|hotmial)\./.test(email)) reasons.push('likely email typo')
  if (row.phone?.trim() && !normalizeDatasetPhone(row.phone, row.country)) reasons.push('unusable phone')
  if (!email && !row.phone?.trim() && !row.website?.trim()) reasons.push('no contact point')
  if (!row.source_url?.trim()) reasons.push('missing source URL')
  if (/currency.{0,20}clean|ssd.{0,20}solution|black money/i.test(`${row.business_name ?? ''} ${row.expertise ?? ''}`)) {
    reasons.push('flagged scam-pattern listing')
  }
  return reasons.length ? reasons.join('; ') : null
}

export function cleanDatasetRow<T extends DatasetRowLike>(row: T) {
  return {
    category_canonical: canonicalCategory(row.category, row.expertise),
    phone_normalized: normalizeDatasetPhone(row.phone, row.country),
    quarantine_reason: quarantineReason(row),
  }
}

/** TEST-record detection for cleanup tooling (archive, never delete). */
export function isTestRecord(...values: (string | null | undefined)[]): boolean {
  return values.some((value) => /(^|\b)(test|migration test|phase \d (final )?live (test|retest|send check))\b/i.test(value ?? ''))
}
