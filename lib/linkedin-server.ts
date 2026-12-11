import { NextResponse } from 'next/server'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { isMissingTableError } from '@/lib/linkedin-integration'

/** Any workspace member may connect their OWN LinkedIn (per-user). */
export async function authorizeLinkedInUser(workspaceId: string | null) {
  if (!workspaceId) return { response: NextResponse.json({ error: 'Choose a workspace first.' }, { status: 400 }) }
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { response: NextResponse.json({ error: 'Sign in required.' }, { status: 401 }) }
  const service = createServiceClient()
  const { data: membership } = await service.from('workspace_members').select('role').eq('workspace_id', workspaceId).eq('user_id', user.id).maybeSingle()
  if (!membership) return { response: NextResponse.json({ error: 'You do not have access to this workspace.' }, { status: 403 }) }
  return { user, service, role: membership.role as string }
}

export const LINKEDIN_ROW_COLUMNS = 'external_id, display_name, email, picture_url, token_expires_at, scopes, created_at, updated_at'

export async function findUserLinkedIn(service: ReturnType<typeof createServiceClient>, workspaceId: string, userId: string) {
  const { data, error } = await service.from('user_linkedin_connections').select(LINKEDIN_ROW_COLUMNS).eq('workspace_id', workspaceId).eq('user_id', userId).maybeSingle()
  return { row: data ?? null, migrationRequired: isMissingTableError(error), error }
}
