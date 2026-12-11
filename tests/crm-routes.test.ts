import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextResponse } from 'next/server'

const mocks = vi.hoisted(() => ({
  authorizeWorkspace: vi.fn(),
  crmWorkspaceError: vi.fn(),
}))

vi.mock('@/lib/workspace-authorization', () => ({
  authorizeWorkspace: mocks.authorizeWorkspace,
}))

vi.mock('@/lib/crm-access', () => ({
  crmWorkspaceError: mocks.crmWorkspaceError,
}))

import { GET as getTickets, POST as createTicket } from '@/app/api/crm/tickets/route'
import { GET as getAutomations, POST as createAutomation } from '@/app/api/crm/automations/route'
import { GET as getReports } from '@/app/api/crm/reports/route'
import { GET as getProspect } from '@/app/api/prospects/[id]/route'

function tableQuery(result: unknown) {
  const builder: Record<string, unknown> = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnThis(),
    gte: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    range: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data: result, error: null }),
  }
  builder.then = (resolve: (value: { data: unknown; error: null }) => void) =>
    resolve({ data: result, error: null })
  return builder
}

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

  it('returns the saved prospect emails and a differing discovered website', async () => {
    const saved = {
      lead_id: 'lead-1',
      company: 'Sheffield Cargo Logistics',
      industry: 'Logistics',
      location: 'Nairobi',
      website: 'https://sheffieldlogistics.com',
      phone: '+254722000000',
      emails: ['info@sheffieldlogistics.com'],
      contact_links: [],
      rating: null,
      reviews_count: null,
      maps_url: null,
      status: 'new',
      notes: null,
    }
    const service = {
      from: vi.fn((table: string) => tableQuery(
        table === 'workspaces' ? { crm_enabled: true }
          : table === 'saved_leads' ? saved
            : table === 'leads' ? { website: 'https://sheffieldlogistics.co.ke' }
              : null,
      )),
    }
    mocks.authorizeWorkspace.mockResolvedValueOnce({ service, user: { id: 'user-1' } })

    const response = requireResponse(await getProspect(
      request('/api/prospects/lead-1?workspaceId=00000000-0000-0000-0000-000000000001'),
      { params: Promise.resolve({ id: 'lead-1' }) },
    ))

    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.saved).toBe(true)
    expect(body.prospect.emails).toEqual(['info@sheffieldlogistics.com'])
    expect(body.discoveredWebsite).toBe('https://sheffieldlogistics.co.ke')
  })

  it('omits the discovered website when it matches the saved one', async () => {
    const saved = {
      lead_id: 'lead-1',
      company: 'Sheffield Cargo Logistics',
      industry: 'Logistics',
      location: 'Nairobi',
      website: 'https://sheffieldlogistics.com',
      phone: '+254722000000',
      emails: ['info@sheffieldlogistics.com'],
      contact_links: [],
      rating: null,
      reviews_count: null,
      maps_url: null,
      status: 'new',
      notes: null,
    }
    const service = {
      from: vi.fn((table: string) => tableQuery(
        table === 'workspaces' ? { crm_enabled: true }
          : table === 'saved_leads' ? saved
            : table === 'leads' ? { website: 'https://sheffieldlogistics.com/' }
              : null,
      )),
    }
    mocks.authorizeWorkspace.mockResolvedValueOnce({ service, user: { id: 'user-1' } })

    const response = requireResponse(await getProspect(
      request('/api/prospects/lead-1?workspaceId=00000000-0000-0000-0000-000000000001'),
      { params: Promise.resolve({ id: 'lead-1' }) },
    ))

    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.discoveredWebsite).toBeNull()
  })

  it('applies the requested range to the CRM report activity window', async () => {
    const gteCalls: unknown[][] = []
    const service = {
      from: vi.fn(() => {
        const builder = tableQuery([]) as Record<string, unknown>
        builder.gte = vi.fn((...args: unknown[]) => { gteCalls.push(args); return builder })
        return builder
      }),
    }
    mocks.authorizeWorkspace.mockResolvedValueOnce({ service, user: { id: 'user-1' } })
    mocks.crmWorkspaceError.mockResolvedValueOnce(null)

    const response = requireResponse(await getReports(request('/api/crm/reports?workspaceId=00000000-0000-0000-0000-000000000001&range=7')))

    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.range).toBe(7)
    expect(body.activityInRange).toBe(0)
    const cutoff = new Date(gteCalls[0][1] as string).getTime()
    expect(Date.now() - cutoff).toBeGreaterThan(6 * 86400000)
    expect(Date.now() - cutoff).toBeLessThan(8 * 86400000)
  })
})
