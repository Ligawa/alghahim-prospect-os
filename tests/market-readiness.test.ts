import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import {
  evaluateOutreachCandidates,
  outreachIdentityKeys,
} from '@/lib/outreach-protection'
import { reconcileCampaigns } from '@/lib/campaign-sequence-reconcile'
import { chatTicketAlreadyCreated, ensureTicketNumbers } from '@/lib/ticket-number'
import { canonicalCategory, cleanDatasetRow, isTestRecord, normalizeDatasetPhone } from '@/lib/dataset-cleaning'
import { SUSAN_CHAT_HOURS, chatAvailability, formatChatHours, liveChatSettingsFromRow } from '@/lib/live-chat'
import { PLANS } from '@/lib/billing-plans'

const source = (path: string) => readFileSync(path, 'utf8')

describe('duplicate-outreach protection', () => {
  const candidate = {
    leadId: 'lead-1', company: 'Acacia Dental Ltd',
    emails: ['info@acaciadental.co.ke'], phone: '+254712345678',
    website: 'https://www.acaciadental.co.ke', location: 'Westlands, Nairobi, Kenya',
  }

  it('identity keys collide across copies of one business', () => {
    const copy = { leadId: 'lead-2', company: 'Acacia Dental', emails: ['INFO@acaciadental.co.ke'], location: 'Nairobi' }
    const shared = [...outreachIdentityKeys(candidate)].filter((key) => outreachIdentityKeys(copy).has(key))
    expect(shared.length).toBeGreaterThan(0)
    expect(shared).toContain('email:info@acaciadental.co.ke')
  })

  it('blocks already-contacted by another workspace', () => {
    const [decision] = evaluateOutreachCandidates([candidate], [{
      leadId: 'lead-9', emails: ['info@acaciadental.co.ke'],
      workspaceId: 'other-ws', sequenceId: 'seq-9', kind: 'sent',
    }], [], { workspaceId: 'my-ws', sequenceId: 'seq-1' })
    expect(decision.allowed).toBe(false)
    expect(decision.reasons).toContain('already_contacted_other_workspace')
  })

  it('blocks suppressed businesses by email, phone and domain', () => {
    for (const suppression of [
      { email: 'info@acaciadental.co.ke' },
      { phone: '0712345678' },
      { domain: 'acaciadental.co.ke' },
    ]) {
      const [decision] = evaluateOutreachCandidates([candidate], [], [suppression], { workspaceId: 'my-ws' })
      expect(decision.allowed).toBe(false)
      expect(decision.reasons).toContain('suppressed')
    }
  })

  it('same-workspace second sequence warns and needs confirmation', () => {
    const contacted = [{
      leadId: 'lead-1', emails: ['info@acaciadental.co.ke'],
      workspaceId: 'my-ws', sequenceId: 'seq-0', kind: 'enrolled' as const,
    }]
    const [warned] = evaluateOutreachCandidates([candidate], contacted, [], { workspaceId: 'my-ws', sequenceId: 'seq-1' })
    expect(warned.allowed).toBe(false)
    expect(warned.needsConfirmation).toBe(true)
    const [confirmed] = evaluateOutreachCandidates([candidate], contacted, [],
      { workspaceId: 'my-ws', sequenceId: 'seq-1', confirmDuplicates: true })
    expect(confirmed.allowed).toBe(true)
  })

  it('own sequence enrolment and generic gmail domains do not block', () => {
    const [own] = evaluateOutreachCandidates([candidate], [{
      leadId: 'lead-1', workspaceId: 'my-ws', sequenceId: 'seq-1', kind: 'sent',
    }], [], { workspaceId: 'my-ws', sequenceId: 'seq-1' })
    expect(own.allowed).toBe(true)
    const gmailA = { leadId: 'a', company: 'Alpha', emails: ['alpha@gmail.com'], location: 'Nairobi' }
    const gmailB = { leadId: 'b', company: 'Beta', emails: ['beta@gmail.com'], location: 'Nairobi' }
    const decisions = evaluateOutreachCandidates([gmailA, gmailB], [], [], {})
    expect(decisions.every((d) => d.allowed)).toBe(true)
  })

  it('enrol and send paths enforce protection', () => {
    expect(source('app/api/sequences/[id]/enroll/route.ts')).toContain('checkOutreachProtection')
    expect(source('lib/sequence-sender.ts')).toContain('duplicate_outreach_protection')
    expect(source('lib/sequence-sender.ts')).toContain('recordOutreachClaim')
  })
})

describe('campaigns mirror is exact', () => {
  it('draft sequence with no campaign row appears with real steps', () => {
    const campaigns = reconcileCampaigns(
      [{ id: 'c1', name: 'Active outreach', workspace_id: 'w1', status: 'draft', campaign_steps: [{}], campaign_enrollments: [] }],
      [
        { id: 's1', name: 'Active outreach', workspace_id: 'w1', status: 'active', enrolled: 5, sent: 8, steps: 3 },
        { id: 's2', name: 'Phase 2 live retest', workspace_id: 'w1', status: 'draft', enrolled: 0, sent: 0, steps: 0 },
      ],
    )
    expect(campaigns).toHaveLength(2)
    expect(campaigns[0]).toMatchObject({ displayStatus: 'active', displaySteps: 3, displayEnrolled: 5, displaySent: 8 })
    expect(campaigns[1]).toMatchObject({ name: 'Phase 2 live retest', displayStatus: 'draft', displaySteps: 0 })
    expect(campaigns[1].linkedSequence?.id).toBe('s2')
  })
})

describe('ticket backfill', () => {
  it('assigns and persists numbers to old tickets', async () => {
    const updates: Record<string, unknown>[] = []
    const service = {
      from: () => ({
        update: (values: Record<string, unknown>) => ({
          eq: () => ({ is: async () => { updates.push(values); return { error: null } } }),
        }),
      }),
    }
    const [ticket] = await ensureTicketNumbers(service as never, [
      { id: 't1', title: 'Chat: Hello', ticket_number: null, description: 'visitor: Hello' },
    ])
    expect(ticket.ticket_number).toMatch(/^TKT-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/)
    expect(updates[0].ticket_number).toBe(ticket.ticket_number)
  })

  it('legacy chat ticket note is recognised', () => {
    expect(chatTicketAlreadyCreated(['A support ticket has been created from this chat.'])).toBe(true)
    expect(chatTicketAlreadyCreated(['Susan joined the chat.'])).toBe(false)
    expect(source('app/api/live-chat/route.ts')).toContain('unlinkedChatTickets')
    expect(source('app/api/crm/tickets/route.ts')).toContain('ensureTicketNumbers')
  })
})

describe('billing limits and grace wording', () => {
  it('plan limits match the proposed searches/sends', () => {
    expect(PLANS.starter.limits).toMatchObject({ searchesPerDay: 50, sequenceSendsPerMonth: 500 })
    expect(PLANS.growth.limits).toMatchObject({ searchesPerDay: 250, sequenceSendsPerMonth: 5000 })
    expect(PLANS.professional.limits).toMatchObject({ searchesPerDay: 1000, sequenceSendsPerMonth: 25000 })
  })
  it('customer Billing shows limits and 2-day grace', () => {
    const billing = source('components/billing-view.tsx')
    expect(billing).toContain('Prospect searches today')
    expect(billing).toContain('Sequence sends (30 days)')
    expect(billing).toContain('2-day grace period after the due date')
    expect(billing).toContain('Searches / day')
  })
})

describe('dataset cleaning and TEST cleanup', () => {
  it('canonicalises categories and phones, quarantines bad rows', () => {
    expect(canonicalCategory('Dentist - Nairobi')).toBe('Dental clinic')
    expect(normalizeDatasetPhone('0712 345 678', 'Kenya')).toBe('+254712345678')
    expect(normalizeDatasetPhone('123', 'Kenya')).toBeNull()
    expect(cleanDatasetRow({
      business_name: 'Premium Chemicals Ltd', email: 'x@gamil.com',
      phone: '123', country: 'Kenya', category: 'Chemicals',
      expertise: 'currency cleaning SSD solution', source_url: '',
    }).quarantine_reason).toContain('scam-pattern')
    expect(cleanDatasetRow({
      business_name: 'Acacia Dental', email: 'info@acacia.co.ke',
      phone: '0712345678', country: 'Kenya', category: 'Dental clinic',
      source_url: 'https://example.co.ke',
    }).quarantine_reason).toBeNull()
  })
  it('TEST detection and audited admin cleanup exist', () => {
    expect(isTestRecord('TEST Phase 2 Sequence 1')).toBe(true)
    expect(isTestRecord('Migration test - Nairobi pilot')).toBe(true)
    expect(isTestRecord('Kimco Coffee Ltd')).toBe(false)
    const route = source('app/api/admin/cleanup/route.ts')
    expect(route).toContain('archive_test_records')
    expect(route).toContain('clean_dataset')
    expect(route).toContain('recordAdminAuditLog')
    expect(route).not.toContain('.delete(')
    expect(source('lib/imported-businesses.ts')).toContain("is('quarantine_reason', null)")
  })
})

describe('Susan hours and onboarding', () => {
  it('Susan defaults to Mon-Fri 08:00-17:00 EAT', () => {
    const settings = liveChatSettingsFromRow({
      live_chat_enabled: true, live_chat_answerer_name: 'Susan', live_chat_hours: null,
    })
    expect(settings.hours).toEqual(SUSAN_CHAT_HOURS)
    expect(formatChatHours(SUSAN_CHAT_HOURS)).toBe('Mon–Fri 08:00–17:00 EAT')
    // Friday 11 Dec 2026 19:10 EAT = 16:10 UTC, outside hours.
    const offline = chatAvailability(settings, new Date('2026-12-11T16:10:00Z'))
    expect(offline.withinHours).toBe(false)
    expect(offline.message).toContain('offline')
    expect(offline.message).toContain('Mon–Fri 08:00–17:00 EAT')
    // Friday 10:00 EAT = 07:00 UTC, within hours.
    expect(chatAvailability(settings, new Date('2026-12-11T07:00:00Z')).withinHours).toBe(true)
  })
  it('settings UI and onboarding checklist exist', () => {
    expect(source('components/live-chat-inbox.tsx')).toContain('Set hours Mon–Fri 08:00–17:00 EAT')
    expect(source('components/overview-dashboard.tsx')).toContain('Getting started')
  })
})

describe('migration file', () => {
  it('market-readiness migration is additive and flagged', () => {
    const migration = source('supabase/migrations/202612110009_market_readiness.sql')
    expect(migration).toContain('FILE ONLY')
    expect(migration).toContain('outreach_suppressions')
    expect(migration).toContain('outreach_contact_claims')
    expect(migration).toContain('quarantine_reason')
    expect(migration).not.toMatch(/drop table|delete from/i)
  })
})

describe('chat emails — missed only when unanswered, reply-to/cc info@', () => {
  it('closing email thanks, never says missed, carries ticket + info@', async () => {
    const { buildChatClosingEmail, buildMissedChatEmail, SUPPORT_INBOX } = await import('@/lib/chat-email')
    const closing = buildChatClosingEmail({ workspaceName: 'Alghahim Africa', visitorName: 'Jane', ticketNumber: 'TKT-ABC234' })
    expect(closing.subject).toMatch(/Thank you/)
    expect(closing.html).toContain('TKT-ABC234')
    expect(closing.html).not.toMatch(/missed you/i)
    expect(closing.html).toContain('info@alghahim.co.ke')
    expect(SUPPORT_INBOX).toBe('info@alghahim.co.ke')
    const missed = buildMissedChatEmail({ workspaceName: 'Alghahim Africa' })
    expect(missed.html).toContain('info@alghahim.co.ke')
    expect(missed.html).toMatch(/sorry we missed you/i)
  })

  it('missed sweep skips chats an agent already answered (final thank-you case)', async () => {
    const { processMissedChats } = await import('@/lib/live-chat')
    const rows: Record<string, unknown[]> = {
      live_chat_conversations: [
        { id: 'conv-answered', workspace_id: 'ws-1', visitor_name: 'Jane', visitor_email: 'jane@example.co.ke', status: 'waiting', outcome: null, prospect_lead_id: null, last_message_at: '2026-12-14T10:00:00Z' },
        { id: 'conv-unanswered', workspace_id: 'ws-1', visitor_name: 'John', visitor_email: 'john@example.co.ke', status: 'waiting', outcome: null, prospect_lead_id: null, last_message_at: '2026-12-14T10:00:00Z' },
      ],
      live_chat_messages: [{ conversation_id: 'conv-answered', sender: 'agent' }],
      workspace_members: [{ user_id: 'admin-1', role: 'workspace_admin' }],
      tasks: [],
      workspaces: [{ id: 'ws-1', name: 'Acme', company_name: 'Acme Ltd' }],
      crm_automation_rules: [],
    }
    const client = {
      from(table: string) {
        const chain: Record<string, unknown> = {}
        const self = () => chain
        chain.select = self; chain.eq = self; chain.in = self; chain.limit = self; chain.order = self
        chain.maybeSingle = async () => ({ data: null })
        chain.insert = async () => ({ error: null })
        chain.then = (resolve: (v: unknown) => void) => resolve({ data: rows[table] ?? [] })
        return chain
      },
    }
    const sendVisitorEmail = vi.fn(async () => {})
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const handled = await processMissedChats(client as any, 'ws-1', { sendVisitorEmail, now: new Date('2026-12-14T10:20:00Z') })
    expect(handled).toEqual(['conv-unanswered'])
    expect(sendVisitorEmail).toHaveBeenCalledTimes(1)
    expect(sendVisitorEmail).toHaveBeenCalledWith(expect.objectContaining({ to: 'john@example.co.ke' }))
  })
})
