import { NextResponse } from 'next/server'
import { listAllAuthUsers, requireAdminApi } from '@/lib/admin-auth'

export async function GET(request: Request) {
  const auth = await requireAdminApi('owner')
  if ('error' in auth) return auth.error
  const { service } = auth
  const params = new URL(request.url).searchParams
  const limit = Math.min(Math.max(Number(params.get('limit')) || 100, 1), 500)
  const workspaceId = params.get('workspaceId')
  const eventType = params.get('eventType')

  let query = service.from('workspace_audit_events').select('id, workspace_id, actor_id, event_type, metadata, created_at').order('created_at', { ascending: false }).limit(limit)
  if (workspaceId) query = query.eq('workspace_id', workspaceId)
  if (eventType) query = query.eq('event_type', eventType)

  const [events, workspaces, users, types] = await Promise.all([
    query,
    service.from('workspaces').select('id, name'),
    listAllAuthUsers(service),
    service.from('workspace_audit_events').select('event_type').order('created_at', { ascending: false }).limit(1000),
  ])
  if (events.error) return NextResponse.json({ error: events.error.message }, { status: 500 })

  const workspaceName = new Map((workspaces.data ?? []).map((workspace) => [workspace.id, workspace.name]))
  const emailById = new Map(users.map((user) => [user.id, user.email]))

  return NextResponse.json({
    events: (events.data ?? []).map((event) => ({
      ...event,
      workspace_name: event.workspace_id ? workspaceName.get(event.workspace_id) ?? 'Deleted workspace' : null,
      actor_email: event.actor_id ? emailById.get(event.actor_id) ?? null : null,
    })),
    eventTypes: Array.from(new Set((types.data ?? []).map((row) => row.event_type))).sort(),
    workspaces: (workspaces.data ?? []).map((workspace) => ({ id: workspace.id, name: workspace.name })).sort((a, b) => a.name.localeCompare(b.name)),
    refreshedAt: new Date().toISOString(),
  })
}
