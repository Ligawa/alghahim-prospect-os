import createNextIntlPlugin from 'next-intl/plugin'
const withNextIntl = createNextIntlPlugin('./i18n/request.ts')

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  typescript: { ignoreBuildErrors: true },
  async rewrites() {
    // Documentation subdomains (Wilson, 16 Dec 2026): docs.* serves the
    // product documentation, api-docs.* / api.* serve the partner API
    // documentation. Domains are added in Vercel + Cloudflare DNS.
    return [
      { source: '/', has: [{ type: 'host', value: 'docs.prospect.alghahim.co.ke' }], destination: '/docs' },
      { source: '/', has: [{ type: 'host', value: 'api-docs.prospect.alghahim.co.ke' }], destination: '/api-docs' },
      { source: '/', has: [{ type: 'host', value: 'api.prospect.alghahim.co.ke' }], destination: '/api-docs' },
    ]
  },
  async headers() {
    return [{ source: '/(.*)', headers: [
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
      { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
      { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
      { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
      { key: 'Permissions-Policy', value: 'camera=(), microphone=(self), geolocation=()' },
      // Security PR-E: CSP in report-only mode first — enforcing blind
      // would break Next inline scripts / Supabase / widget embeds.
      // Violations post to /api/csp-report; enforce after a clean week.
      // challenges.cloudflare.com = Turnstile signup widget (script,
      // iframe and its verification calls), added with the widget so
      // enforcing later does not break signup. Amplitude hosts are the
      // marketing-only analytics from the pen-test remediation (#87).
      { key: 'Content-Security-Policy-Report-Only', value: "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' https://cdn.amplitude.com https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self' https://api2.amplitude.com https://*.supabase.co wss://*.supabase.co https://challenges.cloudflare.com; media-src 'self' blob:; frame-src 'self' https://challenges.cloudflare.com; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'; report-uri /api/csp-report" },
    ] }]
  },
  images: {
    unoptimized: true,
  },
}

export default withNextIntl(nextConfig)
