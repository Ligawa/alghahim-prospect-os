import { describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  activityByDay,
  activityWindowStart,
  loadRecentActivity,
  nairobiDayKey,
  recordActivityEvent,
  recordActivityEvents,
} from '@/lib/activity-events'
import { fakeSupabase } from './helpers/fake-supabase'

// Friday 11 Dec 2026, 12:46 EAT = 09:46 UTC — when Wilson reported the
// empty chart after a morning of contact saves, enrolments, sequence
// sends and task creation.
const NOW = new Date('2026-12-11T09:46:00Z')

describe('activityByDay (Africa/Nairobi bucketing)', () => {
  it('counts today\'s late-morning EAT activity on today', () => {
    const series = activityByDay([
      { created_at: '2026-12-11T09:16:00Z' }, // 12:16 EAT
      { created_at: '2026-12-11T09:17:00Z' }, // 12:17 EAT
      { created_at: '2026-12-10T09:00:00Z' },
    ], NOW)
    expect(series).toHaveLength(7)
    expect(series[6]).toMatchObject({ dayKey: '2026-12-11', label: 'Fri', count: 2 })
    expect(series[5]).toMatchObject({ dayKey: '2026-12-10', count: 1 })
    expect(series.slice(0, 5).every((day) => day.count === 0)).toBe(true)
  })

  it('buckets by Nairobi day, not UTC day, across midnight EAT', () => {
    // 21:30 UTC on 11 Dec is 00:30 EAT on 12 Dec.
    expect(nairobiDayKey('2026-12-11T21:30:00Z')).toBe('2026-12-12')
    // 20:59 UTC is still 23:59 EAT on 11 Dec.
    expect(nairobiDayKey('2026-12-11T20:59:00Z')).toBe('2026-12-11')
    const series = activityByDay([{ created_at: '2026-12-10T21:30:00Z' }], NOW)
    // 00:30 EAT on 11 Dec — today, even though UTC says 10 Dec.
    expect(series[6].count).toBe(1)
    expect(series[5].count).toBe(0)
  })

  it('drops events before the 7-day window and invalid timestamps', () => {
    const series = activityByDay([
      { created_at: '2026-12-04T20:59:00Z' }, // 23:59 EAT 4 Dec: day before window
      { created_at: '2026-12-04T21:00:00Z' }, // 00:00 EAT 5 Dec: first window day
      { created_at: 'not-a-date' },
    ], NOW)
    expect(series[0]).toMatchObject({ dayKey: '2026-12-05', count: 1 })
    expect(series.reduce((sum, day) => sum + day.count, 0)).toBe(1)
  })

  it('window starts at Nairobi midnight six days before today', () => {
    // 5 Dec 2026 00:00 EAT = 4 Dec 21:00 UTC.
    expect(activityWindowStart(NOW).toISOString()).toBe('2026-12-04T21:00:00.000Z')
  })
})

describe('recordActivityEvent(s)', () => {
  it('inserts lead_id (leads.id), event_type and summary/actor in details', async () => {
    const { client, writesTo } = fakeSupabase()
    await recordActivityEvent(client, {
      leadId: 'lead-1',
      eventType: 'contact_saved',
      summary: 'Saved contact Amina for Acme Ltd.',
      actorId: 'user-1',
      details: { source: 'manual' },
    })
    expect(writesTo('activity_events', 'insert')).toEqual([{
      table: 'activity_events',
      op: 'insert',
      payload: [{
        lead_id: 'lead-1',
        event_type: 'contact_saved',
        details: { source: 'manual', summary: 'Saved contact Amina for Acme Ltd.', actor_id: 'user-1' },
        created_at: expect.any(String),
      }],
    }])
  })

  it('batches enrolment events into one insert and skips empty input', async () => {
    const { client, writesTo } = fakeSupabase()
    await recordActivityEvents(client, [])
    await recordActivityEvents(client, [
      { leadId: 'lead-1', eventType: 'sequence_enrolled', summary: 'Enrolled in sequence "Pilot".', actorId: 'user-1' },
      { leadId: 'lead-2', eventType: 'sequence_enrolled', summary: 'Enrolled in sequence "Pilot".', actorId: 'user-1' },
    ])
    const inserts = writesTo('activity_events', 'insert')
    expect(inserts).toHaveLength(1)
    expect(inserts[0].payload).toHaveLength(2)
  })

  it('never throws when the insert fails — the user action already succeeded', async () => {
    const failing = {
      from: () => ({ insert: () => Promise.resolve({ error: { message: 'RLS denied' } }) }),
    } as unknown as SupabaseClient
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(recordActivityEvent(failing, {
      leadId: 'lead-1', eventType: 'task_created', summary: 'Created task: Call',
    })).resolves.toMatchObject({ recorded: false })
    expect(logged).toHaveBeenCalled()
    logged.mockRestore()
  })
})

type Row = Record<string, unknown>

/** Stateful-enough fake: applies eq/in/gte filters to seeded rows. */
function activityFake(rows: Row[]) {
  const queries: { filters: [string, string, unknown][] }[] = []
  function builder() {
    const filters: [string, string, unknown][] = []
    const chain: Record<string, unknown> = {}
    chain.select = () => chain
    chain.eq = (column: string, value: unknown) => { filters.push(['eq', column, value]); return chain }
    chain.in = (column: string, value: unknown) => { filters.push(['in', column, value]); return chain }
    chain.gte = (column: string, value: unknown) => { filters.push(['gte', column, value]); return chain }
    chain.order = () => chain
    chain.limit = () => chain
    chain.then = (resolve: (value: unknown) => unknown) => {
      queries.push({ filters })
      const data = rows.filter((row) => filters.every(([op, column, value]) => {
        if (op === 'in') return (value as unknown[]).includes(row[column])
        if (op === 'gte') return String(row[column]) >= String(value)
        if (column === 'details->>actor_id') return (row.details as Row | null)?.actor_id === value
        return row[column] === value
      }))
      return Promise.resolve({ data, error: null }).then(resolve)
    }
    return chain
  }
  return { client: { from: () => builder() } as unknown as SupabaseClient, queries }
}

describe('loadRecentActivity (dashboard read scoping)', () => {
  const rows: Row[] = [
    { id: 'a', lead_id: 'lead-1', event_type: 'contact_saved', details: { actor_id: 'user-1' }, created_at: '2026-12-11T09:16:00Z' },
    { id: 'b', lead_id: 'lead-2', event_type: 'sequence_email_sent', details: { actor_id: 'teammate' }, created_at: '2026-12-11T09:17:00Z' },
    { id: 'c', lead_id: 'lead-9', event_type: 'task_created', details: { actor_id: 'user-1' }, created_at: '2026-12-11T08:00:00Z' },
    { id: 'd', lead_id: 'lead-9', event_type: 'task_created', details: { actor_id: 'someone-else' }, created_at: '2026-12-11T08:30:00Z' },
    { id: 'e', lead_id: 'lead-1', event_type: 'prospect_saved', details: {}, created_at: '2026-11-20T08:00:00Z' },
  ]

  it('returns own-actor and saved-prospect events in window, deduped, newest first', async () => {
    const { client } = activityFake(rows)
    const activity = await loadRecentActivity(client, {
      userId: 'user-1',
      savedLeadIds: ['lead-1', 'lead-2'],
      now: NOW,
    })
    // a: both scopes (deduped), b: saved prospect, c: own actor.
    // d: neither scope. e: outside the 7-day window.
    expect(activity.map((row) => row.id)).toEqual(['b', 'a', 'c'])
  })

  it('still loads own-actor events when the user has saved nothing', async () => {
    const { client, queries } = activityFake(rows)
    const activity = await loadRecentActivity(client, { userId: 'user-1', savedLeadIds: [], now: NOW })
    expect(activity.map((row) => row.id)).toEqual(['a', 'c'])
    expect(queries).toHaveLength(1)
  })
})
