// Which workspace documents can be previewed in-app (inline) vs download-only.
// PDFs, images and plain text render natively in an iframe/img; Office formats
// have no reliable native browser renderer, so they stay download-only.

export type DocumentPreviewKind = 'pdf' | 'image' | 'text' | 'none'

const PREVIEWABLE: Record<string, DocumentPreviewKind> = {
  'application/pdf': 'pdf',
  'image/png': 'image',
  'image/jpeg': 'image',
  'text/plain': 'text',
  'text/csv': 'text',
}

const EXTENSION_KIND: Record<string, DocumentPreviewKind> = {
  pdf: 'pdf',
  png: 'image',
  jpg: 'image',
  jpeg: 'image',
  txt: 'text',
  csv: 'text',
}

export function documentPreviewKind(contentType: string, fileName = ''): DocumentPreviewKind {
  const type = (contentType ?? '').split(';')[0].trim().toLowerCase()
  if (PREVIEWABLE[type]) return PREVIEWABLE[type]
  // Uploads sometimes arrive as application/octet-stream; fall back to extension.
  if (!type || type === 'application/octet-stream') {
    const ext = fileName.split('.').pop()?.toLowerCase() ?? ''
    return EXTENSION_KIND[ext] ?? 'none'
  }
  return 'none'
}

export function isPreviewableDocument(contentType: string, fileName = ''): boolean {
  return documentPreviewKind(contentType, fileName) !== 'none'
}
