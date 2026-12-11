import { NextResponse } from 'next/server'
import { authorizeWorkspace } from '@/lib/workspace-authorization'
import { isAccountProvider } from '@/lib/email-calendar-oauth'

export async function DELETE(request: Request, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params
  if (!isAccountProvider(provider)) return NextResponse.json({ error: 'Choose Google or Microsoft.' }, { status: 400 })
  const workspaceId = new URL(request.url).searchParams.get('workspaceId')?.trim() ?? ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })

  const auth = await authorizeWorkspace(workspaceId, { write: true })
  if ('response' in auth) return auth.response

  const { error } = await auth.service
    .from('workspace_oauth_connections')
    .delete()
    .eq('workspace_id', workspaceId)
    .eq('user_id', auth.user.id)
    .eq('provider', provider)
  if (error) {
    console.error('[email-calendar] failed to disconnect account', error)
    return NextResponse.json({ error: 'The account could not be disconnected.' }, { status: 500 })
  }
  return NextResponse.json({ ok: true })
}
