import { NextResponse } from 'next/server'
import { authorizeWorkspace } from '@/lib/workspace-authorization'
import { normalizeSequenceName, validateSequenceName } from '@/lib/sequences'
import type { SupabaseClient } from '@supabase/supabase-js'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const SEQUENCE_STATUSES = new Set(['draft', 'active', 'paused'])

async function loadSequence(service: SupabaseClient, userId: string, id: string) {
  const { data } = await service
    .from('sequences')
    .select('id, name, description, status, workspace_id, created_at, updated_at')
    .eq('id', id)
    .eq('user_id', userId)
    .maybeSingle()
  return data ?? null
}

type EnrollmentRow = { id: string; lead_id: string; status: string; current_step: number; next_send_at: string | null; created_at: string }

/** Attach the saved-lead company name to each enrollment for display. */
async function withCompanies(service: SupabaseClient, userId: string, enrollments: EnrollmentRow[]) {
  if (!enrollments.length) return []
  const leadIds = [...new Set(enrollments.map((enrollment) => enrollment.lead_id))]
  const { data: leads } = await service.from('saved_leads').select('lead_id, company').eq('user_id', userId).in('lead_id', leadIds)
  const companyByLead = new Map(((leads ?? []) as { lead_id: string; company: string | null }[]).map((lead) => [lead.lead_id, lead.company]))
  return enrollments.map((enrollment) => ({ ...enrollment, company: companyByLead.get(enrollment.lead_id) ?? null }))
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const workspaceId = new URL(request.url).searchParams.get('workspaceId')?.trim() ?? ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })

  const auth = await authorizeWorkspace(workspaceId)
  if ('response' in auth) return auth.response

  try {
    const sequence = await loadSequence(auth.service, auth.user.id, id)
    if (!sequence) return NextResponse.json({ error: 'Sequence not found.' }, { status: 404 })

    const [stepsResult, enrollmentsResult, eventsResult] = await Promise.all([
      auth.service.from('sequence_steps').select('id, step_order, step_type, delay_days, subject, body, task_text, template_id, variant_b_subject, variant_b_body').eq('sequence_id', id).order('step_order', { ascending: true }),
      auth.service.from('sequence_enrollments').select('id, lead_id, status, current_step, next_send_at, created_at').eq('sequence_id', id).order('created_at', { ascending: false }).limit(200),
      auth.service.from('sequence_events').select('event_type, variant, detail, created_at').eq('sequence_id', id).order('created_at', { ascending: false }).limit(500),
    ])

    for (const [label, result] of [['sequence_steps', stepsResult], ['sequence_enrollments', enrollmentsResult], ['sequence_events', eventsResult]] as const) {
      if (result.error) {
        console.error(`[sequences] detail query failed: ${label}`, result.error)
        throw result.error
      }
    }
    const steps = stepsResult.data
    const enrollments = enrollmentsResult.data
    const events = eventsResult.data

    // Per-step summary: sends / opens / clicks / replies, split by A/B variant.
    const perStep = new Map<number, { sent: number; opened: number; clicked: number; replied: number; variants: { A: { sent: number; opened: number }; B: { sent: number; opened: number } } }>()
    for (const event of events ?? []) {
      const step = Number((event.detail as Record<string, unknown> | null)?.step ?? 0)
      if (!step) continue
      const entry = perStep.get(step) ?? { sent: 0, opened: 0, clicked: 0, replied: 0, variants: { A: { sent: 0, opened: 0 }, B: { sent: 0, opened: 0 } } }
      const variant = event.variant === 'B' ? 'B' : 'A'
      if (event.event_type === 'sent') { entry.sent++; entry.variants[variant].sent++ }
      if (event.event_type === 'opened') { entry.opened++; entry.variants[variant].opened++ }
      if (event.event_type === 'clicked') entry.clicked++
      if (event.event_type === 'replied') entry.replied++
      perStep.set(step, entry)
    }

    return NextResponse.json({
      sequence: {
        id: sequence.id,
        name: sequence.name,
        description: sequence.description,
        status: sequence.status,
        createdAt: sequence.created_at,
        updatedAt: sequence.updated_at,
      },
      steps: steps ?? [],
      // Company names for the enrollment list, from the user's saved leads.
      enrollments: await withCompanies(auth.service, auth.user.id, (enrollments ?? []) as EnrollmentRow[]),
      summary: Object.fromEntries(perStep),
      // Recent activity with skip/failure reasons, so a manual run that
      // sent nothing explains itself in the UI (11 Dec 2026 live test:
      // 0 sent, no reasons shown anywhere).
      recentEvents: (events ?? []).slice(0, 20).map((event) => {
        const detail = (event.detail ?? {}) as Record<string, unknown>
        return {
          eventType: event.event_type,
          step: Number(detail.step ?? 0) || null,
          channel: typeof detail.channel === 'string' ? detail.channel : null,
          reason: typeof detail.reason === 'string' ? detail.reason : null,
          failure: detail.failure === true,
          createdAt: event.created_at,
        }
      }),
    })
  } catch (reason) {
    console.error('[sequences] failed to load sequence', reason)
    return NextResponse.json({ error: 'The sequence could not be loaded.' }, { status: 500 })
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body: unknown = await request.json().catch(() => null)
  if (!isRecord(body)) return NextResponse.json({ error: 'Sequence details are required.' }, { status: 400 })
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId.trim() : ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })

  const patch: Record<string, string | null> = {}
  if (body.name !== undefined) {
    const nameError = validateSequenceName(body.name)
    if (nameError) return NextResponse.json({ error: nameError }, { status: 400 })
    patch.name = normalizeSequenceName(body.name as string)
  }
  if (body.description !== undefined) patch.description = typeof body.description === 'string' ? body.description.trim().slice(0, 500) || null : null
  if (body.status !== undefined) {
    if (typeof body.status !== 'string' || !SEQUENCE_STATUSES.has(body.status)) return NextResponse.json({ error: 'Choose draft, active or paused.' }, { status: 400 })
    patch.status = body.status
  }
  if (Object.keys(patch).length === 0) return NextResponse.json({ error: 'Nothing to update.' }, { status: 400 })

  const auth = await authorizeWorkspace(workspaceId, { write: true })
  if ('response' in auth) return auth.response

  try {
    const sequence = await loadSequence(auth.service, auth.user.id, id)
    if (!sequence) return NextResponse.json({ error: 'Sequence not found.' }, { status: 404 })
    const { data, error } = await auth.service
      .from('sequences')
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select('id, name, description, status, created_at, updated_at')
      .maybeSingle()
    if (error) return NextResponse.json({ error: 'The sequence could not be updated.' }, { status: 500 })
    return NextResponse.json({ sequence: data })
  } catch (reason) {
    console.error('[sequences] failed to update sequence', reason)
    return NextResponse.json({ error: 'The sequence could not be updated.' }, { status: 500 })
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const workspaceId = new URL(request.url).searchParams.get('workspaceId')?.trim() ?? ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })

  const auth = await authorizeWorkspace(workspaceId, { write: true })
  if ('response' in auth) return auth.response

  try {
    const sequence = await loadSequence(auth.service, auth.user.id, id)
    if (!sequence) return NextResponse.json({ error: 'Sequence not found.' }, { status: 404 })
    // Deleting a sequence removes its steps, enrollments and events only.
    // The prospects themselves are never deleted.
    const { error } = await auth.service.from('sequences').delete().eq('id', id)
    if (error) return NextResponse.json({ error: 'The sequence could not be deleted.' }, { status: 500 })
    return NextResponse.json({ deleted: true })
  } catch (reason) {
    console.error('[sequences] failed to delete sequence', reason)
    return NextResponse.json({ error: 'The sequence could not be deleted.' }, { status: 500 })
  }
}
