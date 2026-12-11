import { NextResponse } from 'next/server'
import { authorizeWorkspace } from '@/lib/workspace-authorization'
import { enrolmentFirstSendAt } from '@/lib/sequence-sender'
import { splitEnrolments } from '@/lib/sequences'
import { activityWarning, recordActivityEvents } from '@/lib/activity-events'
import { checkOutreachProtection } from '@/lib/outreach-protection'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Enrol prospects in a sequence, from a list or from explicit lead ids.
 * Enrolling the same prospect twice is blocked (a no-op, reported as
 * alreadyEnrolled). A prospect with no email still enrols — the email steps
 * are skipped for them at send time and the task/call steps still run.
 * Unenrolling never deletes the prospect (no delete endpoint is provided
 * for enrollments in Phase 2; pausing stops all further steps).
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body: unknown = await request.json().catch(() => null)
  if (!isRecord(body)) return NextResponse.json({ error: 'Enrolment details are required.' }, { status: 400 })
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId.trim() : ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })

  const auth = await authorizeWorkspace(workspaceId, { write: true })
  if ('response' in auth) return auth.response

  try {
    const { data: sequence } = await auth.service.from('sequences').select('id, status, name').eq('id', id).eq('user_id', auth.user.id).maybeSingle()
    if (!sequence) return NextResponse.json({ error: 'Sequence not found.' }, { status: 404 })

    let leadIds: string[] = []
    if (typeof body.listId === 'string' && body.listId.trim()) {
      const { data: list } = await auth.service.from('prospect_lists').select('id').eq('id', body.listId.trim()).eq('user_id', auth.user.id).maybeSingle()
      if (!list) return NextResponse.json({ error: 'List not found.' }, { status: 404 })
      const { data: members, error: membersError } = await auth.service.from('prospect_list_members').select('lead_id').eq('list_id', body.listId.trim())
      if (membersError) return NextResponse.json({ error: 'The list members could not be loaded.' }, { status: 500 })
      leadIds = (members ?? []).map((member) => member.lead_id as string)
    } else if (Array.isArray(body.leadIds)) {
      leadIds = body.leadIds.filter((leadId): leadId is string => typeof leadId === 'string' && leadId.trim().length > 0).map((leadId) => leadId.trim())
    }
    if (leadIds.length === 0) return NextResponse.json({ error: 'Choose a list or at least one prospect to enrol.' }, { status: 400 })

    const { data: steps } = await auth.service.from('sequence_steps').select('step_order, delay_days').eq('sequence_id', id).order('step_order', { ascending: true }).limit(1)
    const firstDelay = Number(steps?.[0]?.delay_days ?? 0)
    const { data: existing } = await auth.service.from('sequence_enrollments').select('lead_id').eq('sequence_id', id)
    const split = splitEnrolments((existing ?? []).map((row) => row.lead_id as string), leadIds)
    const alreadyEnrolled = split.alreadyEnrolled
    // Duplicate-outreach protection (market readiness): suppressed and
    // already-contacted-by-another-workspace prospects are blocked;
    // a second sequence in this workspace needs explicit confirmation.
    const decisions = await checkOutreachProtection(auth.service, {
      leadIds: split.toEnrol,
      workspaceId,
      sequenceId: id,
      confirmDuplicates: body.confirmDuplicates === true,
    }).catch(() => split.toEnrol.map((leadId) => ({ leadId, allowed: true, needsConfirmation: false, reasons: [] as string[], message: null })))
    const blocked = decisions.filter((decision) => !decision.allowed)
    const toEnrol = decisions.filter((decision) => decision.allowed).map((decision) => decision.leadId)

    let activity: Awaited<ReturnType<typeof recordActivityEvents>> | undefined
    if (toEnrol.length) {
      const { error } = await auth.service.from('sequence_enrollments').insert(
        toEnrol.map((leadId) => ({
          sequence_id: id,
          lead_id: leadId,
          user_id: auth.user.id,
          status: 'active',
          current_step: 1,
          next_send_at: enrolmentFirstSendAt(firstDelay),
        })),
      )
      if (error) return NextResponse.json({ error: 'The prospects could not be enrolled.' }, { status: 500 })
      // Timeline events so enrolments count on the dashboard activity
      // chart (it reads activity_events; enrolments previously wrote
      // only sequence_enrollments). Best-effort, never fails enrolment.
      activity = await recordActivityEvents(auth.service, toEnrol.map((leadId) => ({
        leadId,
        workspaceId,
        eventType: 'sequence_enrolled',
        summary: `Enrolled in sequence "${sequence.name}".`,
        actorId: auth.user.id,
        details: { sequence_id: id },
      })))
    }

    return NextResponse.json({
      enrolled: toEnrol.length,
      alreadyEnrolled: alreadyEnrolled.length,
      blocked: blocked.map((decision) => ({ leadId: decision.leadId, reasons: decision.reasons, message: decision.message, needsConfirmation: decision.needsConfirmation })),
      blockedCount: blocked.length,
      sequenceStatus: sequence.status,
      note: sequence.status !== 'active' ? 'The sequence is not active yet — activate it before any steps send.' : undefined,
      activityWarning: activity ? activityWarning(activity) : undefined,
    }, { status: 201 })
  } catch (reason) {
    console.error('[sequences] failed to enrol prospects', reason)
    return NextResponse.json({ error: 'The prospects could not be enrolled.' }, { status: 500 })
  }
}
