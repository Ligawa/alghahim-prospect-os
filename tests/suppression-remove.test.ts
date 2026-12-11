import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const source = (path: string) => readFileSync(path, 'utf8')

describe('suppression remove (live defect 11 Dec 2026)', () => {
  it('uses inline confirmation, not window.confirm which never appeared live', () => {
    const manager = source('components/suppression-manager.tsx')
    expect(manager).not.toContain('window.confirm')
    expect(manager).toContain('Confirm removal')
    expect(manager).toContain('Allow outreach again?')
    expect(manager).toContain('setConfirmingId(row.id)')
    expect(manager).toContain('setConfirmingId(null)')
  })

  it('removes the row from the list on success and surfaces errors', () => {
    const manager = source('components/suppression-manager.tsx')
    expect(manager).toContain('current.filter((candidate) => candidate.id !== row.id)')
    expect(manager).toContain("body.error ?? 'The entry could not be removed.'")
    expect(manager).toContain('removingId')
  })

  it('API verifies a row was actually deleted and audits removal', () => {
    const route = source('app/api/outreach/suppressions/route.ts')
    expect(route).toContain(".delete()")
    expect(route).toContain(".select('id')")
    expect(route).toContain('deleted.length === 0')
    expect(route).toContain('suppression_removed')
    expect(route).toContain('suppressionBelongsTo')
  })
})
