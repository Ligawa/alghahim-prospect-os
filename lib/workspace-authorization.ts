import { NextResponse } from 'next/server'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { resolveSessionUser } from '@/lib/session-user'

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

  if (options.write) {
    const { billingWriteGuard } = await import('@/lib/entitlements')
    const suspended = await billingWriteGuard(service, workspaceId)
    if (suspended) return { response: suspended }
  }
  return { user, service, role: String(membership.role ?? '').toLowerCase() }
}
