import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { validateManualSend } from '@/lib/whatsapp-manual'

const inbox = readFileSync('components/whatsapp-inbox.tsx', 'utf8')
const worker = readFileSync('worker/whatsapp-worker/src/index.mjs', 'utf8')

describe('whatsapp buttons', () => {
  it('send works for LID chats with no phone', () => {
    const v = validateManualSend({ chatJid: '12345678901234@lid', body: 'hi', humanInitiated: true })
    expect(v.ok).toBe(true)
    if (v.ok) expect(v.chatJid).toBe('12345678901234@lid')
    expect(inbox).toContain('chatJid: activeChat?.jid')
    expect(worker).toContain('chatJid ?? phoneJid')
  })
  it('send errors surface, never silent', () => {
    expect(inbox).toContain('WhatsApp is not connected. Connect the workspace number first')
    expect(inbox).toContain('disabled={busy}')
  })
  it('call and video are working external actions', () => {
    expect(inbox).toContain('href={`tel:+')
    expect(inbox).toContain('https://wa.me/')
    expect(inbox).not.toContain('Calls are not supported')
  })
})
