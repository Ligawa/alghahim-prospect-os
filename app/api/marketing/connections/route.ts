import { NextResponse } from 'next/server'
import { recordAuditEvent } from '@/lib/audit'
import { LINKEDIN_SCOPES, META_SCOPES, authorizeMarketing, isProvider, providerConfigured, redirectUriFor, signState } from '@/lib/marketing'

export async function GET(request: Request) {
  const workspaceId = new URL(request.url).searchParams.get('workspaceId')
  const auth = await authorizeMarketing(workspaceId)
  if ('response' in auth) return auth.response
  const { data } = await auth.service.from('marketing_connections').select('provider, display_name, external_id, token_expires_at, scopes, metadata, created_at').eq('workspace_id', workspaceId)
  const connections = Object.fromEntries((data ?? []).map((row) => [row.provider, { ...row, expired: Boolean(row.token_expires_at && new Date(row.token_expires_at).getTime() < Date.now()) }]))
  return NextResponse.json({
    canManage: auth.role === 'workspace_admin',
    connections,
    providers: {
      meta: { configured: providerConfigured('meta'), redirectUri: redirectUriFor(request, 'meta'), scopes: META_SCOPES },
      linkedin: { configured: providerConfigured('linkedin'), redirectUri: redirectUriFor(request, 'linkedin'), scopes: LINKEDIN_SCOPES },
    },
  })
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}))
  const auth = await authorizeMarketing(typeof body.workspaceId === 'string' ? body.workspaceId : null, { admin: true })
  if ('response' in auth) return auth.response
  if (!isProvider(body.provider)) return NextResponse.json({ error: 'Choose Facebook & Meta or LinkedIn.' }, { status: 400 })
  if (!providerConfigured(body.provider)) return NextResponse.json({ error: 'This integration has not been configured by the platform yet.' }, { status: 503 })
  const state = signState({ w: body.workspaceId, u: auth.user.id, p: body.provider })
  const redirectUri = redirectUriFor(request, body.provider)
  const url = body.provider === 'meta'
    ? `https://www.facebook.com/v23.0/dialog/oauth?${new URLSearchParams({ client_id: process.env.META_APP_ID!, redirect_uri: redirectUri, state, response_type: 'code', scope: META_SCOPES.join(',') })}`
    : `https://www.linkedin.com/oauth/v2/authorization?${new URLSearchParams({ response_type: 'code', client_id: process.env.LINKEDIN_CLIENT_ID!, redirect_uri: redirectUri, state, scope: LINKEDIN_SCOPES.join(' ') })}`
  return NextResponse.json({ url })
}

export async function DELETE(request: Request) {
  const params = new URL(request.url).searchParams
  const auth = await authorizeMarketing(params.get('workspaceId'), { admin: true })
  if ('response' in auth) return auth.response
  const provider = params.get('provider')
  if (!isProvider(provider)) return NextResponse.json({ error: 'Choose Facebook & Meta or LinkedIn.' }, { status: 400 })
  const { error } = await auth.service.from('marketing_connections').delete().eq('workspace_id', params.get('workspaceId')).eq('provider', provider)
  if (error) return NextResponse.json({ error: 'Could not disconnect this account.' }, { status: 500 })
  await recordAuditEvent(auth.service, { workspaceId: params.get('workspaceId')!, actorId: auth.user.id, eventType: 'marketing_disconnected', metadata: { provider } })
  return NextResponse.json({ ok: true })
}
