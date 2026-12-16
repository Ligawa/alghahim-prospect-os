import { describe, expect, it } from 'vitest'
import {
  WHATSAPP_MANUAL_LIMITS, canManageWhatsAppChannel, jidToPhone,
  manualSendRateError, normalizeWhatsAppPhone, phoneToJid,
  validateManualSend, whatsappChannelSessionKey,
  workspaceIdFromWhatsAppSessionKey,
} from '@/lib/whatsapp-manual'

describe('manual WhatsApp guardrails', () => {
  it('accepts one human-typed message to one number', () => {
    expect(validateManualSend({ phone: '+254 712 345 678', body: 'Habari', humanInitiated: true }))
      .toEqual({ ok: true, phone: '254712345678', body: 'Habari' })
  })

  it('rejects automation-shaped sends (bulk/template/schedule/sequence)', () => {
    for (const extra of [
      { recipients: ['254712345678'] },
      { bulk: true },
      { templateId: 'hello' },
      { scheduledAt: '2026-12-17T09:00:00Z' },
      { sequenceId: 'seq-1' },
      { broadcast: true },
    ]) {
      const result = validateManualSend({ phone: '254712345678', body: 'Hi', humanInitiated: true, ...extra })
      expect(result.ok).toBe(false)
    }
  })

  it('requires a human to have typed and sent it', () => {
    expect(validateManualSend({ phone: '254712345678', body: 'Hi' }).ok).toBe(false)
    expect(validateManualSend({ phone: '254712345678', body: 'Hi', humanInitiated: false }).ok).toBe(false)
  })

  it('rejects empty/oversized messages and bad numbers', () => {
    expect(validateManualSend({ phone: '254712345678', body: '  ', humanInitiated: true }).ok).toBe(false)
    expect(validateManualSend({
      phone: '254712345678', humanInitiated: true,
      body: 'x'.repeat(WHATSAPP_MANUAL_LIMITS.maxMessageLength + 1),
    }).ok).toBe(false)
    expect(validateManualSend({ phone: '123', body: 'Hi', humanInitiated: true }).ok).toBe(false)
  })

  it('paces manual sends and caps the hour', () => {
    const now = 1_700_000_000_000
    expect(manualSendRateError([], now)).toBeNull()
    expect(manualSendRateError([now - 1000], now)).toMatch(/wait/i)
    expect(manualSendRateError([now - 60_000], now)).toBeNull()
    const many = Array.from(
      { length: WHATSAPP_MANUAL_LIMITS.maxSendsPerHour },
      (_, i) => now - (i + 1) * 30_000,
    )
    expect(manualSendRateError(many, now)).toMatch(/limit/i)
  })

  it('only managers/admins manage the shared channel; members just send', () => {
    for (const role of ['workspace_admin', 'workspace_owner', 'manager', 'admin', 'owner', 'Manager']) {
      expect(canManageWhatsAppChannel(role)).toBe(true)
    }
    for (const role of ['sdr', 'member', '', null, undefined, 42]) {
      expect(canManageWhatsAppChannel(role)).toBe(false)
    }
  })

  it('uses one shared session per workspace', () => {
    expect(whatsappChannelSessionKey('ws-1')).toBe('workspace:ws-1')
    expect(workspaceIdFromWhatsAppSessionKey('workspace:ws-1')).toBe('ws-1')
    // Legacy per-user key from PR #104 still resolves to its workspace.
    expect(workspaceIdFromWhatsAppSessionKey('ws-1:user-9')).toBe('ws-1')
    expect(workspaceIdFromWhatsAppSessionKey('')).toBeNull()
    expect(workspaceIdFromWhatsAppSessionKey(null)).toBeNull()
  })

  it('normalises phones and jids', () => {
    expect(normalizeWhatsAppPhone('+254-712-345-678')).toBe('254712345678')
    expect(normalizeWhatsAppPhone('0712')).toBeNull()
    expect(phoneToJid('254712345678')).toBe('254712345678@s.whatsapp.net')
    expect(jidToPhone('254712345678@s.whatsapp.net')).toBe('254712345678')
    expect(jidToPhone('120363@g.us')).toBeNull()
  })
})
