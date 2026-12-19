import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { planPriceFor } from '@/lib/billing-plans'
import { isPublicPath, pendingApprovalBlocked } from '@/lib/public-paths'
import { filterVisibleActivities } from '@/lib/activity-scope'
import { MIN_PASSWORD_LENGTH, passwordTooShort } from '@/lib/password-policy'

describe('per-seat pricing (Wilson, 12 Dec 2026)', () => {
  it('defaults to one seat at founding prices', () => {
    expect(planPriceFor('starter', { founding: true }).amount).toBe(1199)
    expect(planPriceFor('growth', { founding: true }).amount).toBe(2399)
    expect(planPriceFor('professional', { founding: true }).amount).toBe(4799)
  })
  it('multiplies by team members', () => {
    const price = planPriceFor('growth', { founding: true, seats: 3 })
    expect(price.amount).toBe(7197)
    expect(price.baseAmount).toBe(8997)
    expect(price.seats).toBe(3)
    expect(price.perSeatAmount).toBe(2399)
  })
  it('annual per seat', () => {
    expect(planPriceFor('growth', { founding: true, period: 'annual', seats: 2 }).amount).toBe(47980)
  })
  it('no per-workspace pricing copy remains on selling surfaces', () => {
    for (const file of ['app/pricing/page.tsx', 'components/marketing/landing-page.tsx', 'components/billing-view.tsx', 'lib/legal-documents.ts']) {
      expect(readFileSync(file, 'utf8'), file).not.toMatch(/per workspace/)
    }
  })
})

describe('public path matching', () => {
  it('exact public APIs stay public, lookalikes do not', () => {
    expect(isPublicPath('/api/contact')).toBe(true)
    expect(isPublicPath('/api/contactXYZ')).toBe(false)
    expect(isPublicPath('/api/meetings-evil')).toBe(false)
    expect(isPublicPath('/api/directory')).toBe(true)
    expect(isPublicPath('/api/directory/admin')).toBe(false)
    expect(isPublicPath('/api/health')).toBe(true)
    expect(isPublicPath('/api/login/verify-turnstile')).toBe(true)
    expect(isPublicPath('/api/login/verify-turnstile-evil')).toBe(false)
    expect(isPublicPath('/book/abc')).toBe(true)
    expect(isPublicPath('/api/book/abc')).toBe(true)
    expect(isPublicPath('/api/admin/overview')).toBe(false)
  })
  it('pending approval blocks APIs too', () => {
    expect(pendingApprovalBlocked('/api/billing')).toBe(true)
    expect(pendingApprovalBlocked('/pending-approval')).toBe(false)
    expect(pendingApprovalBlocked('/login')).toBe(false)
  })
})

describe('activity scoping', () => {
  it('hides other workspaces timelines', () => {
    const rows = [
      { details: { actor_id: 'me' } },
      { details: { actor_id: 'teammate' } },
      { details: { actor_id: 'stranger', workspace_id: 'other-ws' } },
      { details: { workspace_id: 'my-ws' } },
      { details: {} },
    ]
    const visible = filterVisibleActivities(rows, 'me', new Set(['my-ws']), new Set(['me', 'teammate']))
    expect(visible).toHaveLength(3)
  })
})

describe('password policy', () => {
  it('minimum 12', () => {
    expect(MIN_PASSWORD_LENGTH).toBe(12)
    expect(passwordTooShort('short123')).toBe(true)
    expect(passwordTooShort('long-enough-123')).toBe(false)
  })
})
