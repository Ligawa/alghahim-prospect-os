import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  authorizeWorkspace: vi.fn(),
}))

vi.mock('@/lib/workspace-authorization', () => ({
  authorizeWorkspace: mocks.authorizeWorkspace,
}))

import {
  addListMember,
  buildSavedSearchFilters,
  deleteListKeepsProspects,
  parseSavedSearchFilters,
  removeListMember,
  roundTripSavedSearch,
  validateListName,
} from '@/lib/lists'
import { fakeSupabase } from './helpers/fake-supabase'
import { GET as getList } from '@/app/api/lists/[id]/route'
import { POST as addMember } from '@/app/api/lists/[id]/members/route'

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

const WORKSPACE_ID = '00000000-0000-0000-0000-000000000001'

function authorizeAs(userId: string, service: unknown) {
  mocks.authorizeWorkspace.mockResolvedValue({ user: { id: userId }, service, role: 'admin' })
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('validateListName', () => {
  it('requires a non-empty name', () => {
    expect(validateListName('')).toBe('A name is required.')
    expect(validateListName('   ')).toBe('A name is required.')
    expect(validateListName(undefined)).toBe('A name is required.')
  })

  it('rejects names over 100 characters', () => {
    expect(validateListName('x'.repeat(101))).toBe('Keep the name to 100 characters or fewer.')
    expect(validateListName('x'.repeat(100))).toBeNull()
  })

  it('accepts a normal list name', () => {
    expect(validateListName('Nairobi schools — pilot')).toBeNull()
  })
})

describe('list membership rules', () => {
  it('adding a prospect is idempotent — no duplicate row', () => {
    const first = addListMember(['lead-1', 'lead-2'], 'lead-3')
    expect(first.added).toBe(true)
    expect(first.members).toEqual(['lead-1', 'lead-2', 'lead-3'])

    const second = addListMember(first.members, 'lead-3')
    expect(second.added).toBe(false)
    expect(second.members).toEqual(['lead-1', 'lead-2', 'lead-3'])
  })

  it('removing a member leaves the other members untouched', () => {
    const removed = removeListMember(['lead-1', 'lead-2', 'lead-3'], 'lead-2')
    expect(removed.removed).toBe(true)
    expect(removed.members).toEqual(['lead-1', 'lead-3'])

    const absent = removeListMember(removed.members, 'lead-9')
    expect(absent.removed).toBe(false)
    expect(absent.members).toEqual(['lead-1', 'lead-3'])
  })

  it('deleting a list keeps the prospects — only the membership ends', () => {
    const prospects = [
      { leadId: 'lead-1', company: 'Kisumu Boys High School' },
      { leadId: 'lead-2', company: 'Hills Educational Centre' },
    ]
    expect(deleteListKeepsProspects(prospects)).toEqual(prospects)
    expect(deleteListKeepsProspects(prospects)).toHaveLength(2)
  })
})

describe('saved-search round-trip', () => {
  it('serialises a query, location and filter set and restores them exactly', () => {
    const payload = {
      query: 'schools',
      location: 'Nairobi, Kenya',
      filters: { category: 'Schools', country: 'Kenya', hasEmail: true },
    }
    expect(roundTripSavedSearch(payload)).toEqual(payload)
  })

  it('restores an empty search unchanged', () => {
    expect(roundTripSavedSearch({ query: '', location: '', filters: {} })).toEqual({ query: '', location: '', filters: {} })
  })

  it('drops junk from a stored filter set instead of trusting it', () => {
    const stored = buildSavedSearchFilters({ query: 'x', location: 'Nairobi', filters: { category: 'Schools', hasEmail: true } })
    const restored = parseSavedSearchFilters({ ...stored, hasEmail: 'maybe', category: 42, country: 'Kenya' })
    // The non-string category and the non-boolean hasEmail are dropped;
    // the valid country survives.
    expect(restored).toEqual({ location: 'Nairobi', filters: { country: 'Kenya' } })
  })
})

describe('list ownership (route level)', () => {
  it('returns 404 — not a 403 with details — for a list owned by someone else', async () => {
    const { client } = fakeSupabase({
      prospect_lists: {
        rows: [{ id: 'list-1', user_id: 'user-2', name: 'Someone else’s list', description: null, workspace_id: WORKSPACE_ID, created_at: '2026-12-10T00:00:00Z', updated_at: '2026-12-10T00:00:00Z' }],
      },
    })
    authorizeAs('user-1', client)

    const response = requireResponse(await getList(request(`/api/lists/list-1?workspaceId=${WORKSPACE_ID}`), { params: Promise.resolve({ id: 'list-1' }) }))
    expect(response.status).toBe(404)
    expect(await response.json()).toEqual({ error: 'This list was not found.' })
  })

  it('returns the list and its members for the owner', async () => {
    const { client } = fakeSupabase({
      prospect_lists: {
        rows: [{ id: 'list-1', user_id: 'user-1', name: 'Nairobi schools — pilot', description: 'Pilot outreach', workspace_id: WORKSPACE_ID, created_at: '2026-12-10T00:00:00Z', updated_at: '2026-12-10T00:00:00Z' }],
      },
      prospect_list_members: { rows: [{ list_id: 'list-1', lead_id: 'lead-1', added_at: '2026-12-10T01:00:00Z' }] },
      saved_leads: { rows: [{ id: 'saved-row-1', lead_id: 'lead-1', company: 'Kisumu Boys High School', industry: 'Education', location: 'Kisumu', website: null, phone: '+254700000000', emails: ['info@kisumuboys.ac.ke'] }] },
      // contact_enrichment.lead_id is the saved_leads row id, not lead-1.
      contact_enrichment: { rows: [{ lead_id: 'saved-row-1', contact_name: 'Anne Kiragu' }] },
    })
    authorizeAs('user-1', client)

    const response = requireResponse(await getList(request(`/api/lists/list-1?workspaceId=${WORKSPACE_ID}`), { params: Promise.resolve({ id: 'list-1' }) }))
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.list.name).toBe('Nairobi schools — pilot')
    expect(body.members).toHaveLength(1)
    expect(body.members[0].company).toBe('Kisumu Boys High School')
    expect(body.members[0].contactName).toBe('Anne Kiragu')
  })

  it('refuses to add a member to a list owned by someone else', async () => {
    const { client } = fakeSupabase({
      prospect_lists: {
        rows: [{ id: 'list-1', user_id: 'user-2', name: 'Someone else’s list', description: null, workspace_id: WORKSPACE_ID, created_at: '2026-12-10T00:00:00Z', updated_at: '2026-12-10T00:00:00Z' }],
      },
    })
    authorizeAs('user-1', client)

    const response = requireResponse(
      await addMember(
        request('/api/lists/list-1/members', 'POST', { workspaceId: WORKSPACE_ID, leadId: 'lead-1' }),
        { params: Promise.resolve({ id: 'list-1' }) },
      ),
    )
    expect(response.status).toBe(404)
  })

  it('refuses to add a prospect the user has not saved', async () => {
    const { client } = fakeSupabase({
      prospect_lists: {
        rows: [{ id: 'list-1', user_id: 'user-1', name: 'My list', description: null, workspace_id: WORKSPACE_ID, created_at: '2026-12-10T00:00:00Z', updated_at: '2026-12-10T00:00:00Z' }],
      },
      saved_leads: { rows: [] },
    })
    authorizeAs('user-1', client)

    const response = requireResponse(
      await addMember(
        request('/api/lists/list-1/members', 'POST', { workspaceId: WORKSPACE_ID, leadId: 'lead-9' }),
        { params: Promise.resolve({ id: 'list-1' }) },
      ),
    )
    expect(response.status).toBe(404)
    expect(await response.json()).toEqual({ error: 'This prospect is not saved in your CRM.' })
  })
})
