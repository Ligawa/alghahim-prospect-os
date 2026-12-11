import { describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { normaliseOutcomeLeadIds, writeLeadOutcome } from '@/lib/lead-outcomes'
import { recordActivityEvent } from '@/lib/activity-events'
import { summarizeDashboardWidgets } from '@/lib/dashboard-widgets'

/** Outcome fake whose FK rejects `leads.id` and accepts `saved_leads.id`. */
function outcomeFake(acceptLeadId: string) {
  const upserts: Record<string, unknown>[] = []
  const client = {
    from: () => ({
      upsert: (payload: Record<string, unknown>) => {
        upserts.push(payload)
        return {
          select: () => ({
            single: async () => payload.lead_id === acceptLeadId
              ? { data: { ...payload, updated_at: '2026-12-11T10:00:00Z' }, error: null }
              : { data: null, error: { code: '23503', message: 'insert or update on table "lead_outcomes" violates foreign key constraint "lead_outcomes_lead_id_fk"' } },
          }),
        }
      },
    }),
  }
  return { client: client as never, upserts }
}

describe('writeLeadOutcome (stage change, Phase 3 live test)', () => {
  it('board move with no deal value writes 0, never null (NOT NULL column)', async () => {
    const { client, upserts } = outcomeFake('lead-1')
    const result = await writeLeadOutcome(client, {
      leadId: 'lead-1', savedLeadRowId: 'saved-row-1', userId: 'user-1', stage: 'contacted',
    })
    expect(result.error).toBeNull()
    expect(upserts[0]).toMatchObject({ lead_id: 'lead-1', stage: 'contacted', deal_value: 0 })
  })

  it('retries with the saved row id when the FK rejects leads.id', async () => {
    const { client, upserts } = outcomeFake('saved-row-1')
    const result = await writeLeadOutcome(client, {
      leadId: 'lead-1', savedLeadRowId: 'saved-row-1', userId: 'user-1', stage: 'contacted', dealValue: 1,
    })
    expect(result.error).toBeNull()
    expect(result.usedLeadId).toBe('saved-row-1')
    expect(upserts.map((row) => row.lead_id)).toEqual(['lead-1', 'saved-row-1'])
  })

  it('does not retry a non-FK error', async () => {
    const upserts: unknown[] = []
    const client = {
      from: () => ({
        upsert: (payload: unknown) => {
          upserts.push(payload)
          return { select: () => ({ single: async () => ({ data: null, error: { code: '42501', message: 'permission denied' } }) }) }
        },
      }),
    }
    const result = await writeLeadOutcome(client as never, {
      leadId: 'lead-1', savedLeadRowId: 'saved-row-1', userId: 'user-1', stage: 'contacted',
    })
    expect(result.error?.code).toBe('42501')
    expect(upserts).toHaveLength(1)
  })
})

describe('normaliseOutcomeLeadIds (board/forecast joins)', () => {
  it('maps saved-row-keyed outcomes back to leads.id, leaves others alone', () => {
    const outcomes = [
      { lead_id: 'saved-row-1', stage: 'contacted', deal_value: 0 },
      { lead_id: 'lead-2', stage: 'won', deal_value: 5000 },
    ]
    const saved = [
      { id: 'saved-row-1', lead_id: 'lead-1' },
      { id: 'saved-row-2', lead_id: 'lead-2' },
    ]
    expect(normaliseOutcomeLeadIds(outcomes, saved).map((row) => row.lead_id)).toEqual(['lead-1', 'lead-2'])
  })
})

describe('recordActivityEvent FK fallback (empty activity chart)', () => {
  it('retries keyed by saved_leads.id when leads.id is FK-rejected', async () => {
    const inserts: { lead_id: string }[][] = []
    const client = {
      from: (table: string) => {
        if (table === 'saved_leads') {
          const chain: Record<string, unknown> = {}
          chain.select = () => chain
          chain.eq = () => chain
          chain.limit = () => chain
          chain.maybeSingle = async () => ({ data: { id: 'saved-row-1' }, error: null })
          return chain
        }
        return {
          insert: async (rows: { lead_id: string }[]) => {
            inserts.push(rows)
            return rows[0].lead_id === 'saved-row-1'
              ? { error: null }
              : { error: { code: '23503', message: 'violates foreign key constraint' } }
          },
        }
      },
    } as unknown as SupabaseClient
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    await recordActivityEvent(client, {
      leadId: 'lead-1', eventType: 'form_submitted', summary: 'Submitted form', actorId: 'user-1',
    })
    expect(inserts.map((rows) => rows[0].lead_id)).toEqual(['lead-1', 'saved-row-1'])
    logged.mockRestore()
  })
})

describe('summarizeDashboardWidgets (Overview audit)', () => {
  it('176 saved prospects, no outcomes: New prospects 176, industries from saved rows', () => {
    const saved = Array.from({ length: 176 }, (_, index) => ({
      lead_id: `lead-${index}`,
      company: `Business ${index}`,
      industry: index < 100 ? 'School' : 'Hotel',
    }))
    const summary = summarizeDashboardWidgets(saved, [])
    expect(summary.newProspects).toBe(176)
    expect(summary.activeDeals).toHaveLength(176)
    expect(summary.byStage.find((stage) => stage.id === 'new')?.count).toBe(176)
    expect(summary.topIndustries).toEqual([['School', 100], ['Hotel', 76]])
    expect(summary.valuedDeals).toHaveLength(0)
    expect(summary.wonDeals).toHaveLength(0)
    expect(summary.lostDeals).toHaveLength(0)
  })

  it('stage moves and values land in the right widgets, contacted included', () => {
    const saved = [
      { lead_id: 'lead-1', company: 'A', industry: 'School' },
      { lead_id: 'lead-2', company: 'B', industry: null },
      { lead_id: 'lead-3', company: 'C', industry: 'Hotel' },
    ]
    const outcomes = [
      { lead_id: 'lead-1', stage: 'contacted', deal_value: 0 },
      { lead_id: 'lead-2', stage: 'won', deal_value: 50000 },
      { lead_id: 'lead-3', stage: 'lost', deal_value: 20000 },
    ]
    const summary = summarizeDashboardWidgets(saved, outcomes)
    expect(summary.newProspects).toBe(0)
    expect(summary.byStage.find((stage) => stage.id === 'contacted')).toMatchObject({ count: 1, value: 0 })
    expect(summary.pipelineValue).toBe(0)
    expect(summary.wonValue).toBe(50000)
    expect(summary.topIndustries).toContainEqual(['Other', 1])
  })
})
