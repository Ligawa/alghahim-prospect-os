import { WorkspaceDetail } from '@/components/admin/workspace-detail'

export default async function AdminWorkspaceDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return <WorkspaceDetail id={id} />
}
