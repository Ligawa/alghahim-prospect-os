import { describe, expect, it } from 'vitest'
import { isAdminEmail } from '@/lib/admin-auth'
import { resolveSubscription } from '@/lib/entitlements'
import { BILLING_CONFIG } from '@/lib/billing-plans'

describe('admin hard gate (Wilson, 11 Dec 2026)', () => {
  it('allows only info@alghahim.co.ke', () => {
    expect(isAdminEmail('info@alghahim.co.ke')).toBe(true)
    expect(isAdminEmail(' INFO@alghahim.co.ke ')).toBe(true)
    expect(isAdminEmail('wilsonligawa@gmail.com')).toBe(false)
    expect(isAdminEmail('ceo@alghahim.co.ke')).toBe(false)
    expect(isAdminEmail(null)).toBe(false)
    expect(isAdminEmail(undefined)).toBe(false)
  })
})

describe('30-day cycle, 2-day grace, then suspended', () => {
  const due = new Date('2026-12-11T12:00:00Z')
  const sub = { plan: 'starter', status: 'active', current_period_end: due.toISOString() }
  it('config is 30-day cycle with 2-day grace', () => {
    expect(BILLING_CONFIG.cycleDays).toBe(30)
    expect(BILLING_CONFIG.graceDays).toBe(2)
  })
  it('full access through grace, suspended after', () => {
    expect(resolveSubscription(sub, new Date('2026-12-12T12:00:00Z'))).toMatchObject({ state: 'grace', readOnly: false, suspended: false })
    expect(resolveSubscription(sub, new Date('2026-12-13T12:00:00Z'))).toMatchObject({ state: 'grace', suspended: false })
    expect(resolveSubscription(sub, new Date('2026-12-13T12:00:01Z'))).toMatchObject({ state: 'read_only', readOnly: true, suspended: true, tier: 'free' })
  })
  it('pilot expiry follows the same grace/suspension rules', () => {
    const pilot = { plan: 'growth', status: 'trial', current_period_end: due.toISOString(), trial_ends_at: due.toISOString() }
    expect(resolveSubscription(pilot, new Date('2026-12-12T12:00:00Z'))).toMatchObject({ state: 'grace', suspended: false })
    expect(resolveSubscription(pilot, new Date('2026-12-14T12:00:00Z'))).toMatchObject({ state: 'read_only', suspended: true })
  })
})

import { adminRoleCan, isAdminEmail as isAdmin } from '@/lib/admin-auth'
import { planPriceFor, PLANS } from '@/lib/billing-plans'
import { canManageWorkspace } from '@/lib/entitlements'

describe('admin team roles', () => {
  it('owner can do everything, scoped roles are limited', () => {
    expect(adminRoleCan('owner', 'billing')).toBe(true)
    expect(adminRoleCan('owner', 'team')).toBe(true)
    expect(adminRoleCan('billing_manager', 'billing')).toBe(true)
    expect(adminRoleCan('billing_manager', 'team')).toBe(false)
    expect(adminRoleCan('support', 'requests')).toBe(true)
    expect(adminRoleCan('support', 'billing')).toBe(false)
    expect(isAdmin('info@alghahim.co.ke')).toBe(true)
  })
})

describe('annual billing and workspace manager roles', () => {
  it('annual is 10x the 30-day price', () => {
    expect(planPriceFor('starter', { period: 'annual' }).amount).toBe(PLANS.starter.monthlyPrice * 10)
    expect(planPriceFor('starter', { period: 'monthly' }).amount).toBe(PLANS.starter.monthlyPrice)
    expect(planPriceFor('starter', { founding: true, period: 'annual' }).amount).toBe(11990) // founding 1,199 x 10, matches displayed annual price
  })
  it('owner/admin role variants can manage billing', () => {
    for (const role of ['owner', 'admin', 'workspace_owner', 'workspace_admin', ' Owner ']) expect(canManageWorkspace(role)).toBe(true)
    for (const role of ['member', 'sdr', 'manager', null, undefined]) expect(canManageWorkspace(role)).toBe(false)
  })
  it('plan limits are defined per plan', () => {
    expect(PLANS.starter.limits).toMatchObject({ seats: 1, workspaces: 1, contacts: 500, searchesPerDay: 50 })
    expect(PLANS.professional.limits.workspaces).toBe(5)
  })
})
