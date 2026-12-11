import { NextResponse } from 'next/server'
import { authorizeWorkspace } from '@/lib/workspace-authorization'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const PAUSABLE = new Set(['active', 'paused'])

/**
 * Manual pause/resume for one enrollment (plan §3.1). Reply detection is
 * not built in Phase 2, so this is the control that stops a sequence
 * emailing a prospect who already answered.
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string; enrollmentId: string }> }) {
  const { id, enrollmentId } = await params
  const body: unknown = await request.json().catch(() => null)
  if (!isRecord(body)) return NextResponse.json({ error: 'Enrollment details are required.' }, { status: 400 })
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId.trim() : ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })
  if (typeof body.status !== 'string' || !PAUSABLE.has(body.status)) {
    return NextResponse.json({ error: 'Choose active or paused.' }, { status: 400 })
  }

  const auth = await authorizeWorkspace(workspaceId, { write: true })
  if ('response' in auth) return auth.response

  try {
    const { data: sequence } = await auth.service.from('sequences').select('id').eq('id', id).eq('user_id', auth.user.id).maybeSingle()
    if (!sequence) return NextResponse.json({ error: 'Sequence not found.' }, { status: 404 })
    const { data, error } = await auth.service
      .from('sequence_enrollments')
      .update({ status: body.status, updated_at: new Date().toISOString() })
      .eq('id', enrollmentId)
      .eq('sequence_id', id)
      .in('status', ['active', 'paused'])
      .select('id, lead_id, status, current_step, next_send_at')
      .maybeSingle()
    if (error) return NextResponse.json({ error: 'The enrollment could not be updated.' }, { status: 500 })
    if (!data) return NextResponse.json({ error: 'Enrollment not found or already finished.' }, { status: 404 })
    return NextResponse.json({ enrollment: data })
  } catch (reason) {
    console.error('[sequences] failed to update enrollment', reason)
    return NextResponse.json({ error: 'The enrollment could not be updated.' }, { status: 500 })
  }
}
