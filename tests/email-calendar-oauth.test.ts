import { describe, expect, it } from 'vitest'
import { signAccountState, verifyAccountState } from '@/lib/email-calendar-oauth'

describe('personal account OAuth state', () => {
  it('round-trips the user, workspace, and provider with a valid signature', () => {
    const state = signAccountState({ workspaceId: 'workspace-1', userId: 'user-1', provider: 'google' })
    expect(verifyAccountState(state)).toMatchObject({
      workspaceId: 'workspace-1',
      userId: 'user-1',
      provider: 'google',
    })
  })

  it('rejects tampered or malformed state', () => {
    const state = signAccountState({ workspaceId: 'workspace-1', userId: 'user-1', provider: 'microsoft' })
    const [body, signature] = state.split('.')
    expect(verifyAccountState(`${body}x.${signature}`)).toBeNull()
    expect(verifyAccountState('not-a-state')).toBeNull()
  })
})
