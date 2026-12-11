import { describe, expect, it, vi } from 'vitest'
import { profileInitials, resetScrollToTop, settingsTabForView, shouldResetScroll } from '@/lib/shell-navigation'

describe('shouldResetScroll (view-switch scroll reset)', () => {
  it('resets when navigating between views (Companies, Pipeline, Contacts, Lists, Sequences, Tasks)', () => {
    for (const next of ['Companies', 'Pipeline', 'Contacts', 'Lists', 'Sequences', 'Tasks & activities']) {
      expect(shouldResetScroll('Overview', next, '')).toBe(true)
    }
    expect(shouldResetScroll('Companies', 'Pipeline', '')).toBe(true)
  })

  it('does not reset on first render (browser/Next owns initial position)', () => {
    expect(shouldResetScroll(null, 'Companies', '')).toBe(false)
  })

  it('preserves intentional in-page anchors', () => {
    expect(shouldResetScroll('Overview', 'Companies', '#records')).toBe(false)
    expect(shouldResetScroll('Overview', 'Companies', '#')).toBe(true)
  })

  it('does not reset when the view has not changed', () => {
    expect(shouldResetScroll('Companies', 'Companies', '')).toBe(false)
  })
})

describe('resetScrollToTop', () => {
  it('scrolls instantly to the top-left', () => {
    const scrollTo = vi.fn()
    resetScrollToTop({ scrollTo })
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, left: 0, behavior: 'instant' })
  })

  it('is a no-op without a window (SSR)', () => {
    expect(() => resetScrollToTop(null)).not.toThrow()
  })
})

describe('settingsTabForView (account/billing under Settings)', () => {
  it('maps Account and Billing into Settings tabs', () => {
    expect(settingsTabForView('Account')).toBe('account')
    expect(settingsTabForView('Billing')).toBe('billing')
    expect(settingsTabForView('Settings')).toBe('workspace')
  })

  it('leaves other views alone', () => {
    expect(settingsTabForView('Companies')).toBeNull()
    expect(settingsTabForView('Overview')).toBeNull()
  })
})

describe('profileInitials', () => {
  it('uses display name, falls back to email', () => {
    expect(profileInitials('Alghahim Admin', 'info@example.co.ke')).toBe('AA')
    expect(profileInitials('', 'info@example.co.ke')).toBe('IE')
    expect(profileInitials('', '')).toBe('?')
  })
})
