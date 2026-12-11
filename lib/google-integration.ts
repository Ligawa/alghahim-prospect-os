import crypto from 'node:crypto'

/**
 * Per-user Google connect (Wilson, 11 Dec 2026).
 * Each user connects their OWN Google account. Gmail is send-only:
 * no mailbox reading and no restricted scopes are requested.
 * Drive uses drive.file (files created/opened by Prospect OS only).
 * Tokens are encrypted server-side and never sent to the client.
 */
export const GOOGLE_USER_SCOPES = [
  'openid',
  'email',
  'profile',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/gmail.send',
] as const
export const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
export const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token'
export const GOOGLE_REVOKE_URL = 'https://oauth2.googleapis.com/revoke'
export const GOOGLE_USERINFO_URL = 'https://openidconnect.googleapis.com/v1/userinfo'
export const GOOGLE_DRIVE_FILES_URL = 'https://www.googleapis.com/drive/v3/files'
export const GOOGLE_CALENDAR_EVENTS_URL = 'https://www.googleapis.com/calendar/v3/calendars/primary/events'
export const GOOGLE_GMAIL_SEND_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send'
export const GOOGLE_CALLBACK_PATH = '/api/integrations/google/callback'
export const GOOGLE_MIGRATION = '202612110013_user_google_connections.sql'

type Env = Record<string, string | undefined>
export function googleClientId(env: Env = process.env) {
  return env.GOOGLE_CLIENT_ID ?? env.GOOGLE_OAUTH_CLIENT_ID
}
export function googleClientSecret(env: Env = process.env) {
  return env.GOOGLE_CLIENT_SECRET ?? env.GOOGLE_OAUTH_CLIENT_SECRET
}
export function googleConfigured(env: Env = process.env) {
  return Boolean(googleClientId(env) && googleClientSecret(env))
}
export function googleSetupMessage(env: Env = process.env) {
  return googleConfigured(env)
    ? null
    : 'Google is setup-required: add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in Vercel (Production, Preview, Development), then redeploy.'
}
export function googleRedirectUri(origin: string) {
  return `${origin.replace(/\/$/, '')}${GOOGLE_CALLBACK_PATH}`
}
export function googleAuthUrl(input: { clientId: string; origin: string; state: string }) {
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: input.clientId,
    redirect_uri: googleRedirectUri(input.origin),
    state: input.state,
    scope: GOOGLE_USER_SCOPES.join(' '),
    access_type: 'offline',
    prompt: 'consent',
  })
  return `${GOOGLE_AUTH_URL}?${params}`
}

/* Signed, expiring OAuth state binding workspace + user. */
const stateKey = crypto.createHash('sha256')
  .update(`google-state:${process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_JWT_SECRET ?? 'development-only-key'}`)
  .digest()
export type GoogleState = { w: string; u: string; p: 'google'; exp: number; n: string }
export function signGoogleState(payload: { w: string; u: string }) {
  const body = Buffer.from(JSON.stringify({ ...payload, p: 'google', exp: Date.now() + 10 * 60 * 1000, n: crypto.randomBytes(8).toString('hex') })).toString('base64url')
  return `${body}.${crypto.createHmac('sha256', stateKey).update(body).digest('base64url')}`
}
export function verifyGoogleState(value: string | null): GoogleState | null {
  if (!value) return null
  const [body, signature] = value.split('.')
  if (!body || !signature) return null
  const expected = crypto.createHmac('sha256', stateKey).update(body).digest()
  const actual = Buffer.from(signature, 'base64url')
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as GoogleState
    return payload.p === 'google' && payload.exp > Date.now() ? payload : null
  } catch { return null }
}

export type GoogleConnectionRow = {
  external_id: string | null
  display_name: string | null
  email: string | null
  picture_url: string | null
  token_expires_at: string | null
  scopes: string[] | null
  created_at: string
  updated_at: string
} | null

export type GoogleStatus = {
  configured: boolean
  setupMessage: string | null
  status: 'setup_required' | 'migration_required' | 'not_connected' | 'connected' | 'expired'
  displayName: string | null
  email: string | null
  pictureUrl: string | null
  scopes: string[]
  connectedAt: string | null
  tokenExpiresAt: string | null
  services: { drive: string; calendar: string; gmail: string }
  redirectUri: string
}

export function summarizeGoogle(input: {
  configured: boolean
  row: GoogleConnectionRow
  origin: string
  migrationRequired?: boolean
  now?: Date
  hasRefreshToken?: boolean
}): GoogleStatus {
  const now = input.now ?? new Date()
  const base = {
    configured: input.configured,
    setupMessage: input.configured ? null : googleSetupMessage({}),
    services: {
      drive: 'Drive files created or opened by Prospect OS (drive.file)',
      calendar: 'Read and create events on your primary calendar',
      gmail: 'Send email as you — Prospect OS cannot read your inbox',
    },
    redirectUri: googleRedirectUri(input.origin),
  }
  const empty = { displayName: null, email: null, pictureUrl: null, scopes: [] as string[], connectedAt: null, tokenExpiresAt: null }
  if (!input.configured) return { ...base, ...empty, status: 'setup_required' }
  if (input.migrationRequired) return { ...base, ...empty, status: 'migration_required', setupMessage: `Apply migration ${GOOGLE_MIGRATION}, then reconnect.` }
  if (!input.row) return { ...base, ...empty, status: 'not_connected' }
  const accessExpired = Boolean(input.row.token_expires_at && new Date(input.row.token_expires_at).getTime() < now.getTime())
  // A refresh token renews access silently, so only call it expired without one.
  const expired = accessExpired && !input.hasRefreshToken
  return {
    ...base,
    status: expired ? 'expired' : 'connected',
    displayName: input.row.display_name,
    email: input.row.email,
    pictureUrl: input.row.picture_url,
    scopes: input.row.scopes ?? [],
    connectedAt: input.row.created_at,
    tokenExpiresAt: input.row.token_expires_at,
  }
}

export function isMissingGoogleTableError(error: { code?: string; message?: string } | null | undefined) {
  return Boolean(error && (error.code === '42P01' || error.code === 'PGRST205' || /user_google_connections/.test(error.message ?? '')))
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
export function validateGmailSend(body: unknown):
  | { ok: true; to: string; subject: string; text: string }
  | { ok: false; error: string; status: number } {
  const input = (body ?? {}) as Record<string, unknown>
  const to = typeof input.to === 'string' ? input.to.trim() : ''
  const subject = typeof input.subject === 'string' ? input.subject.trim() : ''
  const text = typeof input.text === 'string' ? input.text.trim() : ''
  if (!EMAIL_RE.test(to)) return { ok: false, error: 'Enter a valid recipient email address.', status: 400 }
  if (!subject || subject.length > 200) return { ok: false, error: 'Add a subject (200 characters or fewer).', status: 400 }
  if (!text || text.length > 20000) return { ok: false, error: 'Write the email first (20,000 characters or fewer).', status: 400 }
  if (/[\r\n]/.test(to + subject)) return { ok: false, error: 'Recipient and subject must be single lines.', status: 400 }
  if (input.confirmed !== true) return { ok: false, error: 'Confirm the exact email before sending.', status: 400 }
  return { ok: true, to, subject, text }
}

export function gmailRawMessage(input: { to: string; subject: string; text: string }) {
  const raw = [
    `To: ${input.to}`,
    `Subject: =?UTF-8?B?${Buffer.from(input.subject, 'utf8').toString('base64')}?=`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    '',
    input.text,
  ].join('\r\n')
  return Buffer.from(raw, 'utf8').toString('base64url')
}

export function validateCalendarEvent(body: unknown):
  | { ok: true; title: string; start: string; end: string; description: string; attendees: string[] }
  | { ok: false; error: string; status: number } {
  const input = (body ?? {}) as Record<string, unknown>
  const title = typeof input.title === 'string' ? input.title.trim() : ''
  const start = typeof input.start === 'string' ? input.start : ''
  const end = typeof input.end === 'string' ? input.end : ''
  const description = typeof input.description === 'string' ? input.description.trim().slice(0, 5000) : ''
  const attendees = Array.isArray(input.attendees)
    ? input.attendees.filter((a): a is string => typeof a === 'string' && EMAIL_RE.test(a.trim())).map((a) => a.trim()).slice(0, 50)
    : []
  if (!title || title.length > 200) return { ok: false, error: 'Add an event title (200 characters or fewer).', status: 400 }
  const startMs = Date.parse(start); const endMs = Date.parse(end)
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return { ok: false, error: 'Event end must be after its start.', status: 400 }
  }
  if (input.confirmed !== true) return { ok: false, error: 'Confirm the exact event before creating it.', status: 400 }
  return { ok: true, title, start: new Date(startMs).toISOString(), end: new Date(endMs).toISOString(), description, attendees }
}

export function calendarEventPayload(event: { title: string; start: string; end: string; description: string; attendees: string[] }) {
  return {
    summary: event.title,
    ...(event.description ? { description: event.description } : {}),
    start: { dateTime: event.start },
    end: { dateTime: event.end },
    ...(event.attendees.length ? { attendees: event.attendees.map((email) => ({ email })) } : {}),
  }
}

export function driveListUrl(query?: string | null) {
  const params = new URLSearchParams({
    pageSize: '25',
    orderBy: 'modifiedTime desc',
    fields: 'files(id,name,mimeType,modifiedTime,webViewLink,size)',
    spaces: 'drive',
  })
  const q = (query ?? '').trim().slice(0, 100)
  if (q) params.set('q', `name contains '${q.replace(/['\\]/g, '')}' and trashed = false`)
  else params.set('q', 'trashed = false')
  return `${GOOGLE_DRIVE_FILES_URL}?${params}`
}
