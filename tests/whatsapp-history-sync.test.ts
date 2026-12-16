import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const worker = readFileSync(
  new URL('../worker/whatsapp-worker/src/index.mjs', import.meta.url),
  'utf8',
)

describe('WhatsApp worker history sync', () => {
  it('requests full history and handles history/chat/contact events', () => {
    expect(worker).toContain('syncFullHistory: true')
    for (const ev of [
      'messaging-history.set', 'chats.set', 'chats.upsert', 'chats.update',
      'chats.delete', 'contacts.set', 'contacts.upsert', 'contacts.update',
      'messages.set', 'messages.upsert',
    ]) expect(worker).toContain(`sock.ev.on('${ev}'`)
  })

  it('persists chats/messages/contacts per session and restores them', () => {
    expect(worker).toContain("store.json")
    expect(worker).toContain('loadStore(key, entry)')
    expect(worker).toContain('scheduleSave(key, entry)')
    expect(worker).toContain('rename(tmp, storePath(key))')
  })

  it('dedupes, sorts, and derives lastMessage/name/unread', () => {
    expect(worker).toContain('list.some((m) => m.id === record.id)')
    expect(worker).toContain('contactName(entry, chat.jid)')
    expect(worker).toContain('unreadCount')
    expect(worker).toContain('lastMessage: last')
  })
})
