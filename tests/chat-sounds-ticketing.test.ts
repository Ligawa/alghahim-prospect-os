import { describe, expect, it } from 'vitest'
import {
  NOTIFICATION_SOUNDS,
  parseSoundPrefs,
  soundById,
} from '@/lib/notification-sounds'
import {
  isHoneypotFilled,
  ticketEmbedSnippet,
  ticketShareLink,
  ticketStatusGroup,
  validatePublicTicket,
} from '@/lib/tickets'
import { liveChatWidgetSnippet } from '@/lib/live-chat'

const WORKSPACE = '64943b85-cf2a-429d-a082-1dda6d89cc02'

describe('notification sounds', () => {
  it('offers Wilson’s four uploaded tones with notification default', () => {
    expect(NOTIFICATION_SOUNDS.map((s) => s.src)).toEqual([
      '/sounds/notification.mp3.b64',
      '/sounds/whatsapp.mp3.b64',
      '/sounds/chime.mp3.b64',
      '/sounds/click.mp3.b64',
    ])
    expect(soundById('whatsapp').label).toContain('WhatsApp')
    expect(soundById('nonsense').id).toBe('notification')
    expect(soundById(null).id).toBe('notification')
  })

  it('parses prefs defensively', () => {
    expect(parseSoundPrefs(null)).toEqual({ soundId: 'notification', muted: false })
    expect(parseSoundPrefs('not json')).toEqual({ soundId: 'notification', muted: false })
    expect(parseSoundPrefs(JSON.stringify({ soundId: 'chime', muted: true })))
      .toEqual({ soundId: 'chime', muted: true })
    expect(parseSoundPrefs(JSON.stringify({ soundId: 'bogus', muted: 'yes' })))
      .toEqual({ soundId: 'notification', muted: false })
  })
})

describe('public tickets', () => {
  const valid = {
    name: 'Amina Customer',
    email: 'AMINA@example.com',
    subject: 'Cannot sign in',
    category: 'Account',
    message: 'The sign-in page keeps rejecting my password.',
    consent: true,
  }

  it('accepts a complete ticket and normalises email/category', () => {
    const result = validatePublicTicket(valid)
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.ticket.email).toBe('amina@example.com')
      expect(result.ticket.category).toBe('Account')
    }
    const fallback = validatePublicTicket({ ...valid, category: 'Whatever' })
    expect(fallback.ok && fallback.ticket.category).toBe('General')
  })

  it('requires name, valid email, subject, message and consent', () => {
    expect(validatePublicTicket({ ...valid, name: ' ' }).ok).toBe(false)
    expect(validatePublicTicket({ ...valid, email: 'not-an-email' }).ok).toBe(false)
    expect(validatePublicTicket({ ...valid, subject: 'hi' }).ok).toBe(false)
    expect(validatePublicTicket({ ...valid, message: 'no' }).ok).toBe(false)
    const noConsent = validatePublicTicket({ ...valid, consent: false })
    expect(noConsent.ok).toBe(false)
    if (!noConsent.ok) expect(noConsent.error).toContain('consent')
  })

  it('detects the honeypot', () => {
    expect(isHoneypotFilled({ website: 'https://spam.example' })).toBe(true)
    expect(isHoneypotFilled({ website: '' })).toBe(false)
    expect(isHoneypotFilled({})).toBe(false)
  })

  it('builds share link and embed snippet', () => {
    expect(ticketShareLink('https://prospect.alghahim.co.ke/', WORKSPACE))
      .toBe(`https://prospect.alghahim.co.ke/support/${WORKSPACE}`)
    expect(ticketEmbedSnippet('https://prospect.alghahim.co.ke', WORKSPACE))
      .toBe(`<script src="https://prospect.alghahim.co.ke/ticket-widget.js" data-workspace-id="${WORKSPACE}" data-position="right" async></script>`)
    expect(ticketEmbedSnippet('https://prospect.alghahim.co.ke', WORKSPACE, 'left'))
      .toContain('data-position="left"')
  })

  it('groups statuses open/pending/resolved', () => {
    expect(ticketStatusGroup('open')).toBe('open')
    expect(ticketStatusGroup('in_progress')).toBe('pending')
    expect(ticketStatusGroup('waiting')).toBe('pending')
    expect(ticketStatusGroup('resolved')).toBe('resolved')
  })
})

describe('live chat embed', () => {
  it('defaults to bottom-left and supports right', () => {
    expect(liveChatWidgetSnippet('https://prospect.alghahim.co.ke', WORKSPACE))
      .toBe(`<script src="https://prospect.alghahim.co.ke/live-chat-widget.js" data-workspace-id="${WORKSPACE}" data-position="left" async></script>`)
    expect(liveChatWidgetSnippet('https://prospect.alghahim.co.ke/', WORKSPACE, 'right'))
      .toContain('data-position="right"')
  })
})
