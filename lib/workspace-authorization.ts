import { NextResponse } from 'next/server'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { resolveSessionUser } from '@/lib/session-user'
import { INACTIVE_ACCOUNT_MESSAGE, isInactiveAccount, workspaceBlockedMessage, workspaceLifecycleStatus } from '@/lib/admin-lifecycle'

export async function authorizeWorkspace(workspaceId: string, options: { write?: boolean } = {}) {
  if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(workspaceId)) {
    return { response: NextResponse.json({ error: 'A valid workspace id is required.' }, { status: 400 }) }
  }

  const supabase = await createServerClient()
  const user = await resolveSessionUser(supabase.auth)
  if (!user) {
    return { response: NextResponse.json({ error: 'Sign in required.' }, { status: 401 }) }
  }

  const service = createServiceClient()
  const { data: membership, error } = await service
    .from('workspace_members')
    .select('role')
    .eq('workspace_id', workspaceId)
    .eq('user_id', user.id)
    .maybeSingle()

  if (error) {
    console.error('[workspace-authorization] membership lookup failed', error)
    return { response: NextResponse.json({ error: 'Workspace access could not be verified.' }, { status: 500 }) }
  }
  if (!membership) {
    return { response: NextResponse.json({ error: 'You do not have access to this workspace.' }, { status: 403 }) }
  }
  if (isInactiveAccount(user.app_metadata)) {
    return { response: NextResponse.json({ error: INACTIVE_ACCOUNT_MESSAGE, code: 'account_inactive' }, { status: 403 }) }
  }
  // Admin suspend/soft-delete blocks member access (16 Dec 2026). Columns
  // arrive with migration 202612160001; pre-migration there is nothing to
  // block, so a missing-column error falls through, other errors fail closed.
  const lifecycle = await service.from('workspaces').select('status, suspended_at, deleted_at').eq('id', workspaceId).maybeSingle()
  if (lifecycle.error && lifecycle.error.code !== '42703' && lifecycle.error.code !== 'PGRST204') {
    console.error('[workspace-authorization] lifecycle lookup failed', lifecycle.error)
    return { response: NextResponse.json({ error: 'Workspace access could not be verified.' }, { status: 500 }) }
  }
  const blocked = workspaceBlockedMessage(workspaceLifecycleStatus(lifecycle.data))
  if (blocked) {
    return { response: NextResponse.json({ error: blocked, code: 'workspace_inactive' }, { status: 403 }) }
  }

  if (options.write) {
    const { billingWriteGuard } = await import('@/lib/entitlements')
    const suspended = await billingWriteGuard(service, workspaceId)
    if (suspended) return { response: suspended }
  }
  return { user, service, role: String(membership.role ?? '').toLowerCase() }
}
