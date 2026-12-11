import { NextResponse } from 'next/server'
import { authorizeWorkspace } from '@/lib/workspace-authorization'
import { recordAuditEvent } from '@/lib/audit'
import {
  parseOnboardingState,
  planIsActive,
  type OnboardingSignals,
  type OnboardingState,
} from '@/lib/self-serve-onboarding'

/**
 * Self-serve onboarding progress (Wilson, 11 Dec 2026).
 *
 * GET returns live signals (so steps complete from real data) plus the
 * persisted manual state. Persistence lives in onboarding_progress
 * (migration 202612110011, file-only until Wilson applies it); before
 * that the API reports storage:'local' and the client falls back to
 * local storage — the flow works either way, progress just follows
 * the user across devices once the table exists.
 */

type CountResult = { count: number | null; error: unknown }

async function countRows(query: PromiseLike<CountResult>): Promise<number> {
  try {
    const { count, error } = await query
    return error ? 0 : (count ?? 0)
  } catch {
    return 0
  }
}

function tableMissing(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    /onboarding_progress/.test(error.message ?? '')
  )
}

export async function GET(request: Request) {
  const workspaceId = new URL(request.url).searchParams.get('workspaceId')?.trim() ?? ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })
  const auth = await authorizeWorkspace(workspaceId)
  if ('response' in auth) return auth.response
  const { service, user } = auth

  const [workspace, subscription, savedProspects, lists, sequences, templates, members, bookingPages, smtp, oauth, persisted] =
    await Promise.all([
      service
        .from('workspaces')
        .select('description, offer, audience, live_chat_enabled')
        .eq('id', workspaceId)
        .maybeSingle()
        .then((r) => r.data, () => null),
      service
        .from('workspace_subscriptions')
        .select('plan, status')
        .eq('workspace_id', workspaceId)
        .maybeSingle()
        .then((r) => r.data, () => null),
      countRows(service.from('saved_leads').select('id', { count: 'exact', head: true }).eq('user_id', user.id)),
      countRows(service.from('prospect_lists').select('id', { count: 'exact', head: true }).eq('user_id', user.id)),
      countRows(service.from('sequences').select('id', { count: 'exact', head: true }).eq('workspace_id', workspaceId)),
      countRows(service.from('sequence_templates').select('id', { count: 'exact', head: true }).eq('user_id', user.id)),
      countRows(service.from('workspace_members').select('user_id', { count: 'exact', head: true }).eq('workspace_id', workspaceId)),
      countRows(service.from('meeting_booking_pages').select('id', { count: 'exact', head: true }).eq('workspace_id', workspaceId)),
      countRows(service.from('workspace_smtp_settings').select('workspace_id', { count: 'exact', head: true }).eq('workspace_id', workspaceId)),
      countRows(service.from('workspace_oauth_connections').select('id', { count: 'exact', head: true }).eq('workspace_id', workspaceId)),
      service
        .from('onboarding_progress')
        .select('state, updated_at')
        .eq('workspace_id', workspaceId)
        .eq('user_id', user.id)
        .maybeSingle()
        .then(
          (r) => r,
          () => ({ data: null, error: { code: '42P01', message: 'onboarding_progress' } }),
        ),
    ])

  const signals: OnboardingSignals = {
    workspaceProfileComplete: Boolean(
      workspace?.description?.trim() && workspace?.offer?.trim() && workspace?.audience?.trim(),
    ),
    planActive: planIsActive(subscription?.status),
    planLabel: subscription?.plan ? String(subscription.plan) : null,
    savedProspects,
    lists,
    sequences,
    templates,
    emailConnected: smtp > 0 || oauth > 0,
    teamMembers: members,
    bookingPages,
    liveChatEnabled: workspace?.live_chat_enabled === true,
  }

  const storage = tableMissing(persisted.error as { code?: string; message?: string } | null)
    ? 'local'
    : 'server'
  const state: OnboardingState | null =
    storage === 'server' && persisted.data ? parseOnboardingState(persisted.data.state) : null

  return NextResponse.json({ signals, state, storage })
}

export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null)
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Onboarding progress is required.' }, { status: 400 })
  }
  const record = body as Record<string, unknown>
  const workspaceId = typeof record.workspaceId === 'string' ? record.workspaceId.trim() : ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })
  const auth = await authorizeWorkspace(workspaceId, { write: true })
  if ('response' in auth) return auth.response

  const state = parseOnboardingState(record.state)
  const { error } = await auth.service.from('onboarding_progress').upsert(
    {
      workspace_id: workspaceId,
      user_id: auth.user.id,
      state,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'workspace_id,user_id' },
  )
  if (error) {
    if (tableMissing(error)) {
      // Pre-migration: client keeps progress in local storage.
      return NextResponse.json({ ok: true, storage: 'local', state })
    }
    return NextResponse.json({ error: 'Progress could not be saved.' }, { status: 500 })
  }
  await recordAuditEvent(auth.service, {
    actorId: auth.user.id,
    workspaceId,
    eventType: 'onboarding_progress_saved',
    metadata: { manualDone: state.manualDone, sampleData: state.sampleData, completedAt: state.completedAt },
  })
  return NextResponse.json({ ok: true, storage: 'server', state })
}
