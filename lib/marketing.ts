import crypto from 'node:crypto'
import { serverSecret } from '@/lib/server-secret'
import { NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { decryptSmtpPassword } from '@/lib/smtp-crypto'

export type MarketingProvider = 'meta' | 'linkedin'

export const META_API = 'https://graph.facebook.com/v23.0'

export const META_SCOPES = ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts', 'read_insights', 'ads_management', 'ads_read', 'business_management']
export const LINKEDIN_SCOPES = ['openid', 'profile', 'email', 'w_member_social']

export class MarketingError extends Error {
  constructor(message: string, readonly status = 502, readonly reconnect = false) {
    super(message)
  }
}

export function isProvider(value: unknown): value is MarketingProvider {
  return value === 'meta' || value === 'linkedin'
}

export function providerConfigured(provider: MarketingProvider) {
  return provider === 'meta' ? Boolean(process.env.META_APP_ID && process.env.META_APP_SECRET) : Boolean(process.env.LINKEDIN_CLIENT_ID && process.env.LINKEDIN_CLIENT_SECRET)
}

export function originOf(request: Request) {
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host')
  if (!host) return new URL(request.url).origin
  const protocol = request.headers.get('x-forwarded-proto')?.split(',')[0] ?? (host.startsWith('localhost') ? 'http' : 'https')
  return `${protocol}://${host}`
}

export function redirectUriFor(request: Request, provider: MarketingProvider) {
  return `${originOf(request)}/api/marketing/callback/${provider}`
}

const stateKey = () => crypto.createHash('sha256').update(`marketing-state:${serverSecret()}`).digest()

type StatePayload = { w: string; u: string; p: MarketingProvider | 'slack' | 'google' | 'microsoft' | 'outlook'; exp: number; n: string }

export function signState(payload: Omit<StatePayload, 'exp' | 'n'>) {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Date.now() + 10 * 60 * 1000, n: crypto.randomBytes(8).toString('hex') })).toString('base64url')
  const signature = crypto.createHmac('sha256', stateKey()).update(body).digest('base64url')
  return `${body}.${signature}`
}

export function verifyState(value: string | null): StatePayload | null {
  if (!value) return null
  const [body, signature] = value.split('.')
  if (!body || !signature) return null
  const expected = crypto.createHmac('sha256', stateKey()).update(body).digest()
  const actual = Buffer.from(signature, 'base64url')
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as StatePayload
    return payload.exp > Date.now() ? payload : null
  } catch {
    return null
  }
}

export async function authorizeMarketing(workspaceId: string | null, options: { admin?: boolean } = {}) {
  if (!workspaceId) return { response: NextResponse.json({ error: 'Choose a workspace first.' }, { status: 400 }) }
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { response: NextResponse.json({ error: 'Sign in required.' }, { status: 401 }) }
  const service = createServiceClient()
  const { data: membership } = await service.from('workspace_members').select('role').eq('workspace_id', workspaceId).eq('user_id', user.id).maybeSingle()
  if (!membership) return { response: NextResponse.json({ error: 'You do not have access to this workspace.' }, { status: 403 }) }
  if (options.admin && membership.role !== 'workspace_admin') return { response: NextResponse.json({ error: 'Only the Workspace Owner/Admin can connect or change marketing accounts.' }, { status: 403 }) }
  return { user, service, role: membership.role as string }
}

export const PLATFORM_STATE = 'platform'

const CONNECTION_COLUMNS = 'external_id, display_name, access_token_encrypted, token_expires_at, scopes, metadata'

/**
 * Hybrid model (§3.5 audit): the workspace's own connection wins, else
 * the platform admin's shared connection is the fallback. `source`
 * says whose account it is so the UI never labels the shared fallback
 * as the workspace's own.
 */
export async function findConnection(service: SupabaseClient, workspaceId: string | null, provider: MarketingProvider, options: { allowShared?: boolean } = {}) {
  if (workspaceId) {
    const { data: workspace } = await service.from('marketing_connections').select(`${CONNECTION_COLUMNS}, created_at`).eq('workspace_id', workspaceId).eq('provider', provider).maybeSingle()
    if (workspace) return { ...workspace, source: 'own' as const }
  }
  // Security PR-0: customers must never publish/read ads through the
  // platform's shared Meta/LinkedIn identity. Shared fallback is
  // opt-in for platform-admin surfaces only; no customer route sets it.
  if (!options.allowShared) return null
  const { data: shared } = await service.from('platform_marketing_connections').select(`${CONNECTION_COLUMNS}, created_at`).eq('provider', provider).maybeSingle()
  return shared ? { ...shared, source: 'shared' as const } : null
}

export async function getConnection(service: SupabaseClient, workspaceId: string, provider: MarketingProvider) {
  const data = await findConnection(service, workspaceId, provider)
  const name = provider === 'meta' ? 'Facebook & Meta' : 'LinkedIn'
  if (!data) throw new MarketingError(`${name} is not connected. A Workspace Owner/Admin can connect this workspace's own account, Connect this workspace's own account to publish.`, 409)
  if (data.token_expires_at && new Date(data.token_expires_at).getTime() < Date.now()) {
    throw new MarketingError(
      data.source === 'own'
        ? `Your workspace's ${name} connection has expired. Reconnect it to restore publishing.`
        : `Your workspace's ${name} connection has expired. Reconnect it to restore publishing.`,
      401,
    )
  }
  return { ...data, token: decryptSmtpPassword(data.access_token_encrypted) }
}

type GraphOptions = { method?: 'GET' | 'POST' | 'DELETE'; params?: Record<string, string | number | undefined> }

export async function graph<T>(path: string, token: string, { method = 'GET', params = {} }: GraphOptions = {}): Promise<T> {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) if (value !== undefined) search.set(key, String(value))
  search.set('access_token', token)
  const url = `${META_API}/${path}${method === 'GET' ? `?${search}` : ''}`
  const response = await fetch(url, { method, cache: 'no-store', ...(method === 'GET' ? {} : { headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: search }) })
  const body = await response.json().catch(() => ({}))
  if (!response.ok || body.error) {
    const error = body.error ?? {}
    throw new MarketingError(error.error_user_msg ?? error.message ?? `Meta returned an error (${response.status}).`, error.code === 190 ? 401 : response.status === 429 || error.code === 4 || error.code === 17 ? 429 : 502, error.code === 190)
  }
  return body as T
}

export function marketingErrorResponse(error: unknown) {
  if (error instanceof MarketingError) return NextResponse.json({ error: error.message, reconnect: error.reconnect }, { status: error.status })
  return NextResponse.json({ error: 'The marketing service is temporarily unavailable.' }, { status: 502 })
}

const ZERO_DECIMAL = new Set(['BIF', 'CLP', 'DJF', 'GNF', 'JPY', 'KMF', 'KRW', 'MGA', 'PYG', 'RWF', 'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF'])

export function toMinorUnits(amount: number, currency: string) {
  return Math.round(ZERO_DECIMAL.has(currency.toUpperCase()) ? amount : amount * 100)
}

export function fromMinorUnits(amount: number, currency: string) {
  return ZERO_DECIMAL.has(currency.toUpperCase()) ? amount : amount / 100
}
