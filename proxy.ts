import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

const PUBLIC_PAGES = new Set(['/', '/login', '/signup', '/pending-approval', '/pricing', '/contact', '/privacy', '/directory', '/directory/join'])
const PUBLIC_PAGE_PREFIXES = ['/subscribe/']
const PUBLIC_API_PREFIXES = ['/api/contact', '/api/meetings', '/api/directory', '/api/support/', '/api/subscribe/', '/api/billing/webhook', '/api/cron/', '/api/email-events', '/api/twilio/voice']
const PUBLIC_FILE = /\.(?:png|jpe?g|svg|webp|ico|txt|xml)$/

function isPublicPath(pathname: string) {
  return PUBLIC_PAGES.has(pathname) || PUBLIC_FILE.test(pathname) || [...PUBLIC_PAGE_PREFIXES, ...PUBLIC_API_PREFIXES].some((prefix) => pathname.startsWith(prefix))
}

export async function proxy(request: NextRequest) {
  const forwardedHeaders = new Headers(request.headers)
  const hostname = request.headers.get('host')?.split(':')[0]?.toLowerCase() ?? ''
  const baseDomain = process.env.NEXT_PUBLIC_WORKSPACE_BASE_DOMAIN?.toLowerCase() ?? 'yourdomain.com'
  const suffix = `.${baseDomain}`
  if (hostname.endsWith(suffix) && hostname !== baseDomain) forwardedHeaders.set('x-workspace-slug', hostname.slice(0, -suffix.length))
  let response = NextResponse.next({ request: { headers: forwardedHeaders } })
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { cookies: { getAll: () => request.cookies.getAll(), setAll: (cookies) => { cookies.forEach(({ name, value }) => request.cookies.set(name, value)); response = NextResponse.next({ request: { headers: forwardedHeaders } }); cookies.forEach(({ name, value, options }) => response.cookies.set(name, value, options)) } } })
  let user = null
  try {
    const result = await supabase.auth.getUser()
    user = result.data.user
  } catch (error) {
    const code = typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : ''
    if (code === 'refresh_token_not_found' || code === 'invalid_refresh_token') {
      for (const cookie of request.cookies.getAll()) {
        if (cookie.name.includes('auth-token')) response.cookies.delete(cookie.name)
      }
    } else {
      console.error('[auth] Unable to validate session:', error)
    }
  }
  if (!user && !isPublicPath(request.nextUrl.pathname)) {
    // API callers need JSON, not the HTML login page: a redirect makes
    // fetch().json() throw a parse error instead of an auth message
    // (11 Dec 2026 live test). Copy any refreshed/cleared auth cookies.
    if (request.nextUrl.pathname.startsWith('/api/')) {
      const unauthorized = NextResponse.json({ error: 'Sign in required.' }, { status: 401 })
      for (const cookie of response.cookies.getAll()) unauthorized.cookies.set(cookie)
      return unauthorized
    }
    return NextResponse.redirect(new URL('/login', request.url))
  }
  const approvalStatus = user?.app_metadata?.approval_status ?? (user ? 'approved' : null)
  if (user && approvalStatus === 'pending' && !['/pending-approval', '/login'].includes(request.nextUrl.pathname) && !request.nextUrl.pathname.startsWith('/api/')) return NextResponse.redirect(new URL('/pending-approval', request.url))
  if (user && request.nextUrl.pathname === '/login') return NextResponse.redirect(new URL(approvalStatus === 'pending' ? '/pending-approval' : '/', request.url))
  return response
}

export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'] }
