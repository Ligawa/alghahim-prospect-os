import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const worker = readFileSync(
  new URL('../worker/whatsapp-worker/src/index.mjs', import.meta.url),
  'utf8',
)

describe('WhatsApp worker transient reconnect', () => {
  it('marks the entry disconnected and clears socket/QR so a fresh session can start', () => {
    const closeHandler = worker.slice(worker.indexOf("connection === 'close'"))
    const transient = closeHandler.slice(closeHandler.indexOf('} else if'))
    expect(transient).toContain("entry.status = 'disconnected'")
    expect(transient).toContain('entry.sock = null')
    expect(transient).toContain('entry.qrDataUrl = null')
    // 'connecting' here made startSession return the dead entry: QR never reshown.
    expect(transient).not.toContain("entry.status = 'connecting'")
  })

  it('only reconnects from the timer while still disconnected', () => {
    expect(worker).toContain("entry.status === 'disconnected'")
    expect(worker).toContain('sessions.get(key) === entry')
  })
})
