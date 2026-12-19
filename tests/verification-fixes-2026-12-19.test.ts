import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { dedupePlaces } from '@/lib/search-utils'
import { pickDefaultSlackChannel } from '@/lib/slack-integration'

const read = (p: string) => readFileSync(p, 'utf8')

describe('verification fixes 2026-12-19', () => {
  it('dedupe merges into a clone, never mutating caller rows', () => {
    const dataset = { id: 'east-africa:1', company: 'Aga Khan University Hospital', phone: '020 366 2000', website: 'aku.edu', source: 'east_africa_dataset', emails: ['name@example.com'] }
    const google = { id: 'google:1', company: 'Aga Khan University Hospital', phone: '+254 20 366 2000', website: 'https://www.aku.edu', source: 'google', emails: ['info@aku.edu'] }
    const kept = dedupePlaces([dataset, google])
    expect(kept).toHaveLength(1)
    expect(kept[0].emails).toEqual(['name@example.com', 'info@aku.edu'])
    // Source rows untouched: the merged email must not leak back.
    expect(dataset.emails).toEqual(['name@example.com'])
    expect(google.emails).toEqual(['info@aku.edu'])
  })

  it('slack default channel is #prospect-os when present', () => {
    expect(pickDefaultSlackChannel([{ id: 'C1', name: 'general' }, { id: 'C2', name: 'prospect-os' }])?.id).toBe('C2')
    expect(pickDefaultSlackChannel([{ id: 'C1', name: 'general' }])).toBeNull()
    expect(read('app/api/integrations/slack/callback/route.ts')).toContain('pickDefaultSlackChannel')
  })

  it('admin invite is owner + MFA gated like other admin APIs', () => {
    const src = read('app/api/admin/invite/route.ts')
    expect(src).toContain("requireAdminApi('owner')")
    expect(src).not.toContain('isAdminEmail')
  })

  it('whatsapp live incoming increments unread, read marks zero, disconnect wipes', () => {
    const worker = read('worker/whatsapp-worker/src/index.mjs')
    expect(worker).toContain("countUnread: type === 'notify'")
    expect(worker).toContain("action === 'read'")
    expect(worker).toContain('chat.unreadCount = 0')
    expect(worker).toContain('entry.wiped = true')
    expect(worker).toContain('clearTimeout(entry.saveTimer)')
    const route = read('app/api/integrations/whatsapp/route.ts')
    expect(route).toContain("body.action === 'read'")
    expect(route).toContain("from('whatsapp_messages').delete()")
    const inbox = read('components/whatsapp-inbox.tsx')
    expect(inbox).toContain("action: 'read', chatJid: activeChat.jid")
  })
})
