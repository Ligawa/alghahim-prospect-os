import { MediaManager } from '@/components/media-manager'
import { LandingPage } from '@/components/marketing/landing-page'
import { createServerClient } from '@/lib/supabase/server'

export default async function Page() {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser().catch(() => ({ data: { user: null } }))
  return user ? <MediaManager /> : <LandingPage />
}
