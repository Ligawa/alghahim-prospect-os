import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  authorizeWorkspace: vi.fn(),
  recordAuditEvent: vi.fn(),
}))

vi.mock('@/lib/workspace-authorization', () => ({
  authorizeWorkspace: mocks.authorizeWorkspace,
}))

vi.mock('@/lib/audit', () => ({
  recordAuditEvent: mocks.recordAuditEvent,
}))

import { PATCH } from '@/app/api/workspaces/[id]/modules/route'

const query = {
  update: vi.fn(),
  eq: vi.fn(),
  select: vi.fn(),
  maybeSingle: vi.fn(),
}

function request(body: unknown) {
  return new Request('http://localhost/api/workspaces/workspace-1/modules', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  query.update.mockReturnValue(query)
  query.eq.mockReturnValue(query)
  query.select.mockReturnValue(query)
  const service = { from: vi.fn(() => query) }
  mocks.authorizeWorkspace.mockResolvedValue({
    user: { id: 'user-1' },
    role: 'workspace_admin',
    service,
  })
  query.maybeSingle.mockResolvedValue({ data: { id: 'workspace-1', crm_enabled: false }, error: null })
})

describe('workspace CRM module setting', () => {
  it('updates the module state and records the change', async () => {
    const response = await PATCH(request({ crmEnabled: false }), { params: Promise.resolve({ id: 'workspace-1' }) })
    if (!response) throw new Error('Expected PATCH to return a response')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ module: 'crm', enabled: false })
    expect(query.update).toHaveBeenCalledWith({ crm_enabled: false })
    expect(mocks.recordAuditEvent).toHaveBeenCalledWith(expect.anything(), {
      actorId: 'user-1',
      workspaceId: 'workspace-1',
      eventType: 'workspace_module_updated',
      metadata: { module: 'crm', enabled: false },
    })
  })

  it('rejects module changes from non-admin workspace members', async () => {
    mocks.authorizeWorkspace.mockResolvedValueOnce({
      user: { id: 'user-1' },
      role: 'manager',
      service: { from: vi.fn() },
    })

    const response = await PATCH(request({ crmEnabled: false }), { params: Promise.resolve({ id: 'workspace-1' }) })
    if (!response) throw new Error('Expected PATCH to return a response')

    expect(response.status).toBe(403)
    expect(query.update).not.toHaveBeenCalled()
  })

  it('requires a boolean module state', async () => {
    const response = await PATCH(request({ crmEnabled: 'off' }), { params: Promise.resolve({ id: 'workspace-1' }) })
    if (!response) throw new Error('Expected PATCH to return a response')

    expect(response.status).toBe(400)
    expect(query.update).not.toHaveBeenCalled()
  })
})
