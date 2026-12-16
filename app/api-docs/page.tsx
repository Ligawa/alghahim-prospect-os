import type { Metadata } from 'next'
import { DocsShell, Section } from '@/components/docs/docs-shell'

export const metadata: Metadata = {
  title: 'API Documentation | Prospect OS',
  description: 'Prospect OS partner API documentation: versioned access, API keys, scopes, rate limits, webhooks and pilot access.',
}

export default function ApiDocsPage() {
  return (
    <DocsShell eyebrow="API documentation" title="Prospect OS partner API" intro="A controlled, versioned API for partners who want to work with their own Prospect OS workspace data from their own systems. Access is granted per workspace during the pilot phase.">
      <Section id="status" title="Status and access">
        <p>The partner API is in a controlled pilot. Keys are issued manually to approved pilot partners; there is no public self-serve key yet. To request pilot access, email <a className="underline" href="mailto:info@alghahim.co.ke">info@alghahim.co.ke</a> with your workspace name and what you want to build.</p>
        <p>The API is a separate, versioned layer. Internal application routes are not part of the partner API and must not be integrated against.</p>
      </Section>
      <Section id="base" title="Base URL and versioning">
        <p>Base URL: <code className="rounded bg-stone-100 px-1 dark:bg-stone-800">https://prospect.alghahim.co.ke/api/v1/</code></p>
        <p>The <code className="rounded bg-stone-100 px-1 dark:bg-stone-800">/v1</code> contract is frozen once published. Breaking changes ship in a new version, with at least six months&apos; deprecation notice for the old version.</p>
      </Section>
      <Section id="auth" title="Authentication">
        <p>Each workspace receives its own API key, shown once at issue and stored hashed. Send it as a bearer token:</p>
        <pre className="overflow-x-auto rounded-xl bg-stone-900 p-4 text-sm text-stone-100">{`Authorization: Bearer pk_live_…`}</pre>
        <p>Keys can be rotated and revoked. Never embed a key in browser or mobile-app code — call the API from your server.</p>
      </Section>
      <Section id="scopes" title="Scopes">
        <p>Keys are least-privilege. Planned v1 scopes: <code className="rounded bg-stone-100 px-1 dark:bg-stone-800">prospects:read</code>, <code className="rounded bg-stone-100 px-1 dark:bg-stone-800">prospects:write</code>, <code className="rounded bg-stone-100 px-1 dark:bg-stone-800">lists:read</code>, <code className="rounded bg-stone-100 px-1 dark:bg-stone-800">lists:write</code>, <code className="rounded bg-stone-100 px-1 dark:bg-stone-800">campaigns:read</code> and <code className="rounded bg-stone-100 px-1 dark:bg-stone-800">webhooks:manage</code>.</p>
        <p>There are no admin, billing, bulk dataset-export or contact-reveal scopes in v1. The API works with your workspace&apos;s own prospects and lists.</p>
      </Section>
      <Section id="limits" title="Rate limits">
        <p>Limits apply per key and per workspace (pilot default: 60 requests per minute, with a daily quota by plan). When limited, the API returns <code className="rounded bg-stone-100 px-1 dark:bg-stone-800">429</code> with a <code className="rounded bg-stone-100 px-1 dark:bg-stone-800">Retry-After</code> header. Usage is metered per workspace.</p>
      </Section>
      <Section id="webhooks" title="Webhooks">
        <p>Planned signed webhook events include <code className="rounded bg-stone-100 px-1 dark:bg-stone-800">prospect.created</code>, <code className="rounded bg-stone-100 px-1 dark:bg-stone-800">lead.replied</code> and <code className="rounded bg-stone-100 px-1 dark:bg-stone-800">subscription.changed</code>, delivered with HMAC signatures, retries with backoff, and a delivery log.</p>
      </Section>
      <Section id="roadmap" title="Roadmap">
        <p>Phase 1: read-only prospects and lists for pilot partners with strict quotas. Phase 2: write scopes, webhooks and self-serve keys in Settings. Phase 3: partner directory, OAuth for partner apps and a paid API tier.</p>
        <p>Product documentation lives at <a className="underline" href="https://docs.prospect.alghahim.co.ke">docs.prospect.alghahim.co.ke</a>.</p>
      </Section>
    </DocsShell>
  )
}
