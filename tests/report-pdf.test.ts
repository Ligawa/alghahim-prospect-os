import { describe, expect, it } from 'vitest'
import { reportPdf } from '@/lib/report-pdf'
import { summarizeReporting } from '@/lib/reporting'

describe('analytics report PDF download', () => {
  it('produces a real PDF in workspace currency, not HTML', () => {
    const report = summarizeReporting({
      tasks: [], drafts: [], activity: [{ event_type: 'stage_changed', created_at: new Date().toISOString() }],
      emailEvents: [], bookings: null, sequences: null, sequenceEvents: null, chats: null,
      saved: [{ id: 'saved-1', lead_id: 'lead-1', created_at: null }],
      outcomes: [{ lead_id: 'saved-1', stage: 'qualified', deal_value: 129455 }],
    }, 7)
    const bytes = reportPdf(report, 7, 'KES')
    const text = new TextDecoder().decode(bytes)
    expect(text.startsWith('%PDF-1.4')).toBe(true)
    expect(text).toContain('Weekly activity report')
    expect(text).toContain('KES')
    expect(text).toContain('129,455')
    expect(text).not.toContain('<!doctype html>')
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true)
  })
})
