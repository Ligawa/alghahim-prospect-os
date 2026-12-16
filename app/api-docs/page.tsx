import type { Metadata } from 'next'
import { Callout, CodeBlock, DocTable, DocsShell, Method, Section, Steps } from '@/components/docs/docs-shell'

export const metadata: Metadata = {
  title: 'API reference | Prospect OS',
  description: 'Prospect OS partner API reference: getting access, authentication, endpoints, errors, rate limits and webhooks.',
}

const NAV = [
  { id: 'overview', label: 'Overview', group: 'Getting started' },
  { id: 'access', label: 'Get API access', group: 'Getting started' },
  { id: 'authentication', label: 'Authentication', group: 'Getting started' },
  { id: 'first-request', label: 'Your first request', group: 'Getting started' },
  { id: 'endpoints', label: 'Endpoints', group: 'Reference' },
  { id: 'prospects', label: 'Prospects', group: 'Reference' },
  { id: 'lists', label: 'Lists', group: 'Reference' },
  { id: 'errors', label: 'Errors', group: 'Reference' },
  { id: 'rate-limits', label: 'Rate limits', group: 'Reference' },
  { id: 'webhooks', label: 'Webhooks', group: 'Reference' },
  { id: 'versioning', label: 'Versioning & changes', group: 'Reference' },
  { id: 'support', label: 'Support', group: 'Help' },
]

export default function ApiDocsPage() {
  return (
    <DocsShell current="api" eyebrow="API reference" title="Prospect OS partner API" nav={NAV}
      intro="Connect your own system to your Prospect OS workspace — read your saved prospects and lists, and (in later phases) keep them in sync. This page explains how, in plain steps.">
      <Section id="overview" title="Overview">
        <p>The partner API is a <strong>separate, versioned layer</strong> for approved partners. It works with <em>your workspace’s own data</em> — your saved prospects and lists.</p>
        <Callout title="Please note">
          <p>The API is in a controlled pilot: access is granted per workspace, and keys are issued manually. Internal application routes are not part of the partner API — please don’t integrate against them, as they can change without notice.</p>
        </Callout>
        <DocTable head={['Item', 'Value']} rows={[
          ['Base URL', <code key="b">https://prospect.alghahim.co.ke/api/v1</code>],
          ['Format', 'JSON over HTTPS'],
          ['Auth', 'Bearer API key, per workspace'],
          ['Version', 'v1 (frozen contract once launched)'],
        ]} />
      </Section>

      <Section id="access" title="Get API access">
        <Steps items={[
          <>Email <a href="mailto:info@alghahim.co.ke">info@alghahim.co.ke</a> with your workspace name and what you want to build.</>,
          <>We agree the scope (what your key may read or write) and your rate limits.</>,
          <>We issue your key once — store it in your secret manager, never in code or chat.</>,
          <>Test against your own workspace, then go live.</>,
        ]} />
      </Section>

      <Section id="authentication" title="Authentication">
        <p>Send your key in the <code>Authorization</code> header of every request:</p>
        <CodeBlock label="Header" code={'Authorization: Bearer YOUR_API_KEY'} />
        <DocTable head={['Scope', 'Allows']} rows={[
          [<code key="1">prospects:read</code>, 'Read saved prospects in your workspace'],
          [<code key="2">prospects:write</code>, 'Create/update prospects (later phase)'],
          [<span key="3"><code>lists:read</code> / <code>lists:write</code></span>, 'Read and manage prospect lists'],
          [<code key="5">webhooks:manage</code>, 'Register webhook endpoints (later phase)'],
        ]} />
        <p>Keys are scoped to one workspace and can be rotated or revoked on request. There are no admin, billing or bulk dataset-export scopes.</p>
      </Section>

      <Section id="first-request" title="Your first request">
        <p>List the prospects saved in your workspace:</p>
        <CodeBlock label="cURL" code={`curl https://prospect.alghahim.co.ke/api/v1/prospects \\
  -H "Authorization: Bearer YOUR_API_KEY"`} />
        <CodeBlock label="Response (200)" code={`{
  "data": [
    {
      "id": "pro_123",
      "business_name": "Example Hotel",
      "stage": "contacted",
      "created_at": "2026-12-16T09:00:00Z"
    }
  ],
  "next_cursor": null
}`} />
        <p>List endpoints use cursor pagination: pass <code>?cursor=…</code> from <code>next_cursor</code> to fetch the next page, and <code>?limit=</code> to set page size.</p>
      </Section>

      <Section id="endpoints" title="Endpoints">
        <p>Planned v1 surface for pilot partners. Endpoints are enabled per workspace as phases roll out — your welcome email confirms exactly what your key can call.</p>
        <DocTable head={['Method', 'Path', 'What it does', 'Scope']} rows={[
          [<Method key="m1" verb="GET" />, <code key="p1">/prospects</code>, 'List saved prospects (paginated)', <code key="s1">prospects:read</code>],
          [<Method key="m2" verb="GET" />, <code key="p2">/prospects/{'{id}'}</code>, 'Get one prospect', <code key="s2">prospects:read</code>],
          [<Method key="m3" verb="POST" />, <code key="p3">/prospects</code>, 'Create a prospect (later phase)', <code key="s3">prospects:write</code>],
          [<Method key="m4" verb="PATCH" />, <code key="p4">/prospects/{'{id}'}</code>, 'Update stage/notes (later phase)', <code key="s4">prospects:write</code>],
          [<Method key="m5" verb="GET" />, <code key="p5">/lists</code>, 'List prospect lists', <code key="s5">lists:read</code>],
          [<Method key="m6" verb="GET" />, <code key="p6">/lists/{'{id}'}/prospects</code>, 'Prospects in a list', <code key="s6">lists:read</code>],
        ]} />
      </Section>

      <Section id="prospects" title="Prospects">
        <DocTable head={['Field', 'Type', 'Notes']} rows={[
          [<code key="1">id</code>, 'string', 'Stable prospect ID in your workspace'],
          [<code key="2">business_name</code>, 'string', 'Business display name'],
          [<code key="3">stage</code>, 'string', 'new · contacted · in_conversation · meeting · won · lost'],
          [<code key="4">owner</code>, 'string | null', 'Teammate responsible, if assigned'],
          [<code key="5">notes</code>, 'string | null', 'Your team’s notes'],
          [<span key="6"><code>created_at</code> / <code>updated_at</code></span>, 'timestamp', 'ISO 8601, UTC'],
        ]} />
      </Section>

      <Section id="lists" title="Lists">
        <p>Lists group prospects for a campaign or territory. Read your lists, then fetch the prospects inside each list with the endpoints above. List membership reflects what your team saved in the app.</p>
      </Section>

      <Section id="errors" title="Errors">
        <p>Errors return JSON with a stable <code>code</code> you can branch on, plus a human-readable <code>message</code>:</p>
        <CodeBlock label="Response (401)" code={`{
  "error": {
    "code": "unauthorized",
    "message": "Missing or invalid API key."
  }
}`} />
        <DocTable head={['Status', 'Meaning', 'What to do']} rows={[
          ['400', 'Bad request', 'Check parameters against this reference.'],
          ['401', 'Missing/invalid key', 'Check the Authorization header; ask us to rotate if leaked.'],
          ['403', 'Scope not granted', 'Your key can’t do this — email us to extend scope.'],
          ['404', 'Not found', 'The ID doesn’t exist in your workspace.'],
          ['429', 'Rate limited', 'Wait for Retry-After, then retry with backoff.'],
          ['5xx', 'Our error', 'Retry with backoff; contact support if it persists.'],
        ]} />
      </Section>

      <Section id="rate-limits" title="Rate limits">
        <p>Limits apply per key and per workspace (pilot default: <strong>60 requests/minute</strong>, with a daily quota by plan). When you hit a limit we return <code>429</code> with a <code>Retry-After</code> header — please honour it and back off exponentially.</p>
      </Section>

      <Section id="webhooks" title="Webhooks">
        <p>Coming in a later phase: signed (HMAC) event notifications so your system hears about changes without polling.</p>
        <DocTable head={['Event', 'When']} rows={[
          [<code key="1">prospect.created</code>, 'A prospect is saved in your workspace'],
          [<code key="2">prospect.stage_changed</code>, 'A prospect moves pipeline stage'],
          [<code key="3">subscription.changed</code>, 'Your workspace plan changes'],
        ]} />
        <p>Deliveries retry with backoff and are logged; verify the signature header before trusting a payload.</p>
      </Section>

      <Section id="versioning" title="Versioning & changes">
        <p><code>/api/v1</code> is a frozen contract once launched: we add fields, we don’t remove or rename them. Breaking changes ship as a new version with at least 6 months’ deprecation notice to pilot partners.</p>
      </Section>

      <Section id="support" title="Support">
        <p>Questions, access requests or a leaked key: email <a href="mailto:info@alghahim.co.ke">info@alghahim.co.ke</a> or call <a href="tel:+254716319763">+254 716 319 763</a>. New to Prospect OS itself? Start with the <a href="https://docs.prospect.alghahim.co.ke">friendly guides</a>.</p>
      </Section>
    </DocsShell>
  )
}
