import { NextResponse } from 'next/server'
import { authorizeWorkspace } from '@/lib/workspace-authorization'
import { normalizeSequenceName, validateSequenceName, validateSteps, type SequenceStepInput } from '@/lib/sequences'
import { billingWriteGuard, getWorkspaceEntitlements, upgradeRequired } from '@/lib/entitlements'
import { payHeroBillingEnabled } from '@/lib/payhero-billing'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseSteps(value: unknown): SequenceStepInput[] {
  if (!Array.isArray(value)) return []
  return value.map((item) => {
    const step = (isRecord(item) ? item : {}) as Record<string, unknown>
    return {
      stepType: step.stepType as SequenceStepInput['stepType'],
      delayDays: typeof step.delayDays === 'number' ? step.delayDays : 0,
      subject: typeof step.subject === 'string' ? step.subject : null,
      body: typeof step.body === 'string' ? step.body : null,
      taskText: typeof step.taskText === 'string' ? step.taskText : null,
      templateId: typeof step.templateId === 'string' && step.templateId.trim() ? step.templateId.trim() : null,
      variantBSubject: typeof step.variantBSubject === 'string' ? step.variantBSubject : null,
      variantBBody: typeof step.variantBBody === 'string' ? step.variantBBody : null,
    }
  })
}

export async function GET(request: Request) {
  const workspaceId = new URL(request.url).searchParams.get('workspaceId')?.trim() ?? ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })

  const auth = await authorizeWorkspace(workspaceId)
  if ('response' in auth) return auth.response

  try {
    const { data: sequences, error } = await auth.service
      .from('sequences')
      .select('id, name, description, status, created_at, updated_at')
      .eq('user_id', auth.user.id)
      .order('updated_at', { ascending: false })
    if (error) return NextResponse.json({ error: 'Sequences could not be loaded.' }, { status: 500 })

    const ids = (sequences ?? []).map((sequence) => sequence.id as string)
    const stepCounts = new Map<string, number>()
    const enrollmentCounts = new Map<string, number>()
    if (ids.length) {
      const { data: steps } = await auth.service.from('sequence_steps').select('sequence_id').in('sequence_id', ids)
      for (const step of steps ?? []) stepCounts.set(step.sequence_id as string, (stepCounts.get(step.sequence_id as string) ?? 0) + 1)
      const { data: enrollments } = await auth.service.from('sequence_enrollments').select('sequence_id').in('sequence_id', ids)
      for (const enrollment of enrollments ?? []) enrollmentCounts.set(enrollment.sequence_id as string, (enrollmentCounts.get(enrollment.sequence_id as string) ?? 0) + 1)
    }

    return NextResponse.json({
      sequences: (sequences ?? []).map((sequence) => ({
        id: sequence.id,
        name: sequence.name,
        description: sequence.description,
        status: sequence.status,
        stepCount: stepCounts.get(sequence.id as string) ?? 0,
        enrollmentCount: enrollmentCounts.get(sequence.id as string) ?? 0,
        createdAt: sequence.created_at,
        updatedAt: sequence.updated_at,
      })),
    })
  } catch (reason) {
    console.error('[sequences] failed to load sequences', reason)
    return NextResponse.json({ error: 'Sequences could not be loaded.' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null)
  if (!isRecord(body)) return NextResponse.json({ error: 'Sequence details are required.' }, { status: 400 })

  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId.trim() : ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })
  const nameError = validateSequenceName(body.name)
  if (nameError) return NextResponse.json({ error: nameError }, { status: 400 })
  const steps = parseSteps(body.steps)
  // Steps may be added later from the sequence page, so an empty step list
  // is allowed at creation — only steps that were supplied are validated.
  const stepsError = steps.length ? validateSteps(steps) : null
  if (stepsError) return NextResponse.json({ error: stepsError }, { status: 400 })
  const description = typeof body.description === 'string' ? body.description.trim().slice(0, 500) : null

  const auth = await authorizeWorkspace(workspaceId, { write: true })
  if ('response' in auth) return auth.response

  const readOnly = await billingWriteGuard(auth.service, workspaceId)
  if (readOnly) return readOnly
  if (payHeroBillingEnabled()) {
    const plan = await getWorkspaceEntitlements(auth.service, workspaceId)
    if (plan.sequences !== null) {
      const { count } = await auth.service.from('sequences').select('id', { count: 'exact', head: true }).eq('workspace_id', workspaceId)
      if ((count ?? 0) >= plan.sequences) return upgradeRequired(`${plan.label} includes ${plan.sequences} sequence${plan.sequences === 1 ? '' : 's'} and this workspace has used them all.`)
    }
  }

  try {
    const { data: sequence, error } = await auth.service
      .from('sequences')
      .insert({ user_id: auth.user.id, workspace_id: workspaceId, name: normalizeSequenceName(body.name as string), description: description || null, status: 'draft' })
      .select('id, name, description, status, created_at, updated_at')
      .maybeSingle()
    if (error) return NextResponse.json({ error: 'The sequence could not be created.' }, { status: 500 })
    if (!sequence) return NextResponse.json({ error: 'The sequence could not be created.' }, { status: 500 })

    const { error: stepsError } = steps.length
      ? await auth.service.from('sequence_steps').insert(
          steps.map((step, index) => ({
            sequence_id: sequence.id,
            step_order: index + 1,
            step_type: step.stepType,
            delay_days: step.delayDays ?? 0,
            subject: step.subject ?? null,
            body: step.body ?? null,
            task_text: step.taskText ?? null,
            template_id: step.templateId ?? null,
            variant_b_subject: step.variantBSubject ?? null,
            variant_b_body: step.variantBBody ?? null,
          })),
        )
      : { error: null }
    if (stepsError) {
      await auth.service.from('sequences').delete().eq('id', sequence.id)
      return NextResponse.json({ error: 'The sequence steps could not be saved.' }, { status: 500 })
    }

    return NextResponse.json({ sequence: { ...sequence, stepCount: steps.length, enrollmentCount: 0 } }, { status: 201 })
  } catch (reason) {
    console.error('[sequences] failed to create sequence', reason)
    return NextResponse.json({ error: 'The sequence could not be created.' }, { status: 500 })
  }
}
