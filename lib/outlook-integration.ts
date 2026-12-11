import crypto from 'node:crypto'

/**
 * Per-user Outlook Calendar connect (Wilson, 11 Dec 2026).
 * Calendar only: no Mail scopes are requested. Each user connects
 * their OWN Microsoft account; tokens encrypted server-side.
 */
export const OUTLOOK_USER_SCOPES = ['openid', 'email', 'profile', 'offline_access', 'User.Read', 'Calendars.ReadWrite'] as const
export const OUTLOOK_AUTH_URL = 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize'
export const OUTLOOK_TOKEN_URL = 'https://login.microsoftonline.com/common/oauth2/v2.0/token'
export const OUTLOOK_ME_URL = 'https://graph.microsoft.com/v1.0/me?$select=id,displayName,mail,userPrincipalName'
export const OUTLOOK_EVENTS_URL = 'https://graph.microsoft.com/v1.0/me/calendarView'
export const OUTLOOK_CREATE_EVENT_URL = 'https://graph.microsoft.com/v1.0/me/events'
export const OUTLOOK_CALLBACK_PATH = '/api/integrations/outlook/callback'

type Env = Record<string, string | undefined>
export function outlookClientId(env: Env = process.env) { return env.MICROSOFT_CLIENT_ID ?? env.MICROSOFT_OAUTH_CLIENT_ID }
export function outlookClientSecret(env: Env = process.env) { return env.MICROSOFT_CLIENT_SECRET ?? env.MICROSOFT_OAUTH_CLIENT_SECRET }
export function outlookConfigured(env: Env = process.env) { return Boolean(outlookClientId(env) && outlookClientSecret(env)) }
export function outlookSetupMessage(env: Env = process.env) {
  return outlookConfigured(env) ? null
    : 'Outlook Calendar is setup-required: add MICROSOFT_CLIENT_ID and MICROSOFT_CLIENT_SECRET in Vercel (Production, Preview, Development), then redeploy.'
}
export function outlookRedirectUri(origin: string) { return `${origin.replace(/\/$/, '')}${OUTLOOK_CALLBACK_PATH}` }
export function outlookAuthUrl(input: { clientId: string; origin: string; state: string }) {
  const params = new URLSearchParams({
    response_type: 'code', response_mode: 'query', client_id: input.clientId,
    redirect_uri: outlookRedirectUri(input.origin), state: input.state,
    scope: OUTLOOK_USER_SCOPES.join(' '), prompt: 'consent',
  })
  return `${OUTLOOK_AUTH_URL}?${params}`
}

const stateKey = crypto.createHash('sha256')
  .update(`outlook-state:${process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_JWT_SECRET ?? 'development-only-key'}`).digest()
export type OutlookState = { w: string; u: string; p: 'outlook'; exp: number; n: string }
export function signOutlookState(payload: { w: string; u: string }) {
  const body = Buffer.from(JSON.stringify({ ...payload, p: 'outlook', exp: Date.now() + 10 * 60 * 1000, n: crypto.randomBytes(8).toString('hex') })).toString('base64url')
  return `${body}.${crypto.createHmac('sha256', stateKey).update(body).digest('base64url')}`
}
export function verifyOutlookState(value: string | null): OutlookState | null {
  if (!value) return null
  const [body, signature] = value.split('.')
  if (!body || !signature) return null
  const expected = crypto.createHmac('sha256', stateKey).update(body).digest()
  const actual = Buffer.from(signature, 'base64url')
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as OutlookState
    return payload.p === 'outlook' && payload.exp > Date.now() ? payload : null
  } catch { return null }
}

export function isMissingOutlookTableError(error: { code?: string; message?: string } | null | undefined) {
  return Boolean(error && (error.code === '42P01' || error.code === 'PGRST205' || /user_outlook_connections/.test(error.message ?? '')))
}

export function outlookEventPayload(event: { title: string; start: string; end: string; description: string; attendees: string[] }) {
  return {
    subject: event.title,
    ...(event.description ? { body: { contentType: 'Text', content: event.description } } : {}),
    start: { dateTime: event.start.replace(/Z$/, ''), timeZone: 'UTC' },
    end: { dateTime: event.end.replace(/Z$/, ''), timeZone: 'UTC' },
    ...(event.attendees.length ? { attendees: event.attendees.map((email) => ({ emailAddress: { address: email }, type: 'required' })) } : {}),
  }
}
