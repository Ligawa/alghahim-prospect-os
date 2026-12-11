import { NextResponse } from 'next/server'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { decryptSmtpPassword, encryptSmtpPassword } from '@/lib/smtp-crypto'
import {
  GOOGLE_CALENDAR_EVENTS_URL, GOOGLE_TOKEN_URL, googleClientId, googleClientSecret,
  isMissingGoogleTableError,
} from '@/lib/google-integration'
import { OUTLOOK_EVENTS_URL, OUTLOOK_TOKEN_URL, outlookClientId, outlookClientSecret } from '@/lib/outlook-integration'
import { icalBusyInWindow, parseIcalEvents, type BusyInterval } from '@/lib/calendar-sync'

export type ServiceClient = ReturnType<typeof createServiceClient>

/** Any workspace member may connect their OWN accounts (per-user). */
export async function authorizeWorkspaceMember(workspaceId: string | null) {
  if (!workspaceId) return { response: NextResponse.json({ error: 'Choose a workspace first.' }, { status: 400 }) }
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { response: NextResponse.json({ error: 'Sign in required.' }, { status: 401 }) }
  const service = createServiceClient()
  const { data: membership } = await service.from('workspace_members').select('role')
    .eq('workspace_id', workspaceId).eq('user_id', user.id).maybeSingle()
  if (!membership) return { response: NextResponse.json({ error: 'You do not have access to this workspace.' }, { status: 403 }) }
  return { user, service, role: membership.role as string }
}

export const CONNECTION_ROW_COLUMNS =
  'external_id, display_name, email, picture_url, token_expires_at, scopes, created_at, updated_at'

type TokenRow = {
  access_token_encrypted: string
  refresh_token_encrypted: string | null
  token_expires_at: string | null
}

async function refreshAccessToken(
  service: ServiceClient, table: string, workspaceId: string, userId: string,
  row: TokenRow, tokenUrl: string, clientId?: string, clientSecret?: string,
): Promise<string | null> {
  if (!row.refresh_token_encrypted || !clientId || !clientSecret) return null
  try {
    const response = await fetch(tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: decryptSmtpPassword(row.refresh_token_encrypted),
        client_id: clientId, client_secret: clientSecret,
      }),
    })
    const body = await response.json().catch(() => ({}))
    if (!response.ok || !body.access_token) return null
    await service.from(table).update({
      access_token_encrypted: encryptSmtpPassword(String(body.access_token)),
      ...(body.refresh_token ? { refresh_token_encrypted: encryptSmtpPassword(String(body.refresh_token)) } : {}),
      token_expires_at: body.expires_in ? new Date(Date.now() + Number(body.expires_in) * 1000).toISOString() : null,
      updated_at: new Date().toISOString(),
    }).eq('workspace_id', workspaceId).eq('user_id', userId)
    return String(body.access_token)
  } catch { return null }
}

/** Valid access token for a per-user connection, refreshing when expired. */
export async function validAccessToken(
  service: ServiceClient, provider: 'google' | 'outlook', workspaceId: string, userId: string,
): Promise<{ token: string } | { error: string; status: number; code: string }> {
  const table = provider === 'google' ? 'user_google_connections' : 'user_outlook_connections'
  const label = provider === 'google' ? 'Google' : 'Outlook'
  const { data: row, error } = await service.from(table)
    .select('access_token_encrypted, refresh_token_encrypted, token_expires_at')
    .eq('workspace_id', workspaceId).eq('user_id', userId).maybeSingle()
  if (error && isMissingGoogleTableError(error)) {
    return { error: 'Apply migration 202612110013_user_google_connections.sql, then reconnect.', status: 503, code: 'migration_required' }
  }
  if (!row) return { error: `Connect your ${label} account first.`, status: 409, code: 'not_connected' }
  const expired = row.token_expires_at && new Date(row.token_expires_at).getTime() < Date.now() + 60_000
  if (!expired) {
    try { return { token: decryptSmtpPassword(row.access_token_encrypted) } } catch {
      return { error: `Your ${label} connection could not be read. Reconnect to continue.`, status: 401, code: 'expired' }
    }
  }
  const refreshed = provider === 'google'
    ? await refreshAccessToken(service, table, workspaceId, userId, row, GOOGLE_TOKEN_URL, googleClientId(), googleClientSecret())
    : await refreshAccessToken(service, table, workspaceId, userId, row, OUTLOOK_TOKEN_URL, outlookClientId(), outlookClientSecret())
  if (!refreshed) return { error: `Your ${label} connection has expired. Reconnect to continue.`, status: 401, code: 'expired' }
  return { token: refreshed }
}

/* ---------- External busy intervals (booking conflict check) ---------- */

async function googleBusy(service: ServiceClient, workspaceId: string, userId: string, from: string, to: string): Promise<BusyInterval[]> {
  const auth = await validAccessToken(service, 'google', workspaceId, userId)
  if ('error' in auth) return []
  const params = new URLSearchParams({ timeMin: from, timeMax: to, singleEvents: 'true', orderBy: 'startTime', maxResults: '250' })
  const response = await fetch(`${GOOGLE_CALENDAR_EVENTS_URL}?${params}`, { headers: { Authorization: `Bearer ${auth.token}` } })
  if (!response.ok) return []
  const body = await response.json().catch(() => ({}))
  return (body.items ?? [])
    .filter((e: Record<string, unknown>) => e.status !== 'cancelled' && e.transparency !== 'transparent')
    .map((e: { summary?: string; start?: { dateTime?: string; date?: string }; end?: { dateTime?: string; date?: string } }) => ({
      start: e.start?.dateTime ?? (e.start?.date ? `${e.start.date}T00:00:00Z` : ''),
      end: e.end?.dateTime ?? (e.end?.date ? `${e.end.date}T00:00:00Z` : ''),
      source: 'google' as const, title: e.summary ?? 'Busy',
    }))
    .filter((b: BusyInterval) => b.start && b.end)
}

async function outlookBusy(service: ServiceClient, workspaceId: string, userId: string, from: string, to: string): Promise<BusyInterval[]> {
  const auth = await validAccessToken(service, 'outlook', workspaceId, userId)
  if ('error' in auth) return []
  const params = new URLSearchParams({ startDateTime: from, endDateTime: to, $top: '250', $select: 'subject,start,end,isCancelled,showAs' })
  const response = await fetch(`${OUTLOOK_EVENTS_URL}?${params}`, {
    headers: { Authorization: `Bearer ${auth.token}`, Prefer: 'outlook.timezone="UTC"' },
  })
  if (!response.ok) return []
  const body = await response.json().catch(() => ({}))
  return (body.value ?? [])
    .filter((e: Record<string, unknown>) => !e.isCancelled && e.showAs !== 'free')
    .map((e: { subject?: string; start?: { dateTime?: string }; end?: { dateTime?: string } }) => ({
      start: e.start?.dateTime ? `${e.start.dateTime.replace(/(\.\d+)?$/, '')}Z` : '',
      end: e.end?.dateTime ? `${e.end.dateTime.replace(/(\.\d+)?$/, '')}Z` : '',
      source: 'outlook' as const, title: e.subject ?? 'Busy',
    }))
    .filter((b: BusyInterval) => b.start && b.end)
}

export async function fetchIcalBusy(feedUrl: string, from: string, to: string): Promise<BusyInterval[]> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 8000)
  try {
    const response = await fetch(feedUrl, { signal: controller.signal, headers: { Accept: 'text/calendar' } })
    if (!response.ok) return []
    const text = (await response.text()).slice(0, 2_000_000)
    return icalBusyInWindow(parseIcalEvents(text), from, to)
  } catch { return [] } finally { clearTimeout(timer) }
}

async function icalBusy(service: ServiceClient, workspaceId: string, userId: string, from: string, to: string): Promise<BusyInterval[]> {
  const { data: feeds, error } = await service.from('user_ical_feeds')
    .select('feed_url_encrypted').eq('workspace_id', workspaceId).eq('user_id', userId).eq('enabled', true)
  if (error || !feeds?.length) return []
  const all: BusyInterval[] = []
  for (const feed of feeds) {
    try { all.push(...await fetchIcalBusy(decryptSmtpPassword(feed.feed_url_encrypted), from, to)) } catch { /* skip bad feed */ }
  }
  return all
}

/**
 * Busy intervals from every calendar the booking-page owner connected.
 * Fail-open: a calendar outage must never break public booking.
 */
export async function externalBusyIntervals(
  service: ServiceClient, workspaceId: string, userId: string, fromIso: string, toIso: string,
): Promise<BusyInterval[]> {
  try {
    const results = await Promise.allSettled([
      googleBusy(service, workspaceId, userId, fromIso, toIso),
      outlookBusy(service, workspaceId, userId, fromIso, toIso),
      icalBusy(service, workspaceId, userId, fromIso, toIso),
    ])
    return results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
  } catch { return [] }
}
