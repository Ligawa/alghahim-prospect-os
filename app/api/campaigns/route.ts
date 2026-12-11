import { NextResponse } from 'next/server'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { billingWriteGuard, getWorkspaceEntitlements, upgradeRequired } from '@/lib/entitlements'
import { reconcileCampaigns, type SequenceSummary } from '@/lib/campaign-sequence-reconcile'

export async function GET() {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 })
  const { data: memberships, error: membershipError } = await supabase.from('workspace_members').select('workspace_id').eq('user_id', user.id)
  if (membershipError) return NextResponse.json({ error: membershipError.message }, { status: 500 })
  const workspaceIds = (memberships ?? []).map((membership) => membership.workspace_id)
  const { data, error } = await supabase.from('campaigns').select('id, workspace_id, name, status, channel, description, created_at, updated_at, campaign_steps(id, step_order, delay_days, subject, body, send_window_start, send_window_end), campaign_enrollments(id, lead_id, status, current_step, next_send_at)').in('workspace_id', workspaceIds.length ? workspaceIds : ['00000000-0000-0000-0000-000000000000']).order('updated_at', { ascending: false })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  // Sequences are the source of truth for sequence outreach: annotate a
  // same-named campaign mirror with the sequence's real figures so the
  // two views never contradict each other.
  const service = createServiceClient()
  const { data: sequenceRows } = await service
    .from('sequences')
    .select('id, name, workspace_id, status, description, created_at, updated_at')
    .eq('user_id', user.id)
    .in('workspace_id', workspaceIds.length ? workspaceIds : ['00000000-0000-0000-0000-000000000000'])
  const sequenceIds = (sequenceRows ?? []).map((row) => row.id as string)
  const enrolled = new Map<string, number>()
  const sent = new Map<string, number>()
  const steps = new Map<string, number>()
  if (sequenceIds.length) {
    const [{ data: enrollments }, { data: events }, { data: stepRows }] = await Promise.all([
      service.from('sequence_enrollments').select('sequence_id').in('sequence_id', sequenceIds),
      service.from('sequence_events').select('sequence_id, event_type').in('sequence_id', sequenceIds).eq('event_type', 'sent'),
      service.from('sequence_steps').select('sequence_id').in('sequence_id', sequenceIds),
    ])
    for (const row of stepRows ?? []) steps.set(row.sequence_id as string, (steps.get(row.sequence_id as string) ?? 0) + 1)
    for (const row of enrollments ?? []) enrolled.set(row.sequence_id as string, (enrolled.get(row.sequence_id as string) ?? 0) + 1)
    for (const row of events ?? []) sent.set(row.sequence_id as string, (sent.get(row.sequence_id as string) ?? 0) + 1)
  }
  const summaries: SequenceSummary[] = (sequenceRows ?? []).map((row) => ({
    id: row.id as string,
    name: row.name as string,
    workspace_id: row.workspace_id as string | null,
    status: row.status as string,
    enrolled: enrolled.get(row.id as string) ?? 0,
    sent: sent.get(row.id as string) ?? 0,
    steps: steps.get(row.id as string) ?? 0,
    description: (row.description as string | null) ?? null,
    created_at: (row.created_at as string | null) ?? null,
    updated_at: (row.updated_at as string | null) ?? null,
  }))
  return NextResponse.json({ campaigns: reconcileCampaigns(data ?? [], summaries) })
}

export async function POST(request: Request) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 })
  const body = await request.json()
  if (!body.workspaceId || !body.name || !Array.isArray(body.steps) || body.steps.length === 0) return NextResponse.json({ error: 'Workspace, campaign name, and at least one email step are required.' }, { status: 400 })
  const { data: membership } = await supabase.from('workspace_members').select('workspace_id').eq('workspace_id', body.workspaceId).eq('user_id', user.id).maybeSingle()
  if (!membership) return NextResponse.json({ error: 'You do not have access to this workspace.' }, { status: 403 })
  const readOnly = await billingWriteGuard(createServiceClient(), body.workspaceId)
  if (readOnly) return readOnly
  const channel = body.channel === 'sms' ? 'sms' : 'email'
  if (channel === 'sms' && !(await getWorkspaceEntitlements(createServiceClient(), body.workspaceId)).sms) return upgradeRequired('SMS campaigns are available on Growth and Professional.')
  if (channel === 'sms') {
    const tooLong = body.steps.some((step: { body?: string }) => String(step.body ?? '').trim().length > 459)
    const empty = body.steps.some((step: { body?: string }) => !String(step.body ?? '').trim())
    if (empty) return NextResponse.json({ error: 'Every SMS step needs message text.' }, { status: 400 })
    if (tooLong) return NextResponse.json({ error: 'SMS messages must be 459 characters or fewer.' }, { status: 400 })
  }
  const { data: campaign, error } = await supabase.from('campaigns').insert({ workspace_id: body.workspaceId, user_id: user.id, name: String(body.name).trim(), description: body.description ?? null, status: 'draft', channel }).select('id, workspace_id, name, status, channel, description, created_at').single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  const steps = body.steps.map((step: { subject?: string; body?: string; delayDays?: number }, index: number) => ({ campaign_id: campaign.id, step_order: index + 1, delay_days: Math.max(0, Number(step.delayDays ?? 0)), subject: String(step.subject ?? '').trim(), body: String(step.body ?? '').trim() }))
  const { error: stepsError } = await supabase.from('campaign_steps').insert(steps)
  if (stepsError) { await supabase.from('campaigns').delete().eq('id', campaign.id); return NextResponse.json({ error: stepsError.message }, { status: 500 }) }
  return NextResponse.json({ campaign: { ...campaign, steps } }, { status: 201 })
}

export async function PATCH(request: Request) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 })
  const body = await request.json()
  if (!body.id || !['draft', 'active', 'paused', 'completed', 'archived'].includes(body.status)) return NextResponse.json({ error: 'Campaign id and valid status are required.' }, { status: 400 })
  const { data, error } = await supabase.from('campaigns').update({ status: body.status, updated_at: new Date().toISOString() }).eq('id', body.id).eq('user_id', user.id).select('id, name, status, updated_at').maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!data) return NextResponse.json({ error: 'Campaign not found.' }, { status: 404 })
  return NextResponse.json({ campaign: data })
}
