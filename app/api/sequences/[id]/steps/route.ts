import { NextResponse } from 'next/server'
import { authorizeWorkspace } from '@/lib/workspace-authorization'
import { validateStep, type SequenceStepInput } from '@/lib/sequences'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body: unknown = await request.json().catch(() => null)
  if (!isRecord(body)) return NextResponse.json({ error: 'Step details are required.' }, { status: 400 })
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId.trim() : ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })

  const step: SequenceStepInput = {
    stepType: body.stepType as SequenceStepInput['stepType'],
    delayDays: typeof body.delayDays === 'number' ? body.delayDays : 0,
    subject: typeof body.subject === 'string' ? body.subject : null,
    body: typeof body.body === 'string' ? body.body : null,
    taskText: typeof body.taskText === 'string' ? body.taskText : null,
    templateId: typeof body.templateId === 'string' && body.templateId.trim() ? body.templateId.trim() : null,
    variantBSubject: typeof body.variantBSubject === 'string' ? body.variantBSubject : null,
    variantBBody: typeof body.variantBBody === 'string' ? body.variantBBody : null,
  }
  const stepError = validateStep(step, 0)
  if (stepError) return NextResponse.json({ error: stepError }, { status: 400 })

  const auth = await authorizeWorkspace(workspaceId, { write: true })
  if ('response' in auth) return auth.response

  try {
    const { data: sequence } = await auth.service.from('sequences').select('id').eq('id', id).eq('user_id', auth.user.id).maybeSingle()
    if (!sequence) return NextResponse.json({ error: 'Sequence not found.' }, { status: 404 })

    const { data: existing } = await auth.service.from('sequence_steps').select('step_order').eq('sequence_id', id).order('step_order', { ascending: false }).limit(1)
    const nextOrder = ((existing?.[0]?.step_order as number | undefined) ?? 0) + 1
    const { data, error } = await auth.service
      .from('sequence_steps')
      .insert({
        sequence_id: id,
        step_order: nextOrder,
        step_type: step.stepType,
        delay_days: step.delayDays ?? 0,
        subject: step.subject ?? null,
        body: step.body ?? null,
        task_text: step.taskText ?? null,
        template_id: step.templateId ?? null,
        variant_b_subject: step.variantBSubject ?? null,
        variant_b_body: step.variantBBody ?? null,
      })
      .select('id, step_order, step_type, delay_days, subject, body, task_text, template_id, variant_b_subject, variant_b_body')
      .maybeSingle()
    if (error) return NextResponse.json({ error: 'The step could not be added.' }, { status: 500 })
    return NextResponse.json({ step: data }, { status: 201 })
  } catch (reason) {
    console.error('[sequences] failed to add step', reason)
    return NextResponse.json({ error: 'The step could not be added.' }, { status: 500 })
  }
}
