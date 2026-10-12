import { NextResponse } from 'next/server'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { recordAuditEvent } from '@/lib/audit'

async function requireSuperAdmin() {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { supabase, user: null }
  const { data: admin } = await supabase.from('app_admin_roles').select('role').eq('user_id', user.id).eq('role', 'super_admin').maybeSingle()
  return { supabase, user: admin ? user : null }
}

export async function GET() {
  const { user } = await requireSuperAdmin()
  if (!user) return NextResponse.json({ error: 'Super Admin access required.' }, { status: 403 })
  const service = createServiceClient()
  const [{ data: workspaces, error: workspaceError }, { data: members, error: memberError }, { data: subscriptions }, usersResult] = await Promise.all([
    service.from('workspaces').select('id, name, company_name, created_at, created_by').order('created_at', { ascending: false }),
    service.from('workspace_members').select('workspace_id, user_id, role, created_at').order('created_at', { ascending: false }),
    service.from('workspace_subscriptions').select('workspace_id, plan, status'),
    service.auth.admin.listUsers({ page: 1, perPage: 1000 }),
  ])
  if (workspaceError || memberError) return NextResponse.json({ error: workspaceError?.message ?? memberError?.message }, { status: 500 })
  const memberIds = [...new Set((members ?? []).map((member) => member.user_id))]
  const profiles = memberIds.length ? await service.from('profiles').select('id, full_name, company_name').in('id', memberIds) : { data: [] }
  const emails = Object.fromEntries((usersResult.data?.users ?? []).filter((candidate) => memberIds.includes(candidate.id)).map((candidate) => [candidate.id, candidate.email ?? '']))
  const { data: inviteRows } = await service.from('onboarding_invites').select('id, workspace_id, owner_email, owner_name, plan, status, expires_at, created_at').in('status', ['pending', 'password_set']).order('created_at', { ascending: false })
  const activeWorkspaces = new Set((subscriptions ?? []).filter((item) => item.status === 'active').map((item) => item.workspace_id))
  const invites = (inviteRows ?? []).filter((invite) => !activeWorkspaces.has(invite.workspace_id)).map((invite) => ({ ...invite, expired: new Date(invite.expires_at) < new Date() }))
  return NextResponse.json({ workspaces: workspaces ?? [], members: members ?? [], profiles: profiles.data ?? [], subscriptions: subscriptions ?? [], emails, invites })
}

export async function POST(request: Request) {
  const { user } = await requireSuperAdmin()
  if (!user) return NextResponse.json({ error: 'Super Admin access required.' }, { status: 403 })
  const body = await request.json()
  const name = String(body.name ?? '').trim()
  const companyName = String(body.companyName ?? '').trim()
  const ownerName = String(body.ownerName ?? '').trim()
  const ownerEmail = String(body.ownerEmail ?? '').trim().toLowerCase()
  const ownerPassword = String(body.ownerPassword ?? '')
  if (!name || !companyName || !ownerName || !ownerEmail || ownerPassword.length < 8) return NextResponse.json({ error: 'Workspace, company, owner name, owner email, and an 8-character password are required.' }, { status: 400 })
  const service = createServiceClient()
  const { data: owner, error: ownerError } = await service.auth.admin.createUser({ email: ownerEmail, password: ownerPassword, email_confirm: true, user_metadata: { full_name: ownerName } })
  if (ownerError || !owner.user) return NextResponse.json({ error: ownerError?.message ?? 'Unable to create workspace owner.' }, { status: 500 })
  const { data: workspace, error } = await service.from('workspaces').insert({ name, company_name: companyName, description: String(body.description ?? '').trim(), created_by: user.id }).select().single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  const { error: memberError } = await service.from('workspace_members').insert({ workspace_id: workspace.id, user_id: owner.user.id, role: 'workspace_admin' })
  if (memberError) return NextResponse.json({ error: memberError.message }, { status: 500 })
  await recordAuditEvent(service, { actorId: user.id, workspaceId: workspace.id, eventType: 'workspace_created', metadata: { workspaceName: name, companyName, ownerUserId: owner.user.id, ownerEmail } })
  return NextResponse.json({ workspace }, { status: 201 })
}
