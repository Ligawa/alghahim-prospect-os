import { redirect } from 'next/navigation'
import { ProspectDetailPage } from '@/components/prospect-detail-page'
import { createServerClient } from '@/lib/supabase/server'

const returnViews = new Set(['Prospects', 'Contacts', 'Companies', 'Pipeline', 'Outreach', 'Overview', 'Tasks'])

export default async function ProspectPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ from?: string; workspaceId?: string }>
}) {
  const [{ id }, search] = await Promise.all([params, searchParams])
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: memberships, error: membershipError } = await supabase
    .from('workspace_members')
    .select('workspace_id')
    .eq('user_id', user.id)
    .order('created_at', { ascending: true })
  if (membershipError) throw membershipError
  const workspaceId = search.workspaceId && memberships?.some((item) => item.workspace_id === search.workspaceId)
    ? search.workspaceId
    : memberships?.[0]?.workspace_id
  if (!workspaceId) redirect('/')

  const { data: workspace, error: workspaceError } = await supabase
    .from('workspaces')
    .select('crm_enabled')
    .eq('id', workspaceId)
    .maybeSingle()
  if (workspaceError) throw workspaceError

  const returnView = search.from && returnViews.has(search.from) ? search.from : 'Prospects'
  return <ProspectDetailPage prospectId={id} returnView={returnView} workspaceId={workspaceId} crmEnabled={workspace?.crm_enabled !== false} />
}
