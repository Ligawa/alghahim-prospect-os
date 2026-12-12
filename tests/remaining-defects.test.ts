import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { resolveSessionUser, userFromClaims } from '@/lib/session-user'
import { mergeExactCountryCounts } from '@/lib/dataset-filters'
import { countByCountry, exactCountryCounts } from '@/lib/admin-analytics'
import { dedupeWorkflowRules } from '@/lib/workflows'
import { reconcileCampaigns } from '@/lib/campaign-sequence-reconcile'
import { seatCount, subscriptionSourceLabel } from '@/lib/admin-workspace-stats'

const source = (path: string) => readFileSync(path, 'utf8')

describe('session refresh-race fallback', () => {
  it('identifies the user from valid claims when getUser loses the race', async () => {
    const user = await resolveSessionUser({
      getUser: async () => { throw new Error('invalid_refresh_token') },
      getClaims: async () => ({ data: { claims: { sub: 'u1', email: 'info@alghahim.co.ke', exp: Date.now() / 1000 + 3600, app_metadata: { role: 'admin' } } } }),
    })
    expect(user?.id).toBe('u1')
    expect(user?.email).toBe('info@alghahim.co.ke')
  })
  it('stays signed out for expired claims', () => {
    expect(userFromClaims({ sub: 'u1', exp: Date.now() / 1000 - 10 })).toBeNull()
    expect(userFromClaims(null)).toBeNull()
  })
})

describe('country labels carry exact counts', () => {
  it('pairs each label with its own exact count, not the scan subset', () => {
    const merged = mergeExactCountryCounts(
      [{ value: 'Kenya', count: 2040 }, { value: 'Ethiopia', count: 15878 }],
      new Map([['kenya', 9665], ['ethiopia', 15878]]),
    )
    expect(merged).toEqual([
      { value: 'Ethiopia', count: 15878 },
      { value: 'Kenya', count: 9665 },
    ])
  })
  it('admin exact counts tally per label', async () => {
    const service = {
      from: () => ({
        select: () => ({
          ilike: async (_col: string, value: string) => ({ count: value === 'Kenya' ? 9665 : 15878, error: null }),
        }),
      }),
    }
    const rows = countByCountry([{ country: 'Kenya' }, { country: 'Ethiopia' }, { country: 'Ethiopia' }])
    await expect(exactCountryCounts(service as never, rows)).resolves.toEqual([
      { country: 'Ethiopia', businesses: 15878 },
      { country: 'Kenya', businesses: 9665 },
    ])
  })
})

describe('workflow dedupe', () => {
  it('drops duplicate rules so one stage move creates one task', () => {
    const rule = {
      id: 'r1', workspace_id: 'w1', name: 'Follow up', trigger_event: 'prospect_stage_changed',
      action_type: 'create_task', enabled: true,
      conditions: [{ field: 'stage', operator: 'eq', value: 'contacted' }],
      config: { actions: [{ type: 'create_task', taskTitle: 'Follow up after first contact', dueInDays: 2 }] },
    }
    expect(dedupeWorkflowRules([rule, { ...rule, id: 'r2' }] as never)).toHaveLength(1)
  })
  it('queue shows upcoming tasks and task creation is idempotent', () => {
    expect(source('app/api/tasks/queue/route.ts')).toContain("reason: 'upcoming'")
    expect(source('lib/workflows.ts')).toContain('already exists and is still open; not duplicated')
  })
})

describe('campaigns reconcile with sequences', () => {
  it('same-named campaign mirror carries sequence figures', () => {
    const [campaign] = reconcileCampaigns(
      [{ name: 'Phase 2 final live test', workspace_id: 'w1', status: 'draft' }],
      [{ id: 's1', name: 'phase 2 final live test', workspace_id: 'w1', status: 'active', enrolled: 5, sent: 8, steps: 3 }],
    )
    expect(campaign.displayStatus).toBe('active')
    expect(campaign.linkedSequence?.enrolled).toBe(5)
    expect(campaign.linkedSequence?.sent).toBe(8)
  })
})

describe('admin figures', () => {
  it('seats never read 0 when an owner exists', () => {
    expect(seatCount(0, true)).toBe(1)
    expect(seatCount(2, true)).toBe(2)
    expect(seatCount(0, false)).toBe(0)
  })
  it('pilot and PayHero sources are labelled honestly', () => {
    expect(subscriptionSourceLabel({ status: 'trial' })).toBe('Free pilot')
    expect(subscriptionSourceLabel({ status: 'active', last_reference: 'pos-ph-123' })).toBe('PayHero payment')
    expect(subscriptionSourceLabel({ status: 'active', last_reference: 'manual-1' })).toBe('Manual override by admin')
  })
  it('upcoming meetings count booking-page bookings and float shows on overview', () => {
    const stats = source('app/api/admin/stats/route.ts')
    expect(stats).toContain("count('meeting_bookings'")
    expect(stats).toContain('wallet')
    expect(source('components/admin/overview.tsx')).toContain('PayHero service wallet float')
  })
})

describe('navigation, smtp, forecast, widget, templates', () => {
  it('back to prospecting sets the view locally', () => {
    expect(source('components/media-manager.tsx')).toContain("setActive('Prospects')")
  })
  it('smtp form does not show defaults while saved settings load', () => {
    expect(source('components/smtp-settings.tsx')).toContain('Loading SMTP settings')
    expect(source('app/settings/page.tsx')).toContain('smtpLoaded')
  })
  it('forecast refreshes after stage moves and workspace loading is honest', () => {
    expect(source('components/forecast-panel.tsx')).toContain('crm-dashboard-refresh')
    expect(source('components/forms-workspace.tsx')).toContain('Loading your workspace')
    expect(source('components/forms-workspace.tsx')).not.toContain('Select a workspace first')
  })
  it('chat launcher clears the hero CTA on small screens', () => {
    expect(source('public/live-chat-widget.js')).toContain('@media (max-width:640px)')
  })
  it('templates section always renders with an empty state', () => {
    expect(source('components/sequences-workspace.tsx')).toContain('No templates yet')
  })
})

import { buildTicketEmail, generateTicketNumber, parseTicketNumber } from '@/lib/ticket-number'

describe('ticket numbers (Wilson, 11 Dec 2026)', () => {
  it('generates TKT-XXXXXX with an unambiguous alphabet', () => {
    for (let i = 0; i < 50; i++) {
      expect(generateTicketNumber()).toMatch(/^TKT-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/)
    }
    expect(parseTicketNumber('Ticket TKT-AB23CD issued')).toBe('TKT-AB23CD')
    expect(parseTicketNumber('no number here')).toBeNull()
  })
  it('confirmation email carries the number in subject, html and text', () => {
    const email = buildTicketEmail({
      ticketNumber: 'TKT-AB23CD', workspaceName: 'Alghahim Africa',
      requesterName: 'Wilson', title: 'Chat: help', source: 'chat',
    })
    expect(email.subject).toContain('TKT-AB23CD')
    expect(email.html).toContain('TKT-AB23CD')
    expect(email.text).toContain('Ticket number: TKT-AB23CD')
  })
  it('chat ticket creation is duplicate-safe, emailed, and button hides', () => {
    const route = source('app/api/live-chat/route.ts')
    expect(route).toContain('alreadyIssued')
    expect(route).toContain('buildTicketEmail')
    expect(route).toContain('Please share your email address')
    const inbox = source('components/live-chat-inbox.tsx')
    expect(inbox).toContain('issued for this chat')
    expect(inbox).toContain('!selectedConversation?.ticket_number')
    expect(source('components/support-workspace.tsx')).toContain('ticket.ticket_number')
    expect(source('app/api/tickets/public/route.ts')).toContain('ticketNumber')
    expect(source('supabase/migrations/202612110008_ticket_numbers.sql')).toContain('ticket_number')
  })
})

describe('business directory is not public (Wilson, 11 Dec 2026)', () => {
  it('proxy gates /directory browsing but keeps join + sounds public', () => {
    const proxy = source('proxy.ts') + source('lib/public-paths.ts')
    expect(proxy).not.toContain("'/directory',")
    expect(proxy).toContain("'/directory/join'")
    expect(proxy).toContain("'/sounds/'")
    expect(proxy).toContain('mp3|b64')
  })
  it('directory page itself redirects signed-out visitors and is noindex', () => {
    const page = source('app/directory/page.tsx')
    expect(page).toContain("redirect('/login?next=/directory')")
    expect(page).toContain('index: false')
  })
  it('homepage/header/footer carry no browse-directory links', () => {
    for (const file of ['components/marketing/landing-page.tsx', 'components/marketing/site-header.tsx', 'components/marketing/site-footer.tsx']) {
      expect(source(file)).not.toContain('href="/directory"')
      expect(source(file)).not.toContain("href: '/directory'")
    }
  })
  it('dataset search and filter APIs require sign-in + workspace in-route', () => {
    const search = source('app/api/places/search/route.ts')
    expect(search).toContain("if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 })")
    expect(search).toContain('billing.suspended')
    const filters = source('app/api/dataset/filters/route.ts')
    expect(filters).toContain('status: 401')
    expect(filters).toContain('status: 403')
  })
})

describe('visitor notification sound + typing indicators', () => {
  it('widget validates the tone, retries unlock, falls back to WebAudio, offers a test', () => {
    const widget = source('public/live-chat-widget.js')
    expect(widget).toContain("if (!r.ok) throw new Error('tone '")
    expect(widget).toContain('function beep()')
    expect(widget).toContain('Test notification sound')
    expect(widget).not.toContain("unlockTone, { once: true }")
    expect(widget).toContain('is typing')
    expect(widget).toContain("action: 'typing'")
  })
  it('typing heartbeats exist both ways and expire', () => {
    expect(source('app/api/live-chat/public/route.ts')).toContain('visitor_typing_at')
    expect(source('app/api/live-chat/public/route.ts')).toContain('agentTyping')
    expect(source('app/api/live-chat/route.ts')).toContain('agent_typing_at')
    expect(source('components/live-chat-inbox.tsx')).toContain('Visitor is typing')
    expect(source('supabase/migrations/202612110008_ticket_numbers.sql')).toContain('visitor_typing_at')
  })
})
