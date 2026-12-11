import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  LINKEDIN_USER_SCOPES, linkedinAuthUrl, linkedinConfigured, linkedinPostPayload,
  linkedinRedirectUri, linkedinSetupMessage, summarizeLinkedIn, validateLinkedInPost,
} from '@/lib/linkedin-integration'
import { LINKEDIN_SCOPES } from '@/lib/marketing'

const origin = 'https://prospect.alghahim.co.ke'

describe('per-user LinkedIn connect', () => {
  it('requests openid profile email w_member_social only', () => {
    expect([...LINKEDIN_USER_SCOPES]).toEqual(['openid', 'profile', 'email', 'w_member_social'])
    expect(LINKEDIN_SCOPES).toEqual([...LINKEDIN_USER_SCOPES])
    const url = new URL(linkedinAuthUrl({ clientId: 'abc', origin, state: 's' }))
    expect(url.searchParams.get('scope')).toBe('openid profile email w_member_social')
    expect(url.searchParams.get('redirect_uri')).toBe(`${origin}/api/integrations/linkedin/callback`)
    expect(linkedinRedirectUri(origin)).toBe(`${origin}/api/integrations/linkedin/callback`)
  })

  it('graceful setup-required without env, never exposes secret', () => {
    expect(linkedinConfigured({})).toBe(false)
    expect(linkedinSetupMessage({})).toMatch(/LINKEDIN_CLIENT_ID/)
    expect(linkedinConfigured({ LINKEDIN_CLIENT_ID: 'x', LINKEDIN_CLIENT_SECRET: 'y' })).toBe(true)
    const status = summarizeLinkedIn({ configured: false, row: null, origin })
    expect(status.status).toBe('setup_required')
    expect(JSON.stringify(status)).not.toMatch(/token_encrypted|access_token/i)
    expect(status.companyPage.status).toBe('setup_required')
    expect(status.companyPage.message).toMatch(/Community Management/)
  })

  it('status: not connected, connected, expired, migration', () => {
    const row = { external_id: '1', display_name: 'Wilson', email: 'w@example.com', picture_url: null, token_expires_at: '2027-01-01T00:00:00Z', scopes: ['openid'], created_at: '2026-12-11T00:00:00Z', updated_at: '2026-12-11T00:00:00Z' }
    expect(summarizeLinkedIn({ configured: true, row: null, origin }).status).toBe('not_connected')
    expect(summarizeLinkedIn({ configured: true, row, origin }).status).toBe('connected')
    expect(summarizeLinkedIn({ configured: true, row: { ...row, token_expires_at: '2020-01-01T00:00:00Z' }, origin }).status).toBe('expired')
    expect(summarizeLinkedIn({ configured: true, row: null, origin, migrationRequired: true }).status).toBe('migration_required')
  })

  it('post requires exact-text confirmation; company page gated', () => {
    expect(validateLinkedInPost({ text: 'Hi', confirmed: false })).toMatchObject({ ok: false, status: 400 })
    expect(validateLinkedInPost({ text: 'Hi', confirmed: true })).toEqual({ ok: true, text: 'Hi' })
    expect(validateLinkedInPost({ text: 'Hi', confirmed: true, target: 'company_page' })).toMatchObject({ ok: false, status: 403 })
    expect(validateLinkedInPost({ text: 'x'.repeat(3001), confirmed: true })).toMatchObject({ ok: false })
    expect(linkedinPostPayload('42', 'Hi').author).toBe('urn:li:person:42')
  })

  it('tokens encrypted server-only; migration RLS service-role', () => {
    const callback = readFileSync('app/api/integrations/linkedin/callback/route.ts', 'utf8')
    expect(callback).toMatch(/encryptSmtpPassword/)
    expect(callback).toMatch(/access_token_encrypted: encryptSmtpPassword/)
    const status = readFileSync('app/api/integrations/linkedin/route.ts', 'utf8')
    expect(status).not.toMatch(/access_token_encrypted/)
    const migration = readFileSync('supabase/migrations/202612110012_linkedin_user_connections.sql', 'utf8')
    expect(migration).toMatch(/unique \(workspace_id, user_id\)/)
    expect(migration).toMatch(/enable row level security/)
    expect(migration).toMatch(/revoke all .* from anon, authenticated/)
    expect(migration).toMatch(/grant all .* to service_role/)
  })

  it('no scraping/automation endpoints in new code', () => {
    for (const file of ['lib/linkedin-integration.ts', 'app/api/integrations/linkedin/post/route.ts', 'app/api/integrations/linkedin/callback/route.ts', 'components/linkedin-integration.tsx']) {
      const source = readFileSync(file, 'utf8')
      expect(source, file).not.toMatch(/voyager|urn:li:organization|api\.linkedin\.com\/v2\/(connections|invitations|messages)/i)
    }
  })
})
