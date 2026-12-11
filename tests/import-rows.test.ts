import { describe, expect, it } from 'vitest'
import { normaliseImportRows } from '@/lib/import-dedupe'
import { buildImportLeadRow, buildImportSavedLeadRow } from '@/lib/import-rows'

const header = ['Business name', 'Email', 'Phone', 'Website', 'City', 'Country', 'Business category']
const [row] = normaliseImportRows(header, [[
  'TEST Phase 2 Sequence 1',
  'wilsonligawa@gmail.com',
  '',
  'https://test-phase2-sequence-1.example.com',
  'Nairobi',
  'Kenya',
  'Test business',
]])
const placeId = 'csv:0123456789abcdef'

describe('CSV import confirm row shapes (11 Dec 2026 live failure regression)', () => {
  it('builds a leads row mirroring the directory/search upsert shape', () => {
    const lead = buildImportLeadRow(row, placeId, '2026-12-11T07:30:00.000Z')
    expect(lead).toEqual({
      place_id: placeId,
      company: 'TEST Phase 2 Sequence 1',
      industry: 'Test business',
      location: 'Nairobi, Kenya',
      address: 'Nairobi, Kenya',
      phone: null,
      website: 'https://test-phase2-sequence-1.example.com',
      emails: ['wilsonligawa@gmail.com'],
      contact_links: [],
      rating: null,
      reviews_count: 0,
      maps_url: null,
      last_enriched_at: '2026-12-11T07:30:00.000Z',
    })
    // Allowed `source` values cannot be confirmed from code (base table
    // predates repo migrations) — the builder must not invent one.
    expect(lead).not.toHaveProperty('source')
    expect(lead).not.toHaveProperty('id')
  })

  it('builds a saved_leads row using the existing lead id, never an invented UUID', () => {
    const leadId = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
    const saved = buildImportSavedLeadRow(row, placeId, leadId, 'user-1')
    expect(saved.lead_id).toBe(leadId)
    expect(saved).toEqual({
      user_id: 'user-1',
      lead_id: leadId,
      place_id: placeId,
      company: 'TEST Phase 2 Sequence 1',
      industry: 'Test business',
      location: 'Nairobi, Kenya',
      website: 'https://test-phase2-sequence-1.example.com',
      phone: null,
      emails: ['wilsonligawa@gmail.com'],
      contact_links: [],
      rating: null,
      reviews_count: 0,
      // The failing version sent '' here; the working save path uses null.
      maps_url: null,
      status: 'new',
    })
  })

  it('handles rows without email or category', () => {
    const [bare] = normaliseImportRows(header, [['Bare Business', '', '+254700000000', '', 'Kisumu', 'Kenya', '']])
    const lead = buildImportLeadRow(bare, placeId, '2026-12-11T07:30:00.000Z')
    expect(lead.emails).toEqual([])
    expect(lead.industry).toBe('Business')
    expect(lead.phone).toBe('+254700000000')
    const saved = buildImportSavedLeadRow(bare, placeId, 'lead-1', 'user-1')
    expect(saved.emails).toEqual([])
    expect(saved.website).toBeNull()
  })
})
