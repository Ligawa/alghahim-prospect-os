import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { SUPPORTED_CURRENCIES, currencyForGeography, formatMoney, isSupportedCurrency, normaliseCurrency } from '@/lib/currency'
import { BILLING_CURRENCY } from '@/lib/billing-plans'

describe('workspace currency', () => {
  it('supports East Africa plus USD', () => {
    expect(SUPPORTED_CURRENCIES.map((c) => c.code)).toEqual(
      ['KES', 'UGX', 'TZS', 'RWF', 'BIF', 'SSP', 'ETB', 'SOS', 'USD'],
    )
  })

  it('formats every supported currency with its code visible', () => {
    for (const { code } of SUPPORTED_CURRENCIES) {
      const formatted = formatMoney(1234567, code)
      expect(formatted).toContain('1,234,567')
      expect(formatted.length).toBeGreaterThan(9)
    }
    expect(formatMoney(1500, 'UGX')).toContain('UGX')
    expect(formatMoney(1500, 'USD')).toContain('USD')
  })

  it('rejects unsupported codes and defaults legacy values to KES', () => {
    expect(isSupportedCurrency('EUR')).toBe(false)
    expect(isSupportedCurrency('kes')).toBe(false)
    expect(isSupportedCurrency(undefined)).toBe(false)
    expect(normaliseCurrency(undefined)).toBe('KES')
    expect(normaliseCurrency('nonsense')).toBe('KES')
    expect(normaliseCurrency('TZS')).toBe('TZS')
  })

  it('suggests a default from geography', () => {
    expect(currencyForGeography('Kampala, Uganda')).toBe('UGX')
    expect(currencyForGeography('Dar es Salaam')).toBe('TZS')
    expect(currencyForGeography('Kigali, Rwanda')).toBe('RWF')
    expect(currencyForGeography('Burundi')).toBe('BIF')
    expect(currencyForGeography('Juba, South Sudan')).toBe('SSP')
    expect(currencyForGeography('Addis Ababa, Ethiopia')).toBe('ETB')
    expect(currencyForGeography('Mogadishu, Somalia')).toBe('SOS')
    expect(currencyForGeography('Nairobi, Kenya')).toBe('KES')
    expect(currencyForGeography('')).toBe('KES')
  })

  it('reporting/overview use workspace currency, never a hardcoded dollar', () => {
    const pipeline = readFileSync('components/pipeline-analytics.tsx', 'utf8')
    const reports = readFileSync('components/reports-view.tsx', 'utf8')
    const overview = readFileSync('components/overview-dashboard.tsx', 'utf8')
    expect(pipeline).not.toContain('DollarSign')
    expect(pipeline).toContain('formatMoney(pipelineValue, currencyCode)')
    expect(reports).toContain('currencyCode={currencyCode}')
    expect(overview).toContain('formatMoney(value, currencyCode)')
  })

  it('keeps subscription billing in KES regardless of workspace currency', () => {
    expect(BILLING_CURRENCY).toBe('KES')
  })
})
