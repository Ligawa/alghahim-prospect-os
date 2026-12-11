import { describe, expect, it } from 'vitest'
import { isOpenTaskStatus, verifiedArchiveUpdate } from '@/lib/admin-cleanup'

function fakeService(responses: { data?: any[] | null; error?: { message: string } | null }[]) {
  const calls: any[] = []
  let i = 0
  return {
    calls,
    from(table: string) {
      return {
        update(patch: any) {
          return {
            in(column: string, ids: string[]) {
              return {
                async select() {
                  calls.push({ table, patch, column, ids })
                  return responses[Math.min(i++, responses.length - 1)]
                },
              }
            },
          }
        },
      }
    },
  }
}

describe('verifiedArchiveUpdate', () => {
  it('counts rows actually updated, not rows attempted', async () => {
    const service = fakeService([{ data: [{ id: '1' }, { id: '2' }], error: null }])
    const outcome = await verifiedArchiveUpdate(service, 'tasks', ['1', '2', '3'], [{ status: 'completed' }])
    expect(outcome).toEqual({ count: 2, error: null })
  })

  it('retries with a smaller patch when the full patch is rejected', async () => {
    const service = fakeService([
      { data: null, error: { message: "column tasks.completed_at does not exist" } },
      { data: [{ id: '1' }], error: null },
    ])
    const outcome = await verifiedArchiveUpdate(service, 'tasks', ['1'], [
      { status: 'completed', completed_at: 'now', updated_at: 'now' },
      { status: 'completed' },
    ])
    expect(outcome).toEqual({ count: 1, error: null })
    expect(service.calls).toHaveLength(2)
  })

  it('falls back to done when completed is rejected by a constraint', async () => {
    const service = fakeService([
      { data: null, error: { message: 'violates check constraint tasks_status_check' } },
      { data: [{ id: '1' }], error: null },
    ])
    const outcome = await verifiedArchiveUpdate(service, 'tasks', ['1'], [
      { status: 'completed' },
      { status: 'done' },
    ])
    expect(outcome.count).toBe(1)
  })

  it('surfaces the error instead of reporting success', async () => {
    const service = fakeService([{ data: null, error: { message: 'permission denied' } }])
    const outcome = await verifiedArchiveUpdate(service, 'tasks', ['1'], [{ status: 'completed' }])
    expect(outcome).toEqual({ count: 0, error: 'permission denied' })
  })

  it('is idempotent with no rows', async () => {
    const service = fakeService([])
    expect(await verifiedArchiveUpdate(service, 'tasks', [], [{ status: 'completed' }]))
      .toEqual({ count: 0, error: null })
    expect(service.calls).toHaveLength(0)
  })
})

describe('isOpenTaskStatus', () => {
  it('treats completed/done/cancelled case-insensitively as closed', () => {
    for (const status of ['completed', 'Done', 'CANCELLED', 'archived']) {
      expect(isOpenTaskStatus(status)).toBe(false)
    }
    for (const status of ['todo', 'in_progress', 'open', null, undefined]) {
      expect(isOpenTaskStatus(status)).toBe(true)
    }
  })
})
