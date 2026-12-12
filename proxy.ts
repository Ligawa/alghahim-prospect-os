import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

// Wilson, 11 Dec 2026: browsing the business directory is NOT public —
// it exposes the business details Prospect OS sells. Only the join
// (submit-your-own-listing) page stays public; /directory requires sign-in.
const PUBLIC_PAGES = new Set(['/', '/login', '/signup', '/pending-approval', '/forgot-password', '/pricing', '/contact', '/privacy', '/terms', '/directory/join', '/live-chat-widget.js', '/ticket-widget.js'])
const PUBLIC_PAGE_PREFIXES = ['/subscribe/', '/book/', '/f/', '/sounds/']
const PUBLIC_API_PREFIXES = ['/api/contact', '/api/meetings', '/api/book/', '/api/forms/', '/api/live-chat/public', '/api/directory', '/api/support/', '/api/subscribe/', '/api/billing/webhook', '/api/billing/payhero/callback', '/api/cron/', '/api/twilio/voice']
// Self-serve signup must work signed out (12 Dec 2026: /signup page was
// public but its POST /api/signup was not, so submit returned
// "Sign in required."). Exact path only — no prefix widening.
const PUBLIC_API_PATHS = new Set(['/api/signup', '/api/webhooks/resend'])
const PUBLIC_FILE = /\.(?:png|jpe?g|svg|webp|ico|txt|xml|mp3|b64)$/

function isPublicPath(pathname: string) {
  return PUBLIC_PAGES.has(pathname) || PUBLIC_API_PATHS.has(pathname) || PUBLIC_FILE.test(pathname) || [...PUBLIC_PAGE_PREFIXES, ...PUBLIC_API_PREFIXES].some((prefix) => pathname.startsWith(prefix))
}

export async function proxy(request: NextRequest) {
  const forwardedHeaders = new Headers(request.headers)
  const hostname = request.headers.get('host')?.split(':')[0]?.toLowerCase() ?? ''
  const baseDomain = process.env.NEXT_PUBLIC_WORKSPACE_BASE_DOMAIN?.toLowerCase() ?? 'yourdomain.com'
  const suffix = `.${baseDomain}`
  if (hostname.endsWith(suffix) && hostname !== baseDomain) forwardedHeaders.set('x-workspace-slug', hostname.slice(0, -suffix.length))
  let response = NextResponse.next({ request: { headers: forwardedHeaders } })
  // Any response we return instead of `response` (401 JSON or a redirect)
  // must carry the auth cookies Supabase set while validating the
  // session. Refresh-token rotation invalidates the old token as soon as
  // getUser() refreshes it; dropping the refreshed cookie on a redirect
  // leaves the browser holding the dead token, so the next request
  // fails refresh and the user is signed out (11 Dec 2026 ~4-minute
  // sign-outs).
  const withSessionCookies = (target: NextResponse) => {
    for (const cookie of response.cookies.getAll()) target.cookies.set(cookie)
    return target
  }
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (cookies) => {
        cookies.forEach(({ name, value }) => request.cookies.set(name, value))
        // forwardedHeaders was snapshotted before any refresh, so its
        // cookie header still holds the pre-refresh token. Forward the
        // updated cookie header or route handlers re-read the stale
        // token, retry refresh with the invalidated refresh token, and
        // destroy the session the proxy just renewed.
        const cookieHeader = request.headers.get('cookie')
        if (cookieHeader) forwardedHeaders.set('cookie', cookieHeader)
        else forwardedHeaders.delete('cookie')
        // Preserve cookies set by an earlier setAll call: recreating the
        // response from scratch would silently drop them.
        const previousCookies = response.cookies.getAll()
        response = NextResponse.next({ request: { headers: forwardedHeaders } })
        previousCookies.forEach((cookie) => response.cookies.set(cookie))
        cookies.forEach(({ name, value, options }) => response.cookies.set(name, value, options))
      },
    },
  })
  let user = null
  try {
    const result = await supabase.auth.getUser()
    user = result.data.user
  } catch (error) {
    // Do not delete auth cookies here. An invalid-refresh-token error can
    // come from losing a refresh race against a concurrent request (or the
    // browser client's auto-refresh); deleting cookies on this response
    // can land after the winner's refreshed-cookie response and wipe the
    // good session from the browser (11 Dec 2026 sign-outs during active
    // use). The request is still treated as signed out below; cookie
    // cleanup is left to Supabase/the browser.
    const code = typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : ''
    if (code !== 'refresh_token_not_found' && code !== 'invalid_refresh_token') {
      console.error('[auth] Unable to validate session:', error)
    }
  }
  if (!user) {
    // Refresh-race fallback: a still-valid access token identifies the
    // user via verified claims even when getUser() lost the rotation
    // race against a parallel request (11 Dec 2026 live check).
    try {
      const { data } = await supabase.auth.getClaims()
      const claims = data?.claims as Record<string, unknown> | undefined
      if (claims && typeof claims.sub === 'string' && (typeof claims.exp !== 'number' || claims.exp * 1000 > Date.now())) {
        user = { id: claims.sub, email: claims.email, app_metadata: claims.app_metadata ?? {}, user_metadata: claims.user_metadata ?? {} } as never
      }
    } catch {
      // No valid claims: genuinely signed out, handled below.
    }
  }
  if (!user && !isPublicPath(request.nextUrl.pathname)) {
    // API callers need JSON, not the HTML login page: a redirect makes
    // fetch().json() throw a parse error instead of an auth message
    // (11 Dec 2026 live test). Copy any refreshed/cleared auth cookies.
    if (request.nextUrl.pathname.startsWith('/api/')) {
      return withSessionCookies(NextResponse.json({ error: 'Sign in required.' }, { status: 401 }))
    }
    return withSessionCookies(NextResponse.redirect(new URL('/login', request.url)))
  }
  const approvalStatus = user?.app_metadata?.approval_status ?? (user ? 'approved' : null)
  if (user && approvalStatus === 'pending' && !['/pending-approval', '/login'].includes(request.nextUrl.pathname) && !request.nextUrl.pathname.startsWith('/api/')) return withSessionCookies(NextResponse.redirect(new URL('/pending-approval', request.url)))
  if (user && request.nextUrl.pathname === '/login') return withSessionCookies(NextResponse.redirect(new URL(approvalStatus === 'pending' ? '/pending-approval' : '/', request.url)))
  return response
}

export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'] }
