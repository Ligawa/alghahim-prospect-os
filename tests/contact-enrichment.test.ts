import { describe, expect, it } from 'vitest'
import { buildContactEnrichmentRow, CONTACT_ENRICHMENT_SELECT } from '@/lib/contact-enrichment'

const base = {
  leadId: 'lead-123',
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
      lead_id: 'lead-123',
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
