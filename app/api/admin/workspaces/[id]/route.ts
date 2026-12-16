import { NextResponse } from 'next/server'
import { listAllAuthUsers, requireAdminApi } from '@/lib/admin-auth'
import { recordAuditEvent } from '@/lib/audit'
import { getWorkspaceEntitlements, ENTITLEMENTS } from '@/lib/entitlements'
import { seatCount } from '@/lib/admin-workspace-stats'
import { mirroredCampaignCount } from '@/lib/campaign-sequence-reconcile'
import { formatActiveDuration, isProtectedWorkspace, subscriptionExpiry, workspaceLifecycleStatus } from '@/lib/admin-lifecycle'
import { resolveSubscription } from '@/lib/entitlements'
import { applyWorkspaceLifecycle } from '@/lib/admin-workspace-lifecycle-server'

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdminApi('workspaces')
  if ('error' in auth) return auth.error
  const { service } = auth
  const { id } = await params

  const { data: workspace } = await service.from('workspaces').select('*').eq('id', id).maybeSingle()
  if (!workspace) return NextResponse.json({ error: 'Workspace not found.' }, { status: 404 })

  const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1)).toISOString()
  const count = async (table: string, filter?: (query: any) => any) => {
    const base = service.from(table).select('*', { count: 'exact', head: true }).eq('workspace_id', id)
    const { count: total } = await (filter ? filter(base) : base)
    return total ?? 0
  }

  const [subscription, members, invitations, onboarding, transactions, audit, campaigns, connections, smtp, entitlements, users, campaignTotal, tasksOpen, tasksTotal, briefings, discoveries, smsMonth, smsTotal, branches] = await Promise.all([
    service.from('workspace_subscriptions').select('*').eq('workspace_id', id).maybeSingle(),
    service.from('workspace_members').select('user_id, role, created_at').eq('workspace_id', id).order('created_at'),
    service.from('workspace_invitations').select('id, email, role, status, created_at').eq('workspace_id', id).order('created_at', { ascending: false }),
    service.from('onboarding_invites').select('id, owner_email, owner_name, plan, status, expires_at, created_at').eq('workspace_id', id).order('created_at', { ascending: false }),
    service.from('billing_transactions').select('reference, plan, amount, currency, status, created_at').eq('workspace_id', id).order('created_at', { ascending: false }).limit(20),
    service.from('workspace_audit_events').select('id, actor_id, event_type, metadata, created_at').eq('workspace_id', id).order('created_at', { ascending: false }).limit(25),
    service.from('campaigns').select('id, name, status, channel, created_at').eq('workspace_id', id).order('created_at', { ascending: false }).limit(8),
    service.from('marketing_connections').select('provider, display_name, token_expires_at, created_at').eq('workspace_id', id),
    service.from('workspace_smtp_settings').select('host, port, from_email, from_name, updated_at').eq('workspace_id', id).maybeSingle(),
    getWorkspaceEntitlements(service, id),
    listAllAuthUsers(service),
    Promise.all([
      service.from('campaigns').select('name, workspace_id, status').eq('workspace_id', id),
      service.from('sequences').select('id, name, workspace_id, status').eq('workspace_id', id),
    ]).then(([campaignRows, sequenceRows]) =>
      mirroredCampaignCount(campaignRows.data ?? [], sequenceRows.data ?? [])),
    count('tasks', (query) => query.neq('status', 'done').neq('status', 'completed').neq('status', 'cancelled')),
    count('tasks'),
    count('briefings'),
    count('prospect_discoveries'),
    count('sms_messages', (query) => query.gte('created_at', monthStart)),
    count('sms_messages'),
    count('restaurant_branches'),
  ])

  const userById = new Map(users.map((user) => [user.id, user]))
  const memberIds = (members.data ?? []).map((member) => member.user_id)
  const profiles = memberIds.length ? (await service.from('profiles').select('id, full_name').in('id', memberIds)).data ?? [] : []
  const nameById = new Map(profiles.map((profile) => [profile.id, profile.full_name]))
  const owner = workspace.created_by ? userById.get(workspace.created_by) : null
  // Match Pipeline/Reporting population: saved prospects of all
  // workspace members, archived (merged-away) excluded, one per lead.
  // Counting only the creator including archived rows disagreed.
  let savedRows: { lead_id: string; archived_at?: string | null }[] = []
  if (memberIds.length) {
    const withArchive = await service.from('saved_leads').select('lead_id, archived_at').in('user_id', memberIds)
    savedRows = withArchive.error
      ? (await service.from('saved_leads').select('lead_id').in('user_id', memberIds)).data ?? []
      : withArchive.data ?? []
  }
  const savedLeads = new Set(savedRows.filter((row) => !row.archived_at).map((row) => row.lead_id)).size

  const lifecycle = workspaceLifecycleStatus(workspace)
  const expiry = subscriptionExpiry(subscription.data ?? null, resolveSubscription(subscription.data ?? null))
  return NextResponse.json({
    workspace: { ...workspace, owner_email: owner?.email ?? null, lifecycle_status: lifecycle, protected: isProtectedWorkspace({ ...workspace, owner_email: owner?.email ?? null, actorId: auth.user.id }), active_for: formatActiveDuration(workspace.created_at, workspace.deleted_at ?? workspace.suspended_at ?? null), subscription_expires_at: expiry.expiresAt, subscription_expiry_label: expiry.label },
    currentUserRole: auth.role,
    subscription: subscription.data,
    entitlements,
    plans: ENTITLEMENTS,
    members: (members.data ?? []).map((member) => {
      const user = userById.get(member.user_id)
      return { ...member, email: user?.email ?? null, full_name: nameById.get(member.user_id) ?? null, last_sign_in_at: user?.last_sign_in_at ?? null, suspended: !!user?.banned_until && new Date(user.banned_until) > new Date() }
    }),
    invitations: invitations.data ?? [],
    onboarding: onboarding.data ?? [],
    transactions: transactions.data ?? [],
    audit: (audit.data ?? []).map((event) => ({ ...event, actor_email: userById.get(event.actor_id)?.email ?? null })),
    campaigns: campaigns.data ?? [],
    connections: connections.data ?? [],
    smtp: smtp.data,
    usage: { seats: seatCount(memberIds.length, Boolean(workspace.created_by)), savedLeads, campaigns: campaignTotal, tasksOpen, tasksTotal, briefings, discoveries, smsMonth, smsTotal, restaurantBranches: branches },
  })
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdminApi('workspaces')
  if ('error' in auth) return auth.error
  const { id } = await params
  const body = await request.json().catch(() => ({}))
  const patch: Record<string, string> = {}
  for (const [key, column] of [['name', 'name'], ['companyName', 'company_name'], ['description', 'description'], ['offer', 'offer'], ['audience', 'audience'], ['geography', 'geography'], ['tone', 'tone'], ['outreachRules', 'outreach_rules']] as const) {
    if (typeof body[key] === 'string') patch[column] = body[key].trim()
  }
  if ('name' in patch && !patch.name) return NextResponse.json({ error: 'Workspace name cannot be empty.' }, { status: 400 })
  if (!Object.keys(patch).length) return NextResponse.json({ error: 'Nothing to update.' }, { status: 400 })
  const { error } = await auth.service.from('workspaces').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  await recordAuditEvent(auth.service, { actorId: auth.user.id, workspaceId: id, eventType: 'admin_workspace_updated', metadata: { fields: Object.keys(patch) } })
  return NextResponse.json({ updated: true })
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  // Soft-delete only (16 Dec 2026): the previous hard delete cascaded into
  // subscription/billing rows. Owner-only, exact-name confirmation, extra
  // safeguard for protected/internal workspaces, billing/audit preserved.
  const auth = await requireAdminApi('owner')
  if ('error' in auth) return auth.error
  const { id } = await params
  const body = await request.json().catch(() => ({}))
  return applyWorkspaceLifecycle(auth.service, auth.user, id, {
    action: 'delete',
    confirmName: String(body.confirmName ?? body.confirm ?? ''),
    confirmProtected: String(body.confirmProtected ?? ''),
    reason: String(body.reason ?? ''),
  })
}
