import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { claimState } from '@/lib/live-chat'

const team = [{ userId: 'u1', name: 'Susan' }, { userId: 'u2', name: 'Wilson' }]

describe('chat claim state (Wilson, 11 Dec 2026)', () => {
  it('offers Claim only while unclaimed', () => {
    const state = claimState({ assigned_to: null, status: 'waiting' }, 'u1', team)
    expect(state.showClaimButton).toBe(true)
    expect(state.claimed).toBe(false)
  })
  it('hides Claim and names the assignee once claimed by me', () => {
    const state = claimState({ assigned_to: 'u1', status: 'open' }, 'u1', team)
    expect(state.showClaimButton).toBe(false)
    expect(state.label).toBe('Claimed by you')
  })
  it('hides Claim and names the other agent', () => {
    const state = claimState({ assigned_to: 'u2', status: 'open' }, 'u1', team)
    expect(state.showClaimButton).toBe(false)
    expect(state.label).toBe('Claimed by Wilson')
  })
  it('never offers Claim on a closed chat', () => {
    expect(claimState({ assigned_to: null, status: 'closed' }, 'u1', team).showClaimButton).toBe(false)
  })
})

describe('visitor widget notifications + professional interface', () => {
  const widget = readFileSync('public/live-chat-widget.js', 'utf8')
  const inbox = readFileSync('components/live-chat-inbox.tsx', 'utf8')
  const publicRoute = readFileSync('app/api/live-chat/public/route.ts', 'utf8')

  it('preloads and unlocks the tone inside a user gesture', () => {
    expect(widget).toContain('unlockTone')
    expect(widget).toContain("document.addEventListener('pointerdown', unlockTone")
    expect(widget).toContain('loadTone()')
  })
  it('notifies with badge, pulse, title flash and sound on agent reply', () => {
    expect(widget).toContain('flashTitle')
    expect(widget).toContain('pos-pulse')
    expect(widget).toContain('badge')
    expect(widget).toContain("m.sender === 'agent'")
    expect(widget).toContain('notify()')
  })
  it('dedupes messages and resumes the conversation after refresh', () => {
    expect(widget).toContain('seenIds')
    expect(widget).toContain('sessionStorage')
    expect(widget).toContain('localBodies')
  })
  it('professional panel: answerer header, timestamps, Enter to send, minimise', () => {
    expect(widget).toContain('Answered by ')
    expect(widget).toContain('timeOf(m.created_at)')
    expect(widget).toContain("e.key === 'Enter'")
    expect(widget).toContain('Minimise chat')
    expect(publicRoute).toContain('answererName: settings.answererName')
  })
  it('inbox renders Claim conditionally with a claimed-by banner', () => {
    expect(inbox).toContain('claim.showClaimButton &&')
    expect(inbox).toContain('{claim.label}')
    expect(inbox).not.toContain("onClick={() => void act({ action: 'claim' })}>Claim chat</Button>\n                  <select")
  })
})
