import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  CONNECTIONS_MANAGED_MESSAGE,
  SOCIAL_CAPABILITIES,
  postSourceLabel,
  summarizeConnection,
} from '@/lib/social-connections'
import { LINKEDIN_SCOPES, META_SCOPES } from '@/lib/marketing'

const now = new Date('2026-12-14T10:00:00Z')
const row = (source: 'own' | 'shared', expires: string | null = '2027-01-01T00:00:00Z') => ({
  display_name: 'Acme', token_expires_at: expires, scopes: ['pages_manage_posts'],
  created_at: '2026-12-01T00:00:00Z', source,
})

describe('per-workspace connection status (§3.5)', () => {
  it('distinguishes own from shared fallback — shared is never labelled workspace account', () => {
    const own = summarizeConnection('meta', row('own'), now)
    expect(own.status).toBe('connected_own')
    expect(own.label).toMatch(/own account/)
    const shared = summarizeConnection('meta', row('shared'), now)
    expect(shared.status).toBe('connected_shared')
    expect(shared.label).toMatch(/Shared platform account/)
    expect(shared.label).not.toMatch(/^Workspace account/)
    expect(shared.fixHint).toMatch(/shared identity/)
  })

  it('reports not connected and expired, with last-checked date', () => {
    const none = summarizeConnection('linkedin', null, now)
    expect(none.status).toBe('not_connected')
    expect(none.lastCheckedAt).toBe(now.toISOString())
    const expiredShared = summarizeConnection('linkedin', row('shared', '2026-12-01T00:00:00Z'), now)
    expect(expiredShared.status).toBe('expired')
    expect(expiredShared.fixHint).toMatch(/platform administrator/)
    const expiredOwn = summarizeConnection('linkedin', row('own', '2026-12-01T00:00:00Z'), now)
    expect(expiredOwn.fixHint).toMatch(/Reconnect your workspace/)
  })

  it('corrected 403 copy matches the per-workspace connect route', () => {
    expect(CONNECTIONS_MANAGED_MESSAGE).toMatch(/your workspace’s own account/)
    expect(CONNECTIONS_MANAGED_MESSAGE).not.toMatch(/connected once by the platform administrator and shared with every workspace/)
  })

  it('posts are recorded with an honest source label', () => {
    expect(postSourceLabel('linkedin', 'own')).toBe('linkedin_personal_profile')
    expect(postSourceLabel('linkedin', 'shared')).toBe('linkedin_personal_profile_shared')
    expect(postSourceLabel('meta', 'own')).toBe('meta_facebook_page')
    expect(postSourceLabel('meta', 'shared')).toBe('meta_facebook_page_shared')
  })
})

describe('audited permissions only — no assumed grants', () => {
  it('LinkedIn requests personal-profile posting only, no company Page', () => {
    expect(LINKEDIN_SCOPES).toContain('w_member_social')
    expect(LINKEDIN_SCOPES).not.toContain('w_organization_social')
    expect(SOCIAL_CAPABILITIES.linkedin.cannot.join(' ')).toMatch(/company Page/)
    expect(SOCIAL_CAPABILITIES.linkedin.approvalNeeded.join(' ')).toMatch(/Community Management/)
  })

  it('Meta has no lead-ads or Instagram permission', () => {
    expect(META_SCOPES).not.toContain('leads_retrieval')
    expect(META_SCOPES.join(' ')).not.toMatch(/instagram/)
    expect(SOCIAL_CAPABILITIES.meta.cannot.join(' ')).toMatch(/lead-ads/)
    expect(SOCIAL_CAPABILITIES.meta.cannot.join(' ')).toMatch(/Instagram/)
  })
})

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry)
    return statSync(path).isDirectory() ? sourceFiles(path) : /\.(ts|tsx)$/.test(entry) ? [path] : []
  })
}

describe('no LinkedIn scraping/automation code paths anywhere', () => {
  it('no scraping, connection-request, or automated-message endpoints exist', () => {
    const files = [...sourceFiles('app/api/marketing'), ...sourceFiles('lib'), 'components/marketing-linkedin.tsx', 'components/marketing-workspace.tsx']
    const forbidden = [
      /linkedin\.com\/(voyager|sales|in\/)/i,
      /api\.linkedin\.com\/v2\/(connections|invitations|messages|people)/i,
      /urn:li:organization/,
      /w_organization_social.*scope|scope.*w_organization_social/i,
      /leads_retrieval/,
      /instagram.*\/media(_publish)?\b/i,
    ]
    for (const file of files) {
      const source = readFileSync(file, 'utf8')
      for (const pattern of forbidden) {
        // Guidance copy may NAME the missing permission; code must not use it.
        if (file.endsWith('social-connections.ts')) continue
        expect(source, `${file} must not match ${pattern}`).not.toMatch(pattern)
      }
    }
  })

  it('LinkedIn posting targets the personal profile urn only', () => {
    const source = readFileSync('app/api/marketing/linkedin/route.ts', 'utf8')
    expect(source).toMatch(/urn:li:person:/)
    expect(source).not.toMatch(/urn:li:organization/)
  })
})
