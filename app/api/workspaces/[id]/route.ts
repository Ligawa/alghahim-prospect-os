import { NextResponse } from 'next/server'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { recordAuditEvent } from '@/lib/audit'

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) { const supabase = await createServerClient(); const { data: { user } } = await supabase.auth.getUser(); if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 }); if (String(user.app_metadata?.role ?? '') !== 'admin') return NextResponse.json({ error: 'Only admins can archive workspaces.' }, { status: 403 }); const { id } = await params; const { data, error } = await supabase.from('workspaces').delete().eq('id', id).eq('created_by', user.id).select('id').maybeSingle(); if (error) return NextResponse.json({ error: error.message }, { status: 500 }); if (!data) return NextResponse.json({ error: 'Workspace was not found or you are not its owner.' }, { status: 404 }); await recordAuditEvent(createServiceClient(), { actorId: user.id, workspaceId: id, eventType: 'workspace_deleted', metadata: {} }); return NextResponse.json({ deleted: true }); }

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 })
  const { id } = await params
  const { data: membership } = await supabase.from('workspace_members').select('role').eq('workspace_id', id).eq('user_id', user.id).maybeSingle()
  if (!membership || !['workspace_admin', 'admin', 'manager'].includes(membership.role)) return NextResponse.json({ error: 'Only workspace admins and managers can edit company settings.' }, { status: 403 })
  const body = await request.json()
  const patch = { name: String(body.name ?? '').trim(), company_name: String(body.companyName ?? '').trim(), description: String(body.description ?? '').trim(), offer: String(body.offer ?? '').trim(), audience: String(body.audience ?? '').trim(), geography: String(body.geography ?? '').trim(), tone: String(body.tone ?? 'professional').trim(), goals: Array.isArray(body.goals) ? body.goals.map(String) : [], outreach_rules: String(body.outreachRules ?? '').trim(), updated_at: new Date().toISOString() }
  if (!patch.name || !patch.company_name) return NextResponse.json({ error: 'Workspace and company names are required.' }, { status: 400 })
  const { data, error } = await supabase.from('workspaces').update(patch).eq('id', id).select().maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!data) return NextResponse.json({ error: 'Workspace was not updated. Check that you have admin or manager access to this workspace.' }, { status: 403 })
  await recordAuditEvent(createServiceClient(), { actorId: user.id, workspaceId: id, eventType: 'workspace_updated', metadata: { fields: Object.keys(patch).filter((field) => field !== 'updated_at') } })
  return NextResponse.json({ workspace: data })
}
