import { MediaManager } from '@/components/media-manager'
import { LandingPage } from '@/components/marketing/landing-page'
import { createServerClient } from '@/lib/supabase/server'

export default async function TaskPage({ params }: { params: Promise<{ id: string }> }) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser().catch(() => ({ data: { user: null } }))
  if (!user) return <LandingPage />
  const { id } = await params
  return <MediaManager taskId={id} />
}
