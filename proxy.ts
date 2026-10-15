import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

const PUBLIC_PAGES = new Set(['/', '/login', '/pricing', '/contact', '/directory', '/directory/join'])
const PUBLIC_PAGE_PREFIXES = ['/subscribe/']
const PUBLIC_API_PREFIXES = ['/api/contact', '/api/meetings', '/api/directory', '/api/support/', '/api/subscribe/', '/api/billing/webhook', '/api/cron/', '/api/email-events']
const PUBLIC_FILE = /\.(?:png|jpe?g|svg|webp|ico|txt|xml)$/

function isPublicPath(pathname: string) {
  return PUBLIC_PAGES.has(pathname) || PUBLIC_FILE.test(pathname) || [...PUBLIC_PAGE_PREFIXES, ...PUBLIC_API_PREFIXES].some((prefix) => pathname.startsWith(prefix))
}

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request })
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { cookies: { getAll: () => request.cookies.getAll(), setAll: (cookies) => cookies.forEach(({ name, value, options }) => { request.cookies.set(name, value); response = NextResponse.next({ request }); response.cookies.set(name, value, options) }) } })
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
  if (!user && !isPublicPath(request.nextUrl.pathname)) return NextResponse.redirect(new URL('/login', request.url))
  if (user && request.nextUrl.pathname === '/login') return NextResponse.redirect(new URL('/', request.url))
  return response
}

export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'] }
