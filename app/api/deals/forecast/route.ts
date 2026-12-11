import { NextResponse } from 'next/server'
import { authorizeWorkspace } from '@/lib/workspace-authorization'
import { forecastSummary } from '@/lib/deals'
import { withProbabilityFallback } from '@/lib/lead-outcomes'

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
    return NextResponse.json({ forecast: forecastSummary((data ?? []) as never[]) })
  } catch (reason) {
    console.error('[deals] failed to load forecast', reason)
    return NextResponse.json({ error: 'The forecast could not be loaded.' }, { status: 500 })
  }
}
