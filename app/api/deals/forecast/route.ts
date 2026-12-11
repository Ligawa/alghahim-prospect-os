import { NextResponse } from 'next/server'
import { authorizeWorkspace } from '@/lib/workspace-authorization'
import { forecastSummary } from '@/lib/deals'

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
    const { data, error } = await auth.service
      .from('lead_outcomes')
      .select('lead_id, stage, deal_value, probability, next_action_at')
      .eq('user_id', auth.user.id)
    if (error) return NextResponse.json({ error: 'The forecast could not be loaded.' }, { status: 500 })
    return NextResponse.json({ forecast: forecastSummary((data ?? []) as never[]) })
  } catch (reason) {
    console.error('[deals] failed to load forecast', reason)
    return NextResponse.json({ error: 'The forecast could not be loaded.' }, { status: 500 })
  }
}
