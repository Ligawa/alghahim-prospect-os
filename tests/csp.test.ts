import { describe, expect, it } from 'vitest'
import { buildCsp } from '@/lib/csp'

function directive(csp: string, name: string): string {
  return csp.split('; ').find((d) => d.startsWith(`${name} `) || d === name) ?? ''
}

describe('CSP enforcement policy', () => {
  const prod = buildCsp('testnonce123', false)

  it('script-src is nonce + strict-dynamic with no unsafe-* in production', () => {
    const script = directive(prod, 'script-src')
    expect(script).toContain("'nonce-testnonce123'")
    expect(script).toContain("'strict-dynamic'")
    expect(script).not.toContain('unsafe-inline')
    expect(script).not.toContain('unsafe-eval')
  })

  it('keeps Turnstile and Amplitude script hosts as fallback', () => {
    const script = directive(prod, 'script-src')
    expect(script).toContain('https://challenges.cloudflare.com')
    expect(script).toContain('https://cdn.amplitude.com')
  })

  it('connect-src covers Supabase, Turnstile, Amplitude, ElevenLabs voice', () => {
    const connect = directive(prod, 'connect-src')
    for (const host of [
      'https://*.supabase.co',
      'wss://*.supabase.co',
      'https://challenges.cloudflare.com',
      'https://api2.amplitude.com',
      'wss://api.elevenlabs.io',
      'wss://livekit.rtc.elevenlabs.io',
    ]) expect(connect).toContain(host)
  })

  it('locks down objects, base, forms, framing; reports violations', () => {
    expect(directive(prod, 'object-src')).toContain("'none'")
    expect(directive(prod, 'base-uri')).toContain("'self'")
    expect(directive(prod, 'form-action')).toContain("'self'")
    expect(directive(prod, 'frame-src')).toContain('https://challenges.cloudflare.com')
    expect(directive(prod, 'frame-src')).toContain('https://pay.lomi.africa')
    expect(directive(prod, 'frame-src')).toContain('https://checkout.lomi.africa')
    expect(directive(prod, 'report-uri')).toContain('/api/csp-report')
    expect(prod).toContain('upgrade-insecure-requests')
  })

  it('dev allows unsafe-eval for HMR only', () => {
    expect(directive(buildCsp('n', true), 'script-src')).toContain("'unsafe-eval'")
    expect(buildCsp('n', true)).not.toContain('upgrade-insecure-requests')
  })
})
