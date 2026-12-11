import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  buildOnboardingSteps,
  nextOnboardingStep,
  onboardingProgress,
  parseOnboardingState,
  planIsActive,
  SAMPLE_PROSPECTS,
  type OnboardingSignals,
} from '@/lib/self-serve-onboarding'

const empty: OnboardingSignals = {
  workspaceProfileComplete: false,
  planActive: false,
  savedProspects: 0,
  lists: 0,
  sequences: 0,
  templates: 0,
  emailConnected: false,
  teamMembers: 1,
  bookingPages: 0,
  liveChatEnabled: false,
}

describe('self-serve onboarding flow', () => {
  it('walks a brand-new user from workspace setup in order', () => {
    const steps = buildOnboardingSteps(empty)
    expect(steps.map((step) => step.id)).toEqual([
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
    ])
    expect(nextOnboardingStep(steps)?.id).toBe('workspace-profile')
    expect(onboardingProgress(steps).complete).toBe(false)
    expect(onboardingProgress(steps).minutesLeft).toBeGreaterThan(0)
  })

  it('completes from live signals; optional steps never block completion', () => {
    const steps = buildOnboardingSteps({
      ...empty,
      workspaceProfileComplete: true,
      planActive: true,
      planLabel: 'growth',
      savedProspects: 12,
      lists: 1,
      templates: 1,
      emailConnected: true,
    })
    const progress = onboardingProgress(steps)
    expect(progress.complete).toBe(true)
    expect(progress.done).toBe(6)
    expect(nextOnboardingStep(steps)?.id).toBe('invite-team')
  })

  it('manual ticks complete steps without signals and survive parsing', () => {
    const state = parseOnboardingState({
      dismissed: true,
      manualDone: ['booking-page', 'booking-page', 'not-a-step', 42],
      sampleData: 'sample',
      completedAt: '2026-12-11T20:42:00.000Z',
    })
    expect(state.manualDone).toEqual(['booking-page'])
    expect(state.sampleData).toBe('sample')
    const steps = buildOnboardingSteps(empty, state.manualDone)
    expect(steps.find((step) => step.id === 'booking-page')?.done).toBe(true)
    expect(parseOnboardingState('junk')).toEqual({
      dismissed: false,
      manualDone: [],
      sampleData: 'none',
      completedAt: null,
    })
  })

  it('pilot and paid statuses count as plan started, inactive does not', () => {
    expect(planIsActive('trial')).toBe(true)
    expect(planIsActive('active')).toBe(true)
    expect(planIsActive('grace')).toBe(true)
    expect(planIsActive('inactive')).toBe(false)
    expect(planIsActive(null)).toBe(false)
  })

  it('sample prospects are fictional, labelled and unemailable', () => {
    for (const sample of SAMPLE_PROSPECTS) {
      expect(sample.company.startsWith('SAMPLE —')).toBe(true)
      expect(sample.email.endsWith('@example.com') || sample.email.includes('.example.com')).toBe(true)
    }
  })

  it('signup lands in onboarding and progress API falls back pre-migration', () => {
    const signup = readFileSync('app/api/signup/route.ts', 'utf8')
    expect(signup).toContain('verificationRequired: true') // verify email, then login -> onboarding
    const progress = readFileSync('app/api/onboarding/progress/route.ts', 'utf8')
    expect(progress).toContain("storage: 'local'")
    expect(progress).toContain('authorizeWorkspace')
    const migration = readFileSync('supabase/migrations/202612110011_onboarding_progress.sql', 'utf8')
    expect(migration).toContain('onboarding_progress')
    expect(migration).toContain('enable row level security')
    const shell = readFileSync('components/media-manager.tsx', 'utf8')
    expect(shell).toContain('SelfServeOnboarding')
  })
})
