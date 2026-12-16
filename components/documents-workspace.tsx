'use client'

import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react'
import { Download, Eye, FileText, FolderOpen, Trash2, Upload, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { documentPreviewKind, isPreviewableDocument } from '@/lib/document-preview'

type DocumentRecord = {
  id: string
  file_name: string
  content_type: string
  file_size: number
  uploaded_by: string
  created_at: string
}

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} bytes`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function DocumentsWorkspace({ workspaceId, userId, role }: { workspaceId: string | null; userId?: string; role?: string }) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [documents, setDocuments] = useState<DocumentRecord[]>([])
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [loading, setLoading] = useState(true)
  const [uploading, setUploading] = useState(false)
  const [deletingId, setDeletingId] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [previewing, setPreviewing] = useState<DocumentRecord | null>(null)

  const loadDocuments = useCallback(async () => {
    if (!workspaceId) {
      setDocuments([])
      setLoading(false)
      return
    }
    setLoading(true)
    setError('')
    try {
      const params = new URLSearchParams({ workspaceId })
      const response = await fetch(`/api/documents?${params}`, { cache: 'no-store' })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'Documents could not be loaded.')
      setDocuments(body.documents ?? [])
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Documents could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [workspaceId])

  useEffect(() => { void loadDocuments() }, [loadDocuments])

  async function uploadDocument(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!workspaceId || !selectedFile) return
    setUploading(true)
    setError('')
    setNotice('')
    try {
      const form = new FormData()
      form.set('workspaceId', workspaceId)
      form.set('file', selectedFile)
      const response = await fetch('/api/documents', { method: 'POST', body: form })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'The document could not be uploaded.')
      setDocuments((current) => [body.document, ...current])
      setSelectedFile(null)
      if (inputRef.current) inputRef.current.value = ''
      setNotice('Document uploaded to this workspace.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The document could not be uploaded.')
    } finally {
      setUploading(false)
    }
  }

  async function deleteDocument(document: DocumentRecord) {
    if (!workspaceId || !window.confirm(`Delete "${document.file_name}" from this workspace?`)) return
    setDeletingId(document.id)
    setError('')
    setNotice('')
    try {
      const params = new URLSearchParams({ workspaceId })
      const response = await fetch(`/api/documents/${document.id}?${params}`, { method: 'DELETE' })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'The document could not be deleted.')
      setDocuments((current) => current.filter((item) => item.id !== document.id))
      setNotice('Document deleted.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The document could not be deleted.')
    } finally {
      setDeletingId('')
    }
  }

  const canDelete = (document: DocumentRecord) => document.uploaded_by === userId || ['admin', 'owner', 'workspace_admin', 'workspace_owner'].includes((role ?? '').toLowerCase())

  return <div className="space-y-5">
    <div>
      <p className="text-xs font-semibold uppercase tracking-[0.12em] text-primary">Workspace resources</p>
      <h2 className="mt-1 text-2xl font-semibold tracking-tight">Documents</h2>
      <p className="mt-1 text-sm text-muted-foreground">Share sales collateral and customer files securely with workspace members.</p>
    </div>

    {error && <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">{error}</p>}
    {notice && <p role="status" className="rounded-md border border-primary/30 bg-primary/5 px-3 py-2 text-sm text-primary">{notice}</p>}

    <form onSubmit={uploadDocument} className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4 sm:flex-row sm:items-end">
      <label className="flex min-w-0 flex-1 flex-col gap-1.5 text-xs font-medium text-muted-foreground">Upload a file
        <input ref={inputRef} type="file" accept=".pdf,.txt,.csv,.png,.jpg,.jpeg,.doc,.docx,.xls,.xlsx,.ppt,.pptx" onChange={(event) => setSelectedFile(event.target.files?.[0] ?? null)} className="block h-10 w-full rounded-md border border-input bg-background text-sm file:mr-3 file:h-full file:border-0 file:bg-muted file:px-3 file:text-sm" />
      </label>
      <Button type="submit" disabled={!workspaceId || !selectedFile || uploading}>{uploading ? 'Uploading…' : <><Upload data-icon="inline-start" />Upload document</>}</Button>
    </form>
    <p className="text-xs text-muted-foreground">PDF, text, CSV, image, Word, Excel, or PowerPoint · maximum 15 MB</p>

    <section className="overflow-hidden rounded-lg border border-border bg-card">
      <div className="flex items-center justify-between border-b border-border px-4 py-3"><h3 className="text-sm font-semibold">Workspace files</h3><span className="text-xs text-muted-foreground">{documents.length} files</span></div>
      {loading ? <p className="p-5 text-sm text-muted-foreground">Loading documents…</p>
        : !workspaceId ? <p className="p-8 text-center text-sm text-muted-foreground">Select or create a workspace to manage its documents.</p>
        : documents.length === 0 ? <div className="px-5 py-12 text-center"><FolderOpen className="mx-auto size-8 text-muted-foreground/60" /><p className="mt-3 text-sm font-medium">No documents yet</p><p className="mt-1 text-xs text-muted-foreground">Upload the first file to share it with your workspace.</p></div>
        : <div className="divide-y divide-border">{documents.map((document) => <article key={document.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-md bg-muted"><FileText className="size-4 text-muted-foreground" /></span>
          <div className="min-w-0 flex-1"><p className="break-all text-sm font-medium">{document.file_name}</p><p className="mt-0.5 text-xs text-muted-foreground">{formatSize(document.file_size)} · {new Date(document.created_at).toLocaleDateString()}</p></div>
          <div className="flex items-center gap-1">
            {isPreviewableDocument(document.content_type, document.file_name) && <Button size="sm" variant="outline" onClick={() => setPreviewing(document)}><Eye className="size-3.5" />View</Button>}
            <a href={`/api/documents/${document.id}?${new URLSearchParams({ workspaceId: workspaceId ?? '' })}`} className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-border bg-background px-2.5 text-sm font-medium hover:bg-muted"><Download className="size-3.5" />Download</a>
            {canDelete(document) && <Button size="icon-sm" variant="ghost" aria-label={`Delete ${document.file_name}`} disabled={deletingId === document.id} onClick={() => void deleteDocument(document)}><Trash2 className="size-4 text-muted-foreground" /></Button>}
          </div>
        </article>)}</div>}
    </section>

    {previewing && <div role="dialog" aria-modal="true" aria-label={`Preview ${previewing.file_name}`} className="fixed inset-0 z-50 flex flex-col bg-black/70 p-3 sm:p-6" onClick={() => setPreviewing(null)}>
      <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col overflow-hidden rounded-xl bg-background shadow-xl" onClick={(event) => event.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-border px-4 py-3">
          <p className="min-w-0 flex-1 truncate text-sm font-semibold">{previewing.file_name}</p>
          <a href={`/api/documents/${previewing.id}?${new URLSearchParams({ workspaceId: workspaceId ?? '' })}`} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border px-2.5 text-sm font-medium hover:bg-muted"><Download className="size-3.5" />Download</a>
          <Button size="icon-sm" variant="ghost" aria-label="Close preview" onClick={() => setPreviewing(null)}><X className="size-4" /></Button>
        </div>
        {documentPreviewKind(previewing.content_type, previewing.file_name) === 'image'
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={`/api/documents/${previewing.id}?${new URLSearchParams({ workspaceId: workspaceId ?? '', preview: '1' })}`} alt={previewing.file_name} className="min-h-0 flex-1 object-contain" />
          : <iframe title={previewing.file_name} src={`/api/documents/${previewing.id}?${new URLSearchParams({ workspaceId: workspaceId ?? '', preview: '1' })}`} className="min-h-0 w-full flex-1 border-0" />}
      </div>
    </div>}
  </div>
}
