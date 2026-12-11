import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { adminRoleCan } from '@/lib/admin-auth'
import { isBlockedSignupEmail, isDisposableEmail, looksAutomated, normalizePhone } from '@/lib/signup-guard'
import { serverSecret } from '@/lib/server-secret'

const read = (p: string) => readFileSync(p, 'utf8')

describe('security PR-0 admin scopes', () => {
  it('owner-only scope is never granted to team roles', () => {
    expect(adminRoleCan('owner', 'owner')).toBe(true)
    for (const role of ['admin_manager', 'billing_manager', 'support'] as const) {
      expect(adminRoleCan(role, 'owner')).toBe(false)
      expect(adminRoleCan(role, 'team')).toBe(false)
    }
  })
  it('support cannot reach billing/workspaces/exports', () => {
    expect(adminRoleCan('support', 'billing')).toBe(false)
    expect(adminRoleCan('support', 'workspaces')).toBe(false)
    expect(adminRoleCan('billing_manager', 'workspaces')).toBe(false)
  })
  it('no admin route uses the default overview scope', () => {
    const files = [
      'users', 'workspaces', 'billing', 'settings', 'audit', 'marketing', 'requests', 'stats',
    ].map((n) => `app/api/admin/${n}/route.ts`)
    for (const f of files) expect(read(f)).not.toContain('requireAdminApi()')
    expect(read('app/api/admin/workspaces/[id]/route.ts')).toContain("requireAdminApi('owner')")
    expect(read('app/api/admin/onboard/route.ts')).toContain('getOwnerAdmin')
  })
})

describe('security PR-0 platform protections', () => {
  it('shared marketing fallback is opt-in only', () => {
    const src = read('lib/marketing.ts')
    expect(src).toContain('if (!options.allowShared) return null')
    expect(read('app/api/marketing/meta/route.ts')).not.toContain('allowShared')
    expect(read('app/api/marketing/linkedin/route.ts')).not.toContain('allowShared')
  })
  it('no known-key fallback remains', () => {
    for (const f of ['lib/smtp-crypto.ts', 'lib/marketing.ts', 'lib/calendar-sync.ts', 'lib/email-calendar-oauth.ts', 'lib/google-integration.ts', 'lib/outlook-integration.ts']) {
      expect(read(f)).not.toContain('development-only-key')
    }
    expect(serverSecret()).toBeTruthy() // test env
  })
  it('legacy Paystack webhook cannot activate by default', () => {
    const src = read('app/api/billing/webhook/route.ts')
    expect(src).toContain("PAYSTACK_WEBHOOK_ENABLED !== 'true'")
    expect(src).not.toContain('if (!result.ok && customerCode)')
  })
})

describe('security PR-A signup guard', () => {
  it('blocks disposable and admin emails', () => {
    expect(isDisposableEmail('x@mailinator.com')).toBe(true)
    expect(isDisposableEmail('x@sub.yopmail.com')).toBe(true)
    expect(isBlockedSignupEmail('info@alghahim.co.ke')).toBe(true)
    expect(isBlockedSignupEmail('owner@realbusiness.co.ke')).toBe(false)
  })
  it('normalises phones for pilot eligibility', () => {
    expect(normalizePhone('0716 319 763')).toBe('254716319763')
    expect(normalizePhone('+254716319763')).toBe('254716319763')
  })
  it('detects honeypot and instant submits', () => {
    expect(looksAutomated({ website: 'spam' })).toBe(true)
    expect(looksAutomated({ formStartedAt: Date.now() })).toBe(true)
    expect(looksAutomated({ formStartedAt: Date.now() - 30_000 })).toBe(false)
  })
  it('signup requires email verification and pilot is gated', () => {
    expect(read('app/api/signup/route.ts')).toContain('email_confirm: false')
    expect(read('app/api/signup/route.ts')).toContain('verificationRequired: true')
    expect(read('app/api/billing/pilot/route.ts')).toContain('email_confirmed_at')
  })
})
