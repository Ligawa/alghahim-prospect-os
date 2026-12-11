import { NextResponse } from 'next/server'
import { authorizeWorkspace } from '@/lib/workspace-authorization'

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const workspaceId = new URL(request.url).searchParams.get('workspaceId')?.trim() ?? ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })
  const auth = await authorizeWorkspace(workspaceId, { write: true })
  if ('response' in auth) return auth.response
  try {
    const { data } = await auth.service.from('sequence_templates').select('id').eq('id', id).eq('user_id', auth.user.id).maybeSingle()
    if (!data) return NextResponse.json({ error: 'Template not found.' }, { status: 404 })
    // Steps that used this template keep their own subject/body copy only
    // when one was stored; steps with no stored copy fall back to blank.
    // The template row itself is deleted; no prospect data is touched.
    const { error } = await auth.service.from('sequence_templates').delete().eq('id', id)
    if (error) return NextResponse.json({ error: 'The template could not be deleted.' }, { status: 500 })
    return NextResponse.json({ deleted: true })
  } catch (reason) {
    console.error('[templates] failed to delete template', reason)
    return NextResponse.json({ error: 'The template could not be deleted.' }, { status: 500 })
  }
}
