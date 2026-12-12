import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { createServiceClient } from '@/lib/supabase/server'
import { fakeSupabase } from './helpers/fake-supabase'

const sendMail = vi.fn()
const sendBirdSms = vi.fn()

vi.mock('@/lib/supabase/server', () => ({ createServiceClient: vi.fn() }))
vi.mock('@/lib/smtp-crypto', () => ({ decryptSmtpPassword: () => 'password' }))
vi.mock('nodemailer', () => ({ default: { createTransport: () => ({ sendMail: (...args: unknown[]) => sendMail(...args) }) } }))
vi.mock('@/lib/bird', () => ({
  BirdError: class BirdError extends Error {
    constructor(message: string, readonly status: number, readonly retryable: boolean) {
      super(message)
    }
  },
  birdConfigured: () => true,
  sendBirdSms: (...args: unknown[]) => sendBirdSms(...args),
}))

import { processDueEnrollments } from '@/lib/campaign-sender'

type Service = ReturnType<typeof createServiceClient>

const future = new Date(Date.now() + 10 * 86400000).toISOString()
const enrollment = (channel: 'sms' | 'email') => ({
  id: 'enr-1',
  user_id: 'user-1',
  lead_id: '11111111-1111-4111-8111-111111111111',
  campaign_id: 'camp-1',
  current_step: 1,
  campaigns: { status: 'active', workspace_id: 'ws-1', channel },
})
const step = { step_order: 1, delay_days: 2, subject: 'Hello', body: 'Quick question about your business.' }
const subscription = (plan: string) => ({ workspace_subscriptions: { rows: [{ plan, status: 'active', current_period_end: future }] } })

function run(tables: Parameters<typeof fakeSupabase>[0]) {
  // Enrolments key by leads.id; the contact reader resolves the
  // saved_leads row id first, so every run has that saved row unless a
  // test overrides it.
  const fake = fakeSupabase({
    saved_leads: { rows: [{ id: 'saved-row-1', lead_id: '11111111-1111-4111-8111-111111111111', user_id: 'user-1' }] },
    ...tables,
  })
  return { fake, result: processDueEnrollments(fake.client as unknown as Service) }
}

beforeEach(() => {
  sendMail.mockReset()
  sendBirdSms.mockReset()
  sendBirdSms.mockResolvedValue({ id: 'msg-1', status: 'accepted' })
  sendMail.mockResolvedValue({})
})

describe('SMS plan limits', () => {
  it('blocks SMS campaigns on the free plan', async () => {
    const { fake, result } = run({ campaign_enrollments: { rows: [enrollment('sms')] }, campaign_steps: { rows: [step] }, workspace_subscriptions: { rows: [] } })
    expect(await result).toMatchObject({ sent: 0, smsSent: 0, smsBlocked: 1 })
    expect(sendBirdSms).not.toHaveBeenCalled()
    expect(fake.writesTo('sms_messages')).toHaveLength(0)
  })

  it('blocks SMS campaigns on Starter, which has no SMS allowance', async () => {
    const { result } = run({ campaign_enrollments: { rows: [enrollment('sms')] }, campaign_steps: { rows: [step] }, ...subscription('starter') })
    expect(await result).toMatchObject({ smsSent: 0, smsBlocked: 1 })
    expect(sendBirdSms).not.toHaveBeenCalled()
  })

  it('blocks sending once the monthly allowance is used up', async () => {
    const { result } = run({ campaign_enrollments: { rows: [enrollment('sms')] }, campaign_steps: { rows: [step] }, usage_counters: { count: 2000 }, ...subscription('growth') })
    expect(await result).toMatchObject({ smsSent: 0, smsBlocked: 1 })
    expect(sendBirdSms).not.toHaveBeenCalled()
  })

  it('sends the last message in the allowance', async () => {
    const { fake, result } = run({
      campaign_enrollments: { rows: [enrollment('sms')] },
      campaign_steps: { rows: [step] },
      contact_enrichment: { rows: [{ lead_id: 'saved-row-1', user_id: 'user-1', phone: '0712345678' }] },
      usage_counters: { count: 1999 },
      ...subscription('growth'),
    })
    expect(await result).toMatchObject({ sent: 1, smsSent: 1, smsBlocked: 0 })
    expect(sendBirdSms).toHaveBeenCalledTimes(1)
    expect(fake.writesTo('sms_messages', 'insert')[0].payload).toMatchObject({ workspace_id: 'ws-1', recipient: '+254712345678' })
  })

  it('stops mid-batch when the allowance runs out', async () => {
    const second = { ...enrollment('sms'), id: 'enr-2' }
    const { result } = run({
      campaign_enrollments: { rows: [enrollment('sms'), second] },
      campaign_steps: { rows: [step] },
      contact_enrichment: { rows: [{ lead_id: 'saved-row-1', user_id: 'user-1', phone: '0712345678' }] },
      usage_counters: { count: 1999 },
      ...subscription('growth'),
    })
    expect(await result).toMatchObject({ smsSent: 1, smsBlocked: 1 })
    expect(sendBirdSms).toHaveBeenCalledTimes(1)
  })

  it('does not apply SMS limits to email campaigns', async () => {
    const { result } = run({
      campaign_enrollments: { rows: [enrollment('email')] },
      campaign_steps: { rows: [step] },
      contact_enrichment: { rows: [{ lead_id: 'saved-row-1', user_id: 'user-1', email: 'lead@example.com', email_verified: true }] },
      workspace_smtp_settings: { rows: [{ host: 'smtp.example.com', port: 587, username: 'u', password_encrypted: 'x', encryption: 'starttls', from_name: 'Sales', from_email: 'sales@example.com' }] },
    })
    expect(await result).toMatchObject({ sent: 1, smsBlocked: 0 })
    expect(sendMail).toHaveBeenCalledTimes(1)
  })
})

describe('SMS opt-out', () => {
  it('never texts a contact who replied STOP', async () => {
    const { fake, result } = run({
      campaign_enrollments: { rows: [enrollment('sms')] },
      campaign_steps: { rows: [step] },
      contact_preferences: { rows: [{ sms_status: 'opted_out' }] },
      ...subscription('growth'),
    })
    expect(await result).toMatchObject({ sent: 0, smsSent: 0 })
    expect(sendBirdSms).not.toHaveBeenCalled()
    expect(fake.writesTo('campaign_enrollments', 'update')[0].payload).toMatchObject({ status: 'unsubscribed', next_send_at: null })
  })

  it('appends the opt-out notice to every SMS', async () => {
    const { result } = run({ campaign_enrollments: { rows: [enrollment('sms')] }, campaign_steps: { rows: [step] }, contact_enrichment: { rows: [{ lead_id: 'saved-row-1', user_id: 'user-1', phone: '0712345678' }] }, ...subscription('growth') })
    await result
    expect(sendBirdSms.mock.calls[0][1]).toContain('Reply STOP to opt out.')
  })

  it('does not duplicate the opt-out notice when the message already has one', async () => {
    const withStop = { ...step, body: 'Offer ends Friday. Text STOP to unsubscribe.' }
    const { result } = run({ campaign_enrollments: { rows: [enrollment('sms')] }, campaign_steps: { rows: [withStop] }, contact_enrichment: { rows: [{ lead_id: 'saved-row-1', user_id: 'user-1', phone: '0712345678' }] }, ...subscription('growth') })
    await result
    expect(sendBirdSms.mock.calls[0][1]).toBe(withStop.body)
  })

  it('refuses non-Kenyan numbers and marks the contact invalid', async () => {
    const { fake, result } = run({ campaign_enrollments: { rows: [enrollment('sms')] }, campaign_steps: { rows: [step] }, contact_enrichment: { rows: [{ lead_id: 'saved-row-1', user_id: 'user-1', phone: '+14155550123' }] }, ...subscription('growth') })
    expect(await result).toMatchObject({ smsSent: 0 })
    expect(sendBirdSms).not.toHaveBeenCalled()
    expect(fake.writesTo('contact_preferences', 'upsert')[0].payload).toMatchObject({ sms_status: 'invalid' })
  })
})

describe('email opt-out', () => {
  const smtp = { host: 'smtp.example.com', port: 587, username: 'u', password_encrypted: 'x', encryption: 'starttls', from_name: 'Sales', from_email: 'sales@example.com' }

  it.each(['unsubscribed', 'bounced'])('never emails a contact marked %s', async (email_status) => {
    const { fake, result } = run({
      campaign_enrollments: { rows: [enrollment('email')] },
      campaign_steps: { rows: [step] },
      contact_preferences: { rows: [{ email_status }] },
      contact_enrichment: { rows: [{ lead_id: 'saved-row-1', user_id: 'user-1', email: 'lead@example.com', email_verified: true }] },
      workspace_smtp_settings: { rows: [smtp] },
    })
    expect(await result).toMatchObject({ sent: 0 })
    expect(sendMail).not.toHaveBeenCalled()
    expect(fake.writesTo('campaign_enrollments', 'update')[0].payload).toMatchObject({ status: email_status })
  })

  it('does not email an unverified address', async () => {
    const { result } = run({ campaign_enrollments: { rows: [enrollment('email')] }, campaign_steps: { rows: [step] }, contact_enrichment: { rows: [{ lead_id: 'saved-row-1', user_id: 'user-1', email: 'lead@example.com', email_verified: false }] }, workspace_smtp_settings: { rows: [smtp] } })
    expect(await result).toMatchObject({ sent: 0 })
    expect(sendMail).not.toHaveBeenCalled()
  })

  it('does not email when the workspace has no SMTP settings', async () => {
    const { result } = run({ campaign_enrollments: { rows: [enrollment('email')] }, campaign_steps: { rows: [step] }, contact_enrichment: { rows: [{ lead_id: 'saved-row-1', user_id: 'user-1', email: 'lead@example.com', email_verified: true }] } })
    expect(await result).toMatchObject({ sent: 0 })
    expect(sendMail).not.toHaveBeenCalled()
  })

  it('does not email when there is no saved row to resolve the contact from', async () => {
    const { result } = run({
      campaign_enrollments: { rows: [enrollment('email')] },
      campaign_steps: { rows: [step] },
      saved_leads: { rows: [] },
      contact_enrichment: { rows: [{ lead_id: 'saved-row-1', user_id: 'user-1', email: 'lead@example.com', email_verified: true }] },
      workspace_smtp_settings: { rows: [smtp] },
    })
    expect(await result).toMatchObject({ sent: 0 })
    expect(sendMail).not.toHaveBeenCalled()
  })

  it('includes an unsubscribe mechanism in outgoing email (required by CAN-SPAM, GDPR and Gmail bulk-sender rules)', async () => {
    const { result } = run({ campaign_enrollments: { rows: [enrollment('email')] }, campaign_steps: { rows: [step] }, contact_enrichment: { rows: [{ lead_id: 'saved-row-1', user_id: 'user-1', email: 'lead@example.com', email_verified: true }] }, workspace_smtp_settings: { rows: [smtp] } })
    await result
    const message = sendMail.mock.calls[0][0] as { text: string; headers?: Record<string, string> }
    const hasLink = /unsubscribe/i.test(message.text)
    const hasHeader = Boolean(message.headers?.['List-Unsubscribe'])
    expect(hasLink || hasHeader).toBe(true)
  })
})
