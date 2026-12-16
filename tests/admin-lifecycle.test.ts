import { describe, expect, it } from 'vitest'
import {
  INACTIVE_ACCOUNT_MESSAGE,
  formatActiveDuration,
  isInactiveAccount,
  isProtectedWorkspace,
  subscriptionExpiry,
  validateDeleteUser,
  validateFormSubmissionDelete,
  validateWorkspaceLifecycle,
  workspaceBlockedMessage,
  workspaceLifecycleStatus,
} from '@/lib/admin-lifecycle'
import { subscriptionsByPlan, subscriptionTotals } from '@/lib/admin-analytics'

const OWNER = 'info@alghahim.co.ke'
const NOW = new Date('2026-12-16T08:00:00Z')

describe('delete user guard', () => {
  const base = { actorId: 'owner-1', actorEmail: OWNER, targetId: 'user-2', targetEmail: 'person@example.com', confirmEmail: 'person@example.com' }
  it('allows owner deleting another user with typed email confirmation', () => {
    expect(validateDeleteUser(base)).toEqual({ ok: true })
    expect(validateDeleteUser({ ...base, confirmEmail: ' Person@Example.com ' })).toEqual({ ok: true })
  })
  it('rejects non-owner actors (admin team roles included)', () => {
    expect(validateDeleteUser({ ...base, actorEmail: 'manager@example.com' })).toMatchObject({ ok: false, status: 403 })
  })
  it('cannot delete self or the owner account', () => {
    expect(validateDeleteUser({ ...base, targetId: 'owner-1' })).toMatchObject({ ok: false, status: 409 })
    expect(validateDeleteUser({ ...base, targetEmail: OWNER, confirmEmail: OWNER })).toMatchObject({ ok: false, status: 409 })
  })
  it('requires exact typed email confirmation', () => {
    expect(validateDeleteUser({ ...base, confirmEmail: '' })).toMatchObject({ ok: false, status: 400 })
    expect(validateDeleteUser({ ...base, confirmEmail: 'other@example.com' })).toMatchObject({ ok: false, status: 400 })
  })
  it('inactive metadata blocks login with the clear message', () => {
    expect(isInactiveAccount({ account_status: 'inactive' })).toBe(true)
    expect(isInactiveAccount({ deleted_at: '2026-12-16T00:00:00Z' })).toBe(true)
    expect(isInactiveAccount({ approval_status: 'approved' })).toBe(false)
    expect(isInactiveAccount(null)).toBe(false)
    expect(INACTIVE_ACCOUNT_MESSAGE).toContain('account is inactive, contact admin')
  })
})

describe('workspace lifecycle guard', () => {
  const workspace = { name: 'Acme Ltd', company_name: 'Acme', owner_email: 'boss@acme.example', created_by: 'user-9', status: 'active' }
  const base = { actorId: 'owner-1', actorEmail: OWNER, workspace, confirmName: 'Acme Ltd' }
  it('owner can suspend/delete with exact name confirmation', () => {
    expect(validateWorkspaceLifecycle({ ...base, action: 'suspend' })).toEqual({ ok: true })
    expect(validateWorkspaceLifecycle({ ...base, action: 'delete' })).toEqual({ ok: true })
  })
  it('non-owner cannot suspend or delete', () => {
    expect(validateWorkspaceLifecycle({ ...base, actorEmail: 'support@example.com', action: 'delete' })).toMatchObject({ ok: false, status: 403 })
  })
  it('requires exact workspace name', () => {
    expect(validateWorkspaceLifecycle({ ...base, action: 'suspend', confirmName: 'Acme' })).toMatchObject({ ok: false, status: 400 })
  })
  it('protected/internal workspace needs the extra safeguard phrase', () => {
    const internal = { ...workspace, name: 'Alghahim HQ', company_name: 'Alghahim Africa Ltd', owner_email: OWNER }
    expect(isProtectedWorkspace(internal)).toBe(true)
    expect(isProtectedWorkspace(workspace)).toBe(false)
    expect(validateWorkspaceLifecycle({ ...base, workspace: internal, action: 'delete', confirmName: 'Alghahim HQ' })).toMatchObject({ ok: false, status: 409 })
    expect(validateWorkspaceLifecycle({ ...base, workspace: internal, action: 'delete', confirmName: 'Alghahim HQ', confirmProtected: 'DELETE PROTECTED WORKSPACE' })).toEqual({ ok: true })
    expect(validateWorkspaceLifecycle({ ...base, workspace: internal, action: 'suspend', confirmName: 'Alghahim HQ', confirmProtected: 'SUSPEND PROTECTED WORKSPACE' })).toEqual({ ok: true })
  })
  it('state machine: no double-suspend/delete, reactivate only when inactive', () => {
    expect(validateWorkspaceLifecycle({ ...base, action: 'suspend', workspace: { ...workspace, status: 'suspended' } })).toMatchObject({ ok: false, status: 409 })
    expect(validateWorkspaceLifecycle({ ...base, action: 'delete', workspace: { ...workspace, status: 'deleted' } })).toMatchObject({ ok: false, status: 409 })
    expect(validateWorkspaceLifecycle({ ...base, action: 'reactivate', workspace: { ...workspace, status: 'deleted' } })).toEqual({ ok: true })
    expect(validateWorkspaceLifecycle({ ...base, action: 'reactivate' })).toMatchObject({ ok: false, status: 409 })
  })
  it('blocked messages are clear for suspended/deleted', () => {
    expect(workspaceLifecycleStatus({ status: 'deleted' })).toBe('deleted')
    expect(workspaceLifecycleStatus({ suspended_at: '2026-12-01T00:00:00Z' })).toBe('suspended')
    expect(workspaceLifecycleStatus(null)).toBe('active')
    expect(workspaceBlockedMessage('suspended')).toContain('suspended')
    expect(workspaceBlockedMessage('deleted')).toContain('deleted')
    expect(workspaceBlockedMessage('active')).toBeNull()
  })
})

describe('workspace age and subscription expiry', () => {
  it('formats how long a workspace has been active', () => {
    expect(formatActiveDuration('2026-12-16T00:00:00Z', null, NOW)).toBe('Less than a day')
    expect(formatActiveDuration('2026-12-01T08:00:00Z', null, NOW)).toBe('15 days')
    expect(formatActiveDuration('2026-09-04T08:00:00Z', null, NOW)).toBe('3 months 12 days')
    expect(formatActiveDuration('2025-11-16T08:00:00Z', null, NOW)).toBe('1 year 1 month')
    expect(formatActiveDuration('2026-01-01T00:00:00Z', '2026-02-01T00:00:00Z', NOW)).toBe('1 month 1 day')
    expect(formatActiveDuration(null)).toBe('Unknown')
  })
  it('expiry prefers trial end, then period end, and labels no-expiry honestly', () => {
    expect(subscriptionExpiry({ status: 'trial', trial_ends_at: '2027-01-10T00:00:00Z', current_period_end: '2027-01-10T00:00:00Z' }, null, NOW))
      .toMatchObject({ expiresAt: '2027-01-10T00:00:00Z', kind: 'trial' })
    expect(subscriptionExpiry({ status: 'active', current_period_end: '2027-01-15T00:00:00Z' }, { periodEnd: '2027-01-15T00:00:00Z' }, NOW).label)
      .toContain('Subscription expires 2027-01-15')
    expect(subscriptionExpiry({ status: 'active', current_period_end: '2026-12-10T00:00:00Z', grace_ends_at: '2026-12-20T00:00:00Z' }, { periodEnd: '2026-12-10T00:00:00Z' }, NOW).kind)
      .toBe('grace')
    expect(subscriptionExpiry(null, null, NOW).label).toContain('No subscription')
    expect(subscriptionExpiry({ status: 'inactive', current_period_end: null }, null, NOW).label).toContain('no expiry')
    expect(subscriptionExpiry({ status: 'active', current_period_end: null }, null, NOW).label).toContain('Open-ended')
  })
})

describe('analytics subscriptions by plan (all-zero bug)', () => {
  const future = '2027-01-15T00:00:00Z'
  const past = '2026-12-01T00:00:00Z'
  it('counts inactive/attention/non-renewing/trialing rows raw-status counting dropped', () => {
    const rows = subscriptionsByPlan([
      { plan: 'starter', status: 'inactive', current_period_end: null },
      { plan: 'starter', status: 'attention', current_period_end: future, grace_ends_at: future },
      { plan: 'growth', status: 'non-renewing', current_period_end: future },
      { plan: 'growth', status: 'trialing', current_period_end: future, trial_ends_at: future },
      { plan: 'professional', status: 'active', current_period_end: future },
      { plan: 'free', status: 'inactive', current_period_end: null },
    ], NOW)
    expect(rows.find((row) => row.plan === 'starter')).toMatchObject({ other: 1, pastDue: 1, total: 2 })
    expect(rows.find((row) => row.plan === 'growth')).toMatchObject({ active: 1, trial: 1, total: 2 })
    expect(rows.find((row) => row.plan === 'professional')).toMatchObject({ active: 1, total: 1 })
    expect(rows.find((row) => row.plan === 'free')).toMatchObject({ other: 1, total: 1 })
  })
  it('buckets by resolved state: expired active/trial become past-due or suspended', () => {
    const rows = subscriptionsByPlan([
      { plan: 'starter', status: 'active', current_period_end: '2026-12-15T00:00:00Z' },
      { plan: 'starter', status: 'active', current_period_end: past },
      { plan: 'growth', status: 'trial', current_period_end: past, trial_ends_at: past },
      { plan: 'growth', status: 'read_only', current_period_end: future },
    ], NOW)
    expect(rows.find((row) => row.plan === 'starter')).toMatchObject({ pastDue: 1, suspended: 1, active: 0 })
    expect(rows.find((row) => row.plan === 'growth')).toMatchObject({ suspended: 2, trial: 0 })
    expect(subscriptionTotals([
      { plan: 'starter', status: 'trial', current_period_end: future, trial_ends_at: future },
      { plan: 'starter', status: 'past_due', current_period_end: past, grace_ends_at: future },
    ], NOW)).toEqual({ trials: 1, pastDue: 1, suspended: 0 })
  })
  it('normalises plan/status casing and whitespace', () => {
    const rows = subscriptionsByPlan([{ plan: ' Starter ', status: ' Active ', current_period_end: future }], NOW)
    expect(rows.find((row) => row.plan === 'starter')).toMatchObject({ active: 1, total: 1 })
  })
})

describe('form submission delete guard', () => {
  it('owner and admin_manager may delete with confirmation', () => {
    expect(validateFormSubmissionDelete({ role: 'owner', kind: 'inquiry', id: '1', confirm: true })).toEqual({ ok: true })
    expect(validateFormSubmissionDelete({ role: 'admin_manager', kind: 'form_submission', id: '2', confirm: true })).toEqual({ ok: true })
  })
  it('support/billing/non-admin roles cannot delete', () => {
    for (const role of ['support', 'billing_manager', null, undefined]) {
      expect(validateFormSubmissionDelete({ role, kind: 'inquiry', id: '1', confirm: true })).toMatchObject({ ok: false, status: 403 })
    }
  })
  it('requires a valid kind, id and explicit confirmation', () => {
    expect(validateFormSubmissionDelete({ role: 'owner', kind: 'meeting', id: '1', confirm: true })).toMatchObject({ ok: false, status: 400 })
    expect(validateFormSubmissionDelete({ role: 'owner', kind: 'inquiry', id: '', confirm: true })).toMatchObject({ ok: false, status: 400 })
    expect(validateFormSubmissionDelete({ role: 'owner', kind: 'inquiry', id: '1' })).toMatchObject({ ok: false, status: 400 })
  })
})
