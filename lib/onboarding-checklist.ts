/**
 * Getting-started checklist (11 Dec 2026 live verify: no onboarding
 * checklist was visible anywhere and ?view=Onboarding fell back to
 * Overview). Steps complete from real workspace signals where we have
 * them; the rest can be ticked manually. Dismiss/reopen and manual
 * ticks persist per workspace in local storage, so a new workspace
 * starts with the checklist open and a mature one can reopen it from
 * Overview or Settings/help at any time.
 */

export type ChecklistSignals = {
  workspaceProfileComplete: boolean
  savedProspects: number
  outreachStarted: boolean
  teamMembers: number
  emailConnected?: boolean
}

export type ChecklistStep = {
  id: string
  label: string
  detail: string
  view: string
  done: boolean
  /** True when completion comes from live data, not a manual tick. */
  automatic: boolean
}

export type ChecklistState = {
  dismissed: boolean
  manualDone: string[]
}

export const CHECKLIST_STORAGE_PREFIX = 'prospect-os-onboarding-checklist'

export function checklistStorageKey(workspaceId: string | null | undefined): string {
  return `${CHECKLIST_STORAGE_PREFIX}:${workspaceId ?? 'default'}`
}

export function parseChecklistState(raw: string | null | undefined): ChecklistState {
  if (!raw) return { dismissed: false, manualDone: [] }
  try {
    const parsed = JSON.parse(raw) as Partial<ChecklistState>
    return {
      dismissed: parsed.dismissed === true,
      manualDone: Array.isArray(parsed.manualDone)
        ? parsed.manualDone.filter((item): item is string => typeof item === 'string')
        : [],
    }
  } catch {
    return { dismissed: false, manualDone: [] }
  }
}

export function buildChecklistSteps(
  signals: ChecklistSignals,
  manualDone: string[] = [],
): ChecklistStep[] {
  const manual = new Set(manualDone)
  const step = (
    id: string,
    label: string,
    detail: string,
    view: string,
    automaticDone: boolean,
  ): ChecklistStep => ({
    id,
    label,
    detail,
    view,
    done: automaticDone || manual.has(id),
    automatic: automaticDone,
  })
  return [
    step(
      'workspace-profile',
      'Complete your workspace profile',
      'Describe your business, offer and audience so outreach sounds like you.',
      'Settings',
      signals.workspaceProfileComplete,
    ),
    step(
      'save-prospects',
      'Find and save your first prospects',
      'Search the East Africa dataset and save businesses worth contacting.',
      'Prospects',
      signals.savedProspects > 0,
    ),
    step(
      'connect-email',
      'Connect your sending email',
      'Set up SMTP or connect an account so sequences can send from you.',
      'Email integration',
      signals.emailConnected === true,
    ),
    step(
      'start-outreach',
      'Start your first outreach',
      'Draft a message or build a sequence for your saved prospects.',
      'Sequences',
      signals.outreachStarted,
    ),
    step(
      'invite-team',
      'Invite your team',
      'Bring in the people who will work the pipeline with you.',
      'Team',
      signals.teamMembers > 1,
    ),
    step(
      'review-suppressions',
      'Review your do-not-contact list',
      'Add anyone who must never be contacted; it is honoured everywhere.',
      'Settings',
      false,
    ),
  ]
}

export function checklistProgress(steps: ChecklistStep[]): {
  done: number
  total: number
  percent: number
  complete: boolean
} {
  const done = steps.filter((step) => step.done).length
  const total = steps.length
  return {
    done,
    total,
    percent: total ? Math.round((done / total) * 100) : 0,
    complete: total > 0 && done === total,
  }
}

/** Visible unless dismissed; a completed checklist collapses to a reopen row. */
export function checklistVisible(state: ChecklistState, forceOpen = false): boolean {
  return forceOpen || !state.dismissed
}
