/**
 * Duplicate-outreach protection (market readiness, Wilson 11 Dec 2026).
 *
 * The same East Africa business must not be pitched by two workspaces,
 * enrolled in two sequences at once, or emailed after opting out.
 * Identity is matched on lead id, email, phone (last 9 digits), website
 * domain and normalised name+city — different saved copies of one
 * business still collide. Suppression and cross-workspace contact are
 * hard blocks; a second sequence in the same workspace is a warning
 * the user must explicitly confirm.
 */
import { normalizeBusinessName, normalizeEmail, normalizePhone, locationSegments } from '@/lib/data-hygiene'

export type OutreachIdentity = {
  leadId: string
  company?: string | null
  emails?: (string | null | undefined)[]
  phone?: string | null
  website?: string | null
  location?: string | null
}

export type ContactedRecord = OutreachIdentity & {
  workspaceId?: string | null
  sequenceId?: string | null
  channel?: string | null
  contactedAt?: string | null
  /** 'sent' = actually contacted; 'enrolled' = in a sequence/campaign. */
  kind: 'sent' | 'enrolled' | 'claimed'
}

export type SuppressionRecord = {
  email?: string | null
  phone?: string | null
  domain?: string | null
  leadId?: string | null
  reason?: string | null
}

export type OutreachBlockReason =
  | 'suppressed'
  | 'already_contacted_other_workspace'
  | 'already_contacted'
  | 'already_in_other_sequence'
  | 'duplicate_in_batch'

export type OutreachDecision = {
  leadId: string
  allowed: boolean
  /** True when only a same-workspace warning applies and confirm overrides. */
  needsConfirmation: boolean
  reasons: OutreachBlockReason[]
  message: string | null
}

export function websiteDomain(website: string | null | undefined): string {
  const raw = (website ?? '').trim().toLowerCase()
  if (!raw) return ''
  const host = raw.replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[/?#:]/)[0]
  return host.includes('.') ? host : ''
}

/** All identity keys for one business; any shared key means same business. */
export function outreachIdentityKeys(identity: OutreachIdentity): Set<string> {
  const keys = new Set<string>()
  if (identity.leadId) keys.add(`lead:${identity.leadId}`)
  for (const email of identity.emails ?? []) {
    const normalized = normalizeEmail(email)
    if (normalized) {
      keys.add(`email:${normalized}`)
      const domain = normalized.split('@')[1]
      // Generic mailbox domains must not merge unrelated businesses.
      if (domain && !GENERIC_EMAIL_DOMAINS.has(domain)) keys.add(`domain:${domain}`)
    }
  }
  const phone = normalizePhone(identity.phone)
  if (phone) keys.add(`phone:${phone}`)
  const domain = websiteDomain(identity.website)
  if (domain) keys.add(`domain:${domain}`)
  const name = normalizeBusinessName(identity.company)
  if (name) {
    const cities = [...locationSegments(identity.location)]
    if (cities.length) for (const city of cities) keys.add(`namecity:${name}|${city}`)
    else keys.add(`name:${name}`)
  }
  return keys
}

const GENERIC_EMAIL_DOMAINS = new Set([
  'gmail.com', 'yahoo.com', 'yahoo.co.uk', 'hotmail.com', 'outlook.com',
  'live.com', 'icloud.com', 'aol.com', 'proton.me', 'protonmail.com',
])

export function suppressionKeys(record: SuppressionRecord): Set<string> {
  const keys = new Set<string>()
  if (record.leadId) keys.add(`lead:${record.leadId}`)
  const email = normalizeEmail(record.email)
  if (email) keys.add(`email:${email}`)
  const phone = normalizePhone(record.phone)
  if (phone) keys.add(`phone:${phone}`)
  const domain = websiteDomain(record.domain) || (record.domain ?? '').trim().toLowerCase()
  if (domain) keys.add(`domain:${domain}`)
  return keys
}

const MESSAGES: Record<OutreachBlockReason, string> = {
  suppressed: 'This business has opted out or is on the suppression list — outreach is blocked.',
  already_contacted_other_workspace: 'Already contacted by another workspace on Prospect OS — blocked to prevent duplicate outreach.',
  already_contacted: 'Already contacted — blocked to prevent duplicate outreach.',
  already_in_other_sequence: 'Already enrolled in another sequence in this workspace.',
  duplicate_in_batch: 'Duplicate of another prospect in this selection.',
}

export function evaluateOutreachCandidates(
  candidates: OutreachIdentity[],
  contacted: ContactedRecord[],
  suppressions: SuppressionRecord[],
  options: { workspaceId?: string | null; sequenceId?: string | null; confirmDuplicates?: boolean } = {},
): OutreachDecision[] {
  const suppressed = new Set<string>()
  for (const record of suppressions) for (const key of suppressionKeys(record)) suppressed.add(key)
  const contactedKeys = contacted.map((record) => ({ record, keys: outreachIdentityKeys(record) }))
  const seenInBatch = new Set<string>()

  return candidates.map((candidate) => {
    const keys = outreachIdentityKeys(candidate)
    const reasons: OutreachBlockReason[] = []
    if ([...keys].some((key) => suppressed.has(key))) reasons.push('suppressed')
    for (const { record, keys: recordKeys } of contactedKeys) {
      if (![...keys].some((key) => recordKeys.has(key))) continue
      const sameSequence = Boolean(options.sequenceId && record.sequenceId === options.sequenceId)
      if (sameSequence) continue
      const otherWorkspace = Boolean(
        options.workspaceId && record.workspaceId && record.workspaceId !== options.workspaceId,
      )
      if (record.kind === 'sent' || record.kind === 'claimed') {
        reasons.push(otherWorkspace ? 'already_contacted_other_workspace' : 'already_contacted')
      } else if (otherWorkspace) {
        reasons.push('already_contacted_other_workspace')
      } else {
        reasons.push('already_in_other_sequence')
      }
    }
    // Lead-id key alone repeats legitimately across batch rows only when
    // the same prospect was selected twice; other keys catch copies.
    const batchKeys = [...keys].filter((key) => !key.startsWith('name:'))
    if (batchKeys.some((key) => seenInBatch.has(key))) reasons.push('duplicate_in_batch')
    for (const key of batchKeys) seenInBatch.add(key)

    const unique = [...new Set(reasons)]
    const hardBlock = unique.some((reason) => reason !== 'already_in_other_sequence')
    const needsConfirmation = !hardBlock && unique.includes('already_in_other_sequence')
    const allowed = !hardBlock && (!needsConfirmation || Boolean(options.confirmDuplicates))
    return {
      leadId: candidate.leadId,
      allowed,
      needsConfirmation,
      reasons: unique,
      message: unique.length ? unique.map((reason) => MESSAGES[reason]).join(' ') : null,
    }
  })
}

type Service = { from: (table: string) => any }

/**
 * Load contacted/suppression evidence for candidate leads from every
 * workspace (service client; only identity keys leave this function,
 * never another workspace's prospect details). Pre-migration tables
 * (outreach_suppressions / outreach_contact_claims) are optional:
 * sequence/campaign events and contact_preferences still protect.
 */
export async function loadOutreachEvidence(
  service: Service,
  leadIds: string[],
  workspaceId?: string | null,
): Promise<{ candidates: OutreachIdentity[]; contacted: ContactedRecord[]; suppressions: SuppressionRecord[] }> {
  const ids = [...new Set(leadIds.filter(Boolean))]
  if (!ids.length) return { candidates: [], contacted: [], suppressions: [] }

  const [{ data: leads }, { data: saved }] = await Promise.all([
    service.from('leads').select('id, company, emails, phone, website, location').in('id', ids),
    service.from('saved_leads').select('lead_id, company, emails, phone, website, location').in('lead_id', ids),
  ])
  const byLead = new Map<string, OutreachIdentity>()
  for (const row of [...(leads ?? []), ...(saved ?? [])]) {
    const leadId = String(row.lead_id ?? row.id)
    const existing = byLead.get(leadId)
    byLead.set(leadId, {
      leadId,
      company: existing?.company ?? row.company ?? null,
      emails: [...(existing?.emails ?? []), ...((row.emails as string[] | null) ?? [])],
      phone: existing?.phone ?? row.phone ?? null,
      website: existing?.website ?? row.website ?? null,
      location: existing?.location ?? row.location ?? null,
    })
  }
  const candidates = ids.map((leadId) => byLead.get(leadId) ?? { leadId })

  // Same business under a different lead id: match saved copies by email.
  const candidateEmails = [...new Set(candidates.flatMap((c) => (c.emails ?? []).map((e) => normalizeEmail(e)).filter(Boolean)))]
  const relatedLeadIds = new Set(ids)
  if (candidateEmails.length) {
    const { data: copies } = await service
      .from('saved_leads').select('lead_id, company, emails, phone, website, location')
      .overlaps('emails', candidateEmails).limit(500)
    for (const copy of copies ?? []) relatedLeadIds.add(String(copy.lead_id))
  }
  const related = [...relatedLeadIds]

  const [enrollments, sentEvents, campaignEnrollments, preferences, suppressions, claims] = await Promise.all([
    service.from('sequence_enrollments').select('lead_id, sequence_id, status').in('lead_id', related),
    service.from('sequence_events').select('lead_id, sequence_id, created_at').in('lead_id', related).eq('event_type', 'sent'),
    service.from('campaign_enrollments').select('lead_id, campaign_id, status').in('lead_id', related),
    service.from('contact_preferences').select('lead_id, email_status, sms_status').in('lead_id', related),
    (async () => {
      const rows: any[] = []
      for (let from = 0; ; from += 1000) {
        let query = service.from('outreach_suppressions').select('email, phone, domain, lead_id, reason, scope, workspace_id')
        query = workspaceId ? query.or(`scope.eq.global,workspace_id.eq.${workspaceId}`) : query.eq('scope', 'global')
        const page = await query.range(from, from + 999)
        if (page.error) return page
        rows.push(...(page.data ?? []))
        if (!page.data || page.data.length < 1000) break
      }
      return { data: rows, error: null }
    })(),
    (async () => {
      const rows: any[] = []
      for (let from = 0; ; from += 1000) {
        const page = await service.from('outreach_contact_claims').select('lead_id, workspace_id, sequence_id, email, phone, domain, company, location, first_contacted_at').range(from, from + 999)
        if (page.error) return page
        rows.push(...(page.data ?? []))
        if (!page.data || page.data.length < 1000) break
      }
      return { data: rows, error: null }
    })(),
  ])

  if (suppressions.error || claims.error || enrollments.error || sentEvents.error || campaignEnrollments.error || preferences.error) {
    throw new Error('Outreach protection evidence unavailable')
  }
  const sequenceIds = [...new Set([
    ...(enrollments.data ?? []).map((r: any) => r.sequence_id),
    ...(sentEvents.data ?? []).map((r: any) => r.sequence_id),
  ])]
  const campaignIds = [...new Set((campaignEnrollments.data ?? []).map((r: any) => r.campaign_id))]
  const [{ data: sequences }, { data: campaigns }] = await Promise.all([
    sequenceIds.length
      ? service.from('sequences').select('id, workspace_id').in('id', sequenceIds)
      : Promise.resolve({ data: [] }),
    campaignIds.length
      ? service.from('campaigns').select('id, workspace_id').in('id', campaignIds)
      : Promise.resolve({ data: [] }),
  ])
  const sequenceWorkspace = new Map((sequences ?? []).map((s: any) => [s.id, s.workspace_id]))
  const campaignWorkspace = new Map((campaigns ?? []).map((c: any) => [c.id, c.workspace_id]))
  const identityFor = (leadId: string): OutreachIdentity =>
    byLead.get(leadId) ?? candidates.find((c) => c.leadId === leadId) ?? { leadId }

  const contacted: ContactedRecord[] = [
    ...(sentEvents.data ?? []).map((row: any) => ({
      ...identityFor(String(row.lead_id)),
      leadId: String(row.lead_id),
      workspaceId: sequenceWorkspace.get(row.sequence_id) ?? null,
      sequenceId: row.sequence_id,
      contactedAt: row.created_at,
      kind: 'sent' as const,
    })),
    ...(enrollments.data ?? [])
      .filter((row: any) => ['active', 'paused'].includes(row.status))
      .map((row: any) => ({
        ...identityFor(String(row.lead_id)),
        leadId: String(row.lead_id),
        workspaceId: sequenceWorkspace.get(row.sequence_id) ?? null,
        sequenceId: row.sequence_id,
        kind: 'enrolled' as const,
      })),
    ...(campaignEnrollments.data ?? [])
      .filter((row: any) => row.status === 'active')
      .map((row: any) => ({
        ...identityFor(String(row.lead_id)),
        leadId: String(row.lead_id),
        workspaceId: campaignWorkspace.get(row.campaign_id) ?? null,
        sequenceId: null,
        kind: 'enrolled' as const,
      })),
    ...(claims.data ?? []).map((row: any) => ({
      leadId: String(row.lead_id ?? ''),
      company: row.company ?? null,
      emails: row.email ? [row.email] : [],
      phone: row.phone ?? null,
      website: row.domain ?? null,
      location: row.location ?? null,
      workspaceId: row.workspace_id ?? null,
      sequenceId: row.sequence_id ?? null,
      contactedAt: row.first_contacted_at ?? null,
      kind: 'claimed' as const,
    })),
  ]

  const suppressionRows: SuppressionRecord[] = [
    ...(preferences.data ?? [])
      .filter((row: any) => ['unsubscribed', 'bounced'].includes(row.email_status) || row.sms_status === 'opted_out')
      .map((row: any) => ({ leadId: String(row.lead_id), reason: row.email_status ?? row.sms_status })),
    ...(suppressions.data ?? []),
  ]

  return { candidates, contacted, suppressions: suppressionRows }
}

export async function checkOutreachProtection(
  service: Service,
  input: { leadIds: string[]; workspaceId?: string | null; sequenceId?: string | null; confirmDuplicates?: boolean },
): Promise<OutreachDecision[]> {
  const evidence = await loadOutreachEvidence(service, input.leadIds, input.workspaceId)
  return evaluateOutreachCandidates(evidence.candidates, evidence.contacted, evidence.suppressions, input)
}

/** Record first contact so other workspaces are blocked (best effort). */
export async function recordOutreachClaim(
  service: Service,
  input: OutreachIdentity & { workspaceId?: string | null; sequenceId?: string | null },
): Promise<void> {
  const email = (input.emails ?? []).map((e) => normalizeEmail(e)).find(Boolean) ?? null
  const domain = websiteDomain(input.website) || (email ? email.split('@')[1] : null)
  const identityKey = email ? `email:${email}` : domain ? `domain:${domain}` : `lead:${input.leadId}`
  await service.from('outreach_contact_claims').upsert({
    identity_key: identityKey,
    lead_id: input.leadId,
    workspace_id: input.workspaceId ?? null,
    sequence_id: input.sequenceId ?? null,
    email,
    phone: input.phone ?? null,
    domain,
    company: input.company ?? null,
    location: input.location ?? null,
    first_contacted_at: new Date().toISOString(),
  }, { onConflict: 'identity_key', ignoreDuplicates: true })
}
