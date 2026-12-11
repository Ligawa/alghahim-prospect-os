import { createBrowserClient } from '@supabase/ssr'

type BrowserClient = ReturnType<typeof createBrowserClient>

let client: BrowserClient | undefined

// One browser client per tab. Every extra createBrowserClient() instance
// runs its own auto-refresh ticker against the same cookie-stored session;
// at an access-token expiry boundary the instances (plus server-side
// refresh in proxy.ts / route handlers) race to refresh with the same
// refresh token, and with rotation the loser can invalidate the session
// (11 Dec 2026 sign-outs ~5-9 minutes into active use).
export function createClient(): BrowserClient {
  client ??= createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  )
  return client
}
