import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  createServerClient: vi.fn(),
}))

vi.mock('@supabase/ssr', () => ({
  createServerClient: mocks.createServerClient,
}))

import { NextRequest } from 'next/server'
import { proxy } from '@/proxy'

type CookieToSet = { name: string; value: string; options?: Record<string, unknown> }
type ClientOptions = { cookies: { getAll: () => unknown; setAll: (cookies: CookieToSet[]) => void } }

// Simulates Supabase validating the session and refreshing the token:
// getUser() calls setAll with the rotated auth cookie before returning.
function mockAuth(user: unknown, refreshes: CookieToSet[][] = [[{ name: 'sb-test-auth-token', value: 'refreshed-token', options: { path: '/', httpOnly: true } }]], claims: Record<string, unknown> | null = null) {
  mocks.createServerClient.mockImplementation((_url: string, _key: string, options: ClientOptions) => ({
    auth: {
      getUser: async () => {
        for (const cookies of refreshes) options.cookies.setAll(cookies)
        return { data: { user } }
      },
      getClaims: async () => ({ data: claims ? { claims } : null }),
    },
  }))
}

function request(path: string) {
  return new NextRequest(`http://localhost${path}`, {
    headers: { host: 'localhost', cookie: 'sb-test-auth-token=old-token; other=1' },
  })
}

const signedIn = { id: 'user-1', app_metadata: {} }

beforeEach(() => {
  vi.clearAllMocks()
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co'
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'test-publishable-key'
})

describe('proxy session cookies (11 Dec 2026 sign-out regression)', () => {
  it('copies refreshed auth cookies onto the login redirect', async () => {
    mockAuth(null)
    const response = await proxy(request('/dashboard'))
    expect(response.status).toBe(307)
    expect(response.headers.get('location')).toBe('http://localhost/login')
    expect(response.headers.get('set-cookie')).toContain('sb-test-auth-token=refreshed-token')
  })

  it('copies refreshed auth cookies onto the signed-in login redirect', async () => {
    mockAuth(signedIn)
    const response = await proxy(request('/login'))
    expect(response.status).toBe(307)
    expect(response.headers.get('location')).toBe('http://localhost/')
    expect(response.headers.get('set-cookie')).toContain('sb-test-auth-token=refreshed-token')
  })

  it('lets an aal1 admin reach the MFA prompt instead of bouncing to Overview (16 Dec 2026)', async () => {
    mockAuth(signedIn, undefined, { sub: 'user-1', aal: 'aal1', exp: Math.floor(Date.now() / 1000) + 3600 })
    const response = await proxy(request('/login?mfa=required&next=%2Fadmin'))
    expect(response.status).toBe(200)
    expect(response.headers.get('location')).toBeNull()
  })

  it('sends an already-aal2 admin from the MFA login link to the safe next path', async () => {
    mockAuth(signedIn, undefined, { sub: 'user-1', aal: 'aal2', exp: Math.floor(Date.now() / 1000) + 3600 })
    const response = await proxy(request('/login?mfa=required&next=%2Fadmin'))
    expect(response.status).toBe(307)
    expect(response.headers.get('location')).toBe('http://localhost/admin')
  })

  it('never uses the MFA next param as an open redirect', async () => {
    mockAuth(signedIn, undefined, { sub: 'user-1', aal: 'aal2', exp: Math.floor(Date.now() / 1000) + 3600 })
    const response = await proxy(request('/login?mfa=required&next=https%3A%2F%2Fevil.example'))
    expect(response.headers.get('location')).toBe('http://localhost/')
  })

  it('forwards the refreshed cookie header to route handlers, not the stale one', async () => {
    mockAuth(signedIn)
    const response = await proxy(request('/dashboard'))
    expect(response.headers.get('set-cookie')).toContain('sb-test-auth-token=refreshed-token')
    const forwardedCookie = response.headers.get('x-middleware-request-cookie') ?? ''
    expect(forwardedCookie).toContain('sb-test-auth-token=refreshed-token')
    expect(forwardedCookie).not.toContain('old-token')
  })

  it('preserves cookies from an earlier setAll call', async () => {
    mockAuth(signedIn, [
      [{ name: 'sb-test-auth-token.0', value: 'chunk-zero', options: { path: '/' } }],
      [{ name: 'sb-test-auth-token.1', value: 'chunk-one', options: { path: '/' } }],
    ])
    const response = await proxy(request('/dashboard'))
    const setCookie = response.headers.get('set-cookie') ?? ''
    expect(setCookie).toContain('sb-test-auth-token.0=chunk-zero')
    expect(setCookie).toContain('sb-test-auth-token.1=chunk-one')
  })

  it('does not delete auth cookies when refresh fails (race loser must not wipe the winner session)', async () => {
    mocks.createServerClient.mockImplementation(() => ({
      auth: {
        getUser: async () => {
          throw Object.assign(new Error('Invalid Refresh Token'), { code: 'invalid_refresh_token' })
        },
      },
    }))
    const response = await proxy(request('/dashboard'))
    expect(response.status).toBe(307)
    expect(response.headers.get('location')).toBe('http://localhost/login')
    const setCookie = response.headers.get('set-cookie') ?? ''
    expect(setCookie).not.toContain('sb-test-auth-token=')
    expect(setCookie).not.toContain('Max-Age=0')
  })
})

describe('public signup API (12 Dec 2026 Sign in required regression)', () => {
  it('lets a signed-out POST /api/signup through to the route handler', async () => {
    mockAuth(null, [])
    const response = await proxy(new NextRequest('http://localhost/api/signup', { method: 'POST', headers: { host: 'localhost' } }))
    expect(response.status).toBe(200)
  })

  it('still requires sign-in for non-public APIs and signup lookalikes', async () => {
    mockAuth(null, [])
    for (const path of ['/api/workspaces', '/api/signup-admin', '/api/signup/extra']) {
      const response = await proxy(new NextRequest(`http://localhost${path}`, { method: 'POST', headers: { host: 'localhost' } }))
      expect(response.status).toBe(401)
      await expect(response.json()).resolves.toEqual({ error: 'Sign in required.' })
    }
  })
})
