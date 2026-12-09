import { NextResponse } from 'next/server'
import { accountAuthorizationUrl, accountEncryptionKeyConfigured, accountProviderConfigured, isAccountProvider } from '@/lib/email-calendar-oauth'
import { authorizeWorkspace } from '@/lib/workspace-authorization'

export async function GET(request: Request, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params
  if (!isAccountProvider(provider)) return NextResponse.json({ error: 'Choose Google or Microsoft.' }, { status: 400 })
  if (!accountProviderConfigured(provider)) {
    return NextResponse.json({ error: `${provider === 'google' ? 'Google' : 'Microsoft'} OAuth credentials are not configured.` }, { status: 503 })
  }
  if (!accountEncryptionKeyConfigured()) {
    return NextResponse.json({ error: 'Configure SUPABASE_SECRET_KEY or SUPABASE_JWT_SECRET before connecting accounts.' }, { status: 503 })
  }

  const workspaceId = new URL(request.url).searchParams.get('workspaceId')?.trim() ?? ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })
  const auth = await authorizeWorkspace(workspaceId)
  if ('response' in auth) return auth.response

  return NextResponse.redirect(accountAuthorizationUrl(request, workspaceId, auth.user.id, provider))
}
