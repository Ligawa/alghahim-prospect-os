/**
 * Do-not-contact (suppression) management input handling.
 *
 * The outreach_suppressions table has been live since the
 * market-readiness migration and is honoured by enrol/send checks
 * (lib/outreach-protection), but there was no way to see or manage it
 * (11 Dec 2026 live verify). These helpers normalise and validate
 * entries the same way the protection checks match them, so what a
 * user adds here is exactly what blocks outreach later.
 */
import { normalizeEmail, normalizePhone } from '@/lib/data-hygiene'
import { websiteDomain } from '@/lib/outreach-protection'
import { GENERIC_EMAIL_DOMAINS } from '@/lib/email-send-gate'

export type SuppressionInput = {
  email?: string | null
  phone?: string | null
  domain?: string | null
  reason?: string | null
}

export type NormalizedSuppression = {
  email: string | null
  phone: string | null
  domain: string | null
  reason: string
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const DOMAIN_PATTERN = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/

export function normalizeSuppressionDomain(raw: string | null | undefined): string {
  const value = (raw ?? '').trim().toLowerCase()
  if (!value) return ''
  // Accept a full website URL or a bare domain.
  const domain = websiteDomain(value) || value.replace(/^www\./, '').split(/[/?#:]/)[0]
  return DOMAIN_PATTERN.test(domain) ? domain : ''
}

export function validateSuppressionInput(
  input: SuppressionInput,
): { value: NormalizedSuppression } | { error: string } {
  const email = normalizeEmail(input.email)
  const phoneRaw = (input.phone ?? '').trim()
  const phone = normalizePhone(phoneRaw)
  const domainRaw = (input.domain ?? '').trim()
  const domain = normalizeSuppressionDomain(domainRaw)
  const reason = (input.reason ?? '').trim().slice(0, 300) || 'Added manually — do not contact'

  if (email && !EMAIL_PATTERN.test(email)) {
    return { error: 'Enter a valid email address, or leave the email field empty.' }
  }
  if (phoneRaw && !phone) {
    return { error: 'Enter a phone number with at least 9 digits, or leave the phone field empty.' }
  }
  if (domainRaw && !domain) {
    return { error: 'Enter a valid domain such as example.co.ke, or leave the domain field empty.' }
  }
  if (domain && GENERIC_EMAIL_DOMAINS.has(domain)) {
    return { error: 'Generic mailbox domains (such as gmail.com) cannot be suppressed as a domain — suppress the exact email address instead.' }
  }
  if (!email && !phone && !domain) {
    return { error: 'Add an email, phone number or domain to suppress.' }
  }
  return {
    value: {
      email: email || null,
      // Store the number as entered (trimmed); matching uses last 9 digits.
      phone: phoneRaw || null,
      domain: domain || null,
      reason,
    },
  }
}

export type SuppressionRow = {
  id: string
  email: string | null
  phone: string | null
  domain: string | null
  lead_id?: string | null
  reason: string | null
  created_by?: string | null
  workspace_id?: string | null
  created_at?: string | null
}

/**
 * A workspace may only see/remove suppressions it created. Global
 * opt-outs recorded by other workspaces still block outreach (that is
 * the point of the shared list) but are never listed or removable
 * here — removing someone else's opt-out would re-enable contact
 * they refused.
 */
export function suppressionBelongsTo(
  row: Pick<SuppressionRow, 'created_by' | 'workspace_id'>,
  input: { userId: string; workspaceId: string },
): boolean {
  return row.workspace_id === input.workspaceId || row.created_by === input.userId
}

export function suppressionLabel(row: Pick<SuppressionRow, 'email' | 'phone' | 'domain' | 'lead_id'>): string {
  return row.email || row.domain || row.phone || (row.lead_id ? `Prospect ${row.lead_id}` : 'Suppressed contact')
}
