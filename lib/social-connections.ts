/**
 * Social connection status (Phase 3 plan §3.5), built strictly within
 * the audited permissions (PHASE3-FOUNDATION-NOTES.md §3.5 audit):
 *
 * - Meta: Page posting code exists (`pages_manage_posts` requested);
 *   whether Meta granted it beyond app admins/testers is unverifiable
 *   from the repo. No `leads_retrieval` (no lead-ads), no Instagram
 *   publishing.
 * - LinkedIn: `w_member_social` only — posting to the connected
 *   PERSONAL profile. No company-Page permission
 *   (`w_organization_social` / Community Management API) exists.
 * - Never built: LinkedIn scraping, outreach automation, automated
 *   connection requests/messages, personal-account prospecting.
 *
 * Connection model is hybrid: a workspace's own connection wins, else
 * the platform admin's shared connection is the fallback. Status must
 * say whose account it is — the old UI labelled the shared fallback
 * "Workspace account", which was wrong.
 */
import type { MarketingProvider } from '@/lib/marketing'

export type ConnectionSource = 'own' | 'shared'
export type ConnectionStatus = 'connected_own' | 'connected_shared' | 'not_connected' | 'expired' | 'error'

export type ConnectionRow = {
  display_name: string | null
  token_expires_at: string | null
  scopes: string[] | null
  created_at: string
  source: ConnectionSource
} | null

export type SocialConnectionSummary = {
  provider: MarketingProvider
  status: ConnectionStatus
  source: ConnectionSource | null
  displayName: string | null
  scopes: string[]
  connectedAt: string | null
  tokenExpiresAt: string | null
  expired: boolean
  /** When this status was computed (status is read live, not cached). */
  lastCheckedAt: string
  /** Plain-language label saying whose account this is. */
  label: string
  /** Who can fix it when it is expired/broken. */
  fixHint: string | null
}

const PROVIDER_NAME: Record<MarketingProvider, string> = { meta: 'Facebook & Meta', linkedin: 'LinkedIn' }

export function summarizeConnection(
  provider: MarketingProvider,
  row: ConnectionRow,
  now = new Date(),
): SocialConnectionSummary {
  const base = { provider, lastCheckedAt: now.toISOString() }
  if (!row) {
    return {
      ...base, status: 'not_connected', source: null, displayName: null, scopes: [],
      connectedAt: null, tokenExpiresAt: null, expired: false,
      label: 'Not connected',
      fixHint: 'A Workspace Owner/Admin can connect this workspace\u2019s own account.',
    }
  }
  const expired = Boolean(row.token_expires_at && new Date(row.token_expires_at).getTime() < now.getTime())
  const own = row.source === 'own'
  return {
    ...base,
    status: expired ? 'expired' : own ? 'connected_own' : 'connected_shared',
    source: row.source,
    displayName: row.display_name,
    scopes: row.scopes ?? [],
    connectedAt: row.created_at,
    tokenExpiresAt: row.token_expires_at,
    expired,
    label: expired
      ? own ? 'Your workspace account — expired' : 'Shared platform account — expired'
      : own ? 'Your workspace\u2019s own account' : 'Shared platform account (not your workspace\u2019s own)',
    fixHint: expired
      ? own
        ? 'Reconnect your workspace account to restore publishing.'
        : 'Only the platform administrator can reconnect the shared account — or connect your workspace\u2019s own account instead.'
      : own ? null : 'Posts go out under the shared identity. Connect your own account to publish as your workspace.',
  }
}

/** What each provider can and cannot do today, per the §3.5 audit. */
export const SOCIAL_CAPABILITIES: Record<MarketingProvider, { can: string[]; cannot: string[]; approvalNeeded: string[] }> = {
  meta: {
    can: ['Publish posts to a Facebook Page the connected account manages (permission requested in code; grant beyond app admins/testers is unverified).'],
    cannot: ['Capture Meta lead-ads form submissions — no leads_retrieval permission.', 'Publish to Instagram — no Instagram publishing permission or code.'],
    approvalNeeded: [
      'Meta App Review for pages_manage_posts advanced access before customers beyond app admins/testers can rely on Page posting.',
      'Meta App Review for leads_retrieval before any lead-ads capture can be built.',
      'Instagram content-publishing permission (instagram_content_publish) plus App Review before Instagram posting can be built.',
    ],
  },
  linkedin: {
    can: ['Publish a text post to the connected personal LinkedIn profile (w_member_social). This is a personal profile, not a company Page.'],
    cannot: [
      'Post to a LinkedIn company Page — no w_organization_social / Community Management API permission.',
      'Read LinkedIn analytics, scrape profiles, send connection requests or messages, or automate outreach — never built; these breach LinkedIn\u2019s terms.',
    ],
    approvalNeeded: [
      'LinkedIn Community Management API access (w_organization_social) before company-Page posting can be built.',
    ],
  },
}

/** Corrected copy: the old 403 claimed shared-only, contradicting the per-workspace connect route. */
export const CONNECTIONS_MANAGED_MESSAGE =
  'Connect your workspace\u2019s own account with the Connect button (workspace admins only). '
  + 'If your workspace has not connected its own account, the shared platform account is used as a fallback and is labelled as shared. '
  + 'Disconnecting is not offered here; reconnect to replace the saved connection.'

/** Source recorded on the timeline/audit for every post (§3.5). */
export function postSourceLabel(provider: MarketingProvider, source: ConnectionSource | null): string {
  if (provider === 'linkedin') return source === 'shared' ? 'linkedin_personal_profile_shared' : 'linkedin_personal_profile'
  return source === 'shared' ? 'meta_facebook_page_shared' : 'meta_facebook_page'
}
