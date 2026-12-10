import { NextResponse } from 'next/server'
import { authorizeWorkspace } from '@/lib/workspace-authorization'
import { crmWorkspaceError } from '@/lib/crm-access'

function setupError(error: { code?: string }) {
  const missingSchema = error.code === '42P01' || error.code === 'PGRST205'
  return NextResponse.json({
    error: missingSchema
      ? 'CRM reporting tables are not set up. Apply the CRM foundation migration, then reload.'
      : 'CRM reports could not be loaded. Please try again.',
  }, { status: missingSchema ? 503 : 500 })
}

export async function GET(request: Request) {
  const workspaceId = new URL(request.url).searchParams.get('workspaceId')?.trim() ?? ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })

  const auth = await authorizeWorkspace(workspaceId)
  if ('response' in auth) return auth.response
  const moduleError = await crmWorkspaceError(auth.service, workspaceId)
  if (moduleError) return moduleError

  const rawRange = Number(new URL(request.url).searchParams.get('range') ?? '30')
  const range = [7, 30, 90].includes(rawRange) ? rawRange : 30
  const [ticketsResult, activitiesResult, rulesResult] = await Promise.all([
    auth.service.from('crm_tickets').select('id, status, priority, created_at, updated_at').eq('workspace_id', workspaceId),
    auth.service.from('crm_activities').select('event_type, occurred_at').eq('workspace_id', workspaceId).gte('occurred_at', new Date(Date.now() - range * 86400000).toISOString()).limit(1000),
    auth.service.from('crm_automation_rules').select('id, enabled').eq('workspace_id', workspaceId),
  ])
  const queryError = ticketsResult.error ?? activitiesResult.error ?? rulesResult.error
  if (queryError) return setupError(queryError)

  const ticketRows = ticketsResult.data ?? []
  const activityRows = activitiesResult.data ?? []
  const ruleRows = rulesResult.data ?? []
  const countBy = <T, K extends keyof T>(rows: T[], key: K) =>
    rows.reduce<Record<string, number>>((counts, row) => {
      const value = String(row[key] ?? 'unknown')
      counts[value] = (counts[value] ?? 0) + 1
      return counts
    }, {})
  const resolvedRows = ticketRows.filter((ticket) => ticket.status === 'resolved')
  const resolutionHours = resolvedRows
    .map((ticket) => (Date.parse(ticket.updated_at) - Date.parse(ticket.created_at)) / 3600000)
    .filter((hours) => Number.isFinite(hours) && hours >= 0)
  const averageResolutionHours = resolutionHours.length
    ? Math.round(resolutionHours.reduce((sum, hours) => sum + hours, 0) / resolutionHours.length)
    : null

  return NextResponse.json({
    tickets: {
      total: ticketRows.length,
      open: ticketRows.filter((ticket) => ticket.status === 'open' || ticket.status === 'in_progress').length,
      waiting: ticketRows.filter((ticket) => ticket.status === 'waiting').length,
      resolved: resolvedRows.length,
      byStatus: countBy(ticketRows, 'status'),
      byPriority: countBy(ticketRows, 'priority'),
      averageResolutionHours,
    },
    activityByType: countBy(activityRows, 'event_type'),
    activityInRange: activityRows.length,
    range,
    automations: {
      total: ruleRows.length,
      enabled: ruleRows.filter((rule) => rule.enabled).length,
    },
    generatedAt: new Date().toISOString(),
  })
}
