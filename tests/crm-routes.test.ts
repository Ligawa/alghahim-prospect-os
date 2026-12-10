import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextResponse } from 'next/server'

const mocks = vi.hoisted(() => ({
  authorizeWorkspace: vi.fn(),
}))

vi.mock('@/lib/workspace-authorization', () => ({
  authorizeWorkspace: mocks.authorizeWorkspace,
}))

import { GET as getTickets, POST as createTicket } from '@/app/api/crm/tickets/route'
import { GET as getAutomations, POST as createAutomation } from '@/app/api/crm/automations/route'
import { GET as getReports } from '@/app/api/crm/reports/route'

function request(path: string, method = 'GET', body?: unknown) {
  return new Request(`http://localhost${path}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

function requireResponse(response: Response | undefined) {
  if (!response) throw new Error('Route did not return a response.')
  return response
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('CRM support, automation, and report routes', () => {
  it('requires a workspace for ticket and report reads', async () => {
    const ticketResponse = requireResponse(await getTickets(request('/api/crm/tickets')))
    const reportResponse = requireResponse(await getReports(request('/api/crm/reports')))

    expect(ticketResponse.status).toBe(400)
    expect(reportResponse.status).toBe(400)
    expect(mocks.authorizeWorkspace).not.toHaveBeenCalled()
  })

  it('requires a workspace for automation reads', async () => {
    const response = requireResponse(await getAutomations(request('/api/crm/automations')))

    expect(response.status).toBe(400)
    expect(mocks.authorizeWorkspace).not.toHaveBeenCalled()
  })

  it('rejects invalid ticket priorities before touching workspace data', async () => {
    const response = requireResponse(await createTicket(request('/api/crm/tickets', 'POST', {
      workspaceId: '00000000-0000-0000-0000-000000000001',
      companyLeadId: 'lead-1',
      title: 'Customer cannot sign in',
      priority: 'critical',
    })))

    expect(response.status).toBe(400)
    expect(mocks.authorizeWorkspace).not.toHaveBeenCalled()
  })

  it('rejects automation rules with a due date outside the supported range', async () => {
    const response = requireResponse(await createAutomation(request('/api/crm/automations', 'POST', {
      workspaceId: '00000000-0000-0000-0000-000000000001',
      name: 'Respond to new ticket',
      taskTitle: 'Review ticket',
      dueInDays: 31,
    })))

    expect(response.status).toBe(400)
    expect(mocks.authorizeWorkspace).not.toHaveBeenCalled()
  })

  it('returns workspace authorization failures without querying CRM data', async () => {
    mocks.authorizeWorkspace.mockResolvedValueOnce({
      response: NextResponse.json({ error: 'You do not have access to this workspace.' }, { status: 403 }),
    })

    const response = requireResponse(await getTickets(request('/api/crm/tickets?workspaceId=00000000-0000-0000-0000-000000000001')))

    expect(response.status).toBe(403)
    expect(mocks.authorizeWorkspace).toHaveBeenCalledOnce()
  })
})
