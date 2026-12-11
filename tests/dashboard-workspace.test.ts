import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  createServerClient: vi.fn(),
  createServiceClient: vi.fn(),
  headers: vi.fn(),
}))

vi.mock('@/lib/supabase/server', () => ({
  createServerClient: mocks.createServerClient,
  createServiceClient: mocks.createServiceClient,
}))

vi.mock('next/headers', () => ({
  headers: mocks.headers,
}))

import { GET as getDashboard } from '@/app/api/dashboard/route'

type Call = { method: string; args: unknown[] }
type Resolver = (table: string, calls: Call[]) => unknown[]

// Thenable recording builder, like the real supabase-js query builder:
// `maybeSingle` resolves one row, awaiting the chain resolves all rows.
function recordingClient(resolve: Resolver) {
  const callsByTable: { table: string; calls: Call[] }[] = []
  const client = {
    auth: {
      getUser: () => Promise.resolve({
        data: { user: { id: 'user-1', email: 'admin@alghahim.co.ke', app_metadata: {}, user_metadata: {} } },
        error: null,
      }),
    },
    from: (table: string) => {
      const calls: Call[] = []
      callsByTable.push({ table, calls })
      const chain: Record<string, unknown> = {}
      for (const method of ['select', 'eq', 'neq', 'in', 'gte', 'lte', 'order', 'limit', 'range', 'or']) {
        chain[method] = (...args: unknown[]) => { calls.push({ method, args }); return chain }
      }
      chain.maybeSingle = () => {
        const rows = resolve(table, calls) as unknown[]
        return Promise.resolve({ data: rows[0] ?? null, error: null })
      }
      chain.then = (onFulfilled: (value: unknown) => unknown, onRejected?: (reason: unknown) => unknown) =>
        Promise.resolve({ data: resolve(table, calls), error: null }).then(onFulfilled, onRejected)
      return chain
    },
  }
  return { client, callsByTable }
}

function callValue(calls: Call[], method: string, index = 0) {
  return calls.filter((call) => call.method === method)[index]?.args
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('GET /api/dashboard — workspace query and discovery ids', () => {
  it('loads the workspace without selecting the non-existent industry column and resolves mixed discovery ids', async () => {
    const datasetPlaceId = 'east-africa:9f2c4a1b8d3e4f5a6b7c8d9e0f1a2b3c'
    const uuidLeadId = '22222222-2222-4222-8222-222222222222'
    const datasetLead = {
      id: '00000000-0000-0000-0000-000000000101',
      place_id: datasetPlaceId,
      company: 'Babadogo Secondary School',
      industry: 'Education',
      location: 'Nairobi',
      website: 'https://babadogo.sc.ke',
      phone: '+254700000000',
      emails: ['admissions@babadogo.sc.ke'],
      contact_links: [],
      maps_url: null,
      updated_at: '2026-12-11T05:00:00Z',
    }
    const uuidLead = {
      id: uuidLeadId,
      place_id: 'ChIJx27s51eZLh4ARRN7_8G7e0E',
      company: 'Sheffield Cargo Logistics',
      industry: 'Logistics',
      location: 'Nairobi',
      website: 'https://sheffieldlogistics.com',
      phone: '+254722000000',
      emails: ['info@sheffieldlogistics.com'],
      contact_links: [],
      maps_url: null,
      updated_at: '2026-12-11T06:00:00Z',
    }
    const workspaceRow = {
      id: 'ws-1',
      name: 'Alghahim Marketing',
      company_name: 'Alghahim Africa Ltd',
      description: null,
      offer: null,
      audience: null,
      geography: null,
      tone: null,
      goals: [],
      outreach_rules: null,
      crm_enabled: true,
    }
    const { client, callsByTable } = recordingClient((table, calls) => {
      if (table === 'workspace_members') {
        const byUser = callValue(calls, 'eq')?.[0] === 'user_id'
        return byUser ? [{ workspace_id: 'ws-1', role: 'admin', created_at: '2026-12-01T00:00:00Z' }] : []
      }
      if (table === 'workspaces') return [workspaceRow]
      if (table === 'prospect_discoveries') return [{ lead_id: datasetPlaceId }, { lead_id: uuidLeadId }]
      if (table === 'leads') {
        const inCall = callValue(calls, 'in')
        if (inCall?.[0] === 'id') return [uuidLead]
        if (inCall?.[0] === 'place_id') return [datasetLead]
        return []
      }
      return []
    })
    mocks.createServerClient.mockResolvedValueOnce(client)
    mocks.headers.mockResolvedValueOnce({ get: () => null })
    // The service client also loads the scoped activity feed; give it
    // the same recording builder so the scoping filters are assertable.
    const service = recordingClient((table) => table === 'activity_events'
      ? [{ id: 'event-1', event_type: 'contact_saved', details: { summary: 'Saved contact', actor_id: 'user-1' }, created_at: '2026-12-11T09:16:00Z' }]
      : [])
    mocks.createServiceClient.mockReturnValueOnce({
      ...service.client,
      auth: { admin: { listUsers: () => Promise.resolve({ data: { users: [] }, error: null }) } },
    })

    // The dashboard GET takes no request argument: it resolves the
    // workspace from the domain slug header or the user's membership.
    const response = await getDashboard()

    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.workspace.id).toBe('ws-1')
    expect(body.workspace.name).toBe('Alghahim Marketing')
    // Both discovery ids resolved — the dataset row by place_id, the
    // UUID row by id — so the workspace shows its businesses again.
    expect(body.leads.map((lead: { company: string }) => lead.company).sort()).toEqual([
      'Babadogo Secondary School',
      'Sheffield Cargo Logistics',
    ])
    expect(body.metrics.businesses).toBe(2)

    // The workspace select must not name `industry`: that column does not
    // exist live, and selecting it failed the whole dashboard with 42703,
    // which the workspace view showed as "module settings are not set up
    // yet" with every count at 0.
    const workspaceSelects = callsByTable
      .filter((entry) => entry.table === 'workspaces')
      .flatMap((entry) => entry.calls.filter((call) => call.method === 'select').map((call) => String(call.args[0])))
    expect(workspaceSelects.length).toBeGreaterThan(0)
    for (const select of workspaceSelects) expect(select).not.toContain('industry')

    // A place id must never be compared against the uuid `leads.id`
    // column (Postgres 22P02); UUIDs go by `id`, place ids by `place_id`.
    const leadInCalls = callsByTable
      .filter((entry) => entry.table === 'leads')
      .flatMap((entry) => entry.calls.filter((call) => call.method === 'in'))
    expect(leadInCalls).toContainEqual({ method: 'in', args: ['id', [uuidLeadId]] })
    expect(leadInCalls).toContainEqual({ method: 'in', args: ['place_id', [datasetPlaceId]] })
    expect(leadInCalls.filter((call) => call.args[0] === 'id' && (call.args[1] as string[]).includes(datasetPlaceId))).toEqual([])

    // Activity is scoped (own actor events; saved prospects by lead id)
    // and windowed — not the old unscoped latest-12 user-client query
    // behind the empty activity chart.
    expect(body.activity).toHaveLength(1)
    const activityCalls = service.callsByTable.filter((entry) => entry.table === 'activity_events')
    expect(activityCalls.length).toBeGreaterThan(0)
    for (const entry of activityCalls) {
      expect(entry.calls.some((call) => call.method === 'gte' && call.args[0] === 'created_at')).toBe(true)
      expect(entry.calls.some((call) =>
        (call.method === 'eq' && call.args[0] === 'details->>actor_id' && call.args[1] === 'user-1')
        || (call.method === 'in' && call.args[0] === 'lead_id'))).toBe(true)
    }
  })
})
