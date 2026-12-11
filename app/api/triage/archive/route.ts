import { NextResponse } from 'next/server'
import { authorizeWorkspace } from '@/lib/workspace-authorization'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Archive a prospect from triage (plan §3.4). Records a reason and a date.
 * The prospect is never deleted and stays in the CRM — only the triage
 * listing hides it.
 */
export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null)
  if (!isRecord(body)) return NextResponse.json({ error: 'Archive details are required.' }, { status: 400 })
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId.trim() : ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })
  if (typeof body.leadId !== 'string' || !body.leadId.trim()) return NextResponse.json({ error: 'Lead id is required.' }, { status: 400 })
  if (typeof body.reason !== 'string' || !body.reason.trim()) return NextResponse.json({ error: 'A reason is required to archive from triage.' }, { status: 400 })
  if (body.reason.trim().length > 500) return NextResponse.json({ error: 'Keep the reason to 500 characters or fewer.' }, { status: 400 })

  const auth = await authorizeWorkspace(workspaceId, { write: true })
  if ('response' in auth) return auth.response

  try {
    const { data: saved } = await auth.service.from('saved_leads').select('lead_id').eq('user_id', auth.user.id).eq('lead_id', body.leadId.trim()).maybeSingle()
    if (!saved) return NextResponse.json({ error: 'Save this prospect to your workspace before archiving it from triage.' }, { status: 404 })
    const { error } = await auth.service.from('triage_archive').upsert(
      { lead_id: body.leadId.trim(), user_id: auth.user.id, reason: body.reason.trim(), archived_at: new Date().toISOString() },
      { onConflict: 'lead_id,user_id' },
    )
    if (error) return NextResponse.json({ error: 'The prospect could not be archived from triage.' }, { status: 500 })
    return NextResponse.json({ archived: true })
  } catch (reason) {
    console.error('[triage] failed to archive prospect', reason)
    return NextResponse.json({ error: 'The prospect could not be archived from triage.' }, { status: 500 })
  }
}
