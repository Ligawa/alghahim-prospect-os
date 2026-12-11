import { NextResponse } from 'next/server'
import { recordAuditEvent } from '@/lib/audit'
import { getOwnerAdmin } from '@/lib/admin-auth'
import { createServiceClient } from '@/lib/supabase/server'
import { encryptSmtpPassword } from '@/lib/smtp-crypto'
import { META_API, MarketingError, PLATFORM_STATE, type MarketingProvider, isProvider, originOf, redirectUriFor, verifyState } from '@/lib/marketing'

type Tokens = { token: string; expiresAt: string | null; externalId: string; displayName: string; scopes: string[]; metadata: Record<string, unknown> }

async function connectMeta(code: string, redirectUri: string): Promise<Tokens> {
  const appId = process.env.META_APP_ID!
  const secret = process.env.META_APP_SECRET!
  const short = await fetch(`${META_API}/oauth/access_token?${new URLSearchParams({ client_id: appId, client_secret: secret, redirect_uri: redirectUri, code })}`).then((r) => r.json())
  if (!short.access_token) throw new MarketingError(short.error?.message ?? 'Meta did not return an access token.')
  const long = await fetch(`${META_API}/oauth/access_token?${new URLSearchParams({ grant_type: 'fb_exchange_token', client_id: appId, client_secret: secret, fb_exchange_token: short.access_token })}`).then((r) => r.json())
  const token: string = long.access_token ?? short.access_token
  const expiresIn: number | undefined = long.expires_in ?? short.expires_in
  const me = await fetch(`${META_API}/me?${new URLSearchParams({ fields: 'id,name', access_token: token })}`).then((r) => r.json())
  const permissions = await fetch(`${META_API}/me/permissions?${new URLSearchParams({ access_token: token })}`).then((r) => r.json()).catch(() => ({ data: [] }))
  const scopes = ((permissions.data ?? []) as { permission: string; status: string }[]).filter((item) => item.status === 'granted').map((item) => item.permission)
  return { token, expiresAt: expiresIn ? new Date(Date.now() + expiresIn * 1000).toISOString() : null, externalId: String(me.id ?? ''), displayName: String(me.name ?? 'Facebook account'), scopes, metadata: {} }
}

async function connectLinkedIn(code: string, redirectUri: string): Promise<Tokens> {
  const tokenResponse = await fetch('https://www.linkedin.com/oauth/v2/accessToken', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUri, client_id: process.env.LINKEDIN_CLIENT_ID!, client_secret: process.env.LINKEDIN_CLIENT_SECRET! }),
  }).then((r) => r.json())
  if (!tokenResponse.access_token) throw new MarketingError(tokenResponse.error_description ?? 'LinkedIn did not return an access token.')
  const profile = await fetch('https://api.linkedin.com/v2/userinfo', { headers: { Authorization: `Bearer ${tokenResponse.access_token}` } }).then((r) => r.json())
  return {
    token: tokenResponse.access_token,
    expiresAt: tokenResponse.expires_in ? new Date(Date.now() + tokenResponse.expires_in * 1000).toISOString() : null,
    externalId: String(profile.sub ?? ''),
    displayName: String(profile.name ?? 'LinkedIn member'),
    scopes: String(tokenResponse.scope ?? '').split(/[ ,]+/).filter(Boolean),
    metadata: { picture: profile.picture ?? null },
  }
}

export async function GET(request: Request, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params
  const origin = originOf(request)
  const done = (status: string, detail?: string) => NextResponse.redirect(`${origin}/admin/settings?${new URLSearchParams({ marketing: status, provider, ...(detail ? { detail } : {}) })}`)
  if (!isProvider(provider)) return done('error', 'Unknown provider.')

  const search = new URL(request.url).searchParams
  if (search.get('error')) return done('error', search.get('error_description') ?? 'Access was not granted.')
  const state = verifyState(search.get('state'))
  const code = search.get('code')
  if (!state || state.p !== provider || !code) return done('error', 'The connection request expired. Please try again.')

  const isPlatformConnection = state.w === PLATFORM_STATE
  const admin = isPlatformConnection ? await getOwnerAdmin() : null
  if (isPlatformConnection && !admin) return NextResponse.redirect(`${origin}/login`)
  if (isPlatformConnection && admin?.id !== state.u) return done('error', 'This connection was started by a different user.')
  const service = createServiceClient()
  if (!isPlatformConnection) {
    const { data: { user } } = await (await import('@/lib/supabase/server')).createServerClient().then((client) => client.auth.getUser())
    if (!user || user.id !== state.u) return done('error', 'This connection was started by a different user.')
    const { data: membership } = await service.from('workspace_members').select('role').eq('workspace_id', state.w).eq('user_id', user.id).maybeSingle()
    if (!membership || membership.role !== 'workspace_admin') return done('error', 'Only the Workspace Owner/Admin can connect this account.')
  }

  try {
    const redirectUri = redirectUriFor(request, provider as MarketingProvider)
    const result = provider === 'meta' ? await connectMeta(code, redirectUri) : await connectLinkedIn(code, redirectUri)
    const connectionTable = isPlatformConnection ? 'platform_marketing_connections' : 'marketing_connections'
    const connectionPayload = {
      ...(isPlatformConnection ? {} : { workspace_id: state.w }),
      provider,
      external_id: result.externalId,
      display_name: result.displayName,
      access_token_encrypted: encryptSmtpPassword(result.token),
      token_expires_at: result.expiresAt,
      scopes: result.scopes,
      metadata: result.metadata,
      ...(isPlatformConnection ? { connected_by: admin?.id } : {}),
      updated_at: new Date().toISOString(),
    }
    const { error } = await service.from(connectionTable).upsert(connectionPayload, { onConflict: isPlatformConnection ? 'provider' : 'workspace_id,provider' })
    /* Keep the platform branch's audit trail while workspace connections remain scoped to their workspace. */
    if (error) throw new MarketingError('The connection could not be saved.')
    if (isPlatformConnection) await recordAuditEvent(service, { workspaceId: null, actorId: admin!.id, eventType: 'marketing_connected', metadata: { provider, shared: true } })
    return done('connected')
  } catch (error) {
    return done('error', error instanceof MarketingError ? error.message : 'The connection could not be completed.')
  }
}
