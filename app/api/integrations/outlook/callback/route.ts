import { NextResponse } from 'next/server'
import { recordAuditEvent } from '@/lib/audit'
import {
  OUTLOOK_ME_URL, OUTLOOK_TOKEN_URL, isMissingOutlookTableError, outlookClientId,
  outlookClientSecret, outlookConfigured, outlookRedirectUri, verifyOutlookState,
} from '@/lib/outlook-integration'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { encryptSmtpPassword } from '@/lib/smtp-crypto'
import { originOf } from '@/lib/marketing'

export async function GET(request: Request) {
  const origin = originOf(request)
  const done = (status: string, detail?: string) =>
    NextResponse.redirect(`${origin}/?${new URLSearchParams({ view: 'Settings', outlook: status, ...(detail ? { detail } : {}) })}`)
  const search = new URL(request.url).searchParams
  if (search.get('error')) return done('error', search.get('error_description') ?? 'Access was not granted.')
  if (!outlookConfigured()) return done('setup_required', 'Add MICROSOFT_CLIENT_ID and MICROSOFT_CLIENT_SECRET in Vercel, then redeploy.')
  const state = verifyOutlookState(search.get('state'))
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
    const tokenResponse = await fetch(OUTLOOK_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code', code,
        redirect_uri: outlookRedirectUri(origin),
        client_id: outlookClientId()!, client_secret: outlookClientSecret()!,
      }),
    }).then((r) => r.json())
    if (!tokenResponse.access_token) return done('error', tokenResponse.error_description ?? 'Microsoft did not return an access token.')
    const profile = await fetch(OUTLOOK_ME_URL, { headers: { Authorization: `Bearer ${tokenResponse.access_token}` } }).then((r) => r.json())
    if (!profile.id) return done('error', 'Microsoft did not return your profile. Please reconnect.')
    const { data: existing } = await service.from('user_outlook_connections')
      .select('refresh_token_encrypted').eq('workspace_id', state.w).eq('user_id', user.id).maybeSingle()
    const { error } = await service.from('user_outlook_connections').upsert({
      workspace_id: state.w,
      user_id: user.id,
      external_id: String(profile.id),
      display_name: String(profile.displayName ?? 'Outlook user'),
      email: profile.mail ?? profile.userPrincipalName ?? null,
      picture_url: null,
      access_token_encrypted: encryptSmtpPassword(String(tokenResponse.access_token)),
      refresh_token_encrypted: tokenResponse.refresh_token
        ? encryptSmtpPassword(String(tokenResponse.refresh_token))
        : existing?.refresh_token_encrypted ?? null,
      token_expires_at: tokenResponse.expires_in ? new Date(Date.now() + Number(tokenResponse.expires_in) * 1000).toISOString() : null,
      scopes: String(tokenResponse.scope ?? '').split(/\s+/).filter(Boolean),
      updated_at: new Date().toISOString(),
    }, { onConflict: 'workspace_id,user_id' })
    if (error) return done(isMissingOutlookTableError(error) ? 'migration_required' : 'error',
      isMissingOutlookTableError(error) ? 'Apply migration 202612110013_user_google_connections.sql, then reconnect.' : 'The connection could not be saved.')
    await recordAuditEvent(service, { workspaceId: state.w, actorId: user.id, eventType: 'outlook_connected', metadata: { scope: 'per_user', services: ['Calendars.ReadWrite'] } })
    return done('connected')
  } catch {
    return done('error', 'The connection could not be completed.')
  }
}
