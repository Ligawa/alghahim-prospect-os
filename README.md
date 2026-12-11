# alghahim-prospect-os

This is a [Next.js](https://nextjs.org) project bootstrapped with [v0](https://v0.app).

## Built with v0

This repository is linked to a [v0](https://v0.app) project. You can continue developing by visiting the link below -- start new chats to make changes, and v0 will push commits directly to this repo. Every merge to `main` will automatically deploy.

[Continue working on v0 →](https://v0.app/chat/projects/prj_tPf5tWCRbSrsKBdRiC4OtO6c8tBj)

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

## Production Deployment

This application is deployed as a Next.js 16 App Router application on Vercel. The repository is connected to the Vercel project, so merges to `main` deploy automatically.

### 1. Create the project

1. Import `Ligawa/alghahim-prospect-os` into Vercel.
2. Select the repository's `main` branch as the production branch.
3. Keep the framework preset as **Next.js** and the root directory as the repository root.
4. Use **pnpm** for the install and build environment. Vercel should run `pnpm install --frozen-lockfile` and `pnpm build`.

### 2. Configure environment variables

Add these in Vercel Project Settings → Variables for **Production** and **Preview** as appropriate. Never commit their values.

#### Required application and database variables

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` or `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` (server-only; never expose it with `NEXT_PUBLIC_`)
- `SUPABASE_SECRET_KEY` (server-only if used by the deployment)
- `NEXT_PUBLIC_DEV_SUPABASE_REDIRECT_URL` for the preview/auth redirect configuration
- `NEXT_PUBLIC_SITE_URL` set to the production HTTPS origin, for example `https://app.example.com`

#### Billing and communications

- `PAYSTACK_SECRET_KEY` (legacy provider; kept while PayHero billing is off)
- `PAYSTACK_WEBHOOK_URL`
- PayHero M-Pesa billing (feature switch OFF by default; see below):
  - `PAYHERO_BILLING_ENABLED` — set to `true` only when Wilson switches M-Pesa billing on
  - `PAYHERO_API_USERNAME` and `PAYHERO_API_PASSWORD` — from PayHero API Keys (or `PAYHERO_API_TOKEN`, the copied Basic-auth token, instead of the pair)
  - `PAYHERO_CHANNEL_ID` — registered payment channel ID from PayHero → Payment Channels
  - `PAYHERO_CALLBACK_URL` (optional; defaults to `<origin>/api/billing/payhero/callback`)
  - `PAYHERO_CALLBACK_SECRET` (optional shared secret appended to the callback URL; PayHero documents no callback signature, so payments are always verified through the status API)
  - `PAYHERO_API_BASE_URL` (optional; defaults to `https://backend.payhero.co.ke`)
  - `PAYHERO_TEST_MODE` — mock mode for local/preview only; refused in production
  - `PAYHERO_LOW_FLOAT_THRESHOLD_KES` (optional; admin low-float warning threshold, default 500)
  - `BILLING_EMAIL_FROM` (optional receipt/reminder sender; uses `RESEND_API_KEY`)
  - `CRON_SECRET` — bearer token for the daily `/api/cron/billing` reconciliation + renewal reminders job
- `BIRD_ACCESS_KEY`
- `BIRD_CHANNEL_ID`
- `BIRD_WORKSPACE_ID`
- `SALES_SMTP_HOST`
- `SALES_SMTP_PORT`
- `SALES_SMTP_USER`
- `SALES_SMTP_PASSWORD`

#### AI, maps and voice

- `GOOGLE_GENERATIVE_AI_API_KEY`
- `GOOGLE_MAPS_API_KEY`
- `ELEVENLABS_API_KEY`
- `HUNTER_API_KEY` (optional; enables user-triggered decision-maker contact search)

#### Social and storage integrations

- `LINKEDIN_CLIENT_ID`
- `LINKEDIN_CLIENT_SECRET`
- `META_APP_ID`
- `META_APP_SECRET`
- `GOOGLE_OAUTH_CLIENT_ID`
- `GOOGLE_OAUTH_CLIENT_SECRET`
- `MICROSOFT_OAUTH_CLIENT_ID`
- `MICROSOFT_OAUTH_CLIENT_SECRET`
- `RESEND_API_KEY` (if Resend email features are enabled)
- `BLOB_READ_WRITE_TOKEN` (if Vercel Blob features are enabled)

After adding or changing variables, redeploy. Server-side variables are read at runtime; do not put secret values in client components or browser code.
Google and Microsoft OAuth require `SUPABASE_SECRET_KEY` or `SUPABASE_JWT_SECRET` for signed OAuth state and encrypted token storage. Register `/api/email-calendar/callback/google` and `/api/email-calendar/callback/microsoft` on the application origin as provider redirect URIs.

### 3. Prepare Supabase

1. Use the production Supabase project, not the development project.
2. Apply the schema for workspaces, memberships, leads, campaigns, contact preferences, billing, audit logs and marketing connections, then apply `supabase/migrations/202612090003_crm_calendar_and_documents.sql`, `supabase/migrations/202612090004_optional_crm_foundation.sql`, and `supabase/migrations/202612100001_crm_automations.sql` in order. The CRM migrations add support-ticket records, workspace CRM entities, and ticket follow-up automations.
3. Confirm RLS is enabled on every exposed user-data table and test policies with two different workspace users.
4. Create the initial super-admin role using a controlled server-side/database process.
5. Configure Supabase Auth site URL and redirect allow-list with the production origin and the exact preview origin used by Vercel.
6. Confirm database backups and a restore procedure before onboarding customers.

### 4. Configure third-party callbacks

Use the deployed HTTPS origin when registering callbacks:

- Social OAuth: use the exact redirect URL displayed in **Admin → System settings → Shared social accounts** for LinkedIn and Facebook/Meta.
- Paystack: configure the production webhook URL represented by the billing webhook route and verify Paystack's signature checks.
- Bird: configure the production inbound webhook route if SMS replies/STOP handling are enabled.
- ElevenLabs: configure the production voice session origin if required by the voice integration.

Do not use a temporary preview URL as the only callback URL. Register the production URL and keep preview callbacks separate.

### 5. Verify before launch

Run the following checks in CI or locally before promoting a release:

```bash
pnpm install --frozen-lockfile
pnpm test
pnpm lint
pnpm build
```

Then perform a production smoke test:

- Sign up/sign in and confirm the auth redirect.
- Create two workspaces and verify that each user sees only permitted data.
- Create a prospect and run enrichment.
- Send a test email and SMS only to an approved test contact.
- Open the unsubscribe link and confirm future email is suppressed.
- Send `STOP` through the SMS provider and confirm future SMS is suppressed.
- Start a meeting booking call and confirm details are requested one at a time.
- Complete a Paystack test checkout and verify the signed webhook changes the plan.
- PayHero: apply `supabase/migrations/202612110004_payhero_billing.sql` only with Wilson's separate approval, set the `PAYHERO_*` variables, schedule `GET /api/cron/billing` daily with the `CRON_SECRET` bearer token, make a small live M-Pesa test payment to Wilson's own number, and only then set `PAYHERO_BILLING_ENABLED=true`. PayHero has no auto-recurring charge: each month the customer approves a fresh STK prompt (reminders at T-5/T-2/T-0, 7-day grace, then read-only; data is never deleted).
- Connect LinkedIn/Meta from the admin settings page.
- Connect personal Google/Microsoft accounts from Email integration or Calendar. OAuth currently establishes and securely stores account connections; provider mail/calendar synchronization is not yet enabled.
- Confirm audit events, error monitoring, backups and support contact details.

### 6. Launch safely

Start with 3–5 manually approved, paying pilot workspaces. Set conservative email/SMS limits, require customers to use authenticated sending domains, provide outreach-compliance guidance, and monitor delivery, bounces, complaints, opt-outs, meetings and support requests daily. Do not enable unrestricted public signup until tenant isolation, RLS, unsubscribe/STOP handling and deliverability have been verified in production.

### Operational security checklist

- Use HTTPS everywhere and keep `X-Frame-Options`, HSTS, `nosniff` and the existing Permissions Policy enabled.
- Rotate Supabase, Paystack, social, SMTP, Bird and voice secrets on a documented schedule.
- Keep service-role and provider secrets server-only.
- Set up error monitoring, uptime alerts, database backup alerts and webhook failure alerts.
- Maintain Terms of Service, Privacy Policy and an acceptable-use policy for cold outreach.
- Keep consent source, consent timestamp, suppression status and opt-out history auditable.
- Review provider platform policies before enabling LinkedIn, Meta, email or SMS automation for customers.

## Learn More

To learn more, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.
- [v0 Documentation](https://v0.app/docs) - learn about v0 and how to use it.
