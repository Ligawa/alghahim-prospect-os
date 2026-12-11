/**
 * Self-serve onboarding (Wilson, 11 Dec 2026: "build a self serve
 * onboarding"). A new user who signs up alone should reach first value
 * without Alghahim help: a guided, resumable flow from workspace setup
 * to a live booking page and chat widget.
 *
 * Builds on the PR #58 getting-started checklist: same step ids where
 * they overlap, richer signals, server-persisted progress when the
 * onboarding_progress table exists (migration file-only until Wilson
 * applies it), local-storage fallback until then. Nothing here sends
 * email to prospects or touches billing.
 */

export type OnboardingSignals = {
  workspaceProfileComplete: boolean
  /** Subscription is on the free pilot or a paid plan. */
  planActive: boolean
  planLabel?: string | null
  savedProspects: number
  lists: number
  sequences: number
  templates: number
  emailConnected: boolean
  teamMembers: number
  bookingPages: number
  liveChatEnabled: boolean
}

export type OnboardingStep = {
  id: string
  label: string
  detail: string
  /** In-app view the step's action opens. */
  view: string
  actionLabel: string
  /** Rough minutes, shown so the flow feels finishable. */
  minutes: number
  done: boolean
  automatic: boolean
  /** Optional steps never block the completion state. */
  optional: boolean
}

export type OnboardingState = {
  dismissed: boolean
  manualDone: string[]
  /** 'sample' once the user loads demo data, 'skipped' if declined. */
  sampleData: 'none' | 'sample' | 'skipped'
  completedAt: string | null
}

export const EMPTY_ONBOARDING_STATE: OnboardingState = {
  dismissed: false,
  manualDone: [],
  sampleData: 'none',
  completedAt: null,
}

export const ONBOARDING_STEP_IDS = [
  'workspace-profile',
  'plan-pilot',
  'save-prospects',
  'save-list',
  'first-sequence',
  'connect-email',
  'invite-team',
  'booking-page',
  'live-chat-widget',
  'review-suppressions',
] as const

export function buildOnboardingSteps(
  signals: OnboardingSignals,
  manualDone: string[] = [],
): OnboardingStep[] {
  const manual = new Set(manualDone)
  const step = (
    id: string,
    label: string,
    detail: string,
    view: string,
    actionLabel: string,
    minutes: number,
    automaticDone: boolean,
    optional = false,
  ): OnboardingStep => ({
    id,
    label,
    detail,
    view,
    actionLabel,
    minutes,
    done: automaticDone || manual.has(id),
    automatic: automaticDone,
    optional,
  })
  return [
    step(
      'workspace-profile',
      'Set up your workspace',
      'Describe your business, offer and audience so outreach sounds like you.',
      'Settings',
      'Complete profile',
      2,
      signals.workspaceProfileComplete,
    ),
    step(
      'plan-pilot',
      'Start your free pilot or choose a plan',
      signals.planActive
        ? `You are on ${signals.planLabel ?? 'an active plan'} — nothing more to do here.`
        : 'Four weeks free on Growth limits, no card needed. Pay by M-Pesa when you are ready.',
      'Billing',
      signals.planActive ? 'View plan' : 'Start free pilot',
      1,
      signals.planActive,
    ),
    step(
      'save-prospects',
      'Find your first prospects',
      'Search 100,000+ East African businesses, or import your own CSV, then save the ones worth contacting.',
      'Prospects',
      'Search prospects',
      3,
      signals.savedProspects > 0,
    ),
    step(
      'save-list',
      'Save them to a list',
      'Group prospects by market or campaign so outreach stays organised.',
      'Lists',
      'Create a list',
      1,
      signals.lists > 0,
    ),
    step(
      'first-sequence',
      'Create your first sequence or template',
      'Draft a short multi-step follow-up. Sending is manual — nothing goes out until you press send.',
      'Sequences',
      'Build a sequence',
      3,
      signals.sequences > 0 || signals.templates > 0,
    ),
    step(
      'connect-email',
      'Connect your sending email',
      'Add your SMTP details (or connect an account) so messages send from your own address.',
      'Email integration',
      'Connect email',
      2,
      signals.emailConnected,
    ),
    step(
      'invite-team',
      'Invite your team',
      'Bring in the people who will work the pipeline with you.',
      'Team',
      'Invite team',
      1,
      signals.teamMembers > 1,
      true,
    ),
    step(
      'booking-page',
      'Publish your booking page',
      'Share one link and let prospects pick a time that suits you both.',
      'Meetings',
      'Create booking page',
      2,
      signals.bookingPages > 0,
      true,
    ),
    step(
      'live-chat-widget',
      'Add live chat to your website',
      'Paste one snippet on your site and answer visitors from Prospect OS.',
      'Live chat',
      'Get the snippet',
      2,
      signals.liveChatEnabled,
      true,
    ),
    step(
      'review-suppressions',
      'Review your do-not-contact list',
      'Add anyone who must never be contacted; it is honoured everywhere.',
      'Settings',
      'Review list',
      1,
      false,
      true,
    ),
  ]
}

export function onboardingProgress(steps: OnboardingStep[]): {
  done: number
  total: number
  percent: number
  /** All required (non-optional) steps done. */
  complete: boolean
  minutesLeft: number
} {
  const required = steps.filter((step) => !step.optional)
  const done = steps.filter((step) => step.done).length
  return {
    done,
    total: steps.length,
    percent: steps.length ? Math.round((done / steps.length) * 100) : 0,
    complete: required.length > 0 && required.every((step) => step.done),
    minutesLeft: steps.filter((step) => !step.done).reduce((sum, step) => sum + step.minutes, 0),
  }
}

/** First unfinished required step, else first unfinished optional one. */
export function nextOnboardingStep(steps: OnboardingStep[]): OnboardingStep | null {
  return (
    steps.find((step) => !step.done && !step.optional) ??
    steps.find((step) => !step.done) ??
    null
  )
}

/** Fictional demo rows, clearly labelled — never real businesses. */
export const SAMPLE_PROSPECTS = [
  { company: 'SAMPLE — Acacia Dental Clinic', industry: 'Dental clinic', location: 'Nairobi, Kenya', email: 'hello@acacia-dental.example.com' },
  { company: 'SAMPLE — Savannah Lodge & Tours', industry: 'Hotel & accommodation', location: 'Arusha, Tanzania', email: 'bookings@savannah-lodge.example.com' },
  { company: 'SAMPLE — Nile Coffee Exporters', industry: 'Agriculture', location: 'Kampala, Uganda', email: 'sales@nile-coffee.example.com' },
  { company: 'SAMPLE — Kigali Tech Hub', industry: 'Technology', location: 'Kigali, Rwanda', email: 'team@kigali-tech.example.com' },
  { company: 'SAMPLE — Lakeview Primary School', industry: 'Primary school', location: 'Kisumu, Kenya', email: 'office@lakeview-school.example.com' },
] as const

export const ONBOARDING_HELP_LINKS = [
  { label: 'Pricing and the free pilot', href: '/pricing' },
  { label: 'Privacy policy', href: '/privacy' },
  { label: 'Terms & conditions', href: '/terms' },
  { label: 'Email us — info@alghahim.co.ke', href: 'mailto:info@alghahim.co.ke' },
] as const

const VALID_IDS = new Set<string>(ONBOARDING_STEP_IDS)

/** Validate/normalise persisted state from the API or local storage. */
export function parseOnboardingState(raw: unknown): OnboardingState {
  if (!raw || typeof raw !== 'object') return { ...EMPTY_ONBOARDING_STATE }
  const value = raw as Partial<OnboardingState>
  return {
    dismissed: value.dismissed === true,
    manualDone: Array.isArray(value.manualDone)
      ? [...new Set(value.manualDone.filter((id): id is string => typeof id === 'string' && VALID_IDS.has(id)))]
      : [],
    sampleData: value.sampleData === 'sample' || value.sampleData === 'skipped' ? value.sampleData : 'none',
    completedAt: typeof value.completedAt === 'string' && value.completedAt ? value.completedAt : null,
  }
}

/** Subscription statuses that count as "pilot or plan started". */
export function planIsActive(status: string | null | undefined): boolean {
  return ['trial', 'trialing', 'pilot', 'active', 'grace'].includes(
    String(status ?? '').trim().toLowerCase(),
  )
}
