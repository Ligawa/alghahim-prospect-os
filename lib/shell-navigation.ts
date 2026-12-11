/**
 * Pure navigation helpers for the Prospect OS shell (components/media-manager).
 *
 * Scroll bug (Wilson, 11 Dec 2026): the shell switches views with local
 * state on a single page — there is no router navigation between e.g.
 * Overview, Companies and Pipeline, and the content scrolls on the window
 * (the sidebar is sticky, the content column has no scroll container).
 * Nothing reset the window scroll, so a view opened after scrolling down
 * another one rendered at the retained offset, mid-page.
 */

export type SettingsTab = 'workspace' | 'account' | 'billing'

/**
 * Account and Billing live inside the single Settings area (Wilson,
 * 11 Dec 2026). Old view names still map onto the right Settings tab so
 * existing links/returns (e.g. the ?billing= payment return, focus-panel
 * actions) keep landing in the right place.
 */
export function settingsTabForView(view: string): SettingsTab | null {
  if (view === 'Account') return 'account'
  if (view === 'Billing') return 'billing'
  if (view === 'Settings') return 'workspace'
  return null
}

/**
 * Decide whether switching views should scroll the content back to the top.
 * - First render (previous === null): never — the browser/Next owns the
 *   initial position (fresh load starts at the top; back-navigation and
 *   #anchor loads restore their own position).
 * - A #hash in the URL means an intentional in-page anchor: preserve it.
 * - Any actual view change resets to the top.
 */
export function shouldResetScroll(previousView: string | null, nextView: string, hash: string): boolean {
  if (previousView === null) return false
  if (hash && hash !== '#') return false
  return previousView !== nextView
}

type ScrollTarget = { scrollTo: (options: { top: number; left: number; behavior: ScrollBehavior }) => void }

/** Instant (non-animated) scroll to the very top of the window. */
export function resetScrollToTop(target?: ScrollTarget | null): void {
  const win = target ?? (typeof window !== 'undefined' ? window : null)
  win?.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior })
}

/** Initials for the header profile avatar, e.g. "Alghahim Admin" -> "AA". */
export function profileInitials(displayName: string, email: string): string {
  const source = displayName.trim() || email.trim()
  if (!source) return '?'
  const words = source.split(/[\s@._-]+/).filter(Boolean)
  const letters = words.slice(0, 2).map((word) => word[0]!.toUpperCase())
  return letters.join('') || '?'
}

/**
 * Prospect detail return navigation (Wilson, 11 Dec 2026): opening an
 * individual prospect used to drop the sidebar and offer only
 * "Back to Overview". Every view that can open a prospect is a valid
 * return destination, labelled by where the user actually came from.
 */
export const RETURN_VIEWS = [
  'Overview', 'Prospects', 'Lists', 'Outreach',
  'Contacts', 'Companies', 'Pipeline', 'Sequences', 'Task queue', 'Triage',
  'Support', 'Automations', 'Meetings', 'Forms', 'Live chat', 'Data hygiene',
  'Tasks & activities', 'Reporting & analytics', 'Calendar',
  'Email integration', 'Documents', 'Briefings', 'Marketing', 'Team',
] as const

export type ReturnView = (typeof RETURN_VIEWS)[number]

/** Views that live in the CRM sidebar rather than the prospecting sidebar. */
export const CRM_RETURN_VIEWS: readonly string[] = [
  'Contacts', 'Companies', 'Pipeline', 'Sequences', 'Task queue', 'Triage',
  'Support', 'Automations', 'Meetings', 'Forms', 'Live chat', 'Data hygiene',
  'Tasks & activities', 'Reporting & analytics',
]

/** Normalise a ?from= value; unknown/direct links fall back to Prospects. */
export function normalizeReturnView(from: string | null | undefined): ReturnView {
  if (from === 'Tasks') return 'Tasks & activities'
  if (from === 'Reports') return 'Reporting & analytics'
  if (from === 'CRM' || from === 'Contacts & companies') return 'Companies'
  return (RETURN_VIEWS as readonly string[]).includes(from ?? '')
    ? (from as ReturnView)
    : 'Prospects'
}

/** Href that reopens the shell on the given view. */
export function returnHrefForView(view: string): string {
  const normalized = normalizeReturnView(view)
  return normalized === 'Prospects' ? '/prospects' : `/?view=${encodeURIComponent(normalized)}`
}

export function isCrmReturnView(view: string): boolean {
  return CRM_RETURN_VIEWS.includes(normalizeReturnView(view))
}

/**
 * Marker set just before navigating to a detail page, so Back can use
 * real history (preserving list filters/search/scroll) only when the
 * previous entry really is this app — never bounce a direct-link or
 * external arrival out of Prospect OS.
 */
export const RETURN_MARKER_KEY = 'prospect-os-detail-return'

export function markDetailReturn(view: string): void {
  try {
    window.sessionStorage.setItem(RETURN_MARKER_KEY, JSON.stringify({ view: normalizeReturnView(view), at: Date.now() }))
  } catch {
    // Session storage unavailable; Back falls back to the return href.
  }
}

export function hasDetailReturnMarker(): boolean {
  try {
    return window.sessionStorage.getItem(RETURN_MARKER_KEY) !== null
  } catch {
    return false
  }
}
