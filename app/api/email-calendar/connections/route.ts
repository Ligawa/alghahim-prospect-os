import { NextResponse } from 'next/server'
import { authorizeWorkspace } from '@/lib/workspace-authorization'
import { accountProviderConfigured, type AccountProvider } from '@/lib/email-calendar-oauth'

export async function GET(request: Request) {
  const workspaceId = new URL(request.url).searchParams.get('workspaceId')?.trim() ?? ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })

  const auth = await authorizeWorkspace(workspaceId)
  if ('response' in auth) return auth.response

  const { data, error } = await auth.service
    .from('workspace_oauth_connections')
    .select('provider, external_email, display_name, scopes, token_expires_at, connected_at')
    .eq('workspace_id', workspaceId)
    .eq('user_id', auth.user.id)
  if (error) {
    console.error('[email-calendar] connection lookup failed', error)
    return NextResponse.json({ error: 'Connected accounts could not be loaded.' }, { status: 500 })
  }

  const providers: AccountProvider[] = ['google', 'microsoft']
  return NextResponse.json({
    connections: data ?? [],
    configured: Object.fromEntries(providers.map((provider) => [provider, accountProviderConfigured(provider)])),
  })
}
