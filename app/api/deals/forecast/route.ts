import { NextResponse } from 'next/server'
import { authorizeWorkspace } from '@/lib/workspace-authorization'
import { forecastDeals, forecastSummary } from '@/lib/deals'
import { normaliseOutcomeLeadIds, withProbabilityFallback } from '@/lib/lead-outcomes'
import type { SupabaseClient } from '@supabase/supabase-js'

/** All saved prospect ids for the user, paginated (same pattern as the dashboard's getAllSavedProspects). Only ids are needed here. */
async function getSavedLeadIds(service: SupabaseClient, userId: string): Promise<{ id: string; lead_id: string }[]> {
  const pageSize = 1000
  const ids: { id: string; lead_id: string }[] = []
  for (let offset = 0; ; offset += pageSize) {
    // Archived (merged-away) prospects leave the forecast population,
    // matching the board. archived_at exists only after migration
    // 202612110002; fall back to ids only before that.
    let result = await service
      .from('saved_leads')
      .select('id, lead_id, archived_at')
      .eq('user_id', userId)
      .order('updated_at', { ascending: false })
      .range(offset, offset + pageSize - 1)
    if (result.error && (result.error.code === '42703' || result.error.code === 'PGRST204')) {
      result = await service
        .from('saved_leads')
        .select('id, lead_id')
        .eq('user_id', userId)
        .order('updated_at', { ascending: false })
        .range(offset, offset + pageSize - 1) as typeof result
    }
    const { data, error } = result
    if (error) throw error
    const page = (data ?? []) as { id: string; lead_id: string; archived_at?: string | null }[]
    ids.push(...page.filter((row) => !row.archived_at).map((row) => ({ id: row.id, lead_id: row.lead_id })))
    if (page.length < pageSize) return ids
  }
}

/**
 * Forecast (plan §3.2): weighted pipeline by stage, expected closes this
 * month, won vs lost this quarter. Forecasts are labelled as forecasts,
 * not revenue. Expected close uses the deal's next-action date as the
 * expected-close date — the app holds no separate close date.
 */
export async function GET(request: Request) {
  const workspaceId = new URL(request.url).searchParams.get('workspaceId')?.trim() ?? ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })
  const auth = await authorizeWorkspace(workspaceId)
  if ('response' in auth) return auth.response

  try {
    // `probability` only exists once migration 202612110001 has applied;
    // fall back to the same query without it when it does not. The
    // forecast then uses the stage defaults (see lib/deals.ts) instead of
    // failing the whole panel.
    const { data, error } = await withProbabilityFallback({
      with: () => auth.service.from('lead_outcomes').select('lead_id, stage, deal_value, probability, next_action_at').eq('user_id', auth.user.id),
      without: () => auth.service.from('lead_outcomes').select('lead_id, stage, deal_value, next_action_at').eq('user_id', auth.user.id),
    })
    if (error) return NextResponse.json({ error: 'The forecast could not be loaded.' }, { status: 500 })
    // The forecast must count the same deals the board counts: one per
    // saved prospect, defaulting to New when no outcome row exists yet.
    // Counting only `lead_outcomes` rows reported New 0 while the board
    // showed 171 in New (11 Dec 2026), because saving a prospect creates
    // no outcome row — only moving a deal does.
    const savedRows = await getSavedLeadIds(auth.service, auth.user.id)
    const outcomes = normaliseOutcomeLeadIds((data ?? []) as { lead_id: string }[], savedRows)
    return NextResponse.json({ forecast: forecastSummary(forecastDeals(savedRows.map((row) => row.lead_id), outcomes as never[])) })
  } catch (reason) {
    console.error('[deals] failed to load forecast', reason)
    return NextResponse.json({ error: 'The forecast could not be loaded.' }, { status: 500 })
  }
}
