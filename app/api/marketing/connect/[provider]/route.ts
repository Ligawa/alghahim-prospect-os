import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { LINKEDIN_SCOPES, META_SCOPES, originOf, providerConfigured, signState, type MarketingProvider } from '@/lib/marketing'

const META_AUTH = 'https://www.facebook.com/v23.0/dialog/oauth'
const LINKEDIN_AUTH = 'https://www.linkedin.com/oauth/v2/authorization'

export async function GET(request: Request, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params
  if (provider !== 'meta' && provider !== 'linkedin') return NextResponse.json({ error: 'Unknown provider.' }, { status: 400 })
  if (!providerConfigured(provider)) return NextResponse.json({ error: `${provider} is not configured.` }, { status: 503 })
  const workspaceId = new URL(request.url).searchParams.get('workspaceId')
  if (!workspaceId) return NextResponse.json({ error: 'Choose a workspace first.' }, { status: 400 })
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.redirect(`${originOf(request)}/login`)
  const { data: membership } = await supabase.from('workspace_members').select('role').eq('workspace_id', workspaceId).eq('user_id', user.id).maybeSingle()
  if (!membership || membership.role !== 'workspace_admin') return NextResponse.json({ error: 'Only the Workspace Owner/Admin can connect social accounts.' }, { status: 403 })
  const state = signState({ w: workspaceId, u: user.id, p: provider })
  const redirectUri = `${originOf(request)}/api/marketing/callback/${provider}`
  const oauthParams = provider === 'meta'
    ? new URLSearchParams({ client_id: process.env.META_APP_ID!, redirect_uri: redirectUri, state, scope: META_SCOPES.join(',') })
    : new URLSearchParams({ response_type: 'code', client_id: process.env.LINKEDIN_CLIENT_ID!, redirect_uri: redirectUri, state, scope: LINKEDIN_SCOPES.join(' ') })
  return NextResponse.redirect(`${provider === 'meta' ? META_AUTH : LINKEDIN_AUTH}?${oauthParams}`)
}

export type { MarketingProvider }
