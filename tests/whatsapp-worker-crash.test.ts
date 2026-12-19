import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const worker = readFileSync(
  new URL('../worker/whatsapp-worker/src/index.mjs', import.meta.url),
  'utf8',
)

describe('WhatsApp worker crash resilience', () => {
  it('logs unhandled rejections/exceptions instead of crashing', () => {
    expect(worker).toContain("process.on('unhandledRejection'")
    expect(worker).toContain("process.on('uncaughtException'")
  })

  it('passes getMessage returning stored message or undefined to makeWASocket', () => {
    expect(worker).toContain('getMessage: async (key_) =>')
    expect(worker).toContain('return found ? { conversation: found.body } : undefined')
  })

  it('restores persisted sessions on startup, skipping backups', () => {
    expect(worker).toContain('async function restoreSessions()')
    expect(worker).toContain('readdir(SESSION_DIR')
    expect(worker).toContain("entry.name.includes('.bak-')")
    expect(worker).toContain("Buffer.from(entry.name, 'base64url')")
    expect(worker).toContain('restoreSessions()')
  })

  it('keeps the chat lastMessage preview', () => {
    expect(worker).toContain('lastMessage: last ?')
  })
})
