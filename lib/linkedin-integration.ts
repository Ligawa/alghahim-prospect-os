/**
 * Per-user LinkedIn connect (Wilson, 11 Dec 2026).
 * Personal profile only: openid profile email w_member_social.
 * Company Page posting stays gated until LinkedIn grants
 * Community Management API access. No scraping, no automation:
 * every post is manual and the user confirms the exact text.
 * Tokens are encrypted server-side and never sent to the client.
 */
export const LINKEDIN_USER_SCOPES = ['openid', 'profile', 'email', 'w_member_social'] as const
export const LINKEDIN_AUTH_URL = 'https://www.linkedin.com/oauth/v2/authorization'
export const LINKEDIN_TOKEN_URL = 'https://www.linkedin.com/oauth/v2/accessToken'
export const LINKEDIN_USERINFO_URL = 'https://api.linkedin.com/v2/userinfo'
export const LINKEDIN_POST_URL = 'https://api.linkedin.com/v2/ugcPosts'
export const LINKEDIN_CALLBACK_PATH = '/api/integrations/linkedin/callback'
export const LINKEDIN_COMPANY_PAGE_GATE =
  'Company Page posting is setup-required: it needs LinkedIn Community Management API approval, which is still pending. Personal-profile posting works now.'

export function linkedinConfigured(env: Record<string, string | undefined> = process.env) {
  return Boolean(env.LINKEDIN_CLIENT_ID && env.LINKEDIN_CLIENT_SECRET)
}

export function linkedinSetupMessage(env: Record<string, string | undefined> = process.env) {
  return linkedinConfigured(env)
    ? null
    : 'LinkedIn is setup-required: add LINKEDIN_CLIENT_ID and LINKEDIN_CLIENT_SECRET in Vercel (Production, Preview, Development), then redeploy.'
}

export function linkedinRedirectUri(origin: string) {
  return `${origin.replace(/\/$/, '')}${LINKEDIN_CALLBACK_PATH}`
}

export function linkedinAuthUrl(input: { clientId: string; origin: string; state: string }) {
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: input.clientId,
    redirect_uri: linkedinRedirectUri(input.origin),
    state: input.state,
    scope: LINKEDIN_USER_SCOPES.join(' '),
  })
  return `${LINKEDIN_AUTH_URL}?${params}`
}

export type LinkedInConnectionRow = {
  external_id: string | null
  display_name: string | null
  email: string | null
  picture_url: string | null
  token_expires_at: string | null
  scopes: string[] | null
  created_at: string
  updated_at: string
} | null

export type LinkedInStatus = {
  configured: boolean
  setupMessage: string | null
  status: 'setup_required' | 'migration_required' | 'not_connected' | 'connected' | 'expired'
  displayName: string | null
  email: string | null
  pictureUrl: string | null
  scopes: string[]
  connectedAt: string | null
  tokenExpiresAt: string | null
  companyPage: { status: 'setup_required'; message: string }
  redirectUri: string
}

export function summarizeLinkedIn(input: {
  configured: boolean
  row: LinkedInConnectionRow
  origin: string
  migrationRequired?: boolean
  now?: Date
}): LinkedInStatus {
  const now = input.now ?? new Date()
  const base = {
    configured: input.configured,
    setupMessage: input.configured ? null : linkedinSetupMessage({}),
    companyPage: { status: 'setup_required' as const, message: LINKEDIN_COMPANY_PAGE_GATE },
    redirectUri: linkedinRedirectUri(input.origin),
  }
  if (!input.configured) return { ...base, status: 'setup_required', displayName: null, email: null, pictureUrl: null, scopes: [], connectedAt: null, tokenExpiresAt: null }
  if (input.migrationRequired) return { ...base, status: 'migration_required', setupMessage: 'Apply migration 202612110012_linkedin_user_connections.sql, then reconnect.', displayName: null, email: null, pictureUrl: null, scopes: [], connectedAt: null, tokenExpiresAt: null }
  if (!input.row) return { ...base, status: 'not_connected', displayName: null, email: null, pictureUrl: null, scopes: [], connectedAt: null, tokenExpiresAt: null }
  const expired = Boolean(input.row.token_expires_at && new Date(input.row.token_expires_at).getTime() < now.getTime())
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

export function validateLinkedInPost(body: unknown): { ok: true; text: string } | { ok: false; error: string; status: number } {
  const input = (body ?? {}) as Record<string, unknown>
  if (input.target === 'company_page') return { ok: false, error: LINKEDIN_COMPANY_PAGE_GATE, status: 403 }
  const text = typeof input.text === 'string' ? input.text.trim() : ''
  if (!text) return { ok: false, error: 'Write the post first.', status: 400 }
  if (text.length > 3000) return { ok: false, error: 'LinkedIn posts are limited to 3,000 characters.', status: 400 }
  if (input.confirmed !== true) return { ok: false, error: 'Confirm the exact post text before publishing.', status: 400 }
  return { ok: true, text }
}

export function linkedinPostPayload(externalId: string, text: string) {
  return {
    author: `urn:li:person:${externalId}`,
    lifecycleState: 'PUBLISHED',
    specificContent: { 'com.linkedin.ugc.ShareContent': { shareCommentary: { text }, shareMediaCategory: 'NONE' } },
    visibility: { 'com.linkedin.ugc.MemberNetworkVisibility': 'PUBLIC' },
  }
}

export function isMissingTableError(error: { code?: string; message?: string } | null | undefined) {
  return Boolean(error && (error.code === '42P01' || error.code === 'PGRST205' || /user_linkedin_connections/.test(error.message ?? '')))
}
