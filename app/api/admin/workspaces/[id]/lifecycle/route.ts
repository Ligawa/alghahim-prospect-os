import { NextResponse } from 'next/server'
import { requireAdminApi } from '@/lib/admin-auth'
import { applyWorkspaceLifecycle } from '@/lib/admin-workspace-lifecycle-server'
import type { WorkspaceLifecycleAction } from '@/lib/admin-lifecycle'

const ACTIONS: WorkspaceLifecycleAction[] = ['suspend', 'reactivate', 'delete']

/** Owner-only workspace suspend / reactivate / soft-delete. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdminApi('owner')
  if ('error' in auth) return auth.error
  const { id } = await params
  const body = await request.json().catch(() => ({}))
  const action = String(body.action ?? '') as WorkspaceLifecycleAction
  if (!ACTIONS.includes(action)) return NextResponse.json({ error: 'Unknown action.' }, { status: 400 })
  return applyWorkspaceLifecycle(auth.service, auth.user, id, {
    action,
    confirmName: String(body.confirmName ?? body.confirm ?? ''),
    confirmProtected: String(body.confirmProtected ?? ''),
    reason: String(body.reason ?? ''),
  })
}
