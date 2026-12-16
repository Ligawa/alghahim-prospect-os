import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const inbox = readFileSync('components/whatsapp-inbox.tsx', 'utf8')
const worker = readFileSync('worker/whatsapp-worker/src/index.mjs', 'utf8')

describe('WhatsApp Web interface', () => {
  it('uses WhatsApp Web palette and two-pane layout', () => {
    for (const color of ['#111b21', '#202c33', '#0b141a', '#005c4b', '#e9edef', '#00a884']) {
      expect(inbox).toContain(color)
    }
    expect(inbox).toContain('Search or start new chat')
    expect(inbox).toContain('Type a message')
    expect(inbox).toContain('CheckCheck')
  })

  it('keeps QR pairing, acknowledgement and manual-only logic', () => {
    expect(inbox).toContain('Linked devices')
    expect(inbox).toContain('acknowledgedWarning: true')
    expect(inbox).toContain('humanInitiated: true')
    expect(inbox).toContain("action: 'disconnect'")
    expect(inbox).toContain('canManage')
  })

  it('unavailable service retries instead of dead-ending', () => {
    expect(inbox).toContain('Retry now')
    expect(inbox).toContain('Retrying automatically')
    expect(inbox).toContain('setInterval(refresh, 4000)')
    expect(inbox).toContain("setLoadError('')")
  })

  it('worker exposes last message preview for the chat list', () => {
    expect(worker).toContain('lastMessage:')
  })
})
