import { isAdminEmail } from '@/lib/admin-identity'

/**
 * Admin lifecycle rules (Wilson, 16 Dec 2026): owner-only soft-delete /
 * suspend for users and workspaces. Pure and client-safe so the admin UI,
 * API routes, proxy and tests all share one definition. Nothing here
 * hard-deletes: billing_transactions, workspace_audit_events and
 * admin_audit_log rows are preserved.
 */

export const INACTIVE_ACCOUNT_MESSAGE = 'Your account is inactive, contact admin.'
export const WORKSPACE_SUSPENDED_MESSAGE =
  'This workspace is suspended by the platform admin, contact admin to restore access. Your data and billing history are preserved.'
export const WORKSPACE_DELETED_MESSAGE =
  'This workspace has been deleted by the platform admin, contact admin if this was a mistake. Billing and audit records are preserved.'

export type WorkspaceLifecycleStatus = 'active' | 'suspended' | 'deleted'
export type WorkspaceLifecycleAction = 'suspend' | 'reactivate' | 'delete'

export function workspaceLifecycleStatus(row: {
  status?: string | null
  deleted_at?: string | null
  suspended_at?: string | null
} | null | undefined): WorkspaceLifecycleStatus {
  if (!row) return 'active'
  if (row.deleted_at || row.status === 'deleted') return 'deleted'
  if (row.suspended_at || row.status === 'suspended') return 'suspended'
  return 'active'
}

export function workspaceBlockedMessage(status: WorkspaceLifecycleStatus): string | null {
  if (status === 'deleted') return WORKSPACE_DELETED_MESSAGE
  if (status === 'suspended') return WORKSPACE_SUSPENDED_MESSAGE
  return null
}

/** Soft-deleted users carry account_status/deleted_at in app_metadata
 * (set server-side only) and are banned in Supabase Auth. */
export function isInactiveAccount(appMetadata: Record<string, unknown> | null | undefined): boolean {
  if (!appMetadata) return false
  const status = String(appMetadata.account_status ?? '').toLowerCase()
  return status === 'inactive' || status === 'deleted' || Boolean(appMetadata.deleted_at)
}

export type LifecycleDenial = { ok: false; status: number; error: string }
export type LifecycleOk = { ok: true }

/** Delete-user guard: owner only, never self, never the owner account. */
export function validateDeleteUser(input: {
  actorId: string
  actorEmail: string | null | undefined
  targetId: string
  targetEmail: string | null | undefined
  confirmEmail?: string | null
}): LifecycleOk | LifecycleDenial {
  if (!isAdminEmail(input.actorEmail)) {
    return { ok: false, status: 403, error: 'Only the platform owner can delete users.' }
  }
  if (input.targetId === input.actorId) {
    return { ok: false, status: 409, error: 'You cannot delete your own account.' }
  }
  if (isAdminEmail(input.targetEmail)) {
    return { ok: false, status: 409, error: 'The platform owner account cannot be deleted.' }
  }
  if (String(input.confirmEmail ?? '').trim().toLowerCase() !== String(input.targetEmail ?? '').trim().toLowerCase()) {
    return { ok: false, status: 400, error: 'Type the exact email address to confirm deletion.' }
  }
  return { ok: true }
}

/**
 * Protected/internal workspace: owned by the platform owner account or
 * carrying the Alghahim name. Such a workspace needs the extra typed
 * safeguard phrase on top of the exact-name confirmation.
 */
export function isProtectedWorkspace(input: {
  name?: string | null
  company_name?: string | null
  owner_email?: string | null
  created_by?: string | null
  actorId?: string | null
}): boolean {
  if (isAdminEmail(input.owner_email)) return true
  if (input.created_by && input.actorId && input.created_by === input.actorId) return true
  return /alghahim/i.test(`${input.name ?? ''} ${input.company_name ?? ''}`)
}

export function protectedConfirmPhrase(action: WorkspaceLifecycleAction): string {
  return action === 'delete' ? 'DELETE PROTECTED WORKSPACE' : 'SUSPEND PROTECTED WORKSPACE'
}

export function validateWorkspaceLifecycle(input: {
  actorId: string
  actorEmail: string | null | undefined
  action: WorkspaceLifecycleAction
  workspace: {
    name: string
    company_name?: string | null
    owner_email?: string | null
    created_by?: string | null
    status?: string | null
    deleted_at?: string | null
    suspended_at?: string | null
  }
  confirmName?: string | null
  confirmProtected?: string | null
}): LifecycleOk | LifecycleDenial {
  if (!isAdminEmail(input.actorEmail)) {
    return { ok: false, status: 403, error: 'Only the platform owner can suspend or delete workspaces.' }
  }
  const current = workspaceLifecycleStatus(input.workspace)
  if (current === 'deleted' && input.action !== 'reactivate') {
    return { ok: false, status: 409, error: 'This workspace is already deleted. Reactivate it before any other action.' }
  }
  if (input.action === 'suspend' && current === 'suspended') {
    return { ok: false, status: 409, error: 'This workspace is already suspended.' }
  }
  if (input.action === 'reactivate' && current === 'active') {
    return { ok: false, status: 409, error: 'This workspace is already active.' }
  }
  if (input.action !== 'reactivate') {
    if (String(input.confirmName ?? '').trim() !== input.workspace.name) {
      return { ok: false, status: 400, error: 'Type the exact workspace name to confirm.' }
    }
    const protectedWs = isProtectedWorkspace({ ...input.workspace, actorId: input.actorId })
    if (protectedWs && String(input.confirmProtected ?? '').trim() !== protectedConfirmPhrase(input.action)) {
      return {
        ok: false,
        status: 409,
        error: `This is a protected/internal workspace. Type "${protectedConfirmPhrase(input.action)}" as an extra safeguard to continue.`,
      }
    }
  }
  return { ok: true }
}

const DAY_MS = 86_400_000

/** Human duration a workspace has been (or was) active, e.g. "3 months 12 days".
 * Calendar months/years (Sep 4 -> Dec 16 is 3 months 12 days), not 30-day
 * approximations, which drifted by a day across 31-day months. */
export function formatActiveDuration(createdAt: string | null | undefined, endAt?: string | null, now = new Date()): string {
  if (!createdAt) return 'Unknown'
  const start = new Date(createdAt)
  const end = endAt ? new Date(endAt) : now
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return 'Unknown'
  const totalDays = Math.floor((end.getTime() - start.getTime()) / DAY_MS)
  if (totalDays < 1) return 'Less than a day'
  let months = (end.getUTCFullYear() - start.getUTCFullYear()) * 12 + (end.getUTCMonth() - start.getUTCMonth())
  const anchor = new Date(start)
  anchor.setUTCMonth(anchor.getUTCMonth() + months)
  if (anchor > end) { months -= 1; anchor.setUTCMonth(anchor.getUTCMonth() - 1) }
  const restDays = Math.floor((end.getTime() - anchor.getTime()) / DAY_MS)
  if (months < 1) return `${totalDays} day${totalDays === 1 ? '' : 's'}`
  if (months < 12) return restDays ? `${months} month${months === 1 ? '' : 's'} ${restDays} day${restDays === 1 ? '' : 's'}` : `${months} month${months === 1 ? '' : 's'}`
  const years = Math.floor(months / 12)
  const restMonths = months - years * 12
  return restMonths ? `${years} year${years === 1 ? '' : 's'} ${restMonths} month${restMonths === 1 ? '' : 's'}` : `${years} year${years === 1 ? '' : 's'}`
}

export type SubscriptionExpiry = {
  /** ISO date access/subscription ends, or null when there is no expiry. */
  expiresAt: string | null
  kind: 'trial' | 'period' | 'grace' | 'none'
  label: string
}

/**
 * Expiry coverage: workspace_subscriptions carries current_period_start/end,
 * trial_started_at/ends_at, grace_ends_at, comp_until and price_lock_until.
 * The resolved period end (lib/entitlements resolveSubscription) already
 * folds in trial ends and the derived 28/31-day caps, so prefer it; fall
 * back to raw fields so cancelled/inactive rows still show their last end.
 */

/** YYYY-MM-DD in Africa/Nairobi — labels must match the date the UI
 *  renders locally, not the UTC date (off-by-one near midnight EAT). */
export function nairobiDate(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso.slice(0, 10)
  return date.toLocaleDateString('en-CA', { timeZone: 'Africa/Nairobi' })
}

export function subscriptionExpiry(
  subscription: {
    status?: string | null
    current_period_end?: string | null
    trial_ends_at?: string | null
    grace_ends_at?: string | null
    comp_until?: string | null
  } | null | undefined,
  resolved?: { periodEnd?: string | null; state?: string | null; graceEndsAt?: string | null } | null,
  now = new Date(),
): SubscriptionExpiry {
  if (!subscription) return { expiresAt: null, kind: 'none', label: 'No subscription — no expiry' }
  const status = String(subscription.status ?? '').toLowerCase()
  const resolvedEnd = resolved?.periodEnd ?? null
  if (status === 'trial' || status === 'trialing') {
    const expiresAt = subscription.trial_ends_at ?? resolvedEnd ?? subscription.current_period_end ?? null
    return expiresAt
      ? { expiresAt, kind: 'trial', label: `Pilot/trial expires ${nairobiDate(expiresAt)}` }
      : { expiresAt: null, kind: 'none', label: 'Pilot/trial — no expiry date set' }
  }
  const expiresAt = resolvedEnd ?? subscription.current_period_end ?? subscription.comp_until ?? null
  if (!expiresAt) {
    return {
      expiresAt: null,
      kind: 'none',
      label: status === 'inactive' || status === 'cancelled' ? 'No active subscription — no expiry' : 'Open-ended — no expiry date set',
    }
  }
  const grace = subscription.grace_ends_at ?? resolved?.graceEndsAt ?? null
  if (grace && new Date(expiresAt) < now && new Date(grace) >= now) {
    return { expiresAt, kind: 'grace', label: `Expired ${nairobiDate(expiresAt)} — grace until ${nairobiDate(grace)}` }
  }
  return {
    expiresAt,
    kind: 'period',
    label: new Date(expiresAt) < now ? `Subscription expired ${nairobiDate(expiresAt)}` : `Subscription expires ${nairobiDate(expiresAt)}`,
  }
}

/** Delete a form submission / sales inquiry: owner or admin_manager only
 * (support/billing roles cannot), explicit confirmation required. */
export function validateFormSubmissionDelete(input: {
  role: string | null | undefined
  kind: string | null | undefined
  id: string | null | undefined
  confirm?: unknown
}): LifecycleOk | LifecycleDenial {
  if (input.role !== 'owner' && input.role !== 'admin_manager') {
    return { ok: false, status: 403, error: 'Only the platform owner or an admin manager can delete form submissions.' }
  }
  if (input.kind !== 'inquiry' && input.kind !== 'form_submission') {
    return { ok: false, status: 400, error: 'Choose a sales inquiry or a site form submission to delete.' }
  }
  if (!String(input.id ?? '').trim()) return { ok: false, status: 400, error: 'Submission id is required.' }
  if (input.confirm !== true) return { ok: false, status: 400, error: 'Confirm deletion to continue.' }
  return { ok: true }
}
