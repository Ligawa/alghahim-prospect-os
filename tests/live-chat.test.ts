import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_LIVE_CHAT_SETTINGS,
  chatAvailability,
  conversationInWorkspace,
  isLiveChatActive,
  isMissedChat,
  isWithinChatHours,
  liveChatSettingsFromRow,
  liveChatWidgetSnippet,
  matchProspectByEmail,
  processMissedChats,
  sortInbox,
  validateLiveChatSettings,
  validateVisitorMessage,
} from '@/lib/live-chat'
import { fakeSupabase } from './helpers/fake-supabase'

const hours = { days: [1, 2, 3, 4, 5], start: '09:00', end: '17:00', timezone: 'Africa/Nairobi' }
// Mon 14 Dec 2026 10:00 EAT = 07:00 UTC; 20:00 EAT = 17:00 UTC.
const mondayMorningEat = new Date('2026-12-14T07:00:00Z')
const mondayEveningEat = new Date('2026-12-14T17:00:00Z')

describe('live chat ships disabled (§3.4, §9 Q3/Q11)', () => {
  it('defaults off with nobody named, including pre-migration rows', () => {
    expect(DEFAULT_LIVE_CHAT_SETTINGS.enabled).toBe(false)
    expect(isLiveChatActive(DEFAULT_LIVE_CHAT_SETTINGS)).toBe(false)
    expect(liveChatSettingsFromRow(null).enabled).toBe(false)
    expect(liveChatSettingsFromRow({}).enabled).toBe(false)
    expect(chatAvailability(DEFAULT_LIVE_CHAT_SETTINGS).active).toBe(false)
  })

  it('enabled without a named answerer is still inactive and invalid to save', () => {
    const settings = { ...DEFAULT_LIVE_CHAT_SETTINGS, enabled: true }
    expect(isLiveChatActive(settings)).toBe(false)
    expect(validateLiveChatSettings(settings)).toMatch(/Name who answers/)
    expect(validateLiveChatSettings({ enabled: true, answererName: 'Amina' })).toBeNull()
  })

  it('widget snippet carries workspace id and position (left default)', () => {
    expect(liveChatWidgetSnippet('https://app.example/', 'ws-1'))
      .toBe('<script src="https://app.example/live-chat-widget.js" data-workspace-id="ws-1" data-position="left" async></script>')
  })
})

describe('honest availability — never claims a human is online', () => {
  const active = { enabled: true, answererName: 'Amina', hours, replyWithinMinutes: 15 }

  it('within hours states the typical reply window, not "online"', () => {
    const availability = chatAvailability(active, mondayMorningEat)
    expect(availability.withinHours).toBe(true)
    expect(availability.message).toMatch(/Typically replies within 15 minutes/)
    expect(availability.message).not.toMatch(/online|available now|live agent/i)
  })

  it('outside hours takes a message instead of promising a live reply', () => {
    const availability = chatAvailability(active, mondayEveningEat)
    expect(availability.active).toBe(true)
    expect(availability.withinHours).toBe(false)
    expect(availability.message).toMatch(/outside chat hours/)
    expect(availability.message).toMatch(/Leave a message/)
  })

  it('hours are evaluated in the workspace timezone', () => {
    expect(isWithinChatHours(hours, mondayMorningEat)).toBe(true)
    expect(isWithinChatHours(hours, mondayEveningEat)).toBe(false)
    expect(isWithinChatHours(null, mondayMorningEat)).toBe(false)
  })
})

describe('visitor input — anonymous allowed, email optional', () => {
  it('accepts an anonymous message', () => {
    expect(validateVisitorMessage({ body: 'Hello' })).toEqual({ ok: true, name: null, email: null, body: 'Hello' })
  })
  it('normalises a given email and rejects a malformed one', () => {
    expect(validateVisitorMessage({ body: 'Hi', email: ' A@B.co ' })).toMatchObject({ ok: true, email: 'a@b.co' })
    expect(validateVisitorMessage({ body: 'Hi', email: 'nope' })).toMatchObject({ ok: false })
  })
  it('rejects empty and over-long bodies', () => {
    expect(validateVisitorMessage({ body: '  ' })).toMatchObject({ ok: false })
    expect(validateVisitorMessage({ body: 'x'.repeat(4001) })).toMatchObject({ ok: false })
  })
})

describe('inbox order, missed detection, transcript scoping', () => {
  it('orders open, then waiting, then closed', () => {
    const rows = [
      { status: 'closed' as const, last_message_at: '2026-12-14T10:00:00Z' },
      { status: 'waiting' as const, last_message_at: '2026-12-14T09:00:00Z' },
      { status: 'open' as const, last_message_at: '2026-12-14T08:00:00Z' },
    ]
    expect(sortInbox(rows).map((r) => r.status)).toEqual(['open', 'waiting', 'closed'])
  })

  it('missed only when waiting past 15 minutes with no agent reply', () => {
    const now = new Date('2026-12-14T10:20:00Z')
    expect(isMissedChat({ status: 'waiting', last_message_at: '2026-12-14T10:04:00Z' }, now)).toBe(true)
    expect(isMissedChat({ status: 'waiting', last_message_at: '2026-12-14T10:10:00Z' }, now)).toBe(false)
    expect(isMissedChat({ status: 'open', last_message_at: '2026-12-14T09:00:00Z' }, now)).toBe(false)
    expect(isMissedChat({ status: 'closed', last_message_at: '2026-12-14T09:00:00Z' }, now)).toBe(false)
  })

  it('transcripts belong only to their workspace', () => {
    expect(conversationInWorkspace({ workspace_id: 'ws-1' }, 'ws-1')).toBe(true)
    expect(conversationInWorkspace({ workspace_id: 'ws-1' }, 'ws-2')).toBe(false)
    expect(conversationInWorkspace(null, 'ws-1')).toBe(false)
  })

  it('prospect linking is exact-email only', () => {
    const prospects = [{ lead_id: 'lead-1', emails: ['Info@Example.co.ke'] }]
    expect(matchProspectByEmail(prospects, 'info@example.co.ke')?.lead_id).toBe('lead-1')
    expect(matchProspectByEmail(prospects, 'other@example.co.ke')).toBeNull()
    expect(matchProspectByEmail(prospects, null)).toBeNull()
  })
})

describe('missed-chat sweep — task once, email only if given, workflow hook', () => {
  const missed = {
    id: 'conv-1', workspace_id: 'ws-1', visitor_name: 'Jane', visitor_email: 'jane@example.co.ke',
    status: 'waiting', prospect_lead_id: null, last_message_at: '2026-12-14T10:00:00Z',
  }
  const anonymous = { ...missed, id: 'conv-2', visitor_name: null, visitor_email: null }

  it('creates the follow-up task and emails only the visitor who gave an email', async () => {
    const { client, writesTo } = fakeSupabase({
      live_chat_conversations: { rows: [missed, anonymous] },
      workspace_members: { rows: [{ user_id: 'admin-1', role: 'workspace_admin' }] },
      tasks: { rows: [] },
      workspaces: { rows: [{ id: 'ws-1', name: 'Acme', company_name: 'Acme Ltd' }] },
      crm_automation_rules: { rows: [] },
    })
    const sendVisitorEmail = vi.fn(async () => {})
    const handled = await processMissedChats(client, 'ws-1', {
      sendVisitorEmail, now: new Date('2026-12-14T10:20:00Z'),
    })
    expect(handled).toEqual(['conv-1', 'conv-2'])
    const tasks = writesTo('tasks', 'insert')
    expect(tasks).toHaveLength(2)
    expect(tasks[0].payload).toMatchObject({ title: 'Reply to website chat', task_type: 'live_chat_missed', workspace_id: 'ws-1' })
    expect(sendVisitorEmail).toHaveBeenCalledTimes(1)
    expect(sendVisitorEmail).toHaveBeenCalledWith(expect.objectContaining({ to: 'jane@example.co.ke' }))
  })

  it('does nothing inside the 15-minute window', async () => {
    const { client, writesTo } = fakeSupabase({
      live_chat_conversations: { rows: [missed] },
      workspace_members: { rows: [{ user_id: 'admin-1', role: 'workspace_admin' }] },
    })
    const handled = await processMissedChats(client, 'ws-1', { now: new Date('2026-12-14T10:10:00Z') })
    expect(handled).toEqual([])
    expect(writesTo('tasks')).toHaveLength(0)
  })
})

describe('no chatbot anywhere in the live-chat build', () => {
  it('public/agent routes and widget contain no automated-reply machinery', () => {
    for (const file of ['app/api/live-chat/public/route.ts', 'app/api/live-chat/route.ts', 'public/live-chat-widget.js', 'lib/live-chat.ts']) {
      const source = readFileSync(file, 'utf8')
      expect(source).not.toMatch(/openai|generateText|streamText|autoReply|botReply/i)
    }
  })
})
