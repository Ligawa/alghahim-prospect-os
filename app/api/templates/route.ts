import { NextResponse } from 'next/server'
import { authorizeWorkspace } from '@/lib/workspace-authorization'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function validateTemplateName(name: unknown): string | null {
  if (typeof name !== 'string' || !name.trim()) return 'A name is required.'
  if (name.trim().length > 100) return 'Keep the name to 100 characters or fewer.'
  return null
}

/**
 * Template library (plan §3.1). Templates are per-user in Phase 2 (the
 * Phase 1 lists precedent); whether they are shared across the workspace is
 * still open (plan §9 question 7). Creating a template never sends anything.
 */
export async function GET(request: Request) {
  const workspaceId = new URL(request.url).searchParams.get('workspaceId')?.trim() ?? ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })
  const auth = await authorizeWorkspace(workspaceId)
  if ('response' in auth) return auth.response
  try {
    const { data, error } = await auth.service
      .from('sequence_templates')
      .select('id, name, subject, body, created_at, updated_at')
      .eq('user_id', auth.user.id)
      .order('updated_at', { ascending: false })
    if (error) return NextResponse.json({ error: 'Templates could not be loaded.' }, { status: 500 })
    return NextResponse.json({ templates: data ?? [] })
  } catch (reason) {
    console.error('[templates] failed to load templates', reason)
    return NextResponse.json({ error: 'Templates could not be loaded.' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null)
  if (!isRecord(body)) return NextResponse.json({ error: 'Template details are required.' }, { status: 400 })
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId.trim() : ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })
  const nameError = validateTemplateName(body.name)
  if (nameError) return NextResponse.json({ error: nameError }, { status: 400 })
  const subject = typeof body.subject === 'string' ? body.subject.trim() : ''
  const templateBody = typeof body.body === 'string' ? body.body.trim() : ''
  if (!subject && !templateBody) return NextResponse.json({ error: 'A template needs a subject or a body.' }, { status: 400 })

  const auth = await authorizeWorkspace(workspaceId, { write: true })
  if ('response' in auth) return auth.response
  try {
    const { data, error } = await auth.service
      .from('sequence_templates')
      .insert({ user_id: auth.user.id, workspace_id: workspaceId, name: (body.name as string).trim(), subject, body: templateBody })
      .select('id, name, subject, body, created_at, updated_at')
      .maybeSingle()
    if (error) return NextResponse.json({ error: 'The template could not be created.' }, { status: 500 })
    return NextResponse.json({ template: data }, { status: 201 })
  } catch (reason) {
    console.error('[templates] failed to create template', reason)
    return NextResponse.json({ error: 'The template could not be created.' }, { status: 500 })
  }
}
