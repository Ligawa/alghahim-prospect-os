/** Public route matching (Security PR-E): exact or slash-boundary only.
 *  Prefix matching without a boundary let /api/contactXYZ inherit the
 *  public status of /api/contact. Dynamic public routes keep an explicit
 *  trailing-slash prefix. */
export const PUBLIC_PAGES = new Set(['/', '/login', '/signup', '/pending-approval', '/forgot-password', '/pricing', '/contact', '/privacy', '/terms', '/docs', '/api-docs', '/directory/join', '/live-chat-widget.js', '/ticket-widget.js'])
export const PUBLIC_PAGE_PREFIXES = ['/subscribe/', '/book/', '/f/', '/sounds/']
export const PUBLIC_API_PREFIXES = ['/api/book/', '/api/forms/', '/api/live-chat/public/', '/api/support/', '/api/subscribe/', '/api/cron/']
export const PUBLIC_API_PATHS = new Set([
  '/api/signup', '/api/login/verify-turnstile', '/api/webhooks/resend', '/api/health', '/api/csp-report',
  '/api/contact', '/api/meetings', '/api/directory', '/api/live-chat/public',
  '/api/billing/webhook', '/api/billing/payhero/callback', '/api/billing/lomi/webhook', '/api/twilio/voice',
])
const PUBLIC_FILE = /\.(?:png|jpe?g|svg|webp|ico|txt|xml|mp3|b64)$/
export function isPublicPath(pathname: string) {
  return PUBLIC_PAGES.has(pathname) || PUBLIC_API_PATHS.has(pathname) || PUBLIC_FILE.test(pathname)
    || [...PUBLIC_PAGE_PREFIXES, ...PUBLIC_API_PREFIXES].some((prefix) => pathname.startsWith(prefix))
}
/** Pending-approval users may see only the pending/login pages; APIs are
 *  blocked too (previously every /api/* call was exempt). */
export function pendingApprovalBlocked(pathname: string) {
  return !['/pending-approval', '/login'].includes(pathname)
}
