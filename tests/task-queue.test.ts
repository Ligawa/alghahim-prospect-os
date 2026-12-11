import { describe, expect, it } from 'vitest'
import { isDueToday } from '@/app/api/tasks/queue/route'

describe('task queue due-today (Africa/Nairobi, 11 Dec 2026 regression)', () => {
  it('counts a task due this morning EAT as due today even when UTC is still yesterday', () => {
    // 2026-12-11 01:30 EAT = 2026-12-10 22:30 UTC. Server-local (UTC)
    // comparison read this as a different day and hid the task.
    const now = new Date('2026-12-10T22:45:00.000Z')
    expect(isDueToday({ due_at: '2026-12-10T22:30:00.000Z', status: 'todo' }, now)).toBe(true)
  })

  it('does not count tomorrow EAT as due today', () => {
    const now = new Date('2026-12-11T08:00:00.000Z') // 11:00 EAT
    expect(isDueToday({ due_at: '2026-12-11T22:30:00.000Z', status: 'todo' }, now)).toBe(false) // 01:30 EAT next day
  })

  it('ignores completed tasks and missing due dates', () => {
    const now = new Date('2026-12-11T08:00:00.000Z')
    expect(isDueToday({ due_at: '2026-12-11T08:00:00.000Z', status: 'completed' }, now)).toBe(false)
    expect(isDueToday({ due_at: null, status: 'todo' }, now)).toBe(false)
  })
})
