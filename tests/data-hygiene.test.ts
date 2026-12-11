import { describe, expect, it } from 'vitest'
import {
  findDuplicatePairs,
  mergeProspects,
  normalizeBusinessName,
  normalizePhone,
  restoreProspect,
  staleFlag,
  type HygieneProspect,
} from '@/lib/data-hygiene'
import { fakeSupabase } from './helpers/fake-supabase'

function prospect(partial: Partial<HygieneProspect>): HygieneProspect {
  return {
    id: partial.id ?? `saved-${partial.lead_id}`,
    lead_id: partial.lead_id ?? 'lead-x',
    company: null, location: null, emails: [], phone: null,
    created_at: '2026-12-01T09:00:00+03:00', updated_at: '2026-12-01T09:00:00+03:00',
    ...partial,
  }
}

describe('duplicate detection over saved prospects (§3.7)', () => {
  it('lists the known duplicate pair: same normalised name + city', () => {
    const pairs = findDuplicatePairs([
      prospect({ lead_id: 'lead-1', company: 'Aga Khan University Hospital', location: 'Parklands, Nairobi' }),
      prospect({ lead_id: 'lead-2', company: 'Aga Khan University Hospital Ltd', location: 'Nairobi, Kenya' }),
      prospect({ lead_id: 'lead-3', company: 'Aga Khan University Hospital', location: 'Mombasa, Kenya' }),
    ])
    expect(pairs).toHaveLength(1)
    expect(pairs[0].reasons).toContain('Same normalised name and city')
    expect([pairs[0].a.lead_id, pairs[0].b.lead_id]).toEqual(['lead-1', 'lead-2'])
  })

  it('matches same email and same phone across formats', () => {
    const pairs = findDuplicatePairs([
      prospect({ lead_id: 'lead-1', company: 'Alpha', emails: ['Info@Alpha.example'], phone: '+254 712 345 678' }),
      prospect({ lead_id: 'lead-2', company: 'Alpha Trading', contactEmail: 'info@alpha.example' }),
      prospect({ lead_id: 'lead-3', company: 'Beta', phone: '0712345678' }),
    ])
    const reasons = pairs.flatMap((pair) => pair.reasons)
    expect(reasons).toContain('Same email')
    expect(reasons).toContain('Same phone')
    expect(normalizePhone('+254 712 345 678')).toBe(normalizePhone('0712345678'))
    expect(normalizeBusinessName('Acme Ltd.')).toBe('acme')
  })

  it('archived records are not offered as duplicates again', () => {
    const pairs = findDuplicatePairs([
      prospect({ lead_id: 'lead-1', company: 'Alpha', location: 'Nairobi' }),
      prospect({ lead_id: 'lead-2', company: 'Alpha', location: 'Nairobi', archived_at: '2026-12-11T09:00:00+03:00' }),
    ])
    expect(pairs).toEqual([])
  })
})

describe('stale flags', () => {
  const now = new Date('2026-12-11T09:00:00+03:00')

  it('untouched for 6 months shows Needs review', () => {
    const flag = staleFlag(prospect({
      lead_id: 'lead-1', created_at: '2026-01-01T09:00:00+03:00', updated_at: '2026-01-01T09:00:00+03:00',
    }), now)
    expect(flag.needsReview).toBe(true)
    expect(flag.reasons.join(' ')).toMatch(/not confirmed or updated in 6 months/)
  })

  it('recently updated prospect is not flagged; old directory-only source is', () => {
    expect(staleFlag(prospect({ lead_id: 'lead-1' }), now).needsReview).toBe(false)
    const directoryOnly = staleFlag(prospect({
      lead_id: 'lead-2', source: 'east-africa-dataset',
      created_at: '2026-01-01T09:00:00+03:00', updated_at: '2026-01-01T09:00:00+03:00',
    }), now)
    expect(directoryOnly.reasons.join(' ')).toMatch(/old directory\/dataset listing/)
  })
})

describe('manual merge: archive, never delete (§3.7)', () => {
  it('keeper retained, other archived, tasks and timeline move', async () => {
    const { client, writes, writesTo } = fakeSupabase({
      saved_leads: { rows: [{ id: 'saved-1', lead_id: 'lead-1', company: 'Alpha', archived_at: null }] },
      tasks: { rows: [{ id: 'task-1' }, { id: 'task-2' }] },
      activity_events: { rows: [{ id: 'event-1' }] },
      sequence_enrollments: { rows: [] },
      contact_enrichment: { rows: [] },
      lead_outcomes: { rows: [] },
      custom_field_values: { rows: [] },
      triage_archive: { rows: [] },
    })
    const summary = await mergeProspects(client, {
      userId: 'user-1', workspaceId: 'ws-1', keeperLeadId: 'lead-1', otherLeadId: 'lead-2',
    })
    expect(summary.tasksMoved).toBe(2)
    expect(summary.timelineEventsMoved).toBe(1)
    // Tasks/timeline repointed to the keeper.
    expect((writesTo('tasks', 'update')[0].payload as { lead_id: string }).lead_id).toBe('lead-1')
    expect((writesTo('activity_events', 'update')[0].payload as { lead_id: string }).lead_id).toBe('lead-1')
    // The other record is archived with a pointer to the keeper.
    const archive = writesTo('saved_leads', 'update')[0].payload as { archived_at: string; merged_into_lead_id: string }
    expect(archive.archived_at).toBeTruthy()
    expect(archive.merged_into_lead_id).toBe('lead-1')
    // Nothing is deleted anywhere in a merge.
    expect(writes.some((write) => write.op === 'delete')).toBe(false)
  })

  it('refuses to merge a prospect with itself or an archived keeper', async () => {
    const { client } = fakeSupabase({ saved_leads: { rows: [{ id: 'saved-1', lead_id: 'lead-1', archived_at: '2026-12-11T09:00:00Z' }] } })
    await expect(mergeProspects(client, { userId: 'user-1', workspaceId: 'ws-1', keeperLeadId: 'lead-1', otherLeadId: 'lead-1' }))
      .rejects.toThrow(/two different prospects/)
    await expect(mergeProspects(client, { userId: 'user-1', workspaceId: 'ws-1', keeperLeadId: 'lead-1', otherLeadId: 'lead-2' }))
      .rejects.toThrow(/keeper is archived/)
  })

  it('restore clears the archive and keeps the record', async () => {
    const { client, writesTo } = fakeSupabase({
      saved_leads: { rows: [{ id: 'saved-2', lead_id: 'lead-2', company: 'Alpha', archived_at: '2026-12-11T09:00:00Z' }] },
      triage_archive: { rows: [] },
      activity_events: { rows: [] },
    })
    await restoreProspect(client, { userId: 'user-1', leadId: 'lead-2' })
    const update = writesTo('saved_leads', 'update')[0].payload as { archived_at: null; merged_into_lead_id: null }
    expect(update.archived_at).toBeNull()
    expect(update.merged_into_lead_id).toBeNull()
  })
})
