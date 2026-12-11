import Script from 'next/script'
import { MediaManager } from '@/components/media-manager'
import { LandingPage } from '@/components/marketing/landing-page'
import { createServerClient } from '@/lib/supabase/server'

export default async function Page() {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser().catch(() => ({ data: { user: null } }))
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
