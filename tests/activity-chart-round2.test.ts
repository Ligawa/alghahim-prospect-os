import { describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  activityByDay,
  activityWarning,
  loadRecentActivity,
  recordActivityEvent,
  recordActivityEvents,
} from '@/lib/activity-events'
import { summarizeDashboardWidgets } from '@/lib/dashboard-widgets'

// Round 2 (11 Dec 2026): after PR #42 the chart still showed 0 live
// even though stage move / contact save / booking succeeded. Writers
// fire with leads.id + details.actor_id and the dashboard reads by
// actor, so the inserts themselves must be rejected by the live
// table (created outside migrations, shape unverifiable from code)
// for a reason other than the FK convention. These tests pin the
// adaptive writer: each rejection shape retries correctly, failures
// are returned (never silent), and a written row is exactly what the
// dashboard read + chart aggregation count.

type Row = Record<string, unknown>
type DbError = { code: string; message: string; details?: string; hint?: string }

/** Fake client whose activity_events insert rejects per a script. */
function scriptedClient(reject: (row: Row, attempt: number) => DbError | null, savedRowId = 'saved-row-1') {
  const inserts: Row[][] = []
  const client = {
    from: (table: string) => {
      if (table === 'saved_leads') {
        const chain: Record<string, unknown> = {}
        chain.select = () => chain
        chain.eq = () => chain
        chain.limit = () => chain
        chain.maybeSingle = async () => ({ data: { id: savedRowId }, error: null })
        return chain
      }
      return {
        insert: async (rows: Row[]) => {
          inserts.push(rows.map((row) => ({ ...row })))
          const error = reject(rows[0], inserts.length)
          return { error }
        },
      }
    },
  } as unknown as SupabaseClient
  return { client, inserts }
}

const INPUT = {
  leadId: 'lead-1',
  eventType: 'pipeline_updated',
  summary: 'Pipeline moved to contacted',
  actorId: 'user-1',
  workspaceId: 'workspace-1',
  createdAt: '2026-12-11T10:55:00.000Z',
}

describe('recordActivityEvent adaptive writer (round 2)', () => {
  it('plain insert sets created_at explicitly so the chart window counts it', async () => {
    const { client, inserts } = scriptedClient(() => null)
    const result = await recordActivityEvent(client, INPUT)
    expect(result).toMatchObject({ recorded: true, attempts: 1 })
    expect(inserts[0][0]).toMatchObject({
      lead_id: 'lead-1',
      event_type: 'pipeline_updated',
      created_at: '2026-12-11T10:55:00.000Z',
      details: { summary: 'Pipeline moved to contacted', actor_id: 'user-1' },
    })
  })

  it('fills user_id then workspace_id when the live table requires them (23502)', async () => {
    const { client, inserts } = scriptedClient((row) => {
      if (row.user_id == null) return { code: '23502', message: 'null value in column "user_id" of relation "activity_events" violates not-null constraint' }
      if (row.workspace_id == null) return { code: '23502', message: 'null value in column "workspace_id" of relation "activity_events" violates not-null constraint' }
      return null
    })
    const result = await recordActivityEvent(client, INPUT)
    expect(result.recorded).toBe(true)
    expect(inserts.at(-1)?.[0]).toMatchObject({ user_id: 'user-1', workspace_id: 'workspace-1' })
  })

  it('drops a column the live table does not have (PGRST204)', async () => {
    const { client, inserts } = scriptedClient((row) =>
      'created_at' in row
        ? { code: 'PGRST204', message: "Could not find the 'created_at' column of 'activity_events' in the schema cache" }
        : null)
    const result = await recordActivityEvent(client, INPUT)
    expect(result.recorded).toBe(true)
    expect(inserts.at(-1)?.[0]).not.toHaveProperty('created_at')
  })

  it('preserves the original event type when a check constraint rejects it (23514)', async () => {
    const { client, inserts } = scriptedClient((row) =>
      row.event_type === 'pipeline_updated'
        ? { code: '23514', message: 'new row for relation "activity_events" violates check constraint "activity_events_event_type_check"' }
        : null)
    const result = await recordActivityEvent(client, INPUT)
    expect(result.recorded).toBe(true)
    expect(inserts.at(-1)?.[0]).toMatchObject({
      event_type: 'note',
      details: { original_event_type: 'pipeline_updated', summary: 'Pipeline moved to contacted' },
    })
  })

  it('keys by saved row id on FK rejection, using the caller-resolved id without a lookup', async () => {
    const { client, inserts } = scriptedClient((row) =>
      row.lead_id === 'saved-row-9' ? null : { code: '23503', message: 'violates foreign key constraint "activity_events_lead_id_fkey"' })
    const result = await recordActivityEvent(client, { ...INPUT, savedLeadRowId: 'saved-row-9' })
    expect(result.recorded).toBe(true)
    expect(inserts.map((rows) => rows[0].lead_id)).toEqual(['lead-1', 'saved-row-9'])
  })

  it('returns and logs the failure instead of swallowing it (permission denied)', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { client } = scriptedClient(() => ({ code: '42501', message: 'permission denied for table activity_events' }))
    const result = await recordActivityEvent(client, INPUT)
    expect(result.recorded).toBe(false)
    expect(result.error).toMatchObject({ code: '42501' })
    expect(activityWarning(result)).toContain('42501')
    expect(logged).toHaveBeenCalled()
    logged.mockRestore()
  })

  it('batch rejection falls back per event so one bad row cannot block the rest', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { client, inserts } = scriptedClient((row, attempt) =>
      attempt === 1 ? { code: '23514', message: 'violates check constraint "activity_events_event_type_check"' } : null)
    const result = await recordActivityEvents(client, [
      INPUT,
      { ...INPUT, leadId: 'lead-2', eventType: 'contact_saved', summary: 'Saved contact' },
    ])
    expect(result.recorded).toBe(true)
    expect(inserts.length).toBeGreaterThan(1)
    logged.mockRestore()
  })
})

describe('written row matches dashboard read scope + chart (round 2)', () => {
  it('an event written today is loaded by actor scope and counted on today', async () => {
    // Stateful fake: inserts land in a table the read queries filter.
    const table: Row[] = []
    const client = {
      from: (name: string) => {
        if (name === 'saved_leads') {
          const chain: Record<string, unknown> = {}
          chain.select = () => chain
          chain.eq = () => chain
          chain.limit = () => chain
          chain.maybeSingle = async () => ({ data: { id: 'saved-row-1' }, error: null })
          return chain
        }
        const filters: [string, string, unknown][] = []
        const chain: Record<string, unknown> = {}
        chain.insert = async (rows: Row[]) => {
          rows.forEach((row, index) => table.push({ id: `event-${table.length + index}`, ...row }))
          return { error: null }
        }
        chain.select = () => chain
        chain.eq = (column: string, value: unknown) => { filters.push(['eq', column, value]); return chain }
        chain.in = (column: string, value: unknown) => { filters.push(['in', column, value]); return chain }
        chain.gte = (column: string, value: unknown) => { filters.push(['gte', column, value]); return chain }
        chain.order = () => chain
        chain.limit = () => chain
        chain.then = (resolve: (value: unknown) => unknown) => {
          const data = table.filter((row) => filters.every(([op, column, value]) => {
            if (op === 'in') return (value as unknown[]).includes(row[column])
            if (op === 'gte') return String(row[column]) >= String(value)
            if (column === 'details->>actor_id') return (row.details as Row | null)?.actor_id === value
            return row[column] === value
          }))
          return Promise.resolve({ data, error: null }).then(resolve)
        }
        return chain
      },
    } as unknown as SupabaseClient

    const now = new Date('2026-12-11T10:55:00Z') // 13:55 EAT
    for (const eventType of ['pipeline_updated', 'contact_saved', 'meeting_booked', 'form_submitted', 'task_created']) {
      const result = await recordActivityEvent(client, { ...INPUT, eventType, createdAt: now.toISOString() })
      expect(result.recorded).toBe(true)
    }
    const activity = await loadRecentActivity(client, {
      userId: 'user-1',
      savedLeadIds: ['lead-1'],
      savedLeadRowIds: ['saved-row-1'],
      now,
    })
    expect(activity).toHaveLength(5)
    const series = activityByDay(activity, now)
    expect(series[6]).toMatchObject({ dayKey: '2026-12-11', count: 5 })
  })
})

describe('Overview partials (round 2)', () => {
  it('byStage carries every stage with counts and zero values shown', () => {
    const summary = summarizeDashboardWidgets(
      [{ lead_id: 'lead-1' }, { lead_id: 'lead-2' }],
      [{ lead_id: 'lead-1', stage: 'contacted', deal_value: 0 }],
    )
    expect(summary.byStage.map((stage) => stage.id)).toEqual(
      ['new', 'contacted', 'qualified', 'proposal', 'negotiation', 'won', 'lost'],
    )
    expect(summary.byStage.find((stage) => stage.id === 'contacted')).toMatchObject({ count: 1, value: 0 })
    expect(summary.byStage.find((stage) => stage.id === 'proposal')).toMatchObject({ count: 0, value: 0 })
  })

  it('topOpportunities: open only, value first, recency breaks ties', () => {
    const saved = [
      { lead_id: 'lead-1', company: 'A', updated_at: '2026-12-01T00:00:00Z' },
      { lead_id: 'lead-2', company: 'B', updated_at: '2026-12-10T00:00:00Z' },
      { lead_id: 'lead-3', company: 'C', updated_at: '2026-12-11T00:00:00Z' },
      { lead_id: 'lead-4', company: 'D', updated_at: '2026-12-11T00:00:00Z' },
    ]
    const outcomes = [
      { lead_id: 'lead-1', stage: 'proposal', deal_value: 90000, updated_at: '2026-12-02T00:00:00Z' },
      { lead_id: 'lead-2', stage: 'contacted', deal_value: 0, updated_at: '2026-12-10T00:00:00Z' },
      { lead_id: 'lead-4', stage: 'won', deal_value: 500000, updated_at: '2026-12-11T00:00:00Z' },
    ]
    const summary = summarizeDashboardWidgets(saved, outcomes)
    // lead-4 won (excluded), lead-1 highest value, then lead-3/lead-2
    // at zero value ordered by recency.
    expect(summary.topOpportunities.map((record) => record.lead.lead_id)).toEqual(['lead-1', 'lead-3', 'lead-2'])
  })
})
