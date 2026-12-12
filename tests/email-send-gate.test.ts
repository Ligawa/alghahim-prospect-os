import crypto from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { authorizeEmailSend, claimEnrollment, findSuppression } from '@/lib/email-send-gate'
import { suppressionForResendEvent, verifyResendSignature } from '@/lib/resend-webhook'
import { validateSuppressionInput } from '@/lib/suppressions'
import { ENTITLEMENTS } from '@/lib/entitlements'

function fakeService(options: { suppressions?: unknown[]; suppressionError?: boolean; quotaAllowed?: boolean; rpcError?: boolean } = {}) {
  const rpcCalls: { fn: string; args: Record<string, unknown> }[] = []
  function builder(table: string) {
    const chain: Record<string, unknown> = {}
    for (const m of ['select', 'eq', 'in', 'or', 'not', 'range', 'gte']) chain[m] = () => chain
    chain.maybeSingle = async () => ({ data: null, error: null })
    chain.then = (resolve: (v: unknown) => unknown) => Promise.resolve(
      table === 'outreach_suppressions' && options.suppressionError
        ? { data: null, error: { message: 'boom' } }
        : { data: table === 'outreach_suppressions' ? (options.suppressions ?? []) : [], error: null },
    ).then(resolve)
    return chain
  }
  return {
    rpcCalls,
    from: (table: string) => builder(table),
    rpc: vi.fn(async (fn: string, args: Record<string, unknown>) => {
      rpcCalls.push({ fn, args })
      if (options.rpcError) return { data: null, error: { message: 'missing rpc' } }
      if (fn === 'claim_due_enrollment') return { data: true, error: null }
      return { data: { allowed: options.quotaAllowed !== false, used: Number(args.p_quantity ?? 1) }, error: null }
    }),
  }
}

describe('email send gate (PR-C)', () => {
  it('plan email limits increase by tier and are far below dataset scale', () => {
    expect(ENTITLEMENTS.free).toMatchObject({ emailSendsPerDay: 10, emailSendsPerMonth: 50 })
    expect(ENTITLEMENTS.starter).toMatchObject({ emailSendsPerDay: 50, emailSendsPerMonth: 500 })
    expect(ENTITLEMENTS.growth).toMatchObject({ emailSendsPerDay: 250, emailSendsPerMonth: 5000 })
    expect(ENTITLEMENTS.professional).toMatchObject({ emailSendsPerDay: 1000, emailSendsPerMonth: 25000 })
  })

  it('allows a clean send and claims daily + 30-day quota atomically', async () => {
    const service = fakeService()
    const gate = await authorizeEmailSend(service as never, { workspaceId: 'ws-1', recipients: ['Lead@Example.com'], channel: 'gmail' })
    expect(gate.allowed).toBe(true)
    expect(service.rpcCalls.map((c) => c.args.p_metric)).toEqual(['email_sends_month', 'email_sends_day'])
  })

  it('blocks suppressed recipients before claiming quota', async () => {
    const service = fakeService({ suppressions: [{ email: 'lead@example.com', scope: 'workspace', workspace_id: 'ws-1' }] })
    const gate = await authorizeEmailSend(service as never, { workspaceId: 'ws-1', recipients: ['lead@example.com'], channel: 'campaign' })
    expect(gate).toMatchObject({ allowed: false, code: 'suppressed' })
    expect(service.rpcCalls).toEqual([])
  })

  it('workspace suppressions do not poison other workspaces; global ones bind all', () => {
    const rows = [
      { email: 'a@example.com', scope: 'workspace', workspace_id: 'ws-other' },
      { domain: 'example.com', scope: 'workspace', workspace_id: 'ws-other' },
    ]
    expect(findSuppression(rows, { workspaceId: 'ws-1', recipients: ['a@example.com'] })).toBeNull()
    expect(findSuppression([{ email: 'a@example.com', scope: 'global', workspace_id: null }],
      { workspaceId: 'ws-1', recipients: ['a@example.com'] })).not.toBeNull()
  })

  it('fails closed when suppression lookup or quota RPC fails', async () => {
    expect(await authorizeEmailSend(fakeService({ suppressionError: true }) as never,
      { workspaceId: 'ws-1', recipients: ['a@example.com'], channel: 'sequence' }))
      .toMatchObject({ allowed: false, code: 'unavailable' })
    expect(await authorizeEmailSend(fakeService({ rpcError: true }) as never,
      { workspaceId: 'ws-1', recipients: ['a@example.com'], channel: 'outlook' }))
      .toMatchObject({ allowed: false, code: 'unavailable' })
  })

  it('blocks when quota is exhausted', async () => {
    const gate = await authorizeEmailSend(fakeService({ quotaAllowed: false }) as never,
      { workspaceId: 'ws-1', recipients: ['a@example.com'], channel: 'outreach_draft' })
    expect(gate).toMatchObject({ allowed: false, code: 'quota' })
  })

  it('enrollment claim fails closed on RPC error', async () => {
    expect(await claimEnrollment(fakeService({ rpcError: true }) as never, 'sequence_enrollments', 'e-1'))
      .toEqual({ claimed: false, token: null })
    const ok = await claimEnrollment(fakeService() as never, 'campaign_enrollments', 'e-1')
    expect(ok.claimed).toBe(true)
    expect(ok.token).toBeTruthy()
  })

  it('generic mailbox domains cannot be domain-suppressed', () => {
    expect(validateSuppressionInput({ domain: 'gmail.com' })).toHaveProperty('error')
    expect(validateSuppressionInput({ domain: 'example.co.ke' })).toHaveProperty('value')
  })
})

describe('Resend webhook (PR-C)', () => {
  const secret = `whsec_${Buffer.from('test-secret-key').toString('base64')}`
  function sign(id: string, ts: string, payload: string) {
    const key = Buffer.from('test-secret-key')
    return `v1,${crypto.createHmac('sha256', key).update(`${id}.${ts}.${payload}`).digest('base64')}`
  }
  it('verifies Svix signatures and rejects stale/bad ones', () => {
    const payload = '{"type":"email.bounced"}'
    const ts = String(Math.floor(Date.now() / 1000))
    expect(verifyResendSignature({ secret, id: 'msg_1', timestamp: ts, signature: sign('msg_1', ts, payload), payload })).toBe(true)
    expect(verifyResendSignature({ secret, id: 'msg_1', timestamp: ts, signature: 'v1,bad', payload })).toBe(false)
    expect(verifyResendSignature({ secret: undefined, id: 'msg_1', timestamp: ts, signature: sign('msg_1', ts, payload), payload })).toBe(false)
    const stale = String(Math.floor(Date.now() / 1000) - 3600)
    expect(verifyResendSignature({ secret, id: 'msg_1', timestamp: stale, signature: sign('msg_1', stale, payload), payload })).toBe(false)
  })

  it('suppresses hard bounces and complaints, not soft bounces', () => {
    expect(suppressionForResendEvent({ type: 'email.bounced', data: { to: ['A@Example.com'], bounce: { type: 'Permanent' } } }))
      .toEqual([{ email: 'a@example.com', reason: expect.stringContaining('Hard bounce') }])
    expect(suppressionForResendEvent({ type: 'email.bounced', data: { to: ['a@example.com'], bounce: { type: 'Transient' } } })).toEqual([])
    expect(suppressionForResendEvent({ type: 'email.complained', data: { to: 'a@example.com' } })).toHaveLength(1)
    expect(suppressionForResendEvent({ type: 'email.delivered', data: { to: ['a@example.com'] } })).toEqual([])
  })
})
