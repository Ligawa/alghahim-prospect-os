import { NextResponse } from 'next/server'
import { recordAuditEvent } from '@/lib/audit'
import { LINKEDIN_TOKEN_URL, LINKEDIN_USERINFO_URL, isMissingTableError, linkedinConfigured, linkedinRedirectUri } from '@/lib/linkedin-integration'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { encryptSmtpPassword } from '@/lib/smtp-crypto'
import { originOf, verifyState } from '@/lib/marketing'

export async function GET(request: Request) {
  const origin = originOf(request)
  const done = (status: string, detail?: string) =>
    NextResponse.redirect(`${origin}/?${new URLSearchParams({ view: 'Settings', linkedin: status, ...(detail ? { detail } : {}) })}`)
  const search = new URL(request.url).searchParams
  if (search.get('error')) return done('error', search.get('error_description') ?? 'Access was not granted.')
  if (!linkedinConfigured()) return done('setup_required', 'Add LINKEDIN_CLIENT_ID and LINKEDIN_CLIENT_SECRET in Vercel, then redeploy.')
  const state = verifyState(search.get('state'))
  const code = search.get('code')
  if (!state || state.p !== 'linkedin' || !code) return done('error', 'The connection request expired. Please try again.')

  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user || user.id !== state.u) return done('error', 'This connection was started by a different user.')
  const service = createServiceClient()
  const { data: membership } = await service.from('workspace_members').select('role').eq('workspace_id', state.w).eq('user_id', user.id).maybeSingle()
  if (!membership) return done('error', 'You do not have access to this workspace.')

  try {
    const tokenResponse = await fetch(LINKEDIN_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code', code,
        redirect_uri: linkedinRedirectUri(origin),
        client_id: process.env.LINKEDIN_CLIENT_ID!,
        client_secret: process.env.LINKEDIN_CLIENT_SECRET!,
      }),
    }).then((r) => r.json())
    if (!tokenResponse.access_token) return done('error', tokenResponse.error_description ?? 'LinkedIn did not return an access token.')
    const profile = await fetch(LINKEDIN_USERINFO_URL, { headers: { Authorization: `Bearer ${tokenResponse.access_token}` } }).then((r) => r.json())
    if (!profile.sub) return done('error', 'LinkedIn did not return your profile. Please reconnect.')
    const { error } = await service.from('user_linkedin_connections').upsert({
      workspace_id: state.w,
      user_id: user.id,
      external_id: String(profile.sub),
      display_name: String(profile.name ?? 'LinkedIn member'),
      email: profile.email ? String(profile.email) : null,
      picture_url: profile.picture ? String(profile.picture) : null,
      access_token_encrypted: encryptSmtpPassword(String(tokenResponse.access_token)),
      refresh_token_encrypted: tokenResponse.refresh_token ? encryptSmtpPassword(String(tokenResponse.refresh_token)) : null,
      token_expires_at: tokenResponse.expires_in ? new Date(Date.now() + Number(tokenResponse.expires_in) * 1000).toISOString() : null,
      scopes: String(tokenResponse.scope ?? '').split(/[ ,]+/).filter(Boolean),
      updated_at: new Date().toISOString(),
    }, { onConflict: 'workspace_id,user_id' })
    if (error) return done(isMissingTableError(error) ? 'migration_required' : 'error',
      isMissingTableError(error) ? 'Apply migration 202612110012_linkedin_user_connections.sql, then reconnect.' : 'The connection could not be saved.')
    await recordAuditEvent(service, { workspaceId: state.w, actorId: user.id, eventType: 'linkedin_connected', metadata: { scope: 'per_user', target: 'personal_profile' } })
    return done('connected')
  } catch {
    return done('error', 'The connection could not be completed.')
  }
}
