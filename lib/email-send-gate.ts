/**
 * One email send gate (security PR-C, 12 Dec 2026).
 *
 * Every outreach email path — outreach draft SMTP, campaigns, Gmail,
 * Outlook/Microsoft and sequences (manual + cron) — must claim through
 * authorizeEmailSend() before the provider call. The gate is
 * fail-closed: suppression lookup errors, missing migration, quota RPC
 * errors and suspended workspaces all block the send.
 *
 * Suppression scoping: manual entries are workspace-scoped (one
 * workspace cannot poison another's outreach); only system records —
 * unsubscribe, hard bounce, complaint — are global.
 * Quota: atomic claim_usage claims (PR-B RPC) for a daily and a
 * rolling-30-day metric, plan-aligned in lib/billing-plans. A claim is
 * consumed even if the provider then fails — conservative by design.
 */
import { normalizeEmail, normalizePhone } from '@/lib/data-hygiene'
import { billingWriteGuard, claimUsage, getWorkspaceEntitlements } from '@/lib/entitlements'

type Service = any

export type EmailGateResult =
  | { allowed: true; recipients: string[]; usedToday: number; used30Days: number; dailyLimit: number; monthlyLimit: number }
  | { allowed: false; status: number; code: 'suppressed' | 'quota' | 'unavailable' | 'suspended' | 'invalid'; error: string; recipients: string[] }

export const GENERIC_EMAIL_DOMAINS = new Set([
  'gmail.com', 'yahoo.com', 'yahoo.co.uk', 'hotmail.com', 'outlook.com',
  'live.com', 'icloud.com', 'aol.com', 'proton.me', 'protonmail.com',
])

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function normalizeRecipients(recipients: (string | null | undefined)[]): string[] {
  return [...new Set(recipients.map((r) => normalizeEmail(r)).filter((r) => EMAIL_RE.test(r)))]
}

export type SuppressionGateRow = {
  email?: string | null
  phone?: string | null
  domain?: string | null
  lead_id?: string | null
  scope?: string | null
  workspace_id?: string | null
}

/** Pure matcher: workspace rows only bind their workspace; global binds all. */
export function findSuppression(
  rows: SuppressionGateRow[],
  input: { workspaceId: string; recipients: string[]; leadId?: string | null; phone?: string | null },
): SuppressionGateRow | null {
  const emails = new Set(input.recipients)
  const domains = new Set(input.recipients.map((r) => r.split('@')[1]).filter(Boolean))
  const phone = normalizePhone(input.phone)
  for (const row of rows) {
    const scope = row.scope ?? 'workspace'
    if (scope !== 'global' && row.workspace_id !== input.workspaceId) continue
    const email = normalizeEmail(row.email)
    if (email && emails.has(email)) return row
    const domain = (row.domain ?? '').trim().toLowerCase().replace(/^www\./, '')
    if (domain && domains.has(domain)) return row
    if (row.lead_id && input.leadId && String(row.lead_id) === String(input.leadId)) return row
    if (phone && normalizePhone(row.phone) === phone) return row
  }
  return null
}

async function loadSuppressions(
  service: Service,
  input: { workspaceId: string; recipients: string[]; leadId?: string | null; phone?: string | null },
): Promise<SuppressionGateRow[]> {
  const domains = [...new Set(input.recipients.map((r) => r.split('@')[1]).filter(Boolean))]
  const filters: string[] = []
  // Targeted lookups only — never a capped full-table scan that could
  // truncate past a suppression (audit: 5,000-row fail-open).
  const queries: Promise<{ data: unknown; error: unknown }>[] = [
    service.from('outreach_suppressions')
      .select('email, phone, domain, lead_id, scope, workspace_id')
      .in('email', input.recipients),
    service.from('outreach_suppressions')
      .select('email, phone, domain, lead_id, scope, workspace_id')
      .in('domain', domains),
  ]
  if (input.leadId) {
    queries.push(service.from('outreach_suppressions')
      .select('email, phone, domain, lead_id, scope, workspace_id')
      .eq('lead_id', String(input.leadId)))
  }
  if (normalizePhone(input.phone)) {
    // Phone matching is last-9-digits; fetch scoped phone rows paginated.
    queries.push((async () => {
      const rows: unknown[] = []
      for (let from = 0; ; from += 1000) {
        const page = await service.from('outreach_suppressions')
          .select('email, phone, domain, lead_id, scope, workspace_id')
          .not('phone', 'is', null)
          .or(`scope.eq.global,workspace_id.eq.${input.workspaceId}`)
          .range(from, from + 999)
        if (page.error) return page
        rows.push(...(page.data ?? []))
        if (!page.data || page.data.length < 1000) break
      }
      return { data: rows, error: null }
    })())
  }
  void filters
  const results = await Promise.all(queries)
  const rows: SuppressionGateRow[] = []
  for (const result of results) {
    if (result.error) throw new Error('suppression lookup failed')
    rows.push(...((result.data as SuppressionGateRow[] | null) ?? []))
  }
  return rows
}

export async function authorizeEmailSend(
  service: Service,
  input: {
    workspaceId: string | null | undefined
    recipients: (string | null | undefined)[]
    leadId?: string | null
    phone?: string | null
    channel: string
  },
): Promise<EmailGateResult> {
  const recipients = normalizeRecipients(input.recipients)
  if (!input.workspaceId) {
    return { allowed: false, status: 403, code: 'invalid', recipients, error: 'A workspace is required before sending email.' }
  }
  if (!recipients.length || recipients.length !== input.recipients.filter(Boolean).length) {
    return { allowed: false, status: 400, code: 'invalid', recipients, error: 'Enter valid recipient email addresses.' }
  }
  const workspaceId = input.workspaceId
  try {
    const suspended = await billingWriteGuard(service, workspaceId)
    if (suspended) {
      return { allowed: false, status: 402, code: 'suspended', recipients, error: 'This workspace is suspended unpaid — email sending is paused until payment in Settings > Billing.' }
    }
    const rows = await loadSuppressions(service, { workspaceId, recipients, leadId: input.leadId, phone: input.phone })
    if (findSuppression(rows, { workspaceId, recipients, leadId: input.leadId, phone: input.phone })) {
      return { allowed: false, status: 403, code: 'suppressed', recipients, error: 'Recipient is on the do-not-contact list — email blocked.' }
    }
    if (input.leadId) {
      const { data: preference, error } = await service.from('contact_preferences')
        .select('email_status').eq('lead_id', String(input.leadId)).maybeSingle()
      if (error) throw new Error('preference lookup failed')
      if (['bounced', 'unsubscribed'].includes(preference?.email_status ?? '')) {
        return { allowed: false, status: 403, code: 'suppressed', recipients, error: 'Recipient has bounced or unsubscribed — email blocked.' }
      }
    }
    const plan = await getWorkspaceEntitlements(service, workspaceId)
    const monthly = await claimUsage(service, workspaceId, 'email_sends_month', recipients.length, plan.emailSendsPerMonth, 30)
    if (monthly.unavailable) {
      return { allowed: false, status: 503, code: 'unavailable', recipients, error: 'Email sending is temporarily unavailable (send-gate migration not applied). Nothing was sent.' }
    }
    if (!monthly.allowed) {
      return { allowed: false, status: 402, code: 'quota', recipients, error: `${plan.label} includes ${plan.emailSendsPerMonth.toLocaleString()} email sends per 30 days and this workspace has used them all. Upgrade in Billing to continue.` }
    }
    const daily = await claimUsage(service, workspaceId, 'email_sends_day', recipients.length, plan.emailSendsPerDay, 1)
    if (daily.unavailable) {
      return { allowed: false, status: 503, code: 'unavailable', recipients, error: 'Email sending is temporarily unavailable (send-gate migration not applied). Nothing was sent.' }
    }
    if (!daily.allowed) {
      return { allowed: false, status: 429, code: 'quota', recipients, error: `Daily email limit reached (${plan.emailSendsPerDay.toLocaleString()}/day on ${plan.label}). Sends resume tomorrow.` }
    }
    return { allowed: true, recipients, usedToday: daily.used, used30Days: monthly.used, dailyLimit: plan.emailSendsPerDay, monthlyLimit: plan.emailSendsPerMonth }
  } catch {
    return { allowed: false, status: 503, code: 'unavailable', recipients, error: 'Email sending is temporarily unavailable — the do-not-contact check could not be completed, so nothing was sent.' }
  }
}

/**
 * Claim a due enrollment for processing (no double-send across manual
 * + cron runs). Fail-closed: RPC error/missing migration = not claimed.
 */
export async function claimEnrollment(
  service: Service,
  table: 'sequence_enrollments' | 'campaign_enrollments',
  enrollmentId: string,
): Promise<{ claimed: boolean; token: string | null }> {
  const token = globalThis.crypto.randomUUID()
  const { data, error } = await service.rpc('claim_due_enrollment', {
    p_table: table, p_id: enrollmentId, p_token: token, p_lease_seconds: 600,
  })
  if (error || data !== true) return { claimed: false, token: null }
  return { claimed: true, token }
}

export async function releaseEnrollmentClaim(
  service: Service,
  table: 'sequence_enrollments' | 'campaign_enrollments',
  enrollmentId: string,
  token: string | null,
) {
  if (!token) return
  await service.from(table)
    .update({ processing_claim_token: null, processing_claimed_at: null })
    .eq('id', enrollmentId).eq('processing_claim_token', token)
}
