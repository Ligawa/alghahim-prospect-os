import { redirect } from 'next/navigation'
import { MediaManager } from '@/components/media-manager'
import { createServerClient } from '@/lib/supabase/server'

export default async function ProspectsPage() {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  return <MediaManager initialView="Prospects" />
}
