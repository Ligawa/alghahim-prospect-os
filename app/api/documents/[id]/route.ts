import { NextResponse } from 'next/server'
import { authorizeWorkspace } from '@/lib/workspace-authorization'
import { isPreviewableDocument } from '@/lib/document-preview'

const BUCKET = 'workspace-documents'
const ADMIN_ROLES = new Set(['admin', 'owner', 'workspace_admin', 'workspace_owner'])

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const workspaceId = new URL(request.url).searchParams.get('workspaceId')?.trim() ?? ''
  if (!id || !workspaceId) return NextResponse.json({ error: 'Document and workspace ids are required.' }, { status: 400 })

  const auth = await authorizeWorkspace(workspaceId, { write: true })
  if ('response' in auth) return auth.response

  const { data: document, error: lookupError } = await auth.service
    .from('workspace_documents')
    .select('id, uploaded_by, object_path')
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .maybeSingle()
  if (lookupError) {
    console.error('[documents] lookup before deletion failed', lookupError)
    return NextResponse.json({ error: 'The document could not be loaded.' }, { status: 500 })
  }
  if (!document) return NextResponse.json({ error: 'Document not found.' }, { status: 404 })
  if (document.uploaded_by !== auth.user.id && !ADMIN_ROLES.has(auth.role)) {
    return NextResponse.json({ error: 'Only the uploader or a workspace admin can delete this document.' }, { status: 403 })
  }

  const { error: removeError } = await auth.service.storage.from(BUCKET).remove([document.object_path])
  if (removeError) {
    console.error('[documents] storage deletion failed', removeError)
    return NextResponse.json({ error: 'The document file could not be deleted.' }, { status: 500 })
  }

  const { error: deleteError } = await auth.service
    .from('workspace_documents')
    .delete()
    .eq('id', id)
    .eq('workspace_id', workspaceId)
  if (deleteError) {
    console.error('[documents] metadata deletion failed after storage removal', deleteError)
    return NextResponse.json({ error: 'The file was removed, but its document record could not be deleted.' }, { status: 500 })
  }
  return NextResponse.json({ ok: true })
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const workspaceId = new URL(request.url).searchParams.get('workspaceId')?.trim() ?? ''
  if (!id || !workspaceId) return NextResponse.json({ error: 'Document and workspace ids are required.' }, { status: 400 })

  const auth = await authorizeWorkspace(workspaceId)
  if ('response' in auth) return auth.response

  const { data: document, error } = await auth.service
    .from('workspace_documents')
    .select('file_name, object_path, content_type')
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .maybeSingle()
  if (error) {
    console.error('[documents] download lookup failed', error)
    return NextResponse.json({ error: 'The document could not be loaded.' }, { status: 500 })
  }
  if (!document) return NextResponse.json({ error: 'Document not found.' }, { status: 404 })

  // ?preview=1 serves previewable files inline for the in-app viewer;
  // anything else (and the default) forces a download as before.
  const preview = new URL(request.url).searchParams.get('preview') === '1'
    && isPreviewableDocument(document.content_type ?? '', document.file_name)
  const { data: signed, error: signingError } = await auth.service.storage
    .from(BUCKET)
    .createSignedUrl(document.object_path, preview ? 300 : 60, preview ? undefined : { download: document.file_name })
  if (signingError) {
    console.error('[documents] download link creation failed', signingError)
    return NextResponse.json({ error: 'A document download link could not be created.' }, { status: 500 })
  }
  return NextResponse.redirect(signed.signedUrl)
}
