import type { Metadata } from 'next'
import { BadgeCheck, Search, ShieldCheck } from 'lucide-react'
import { SiteHeader } from '@/components/marketing/site-header'
import { SiteFooter } from '@/components/marketing/site-footer'
import { ListingForm } from '@/components/marketing/listing-form'

export const metadata: Metadata = {
  title: 'List your business | Alghahim Prospect OS',
  description: 'Add your business to the Alghahim directory for free and get discovered by sales teams across East Africa.',
}

const benefits = [
  { icon: Search, title: 'Get discovered', body: 'Appear in lead search alongside Google Maps results when teams look for businesses like yours.' },
  { icon: BadgeCheck, title: 'Your details, your way', body: 'Share the email, phone and description you want buyers to see, instead of outdated map data.' },
  { icon: ShieldCheck, title: 'Reviewed by our team', body: 'Every listing is checked before it goes live, and only businesses that opt in are listed.' },
]

export default function JoinDirectoryPage() {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <SiteHeader />
      <main className="mx-auto grid w-full max-w-6xl flex-1 gap-12 px-4 py-16 sm:px-6 lg:grid-cols-[2fr_3fr]">
        <div>
          <p className="text-sm font-medium text-primary">Business directory</p>
          <h1 className="mt-2 text-balance text-4xl font-semibold tracking-tight">List your business for free</h1>
          <p className="mt-4 text-pretty leading-relaxed text-muted-foreground">Not on Google Maps, or your listing is out of date? Add your profile so suppliers and partners can find and reach you directly.</p>
          <ul className="mt-10 flex flex-col gap-6">
            {benefits.map(({ icon: Icon, title, body }) => (
              <li key={title} className="flex gap-4">
                <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg bg-secondary text-primary">
                  <Icon aria-hidden="true" className="size-5" />
                </span>
                <div>
                  <h2 className="font-semibold">{title}</h2>
                  <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{body}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <ListingForm />
      </main>
      <SiteFooter />
    </div>
  )
}
