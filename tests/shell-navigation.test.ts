import { describe, expect, it, vi } from 'vitest'
import { decideBackAction, isCrmReturnView, normalizeReturnView, profileInitials, resetScrollToTop, returnHrefForView, RETURN_VIEWS, settingsTabForView, shouldResetScroll, viewUrlForView, type DetailReturnMarker } from '@/lib/shell-navigation'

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

describe('back-button destination (PR #52 defect: Pipeline -> Overview)', () => {
  it('every source view has an explicit destination href the shell restores', () => {
    const expected: Record<string, string> = {
      Overview: '/?view=Overview',
      Prospects: '/prospects',
      Pipeline: '/?view=Pipeline',
      Companies: '/?view=Companies',
      Contacts: '/?view=Contacts',
      Lists: '/?view=Lists',
      Outreach: '/?view=Outreach',
      'Task queue': '/?view=Task%20queue',
      Triage: '/?view=Triage',
      'Tasks & activities': '/?view=Tasks%20%26%20activities',
    }
    for (const [view, href] of Object.entries(expected)) {
      expect(returnHrefForView(view)).toBe(href)
      expect(viewUrlForView(view)).toBe(href)
    }
    // No return view ever resolves to a bare "/" (which remounts Overview).
    for (const view of RETURN_VIEWS) expect(returnHrefForView(view)).not.toBe('/')
  })

  it('shell URL sync maps legacy/internal view names onto restorable views', () => {
    expect(viewUrlForView('Tasks')).toBe('/?view=Tasks%20%26%20activities')
    expect(viewUrlForView('CRM')).toBe('/?view=Companies')
    expect(viewUrlForView('Campaigns')).toBe('/?view=Outreach')
    expect(viewUrlForView('Billing')).toBe('/?view=Billing')
  })

  const marker: DetailReturnMarker = { view: 'Pipeline', at: 1_000_000, nonce: 'abc123', scrollY: 420 }

  it('uses real history only for the exact in-app navigation that opened the detail', () => {
    expect(decideBackAction({ marker, view: 'Pipeline', nonce: 'abc123', historyLength: 3, now: 1_001_000 })).toBe('history')
  })

  it('falls back to the labelled href for direct links and stale markers', () => {
    // Direct link: no marker / no nonce.
    expect(decideBackAction({ marker: null, view: 'Pipeline', nonce: undefined, historyLength: 3 })).toBe('href')
    expect(decideBackAction({ marker, view: 'Pipeline', nonce: undefined, historyLength: 3, now: 1_001_000 })).toBe('href')
    // Stale marker from an earlier detail visit (Companies -> /prospects defect).
    expect(decideBackAction({ marker, view: 'Companies', nonce: 'other999', historyLength: 3, now: 1_001_000 })).toBe('href')
    // Marker for a different view than the label.
    expect(decideBackAction({ marker, view: 'Companies', nonce: 'abc123', historyLength: 3, now: 1_001_000 })).toBe('href')
    // Expired marker and no history.
    expect(decideBackAction({ marker, view: 'Pipeline', nonce: 'abc123', historyLength: 3, now: 1_000_000 + 31 * 60 * 1000 })).toBe('href')
    expect(decideBackAction({ marker, view: 'Pipeline', nonce: 'abc123', historyLength: 1, now: 1_001_000 })).toBe('href')
  })
})
