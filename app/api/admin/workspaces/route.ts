import { NextResponse } from 'next/server'
import { listAllAuthUsers, requireAdminApi } from '@/lib/admin-auth'
import { resolveSubscription, type SubscriptionRow } from '@/lib/entitlements'
import { seatCount } from '@/lib/admin-workspace-stats'
import { mirroredCampaignCountsByWorkspace } from '@/lib/campaign-sequence-reconcile'
import { formatActiveDuration, isProtectedWorkspace, subscriptionExpiry, workspaceLifecycleStatus } from '@/lib/admin-lifecycle'

export async function GET() {
  const auth = await requireAdminApi('workspaces')
  if ('error' in auth) return auth.error
  const { service } = auth

  // Lifecycle columns arrive with migration 202612160001; fall back to the
  // pre-migration column list so the list never breaks before it is applied.
  let workspaces = await service.from('workspaces').select('id, name, company_name, created_by, created_at, updated_at, status, suspended_at, deleted_at').order('created_at', { ascending: false })
  if (workspaces.error && (workspaces.error.code === '42703' || workspaces.error.code === 'PGRST204')) {
    workspaces = await service.from('workspaces').select('id, name, company_name, created_by, created_at, updated_at').order('created_at', { ascending: false }) as typeof workspaces
  }
  let subscriptions = await service.from('workspace_subscriptions').select('workspace_id, plan, status, current_period_start, current_period_end, trial_started_at, trial_ends_at, grace_ends_at, comp_until, paystack_subscription_code')
  if (subscriptions.error && (subscriptions.error.code === '42703' || subscriptions.error.code === 'PGRST204')) {
    subscriptions = await service.from('workspace_subscriptions').select('workspace_id, plan, status, current_period_end, paystack_subscription_code') as typeof subscriptions
  }
  const [members, campaigns, sequences, users] = await Promise.all([
    service.from('workspace_members').select('workspace_id'),
    service.from('campaigns').select('name, workspace_id, status'),
    service.from('sequences').select('id, name, workspace_id, status'),
    listAllAuthUsers(service),
  ])
  if (workspaces.error) return NextResponse.json({ error: workspaces.error.message }, { status: 500 })

  const tally = (rows: { workspace_id: string | null }[] | null) => (rows ?? []).reduce<Record<string, number>>((acc, row) => { if (row.workspace_id) acc[row.workspace_id] = (acc[row.workspace_id] ?? 0) + 1; return acc }, {})
  const memberCounts = tally(members.data)
  const campaignCounts = mirroredCampaignCountsByWorkspace(campaigns.data ?? [], sequences.data ?? [])
  const subById = new Map((subscriptions.data ?? []).map((sub) => [sub.workspace_id, sub]))
  const userById = new Map(users.map((user) => [user.id, user]))

  const rows = (workspaces.data ?? []).map((workspace) => {
    const sub = subById.get(workspace.id) as (SubscriptionRow & Record<string, unknown>) | undefined
    const resolved = resolveSubscription(sub ?? null)
    const live = resolved.tier !== 'free'
    const owner = workspace.created_by ? userById.get(workspace.created_by) : null
    const lifecycle = workspaceLifecycleStatus(workspace as { status?: string | null; suspended_at?: string | null; deleted_at?: string | null })
    const expiry = subscriptionExpiry(sub ?? null, resolved)
    return {
      ...workspace,
      owner_email: owner?.email ?? null,
      lifecycle_status: lifecycle,
      protected: isProtectedWorkspace({ ...workspace, owner_email: owner?.email ?? null, actorId: auth.user.id }),
      active_for: formatActiveDuration(workspace.created_at, (workspace as { deleted_at?: string | null }).deleted_at ?? (workspace as { suspended_at?: string | null }).suspended_at ?? null),
      plan: resolved.tier,
      subscription_status: sub?.status ?? null,
      subscription_state: resolved.state,
      current_period_start: sub?.current_period_start ?? null,
      current_period_end: sub?.current_period_end ?? null,
      trial_ends_at: sub?.trial_ends_at ?? null,
      grace_ends_at: sub?.grace_ends_at ?? resolved.graceEndsAt,
      subscription_expires_at: expiry.expiresAt,
      subscription_expiry_label: expiry.label,
      manual: !!sub && !sub.paystack_subscription_code && live,
      members: seatCount(memberCounts[workspace.id] ?? 0, Boolean(workspace.created_by)),
      campaigns: campaignCounts[workspace.id] ?? 0,
    }
  })
  return NextResponse.json({ workspaces: rows, currentUserRole: auth.role })
}
