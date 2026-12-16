import { NextRequest, NextResponse } from 'next/server'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { isUuid } from '@/lib/uuid'

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const supabase = await createServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Sign in to record searches.' }, { status: 401 })
    const workspaceId = String(body.workspaceId ?? '').trim()
    const query = String(body.query ?? '').trim()
    const location = String(body.location ?? '').trim()
    const leadIds = Array.isArray(body.leadIds) ? body.leadIds.filter((id: unknown): id is string => typeof id === 'string').slice(0, 60) : []
    if (!workspaceId || !query || !location || !leadIds.length) return NextResponse.json({ error: 'Workspace, search, location, and results are required.' }, { status: 400 })
    const { data: membership } = await supabase.from('workspace_members').select('role').eq('workspace_id', workspaceId).eq('user_id', user.id).maybeSingle()
    if (!membership) return NextResponse.json({ error: 'You do not have access to this workspace.' }, { status: 403 })
    // Search results carry place ids (`east-africa:<key>`, Google ids);
    // prospect_discoveries.lead_id is a leads.id UUID, so inserting a
    // place id fails (22P02) and no discovery was ever recorded.
    // Resolve place ids to their persisted leads rows first.
    const uuidIds = leadIds.filter(isUuid)
    const placeIds = leadIds.filter((id: string) => !isUuid(id))
    let resolvedIds = uuidIds
    if (placeIds.length) {
      const { data: leadRows, error: leadError } = await createServiceClient()
        .from('leads').select('id').in('place_id', placeIds)
      if (leadError) throw leadError
      resolvedIds = [...uuidIds, ...(leadRows ?? []).map((row) => row.id as string)]
    }
    resolvedIds = [...new Set(resolvedIds)]
    if (!resolvedIds.length) return NextResponse.json({ recorded: 0 })
    const { error } = await supabase.from('prospect_discoveries').upsert(resolvedIds.map((leadId: string) => ({ user_id: user.id, workspace_id: workspaceId, lead_id: leadId, search_query: query, search_location: location })), { onConflict: 'user_id,workspace_id,lead_id', ignoreDuplicates: true })
    if (error) throw error
    return NextResponse.json({ recorded: resolvedIds.length })
  } catch (error) {
    console.error('[v0] record prospect discovery failed', error)
    return NextResponse.json({ error: 'Unable to record this search.' }, { status: 500 })
  }
}

export async function GET(request: NextRequest) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in to view discoveries.' }, { status: 401 })
  const workspaceId = request.nextUrl.searchParams.get('workspaceId')
  if (!workspaceId) return NextResponse.json({ error: 'Workspace is required.' }, { status: 400 })
  const { data, error } = await supabase.from('prospect_discoveries').select('lead_id, search_query, search_location, created_at').eq('user_id', user.id).eq('workspace_id', workspaceId).order('created_at', { ascending: false }).limit(200)
  if (error) return NextResponse.json({ error: 'Unable to load discoveries.' }, { status: 500 })
  return NextResponse.json({ discoveries: data ?? [] })
}
