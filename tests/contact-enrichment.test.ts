import { describe, expect, it } from 'vitest'
import { buildContactEnrichmentRow, CONTACT_ENRICHMENT_SELECT, resolveSavedLeadRowId } from '@/lib/contact-enrichment'

const base = {
  savedLeadId: 'saved-lead-row-123',
  userId: 'user-456',
  contactName: 'Wilson Ligawa TEST',
  jobTitle: 'Test contact',
  email: 'wilsonligawa@gmail.com',
  emailVerified: true,
  consent: true,
  phone: null,
  source: 'manual',
}
const now = '2026-12-11T07:55:00.000Z'

describe('contact_enrichment row shape (11 Dec 2026 live save failure regression)', () => {
  it('builds a row with only columns proven to exist by live reads', () => {
    const row = buildContactEnrichmentRow(base, now)
    expect(row).toEqual({
      lead_id: 'saved-lead-row-123',
      user_id: 'user-456',
      contact_name: 'Wilson Ligawa TEST',
      job_title: 'Test contact',
      email: 'wilsonligawa@gmail.com',
      email_verified: true,
      phone: null,
      source: 'manual',
      updated_at: now,
    })
    // verified_at is defined by no migration in this repo and read by
    // nothing; writing it risks PostgREST rejecting the whole payload.
    expect(row).not.toHaveProperty('verified_at')
    expect(CONTACT_ENRICHMENT_SELECT).not.toContain('verified_at')
  })

  it('marks verified only with consent and an email', () => {
    expect(buildContactEnrichmentRow({ ...base, consent: false }, now).email_verified).toBe(false)
    expect(buildContactEnrichmentRow({ ...base, email: null }, now).email_verified).toBe(false)
    expect(buildContactEnrichmentRow({ ...base, emailVerified: false }, now).email_verified).toBe(false)
  })

  it('normalises optional text and defaults the source', () => {
    const row = buildContactEnrichmentRow(
      { ...base, contactName: '  ', jobTitle: undefined, phone: ' +254 716 319 763 ', source: undefined },
      now,
    )
    expect(row.contact_name).toBeNull()
    expect(row.job_title).toBeNull()
    expect(row.phone).toBe('+254 716 319 763')
    expect(row.source).toBe('manual')
  })
})


describe('resolveSavedLeadRowId (contact_enrichment FK convention)', () => {
  const LEAD_ID = '11111111-1111-4111-8111-111111111111'
  const SAVED_ROW_ID = '22222222-2222-4222-8222-222222222222'

  function savedLeadClient(rowsByColumn: Record<string, { id: string }[]>) {
    const eqCalls: { table: string; column: string; value: unknown }[] = []
    const client = {
      from: (table: string) => {
        let lookupColumn = ''
        const chain: Record<string, unknown> = {}
        chain.select = () => chain
        chain.eq = (column: string, value: unknown) => {
          eqCalls.push({ table, column, value })
          if (column !== 'user_id') lookupColumn = column
          return chain
        }
        chain.limit = async () => ({ data: rowsByColumn[lookupColumn] ?? [], error: null })
        return chain
      },
    }
    return { client: client as never, eqCalls }
  }

  it('resolves leads.id to the saved_leads row id, user-scoped', async () => {
    const { client, eqCalls } = savedLeadClient({ lead_id: [{ id: SAVED_ROW_ID }] })
    await expect(resolveSavedLeadRowId(client, 'user-1', LEAD_ID)).resolves.toBe(SAVED_ROW_ID)
    expect(eqCalls).toContainEqual({ table: 'saved_leads', column: 'user_id', value: 'user-1' })
    expect(eqCalls).toContainEqual({ table: 'saved_leads', column: 'lead_id', value: LEAD_ID })
    // Found by lead_id first: no fallback lookups ran.
    expect(eqCalls.filter((call) => call.column === 'id' || call.column === 'place_id')).toEqual([])
  })

  it('resolves a place id without comparing it to uuid columns', async () => {
    const { client, eqCalls } = savedLeadClient({ place_id: [{ id: SAVED_ROW_ID }] })
    await expect(resolveSavedLeadRowId(client, 'user-1', 'east-africa:abc123')).resolves.toBe(SAVED_ROW_ID)
    expect(eqCalls.filter((call) => call.column === 'lead_id' || call.column === 'id')).toEqual([])
    expect(eqCalls).toContainEqual({ table: 'saved_leads', column: 'place_id', value: 'east-africa:abc123' })
  })

  it('returns null when the user has not saved the prospect', async () => {
    const { client } = savedLeadClient({})
    await expect(resolveSavedLeadRowId(client, 'user-1', LEAD_ID)).resolves.toBeNull()
  })
})
