import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  authorizeWorkspace: vi.fn(),
}))

vi.mock('@/lib/workspace-authorization', () => ({
  authorizeWorkspace: mocks.authorizeWorkspace,
}))

import { GET as getLeadScores } from '@/app/api/lead-scores/route'
import { GET as getTaskQueue } from '@/app/api/tasks/queue/route'
import { fakeSupabase } from './helpers/fake-supabase'

const WORKSPACE_ID = '00000000-0000-0000-0000-000000000001'
const LEAD_ID = '11111111-1111-4111-8111-111111111111'
const SAVED_ROW_ID = '22222222-2222-4222-8222-222222222222'

// The saved company has no email/website/phone of its own, so every
// contact-derived score point must come from the contact_enrichment row.
// That row is keyed by the saved_leads row id (the FK target), while the
// API responses keep identifying the prospect by leads.id.
function tables(contactLeadId: string) {
  return {
    tasks: { rows: [] },
    saved_leads: {
      rows: [{ id: SAVED_ROW_ID, lead_id: LEAD_ID, company: 'TEST Company', website: null, phone: null, emails: [] }],
    },
    lead_outcomes: { rows: [] },
    contact_enrichment: {
      rows: [{ lead_id: contactLeadId, user_id: 'user-1', contact_name: 'Anne Kiragu', email: 'anne@example.com', phone: '+254700000000' }],
    },
    sequence_events: { rows: [] },
    triage_archive: { rows: [] },
  }
}

function authorizeWith(contactLeadId: string) {
  const { client } = fakeSupabase(tables(contactLeadId))
  mocks.authorizeWorkspace.mockResolvedValue({ user: { id: 'user-1' }, service: client, role: 'admin' })
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('contact readers use the saved_leads row id', () => {
  it('lead scores count a contact stored under the saved row id', async () => {
    authorizeWith(SAVED_ROW_ID)
    const response = await getLeadScores(new Request(`http://localhost/api/lead-scores?workspaceId=${WORKSPACE_ID}`))
    expect(response?.status).toBe(200)
    const body = await response?.json()
    expect(body.scores).toHaveLength(1)
    expect(body.scores[0].leadId).toBe(LEAD_ID)
    // Email 20 + named contact 15 + phone 10, all from the contact row.
    expect(body.scores[0].score).toBe(45)
  })

  it('lead scores ignore a contact keyed by leads.id (the old, broken key)', async () => {
    authorizeWith(LEAD_ID)
    const response = await getLeadScores(new Request(`http://localhost/api/lead-scores?workspaceId=${WORKSPACE_ID}`))
    expect(response?.status).toBe(200)
    const body = await response?.json()
    expect(body.scores[0].score).toBe(0)
  })

  it('task queue scores count a contact stored under the saved row id', async () => {
    authorizeWith(SAVED_ROW_ID)
    const response = await getTaskQueue(new Request(`http://localhost/api/tasks/queue?workspaceId=${WORKSPACE_ID}`))
    expect(response?.status).toBe(200)
    const body = await response?.json()
    expect(body.queue).toHaveLength(1)
    expect(body.queue[0]).toMatchObject({ kind: 'prospect', leadId: LEAD_ID, company: 'TEST Company', score: 45 })
  })
})
