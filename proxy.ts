import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { isPublicPath, pendingApprovalBlocked } from '@/lib/public-paths'
import { INACTIVE_ACCOUNT_MESSAGE, isInactiveAccount } from '@/lib/admin-lifecycle'
import { buildCsp, cspHeaderName } from '@/lib/csp'
import { safeNextPath } from '@/lib/auth-flow'

const DOCS_HOST_ROUTES: Record<string, string> = {
  'docs.prospect.alghahim.co.ke': '/docs',
  'api-docs.prospect.alghahim.co.ke': '/api-docs',
  'api.prospect.alghahim.co.ke': '/api-docs',
}

export async function proxy(request: NextRequest) {
  // CSP enforcement (16 Dec 2026): fresh nonce per request. Next.js
  // reads the nonce from the CSP request header and stamps it on its
  // own scripts; app/layout.tsx reads x-nonce for the theme script.
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64')
  const csp = buildCsp(nonce, process.env.NODE_ENV === 'development')
  const applyCsp = <T extends NextResponse>(res: T): T => {
    res.headers.set(cspHeaderName(), csp)
    return res
  }
  const hostname = request.headers.get('host')?.split(':')[0]?.toLowerCase() ?? ''
  // Documentation subdomains (Wilson, 16 Dec 2026): root serves docs.
  // next.config rewrites in array form run after the filesystem, so '/'
  // matched the homepage first; rewrite here, before auth (public pages).
  const docsPath = DOCS_HOST_ROUTES[hostname]
  // Pen Medium: docs/api hosts serve docs only, not full app surface.
  if (docsPath && !['/', docsPath].includes(request.nextUrl.pathname)
      && !request.nextUrl.pathname.startsWith(docsPath + '/')
      && !request.nextUrl.pathname.startsWith('/_next/')
      && request.nextUrl.pathname !== '/favicon.ico'
      && request.nextUrl.pathname !== '/.well-known/security.txt') {
    return applyCsp(new NextResponse('Not found', { status: 404 }))
  }
  if (docsPath && request.nextUrl.pathname === '/') {
    const url = request.nextUrl.clone()
    url.pathname = docsPath
    const docsHeaders = new Headers(request.headers)
    docsHeaders.set('x-nonce', nonce)
    docsHeaders.set('Content-Security-Policy', csp)
    return applyCsp(NextResponse.rewrite(url, { request: { headers: docsHeaders } }))
  }
  const forwardedHeaders = new Headers(request.headers)
  forwardedHeaders.set('x-nonce', nonce)
  forwardedHeaders.set('Content-Security-Policy', csp)
  const baseDomain = process.env.NEXT_PUBLIC_WORKSPACE_BASE_DOMAIN?.toLowerCase() ?? 'yourdomain.com'
  const suffix = `.${baseDomain}`
  if (hostname.endsWith(suffix) && hostname !== baseDomain) forwardedHeaders.set('x-workspace-slug', hostname.slice(0, -suffix.length))
  let response = NextResponse.next({ request: { headers: forwardedHeaders } })
  // Lomi webhooks are server-to-server and carry no user session. Exempt
  // the exact route before any sign-in/session check; the route handler
  // authenticates deliveries with its HMAC signature instead.
  if (request.nextUrl.pathname === '/api/billing/lomi/webhook') {
    return applyCsp(response)
  }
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
      return applyCsp(withSessionCookies(NextResponse.json({ error: 'Sign in required.' }, { status: 401 })))
    }
    return applyCsp(withSessionCookies(NextResponse.redirect(new URL('/login', request.url))))
  }
  // Soft-deleted/inactive accounts (16 Dec 2026): existing sessions are
  // blocked everywhere except the login page, which signs them out and
  // shows the inactive message. New logins are also banned in Auth.
  if (user && isInactiveAccount(user.app_metadata) && request.nextUrl.pathname !== '/login') {
    if (request.nextUrl.pathname.startsWith('/api/')) {
      return applyCsp(withSessionCookies(NextResponse.json({ error: INACTIVE_ACCOUNT_MESSAGE, code: 'account_inactive' }, { status: 403 })))
    }
    return applyCsp(withSessionCookies(NextResponse.redirect(new URL('/login?inactive=1', request.url))))
  }
  const approvalStatus = user?.app_metadata?.approval_status ?? (user ? 'approved' : null)
  if (user && approvalStatus === 'pending' && pendingApprovalBlocked(request.nextUrl.pathname)) {
    if (request.nextUrl.pathname.startsWith('/api/')) return applyCsp(withSessionCookies(NextResponse.json({ error: 'Your account is pending approval.' }, { status: 403 })))
    return applyCsp(withSessionCookies(NextResponse.redirect(new URL('/pending-approval', request.url))))
  }
  if (user && request.nextUrl.pathname === '/login' && !isInactiveAccount(user.app_metadata)) {
    // Admin MFA gate (16 Dec 2026 bounce): /admin sends an aal1 admin to
    // /login?mfa=required&next=/admin for the code prompt, but the
    // signed-in login redirect below bounced that straight to '/' before
    // the prompt could render — Admin looked like it silently returned
    // to Overview. Let an unverified session reach the prompt; an
    // already-aal2 session goes to the safe next path instead.
    if (approvalStatus !== 'pending' && request.nextUrl.searchParams.get('mfa') === 'required') {
      let aal: unknown = null
      try {
        const { data } = await supabase.auth.getClaims()
        aal = (data?.claims as Record<string, unknown> | undefined)?.aal
      } catch { /* claims unreadable: show the prompt; /admin still gates */ }
      if (aal !== 'aal2') return applyCsp(response)
      return applyCsp(withSessionCookies(NextResponse.redirect(new URL(safeNextPath(request.nextUrl.searchParams.get('next')), request.url))))
    }
    return applyCsp(withSessionCookies(NextResponse.redirect(new URL(approvalStatus === 'pending' ? '/pending-approval' : '/', request.url))))
  }
  return applyCsp(response)
}

export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'] }
