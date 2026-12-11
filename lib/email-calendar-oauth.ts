import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { originOf } from '@/lib/marketing'

export type AccountProvider = 'google' | 'microsoft'
type State = { workspaceId: string; userId: string; provider: AccountProvider; expiresAt: number; nonce: string }

const STATE_KEY = createHmac('sha256', process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_JWT_SECRET ?? 'development-only-key')
  .update('email-calendar-oauth-state')
  .digest()

export function accountEncryptionKeyConfigured() {
  return Boolean(process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_JWT_SECRET)
}

export const ACCOUNT_SCOPES: Record<AccountProvider, string[]> = {
  google: ['openid', 'email', 'profile', 'https://www.googleapis.com/auth/gmail.send', 'https://www.googleapis.com/auth/calendar.events'],
  microsoft: ['openid', 'email', 'profile', 'offline_access', 'User.Read', 'Mail.Send', 'Calendars.ReadWrite'],
}

export function isAccountProvider(value: string): value is AccountProvider {
  return value === 'google' || value === 'microsoft'
}

export function accountProviderConfigured(provider: AccountProvider) {
  return provider === 'google'
    ? Boolean((process.env.GOOGLE_CLIENT_ID ?? process.env.GOOGLE_OAUTH_CLIENT_ID) && (process.env.GOOGLE_CLIENT_SECRET ?? process.env.GOOGLE_OAUTH_CLIENT_SECRET))
    : Boolean(process.env.MICROSOFT_OAUTH_CLIENT_ID && process.env.MICROSOFT_OAUTH_CLIENT_SECRET)
}

export function accountRedirectUri(request: Request, provider: AccountProvider) {
  return `${originOf(request)}/api/email-calendar/callback/${provider}`
}

export function signAccountState(payload: Omit<State, 'expiresAt' | 'nonce'>) {
  const body = Buffer.from(JSON.stringify({
    ...payload,
    expiresAt: Date.now() + 10 * 60 * 1000,
    nonce: randomBytes(16).toString('hex'),
  })).toString('base64url')
  return `${body}.${createHmac('sha256', STATE_KEY).update(body).digest('base64url')}`
}

export function verifyAccountState(value: string | null): State | null {
  if (!value) return null
  const [body, signature] = value.split('.')
  if (!body || !signature) return null
  const expected = createHmac('sha256', STATE_KEY).update(body).digest()
  const actual = Buffer.from(signature, 'base64url')
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null
  try {
    const state = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as State
    return state.expiresAt > Date.now() && isAccountProvider(state.provider) ? state : null
  } catch {
    return null
  }
}

export function accountAuthorizationUrl(request: Request, workspaceId: string, userId: string, provider: AccountProvider) {
  const redirectUri = accountRedirectUri(request, provider)
  const state = signAccountState({ workspaceId, userId, provider })
  if (provider === 'google') {
    const params = new URLSearchParams({
      client_id: (process.env.GOOGLE_CLIENT_ID ?? process.env.GOOGLE_OAUTH_CLIENT_ID)!,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: ACCOUNT_SCOPES.google.join(' '),
      access_type: 'offline',
      prompt: 'consent',
      state,
    })
    return `https://accounts.google.com/o/oauth2/v2/auth?${params}`
  }
  const params = new URLSearchParams({
    client_id: process.env.MICROSOFT_OAUTH_CLIENT_ID!,
    redirect_uri: redirectUri,
    response_type: 'code',
    response_mode: 'query',
    scope: ACCOUNT_SCOPES.microsoft.join(' '),
    state,
  })
  return `https://login.microsoftonline.com/common/oauth2/v2.0/authorize?${params}`
}
