import { describe, expect, it } from 'vitest'
import { isPlaceholderEmail, partitionEmails } from '@/lib/email-utils'

describe('isPlaceholderEmail', () => {
  it('flags example.com template addresses', () => {
    expect(isPlaceholderEmail('name@example.com')).toBe(true)
    expect(isPlaceholderEmail('your.email@example.com')).toBe(true)
    expect(isPlaceholderEmail('info@example.org')).toBe(true)
  })

  it('flags Wix sentry and URL-encoded artefacts', () => {
    expect(isPlaceholderEmail('user@sentry-next.wixpress.com')).toBe(true)
    expect(isPlaceholderEmail('john%20doe@example.com')).toBe(true)
    expect(isPlaceholderEmail('john doe@business.co.ke')).toBe(true)
  })

  it('does not flag real business addresses', () => {
    expect(isPlaceholderEmail('info@sheffieldlogistics.com')).toBe(false)
    expect(isPlaceholderEmail('accounts@aga-khan-hospital.org')).toBe(false)
    expect(isPlaceholderEmail('hello@equitybank.co.ke')).toBe(false)
  })

  it('flags blank or malformed values', () => {
    expect(isPlaceholderEmail('')).toBe(true)
    expect(isPlaceholderEmail('not-an-email')).toBe(true)
  })
})

describe('partitionEmails', () => {
  it('splits real addresses from placeholders', () => {
    const { real, placeholders } = partitionEmails([
      'info@realbusiness.co.ke',
      'name@example.com',
      'sales@realbusiness.co.ke',
    ])
    expect(real).toEqual(['info@realbusiness.co.ke', 'sales@realbusiness.co.ke'])
    expect(placeholders).toEqual(['name@example.com'])
  })
})
