import { randomUUID } from 'node:crypto'
import { NextResponse } from 'next/server'
import { authorizeWorkspace } from '@/lib/workspace-authorization'
import { looksLikeActiveContent, sniffImage } from '@/lib/upload-sniff'

export const runtime = 'nodejs'

const BUCKET = 'workspace-documents'
const MAX_FILE_SIZE = 15 * 1024 * 1024
const allowedTypes = new Map([
  ['.pdf', 'application/pdf'],
  ['.txt', 'text/plain'],
  ['.csv', 'text/csv'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.doc', 'application/msword'],
  ['.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  ['.xls', 'application/vnd.ms-excel'],
  ['.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  ['.ppt', 'application/vnd.ms-powerpoint'],
  ['.pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'],
])

function extensionOf(name: string) {
  const dot = name.lastIndexOf('.')
  return dot >= 0 ? name.slice(dot).toLowerCase() : ''
}

function safeFileName(name: string) {
  return name.replace(/[\\/\u0000-\u001f\u007f]/g, '_').trim().slice(0, 255)
}

function missingDocumentsSchema(error: { code?: string; message?: string }) {
  return error.code === 'PGRST205' || error.code === '42P01' || /workspace_documents.*(?:does not exist|not found|schema cache)/i.test(error.message ?? '')
}

export async function GET(request: Request) {
  const workspaceId = new URL(request.url).searchParams.get('workspaceId')?.trim() ?? ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })

  const auth = await authorizeWorkspace(workspaceId)
  if ('response' in auth) return auth.response

  const { data, error } = await auth.service
    .from('workspace_documents')
    .select('id, file_name, content_type, file_size, uploaded_by, created_at')
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: false })
    .limit(200)
  if (error) {
    console.error('[documents] listing failed', error)
    const schemaMissing = missingDocumentsSchema(error)
    return NextResponse.json({
      error: schemaMissing
        ? 'Workspace documents are not set up in the database yet. Apply the Supabase migration 202612090003_crm_calendar_and_documents.sql, then reload this page.'
        : 'Workspace documents could not be loaded. Check workspace access and database connectivity, then try again.',
    }, { status: schemaMissing ? 503 : 500 })
  }

  return NextResponse.json({ documents: data ?? [] })
}

export async function POST(request: Request) {
  const form = await request.formData().catch(() => null)
  if (!form) return NextResponse.json({ error: 'Invalid upload request.' }, { status: 400 })
  const workspaceId = String(form.get('workspaceId') ?? '').trim()
  const item = form.get('file')
  if (!workspaceId || !(item instanceof File)) {
    return NextResponse.json({ error: 'Choose a workspace and document to upload.' }, { status: 400 })
  }
  if (item.size <= 0 || item.size > MAX_FILE_SIZE) {
    return NextResponse.json({ error: 'Files must be between 1 byte and 15 MB.' }, { status: 400 })
  }

  const fileName = safeFileName(item.name)
  const extension = extensionOf(fileName)
  const contentType = allowedTypes.get(extension)
  if (!fileName || !contentType || (item.type && item.type !== contentType && item.type !== 'application/octet-stream')) {
    return NextResponse.json({ error: 'Upload a PDF, text, CSV, image, Word, Excel, or PowerPoint file.' }, { status: 415 })
  }

  const auth = await authorizeWorkspace(workspaceId, { write: true })
  if ('response' in auth) return auth.response

  const bytes = new Uint8Array(await item.arrayBuffer())
  // M6: verify magic bytes / reject active content disguised by extension.
  const head = new TextDecoder().decode(bytes.slice(0, 8))
  const magicOk = extension === '.pdf' ? head.startsWith('%PDF-')
    : extension === '.png' || extension === '.jpg' || extension === '.jpeg' ? sniffImage(bytes)?.contentType === contentType
    : ['.docx', '.xlsx', '.pptx'].includes(extension) ? bytes[0] === 0x50 && bytes[1] === 0x4b
    : ['.doc', '.xls', '.ppt'].includes(extension) ? bytes[0] === 0xd0 && bytes[1] === 0xcf
    : !looksLikeActiveContent(bytes)
  if (!magicOk) return NextResponse.json({ error: 'That file does not match its type. Upload the original document.' }, { status: 415 })
  const objectPath = `${workspaceId}/${randomUUID()}${extension}`
  const { error: uploadError } = await auth.service.storage
    .from(BUCKET)
    .upload(objectPath, bytes, { contentType, upsert: false })
  if (uploadError) {
    console.error('[documents] storage upload failed', uploadError)
    return NextResponse.json({ error: 'The document could not be uploaded.' }, { status: 500 })
  }

  const { data, error } = await auth.service
    .from('workspace_documents')
    .insert({
      workspace_id: workspaceId,
      uploaded_by: auth.user.id,
      file_name: fileName,
      object_path: objectPath,
      content_type: contentType,
      file_size: item.size,
    })
    .select('id, file_name, content_type, file_size, uploaded_by, created_at')
    .single()
  if (error) {
    const { error: cleanupError } = await auth.service.storage.from(BUCKET).remove([objectPath])
    if (cleanupError) console.error('[documents] failed to clean up uploaded file', cleanupError)
    console.error('[documents] metadata insert failed', error)
    return NextResponse.json({ error: 'The document could not be registered.' }, { status: 500 })
  }

  return NextResponse.json({ document: data }, { status: 201 })
}
