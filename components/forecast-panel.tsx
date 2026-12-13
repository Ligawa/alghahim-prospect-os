'use client'

import { useCallback, useEffect, useState } from 'react'
import { formatMoney } from '@/lib/currency'

type StageForecast = { stage: string; count: number; totalValue: number; weightedValue: number }
type Forecast = {
  openPipelineValue: number
  weightedPipelineValue: number
  dealsWithNoValue: number
  perStage: StageForecast[]
  expectedClosesThisMonth: { count: number; weightedValue: number }
  wonThisQuarter: { count: number; value: number }
  lostThisQuarter: { count: number; value: number }
}

const STAGE_LABELS: Record<string, string> = { new: 'New', contacted: 'Contacted', qualified: 'Qualified', proposal: 'Proposal', negotiation: 'Negotiation', won: 'Won', lost: 'Lost' }

function formatValue(value: number | null, currencyCode: string): string {
  if (value === null) return 'No value set'
  return formatMoney(value, currencyCode)
}

/**
 * Forecast (plan §3.2): weighted pipeline by stage, expected closes this
 * month, won vs lost this quarter. Forecasts are labelled as forecasts,
 * not revenue. Deals with no value entered show "No value set", never 0.
 */
export function ForecastPanel({ workspaceId, currencyCode = 'KES' }: { workspaceId: string | null; currencyCode?: string }) {
  const formatKes = (value: number | null) => formatValue(value, currencyCode)
  const [forecast, setForecast] = useState<Forecast | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    if (!workspaceId) { setLoading(false); return }
    setLoading(true)
    setError('')
    try {
      const response = await fetch(`/api/deals/forecast?workspaceId=${encodeURIComponent(workspaceId)}`, { cache: 'no-store' })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'Forecast could not be loaded.')
      setForecast(body.forecast)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Forecast could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [workspaceId])

  useEffect(() => { void load() }, [load])
  // Stage moves dispatch crm-dashboard-refresh; without listening the
  // forecast table showed pre-move figures until reload (11 Dec).
  useEffect(() => {
    const refresh = () => { void load() }
    window.addEventListener('crm-dashboard-refresh', refresh)
    return () => window.removeEventListener('crm-dashboard-refresh', refresh)
  }, [load])

  if (!workspaceId || loading) return null
  if (error || !forecast) return <p className="text-sm text-muted-foreground">{error || 'Forecast unavailable.'}</p>

  return (
    <div className="rounded-2xl border border-border bg-card p-5">
      <h3 className="font-semibold">Forecast</h3>
      <p className="mt-1 text-xs text-muted-foreground">A forecast, not revenue. Expected close uses each deal&apos;s next-action date. Deals with no value entered show &ldquo;No value set&rdquo;, never 0.</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-border p-3"><p className="text-xs text-muted-foreground">Open pipeline</p><p className="mt-1 text-lg font-semibold">{forecast.openPipelineValue > 0 ? formatKes(forecast.openPipelineValue) : 'No value set'}</p></div>
        <div className="rounded-xl border border-border p-3"><p className="text-xs text-muted-foreground">Weighted pipeline</p><p className="mt-1 text-lg font-semibold">{forecast.weightedPipelineValue > 0 ? formatKes(forecast.weightedPipelineValue) : 'No value set'}</p></div>
        <div className="rounded-xl border border-border p-3"><p className="text-xs text-muted-foreground">Expected this month ({forecast.expectedClosesThisMonth.count} deal{forecast.expectedClosesThisMonth.count === 1 ? '' : 's'})</p><p className="mt-1 text-lg font-semibold">{forecast.expectedClosesThisMonth.weightedValue > 0 ? formatKes(forecast.expectedClosesThisMonth.weightedValue) : 'No value set'}</p></div>
        <div className="rounded-xl border border-border p-3"><p className="text-xs text-muted-foreground">Won this quarter</p><p className="mt-1 text-lg font-semibold">{forecast.wonThisQuarter.count} · {forecast.wonThisQuarter.value > 0 ? formatKes(forecast.wonThisQuarter.value) : 'No value set'}</p></div>
      </div>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-96 text-sm">
          <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-2 pr-3 font-medium">Stage</th><th className="py-2 pr-3 font-medium">Deals</th><th className="py-2 pr-3 font-medium">Value</th><th className="py-2 font-medium">Weighted</th></tr></thead>
          <tbody>
            {forecast.perStage.map((stage) => (
              <tr key={stage.stage} className="border-t border-border">
                <td className="py-2 pr-3">{STAGE_LABELS[stage.stage] ?? stage.stage}</td>
                <td className="py-2 pr-3">{stage.count}</td>
                <td className="py-2 pr-3">{stage.totalValue > 0 ? formatKes(stage.totalValue) : 'No value set'}</td>
                <td className="py-2">{stage.weightedValue > 0 ? formatKes(stage.weightedValue) : 'No value set'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-muted-foreground">Lost this quarter: {forecast.lostThisQuarter.count} deal(s){forecast.lostThisQuarter.value > 0 ? ` · ${formatKes(forecast.lostThisQuarter.value)}` : ''}. {forecast.dealsWithNoValue > 0 ? `${forecast.dealsWithNoValue} deal(s) have no value set.` : ''}</p>
    </div>
  )
}
