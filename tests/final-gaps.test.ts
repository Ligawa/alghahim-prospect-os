import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  buildChecklistSteps,
  checklistProgress,
  checklistStorageKey,
  checklistVisible,
  parseChecklistState,
} from '@/lib/onboarding-checklist'
import {
  normalizeSuppressionDomain,
  suppressionBelongsTo,
  validateSuppressionInput,
} from '@/lib/suppressions'
import {
  mirroredCampaignCount,
  mirroredCampaignCountsByWorkspace,
} from '@/lib/campaign-sequence-reconcile'
import { evaluateOutreachCandidates } from '@/lib/outreach-protection'

const source = (path: string) => readFileSync(path, 'utf8')

describe('onboarding checklist', () => {
  const empty = {
    workspaceProfileComplete: false,
    savedProspects: 0,
    outreachStarted: false,
    teamMembers: 1,
  }

  it('new workspace starts open with nothing complete', () => {
    const steps = buildChecklistSteps(empty)
    expect(checklistProgress(steps)).toEqual({ done: 0, total: 6, percent: 0, complete: false })
    expect(checklistVisible(parseChecklistState(null))).toBe(true)
  })

  it('steps complete from real workspace signals', () => {
    const steps = buildChecklistSteps({
      workspaceProfileComplete: true,
      savedProspects: 176,
      outreachStarted: true,
      teamMembers: 2,
      emailConnected: true,
    })
    expect(steps.filter((step) => step.done)).toHaveLength(5)
    expect(steps.find((step) => step.id === 'save-prospects')?.automatic).toBe(true)
  })

  it('manual ticks and dismiss/reopen persist per workspace', () => {
    const state = parseChecklistState(JSON.stringify({ dismissed: true, manualDone: ['review-suppressions'] }))
    expect(checklistVisible(state)).toBe(false)
    expect(checklistVisible(state, true)).toBe(true)
    const steps = buildChecklistSteps(empty, state.manualDone)
    expect(steps.find((step) => step.id === 'review-suppressions')?.done).toBe(true)
    expect(checklistStorageKey('ws-1')).not.toBe(checklistStorageKey('ws-2'))
    expect(parseChecklistState('not json')).toEqual({ dismissed: false, manualDone: [] })
  })

  it('is wired into Overview, Settings/help and ?view=Onboarding', () => {
    const shell = source('components/media-manager.tsx')
    expect(shell).toContain('SelfServeOnboarding')
    expect(shell).toContain("active === 'Onboarding'")
    expect(shell).toContain('Getting started checklist')
    expect(shell).toContain("'Onboarding', 'Settings'")
    expect(shell).toContain('SuppressionManager')
  })
})

describe('suppression management', () => {
  it('normalises email, domain and phone the way matching does', () => {
    const result = validateSuppressionInput({
      email: ' Info@Example.CO.ke ',
      domain: 'https://www.example.co.ke/contact',
      phone: '+254 712 345 678',
      reason: 'Asked not to be contacted',
    })
    expect(result).toEqual({
      value: {
        email: 'info@example.co.ke',
        phone: '+254 712 345 678',
        domain: 'example.co.ke',
        reason: 'Asked not to be contacted',
      },
    })
    expect(normalizeSuppressionDomain('EXAMPLE.co.ke')).toBe('example.co.ke')
  })

  it('rejects empty and invalid entries', () => {
    expect(validateSuppressionInput({})).toHaveProperty('error')
    expect(validateSuppressionInput({ email: 'not-an-email' })).toHaveProperty('error')
    expect(validateSuppressionInput({ phone: '123' })).toHaveProperty('error')
    expect(validateSuppressionInput({ domain: 'not a domain' })).toHaveProperty('error')
  })

  it('a managed entry blocks enrolment/send evaluation', () => {
    const validated = validateSuppressionInput({ email: 'info@acaciadental.co.ke' })
    if (!('value' in validated)) throw new Error('expected valid suppression')
    const [decision] = evaluateOutreachCandidates(
      [{ leadId: 'lead-1', company: 'Acacia Dental', emails: ['info@acaciadental.co.ke'] }],
      [],
      [validated.value],
      { workspaceId: 'ws-1' },
    )
    expect(decision.allowed).toBe(false)
    expect(decision.reasons).toContain('suppressed')
  })

  it('only the owning workspace/user can see or remove an entry', () => {
    expect(suppressionBelongsTo(
      { workspace_id: 'ws-1', created_by: 'user-9' },
      { userId: 'user-1', workspaceId: 'ws-1' },
    )).toBe(true)
    expect(suppressionBelongsTo(
      { workspace_id: null, created_by: 'user-1' },
      { userId: 'user-1', workspaceId: 'ws-1' },
    )).toBe(true)
    expect(suppressionBelongsTo(
      { workspace_id: 'ws-2', created_by: 'user-2' },
      { userId: 'user-1', workspaceId: 'ws-1' },
    )).toBe(false)
  })

  it('API authorises the workspace, audits, and never lists global rows', () => {
    const route = source('app/api/outreach/suppressions/route.ts')
    expect(route).toContain('authorizeWorkspace')
    expect(route).toContain('suppression_added')
    expect(route).toContain('suppression_removed')
    expect(route).toContain('created_by.eq.')
    const migration = source('supabase/migrations/202612110010_suppression_workspace.sql')
    expect(migration).toContain('FILE ONLY')
    expect(migration).toContain('workspace_id')
  })
})

describe('admin campaigns metric', () => {
  it('counts the mirrored view: 2 campaign rows + 3 sequences = 3', () => {
    const campaigns = [
      { name: 'Phase 2 final live test - Wilson addresses only', workspace_id: 'ws-1', status: 'draft' },
      { name: 'TEST Phase 2 live send 2026-12-11', workspace_id: 'ws-1', status: 'draft' },
    ]
    const sequences = [
      { id: 's1', name: 'Phase 2 final live test - Wilson addresses only', workspace_id: 'ws-1', status: 'active' },
      { id: 's2', name: 'TEST Phase 2 live send 2026-12-11', workspace_id: 'ws-1', status: 'paused' },
      { id: 's3', name: 'Phase 2 live retest - DO NOT SEND', workspace_id: 'ws-1', status: 'draft' },
    ]
    expect(mirroredCampaignCount(campaigns, sequences)).toBe(3)
    expect(mirroredCampaignCountsByWorkspace(campaigns, sequences)).toEqual({ 'ws-1': 3 })
  })

  it('standalone campaigns and other workspaces still count', () => {
    expect(mirroredCampaignCount(
      [{ name: 'Solo campaign', workspace_id: 'ws-1' }],
      [{ id: 's1', name: 'Solo sequence', workspace_id: 'ws-2' }],
    )).toBe(2)
    expect(mirroredCampaignCountsByWorkspace(
      [{ name: 'Solo campaign', workspace_id: 'ws-1' }],
      [{ id: 's1', name: 'Solo sequence', workspace_id: 'ws-2' }],
    )).toEqual({ 'ws-1': 1, 'ws-2': 1 })
  })

  it('all Admin routes use the mirrored count source', () => {
    for (const path of [
      'app/api/admin/stats/route.ts',
      'app/api/admin/workspaces/route.ts',
      'app/api/admin/workspaces/[id]/route.ts',
    ]) {
      expect(source(path)).toContain('mirroredCampaign')
      expect(source(path)).not.toContain("count('campaigns')")
    }
  })
})
