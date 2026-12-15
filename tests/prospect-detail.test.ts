import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  authorizeWorkspace: vi.fn(),
}))

vi.mock('@/lib/workspace-authorization', () => ({
  authorizeWorkspace: mocks.authorizeWorkspace,
}))

import { GET as getProspect } from '@/app/api/prospects/[id]/route'

type EqCall = { table: string; column: string; value: unknown }
type Call = { method: string; args: unknown[] }
type Resolver = (table: string, calls: Call[]) => unknown

// Records every query-builder call so the tests can prove a non-UUID place
// id is never compared against a uuid-typed column (the 22P02 that used to
// break this page), and that place ids are looked up by `place_id`.
function recordingService(resolve: Resolver) {
  const eqCalls: EqCall[] = []
  const fromCalls: string[] = []
  const service = {
    from: (table: string) => {
      fromCalls.push(table)
      const calls: Call[] = []
      const chain: Record<string, unknown> = {}
      chain.select = (...args: unknown[]) => { calls.push({ method: 'select', args }); return chain }
      chain.eq = (column: string, value: unknown) => {
        calls.push({ method: 'eq', args: [column, value] })
        eqCalls.push({ table, column, value })
        return chain
      }
      chain.in = (...args: unknown[]) => { calls.push({ method: 'in', args }); return chain }
      chain.limit = (...args: unknown[]) => { calls.push({ method: 'limit', args }); return chain }
      chain.maybeSingle = () => Promise.resolve({ data: resolve(table, calls) ?? null, error: null })
      return chain
    },
  }
  return { service, eqCalls, fromCalls }
}

function eqValue(calls: Call[], column: string) {
  return calls.find((call) => call.method === 'eq' && call.args[0] === column)?.args[1]
}

function request(path: string) {
  return new Request(`http://localhost${path}`)
}

function requireResponse(response: Response | undefined) {
  if (!response) throw new Error('Route did not return a response.')
  return response
}

const WORKSPACE_ID = '00000000-0000-0000-0000-000000000001'
const DATASET_PLACE_ID = 'east-africa:9f2c4a1b8d3e4f5a6b7c8d9e0f1a2b3c'
const DATASET_KEY = '9f2c4a1b8d3e4f5a6b7c8d9e0f1a2b3c'

const datasetLead = {
  id: '00000000-0000-0000-0000-000000000101',
  place_id: DATASET_PLACE_ID,
  company: 'Babadogo Secondary School',
  industry: 'Education',
  location: 'Nairobi',
  website: 'https://babadogo.sc.ke',
  phone: '+254700000000',
  emails: ['admissions@babadogo.sc.ke'],
  contact_links: [],
  rating: null,
  reviews_count: null,
  maps_url: null,
  status: 'discovered',
  notes: null,
}

const datasetRow = {
  business_name: 'Babadogo Secondary School',
  contact_person: 'Anne Kiragu',
  email: 'anne.kiragu@babadogo.sc.ke',
  phone: '+254700000000',
  source_url: 'https://example.com/babadogo',
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('GET /api/prospects/[id] — dataset place ids', () => {
  it('loads an unsaved East Africa dataset record by place_id with contact masked until reveal (PR-B)', async () => {
    const { service, eqCalls, fromCalls } = recordingService((table, calls) => {
      if (table === 'workspaces') return { crm_enabled: true }
      if (table === 'saved_leads') return null
      if (table === 'leads') return eqValue(calls, 'place_id') === DATASET_PLACE_ID ? datasetLead : null
      if (table === 'imported_businesses') return eqValue(calls, 'dataset_key') === DATASET_KEY ? datasetRow : null
      return null
    })
    mocks.authorizeWorkspace.mockResolvedValueOnce({ service, user: { id: 'user-1' } })

    const response = requireResponse(await getProspect(
      request(`/api/prospects/${DATASET_PLACE_ID}?workspaceId=${WORKSPACE_ID}`),
      { params: Promise.resolve({ id: DATASET_PLACE_ID }) },
    ))

    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.saved).toBe(false)
    expect(body.prospect.company).toBe('Babadogo Secondary School')
    expect(body.prospect.emails).toEqual([])
    expect(body.prospect.phone).not.toContain('700000')
    expect(body.prospect.contactMasked).toBe(true)
    expect(body.datasetContact.contactPerson).toBeNull()
    expect(body.datasetContact.email).toBeNull()
    // Top-level flags drive the detail page Reveal button (security
    // leftovers): masked, but phone/email/named contact are on file.
    expect(body.contactMasked).toBe(true)
    expect(body.hasPhone).toBe(true)
    expect(body.hasEmail).toBe(true)
    expect(body.hasContactPerson).toBe(true)
    expect(eqCalls).toContainEqual({ table: 'dataset_reveals', column: 'workspace_id', value: WORKSPACE_ID })
    expect(eqCalls).toContainEqual({ table: 'dataset_reveals', column: 'place_id', value: DATASET_PLACE_ID })

    // The old code compared the raw place id against uuid columns and
    // Postgres threw 22P02. None of those comparisons may happen now.
    expect(eqCalls.filter((call) => call.value === DATASET_PLACE_ID && (call.column === 'lead_id' || call.column === 'id'))).toEqual([])
    expect(fromCalls).not.toContain('prospect_discoveries')
    expect(eqCalls).toContainEqual({ table: 'leads', column: 'place_id', value: DATASET_PLACE_ID })
  })

  it('returns an unsaved record unmasked when this workspace already revealed it', async () => {
    const { service } = recordingService((table, calls) => {
      if (table === 'workspaces') return { crm_enabled: true }
      if (table === 'saved_leads') return null
      if (table === 'leads') return eqValue(calls, 'place_id') === DATASET_PLACE_ID ? datasetLead : null
      if (table === 'imported_businesses') return eqValue(calls, 'dataset_key') === DATASET_KEY ? datasetRow : null
      if (table === 'dataset_reveals') {
        return eqValue(calls, 'workspace_id') === WORKSPACE_ID && eqValue(calls, 'place_id') === DATASET_PLACE_ID
          ? { id: 'reveal-1' }
          : null
      }
      return null
    })
    mocks.authorizeWorkspace.mockResolvedValueOnce({ service, user: { id: 'user-1' } })

    const response = requireResponse(await getProspect(
      request(`/api/prospects/${DATASET_PLACE_ID}?workspaceId=${WORKSPACE_ID}`),
      { params: Promise.resolve({ id: DATASET_PLACE_ID }) },
    ))

    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.saved).toBe(false)
    expect(body.contactMasked).toBe(false)
    expect(body.prospect.contactMasked).toBe(false)
    expect(body.prospect.phone).toBe('+254700000000')
    expect(body.prospect.emails).toEqual(['admissions@babadogo.sc.ke'])
    expect(body.datasetContact.contactPerson).toBe('Anne Kiragu')
    expect(body.datasetContact.email).toBe('anne.kiragu@babadogo.sc.ke')
  })

  it('does not return a placeholder dataset email as a contact', async () => {
    const { service } = recordingService((table, calls) => {
      if (table === 'workspaces') return { crm_enabled: true }
      if (table === 'saved_leads') return null
      if (table === 'leads') return eqValue(calls, 'place_id') === DATASET_PLACE_ID ? datasetLead : null
      if (table === 'imported_businesses') return { ...datasetRow, email: 'info@babadogo.example' }
      return null
    })
    mocks.authorizeWorkspace.mockResolvedValueOnce({ service, user: { id: 'user-1' } })

    const response = requireResponse(await getProspect(
      request(`/api/prospects/${DATASET_PLACE_ID}?workspaceId=${WORKSPACE_ID}`),
      { params: Promise.resolve({ id: DATASET_PLACE_ID }) },
    ))

    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.datasetContact.contactPerson).toBeNull()
    expect(body.datasetContact.email).toBeNull()
  })

  it('returns a 404 for a dataset place id with no leads row', async () => {
    const { service } = recordingService((table) => {
      if (table === 'workspaces') return { crm_enabled: true }
      return null
    })
    mocks.authorizeWorkspace.mockResolvedValueOnce({ service, user: { id: 'user-1' } })

    const response = requireResponse(await getProspect(
      request(`/api/prospects/east-africa:missing?workspaceId=${WORKSPACE_ID}`),
      { params: Promise.resolve({ id: 'east-africa:missing' }) },
    ))

    expect(response.status).toBe(404)
    const body = await response.json()
    expect(body.error).toBe('This prospect is no longer available.')
  })

  it('returns the stored contact by saved row id, plus the dataset contact, for a saved dataset prospect', async () => {
    const savedId = '11111111-1111-4111-8111-111111111111'
    const savedRowId = '22222222-2222-4222-8222-222222222222'
    const saved = {
      id: savedRowId,
      lead_id: savedId,
      place_id: DATASET_PLACE_ID,
      company: 'Acorn Special Tutorials',
      industry: 'Education',
      location: 'Nairobi',
      website: 'https://acorn.ac.ke',
      phone: '+254711000000',
      emails: ['admissions@acorn.ac.ke'],
      contact_links: [],
      rating: null,
      reviews_count: null,
      maps_url: null,
      status: 'new',
      notes: null,
    }
    const { service, eqCalls } = recordingService((table, calls) => {
      if (table === 'workspaces') return { crm_enabled: true }
      if (table === 'saved_leads') return eqValue(calls, 'lead_id') === savedId ? saved : null
      if (table === 'contact_enrichment') return eqValue(calls, 'lead_id') === savedRowId
        ? { contact_name: 'Jane Wanjiru', job_title: 'Admissions lead', email: 'jane.wanjiru@acorn.ac.ke', phone: '+254711000000', email_verified: true, source: 'manual' }
        : null
      if (table === 'leads') return { website: 'https://acorn-special.example' }
      if (table === 'imported_businesses') return { ...datasetRow, business_name: 'Acorn Special Tutorials', contact_person: 'Jane Wanjiru', email: 'jane.wanjiru@acorn.ac.ke' }
      return null
    })
    mocks.authorizeWorkspace.mockResolvedValueOnce({ service, user: { id: 'user-1' } })

    const response = requireResponse(await getProspect(
      request(`/api/prospects/${savedId}?workspaceId=${WORKSPACE_ID}`),
      { params: Promise.resolve({ id: savedId }) },
    ))

    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.saved).toBe(true)
    expect(body.prospect.company).toBe('Acorn Special Tutorials')
    // LEAD_FIELDS now selects place_id, so the dataset fallback can run.
    expect(body.prospect.place_id).toBe(DATASET_PLACE_ID)
    expect(body.datasetContact.contactPerson).toBe('Jane Wanjiru')
    expect(body.datasetContact.email).toBe('jane.wanjiru@acorn.ac.ke')
    // The stored contact is keyed by the saved_leads row id
    // (contact_enrichment.lead_id FK), never by leads.id.
    expect(body.contact.contact_name).toBe('Jane Wanjiru')
    expect(body.contact.email_verified).toBe(true)
    expect(eqCalls).toContainEqual({ table: 'contact_enrichment', column: 'lead_id', value: savedRowId })
    expect(eqCalls.filter((call) => call.table === 'contact_enrichment' && call.value === savedId)).toEqual([])
    // The saved row was found by lead_id; no place_id lookup on saved_leads ran.
    expect(eqCalls.filter((call) => call.table === 'saved_leads' && call.column === 'place_id')).toEqual([])
  })

  it('still loads a saved non-dataset prospect by UUID with no dataset contact', async () => {
    const savedId = '22222222-2222-4222-8222-222222222222'
    const saved = {
      id: 'saved-row-sheffield',
      lead_id: savedId,
      place_id: 'ChIJx27s51eZLh4ARRN7_8G7e0E',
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
    const { service } = recordingService((table, calls) => {
      if (table === 'workspaces') return { crm_enabled: true }
      if (table === 'saved_leads') return eqValue(calls, 'lead_id') === savedId ? saved : null
      if (table === 'leads') return { website: 'https://sheffieldlogistics.com' }
      return null
    })
    mocks.authorizeWorkspace.mockResolvedValueOnce({ service, user: { id: 'user-1' } })

    const response = requireResponse(await getProspect(
      request(`/api/prospects/${savedId}?workspaceId=${WORKSPACE_ID}`),
      { params: Promise.resolve({ id: savedId }) },
    ))

    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.saved).toBe(true)
    expect(body.prospect.company).toBe('Sheffield Cargo Logistics')
    expect(body.datasetContact).toBeNull()
  })

  it('keeps the workspace gate for a UUID unsaved prospect with no discovery', async () => {
    const unknownId = '33333333-3333-4333-8333-333333333333'
    const { service, fromCalls } = recordingService((table) => {
      if (table === 'workspaces') return { crm_enabled: true }
      return null
    })
    mocks.authorizeWorkspace.mockResolvedValueOnce({ service, user: { id: 'user-1' } })

    const response = requireResponse(await getProspect(
      request(`/api/prospects/${unknownId}?workspaceId=${WORKSPACE_ID}`),
      { params: Promise.resolve({ id: unknownId }) },
    ))

    expect(response.status).toBe(404)
    const body = await response.json()
    expect(body.error).toBe('This prospect was not found in your workspace.')
    expect(fromCalls).toContain('prospect_discoveries')
  })
})
