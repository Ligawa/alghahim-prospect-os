import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  createBrowserClient: vi.fn(() => ({ auth: {} })),
}))

vi.mock('@supabase/ssr', () => ({
  createBrowserClient: mocks.createBrowserClient,
}))

describe('browser Supabase client (11 Dec 2026 sign-out regression)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.resetModules()
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co'
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'test-publishable-key'
  })

  it('returns one singleton client so only one auto-refresh ticker runs', async () => {
    const { createClient } = await import('@/lib/supabase/client')
    const first = createClient()
    const second = createClient()
    const third = createClient()
    expect(second).toBe(first)
    expect(third).toBe(first)
    expect(mocks.createBrowserClient).toHaveBeenCalledTimes(1)
  })
})
