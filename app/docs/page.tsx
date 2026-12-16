import type { Metadata } from 'next'
import { DocsShell, Section } from '@/components/docs/docs-shell'

export const metadata: Metadata = {
  title: 'Documentation | Prospect OS',
  description: 'Prospect OS documentation: getting started, workspaces, finding leads, pipeline, integrations, pricing, pilot and security.',
}

export default function DocsPage() {
  return (
    <DocsShell eyebrow="Documentation" title="Prospect OS documentation" intro="Prospect OS helps African businesses discover prospective business customers, organise them in a sales pipeline, and follow up consistently — from one workspace.">
      <Section id="getting-started" title="Getting started">
        <p>Create an account at <a className="underline" href="https://prospect.alghahim.co.ke/signup">prospect.alghahim.co.ke/signup</a>, confirm your email, and set up your workspace. Your workspace holds your team, your saved prospects, your pipeline and your billing.</p>
        <p>Invite teammates from workspace settings. Each person signs in with their own account; we recommend enabling two-factor authentication in Settings → Account.</p>
      </Section>
      <Section id="leads" title="Finding leads">
        <p>Search several businesses across Africa in a searchable database by country, town, category and keyword. Results show business names and locations; contact details are revealed inside your workspace according to your plan.</p>
        <p>Save promising businesses to your pipeline, add notes and tasks, and assign follow-ups to teammates so nothing falls through.</p>
      </Section>
      <Section id="pipeline" title="Pipeline and follow-ups">
        <p>Move prospects through stages from new lead to won or lost. Sequences are manual by design: Prospect OS drafts communications, and a person reviews and sends them — nothing is sent automatically without your action.</p>
      </Section>
      <Section id="integrations" title="Integrations">
        <p>Connect LinkedIn and Slack per user from Settings to support outreach and team alerts. Each user connects their own account; Prospect OS never connects accounts on a user&apos;s behalf.</p>
        <p>Building on Prospect OS? See the <a className="underline" href="https://api-docs.prospect.alghahim.co.ke">API documentation</a> for the partner API.</p>
      </Section>
      <Section id="pricing" title="Pricing and pilot">
        <p>Pricing is per seat: Starter KES 1,499, Growth KES 2,999 and Professional KES 5,999 per seat per month. Founding pricing is 20% off (KES 1,199 / 2,399 / 4,799) for the first three months, with a 12-month price lock for the first ten founding workspaces.</p>
        <p>Every plan starts with a free four-week pilot. Billing is prepaid per 30-day cycle via M-Pesa; there is no automatic recurring charge — you approve each payment.</p>
      </Section>
      <Section id="security" title="Security and privacy">
        <p>Accounts are protected with email confirmation, bot verification on sign-up and login, and optional authenticator-app two-factor authentication. Workspace data is isolated per workspace.</p>
        <p>Read our <a className="underline" href="https://prospect.alghahim.co.ke/privacy">Privacy Policy</a> and <a className="underline" href="https://prospect.alghahim.co.ke/terms">Terms</a>, including how to request correction or removal from the business dataset and how to opt out of outreach.</p>
      </Section>
      <Section id="support" title="Support">
        <p>Live chat is available Monday–Friday, 08:00–17:00 EAT inside Prospect OS. You can also email <a className="underline" href="mailto:info@alghahim.co.ke">info@alghahim.co.ke</a> or call +254 716 319 763.</p>
      </Section>
    </DocsShell>
  )
}
