import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { verifyTurnstile } from '@/lib/signup-guard'
import { buildCsp } from '@/lib/csp'
import { needsMfaStep, normalizeTotpCode, pickVerifiedTotpFactor, safeNextPath } from '@/lib/auth-flow'

const read = (p: string) => readFileSync(p, 'utf8')

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('Turnstile signup widget (security leftovers)', () => {
  it('verifyTurnstile is open without a secret and fail-closed with one', async () => {
    vi.stubEnv('TURNSTILE_SECRET_KEY', '')
    await expect(verifyTurnstile('', '127.0.0.1')).resolves.toBe(true)

    vi.stubEnv('TURNSTILE_SECRET_KEY', 'test-secret')
    await expect(verifyTurnstile('', '127.0.0.1')).resolves.toBe(false)
    await expect(verifyTurnstile(undefined, '127.0.0.1')).resolves.toBe(false)

    vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({ success: false }) })))
    await expect(verifyTurnstile('bad-token', '127.0.0.1')).resolves.toBe(false)

    vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({ success: true }) })))
    await expect(verifyTurnstile('good-token', '127.0.0.1')).resolves.toBe(true)

    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('network down') }))
    await expect(verifyTurnstile('good-token', '127.0.0.1')).resolves.toBe(false)
  })

  it('signup page renders the widget from the public site key, token in state', () => {
    const src = read('app/signup/page.tsx')
    expect(src).toContain('NEXT_PUBLIC_TURNSTILE_SITE_KEY')
    expect(read('components/turnstile-widget.tsx')).toContain('https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit')
    expect(src).toContain('turnstileToken')
    expect(src).not.toContain('window as any).turnstileToken')
    // Submit stays blocked until the widget yields a token, and a failed
    // submit resets the single-use token.
    expect(src).toContain('turnstileSiteKey && !turnstileToken')
    expect(src).toContain('resetTurnstile()')
  })

  it('login renders Turnstile and verifies server-side before sign-in', () => {
    const src = read('app/login/page.tsx')
    expect(src).toContain('NEXT_PUBLIC_TURNSTILE_SITE_KEY')
    expect(src).toContain('<TurnstileWidget')
    expect(src).toContain('turnstileSiteKey && !turnstileToken')
    expect(src.indexOf('/api/login/verify-turnstile')).toBeLessThan(src.indexOf('signInWithPassword'))
    const route = read('app/api/login/verify-turnstile/route.ts')
    expect(route).toContain('verifyTurnstile(body.turnstileToken, ip)')
    expect(route).toContain('status: 403')
  })

  it('CSP allows the Turnstile origins in script, frame and connect', () => {
    const directives = Object.fromEntries(buildCsp('test-nonce', false).split(';').map((part) => {
      const [name, ...values] = part.trim().split(/\s+/)
      return [name, values]
    }))
    for (const directive of ['script-src', 'frame-src', 'connect-src']) {
      expect(directives[directive], directive).toContain('https://challenges.cloudflare.com')
    }
  })

  it('.env.example lists names only, including the Turnstile pair and MFA flag', () => {
    const src = read('.env.example')
    for (const name of ['NEXT_PUBLIC_TURNSTILE_SITE_KEY', 'TURNSTILE_SECRET_KEY', 'RESEND_WEBHOOK_SECRET', 'ADMIN_REQUIRE_MFA']) {
      expect(src).toContain(`${name}=`)
    }
    for (const line of src.split('\n')) {
      if (!line.trim() || line.startsWith('#')) continue
      expect(line, line).toMatch(/^[A-Z][A-Z0-9_]*=$/)
    }
  })
})

describe('MFA enrol/challenge UI (security leftovers)', () => {
  it('needsMfaStep only when aal1 can rise to aal2', () => {
    expect(needsMfaStep('aal1', 'aal2')).toBe(true)
    expect(needsMfaStep('aal2', 'aal2')).toBe(false)
    expect(needsMfaStep('aal1', 'aal1')).toBe(false)
    expect(needsMfaStep(null, 'aal2')).toBe(false)
    expect(needsMfaStep(undefined, undefined)).toBe(false)
  })

  it('only a verified TOTP factor challenges; codes normalise to 6 digits', () => {
    const factors = [
      { id: 'unverified', factor_type: 'totp', status: 'unverified' },
      { id: 'phone', factor_type: 'phone', status: 'verified' },
      { id: 'totp', factor_type: 'totp', status: 'verified' },
    ]
    expect(pickVerifiedTotpFactor(factors)?.id).toBe('totp')
    expect(pickVerifiedTotpFactor(factors.slice(0, 2))).toBeNull()
    expect(pickVerifiedTotpFactor(null)).toBeNull()
    expect(normalizeTotpCode('123 456')).toBe('123456')
    expect(normalizeTotpCode('12345')).toBe('')
    expect(normalizeTotpCode('abcdef')).toBe('')
  })

  it('safeNextPath keeps internal paths and rejects open redirects', () => {
    expect(safeNextPath('/admin')).toBe('/admin')
    expect(safeNextPath('/?view=Onboarding')).toBe('/?view=Onboarding')
    expect(safeNextPath('https://evil.example')).toBe('/')
    expect(safeNextPath('//evil.example')).toBe('/')
    expect(safeNextPath('/\\evil.example')).toBe('/')
    expect(safeNextPath(null)).toBe('/')
    expect(safeNextPath('')).toBe('/')
  })

  it('enrol UI is wired to Supabase MFA and mounted in Account settings', () => {
    const src = read('components/mfa-settings.tsx')
    expect(src).toContain('auth.mfa.enroll')
    expect(src).toContain('auth.mfa.challenge')
    expect(src).toContain('auth.mfa.verify')
    expect(src).toContain('auth.mfa.listFactors')
    expect(src).toContain('auth.mfa.unenroll')
    expect(read('components/media-manager.tsx')).toContain('<MfaSettings />')
  })

  it('login asks for a code only via the aal step, then challengeAndVerify', () => {
    const src = read('app/login/page.tsx')
    expect(src).toContain('getAuthenticatorAssuranceLevel')
    expect(src).toContain('needsMfaStep')
    expect(src).toContain('challengeAndVerify')
  })

  it('admin gate distinguishes MFA-required from not-admin', () => {
    const src = read('lib/admin-auth.ts')
    expect(src).toContain("'mfa_required'")
    expect(src).toContain('Complete two-factor sign-in to access Admin.')
    expect(read('app/admin/layout.tsx')).toContain('/login?mfa=required&next=%2Fadmin')
  })
})

describe('prospect-detail Reveal (security leftovers)', () => {
  it('detail page has a Reveal button wired to the metered endpoint', () => {
    const src = read('components/prospect-detail-page.tsx')
    expect(src).toContain('Reveal contact')
    expect(src).toContain("fetch('/api/prospects/reveal'")
    expect(src).toContain('data.contactMasked')
  })

  it('reveal endpoint verifies the requested workspace membership', () => {
    const src = read('app/api/prospects/reveal/route.ts')
    expect(src).toContain('body.workspaceId')
    expect(src).toContain("eq('workspace_id', requestedWorkspaceId)")
    expect(read('components/media-manager.tsx')).toContain('<RevealContact lead={lead} workspaceId={workspaceId} />')
  })

  it('detail API checks dataset_reveals before masking', () => {
    const src = read('app/api/prospects/[id]/route.ts')
    expect(src).toContain("from('dataset_reveals')")
    expect(src).toContain('alreadyRevealed')
    expect(src).toContain('contactMasked: Boolean(lead) && !contactVisible')
  })
})
