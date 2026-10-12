import Link from 'next/link'
import { ArrowRight, BarChart3, Bot, MapPin, MessageSquareText, Send, Store, Users } from 'lucide-react'
import { SiteHeader } from './site-header'
import { SiteFooter } from './site-footer'
import { PricingPlans } from './pricing-plans'
import { ProductPreview } from './product-preview'

const features = [
  { icon: MapPin, title: 'Lead discovery', body: 'Search Google Maps and our own business directory together, from dental clinics in Nairobi to schools in Homa Bay, and save them straight into your pipeline.' },
  { icon: Bot, title: 'AI outreach drafts', body: 'Gemini writes personalised first messages from each lead’s profile, so your team reviews and sends instead of starting from a blank page.' },
  { icon: Send, title: 'Email and SMS campaigns', body: 'Send through your own SMTP and Bird SMS to Kenyan numbers, with consent checks and delivery tracking built in.' },
  { icon: MessageSquareText, title: 'Workspace assistant', body: 'Ask “what should I work on today?” and get answers drawn from your real tasks, leads and campaigns.' },
  { icon: Users, title: 'Team coordination', body: 'Assign leads and follow-ups, see who is doing what, and keep every activity on one shared timeline.' },
  { icon: BarChart3, title: 'Pipeline reporting', body: 'Daily briefings and reports show conversion by stage, segment and rep, so you know where revenue is coming from.' },
]

const steps = [
  { title: 'Find', body: 'Pull qualified businesses in the regions and industries you sell to.' },
  { title: 'Reach out', body: 'Send AI-drafted emails and SMS campaigns your team has approved.' },
  { title: 'Win', body: 'Track replies, follow-ups and deals until the account is closed.' },
]

const stats = [
  { value: '3 channels', label: 'Email, SMS and calls tracked together' },
  { value: 'KES billing', label: 'Pay locally with M-Pesa or card via Paystack' },
  { value: 'Kenya & Uganda', label: 'Lead coverage across East Africa' },
]

export function LandingPage() {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <SiteHeader />
      <main className="flex-1">
        <section className="mx-auto grid max-w-6xl items-center gap-12 px-4 pb-20 pt-16 sm:px-6 lg:grid-cols-2 lg:pt-24">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1 text-xs font-medium text-muted-foreground">
              <span className="size-1.5 rounded-full bg-accent" aria-hidden="true" />
              Built for East African sales teams
            </p>
            <h1 className="mt-6 text-balance text-4xl font-semibold leading-tight tracking-tight sm:text-5xl">
              Turn local businesses into your next customers.
            </h1>
            <p className="mt-5 max-w-xl text-pretty text-lg leading-relaxed text-muted-foreground">
              Alghahim Prospect OS finds the right businesses, writes the first message and keeps your whole team on top of every follow-up.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/contact" className="inline-flex h-11 items-center gap-2 rounded-md bg-primary px-5 text-sm font-medium text-primary-foreground shadow-sm transition-opacity hover:opacity-90">
                Get started
                <ArrowRight aria-hidden="true" className="size-4" />
              </Link>
              <Link href="/pricing" className="inline-flex h-11 items-center rounded-md border border-border bg-card px-5 text-sm font-medium hover:bg-muted">
                See pricing
              </Link>
            </div>
          </div>
          <ProductPreview />
        </section>

        <section aria-label="Highlights" className="border-y border-border bg-card">
          <dl className="mx-auto grid max-w-6xl gap-6 px-4 py-10 sm:grid-cols-3 sm:px-6">
            {stats.map((stat) => (
              <div key={stat.value} className="flex flex-col gap-1">
                <dt className="text-sm text-muted-foreground">{stat.label}</dt>
                <dd className="order-first text-2xl font-semibold tracking-tight">{stat.value}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section id="features" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-20 sm:px-6">
          <div className="max-w-2xl">
            <p className="text-sm font-medium text-primary">Features</p>
            <h2 className="mt-2 text-balance text-3xl font-semibold tracking-tight">Everything your outbound team needs, in one place</h2>
            <p className="mt-4 text-pretty leading-relaxed text-muted-foreground">Stop juggling spreadsheets, WhatsApp groups and email tools. One workspace from first search to signed deal.</p>
          </div>
          <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {features.map(({ icon: Icon, title, body }) => (
              <article key={title} className="rounded-2xl border border-border bg-card p-6">
                <span className="inline-flex size-10 items-center justify-center rounded-lg bg-secondary text-primary">
                  <Icon aria-hidden="true" className="size-5" />
                </span>
                <h3 className="mt-5 font-semibold">{title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{body}</p>
              </article>
            ))}
          </div>
        </section>

        <section id="how-it-works" className="scroll-mt-20 bg-foreground text-background">
          <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
            <h2 className="max-w-xl text-balance text-3xl font-semibold tracking-tight">From search to signed deal in three steps</h2>
            <ol className="mt-12 grid gap-8 md:grid-cols-3">
              {steps.map((step, index) => (
                <li key={step.title} className="border-t border-background/20 pt-6">
                  <span className="text-sm font-medium text-accent">{`0${index + 1}`}</span>
                  <h3 className="mt-3 text-xl font-semibold">{step.title}</h3>
                  <p className="mt-2 leading-relaxed text-background/70">{step.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section aria-labelledby="directory-heading" className="mx-auto max-w-6xl px-4 pt-20 sm:px-6">
          <div className="flex flex-col gap-6 rounded-3xl border border-border bg-card p-8 md:flex-row md:items-center md:justify-between md:p-10">
            <div className="flex max-w-2xl gap-4">
              <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg bg-secondary text-primary">
                <Store aria-hidden="true" className="size-5" />
              </span>
              <div>
                <h2 id="directory-heading" className="text-balance text-2xl font-semibold tracking-tight">Run a business? Get found by buyers.</h2>
                <p className="mt-2 leading-relaxed text-muted-foreground">Add your profile to the free Alghahim business directory. Approved listings appear next to Google Maps results when sales teams search for businesses like yours.</p>
              </div>
            </div>
            <div className="flex shrink-0 flex-wrap gap-3">
              <Link href="/directory/join" className="inline-flex h-11 items-center gap-2 rounded-md bg-primary px-5 text-sm font-medium text-primary-foreground shadow-sm hover:opacity-90">
                List your business
                <ArrowRight aria-hidden="true" className="size-4" />
              </Link>
              <Link href="/directory" className="inline-flex h-11 items-center rounded-md border border-border bg-background px-5 text-sm font-medium hover:bg-muted">
                Browse directory
              </Link>
            </div>
          </div>
        </section>

        <section id="pricing" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-20 sm:px-6">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-sm font-medium text-primary">Pricing</p>
            <h2 className="mt-2 text-balance text-3xl font-semibold tracking-tight">Simple monthly plans in Kenyan shillings</h2>
            <p className="mt-4 text-muted-foreground">Pay with M-Pesa or card. Cancel any time.</p>
          </div>
          <div className="mt-12">
            <PricingPlans />
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-4 pb-20 sm:px-6">
          <div className="flex flex-col items-start gap-6 rounded-3xl bg-primary px-8 py-12 text-primary-foreground md:flex-row md:items-center md:justify-between">
            <div className="max-w-xl">
              <h2 className="text-balance text-2xl font-semibold tracking-tight sm:text-3xl">Ready to fill your pipeline?</h2>
              <p className="mt-3 text-primary-foreground/80">Tell us about your team and we will set up your workspace with leads from your market.</p>
            </div>
            <Link href="/contact" className="inline-flex h-11 shrink-0 items-center gap-2 rounded-md bg-primary-foreground px-5 text-sm font-medium text-primary hover:opacity-90">
              Contact sales
              <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  )
}
