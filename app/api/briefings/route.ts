import { NextResponse } from 'next/server'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { getWorkspaceEntitlements, upgradeRequired } from '@/lib/entitlements'

export async function POST(request: Request) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 })
  const body = await request.json()
  if (!body.workspaceId || !body.briefing?.title || !Array.isArray(body.briefing?.sections)) return NextResponse.json({ error: 'A complete briefing is required.' }, { status: 400 })
  if (!(await getWorkspaceEntitlements(createServiceClient(), body.workspaceId)).briefings) return upgradeRequired('Daily AI briefings are available on Growth and Professional.')
  if (body.briefing.actionItems && !Array.isArray(body.briefing.actionItems)) return NextResponse.json({ error: 'Briefing action items must be an array.' }, { status: 400 })
  const { data, error } = await supabase.from('briefings').upsert({ workspace_id: body.workspaceId, briefing_date: body.date ?? new Date().toISOString().slice(0, 10), title: String(body.briefing.title), sections: body.briefing.sections, action_items: body.briefing.actionItems ?? [], source_snapshot: body.sourceSnapshot ?? {}, ai_model: body.model ?? null, created_by: user.id }, { onConflict: 'workspace_id,briefing_date' }).select().single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ briefing: data }, { status: 201 })
}

export async function GET(request: Request) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 })
  const url = new URL(request.url)
  const workspaceId = url.searchParams.get('workspaceId')
  if (!workspaceId) return NextResponse.json({ error: 'Workspace is required.' }, { status: 400 })
  const { data, error } = await supabase.from('briefings').select('id, workspace_id, briefing_date, title, sections, action_items, source_snapshot, ai_model, created_at').eq('workspace_id', workspaceId).order('briefing_date', { ascending: false }).limit(30)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ briefings: data ?? [] })
}
