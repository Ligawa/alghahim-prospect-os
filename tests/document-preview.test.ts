import { describe, expect, it } from 'vitest'
import { documentPreviewKind, isPreviewableDocument } from '@/lib/document-preview'

describe('documentPreviewKind', () => {
  it('previews PDFs, images and text inline', () => {
    expect(documentPreviewKind('application/pdf', 'a.pdf')).toBe('pdf')
    expect(documentPreviewKind('image/png', 'a.png')).toBe('image')
    expect(documentPreviewKind('image/jpeg', 'a.jpg')).toBe('image')
    expect(documentPreviewKind('text/plain', 'a.txt')).toBe('text')
    expect(documentPreviewKind('text/csv; charset=utf-8', 'a.csv')).toBe('text')
  })

  it('keeps Office formats download-only', () => {
    expect(documentPreviewKind('application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'a.docx')).toBe('none')
    expect(documentPreviewKind('application/vnd.ms-excel', 'a.xls')).toBe('none')
    expect(isPreviewableDocument('application/vnd.ms-powerpoint', 'a.ppt')).toBe(false)
  })

  it('falls back to extension for octet-stream uploads', () => {
    expect(documentPreviewKind('application/octet-stream', 'report.PDF')).toBe('pdf')
    expect(documentPreviewKind('', 'photo.jpeg')).toBe('image')
    expect(documentPreviewKind('application/octet-stream', 'deck.pptx')).toBe('none')
  })
})
