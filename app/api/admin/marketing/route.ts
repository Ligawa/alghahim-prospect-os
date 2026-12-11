import { NextResponse } from 'next/server'
import { requireAdminApi } from '@/lib/admin-auth'
import { recordAuditEvent } from '@/lib/audit'
import { LINKEDIN_SCOPES, META_SCOPES, PLATFORM_STATE, isProvider, providerConfigured, redirectUriFor, signState } from '@/lib/marketing'

export async function GET(request: Request) {
  const auth = await requireAdminApi('owner')
  if ('error' in auth) return auth.error
  const { data } = await auth.service.from('platform_marketing_connections').select('provider, display_name, token_expires_at, scopes, metadata, created_at, updated_at')
  const connections = Object.fromEntries((data ?? []).map((row) => [row.provider, { ...row, expired: Boolean(row.token_expires_at && new Date(row.token_expires_at).getTime() < Date.now()) }]))
  return NextResponse.json({
    connections,
    providers: {
      meta: { configured: providerConfigured('meta'), redirectUri: redirectUriFor(request, 'meta'), scopes: META_SCOPES },
      linkedin: { configured: providerConfigured('linkedin'), redirectUri: redirectUriFor(request, 'linkedin'), scopes: LINKEDIN_SCOPES },
    },
  })
}

export async function POST(request: Request) {
  const auth = await requireAdminApi('owner')
  if ('error' in auth) return auth.error
  const body = await request.json().catch(() => ({}))
  if (!isProvider(body.provider)) return NextResponse.json({ error: 'Choose Facebook & Meta or LinkedIn.' }, { status: 400 })
  if (!providerConfigured(body.provider)) return NextResponse.json({ error: 'The API credentials for this integration are not set in the project variables.' }, { status: 503 })
  const state = signState({ w: PLATFORM_STATE, u: auth.user.id, p: body.provider })
  const redirectUri = redirectUriFor(request, body.provider)
  const url = body.provider === 'meta'
    ? `https://www.facebook.com/v23.0/dialog/oauth?${new URLSearchParams({ client_id: process.env.META_APP_ID!, redirect_uri: redirectUri, state, response_type: 'code', scope: META_SCOPES.join(',') })}`
    : `https://www.linkedin.com/oauth/v2/authorization?${new URLSearchParams({ response_type: 'code', client_id: process.env.LINKEDIN_CLIENT_ID!, redirect_uri: redirectUri, state, scope: LINKEDIN_SCOPES.join(' ') })}`
  return NextResponse.json({ url })
}

export async function DELETE(request: Request) {
  const auth = await requireAdminApi('owner')
  if ('error' in auth) return auth.error
  const provider = new URL(request.url).searchParams.get('provider')
  if (!isProvider(provider)) return NextResponse.json({ error: 'Choose Facebook & Meta or LinkedIn.' }, { status: 400 })
  const { error } = await auth.service.from('platform_marketing_connections').delete().eq('provider', provider)
  if (error) return NextResponse.json({ error: 'Could not disconnect this account.' }, { status: 500 })
  await recordAuditEvent(auth.service, { workspaceId: null, actorId: auth.user.id, eventType: 'marketing_disconnected', metadata: { provider, shared: true } })
  return NextResponse.json({ ok: true })
}
