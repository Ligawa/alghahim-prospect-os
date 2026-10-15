import type { Metadata } from 'next'
import { Mail, Clock, MapPin } from 'lucide-react'
import { SiteHeader } from '@/components/marketing/site-header'
import { SiteFooter } from '@/components/marketing/site-footer'
import { ContactForm } from '@/components/marketing/contact-form'
import { PLANS } from '@/lib/paystack'

export const metadata: Metadata = {
  title: 'Contact sales | Alghahim Prospect OS',
  description: 'Talk to the Alghahim sales team about setting up Prospect OS for your business.',
}

const planOptions = [
  ...Object.values(PLANS).map((plan) => ({ value: plan.key, label: plan.name })),
  { value: 'enterprise', label: 'Enterprise' },
  { value: 'not-sure', label: 'Not sure yet' },
]

type ContactSearchParams = { plan?: string; name?: string; email?: string; company?: string; phone?: string; message?: string }

export default async function ContactPage({ searchParams }: { searchParams: Promise<ContactSearchParams> }) {
  const { plan, name, email, company, phone, message } = await searchParams
  const defaultPlan = planOptions.some((option) => option.value === plan) ? plan! : 'not-sure'
  const prefill = { name, email, company, phone, message }

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <SiteHeader />
      <main className="flex-1">
        <div className="mx-auto grid max-w-6xl gap-12 px-4 py-16 sm:px-6 lg:grid-cols-[1fr_1.4fr] lg:py-20">
          <div>
            <h1 className="text-balance text-4xl font-semibold tracking-tight">Talk to our sales team</h1>
            <p className="mt-4 text-pretty text-lg leading-relaxed text-muted-foreground">
              Tell us about your business and we&apos;ll show you how Prospect OS can fill your pipeline. We&apos;ll set up your workspace with leads from your market.
            </p>
            <ul className="mt-10 flex flex-col gap-6 text-sm">
              <li className="flex gap-3">
                <Mail aria-hidden="true" className="mt-0.5 size-5 text-primary" />
                <div>
                  <p className="font-medium">Email</p>
                  <a href="mailto:info@alghahim.co.ke" className="text-muted-foreground hover:text-foreground">info@alghahim.co.ke</a>
                </div>
              </li>
              <li className="flex gap-3">
                <Clock aria-hidden="true" className="mt-0.5 size-5 text-primary" />
                <div>
                  <p className="font-medium">Response time</p>
                  <p className="text-muted-foreground">Within one business day</p>
                </div>
              </li>
              <li className="flex gap-3">
                <MapPin aria-hidden="true" className="mt-0.5 size-5 text-primary" />
                <div>
                  <p className="font-medium">Serving</p>
                  <p className="text-muted-foreground">Kenya, Uganda and wider East Africa</p>
                </div>
              </li>
            </ul>
          </div>
          <ContactForm key={JSON.stringify(prefill)} planOptions={planOptions} defaultPlan={defaultPlan} prefill={prefill} />
        </div>
      </main>
      <SiteFooter />
    </div>
  )
}
