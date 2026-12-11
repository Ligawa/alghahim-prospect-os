import { NextResponse } from 'next/server'
import { recordAuditEvent } from '@/lib/audit'
import {
  GOOGLE_TOKEN_URL, GOOGLE_USERINFO_URL, googleClientId, googleClientSecret,
  googleConfigured, googleRedirectUri, isMissingGoogleTableError, verifyGoogleState,
} from '@/lib/google-integration'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { encryptSmtpPassword } from '@/lib/smtp-crypto'
import { originOf } from '@/lib/marketing'

export async function GET(request: Request) {
  const origin = originOf(request)
  const done = (status: string, detail?: string) =>
    NextResponse.redirect(`${origin}/?${new URLSearchParams({ view: 'Settings', google: status, ...(detail ? { detail } : {}) })}`)
  const search = new URL(request.url).searchParams
  if (search.get('error')) return done('error', search.get('error_description') ?? 'Access was not granted.')
  if (!googleConfigured()) return done('setup_required', 'Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in Vercel, then redeploy.')
  const state = verifyGoogleState(search.get('state'))
  const code = search.get('code')
  if (!state || !code) return done('error', 'The connection request expired. Please try again.')

  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user || user.id !== state.u) return done('error', 'This connection was started by a different user.')
  const service = createServiceClient()
  const { data: membership } = await service.from('workspace_members').select('role')
    .eq('workspace_id', state.w).eq('user_id', user.id).maybeSingle()
  if (!membership) return done('error', 'You do not have access to this workspace.')

  try {
    const tokenResponse = await fetch(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code', code,
        redirect_uri: googleRedirectUri(origin),
        client_id: googleClientId()!, client_secret: googleClientSecret()!,
      }),
    }).then((r) => r.json())
    if (!tokenResponse.access_token) return done('error', tokenResponse.error_description ?? 'Google did not return an access token.')
    const profile = await fetch(GOOGLE_USERINFO_URL, { headers: { Authorization: `Bearer ${tokenResponse.access_token}` } }).then((r) => r.json())
    if (!profile.sub) return done('error', 'Google did not return your profile. Please reconnect.')
    // Google may omit the refresh token on reconnect; keep the stored one.
    const { data: existing } = await service.from('user_google_connections')
      .select('refresh_token_encrypted').eq('workspace_id', state.w).eq('user_id', user.id).maybeSingle()
    const { error } = await service.from('user_google_connections').upsert({
      workspace_id: state.w,
      user_id: user.id,
      external_id: String(profile.sub),
      display_name: String(profile.name ?? 'Google user'),
      email: profile.email ? String(profile.email) : null,
      picture_url: profile.picture ? String(profile.picture) : null,
      access_token_encrypted: encryptSmtpPassword(String(tokenResponse.access_token)),
      refresh_token_encrypted: tokenResponse.refresh_token
        ? encryptSmtpPassword(String(tokenResponse.refresh_token))
        : existing?.refresh_token_encrypted ?? null,
      token_expires_at: tokenResponse.expires_in ? new Date(Date.now() + Number(tokenResponse.expires_in) * 1000).toISOString() : null,
      scopes: String(tokenResponse.scope ?? '').split(/\s+/).filter(Boolean),
      updated_at: new Date().toISOString(),
    }, { onConflict: 'workspace_id,user_id' })
    if (error) return done(isMissingGoogleTableError(error) ? 'migration_required' : 'error',
      isMissingGoogleTableError(error) ? 'Apply migration 202612110013_user_google_connections.sql, then reconnect.' : 'The connection could not be saved.')
    await recordAuditEvent(service, { workspaceId: state.w, actorId: user.id, eventType: 'google_connected', metadata: { scope: 'per_user', services: ['drive.file', 'calendar.events', 'gmail.send'] } })
    return done('connected')
  } catch {
    return done('error', 'The connection could not be completed.')
  }
}
