import { createHash } from 'node:crypto'
import { NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  billingWriteGuard,
  claimUsage,
  getWorkspaceEntitlements,
  upgradeRequired,
  type UsageMetric,
} from '@/lib/entitlements'

/**
 * Security PR-D: one atomic, fail-closed quota gate for every paid
 * provider (Twilio, Hunter, AI, Bird SMS, CSV import, PayHero STK).
 * Claims go through the claim_usage RPC (advisory-lock serialised), so
 * parallel requests cannot race past a plan limit, and a missing
 * migration blocks the provider call instead of falling open.
 */

type Service = SupabaseClient

export type ProviderKind = 'ai' | 'hunter' | 'twilio' | 'sms' | 'import' | 'payhero_stk'

const PROVIDER_LIMITS: Record<ProviderKind, { metric: UsageMetric; windowDays: number; label: string; limit: (plan: Awaited<ReturnType<typeof getWorkspaceEntitlements>>) => number }> = {
  ai: { metric: 'ai_requests', windowDays: 1, label: 'AI generations', limit: (plan) => plan.aiRequestsPerDay },
  hunter: { metric: 'hunter_lookups', windowDays: 1, label: 'Hunter lookups', limit: (plan) => plan.hunterLookupsPerDay },
  twilio: { metric: 'twilio_calls', windowDays: 1, label: 'outbound calls', limit: (plan) => plan.twilioCallsPerDay },
  sms: { metric: 'sms_sends', windowDays: 30, label: 'SMS messages', limit: (plan) => (plan.sms ? plan.monthlySms : 0) },
  import: { metric: 'import_rows', windowDays: 1, label: 'imported rows', limit: (plan) => plan.importRowsPerDay },
  // STK prompts are an abuse surface (prompt spam to any phone), not a
  // plan feature: flat cap per workspace per day on every tier.
  payhero_stk: { metric: 'payhero_stk_prompts', windowDays: 1, label: 'M-Pesa payment prompts', limit: () => 20 },
}

export type ProviderClaim =
  | { allowed: true; used: number; limit: number }
  | { allowed: false; response: NextResponse }

/**
 * Claim `quantity` units of a paid provider for a workspace.
 * Suspended (read-only) workspaces are refused before any claim.
 * A claim is consumed even if the provider then fails — conservative,
 * and it stops retry loops from becoming a quota bypass.
 */
export async function claimProviderUsage(
  service: Service,
  workspaceId: string,
  kind: ProviderKind,
  quantity = 1,
): Promise<ProviderClaim> {
  // PayHero STK is exempt: a suspended workspace must still be able
  // to pay to reactivate.
  if (kind !== 'payhero_stk') {
    const suspended = await billingWriteGuard(service, workspaceId)
    if (suspended) return { allowed: false, response: suspended }
  }
  const plan = await getWorkspaceEntitlements(service, workspaceId)
  const config = PROVIDER_LIMITS[kind]
  const limit = config.limit(plan)
  if (limit <= 0) {
    return { allowed: false, response: upgradeRequired(`${config.label} are not included in the ${plan.label} plan.`) }
  }
  const claim = await claimUsage(service, workspaceId, config.metric, quantity, limit, config.windowDays)
  if (!claim.allowed) {
    if (claim.unavailable) {
      return {
        allowed: false,
        response: NextResponse.json(
          { error: `${config.label} are temporarily unavailable. Please try again shortly.` },
          { status: 503 },
        ),
      }
    }
    return {
      allowed: false,
      response: upgradeRequired(
        `This workspace has used its ${config.label} allowance (${limit.toLocaleString()} per ${config.windowDays === 1 ? 'day' : '30 days'} on ${plan.label}).`,
      ),
    }
  }
  return { allowed: true, used: claim.used, limit }
}

/**
 * Durable public-provider claim (ElevenLabs voice sessions): no
 * workspace exists, so claims key on a hashed bucket (IP hash or the
 * global bucket) through claim_public_usage. Fail-closed.
 */
export async function claimPublicUsage(
  service: Service,
  bucketHash: string,
  metric: string,
  limit: number,
  windowDays = 1,
): Promise<boolean> {
  const { data, error } = await service.rpc('claim_public_usage', {
    p_bucket_hash: bucketHash,
    p_metric: metric,
    p_quantity: 1,
    p_limit: limit,
    p_window_days: windowDays,
  })
  if (error || !data || typeof data !== 'object') return false
  return (data as { allowed?: unknown }).allowed === true
}

/** Voice-session caps: per-IP and a global daily ceiling on spend. */
export const VOICE_SESSIONS_PER_IP_PER_DAY = 10
export const VOICE_SESSIONS_GLOBAL_PER_DAY = 200

export function hashBucket(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

/**
 * Provider result cache (provider_cache, migration 202612120005).
 * Hunter domain searches and identical AI drafts are served from cache
 * inside their TTL without consuming quota or provider credits.
 * Cache reads/writes are best-effort: a cache failure never blocks or
 * duplicates the provider call, it just misses.
 */
export async function readProviderCache<T>(service: Service, cacheKey: string): Promise<T | null> {
  try {
    const { data, error } = await service
      .from('provider_cache')
      .select('payload, expires_at')
      .eq('cache_key', cacheKey)
      .maybeSingle()
    if (error || !data) return null
    if (new Date(data.expires_at as string) <= new Date()) return null
    return data.payload as T
  } catch {
    return null
  }
}

export async function writeProviderCache(
  service: Service,
  cacheKey: string,
  provider: string,
  payload: unknown,
  ttlDays: number,
): Promise<void> {
  try {
    await service.from('provider_cache').upsert(
      {
        cache_key: cacheKey,
        provider,
        payload,
        expires_at: new Date(Date.now() + ttlDays * 86_400_000).toISOString(),
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'cache_key' },
    )
  } catch {
    // Best-effort only.
  }
}

export function providerCacheKey(provider: string, material: string): string {
  return `${provider}:${hashBucket(material.trim().toLowerCase())}`
}
