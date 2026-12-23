/**
 * Content Security Policy (enforced from 16 Dec 2026).
 *
 * Previously report-only with 'unsafe-inline' + 'unsafe-eval' in
 * script-src (pen-test Medium). Now: per-request nonce generated in
 * proxy.ts, 'strict-dynamic', and no unsafe-* in script-src.
 *
 * How each third party keeps working:
 * - Next.js framework/page scripts: Next reads the nonce from the CSP
 *   request header set in proxy.ts and stamps it on its own scripts.
 * - Theme init inline script (app/layout.tsx): nonce from x-nonce.
 * - Turnstile (signup): script element is created by trusted app code,
 *   so 'strict-dynamic' trust propagates; frame/connect hosts below
 *   cover its iframe and verification calls. Host sources in script-src
 *   are a fallback for browsers without strict-dynamic support.
 * - Amplitude (marketing routes only): loaded via next/script by
 *   trusted code (strict-dynamic); connect host for its API.
 * - ElevenLabs voice support: connect hosts for its API + LiveKit RTC;
 *   worker-src blob: for its audio worklets.
 * - Supabase browser client: https + wss connect hosts.
 * - Vercel Analytics: same-origin script/beacon on Vercel ('self').
 *
 * style-src keeps 'unsafe-inline': React style attributes (19 uses)
 * and runtime-injected styles cannot carry nonces. Inline *scripts*
 * are the XSS-critical surface and are fully nonce-gated.
 *
 * Kill switch: set CSP_REPORT_ONLY=1 in the environment to flip the
 * enforcing header back to report-only without a code change.
 */

export function buildCsp(nonce: string, isDev: boolean): string {
  const directives: Record<string, string[]> = {
    'default-src': ["'self'"],
    'script-src': [
      "'self'",
      `'nonce-${nonce}'`,
      "'strict-dynamic'",
      // Fallback host allowlist (ignored where strict-dynamic is honoured)
      'https://challenges.cloudflare.com',
      'https://cdn.amplitude.com',
      // Next.js dev/HMR only; never in production.
      ...(isDev ? ["'unsafe-eval'"] : []),
    ],
    'style-src': ["'self'", `'nonce-${nonce}'`],
    'style-src-attr': ["'unsafe-inline'"],
    'img-src': ["'self'", 'data:', 'blob:', 'https://*.supabase.co'],
    'font-src': ["'self'", 'data:'],
    'connect-src': [
      "'self'",
      'https://*.supabase.co',
      'wss://*.supabase.co',
      'https://challenges.cloudflare.com',
      'https://api2.amplitude.com',
      'https://api.elevenlabs.io',
      'wss://api.elevenlabs.io',
      'https://livekit.rtc.elevenlabs.io',
      'wss://livekit.rtc.elevenlabs.io',
    ],
    'media-src': ["'self'", 'blob:', 'data:'],
    'frame-src': ["'self'", 'https://challenges.cloudflare.com', 'https://pay.lomi.africa', 'https://checkout.lomi.africa'],
    'worker-src': ["'self'", 'blob:'],
    'manifest-src': ["'self'"],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
    'frame-ancestors': ["'self'"],
    'report-uri': ['/api/csp-report'],
  }
  if (!isDev) directives['upgrade-insecure-requests'] = []
  return Object.entries(directives)
    .map(([name, values]) => (values.length ? `${name} ${values.join(' ')}` : name))
    .join('; ')
}

export function cspHeaderName(): string {
  return process.env.CSP_REPORT_ONLY === '1'
    ? 'Content-Security-Policy-Report-Only'
    : 'Content-Security-Policy'
}
