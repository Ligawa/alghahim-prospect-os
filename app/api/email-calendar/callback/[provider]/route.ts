import { NextResponse } from 'next/server'
import { accountEncryptionKeyConfigured, accountProviderConfigured, accountRedirectUri, isAccountProvider, verifyAccountState } from '@/lib/email-calendar-oauth'
import { encryptSmtpPassword } from '@/lib/smtp-crypto'
import { authorizeWorkspace } from '@/lib/workspace-authorization'

type ProviderTokens = {
  access_token?: string
  refresh_token?: string
  expires_in?: number
  scope?: string
  error?: string
  error_description?: string
}

async function tokenRequest(url: string, values: Record<string, string>): Promise<ProviderTokens & { access_token: string }> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(values),
    cache: 'no-store',
    signal: AbortSignal.timeout(15000),
  })
  const body = await response.json().catch(() => ({})) as ProviderTokens
  if (!response.ok || !body.access_token) {
    throw new Error(body.error_description ?? body.error ?? `OAuth token request failed (${response.status}).`)
  }
  return body as ProviderTokens & { access_token: string }
}

export async function GET(request: Request, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params
  const origin = new URL(request.url).origin
  const redirectBack = (status: 'connected' | 'error', detail?: string) => {
    const url = new URL('/', origin)
    url.searchParams.set('integration', status)
    url.searchParams.set('provider', provider)
    if (detail) url.searchParams.set('detail', detail.slice(0, 180))
    return NextResponse.redirect(url)
  }
  if (!isAccountProvider(provider)) return redirectBack('error', 'Unknown account provider.')

  const query = new URL(request.url).searchParams
  if (query.get('error')) return redirectBack('error', query.get('error_description') ?? 'Access was not granted.')
  const state = verifyAccountState(query.get('state'))
  const code = query.get('code')
  if (!state || state.provider !== provider || !code) return redirectBack('error', 'The connection expired. Please try again.')
  if (!accountProviderConfigured(provider)) return redirectBack('error', 'OAuth credentials are not configured.')
  if (!accountEncryptionKeyConfigured()) return redirectBack('error', 'Secure token encryption is not configured.')

  const auth = await authorizeWorkspace(state.workspaceId)
  if ('response' in auth || auth.user.id !== state.userId) {
    return redirectBack('error', 'This connection was started by a different user or workspace.')
  }

  try {
    const redirectUri = accountRedirectUri(request, provider)
    const tokens = provider === 'google'
      ? await tokenRequest('https://oauth2.googleapis.com/token', {
        code,
        client_id: (process.env.GOOGLE_CLIENT_ID ?? process.env.GOOGLE_OAUTH_CLIENT_ID)!,
        client_secret: (process.env.GOOGLE_CLIENT_SECRET ?? process.env.GOOGLE_OAUTH_CLIENT_SECRET)!,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      })
      : await tokenRequest('https://login.microsoftonline.com/common/oauth2/v2.0/token', {
        code,
        client_id: process.env.MICROSOFT_OAUTH_CLIENT_ID!,
        client_secret: process.env.MICROSOFT_OAUTH_CLIENT_SECRET!,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
        scope: 'openid email profile offline_access User.Read Mail.Send Calendars.ReadWrite',
      })

    const profileUrl = provider === 'google'
      ? 'https://www.googleapis.com/oauth2/v2/userinfo'
      : 'https://graph.microsoft.com/v1.0/me?$select=id,displayName,mail,userPrincipalName'
    const profileResponse = await fetch(profileUrl, {
      headers: { Authorization: `Bearer ${tokens.access_token}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
    })
    const profile = await profileResponse.json().catch(() => ({})) as {
      id?: string
      sub?: string
      email?: string
      mail?: string
      userPrincipalName?: string
      name?: string
      displayName?: string
    }
    const email = String(profile.email ?? profile.mail ?? profile.userPrincipalName ?? '').trim().toLowerCase()
    const externalId = String(profile.sub ?? profile.id ?? '').trim()
    if (!profileResponse.ok || !email || !externalId) throw new Error('The provider did not return a usable account identity.')

    const { data: existing, error: existingError } = await auth.service
      .from('workspace_oauth_connections')
      .select('refresh_token_encrypted')
      .eq('workspace_id', state.workspaceId)
      .eq('user_id', state.userId)
      .eq('provider', provider)
      .maybeSingle()
    if (existingError) throw new Error('The existing account connection could not be checked.')

    const { error: saveError } = await auth.service
      .from('workspace_oauth_connections')
      .upsert({
        workspace_id: state.workspaceId,
        user_id: state.userId,
        provider,
        external_id: externalId,
        external_email: email,
        display_name: profile.name ?? profile.displayName ?? email,
        access_token_encrypted: encryptSmtpPassword(tokens.access_token),
        refresh_token_encrypted: tokens.refresh_token
          ? encryptSmtpPassword(tokens.refresh_token)
          : existing?.refresh_token_encrypted ?? null,
        token_expires_at: tokens.expires_in ? new Date(Date.now() + tokens.expires_in * 1000).toISOString() : null,
        scopes: (tokens.scope ?? '').split(/[ ,]+/).filter(Boolean),
        updated_at: new Date().toISOString(),
      }, { onConflict: 'workspace_id,user_id,provider' })
    if (saveError) {
      console.error('[email-calendar] failed to persist account connection', saveError)
      throw new Error('The account connection could not be saved.')
    }
    return redirectBack('connected')
  } catch (reason) {
    console.error('[email-calendar] OAuth callback failed', reason)
    return redirectBack('error', reason instanceof Error ? reason.message : 'The account connection could not be completed.')
  }
}
