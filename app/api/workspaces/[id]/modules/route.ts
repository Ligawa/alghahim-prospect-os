import { NextResponse } from 'next/server'
import { recordAuditEvent } from '@/lib/audit'
import { authorizeWorkspace } from '@/lib/workspace-authorization'

const MODULE_ADMIN_ROLES = new Set(['workspace_admin', 'workspace_owner', 'admin', 'owner'])

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const auth = await authorizeWorkspace(id, { write: true })
  if ('response' in auth) return auth.response
  if (!MODULE_ADMIN_ROLES.has(auth.role)) {
    return NextResponse.json({ error: 'Only workspace admins and owners can change modules.' }, { status: 403 })
  }

  const body: unknown = await request.json().catch(() => null)
  if (typeof body !== 'object' || body === null || Array.isArray(body) || !('crmEnabled' in body) || typeof body.crmEnabled !== 'boolean') {
    return NextResponse.json({ error: 'Choose whether the CRM module should be enabled.' }, { status: 400 })
  }

  const crmEnabled = body.crmEnabled
  const { data, error } = await auth.service
    .from('workspaces')
    .update({ crm_enabled: crmEnabled })
    .eq('id', id)
    .select('id, crm_enabled')
    .maybeSingle()

  if (error) {
    console.error('[workspace-modules] update failed', { workspaceId: id, error })
    const schemaMissing = error.code === '42703' || error.code === 'PGRST204'
    return NextResponse.json({
      error: schemaMissing
        ? 'CRM module settings are not available yet. Apply the optional CRM foundation migration, then try again.'
        : 'Workspace modules could not be updated. Check the database connection and try again.',
    }, { status: schemaMissing ? 503 : 500 })
  }
  if (!data) return NextResponse.json({ error: 'Workspace not found.' }, { status: 404 })

  await recordAuditEvent(auth.service, {
    actorId: auth.user.id,
    workspaceId: id,
    eventType: 'workspace_module_updated',
    metadata: { module: 'crm', enabled: data.crm_enabled },
  })

  return NextResponse.json({ module: 'crm', enabled: data.crm_enabled })
}
