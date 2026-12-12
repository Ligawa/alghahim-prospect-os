import { createHmac } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ENTITLEMENTS } from '@/lib/entitlements'
import { claimProviderUsage, claimPublicUsage, providerCacheKey } from '@/lib/provider-quotas'
import { applyPromo, bestDiscountPrice, claimPromoCode } from '@/lib/promo-codes'
import { callbackSecretMatches } from '@/lib/payhero'
import { twilioSignatureValid } from '@/lib/twilio-signature'
import { fakeSupabase } from './helpers/fake-supabase'

const read = (path: string) => readFileSync(path, 'utf8')

describe('security PR-D provider quotas', () => {
  it('plan limits bound every paid provider', () => {
    expect(ENTITLEMENTS.free.hunterLookupsPerDay).toBe(0)
    expect(ENTITLEMENTS.free.twilioCallsPerDay).toBe(0)
    expect(ENTITLEMENTS.starter.aiRequestsPerDay).toBe(25)
    expect(ENTITLEMENTS.growth.hunterLookupsPerDay).toBe(25)
    expect(ENTITLEMENTS.professional.twilioCallsPerDay).toBe(100)
    expect(ENTITLEMENTS.free.importRowsPerDay).toBeLessThanOrEqual(ENTITLEMENTS.free.savedLeads ?? 0)
    expect(ENTITLEMENTS.growth.importRowsPerDay).toBe(5000)
  })

  it('claims atomically through claim_usage and fails closed without the RPC', async () => {
    const { client } = fakeSupabase({
      workspace_subscriptions: { rows: [{ plan: 'growth', status: 'active', current_period_end: new Date(Date.now() + 86400000).toISOString() }] },
    })
    const ok = await claimProviderUsage(client, 'ws-1', 'ai')
    expect(ok.allowed).toBe(true)

    const broken = {
      from: client.from,
      rpc: async () => ({ data: null, error: { message: 'missing rpc' } }),
    } as never
    const denied = await claimProviderUsage(broken, 'ws-1', 'hunter')
    expect(denied.allowed).toBe(false)
    if (!denied.allowed) expect(denied.response.status).toBe(503)
  })

  it('free plan cannot claim Hunter or Twilio', async () => {
    const { client } = fakeSupabase({ workspace_subscriptions: { rows: [] } })
    for (const kind of ['hunter', 'twilio'] as const) {
      const denied = await claimProviderUsage(client, 'ws-1', kind)
      expect(denied.allowed).toBe(false)
      if (!denied.allowed) expect(denied.response.status).toBe(402)
    }
  })

  it('public voice claims fail closed', async () => {
    const { client } = fakeSupabase()
    expect(await claimPublicUsage(client, 'a'.repeat(64), 'voice_sessions', 10)).toBe(true)
    const broken = { rpc: async () => ({ data: null, error: { message: 'no' } }) } as never
    expect(await claimPublicUsage(broken, 'a'.repeat(64), 'voice_sessions', 10)).toBe(false)
  })

  it('cache keys are hashed, never raw domains/emails', () => {
    const key = providerCacheKey('hunter', 'Example.COM')
    expect(key).toMatch(/^hunter:[0-9a-f]{64}$/)
    expect(key).not.toContain('example')
  })

  it('AI/Twilio routes authenticate and claim before calling the provider', () => {
    for (const path of ['app/api/ai/draft/route.ts', 'app/api/ai/focus/route.ts', 'app/api/ai/briefing/route.ts']) {
      const source = read(path)
      expect(source).toContain('claimProviderUsage')
      expect(source).toContain('maxOutputTokens')
      expect(source.indexOf('await claimProviderUsage')).toBeLessThan(source.indexOf('await generateText({'))
    }
    const call = read('app/api/tasks/call/route.ts')
    expect(call).toContain('auth.getUser()')
    expect(call.indexOf('await claimProviderUsage')).toBeLessThan(call.indexOf('api.twilio.com'))
    expect(call).toContain("TimeLimit: '300'")
    const hunter = read('app/api/enrichment/hunter/route.ts')
    expect(hunter.indexOf('await readProviderCache')).toBeLessThan(hunter.indexOf('await claimProviderUsage'))
    expect(hunter.indexOf('await claimProviderUsage')).toBeLessThan(hunter.indexOf('fetch(`${HUNTER_API_URL}'))
    const voice = read('app/api/support/voice/session/route.ts')
    expect(voice).toContain('VOICE_SESSIONS_GLOBAL_PER_DAY')
    expect(voice).toContain('max_duration_seconds: 300')
  })

  it('SMS paths claim atomically instead of counting then sending', () => {
    const campaign = read('lib/campaign-sender.ts')
    expect(campaign).toContain("claimProviderUsage(supabase, campaign.workspace_id, 'sms')")
    expect(campaign).not.toContain('countMonthlySms')
    const smsRoute = read('app/api/workspaces/[id]/sms/route.ts')
    expect(smsRoute).toContain("claimProviderUsage(auth.service, id, 'sms')")
    expect(smsRoute).not.toContain('countMonthlySms')
  })

  it('import no longer scans the dataset (no membership oracle) and is capped', () => {
    const route = read('app/api/crm/import/route.ts')
    expect(route).not.toContain("from('imported_businesses')")
    expect(route).not.toContain('scanTable')
    expect(route).toContain(".overlaps('emails', chunk)")
    expect(route).toContain('plan.savedLeads')
    expect(route).toContain("claimProviderUsage(auth.service, workspaceId, 'import', toInsert.length)")
  })
})

describe('security PR-D promo + PayHero hardening', () => {
  it('promo never stacks with founding and is capped at 90%', () => {
    expect(bestDiscountPrice(2999, 20, 90)).toEqual({ amount: 300, discountPercent: 90 })
    expect(bestDiscountPrice(2999, 20, 10)).toEqual({ amount: 2399, discountPercent: 20 })
    expect(applyPromo(1000, 99)).toBe(100)
    const billing = read('lib/payhero-billing.ts')
    expect(billing).not.toContain('applyPromo(basePrice.amount')
    expect(billing).toContain('claimPromoCode')
    expect(billing).toContain('releasePromoClaim')
    expect(billing).toContain("'payhero_stk'")
  })

  it('promo claim is atomic-RPC only and fail-closed', async () => {
    const { client } = fakeSupabase()
    const claimed = await claimPromoCode(client, 'prospect-abc', 'ws-1', 'user-1', 'ref-1')
    expect('promo' in claimed && claimed.promo.code).toBe('PROSPECT-ABC')
    const broken = { rpc: async () => ({ data: null, error: { message: 'no rpc' } }) } as never
    const denied = await claimPromoCode(broken, 'PROSPECT-ABC', 'ws-1', 'user-1', null)
    expect('error' in denied).toBe(true)
    const signup = read('app/api/signup/route.ts')
    expect(signup).toContain('claimPromoCode')
    expect(signup).not.toContain('uses_count: promo.uses_count + 1')
  })

  it('PayHero callback secret fails closed when unset', () => {
    expect(callbackSecretMatches('anything', {})).toBe(false)
    expect(callbackSecretMatches(null, { PAYHERO_CALLBACK_SECRET: 's3cret' })).toBe(false)
    expect(callbackSecretMatches('s3cret', { PAYHERO_CALLBACK_SECRET: 's3cret' })).toBe(true)
    expect(callbackSecretMatches('wrong', { PAYHERO_CALLBACK_SECRET: 's3cret' })).toBe(false)
  })

  it('Twilio webhook signature validates and fails closed', () => {
    const url = 'https://prospect.alghahim.co.ke/api/twilio/voice?taskId=t1&menu=main'
    const params = { Digits: '1', CallSid: 'CA1' }
    const material = url + 'CallSidCA1Digits1'
    const signature = createHmac('sha1', 'token').update(material).digest('base64')
    expect(twilioSignatureValid(url, params, signature, 'token')).toBe(true)
    expect(twilioSignatureValid(url, params, 'bad', 'token')).toBe(false)
    expect(twilioSignatureValid(url, params, signature, undefined)).toBe(false)
    expect(read('app/api/twilio/voice/route.ts')).toContain('twilioSignatureValid')
  })

  it('migration ships cache, public claims, promo RPCs, one-pending index, import indexes', () => {
    const sql = read('supabase/migrations/202612120005_provider_quotas.sql')
    for (const needle of [
      'create table if not exists public.provider_cache',
      'create table if not exists public.public_usage_counters',
      'function public.claim_public_usage',
      'function public.claim_promo_code',
      'function public.release_promo_claim',
      'promo_redemptions_code_workspace_idx',
      'billing_transactions_one_pending_payhero_idx',
      'saved_leads_emails_gin_idx',
      "metric = 'sms_sends'",
    ]) expect(sql).toContain(needle)
  })
})
