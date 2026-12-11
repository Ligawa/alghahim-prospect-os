import { NextResponse } from 'next/server'
import { authorizeWorkspace } from '@/lib/workspace-authorization'

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const workspaceId = new URL(request.url).searchParams.get('workspaceId')?.trim() ?? ''
  if (!id || !workspaceId) return NextResponse.json({ error: 'Event and workspace ids are required.' }, { status: 400 })

  const auth = await authorizeWorkspace(workspaceId, { write: true })
  if ('response' in auth) return auth.response

  const { error } = await auth.service
    .from('crm_calendar_events')
    .delete()
    .eq('id', id)
    .eq('workspace_id', workspaceId)

  if (error) {
    console.error('[calendar] event deletion failed', error)
    return NextResponse.json({ error: 'The calendar event could not be deleted.' }, { status: 500 })
  }
  return NextResponse.json({ ok: true })
}
