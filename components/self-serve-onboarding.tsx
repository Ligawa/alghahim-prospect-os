'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { CheckCircle2, ChevronRight, Circle, Copy, HelpCircle, ListChecks, Sparkles, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { liveChatWidgetSnippet } from '@/lib/live-chat'
import {
  buildOnboardingSteps,
  nextOnboardingStep,
  onboardingProgress,
  parseOnboardingState,
  EMPTY_ONBOARDING_STATE,
  ONBOARDING_HELP_LINKS,
  type OnboardingSignals,
  type OnboardingState,
} from '@/lib/self-serve-onboarding'
import { checklistStorageKey } from '@/lib/onboarding-checklist'

/**
 * Self-serve onboarding (Wilson, 11 Dec 2026). Guided flow so a user
 * who signs up alone reaches first value without Alghahim help.
 * Progress comes from live signals via /api/onboarding/progress,
 * manual ticks persist server-side when available and in local
 * storage always (so it works pre-migration and offline).
 * `compact` renders the Overview/Settings card; full renders the
 * Getting started page. Reuses the PR #58 checklist storage key.
 */
export function SelfServeOnboarding({
  workspaceId,
  fallbackSignals,
  onNavigate,
  compact = false,
}: {
  workspaceId: string | null
  fallbackSignals: OnboardingSignals
  onNavigate: (view: string) => void
  compact?: boolean
}) {
  const [signals, setSignals] = useState<OnboardingSignals>(fallbackSignals)
  const [state, setState] = useState<OnboardingState>({ ...EMPTY_ONBOARDING_STATE })
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [snippetCopied, setSnippetCopied] = useState(false)

  const storageKey = checklistStorageKey(workspaceId)

  const persist = useCallback(
    (next: OnboardingState) => {
      setState(next)
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(next))
      } catch {
        // Session-only progress is still progress.
      }
      if (workspaceId) {
        void fetch('/api/onboarding/progress', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ workspaceId, state: next }),
        }).catch(() => undefined)
      }
    },
    [storageKey, workspaceId],
  )

  useEffect(() => {
    let local = { ...EMPTY_ONBOARDING_STATE }
    try {
      local = parseOnboardingState(JSON.parse(window.localStorage.getItem(storageKey) ?? 'null'))
    } catch {
      local = { ...EMPTY_ONBOARDING_STATE }
    }
    setState(local)
    if (!workspaceId) {
      setLoaded(true)
      return
    }
    let cancelled = false
    fetch(`/api/onboarding/progress?workspaceId=${encodeURIComponent(workspaceId)}`)
      .then((response) => (response.ok ? response.json() : null))
      .then((body) => {
        if (cancelled || !body) return
        if (body.signals) setSignals(body.signals as OnboardingSignals)
        // Server state wins when it exists; otherwise keep local ticks
        // and push them up so progress starts following the user.
        if (body.state) {
          const server = parseOnboardingState(body.state)
          setState(server)
          try {
            window.localStorage.setItem(storageKey, JSON.stringify(server))
          } catch { /* ignore */ }
        } else if (local.manualDone.length || local.sampleData !== 'none') {
          void fetch('/api/onboarding/progress', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ workspaceId, state: local }),
          }).catch(() => undefined)
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoaded(true)
      })
    return () => {
      cancelled = true
    }
  }, [storageKey, workspaceId])

  const steps = useMemo(() => buildOnboardingSteps(signals, state.manualDone), [signals, state.manualDone])
  const progress = onboardingProgress(steps)
  const next = nextOnboardingStep(steps)

  useEffect(() => {
    if (loaded && progress.complete && !state.completedAt) {
      persist({ ...state, completedAt: new Date().toISOString() })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, progress.complete])

  if (!loaded) return null

  if (compact && state.dismissed && !progress.complete) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3">
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <ListChecks className="size-4" /> Getting started — {progress.done} of {progress.total} done
          {next ? ` · Next: ${next.label}` : ''}
        </p>
        <Button type="button" variant="outline" size="sm" onClick={() => onNavigate('Onboarding')}>
          Continue setup
        </Button>
      </div>
    )
  }

  const toggleManual = (stepId: string) => {
    const manualDone = state.manualDone.includes(stepId)
      ? state.manualDone.filter((id) => id !== stepId)
      : [...state.manualDone, stepId]
    persist({ ...state, manualDone })
  }

  const loadSampleData = async () => {
    if (!workspaceId) return
    setBusy(true)
    setNotice('')
    try {
      const response = await fetch('/api/onboarding/sample-data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId }),
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body.error ?? 'Sample data could not be loaded.')
      persist({ ...state, sampleData: 'sample' })
      setSignals((current) => ({
        ...current,
        savedProspects: Math.max(current.savedProspects, body.prospects ?? 0),
        lists: Math.max(current.lists, 1),
      }))
      setNotice('Sample prospects loaded — they are fictional and clearly labelled SAMPLE. Archive them any time from Companies.')
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : 'Sample data could not be loaded.')
    } finally {
      setBusy(false)
    }
  }

  const snippet = workspaceId
    ? liveChatWidgetSnippet(window.location.origin, workspaceId, 'left')
    : ''

  const copySnippet = async () => {
    try {
      await navigator.clipboard.writeText(snippet)
      setSnippetCopied(true)
    } catch {
      setSnippetCopied(false)
    }
  }

  const header = (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <p className="flex items-center gap-2 text-sm font-semibold">
          <ListChecks className="size-4 text-primary" /> Getting started
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          {progress.complete
            ? 'Setup complete — your workspace is ready to sell. Optional steps below add booking and live chat.'
            : `${progress.done} of ${progress.total} steps done · about ${progress.minutesLeft} minutes left. No help needed — follow the steps in order.`}
        </p>
      </div>
      {compact && !progress.complete && (
        <Button type="button" variant="ghost" size="sm" aria-label="Dismiss getting started" onClick={() => persist({ ...state, dismissed: true })}>
          <X className="size-4" /> Dismiss
        </Button>
      )}
    </div>
  )

  const progressBar = (
    <>
      <div className="mt-4 h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={progress.percent} aria-valuemin={0} aria-valuemax={100} aria-label={`Onboarding progress ${progress.percent}%`}>
        <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${progress.percent}%` }} />
      </div>
      <p className="mt-1 text-xs text-muted-foreground">{progress.percent}% complete</p>
    </>
  )

  if (compact) {
    return (
      <section aria-label="Getting started" className="rounded-2xl border border-primary/25 bg-card p-5">
        {header}
        {progressBar}
        {next && !progress.complete ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-primary/5 px-4 py-3">
            <p className="text-sm"><span className="font-medium">Next step:</span> {next.label} <span className="text-muted-foreground">(~{next.minutes} min)</span></p>
            <Button type="button" size="sm" onClick={() => onNavigate(next.view)}>{next.actionLabel} <ChevronRight className="size-3.5" /></Button>
          </div>
        ) : (
          <Button type="button" variant="outline" size="sm" className="mt-4" onClick={() => onNavigate('Onboarding')}>
            Open getting started <ChevronRight className="size-3.5" />
          </Button>
        )}
      </section>
    )
  }

  return (
    <section aria-label="Getting started onboarding" className="rounded-2xl border border-primary/25 bg-card p-5">
      {header}
      {progressBar}
      {notice && <p role="status" className="mt-3 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-sm text-primary">{notice}</p>}

      {progress.complete && (
        <div className="mt-4 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3">
          <p className="flex items-center gap-2 text-sm font-semibold"><Sparkles className="size-4 text-primary" /> You are set up</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Workspace, plan, prospects, list, sequence and email are ready. Work your pipeline, or finish the optional booking and live-chat steps below.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="button" size="sm" onClick={() => onNavigate('Pipeline')}>Open pipeline</Button>
            <Button type="button" variant="outline" size="sm" onClick={() => onNavigate('Prospects')}>Find more prospects</Button>
          </div>
        </div>
      )}

      {state.sampleData === 'none' && signals.savedProspects === 0 && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-border px-4 py-3">
          <p className="max-w-xl text-sm text-muted-foreground">
            <span className="font-medium text-foreground">Want to look around first?</span> Load five fictional
            SAMPLE prospects and a demo list. They are clearly labelled, use example.com emails, and can be archived any time.
          </p>
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="sm" disabled={busy || !workspaceId} onClick={() => void loadSampleData()}>
              {busy ? 'Loading…' : 'Load sample data'}
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => persist({ ...state, sampleData: 'skipped' })}>
              No thanks
            </Button>
          </div>
        </div>
      )}

      <ol className="mt-4 divide-y divide-border">
        {steps.map((step, index) => (
          <li key={step.id} className={`flex flex-wrap items-center gap-3 py-3 ${next?.id === step.id ? 'rounded-lg bg-primary/5 px-2' : ''}`}>
            {step.done
              ? <CheckCircle2 className="size-5 shrink-0 text-primary" aria-label="Done" />
              : <Circle className="size-5 shrink-0 text-muted-foreground" aria-label="Not done" />}
            <div className="min-w-0 flex-1">
              <p className={`text-sm font-medium ${step.done ? 'text-muted-foreground line-through' : ''}`}>
                {index + 1}. {step.label}
                {step.optional && <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">Optional</span>}
                {next?.id === step.id && <span className="ml-2 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">Next</span>}
              </p>
              <p className="text-xs text-muted-foreground">{step.detail} (~{step.minutes} min)</p>
              {step.id === 'live-chat-widget' && snippet && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <code className="max-w-full overflow-x-auto rounded bg-muted px-2 py-1 text-[11px]">{snippet}</code>
                  <Button type="button" variant="outline" size="sm" onClick={() => void copySnippet()}>
                    <Copy className="size-3.5" /> {snippetCopied ? 'Copied' : 'Copy snippet'}
                  </Button>
                </div>
              )}
            </div>
            {!step.automatic && (
              <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <input type="checkbox" checked={step.done} onChange={() => toggleManual(step.id)} aria-label={`Mark “${step.label}” as done`} />
                Done
              </label>
            )}
            <Button type="button" variant={next?.id === step.id ? 'default' : 'outline'} size="sm" onClick={() => onNavigate(step.view)}>
              {step.actionLabel} <ChevronRight className="size-3.5" />
            </Button>
          </li>
        ))}
      </ol>

      <div className="mt-5 border-t border-border pt-4">
        <p className="flex items-center gap-2 text-sm font-medium"><HelpCircle className="size-4 text-primary" /> Need a hand?</p>
        <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm">
          {ONBOARDING_HELP_LINKS.map((link) => (
            <li key={link.href}>
              <a className="text-primary underline" href={link.href} target={link.href.startsWith('http') ? '_blank' : undefined} rel="noreferrer">{link.label}</a>
            </li>
          ))}
          <li>
            <button type="button" className="text-primary underline" onClick={() => onNavigate('Live chat')}>Chat with us in Prospect OS</button>
          </li>
        </ul>
      </div>
    </section>
  )
}
