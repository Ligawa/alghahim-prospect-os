import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/server'

export async function crmWorkspaceError(service: ReturnType<typeof createServiceClient>, workspaceId: string) {
  const { data: workspace, error } = await service
    .from('workspaces')
    .select('crm_enabled')
    .eq('id', workspaceId)
    .maybeSingle()

  if (error) {
    console.error('[crm-access] workspace module lookup failed', error)
    const schemaMissing = error.code === '42703' || error.code === 'PGRST204'
    return NextResponse.json({
      error: schemaMissing
        ? 'CRM module settings are not set up. Apply the CRM foundation migration, then reload.'
        : 'Workspace CRM settings could not be loaded.',
    }, { status: schemaMissing ? 503 : 500 })
  }
  if (!workspace) return NextResponse.json({ error: 'Workspace not found.' }, { status: 404 })
  if (workspace.crm_enabled === false) {
    return NextResponse.json({ error: 'Enable CRM for this workspace to use CRM features.' }, { status: 403 })
  }
  return null
}
