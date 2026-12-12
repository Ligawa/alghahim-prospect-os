import type { Metadata } from 'next'
import Link from 'next/link'
import { SiteHeader } from '@/components/marketing/site-header'
import { SiteFooter } from '@/components/marketing/site-footer'
import { PricingPlans } from '@/components/marketing/pricing-plans'

export const metadata: Metadata = {
  title: 'Pricing | Alghahim Prospect OS',
  description:
    'Prospect OS plans in Kenyan shillings: Starter KES 1,499, Growth KES 2,999 and Professional KES 5,999 per seat (per team member) for 30 days, with 20% founding discount for the first 3 months and a free 4-week pilot. Pay by M-Pesa.',
  alternates: { canonical: 'https://prospect.alghahim.co.ke/pricing' },
  openGraph: {
    title: 'Pricing | Alghahim Prospect OS',
    description: 'Start with a free 4-week pilot, then pay by M-Pesa. Founding offer: 20% off your first 3 months.',
    url: 'https://prospect.alghahim.co.ke/pricing',
    siteName: 'Alghahim Prospect OS',
    type: 'website',
  },
}

const faqs = [
  { q: 'How do I pay?', a: 'Plans are billed every 30 days per seat (per team member) in KES. Create your account, then pay by M-Pesa in Settings > Billing — on each due date we send a prompt to your phone and you approve it with your PIN. You get a 2-day grace period after the due date before access is suspended; paying restores access immediately.' },
  { q: 'Can I change plans later?', a: 'Yes. Workspace admins can upgrade, downgrade or cancel from the Billing page at any time.' },
  { q: 'Do you help with setup?', a: 'Every plan includes onboarding. Our team helps you import leads and connect your email and SMS sender.' },
  { q: 'Is SMS included?', a: 'SMS campaigns to Kenyan numbers are included from the Growth plan. Message delivery costs are billed by your Bird account.' },
]

export default function PricingPage() {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <SiteHeader />
      <main className="flex-1">
        <section className="mx-auto max-w-6xl px-4 pb-16 pt-16 sm:px-6 lg:pt-20">
          <div className="mx-auto max-w-2xl text-center">
            <h1 className="text-balance text-4xl font-semibold tracking-tight sm:text-5xl">Pricing that grows with your team</h1>
            <p className="mt-4 text-pretty text-lg text-muted-foreground">Monthly plans per seat (per team member) in Kenyan shillings. Start with a free 4-week pilot, then pay by M-Pesa — you approve every payment on your phone.</p>
          </div>
          <div className="mt-14">
            <PricingPlans />
          </div>
        </section>
        <section className="mx-auto max-w-3xl px-4 pb-20 sm:px-6">
          <h2 className="text-2xl font-semibold tracking-tight">Frequently asked questions</h2>
          <dl className="mt-8 divide-y divide-border border-y border-border">
            {faqs.map((faq) => (
              <div key={faq.q} className="py-5">
                <dt className="font-medium">{faq.q}</dt>
                <dd className="mt-2 text-sm leading-relaxed text-muted-foreground">{faq.a}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-8 text-sm text-muted-foreground">
            Have another question?{' '}
            <Link href="/contact" className="font-medium text-primary hover:underline">Contact our sales team</Link>
          </p>
        </section>
      </main>
      <SiteFooter />
    </div>
  )
}
