import type { Metadata } from 'next'
import Script from 'next/script'
import { MediaManager } from '@/components/media-manager'
import { LandingPage } from '@/components/marketing/landing-page'
import { createServerClient } from '@/lib/supabase/server'
import { resolveSessionUser } from '@/lib/session-user'

export const metadata: Metadata = {
  title: 'Prospect OS | Find East African business customers and manage your pipeline',
  description:
    'Search 150,000+ East African business records across Kenya, Uganda, Tanzania, Rwanda, Ethiopia, South Sudan and Burundi. Save prospects, prepare outreach, book meetings and manage your pipeline. Start a free 4-week pilot.',
  alternates: { canonical: 'https://prospect.alghahim.co.ke/' },
  openGraph: {
    title: 'Prospect OS by Alghahim Africa',
    description:
      'Find the businesses. Work the follow-up. Win the account. Prospecting and CRM built for East African sales teams.',
    url: 'https://prospect.alghahim.co.ke/',
    siteName: 'Alghahim Prospect OS',
    type: 'website',
    images: [
      {
        url: 'https://prospect.alghahim.co.ke/images/prospect-os-prospecting.svg',
        width: 1280,
        height: 548,
        alt: 'Prospect OS prospecting workspace',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Prospect OS by Alghahim Africa',
    description: 'Search 150,000+ East African businesses and manage every follow-up in one workspace.',
    images: ['https://prospect.alghahim.co.ke/images/prospect-os-prospecting.svg'],
  },
}

export default async function Page() {
  const supabase = await createServerClient()
  const user = await resolveSessionUser(supabase.auth)
  if (user) return <MediaManager />
  // Support chat on the public homepage, bottom-left (Wilson, 11 Dec
  // 2026). Renders nothing until live chat is enabled with a named
  // answerer in Settings — the existing gate is respected.
  return (
    <>
      <LandingPage />
      <Script
        src="/live-chat-widget.js"
        data-workspace-id="64943b85-cf2a-429d-a082-1dda6d89cc02"
        data-position="left"
        strategy="lazyOnload"
      />
    </>
  )
}
