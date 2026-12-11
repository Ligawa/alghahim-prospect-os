import { describe, expect, it, vi } from 'vitest'
import { isCrmReturnView, normalizeReturnView, profileInitials, resetScrollToTop, returnHrefForView, settingsTabForView, shouldResetScroll } from '@/lib/shell-navigation'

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

describe('prospect detail return navigation (sidebar + back)', () => {
  it('keeps every source view that can open a prospect', () => {
    for (const view of ['Overview', 'Prospects', 'Contacts', 'Companies', 'Pipeline', 'Task queue', 'Triage', 'Data hygiene', 'Outreach', 'Lists']) {
      expect(normalizeReturnView(view)).toBe(view)
    }
  })

  it('maps legacy names and falls back to Prospects for direct links', () => {
    expect(normalizeReturnView('Tasks')).toBe('Tasks & activities')
    expect(normalizeReturnView('Reports')).toBe('Reporting & analytics')
    expect(normalizeReturnView(null)).toBe('Prospects')
    expect(normalizeReturnView('https://evil.example')).toBe('Prospects')
  })

  it('builds return hrefs that reopen the shell on the source view', () => {
    expect(returnHrefForView('Prospects')).toBe('/prospects')
    expect(returnHrefForView('Pipeline')).toBe('/?view=Pipeline')
    expect(returnHrefForView('Task queue')).toBe('/?view=Task%20queue')
    expect(returnHrefForView('Tasks')).toBe('/?view=Tasks%20%26%20activities')
  })

  it('shows the CRM sidebar for CRM source views only', () => {
    expect(isCrmReturnView('Pipeline')).toBe(true)
    expect(isCrmReturnView('Companies')).toBe(true)
    expect(isCrmReturnView('Overview')).toBe(false)
    expect(isCrmReturnView('Prospects')).toBe(false)
  })
})
