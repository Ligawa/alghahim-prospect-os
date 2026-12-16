import { describe, expect, it, vi, afterEach } from 'vitest'
import { escapeIlikeValue } from '@/lib/imported-businesses'
import { verifyTurnstile } from '@/lib/signup-guard'

describe('escapeIlikeValue', () => {
  it('escapes LIKE wildcards', () => {
    expect(escapeIlikeValue('100%_x\\y')).toBe('100\\%\\_x\\\\y')
    expect(escapeIlikeValue('Nairobi')).toBe('Nairobi')
  })
})

describe('verifyTurnstile misconfiguration', () => {
  afterEach(() => { vi.unstubAllEnvs() })
  it('fails closed in production when site key set but secret missing', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY', 'site')
    vi.stubEnv('TURNSTILE_SECRET_KEY', '')
    expect(await verifyTurnstile('token', '1.2.3.4')).toBe(false)
  })
  it('passes when Turnstile not configured at all (staged rollout)', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY', '')
    vi.stubEnv('TURNSTILE_SECRET_KEY', '')
    expect(await verifyTurnstile(undefined, '1.2.3.4')).toBe(true)
  })
})
