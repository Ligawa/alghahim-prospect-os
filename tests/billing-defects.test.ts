import { describe, expect, it } from 'vitest'
import { seatCapFor } from '@/lib/entitlements'
import { receiptRows, type ReceiptData } from '@/lib/receipt'

const now = new Date('2026-12-15T12:00:00Z')
const active = { plan: 'growth', status: 'active', current_period_end: '2027-01-15T12:00:00Z' }

describe('paid-seat cap', () => {
  it('caps invites at paid seats, not plan limit', () => {
    expect(seatCapFor({ ...active, paid_seats: 2 }, now)).toBe(2)
  })
  it('legacy rows without paid_seats use plan limit', () => {
    expect(seatCapFor({ ...active, paid_seats: null }, now)).toBe(5)
  })
  it('never exceeds plan limit', () => {
    expect(seatCapFor({ ...active, paid_seats: 99 }, now)).toBe(5)
  })
})

describe('receipt seats', () => {
  it('shows seat count when present', () => {
    const data: ReceiptData = { workspaceName: 'W', planName: 'Growth', seats: 3, amountKes: 7197, reference: 'r1', paidOn: '15 Dec', paidUntil: '14 Jan', providerLabel: 'M-Pesa via PayHero' }
    expect(Object.fromEntries(receiptRows(data)).Seats).toBe('3')
  })
})
