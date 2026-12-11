import { NextResponse } from 'next/server'
import { listAllAuthUsers, requireAdminApi } from '@/lib/admin-auth'
import { resolveSubscription } from '@/lib/entitlements'
import { seatCount } from '@/lib/admin-workspace-stats'
import { mirroredCampaignCountsByWorkspace } from '@/lib/campaign-sequence-reconcile'

export async function GET() {
  const auth = await requireAdminApi('workspaces')
  if ('error' in auth) return auth.error
  const { service } = auth

  const [workspaces, subscriptions, members, campaigns, sequences, users] = await Promise.all([
    service.from('workspaces').select('id, name, company_name, created_by, created_at, updated_at').order('created_at', { ascending: false }),
    service.from('workspace_subscriptions').select('workspace_id, plan, status, current_period_end, paystack_subscription_code'),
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
  const now = Date.now()

  const rows = (workspaces.data ?? []).map((workspace) => {
    const sub = subById.get(workspace.id)
    const resolved = resolveSubscription(sub ?? null)
    const live = resolved.tier !== 'free'
    const owner = workspace.created_by ? userById.get(workspace.created_by) : null
    return {
      ...workspace,
      owner_email: owner?.email ?? null,
      plan: resolved.tier,
      subscription_status: sub?.status ?? null,
      current_period_end: sub?.current_period_end ?? null,
      manual: !!sub && !sub.paystack_subscription_code && live,
      members: seatCount(memberCounts[workspace.id] ?? 0, Boolean(workspace.created_by)),
      campaigns: campaignCounts[workspace.id] ?? 0,
    }
  })
  return NextResponse.json({ workspaces: rows })
}
