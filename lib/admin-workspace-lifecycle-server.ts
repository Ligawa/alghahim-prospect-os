import { NextResponse } from 'next/server'
import type { SupabaseClient, User } from '@supabase/supabase-js'
import { recordAdminAuditLog, recordAuditEvent } from '@/lib/audit'
import {
  validateWorkspaceLifecycle,
  workspaceLifecycleStatus,
  type WorkspaceLifecycleAction,
} from '@/lib/admin-lifecycle'

/**
 * Owner-only workspace suspend / reactivate / soft-delete (16 Dec 2026).
 * Soft-delete only: the workspaces row, members, subscription,
 * billing_transactions and audit rows all stay. Access is blocked by
 * authorizeWorkspace (lib/workspace-authorization) reading status.
 * Requires migration 202612160001; before it is applied this returns a
 * clear 503 instead of pretending the action worked.
 */
export async function applyWorkspaceLifecycle(
  service: SupabaseClient,
  actor: User,
  workspaceId: string,
  input: { action: WorkspaceLifecycleAction; confirmName?: string | null; confirmProtected?: string | null; reason?: string | null },
) {
  const full = await service
    .from('workspaces')
    .select('id, name, company_name, created_by, status, suspended_at, deleted_at')
    .eq('id', workspaceId)
    .maybeSingle()
  if (full.error && (full.error.code === '42703' || full.error.code === 'PGRST204')) {
    return NextResponse.json(
      { error: 'Workspace suspend/delete is not set up yet. Apply migration 202612160001_admin_user_workspace_lifecycle.sql, then retry. Nothing was changed.' },
      { status: 503 },
    )
  }
  if (full.error) return NextResponse.json({ error: full.error.message }, { status: 500 })
  const workspace = full.data
  if (!workspace) return NextResponse.json({ error: 'Workspace not found.' }, { status: 404 })

  let ownerEmail: string | null = null
  if (workspace.created_by) {
    const { data } = await service.auth.admin.getUserById(workspace.created_by)
    ownerEmail = data?.user?.email ?? null
  }

  const verdict = validateWorkspaceLifecycle({
    actorId: actor.id,
    actorEmail: actor.email,
    action: input.action,
    workspace: { ...workspace, owner_email: ownerEmail },
    confirmName: input.confirmName,
    confirmProtected: input.confirmProtected,
  })
  if (!verdict.ok) return NextResponse.json({ error: verdict.error }, { status: verdict.status })

  const now = new Date().toISOString()
  const reason = String(input.reason ?? '').trim().slice(0, 500) || null
  const patch: Record<string, unknown> =
    input.action === 'delete'
      ? { status: 'deleted', deleted_at: now, deleted_by: actor.id, lifecycle_reason: reason, updated_at: now }
      : input.action === 'suspend'
        ? { status: 'suspended', suspended_at: now, suspended_by: actor.id, lifecycle_reason: reason, updated_at: now }
        : { status: 'active', suspended_at: null, suspended_by: null, deleted_at: null, deleted_by: null, lifecycle_reason: reason, updated_at: now }

  const { error } = await service.from('workspaces').update(patch).eq('id', workspaceId)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const eventType =
    input.action === 'delete'
      ? 'admin_workspace_soft_deleted'
      : input.action === 'suspend'
        ? 'admin_workspace_suspended'
        : 'admin_workspace_reactivated'
  const metadata = {
    workspaceId,
    name: workspace.name,
    previousStatus: workspaceLifecycleStatus(workspace),
    newStatus: patch.status,
    reason,
    preserved: ['billing_transactions', 'workspace_subscriptions', 'workspace_audit_events', 'admin_audit_log', 'workspace_members'],
  }
  await recordAuditEvent(service, { actorId: actor.id, workspaceId, eventType, metadata })
  await recordAdminAuditLog(service, {
    actorEmail: actor.email ?? '',
    action: eventType,
    workspaceId,
    detail: `${workspace.name}: ${metadata.previousStatus} -> ${String(patch.status)}${reason ? ` (${reason})` : ''}`,
    metadata,
  })

  return NextResponse.json({
    ok: true,
    status: patch.status,
    message:
      input.action === 'delete'
        ? 'Workspace deleted (soft-delete). Members can no longer access it; billing and audit records are preserved.'
        : input.action === 'suspend'
          ? 'Workspace suspended. Members can no longer access it until reactivated; billing and audit records are preserved.'
          : 'Workspace reactivated.',
  })
}
