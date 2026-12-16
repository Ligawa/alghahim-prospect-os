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

      <Section id="faq" title="Frequently asked questions">
        <p>Most questions, answered in detail. Use the search box above to jump to a topic, or browse by group. Still stuck? <a href="#support">Talk to us</a> — a short demo often answers everything faster than reading.</p>

        <h3>Getting started</h3>
        <p><strong>What exactly is Prospect OS, in plain language?</strong><br/>Prospect OS is a customer-finding and follow-up tool for businesses. You describe the kind of business you want to sell to — for example hotels in Nairobi, schools in Kisumu, or wholesalers in Kampala — and Prospect OS searches several businesses across Africa in one searchable database, shows you matches, and lets you save the promising ones as prospects. From there it works like a simple sales pipeline: you record calls and emails, set reminders, move prospects through stages, and see at a glance who needs attention today. It is built for owners and small sales teams who currently hunt for customers on Google, social media and spreadsheets.</p>
        <p><strong>Who is Prospect OS for?</strong><br/>Any business that sells to other businesses or organisations: suppliers, distributors, agencies, software and service companies, training providers, hospitality and tourism businesses, schools, clinics, NGOs and professional firms. If your customers are businesses you can describe by type and location, Prospect OS can help you build a list and work it systematically instead of relying on referrals and luck.</p>
        <p><strong>Do I need technical knowledge to use it?</strong><br/>No. If you can use email and a spreadsheet, you can use Prospect OS. Searching is choosing a country or town, an industry and a few keywords. Saving a prospect is one click. The guides on this page walk you through each step, and live chat inside Prospect OS (Mon–Fri 08:00–17:00 EAT) can help while you work.</p>
        <p><strong>How do I create an account?</strong><br/>Go to <a href="https://prospect.alghahim.co.ke/signup">prospect.alghahim.co.ke/signup</a>, enter your name, work email and a password, complete the quick “I’m human” check, then open the confirmation email and click the link. Sign in and you land in your new workspace. Use an email you check every day, because password resets, pilot updates and billing receipts go there. The whole process takes a few minutes and no card is needed to start.</p>
        <p><strong>I didn’t get the confirmation email. What should I do?</strong><br/>Wait a few minutes first — delivery is usually fast but can lag. Check spam/junk and any “Promotions” folder, and make sure you typed the email correctly. Then request a new confirmation link from the sign-in page. If your company mail filters aggressively, ask your IT person to allow mail from alghahim.co.ke. Still stuck after that? Email <a href="mailto:info@alghahim.co.ke">info@alghahim.co.ke</a> from the address you signed up with and we’ll help you get in.</p>
        <p><strong>What is a workspace, and do I need more than one?</strong><br/>Your workspace is your company’s home in Prospect OS: it holds your team members, saved prospects, pipeline, notes, reminders and billing, completely separate from every other company. Most businesses need exactly one workspace, with each team member invited into it. Separate workspaces make sense only if you run genuinely separate businesses with different teams and customers — otherwise one workspace keeps everyone looking at the same list, which prevents duplicate outreach.</p>
        <p><strong>Can I try it before paying?</strong><br/>Yes — every plan starts with a free 4-week pilot. That is long enough to run real searches, save real prospects, contact them and see replies come in, so you judge Prospect OS on results rather than promises. No card is required to start, and nothing is charged automatically when the pilot ends.</p>

        <h3>Finding customers</h3>
        <p><strong>How does searching work?</strong><br/>Open <strong>Find leads</strong>, choose a country or town, choose an industry, add keywords if you like, and press Search. You don’t need exact business names — search the way you’d describe your ideal customer. Open any result to see what is known about the business before deciding to save it. Start narrow (your town, one industry) for a short, high-quality list, then widen the area or industry when you want more volume.</p>
        <p><strong>Which countries and industries can I search?</strong><br/>Prospect OS covers businesses across Africa, with the strongest depth in East Africa. Industries include hospitality, education, health, retail and wholesale, manufacturing, professional services, NGOs, transport, agriculture and many more. Coverage grows over time, and the search filters always show what is currently available — if a town or industry returns few results, widen to the county or country level.</p>
        <p><strong>What information do I see about a business?</strong><br/>Typically the business name, what it does, its location, and contact routes such as phone, email or website where available. Coverage varies by business: some listings are rich, others basic. That is normal for business data anywhere — treat Prospect OS as a fast way to build and prioritise a list, then verify details as you make contact, just as you would with any lead source.</p>
        <p><strong>Why did my search return few or no results?</strong><br/>Usually the filters are too narrow together: a small town plus a very specific industry plus keywords can exclude almost everything. Remove keywords first, then widen the location to county or country, then broaden the industry. Also try synonyms — “clinic” versus “hospital”, “school” versus “academy” — because businesses describe themselves differently.</p>
        <p><strong>Why do I get too many results?</strong><br/>Widen less and filter more. Pick a specific town, a tighter industry, and a keyword that matches your real buyer. Fewer, better matches beat a huge list every time: a list of 30 businesses you genuinely fit is worth more than 3,000 you have to sift through.</p>
        <p><strong>Can I save a business I found outside Prospect OS?</strong><br/>Yes — prospects you already know (from referrals, events, walk-ins or your phone contacts) can be added to your workspace so all follow-up lives in one place. That way your pipeline shows your whole sales effort, not only the prospects that came from search.</p>

        <h3>Prospects, pipeline and follow-up</h3>
        <p><strong>What is a prospect, and how is it different from a lead?</strong><br/>A lead is a business you found in search. A prospect is a lead you decided is worth pursuing and saved into your workspace. Saving is the moment it becomes yours to work: it gets an owner, notes, a pipeline stage and reminders, and your team can see it so nobody contacts the same business twice by accident.</p>
        <p><strong>How should I work my pipeline day to day?</strong><br/>Keep it simple and current. Each morning, check reminders and prospects needing attention before doing new searches. After every call or email, log one or two lines about what happened, set the next step with a date (“Call again Thursday”, “Send proposal Friday”), and move the stage: New → Contacted → In conversation → Meeting/demo → Won or Lost. A pipeline that is updated daily answers the only question that matters: who needs my attention today?</p>
        <p><strong>What should I write in notes?</strong><br/>Anything future-you will thank present-you for: who you spoke to and their role, what they said, prices discussed, objections raised, best time to call, and the agreed next step. Short factual notes beat long essays. If a prospect is lost, note why — price, timing, competitor, no need — because those reasons tell you what to fix in your offer or targeting.</p>
        <p><strong>How do reminders help me not lose sales?</strong><br/>Most sales are lost by forgetting, not by price. A prospect who said “call me next month” is only valuable if you actually call next month. Reminders turn those promises into a daily list, so follow-up happens on time even when you are busy delivering work for current customers.</p>
        <p><strong>What should my first message or call say?</strong><br/>Introduce yourself and your business clearly, say briefly why you chose them, name one specific benefit, and ask for one small next step — a short call or demo. Keep it honest and relevant; generic blasts get ignored and can harm your reputation. Respect a “no” or an unsubscribe immediately and record it, so you never contact them again by mistake.</p>
        <p><strong>How many prospects should I contact?</strong><br/>Quality first. A focused list you can genuinely follow up — contacting, replying, reminding, meeting — will outsell a giant list you touch once. Start with what you can work properly each week, learn which industries and towns respond, then scale the searches that produce conversations.</p>

        <h3>Team, roles and integrations</h3>
        <p><strong>Can my whole team use one login?</strong><br/>Please don’t. Each person should have their own seat and login: work is tracked to a person, reminders belong to someone, and if a team member leaves you remove their access without changing a shared password. Pricing is per seat, so invite the people who will actually prospect and follow up.</p>
        <p><strong>How do I invite my team?</strong><br/>Open Settings in your workspace, go to the team/members area, and invite each teammate by email. They create their own login from the invitation. Give each person the role they need and keep admin rights — billing and member management — with the few people who genuinely manage those.</p>
        <p><strong>What happens when a team member leaves?</strong><br/>Remove them from the workspace promptly in Settings. Their access ends, but the prospects, notes and history they worked on stay in your workspace for whoever picks them up. Reassign their open prospects and reminders so nothing stalls.</p>
        <p><strong>What do the LinkedIn and Slack connections do?</strong><br/>Connecting your own LinkedIn makes it easier to research and reach people at prospect businesses; connecting Slack lets Prospect OS send useful updates to your team where they already talk. Each person connects their own account from Settings — we never ask for your LinkedIn or Slack password — and you can disconnect at any time from the same page.</p>
        <p><strong>Do you connect to Google, Facebook or Microsoft?</strong><br/>Not currently. We only offer connections that work properly and are fully supported; rather than show buttons that don’t work, we leave them out. LinkedIn and Slack are the supported connections today, and email follow-up works without any connection.</p>

        <h3>Pricing, pilot and billing</h3>
        <p><strong>How much does Prospect OS cost?</strong><br/>Pricing is per seat, per month: Starter KES 1,499, Growth KES 2,999 and Professional KES 5,999. A founding offer gives 20% off for your first 3 months — KES 1,199, 2,399 and 4,799 respectively — with that price locked for 12 months for the first 10 businesses. Full, current details are always on the <a href="https://prospect.alghahim.co.ke/pricing">pricing page</a>.</p>
        <p><strong>Which plan should I choose?</strong><br/>Start with the free pilot, then choose by team size and how heavily you prospect. A solo owner-operator usually fits Starter; a small sales team working several towns or industries fits Growth; larger teams needing the most capacity fit Professional. You can change plans as your team grows, so don’t over-buy on day one.</p>
        <p><strong>What happens after the free 4-week pilot?</strong><br/>Nothing is charged automatically — there is no card on file to surprise you. If Prospect OS is earning its keep, choose a plan and pay; if not, your workspace simply pauses. We would rather you continue because it works than because you forgot to cancel.</p>
        <p><strong>How do I pay?</strong><br/>By M-Pesa through PayHero. You are prompted each billing cycle and confirm the payment yourself — there is no silent auto-charge. Billing runs on a 30-day cycle with a 2-day grace period after the due date before anything is suspended, so a busy day or a delayed approval won’t cut you off instantly.</p>
        <p><strong>What if I miss a payment?</strong><br/>You get the 2-day grace period to complete it. If payment still isn’t made, the workspace is suspended until you pay — your data is not deleted for a late payment, and access returns once billing is settled. If you know payment will be late, talk to us early; we are a small team and reasonable.</p>
        <p><strong>Can I cancel?</strong><br/>Yes. If Prospect OS isn’t right for you, stop at the end of a cycle — because payments are prompted rather than auto-charged, cancelling is simply not continuing. Tell us why if you can; honest feedback is how the product improves.</p>
        <p><strong>Do prices include taxes and M-Pesa charges?</strong><br/>Plan prices are as shown on the pricing page. Your mobile-money provider may apply its own transaction charge on top, which is outside our control. If you need an invoice or receipt for your records, billing receipts are sent to your account email.</p>

        <h3>Security, privacy and your data</h3>
        <p><strong>Is my workspace private from other companies?</strong><br/>Yes. Your prospects, notes, pipeline and team are inside your workspace and are not visible to other Prospect OS customers. Each person signs in with their own login, and admins control who is a member.</p>
        <p><strong>How do I keep my account safe?</strong><br/>Use a strong, unique password, and turn on two-factor authentication: Settings → Account → Two-factor authentication → Set up authenticator app, then keep the backup codes somewhere safe. Only invite people you trust, remove members promptly when they leave, and never share your login — each seat exists so nobody needs to.</p>
        <p><strong>I forgot my password. What now?</strong><br/>Use “Forgot password” on the sign-in page and follow the email link. If the email doesn’t arrive, check spam/junk and confirm you’re using the address you registered with. If you also lost your authenticator app, contact support from your account email so we can verify you properly before helping.</p>
        <p><strong>How do you handle our data?</strong><br/>Our <a href="https://prospect.alghahim.co.ke/privacy">Privacy Policy</a> and <a href="https://prospect.alghahim.co.ke/terms">Terms</a> explain what we collect and why, in plain terms. The short version: your workspace data is yours, we use it to run the service for you, and we don’t sell your prospect lists.</p>
        <p><strong>Is contacting businesses from Prospect OS allowed?</strong><br/>Business-to-business outreach is a normal part of commerce, but you are responsible for how you contact people: identify yourself and your business honestly, explain why you’re contacting them, keep messages relevant, and respect refusals and unsubscribes immediately. Prospect OS helps you organise outreach; good judgement keeps it welcome.</p>

        <h3>Developers and API</h3>
        <p><strong>Can we connect Prospect OS to our own system?</strong><br/>Yes — there is a partner API for approved integrations, documented in the <a href="https://api-docs.prospect.alghahim.co.ke">API reference</a>. It covers authentication, the main endpoints, fields, errors, rate limits and webhooks, with example requests you can copy. API access is arranged with us rather than switched on silently, so talk to us about what you want to build.</p>
        <p><strong>Where is the API documentation?</strong><br/>At <a href="https://api-docs.prospect.alghahim.co.ke">api-docs.prospect.alghahim.co.ke</a> (also <a href="https://api.prospect.alghahim.co.ke">api.prospect.alghahim.co.ke</a>). These guides you are reading now are for using Prospect OS day to day; the API reference is for developers connecting other software to it.</p>

        <h3>Support and getting results</h3>
        <p><strong>How do I get help?</strong><br/>Live chat inside Prospect OS, Mon–Fri 08:00–17:00 EAT, is fastest while you work. You can also email <a href="mailto:info@alghahim.co.ke">info@alghahim.co.ke</a> or call/WhatsApp <a href="tel:+254716319763">+254 716 319 763</a>. Tell us what you were trying to do and what happened instead — screenshots help — and we’ll sort it out.</p>
        <p><strong>Can I get a demo before signing up?</strong><br/>Yes, and we recommend it if you want to see searches for your exact industry and town. Book through <a href="https://prospect.alghahim.co.ke">prospect.alghahim.co.ke</a> or email us. Bring your ideal-customer description and we’ll run it live so you see real matches, not slides.</p>
        <p><strong>How soon will I see results?</strong><br/>Honestly: Prospect OS gives you the list and the follow-up system; results come from contacting prospects consistently. Most businesses know within the 4-week pilot whether the conversations justify continuing, because that is enough time to search, contact, follow up and hold meetings. If you save prospects but never contact them, no tool can help — the daily pipeline habit is what converts.</p>
        <p><strong>What if Prospect OS isn’t finding my kind of customer?</strong><br/>Tell us. Try broader industries and locations first, and check synonyms, then contact support with your ideal-customer description. Coverage grows over time, and knowing exactly who you’re looking for helps us prioritise — plus a demo lets us tune the search with you live.</p>
        <p><strong>Who is behind Prospect OS?</strong><br/>Prospect OS is built by Alghahim Africa Ltd, a Kenyan company. We build software for African businesses, and Prospect OS is our flagship sales tool — which is why support answers come from the team that actually builds it.</p>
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
