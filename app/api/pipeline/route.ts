import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { authorizeWorkspace } from '@/lib/workspace-authorization'
import { outcomeLeadIdCandidates, withProbabilityFallback, writeLeadOutcome } from '@/lib/lead-outcomes'
import { activityWarning, recordActivityEvent } from '@/lib/activity-events'
import { emitWorkflowEvent } from '@/lib/workflows'

const STAGES = new Set(['new', 'contacted', 'qualified', 'proposal', 'negotiation', 'won', 'lost'])

type OutcomeRow = { lead_id: string; stage: string; deal_value: number | null; probability?: number | null; next_action: string | null; next_action_at: string | null; updated_at: string }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

async function crmAccessError(service: Awaited<ReturnType<typeof createServerClient>>, workspaceId: string) {
  const { data: workspace, error } = await service.from('workspaces').select('crm_enabled').eq('id', workspaceId).maybeSingle()
  if (error) {
    console.error('[pipeline] workspace module lookup failed', error)
    const schemaMissing = error.code === '42703' || error.code === 'PGRST204'
    return NextResponse.json({
      error: schemaMissing
        ? 'CRM module settings are not set up yet. Apply the optional CRM foundation migration, then reload.'
        : 'Workspace CRM settings could not be loaded.',
    }, { status: schemaMissing ? 503 : 500 })
  }
  if (!workspace) return NextResponse.json({ error: 'Workspace not found.' }, { status: 404 })
  if (workspace.crm_enabled === false) return NextResponse.json({ error: 'Enable CRM for this workspace to manage its pipeline.' }, { status: 403 })
  return null
}

export async function GET(request: Request) {
  const workspaceId = new URL(request.url).searchParams.get('workspaceId')?.trim() ?? ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })
  const auth = await authorizeWorkspace(workspaceId)
  if ('response' in auth) return auth.response
  const moduleError = await crmAccessError(auth.service, workspaceId)
  if (moduleError) return moduleError
  const user = auth.user
  const [{ data: outcomes }, { data: tasks }, { data: scores }] = await Promise.all([
    // `probability` only exists once migration 202612110001 has applied;
    // fall back to the same query without it when it does not (see
    // lib/lead-outcomes.ts — the missing column must not fail the route).
    withProbabilityFallback<OutcomeRow[]>({
      with: () => auth.service.from('lead_outcomes').select('lead_id, stage, deal_value, probability, next_action, next_action_at, updated_at').eq('user_id', user.id).order('next_action_at', { ascending: true, nullsFirst: false }),
      without: () => auth.service.from('lead_outcomes').select('lead_id, stage, deal_value, next_action, next_action_at, updated_at').eq('user_id', user.id).order('next_action_at', { ascending: true, nullsFirst: false }),
    }),
    auth.service.from('tasks').select('id, lead_id, title, status, priority, due_at').eq('assigned_to', user.id).not('status', 'in', '(completed,done)').order('due_at', { ascending: true }).limit(50),
    auth.service.from('lead_scores').select('lead_id, score, qualification, reasons').eq('user_id', user.id).order('score', { ascending: false }).limit(50),
  ])
  const nextActions = (outcomes ?? []).filter((item) => item.next_action || item.next_action_at).slice(0, 20)
  return NextResponse.json({ nextActions, tasks: tasks ?? [], scores: scores ?? [] })
}

export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null)
  if (!isRecord(body)) return NextResponse.json({ error: 'Pipeline details are required.' }, { status: 400 })
  const input = body
  const workspaceId = typeof input.workspaceId === 'string' ? input.workspaceId.trim() : ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })
  const auth = await authorizeWorkspace(workspaceId, { write: true })
  if ('response' in auth) return auth.response
  const moduleError = await crmAccessError(auth.service, workspaceId)
  if (moduleError) return moduleError
  const user = auth.user
  const dealValue = input.dealValue == null ? null : Number(input.dealValue)
  const probability = input.probability == null ? null : Number(input.probability)
  if (typeof input.leadId !== 'string' || !input.leadId) return NextResponse.json({ error: 'Lead id is required.' }, { status: 400 })
  if (typeof input.stage !== 'string' || !STAGES.has(input.stage)) return NextResponse.json({ error: 'Choose a valid pipeline stage.' }, { status: 400 })
  if (dealValue !== null && (!Number.isFinite(dealValue) || dealValue < 0)) return NextResponse.json({ error: 'Deal value must be zero or more.' }, { status: 400 })
  if (probability !== null && (!Number.isFinite(probability) || probability < 0 || probability > 100)) return NextResponse.json({ error: 'Probability must be between 0 and 100.' }, { status: 400 })
  if (input.nextAction != null && typeof input.nextAction !== 'string') return NextResponse.json({ error: 'Next action must be text.' }, { status: 400 })
  if (input.nextActionAt != null && (typeof input.nextActionAt !== 'string' || !Number.isFinite(Date.parse(input.nextActionAt)))) {
    return NextResponse.json({ error: 'Next action date is invalid.' }, { status: 400 })
  }
  const { data: savedLead, error: savedLeadError } = await auth.service.from('saved_leads').select('id, lead_id').eq('user_id', user.id).eq('lead_id', input.leadId).maybeSingle()
  if (savedLeadError) return NextResponse.json({ error: 'Could not verify this prospect belongs to your CRM.' }, { status: 500 })
  if (!savedLead) return NextResponse.json({ error: 'Save this prospect to your workspace before adding it to the pipeline.' }, { status: 404 })
  // The outcome row may be keyed by either id convention (see
  // lib/lead-outcomes.ts); look under both so the previous stage and
  // any entered deal value survive a board move that sends neither.
  const { data: previousOutcome } = await auth.service.from('lead_outcomes').select('stage, deal_value').eq('user_id', user.id).in('lead_id', outcomeLeadIdCandidates(input.leadId, savedLead.id)).limit(1).maybeSingle()
  const previousStage = previousOutcome?.stage ?? 'new'
  const basePayload = { stage: input.stage, deal_value: dealValue ?? previousOutcome?.deal_value ?? 0 }
  const { data, error } = await writeLeadOutcome(auth.service as never, {
    leadId: input.leadId,
    savedLeadRowId: savedLead.id,
    userId: user.id,
    stage: input.stage,
    dealValue: basePayload.deal_value,
    probability,
    source: typeof input.source === 'string' ? input.source : null,
    nextAction: input.nextAction ?? null,
    nextActionAt: input.nextActionAt ?? null,
    lostReason: typeof input.lostReason === 'string' ? input.lostReason : null,
  })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  const activity = await recordActivityEvent(auth.service, { leadId: input.leadId, savedLeadRowId: savedLead.id, workspaceId, eventType: 'pipeline_updated', summary: `Pipeline moved to ${basePayload.stage}`, actorId: user.id, details: { stage: basePayload.stage, deal_value: basePayload.deal_value } })
  // Phase 3 §3.1 workflow triggers. Rules enrol/notify/create tasks;
  // they never email the prospect. Emission never fails the stage move.
  if (previousStage !== basePayload.stage) {
    await emitWorkflowEvent(auth.service, { trigger: 'prospect_stage_changed', workspaceId, userId: user.id, leadId: input.leadId, stage: basePayload.stage, previousStage })
    if (basePayload.stage === 'won' || basePayload.stage === 'lost') {
      await emitWorkflowEvent(auth.service, { trigger: basePayload.stage === 'won' ? 'deal_won' : 'deal_lost', workspaceId, userId: user.id, leadId: input.leadId, stage: basePayload.stage, previousStage })
    }
  }
  return NextResponse.json({ outcome: data ? { ...data, lead_id: input.leadId } : data, activityWarning: activityWarning(activity) })
}
