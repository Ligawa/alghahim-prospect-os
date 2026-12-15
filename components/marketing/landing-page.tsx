import Link from 'next/link'
import {
  ArrowRight,
  BarChart3,
  CalendarCheck2,
  Check,
  ClipboardList,
  Database,
  FileInput,
  Filter,
  KanbanSquare,
  BriefcaseBusiness,
  ListChecks,
  Mail,
  MessageSquareText,
  MousePointerClick,
  Phone,
  Search,
  ShieldCheck,
  BellRing,
  Sparkles,
  Users,
} from 'lucide-react'
import { BILLING_CONFIG, BILLING_CURRENCY, PLANS, planPriceFor } from '@/lib/billing-plans'
import { SiteHeader } from './site-header'
import { SiteFooter } from './site-footer'
import { PricingPlans } from './pricing-plans'

const countries = ['Kenya', 'Uganda', 'Tanzania', 'Rwanda', 'Ethiopia', 'South Sudan', 'Burundi']

const workflow = [
  {
    icon: Search,
    step: '01',
    title: 'Search a real market',
    body: 'Start with a business type and place — for example, schools in Kisumu, clinics in Kampala or hotels in Arusha. Filter by country, region, city, category and whether a public email, phone, website or named contact is available.',
  },
  {
    icon: ClipboardList,
    step: '02',
    title: 'Save only the right prospects',
    body: 'Open each record, check the source, then save the businesses worth pursuing. Organise them into lists for a territory, campaign, event or sales representative instead of rebuilding spreadsheets every week.',
  },
  {
    icon: Sparkles,
    step: '03',
    title: 'Prepare outreach your team controls',
    body: 'Draft a relevant first message, build a sequence and review every recipient before sending. Sequences run manually — Prospect OS does not blast messages behind your back.',
  },
  {
    icon: CalendarCheck2,
    step: '04',
    title: 'Turn replies into meetings',
    body: 'Share a booking page, capture enquiries through forms, and keep the conversation, meeting and next task attached to the same prospect record.',
  },
  {
    icon: KanbanSquare,
    step: '05',
    title: 'Work the pipeline to a decision',
    body: 'Move each opportunity from New to Contacted, Qualified, Proposal, Negotiation, Won or Lost. Managers can see value, stage, owner and overdue follow-ups without asking for status updates in chat.',
  },
]

const featureGroups = [
  {
    icon: Database,
    title: 'East Africa business dataset',
    body: 'Search several businesses across Africa in one searchable database, across seven East African countries, with public contact channels and a source link where available.',
    points: ['Country, region and city filters', 'Category and expertise search', 'Email, phone, website and contact filters'],
  },
  {
    icon: Users,
    title: 'CRM built around prospects',
    body: 'Keep companies, contacts, notes, tasks, activities and deal stages together, so a handover does not lose the history of an account.',
    points: ['Saved prospects and lists', 'Tasks, reminders and ownership', 'Pipeline value and forecast'],
  },
  {
    icon: Mail,
    title: 'Outreach with guardrails',
    body: 'Prepare email sequences and campaigns while keeping a human in control of sending, opt-outs and duplicate-outreach protection.',
    points: ['Manual sequence sending', 'Suppression and opt-out handling', 'Drafts your team reviews first'],
  },
  {
    icon: CalendarCheck2,
    title: 'Bookings and lead capture',
    body: 'Give interested businesses a simple way to book time or send an enquiry, then route that response straight into your workspace.',
    points: ['Public booking pages', 'Embeddable lead forms', 'Meeting and form notifications'],
  },
  {
    icon: MessageSquareText,
    title: 'Live chat and support tickets',
    body: 'Answer website visitors from the same workspace, convert a chat into a tracked ticket, and keep the customer conversation in one place.',
    points: ['Website chat widget', 'Ticket numbers and assignment', 'Visitor email follow-up'],
  },
  {
    icon: BarChart3,
    title: 'Reporting from live workspace data',
    body: 'See saved prospects, pipeline stages, bookings, sequences, tasks and support activity for the period you select — not a static demo chart.',
    points: ['7, 30 and 90-day views', 'Bookings and sequence activity', 'Downloadable reports'],
  },
]

const useCases = [
  {
    title: 'Software and services firms',
    body: 'Find schools, clinics, hotels, manufacturers or professional firms in the towns you can actually serve, then assign each territory to a rep.',
  },
  {
    title: 'Agencies and consultants',
    body: 'Build a focused list for one offer, prepare a careful first approach, and show clients exactly how prospects move through the pipeline.',
  },
  {
    title: 'Suppliers and distributors',
    body: 'Map retailers, wholesalers and institutions by region, keep branch conversations organised, and stop losing follow-ups between field visits.',
  },
  {
    title: 'Training and education providers',
    body: 'Identify schools, colleges and employers by location, invite them to a meeting, and track every conversation from first contact to enrolment or partnership.',
  },
]

const faqs = [
  {
    q: 'Where does the business data come from?',
    a: 'Prospect OS compiles business records from publicly available sources and keeps a source link on records where one is available. Business details change, so you should verify a record before relying on it. The dataset is for business-to-business prospecting, not personal or consumer marketing.',
  },
  {
    q: 'Do I need a card to start?',
    a: `No. Create an account and start the free ${BILLING_CONFIG.pilotDays / 7}-week pilot from guided setup. If you continue on a paid plan, payment is by M-Pesa: we send a prompt to your phone and you approve it with your PIN.`,
  },
  {
    q: 'Will Prospect OS send emails automatically?',
    a: 'No. Sequences send only when you choose “Send due steps now”. You review the recipients and message first, and opt-outs are honoured through suppression handling.',
  },
  {
    q: 'Which countries are covered?',
    a: `The current dataset covers ${countries.join(', ')}. Coverage and contact completeness vary by country and category; filters show what is available before you save a prospect.`,
  },
  {
    q: 'Can my team work in one workspace?',
    a: 'Yes. Plans include different seat limits, shared lists, task assignment and a common pipeline. Growth includes up to 5 seats and Professional up to 25.',
  },
  {
    q: 'What happens after the pilot?',
    a: 'Choose Starter, Growth or Professional in Settings > Billing, or stop. Paid plans run in 30-day cycles per seat (per team member), with a 2-day grace period after the due date before access is suspended.',
  },
]

function formatPrice(amount: number) {
  return new Intl.NumberFormat('en-KE', {
    style: 'currency',
    currency: BILLING_CURRENCY,
    maximumFractionDigits: 0,
  }).format(amount)
}

export function LandingPage() {
  const starter = PLANS.starter
  const starterFounding = planPriceFor('starter', { founding: true })

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <SiteHeader />
      <main className="flex-1">
        {/* Hero */}
        <section className="overflow-hidden border-b border-border">
          <div className="mx-auto grid max-w-7xl items-center gap-12 px-4 pb-16 pt-14 sm:px-6 lg:grid-cols-[0.92fr_1.08fr] lg:pb-24 lg:pt-20">
            <div>
              <p className="inline-flex items-center gap-2 rounded-full border border-primary/25 bg-primary/5 px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-primary">
                <span className="size-1.5 rounded-full bg-primary" aria-hidden="true" />
                Prospecting + CRM for East Africa
              </p>
              <h1 className="mt-6 max-w-2xl text-balance text-4xl font-semibold leading-[1.04] tracking-tight sm:text-5xl lg:text-6xl">
                Find the businesses. Work the follow-up. Win the account.
              </h1>
              <p className="mt-6 max-w-xl text-pretty text-lg leading-relaxed text-muted-foreground">
                Prospect OS helps East African teams search several businesses across Africa in one searchable database, save the right prospects, prepare outreach, book meetings and manage every deal in one workspace.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Link
                  href="/signup"
                  className="inline-flex h-12 items-center gap-2 rounded-lg bg-primary px-6 text-sm font-semibold text-primary-foreground shadow-sm transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                >
                  Start free {BILLING_CONFIG.pilotDays / 7}-week pilot
                  <ArrowRight aria-hidden="true" className="size-4" />
                </Link>
                <Link
                  href="#workflow"
                  className="inline-flex h-12 items-center rounded-lg border border-border bg-card px-6 text-sm font-semibold hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                >
                  See how it works
                </Link>
              </div>
              <ul className="mt-7 flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted-foreground" aria-label="Pilot terms">
                {['No card to start', 'Guided setup', 'Pay later by M-Pesa'].map((item) => (
                  <li key={item} className="inline-flex items-center gap-1.5">
                    <Check aria-hidden="true" className="size-4 text-primary" />
                    {item}
                  </li>
                ))}
              </ul>
              <p className="mt-8 border-l-2 border-primary pl-4 text-sm leading-relaxed text-muted-foreground">
                Plans from{' '}
                <strong className="font-semibold text-foreground">{formatPrice(starterFounding.amount)} / seat / 30 days</strong>{' '}
                on the founding offer ({formatPrice(starter.monthlyPrice)} normally).{' '}
                <Link href="/pricing" className="font-semibold text-primary hover:underline">
                  Compare plans
                </Link>
              </p>
            </div>

            <figure className="relative">
              <div aria-hidden="true" className="absolute -inset-5 -z-10 rounded-[2rem] bg-secondary/70" />
              <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-2xl shadow-foreground/15">
                <div className="flex items-center gap-2 border-b border-border bg-card px-4 py-3" aria-hidden="true">
                  <span className="size-2.5 rounded-full bg-destructive/70" />
                  <span className="size-2.5 rounded-full bg-amber-500/80" />
                  <span className="size-2.5 rounded-full bg-emerald-600/80" />
                  <span className="ml-3 truncate rounded-md bg-muted px-3 py-1 text-xs text-muted-foreground">prospect.alghahim.co.ke/prospects</span>
                </div>
                {/* Real product screen from Wilson's December 2026 demo recording. */}
                <img
                  src="/images/prospect-os-prospecting.svg"
                  alt="Prospect OS prospecting screen with business type, location and East Africa dataset filters"
                  width={1280}
                  height={548}
                  className="aspect-[1280/548] w-full object-cover object-top"
                  fetchPriority="high"
                />
              </div>
              <figcaption className="mt-3 text-center text-xs text-muted-foreground">
                The actual Prospect OS prospecting workspace — search, filter, then save qualified businesses to your CRM.
              </figcaption>
            </figure>
          </div>
        </section>

        {/* Dataset proof strip */}
        <section id="dataset" aria-labelledby="dataset-heading" className="scroll-mt-20 bg-foreground text-background">
          <div className="mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:px-6 lg:grid-cols-[1fr_1.2fr] lg:items-center">
            <div>
              <p className="text-sm font-semibold uppercase tracking-[0.16em] text-accent">The dataset</p>
              <h2 id="dataset-heading" className="mt-3 text-balance text-3xl font-semibold tracking-tight sm:text-4xl">
                East African businesses, ready to search
              </h2>
              <p className="mt-4 max-w-xl leading-relaxed text-background/70">
                Built for the way business is actually done here: branch locations, public phone numbers, websites, named contacts where available, and categories that match local markets.
              </p>
            </div>
            <div>
              <ul className="flex flex-wrap gap-2" aria-label="Countries covered">
                {countries.map((country) => (
                  <li key={country} className="rounded-full border border-background/25 px-3.5 py-1.5 text-sm font-medium">
                    {country}
                  </li>
                ))}
              </ul>
              <dl className="mt-8 grid gap-6 sm:grid-cols-3">
                {[
                  ['7', 'countries covered'],
                  ['7', 'East African countries'],
                  ['Source links', 'kept where available'],
                ].map(([value, label]) => (
                  <div key={label} className="border-t border-background/20 pt-4">
                    <dt className="text-sm text-background/65">{label}</dt>
                    <dd className="order-first text-2xl font-semibold tracking-tight">{value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        </section>

        {/* Problem / promise */}
        <section className="mx-auto grid max-w-7xl gap-10 px-4 py-20 sm:px-6 lg:grid-cols-2 lg:gap-16">
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.16em] text-primary">Why teams switch</p>
            <h2 className="mt-3 text-balance text-3xl font-semibold tracking-tight sm:text-4xl">
              Your next customers are already operating. The hard part is reaching them consistently.
            </h2>
          </div>
          <div className="space-y-5 text-pretty leading-relaxed text-muted-foreground">
            <p>
              Most outbound work in East Africa still lives in scattered spreadsheets, personal phone contacts and chat threads. A lead is found, nobody owns the follow-up, and a promising account goes quiet.
            </p>
            <p>
              Prospect OS joins the pieces: discovery, lists, outreach preparation, booking, pipeline, tasks, live chat and reporting. Your team sees the same record, the same stage and the same next step.
            </p>
            <ul className="grid gap-3 pt-2 sm:grid-cols-2">
              {[
                'No more rebuilding target lists from scratch',
                'Every prospect has an owner and a next step',
                'Managers see pipeline without chasing updates',
                'Outreach stays reviewed, lawful and controlled',
              ].map((item) => (
                <li key={item} className="flex gap-2.5 text-sm text-foreground">
                  <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary" />
                  {item}
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Workflow */}
        <section id="workflow" aria-labelledby="workflow-heading" className="scroll-mt-20 border-y border-border bg-card">
          <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6">
            <div className="max-w-3xl">
              <p className="text-sm font-semibold uppercase tracking-[0.16em] text-primary">How it works</p>
              <h2 id="workflow-heading" className="mt-3 text-balance text-3xl font-semibold tracking-tight sm:text-4xl">
                From a search to a signed account, in five controlled steps
              </h2>
              <p className="mt-4 leading-relaxed text-muted-foreground">
                Prospect OS is not another contact list to download and forget. It is the working system your team uses after the search.
              </p>
            </div>
            <ol className="mt-12 grid gap-5 md:grid-cols-2 xl:grid-cols-5">
              {workflow.map(({ icon: Icon, step, title, body }) => (
                <li key={step} className="flex flex-col rounded-2xl border border-border bg-background p-6">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex size-11 items-center justify-center rounded-xl bg-secondary text-primary">
                      <Icon aria-hidden="true" className="size-5" />
                    </span>
                    <span className="font-mono text-sm font-semibold text-muted-foreground">{step}</span>
                  </div>
                  <h3 className="mt-5 font-semibold leading-snug">{title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{body}</p>
                </li>
              ))}
            </ol>
            <figure className="mt-12 overflow-hidden rounded-2xl border border-border bg-background shadow-sm">
              <img
                src="/images/prospect-os-overview.svg"
                alt="Prospect OS overview showing saved prospects, pipeline analysis and opportunity value by stage"
                width={1280}
                height={548}
                loading="lazy"
                className="aspect-[1280/548] w-full object-cover object-top"
              />
              <figcaption className="border-t border-border px-5 py-4 text-sm text-muted-foreground">
                Overview and pipeline reporting from the live product. Your workspace shows your own prospects, stages and values.
              </figcaption>
            </figure>
          </div>
        </section>

        {/* Features */}
        <section id="features" aria-labelledby="features-heading" className="mx-auto max-w-7xl scroll-mt-20 px-4 py-20 sm:px-6">
          <div className="max-w-3xl">
            <p className="text-sm font-semibold uppercase tracking-[0.16em] text-primary">Inside the workspace</p>
            <h2 id="features-heading" className="mt-3 text-balance text-3xl font-semibold tracking-tight sm:text-4xl">
              One system for prospecting, selling and answering customers
            </h2>
          </div>
          <div className="mt-12 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {featureGroups.map(({ icon: Icon, title, body, points }) => (
              <article key={title} className="rounded-2xl border border-border bg-card p-6 shadow-sm">
                <span className="inline-flex size-11 items-center justify-center rounded-xl bg-secondary text-primary">
                  <Icon aria-hidden="true" className="size-5" />
                </span>
                <h3 className="mt-5 text-lg font-semibold">{title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{body}</p>
                <ul className="mt-5 space-y-2 border-t border-border pt-5 text-sm">
                  {points.map((point) => (
                    <li key={point} className="flex gap-2.5">
                      <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary" />
                      {point}
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>

          <div className="mt-8 grid gap-6 rounded-2xl border border-border bg-card p-6 sm:p-8 lg:grid-cols-[1fr_auto] lg:items-center">
            <div>
              <h3 className="text-xl font-semibold">Connect the tools your team already watches</h3>
              <p className="mt-2 max-w-3xl leading-relaxed text-muted-foreground">
                Connect your own LinkedIn account for prospecting work, and send new lead, booking, payment and support alerts to a Slack channel your team chooses.
              </p>
            </div>
            <div className="flex gap-3" aria-label="LinkedIn and Slack integrations">
              <span className="inline-flex items-center gap-2 rounded-full border border-border bg-background px-4 py-2 text-sm font-semibold">
                <BriefcaseBusiness aria-hidden="true" className="size-4 text-primary" /> LinkedIn
              </span>
              <span className="inline-flex items-center gap-2 rounded-full border border-border bg-background px-4 py-2 text-sm font-semibold">
                <BellRing aria-hidden="true" className="size-4 text-primary" /> Slack alerts
              </span>
            </div>
          </div>
        </section>

        {/* Use cases */}
        <section aria-labelledby="use-cases-heading" className="border-y border-border bg-secondary/45">
          <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6">
            <div className="max-w-3xl">
              <p className="text-sm font-semibold uppercase tracking-[0.16em] text-primary">Who it is for</p>
              <h2 id="use-cases-heading" className="mt-3 text-balance text-3xl font-semibold tracking-tight sm:text-4xl">
                Built for teams selling to businesses, not consumers
              </h2>
            </div>
            <div className="mt-12 grid gap-px overflow-hidden rounded-2xl border border-border bg-border md:grid-cols-2">
              {useCases.map((useCase) => (
                <article key={useCase.title} className="bg-card p-7 sm:p-8">
                  <h3 className="text-lg font-semibold">{useCase.title}</h3>
                  <p className="mt-2 leading-relaxed text-muted-foreground">{useCase.body}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* Trust */}
        <section aria-labelledby="trust-heading" className="mx-auto grid max-w-7xl gap-10 px-4 py-20 sm:px-6 lg:grid-cols-[0.9fr_1.1fr] lg:gap-16">
          <div>
            <span className="inline-flex size-12 items-center justify-center rounded-2xl bg-secondary text-primary">
              <ShieldCheck aria-hidden="true" className="size-6" />
            </span>
            <h2 id="trust-heading" className="mt-5 text-balance text-3xl font-semibold tracking-tight">
              Prospect responsibly, with your name on every message
            </h2>
            <p className="mt-4 leading-relaxed text-muted-foreground">
              Good outbound is relevant, identifiable and easy to stop. Prospect OS is designed around those rules instead of treating volume as the goal.
            </p>
            <div className="mt-6 flex flex-wrap gap-3 text-sm font-semibold">
              <Link href="/privacy" className="text-primary hover:underline">Privacy Policy</Link>
              <span aria-hidden="true" className="text-border">|</span>
              <Link href="/terms" className="text-primary hover:underline">Terms &amp; Conditions</Link>
            </div>
          </div>
          <ul className="grid gap-4 sm:grid-cols-2">
            {[
              [MousePointerClick, 'Manual sending', 'Sequences run only when your team chooses to send due steps.'],
              [Filter, 'Opt-outs honoured', 'Suppression handling helps stop contact with people who object or unsubscribe.'],
              [FileInput, 'Source-aware records', 'Dataset records keep source information where available so you can verify details.'],
              [ListChecks, 'Duplicate protection', 'Workspace checks help prevent two people chasing the same business unknowingly.'],
            ].map(([Icon, title, body]) => {
              const TrustIcon = Icon as typeof ShieldCheck
              return (
                <li key={title as string} className="rounded-2xl border border-border bg-card p-6">
                  <TrustIcon aria-hidden="true" className="size-5 text-primary" />
                  <h3 className="mt-4 font-semibold">{title as string}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{body as string}</p>
                </li>
              )
            })}
          </ul>
        </section>

        {/* Pricing — same shared component and billing config as /pricing */}
        <section id="pricing" aria-labelledby="pricing-heading" className="scroll-mt-20 border-y border-border bg-card">
          <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6">
            <div className="mx-auto max-w-3xl text-center">
              <p className="text-sm font-semibold uppercase tracking-[0.16em] text-primary">Pricing</p>
              <h2 id="pricing-heading" className="mt-3 text-balance text-3xl font-semibold tracking-tight sm:text-4xl">
                Start free. Then pay a fair local price by M-Pesa.
              </h2>
              <p className="mt-4 leading-relaxed text-muted-foreground">
                Every workspace starts with a free {BILLING_CONFIG.pilotDays / 7}-week pilot. Paid plans are per seat (per team member) for 30 days. Founding workspaces get {BILLING_CONFIG.founding.discountPercent}% off the first {BILLING_CONFIG.founding.discountMonths} months, with the price locked for {BILLING_CONFIG.founding.priceLockMonths} months.
              </p>
            </div>
            <div className="mt-12">
              <PricingPlans />
            </div>
            <p className="mx-auto mt-8 max-w-3xl text-center text-sm leading-relaxed text-muted-foreground">
              Annual billing is also available in Billing: pay {BILLING_CONFIG.annualMultiplier} monthly payments for {BILLING_CONFIG.annualDays} days. You approve each M-Pesa payment on your phone — there is no silent card-style charge.
            </p>
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" aria-labelledby="faq-heading" className="mx-auto grid max-w-7xl scroll-mt-20 gap-10 px-4 py-20 sm:px-6 lg:grid-cols-[0.75fr_1.25fr] lg:gap-16">
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.16em] text-primary">Questions</p>
            <h2 id="faq-heading" className="mt-3 text-balance text-3xl font-semibold tracking-tight">
              Before you create your workspace
            </h2>
            <p className="mt-4 leading-relaxed text-muted-foreground">
              Still deciding? Talk to us about your market, team size and the businesses you want to reach.
            </p>
            <div className="mt-6 space-y-3 text-sm font-semibold">
              <a href="mailto:info@alghahim.co.ke" className="flex items-center gap-2 text-primary hover:underline">
                <Mail aria-hidden="true" className="size-4" /> info@alghahim.co.ke
              </a>
              <a href="https://wa.me/254716319763" className="flex items-center gap-2 text-primary hover:underline">
                <Phone aria-hidden="true" className="size-4" /> WhatsApp +254 716 319 763
              </a>
            </div>
          </div>
          <div className="divide-y divide-border border-y border-border">
            {faqs.map((faq) => (
              <details key={faq.q} className="group py-5">
                <summary className="cursor-pointer list-none pr-8 font-semibold marker:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  {faq.q}
                </summary>
                <p className="mt-3 max-w-3xl text-sm leading-relaxed text-muted-foreground">{faq.a}</p>
              </details>
            ))}
          </div>
        </section>

        {/* Final CTA */}
        <section className="mx-auto max-w-7xl px-4 pb-20 sm:px-6">
          <div className="overflow-hidden rounded-3xl bg-primary px-6 py-12 text-primary-foreground sm:px-10 lg:flex lg:items-center lg:justify-between lg:gap-12 lg:px-14">
            <div className="max-w-2xl">
              <p className="text-sm font-semibold uppercase tracking-[0.16em] text-primary-foreground/75">Free {BILLING_CONFIG.pilotDays / 7}-week pilot</p>
              <h2 className="mt-3 text-balance text-3xl font-semibold tracking-tight sm:text-4xl">
                Build your first East Africa prospect list today.
              </h2>
              <p className="mt-4 leading-relaxed text-primary-foreground/85">
                Create your workspace, follow the guided setup, search your market and save your first qualified prospects. No card required to start.
              </p>
            </div>
            <div className="mt-8 flex shrink-0 flex-wrap gap-3 lg:mt-0">
              <Link
                href="/signup"
                className="inline-flex h-12 items-center gap-2 rounded-lg bg-primary-foreground px-6 text-sm font-semibold text-primary transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-foreground focus-visible:ring-offset-2 focus-visible:ring-offset-primary"
              >
                Create free workspace
                <ArrowRight aria-hidden="true" className="size-4" />
              </Link>
              <Link
                href="/contact"
                className="inline-flex h-12 items-center rounded-lg border border-primary-foreground/40 px-6 text-sm font-semibold text-primary-foreground transition hover:bg-primary-foreground/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-foreground focus-visible:ring-offset-2 focus-visible:ring-offset-primary"
              >
                Talk to sales
              </Link>
            </div>
          </div>
          <p className="mt-6 text-center text-sm text-muted-foreground">
            Run a business and want buyers to find you?{' '}
            <Link href="/directory/join" className="font-semibold text-primary hover:underline">
              List your business in the directory
            </Link>
            .
          </p>
        </section>
      </main>
      <SiteFooter />
    </div>
  )
}
