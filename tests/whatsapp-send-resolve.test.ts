import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const worker = readFileSync(
  new URL('../worker/whatsapp-worker/src/index.mjs', import.meta.url),
  'utf8',
)
const route = readFileSync(
  new URL('../app/api/integrations/whatsapp/route.ts', import.meta.url),
  'utf8',
)

describe('WhatsApp worker send resolution', () => {
  it('resolves recipient via onWhatsApp and 422s numbers not on WhatsApp', () => {
    expect(worker).toContain('entry.sock.onWhatsApp(phoneJid)')
    expect(worker).toContain("json(res, 422, { error: 'This number is not on WhatsApp' })")
  })

  it('prefers the LID/JID WhatsApp returned', () => {
    expect(worker).toContain('hit?.lid ?? hit?.jid')
    expect(worker).toContain('if (isUserJid(resolved)) recipientJid = resolved')
    expect(worker).toContain('entry.sock.sendMessage(recipientJid, { text })')
  })

  it('on bad-request forces assertSessions and retries once', () => {
    expect(worker).toContain('/bad-request/i')
    expect(worker).toContain('entry.sock.assertSessions([recipientJid], true)')
    // exactly two send attempts: initial + one retry
    expect(worker.match(/sendMessage\(recipientJid/g)).toHaveLength(2)
  })

  it('app surfaces worker 422 as not-on-WhatsApp', () => {
    expect(route).toContain('res.status === 422')
    expect(route).toContain("'This number is not on WhatsApp.'")
  })
})
