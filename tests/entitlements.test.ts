import { describe, expect, it } from 'vitest'
import { ENTITLEMENTS, countMonthlySms, getUserEntitlements, getWorkspaceEntitlements, upgradeRequired } from '@/lib/entitlements'
import { fakeSupabase } from './helpers/fake-supabase'

const future = new Date(Date.now() + 10 * 86400000).toISOString()
const past = new Date(Date.now() - 86400000).toISOString()

async function tierFor(subscription: { plan: string; status: string; current_period_end: string | null } | null) {
  const { client } = fakeSupabase({ workspace_subscriptions: { rows: subscription ? [subscription] : [] } })
  return (await getWorkspaceEntitlements(client, 'ws-1')).tier
}

describe('plan limits', () => {
  it('gives the free tier no SMS, briefings or team tasks', () => {
    expect(ENTITLEMENTS.free).toMatchObject({ seats: 1, workspaces: 1, savedLeads: 25, monthlySms: 0, sms: false, briefings: false, teamTasks: false })
  })

  it('matches the limits advertised on the pricing page', () => {
    expect(ENTITLEMENTS.starter).toMatchObject({ seats: 1, savedLeads: 500, sms: false })
    expect(ENTITLEMENTS.growth).toMatchObject({ seats: 5, savedLeads: 5000, monthlySms: 2000, sms: true, teamTasks: true, briefings: true })
    expect(ENTITLEMENTS.professional).toMatchObject({ seats: 25, savedLeads: null, monthlySms: 10000, workspaces: 5, sms: true })
  })

  it('never grants SMS capability with a zero allowance, or an allowance without capability', () => {
    for (const plan of Object.values(ENTITLEMENTS)) expect(plan.sms).toBe(plan.monthlySms > 0)
  })

  it('increases every limit as tiers go up', () => {
    const order = [ENTITLEMENTS.free, ENTITLEMENTS.starter, ENTITLEMENTS.growth, ENTITLEMENTS.professional]
    for (let i = 1; i < order.length; i++) {
      expect(order[i].seats).toBeGreaterThanOrEqual(order[i - 1].seats)
      expect(order[i].monthlySms).toBeGreaterThanOrEqual(order[i - 1].monthlySms)
      expect(order[i].workspaces).toBeGreaterThanOrEqual(order[i - 1].workspaces)
    }
  })
})

describe('getWorkspaceEntitlements', () => {
  it('falls back to free with no subscription', async () => {
    expect(await tierFor(null)).toBe('free')
  })

  it('grants the paid plan while active', async () => {
    expect(await tierFor({ plan: 'growth', status: 'active', current_period_end: future })).toBe('growth')
  })

  it('keeps access when a payment needs attention', async () => {
    expect(await tierFor({ plan: 'starter', status: 'attention', current_period_end: future })).toBe('starter')
  })

  it('keeps a non-renewing plan until the period ends', async () => {
    expect(await tierFor({ plan: 'professional', status: 'non-renewing', current_period_end: future })).toBe('professional')
  })

  it('drops a non-renewing plan once the period has ended', async () => {
    expect(await tierFor({ plan: 'professional', status: 'non-renewing', current_period_end: past })).toBe('free')
  })

  it('suspends a non-renewing plan with no period end (M9 never-expire)', async () => {
    expect(await tierFor({ plan: 'growth', status: 'non-renewing', current_period_end: null })).toBe('free')
  })

  it.each(['cancelled', 'completed', 'pending', 'amount_mismatch', ''])('gives free access for status "%s"', async (status) => {
    expect(await tierFor({ plan: 'professional', status, current_period_end: future })).toBe('free')
  })

  it('gives free access for an unknown or free plan value', async () => {
    expect(await tierFor({ plan: 'enterprise', status: 'active', current_period_end: future })).toBe('free')
    expect(await tierFor({ plan: 'free', status: 'active', current_period_end: future })).toBe('free')
  })
})

describe('getUserEntitlements', () => {
  it('is free when the user belongs to no workspace', async () => {
    const { client } = fakeSupabase({ workspace_members: { rows: [] } })
    expect((await getUserEntitlements(client, 'user-1')).tier).toBe('free')
  })

  it('uses the best plan across the user workspaces', async () => {
    const { client } = fakeSupabase({
      workspace_members: { rows: [{ workspace_id: 'a', role: 'workspace_admin' }, { workspace_id: 'b', role: 'workspace_admin' }] },
      workspace_subscriptions: { rows: [{ plan: 'starter', status: 'active', current_period_end: future }, { plan: 'growth', status: 'active', current_period_end: future }] },
    })
    expect((await getUserEntitlements(client, 'user-1')).tier).toBe('growth')
  })

  it('ignores lapsed workspaces when picking the best plan', async () => {
    const { client } = fakeSupabase({
      workspace_members: { rows: [{ workspace_id: 'a', role: 'workspace_admin' }, { workspace_id: 'b', role: 'workspace_admin' }] },
      workspace_subscriptions: { rows: [{ plan: 'professional', status: 'cancelled', current_period_end: future }, { plan: 'starter', status: 'active', current_period_end: future }] },
    })
    expect((await getUserEntitlements(client, 'user-1')).tier).toBe('starter')
  })
})

describe('countMonthlySms', () => {
  it('returns the count from the database', async () => {
    const { client } = fakeSupabase({ sms_messages: { count: 42 } })
    expect(await countMonthlySms(client, 'ws-1')).toBe(42)
  })

  it('treats a missing count as zero', async () => {
    const { client } = fakeSupabase({ sms_messages: { rows: [], count: undefined } })
    expect(await countMonthlySms(client, 'ws-1')).toBe(0)
  })
})

describe('upgradeRequired', () => {
  it('returns HTTP 402 with the upgrade flag', async () => {
    const response = upgradeRequired('SMS sending is available on Growth and Professional.')
    expect(response.status).toBe(402)
    const body = await response.json()
    expect(body.upgradeRequired).toBe(true)
    expect(body.error).toContain('Upgrade your plan')
  })
})
