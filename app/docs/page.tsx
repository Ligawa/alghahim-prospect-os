import type { Metadata } from 'next'
import { Callout, DocTable, DocsShell, Section, Steps } from '@/components/docs/docs-shell'

export const metadata: Metadata = {
  title: 'Help & guides | Prospect OS',
  description: 'Friendly Prospect OS guides: create your account, find customers, save prospects, follow up, invite your team, pricing and the free pilot.',
}

const NAV = [
  { id: 'welcome', label: 'Welcome — start here', group: 'Start here' },
  { id: 'create-account', label: '1. Create your account', group: 'Start here' },
  { id: 'workspace', label: '2. Set up your workspace', group: 'Start here' },
  { id: 'find-customers', label: '3. Find customers', group: 'Using Prospect OS' },
  { id: 'save-prospects', label: '4. Save prospects', group: 'Using Prospect OS' },
  { id: 'pipeline', label: '5. Work your pipeline', group: 'Using Prospect OS' },
  { id: 'follow-up', label: '6. Follow up on time', group: 'Using Prospect OS' },
  { id: 'team', label: 'Invite your team', group: 'Your account' },
  { id: 'integrations', label: 'Connect LinkedIn & Slack', group: 'Your account' },
  { id: 'pricing', label: 'Pricing & free pilot', group: 'Your account' },
  { id: 'security', label: 'Keeping your account safe', group: 'Your account' },
  { id: 'faq', label: 'Common questions', group: 'Help' },
  { id: 'support', label: 'Talk to us', group: 'Help' },
]

export default function DocsPage() {
  return (
    <DocsShell current="docs" eyebrow="Guides" title="Prospect OS help & guides" nav={NAV}
      intro="Welcome! These short guides walk you through Prospect OS step by step — finding businesses that could buy from you, saving them, and following up until they reply. No technical knowledge needed.">
      <Section id="welcome" title="Welcome — start here">
        <p>Prospect OS helps your business find new customers. In plain terms, you can:</p>
        <Steps items={[
          <><strong>Search</strong> for businesses across Africa that match who you sell to.</>,
          <><strong>Save</strong> the promising ones as prospects in your own workspace.</>,
          <><strong>Follow up</strong> with calls, emails and reminders, so nobody falls through the cracks.</>,
        ]} />
        <Callout title="New here?">
          <p>Start with the free 4-week pilot — no card needed. Follow the steps below in order; each one takes a few minutes.</p>
        </Callout>
      </Section>

      <Section id="create-account" title="1. Create your account">
        <Steps items={[
          <>Go to <a href="https://prospect.alghahim.co.ke/signup">prospect.alghahim.co.ke/signup</a>.</>,
          <>Enter your name, work email and a password, then complete the quick “I’m human” check.</>,
          <>Open the confirmation email we send you and click the link. Check spam/junk if it takes more than a few minutes.</>,
          <>Sign in — you’ll land in your new workspace.</>,
        ]} />
        <Callout title="Tip">
          <p>Use an email you check every day. Password resets, pilot updates and billing receipts all go there.</p>
        </Callout>
      </Section>

      <Section id="workspace" title="2. Set up your workspace">
        <p>Your <strong>workspace</strong> is your company’s home in Prospect OS. It holds your team, your saved prospects, your pipeline and your billing — separate from every other company.</p>
        <Steps items={[
          <>Give the workspace your business name when asked.</>,
          <>Pick the plan that fits your team size (you can start on the free pilot and decide later).</>,
          <>Tell us what you sell and who you sell to — this helps your first searches.</>,
        ]} />
      </Section>

      <Section id="find-customers" title="3. Find customers">
        <p>Use <strong>Find leads</strong> to search several businesses across Africa in one searchable database. You don’t need exact names — search the way you’d describe your ideal customer.</p>
        <Steps items={[
          <>Choose a <strong>country or town</strong> (for example, Nairobi, Kenya).</>,
          <>Choose an <strong>industry</strong> (for example, hotels, schools, clinics, wholesalers).</>,
          <>Add keywords if you like, then press <strong>Search</strong>.</>,
          <>Open a result to see what we know about the business before you save it.</>,
        ]} />
        <DocTable head={['If you want…', 'Try this']} rows={[
          ['Customers near you', 'Filter by your town first, then widen to the county or country.'],
          ['A specific type of business', 'Use the industry filter plus a keyword, e.g. “pharmacy”.'],
          ['Fewer, better matches', 'Add more filters instead of scrolling long lists.'],
        ]} />
      </Section>

      <Section id="save-prospects" title="4. Save prospects">
        <p>Found a business worth contacting? Save it as a <strong>prospect</strong>. Saved prospects live in your workspace, so your whole team sees the same list and nobody contacts the same business twice by accident.</p>
        <Steps items={[
          <>Click <strong>Save</strong> on the business.</>,
          <>Add a short note: why they’re a good fit, who to ask for, anything you already know.</>,
          <>Assign an owner if a teammate should handle them.</>,
        ]} />
      </Section>

      <Section id="pipeline" title="5. Work your pipeline">
        <p>Your <strong>pipeline</strong> shows where each prospect stands, from first contact to won customer. Move a prospect along as things progress:</p>
        <DocTable head={['Stage', 'What it means']} rows={[
          ['New', 'Saved, not contacted yet.'],
          ['Contacted', 'You’ve called, emailed or messaged them.'],
          ['In conversation', 'They replied — you’re talking.'],
          ['Meeting / demo', 'A call or demo is booked.'],
          ['Won / Lost', 'They became a customer, or not this time. Note why — it helps next time.'],
        ]} />
        <p>A quick daily look at the pipeline answers one question: <em>who needs my attention today?</em></p>
      </Section>

      <Section id="follow-up" title="6. Follow up on time">
        <p>Most sales are lost by forgetting, not by price. After every contact:</p>
        <Steps items={[
          <>Log what happened in one or two lines.</>,
          <>Set the next step and its date (“Call again Thursday”, “Send proposal Friday”).</>,
          <>Check your reminders each morning and clear them before new searches.</>,
        ]} />
        <Callout title="Keep it honest and helpful">
          <p>Introduce yourself and your business clearly, say why you’re contacting them, and respect a “no” or an unsubscribe straight away.</p>
        </Callout>
      </Section>

      <Section id="team" title="Invite your team">
        <Steps items={[
          <>Open <strong>Settings</strong> in your workspace and choose the team/members area.</>,
          <>Invite each teammate by email. They create their own login — never share passwords.</>,
          <>Give each person the role they need; keep admin rights to people who manage billing and members.</>,
        ]} />
        <p>Pricing is per seat, so only invite people who will actually use Prospect OS.</p>
      </Section>

      <Section id="integrations" title="Connect LinkedIn & Slack">
        <p>You can connect your own LinkedIn and Slack accounts from Settings to make outreach and team updates easier. Each person connects their own account — we never ask for your LinkedIn or Slack password.</p>
        <p>Changed your mind? Disconnect any time from the same Settings page.</p>
      </Section>

      <Section id="pricing" title="Pricing & free pilot">
        <p>Every plan starts with a <strong>free 4-week pilot</strong>, so you can judge Prospect OS on real prospects before paying.</p>
        <DocTable head={['Plan', 'Price (per seat / month)', 'Founding price*']} rows={[
          ['Starter', 'KES 1,499', 'KES 1,199'],
          ['Growth', 'KES 2,999', 'KES 2,399'],
          ['Professional', 'KES 5,999', 'KES 4,799'],
        ]} />
        <p>*Founding offer: 20% off for your first 3 months, with the price locked for 12 months for the first 10 businesses. Full details are on the <a href="https://prospect.alghahim.co.ke/pricing">pricing page</a>.</p>
        <p>When you’re ready to pay, billing is by M-Pesa through PayHero. You’ll be prompted each cycle — there’s no surprise auto-charge — with a 2-day grace period before anything is suspended.</p>
      </Section>

      <Section id="security" title="Keeping your account safe">
        <Steps items={[
          <>Use a strong, unique password for Prospect OS.</>,
          <>Turn on <strong>two-factor authentication</strong>: Settings → Account → Two-factor authentication → Set up authenticator app. Keep the backup codes somewhere safe.</>,
          <>Only invite people you trust, and remove members promptly when they leave your team.</>,
        ]} />
        <p>Read our <a href="https://prospect.alghahim.co.ke/privacy">Privacy Policy</a> and <a href="https://prospect.alghahim.co.ke/terms">Terms</a> for how we handle your data.</p>
      </Section>

      <Section id="faq" title="Common questions">
        <p><strong>I didn’t get the confirmation email.</strong> Wait a few minutes, check spam/junk, then request a new link from the sign-in page. Still stuck? Email us below.</p>
        <p><strong>Can my whole team use one login?</strong> Please don’t — each person should have their own seat and login, so work is tracked and accounts stay secure.</p>
        <p><strong>What happens after the free pilot?</strong> Nothing is charged automatically. Choose a plan and pay by M-Pesa if Prospect OS is earning its keep; otherwise your workspace simply pauses.</p>
        <p><strong>Are you developers? Want to connect your own system?</strong> See the <a href="https://api-docs.prospect.alghahim.co.ke">API reference</a>.</p>
      </Section>

      <Section id="support" title="Talk to us">
        <p>We’re happy to help — and a short demo often answers everything faster than reading.</p>
        <DocTable head={['Channel', 'Details']} rows={[
          ['Email', <a key="e" href="mailto:info@alghahim.co.ke">info@alghahim.co.ke</a>],
          ['Phone / WhatsApp', <a key="p" href="tel:+254716319763">+254 716 319 763</a>],
          ['Live chat', 'Inside Prospect OS, Mon–Fri 08:00–17:00 EAT'],
          ['Book a demo', <a key="b" href="https://prospect.alghahim.co.ke">prospect.alghahim.co.ke</a>],
        ]} />
      </Section>
    </DocsShell>
  )
}
