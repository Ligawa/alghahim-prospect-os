import type { SupabaseClient } from '@supabase/supabase-js'
import { claimUsage, type Entitlements } from '@/lib/entitlements'

/**
 * Dataset anti-exfiltration (security PR-B, 12 Dec 2026).
 *
 * Search results are masked: business identity/location/website are
 * visible for qualification, but phone, email, named contact and contact
 * links are withheld until the workspace reveals (or saves) that record.
 * Each distinct record revealed counts once per workspace against the
 * plan's daily reveal cap (free 25 / Starter 100 / Growth 500 /
 * Professional 2,000 — far below the 153,799-record dataset), claimed
 * atomically and fail-closed via claim_usage. Re-revealing a record the
 * workspace already revealed (or saved) is free.
 */

export function maskPhone(phone: string | null | undefined): string {
  const digits = String(phone ?? '').replace(/\D/g, '')
  if (!digits) return ''
  return `+${digits.slice(0, 3)} ••• ••• ${digits.slice(-2)}`
}

export type MaskablePlace = {
  phone?: string | null
  emails?: string[] | null
  contactLinks?: string[] | null
  contact_links?: string[] | null
  contactPerson?: string | null
  [key: string]: unknown
}

/** Strip contact details from a search/dashboard/detail record. */
export function maskPlaceContact<T extends MaskablePlace>(place: T): Omit<T, 'phone'|'emails'|'contactLinks'|'contact_links'|'contactPerson'> & { phone: string; emails: string[]; contactLinks: string[]; contact_links: string[]; contactPerson: null; contactMasked: true; hasPhone: boolean; hasEmail: boolean; hasContactPerson: boolean } {
  const emails = Array.isArray(place.emails) ? place.emails : []
  return {
    ...place,
    phone: maskPhone(place.phone),
    emails: [] as string[],
    contactLinks: [] as string[],
    contact_links: [] as string[],
    contactPerson: null,
    contactMasked: true,
    hasPhone: Boolean(place.phone),
    hasEmail: emails.length > 0,
    hasContactPerson: Boolean(place.contactPerson),
  }
}

export type RevealResult =
  | { ok: true; alreadyRevealed: boolean; used: number; limit: number }
  | { ok: false; reason: 'limit' | 'unavailable'; used: number; limit: number }

/**
 * Claim one distinct-record reveal for a workspace. Idempotent per
 * (workspace, place): the dataset_reveals unique row is inserted first;
 * only a genuinely new row consumes quota, and if the quota claim then
 * fails the row is removed so a later retry can succeed.
 */
export async function claimDatasetReveal(
  service: SupabaseClient,
  workspaceId: string,
  userId: string,
  placeId: string,
  plan: Entitlements,
): Promise<RevealResult> {
  const limit = plan.revealsPerDay
  const { data: existing, error: existingError } = await service
    .from('dataset_reveals').select('id').eq('workspace_id', workspaceId).eq('place_id', placeId).maybeSingle()
  if (existingError) return { ok: false, reason: 'unavailable', used: limit, limit }
  if (existing) return { ok: true, alreadyRevealed: true, used: 0, limit }

  const { data: inserted, error: insertError } = await service
    .from('dataset_reveals')
    .insert({ workspace_id: workspaceId, user_id: userId, place_id: placeId })
    .select('id').single()
  if (insertError || !inserted) {
    // Unique-violation race: another request revealed it first.
    const { data: raced } = await service
      .from('dataset_reveals').select('id').eq('workspace_id', workspaceId).eq('place_id', placeId).maybeSingle()
    if (raced) return { ok: true, alreadyRevealed: true, used: 0, limit }
    return { ok: false, reason: 'unavailable', used: limit, limit }
  }

  const claim = await claimUsage(service, workspaceId, 'dataset_reveals', 1, limit, 1)
  if (!claim.allowed) {
    await service.from('dataset_reveals').delete().eq('id', inserted.id)
    return { ok: false, reason: claim.unavailable ? 'unavailable' : 'limit', used: claim.used, limit }
  }

  // Anomaly hook: near-cap reveal volume alerts the workspace Slack
  // channel (existing integration) so scraping is visible same-day.
  if (claim.used >= Math.ceil(limit * 0.8)) {
    try {
      const { sendSlackAlert } = await import('@/lib/slack-server')
      await sendSlackAlert(service as never, workspaceId, 'lead',
        `Dataset reveal usage is at ${claim.used}/${limit} today. If this is not your team prospecting, review workspace members.`)
    } catch { /* best-effort */ }
  }
  return { ok: true, alreadyRevealed: false, used: claim.used, limit }
}
