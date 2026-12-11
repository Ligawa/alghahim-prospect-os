'use client'

import { useEffect, useMemo, useState } from 'react'
import { CheckCircle2, ChevronRight, Circle, ListChecks, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  buildChecklistSteps,
  checklistProgress,
  checklistStorageKey,
  checklistVisible,
  parseChecklistState,
  type ChecklistSignals,
  type ChecklistState,
} from '@/lib/onboarding-checklist'

/**
 * Getting-started checklist card. Visible on Overview and in
 * Settings/help, reopenable after dismissal, progress from real
 * workspace signals plus manual ticks (persisted per workspace).
 */
export function OnboardingChecklist({
  workspaceId,
  signals,
  onNavigate,
  forceOpen = false,
}: {
  workspaceId: string | null
  signals: ChecklistSignals
  onNavigate: (view: string) => void
  forceOpen?: boolean
}) {
  const [state, setState] = useState<ChecklistState>({ dismissed: false, manualDone: [] })
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    try {
      setState(parseChecklistState(window.localStorage.getItem(checklistStorageKey(workspaceId))))
    } catch {
      setState({ dismissed: false, manualDone: [] })
    }
    setLoaded(true)
  }, [workspaceId])

  const persist = (next: ChecklistState) => {
    setState(next)
    try {
      window.localStorage.setItem(checklistStorageKey(workspaceId), JSON.stringify(next))
    } catch {
      // Storage unavailable; the checklist still works for this session.
    }
  }

  const steps = useMemo(
    () => buildChecklistSteps(signals, state.manualDone),
    [signals, state.manualDone],
  )
  const progress = checklistProgress(steps)

  if (!loaded) return null

  if (!checklistVisible(state, forceOpen)) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3">
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <ListChecks className="size-4" />
          Getting started checklist — {progress.done} of {progress.total} done
        </p>
        <Button type="button" variant="outline" size="sm" onClick={() => persist({ ...state, dismissed: false })}>
          Reopen checklist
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

  return (
    <section aria-label="Getting started checklist" className="rounded-2xl border border-primary/25 bg-card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-2 text-sm font-semibold">
            <ListChecks className="size-4 text-primary" /> Getting started
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {progress.complete
              ? 'All steps complete — your workspace is ready to sell.'
              : `${progress.done} of ${progress.total} steps complete. Finish these to get full value from Prospect OS.`}
          </p>
        </div>
        {!forceOpen && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label="Dismiss getting started checklist"
            onClick={() => persist({ ...state, dismissed: true })}
          >
            <X className="size-4" /> Dismiss
          </Button>
        )}
      </div>

      <div
        className="mt-4 h-2 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-valuenow={progress.percent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={`Checklist progress ${progress.percent}%`}
      >
        <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${progress.percent}%` }} />
      </div>
      <p className="mt-1 text-xs text-muted-foreground">{progress.percent}% complete</p>

      <ul className="mt-4 divide-y divide-border">
        {steps.map((step) => (
          <li key={step.id} className="flex flex-wrap items-center gap-3 py-3">
            {step.done
              ? <CheckCircle2 className="size-5 shrink-0 text-primary" aria-label="Done" />
              : <Circle className="size-5 shrink-0 text-muted-foreground" aria-label="Not done" />}
            <div className="min-w-0 flex-1">
              <p className={`text-sm font-medium ${step.done ? 'text-muted-foreground line-through' : ''}`}>{step.label}</p>
              <p className="text-xs text-muted-foreground">{step.detail}</p>
            </div>
            {!step.automatic && (
              <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={step.done}
                  onChange={() => toggleManual(step.id)}
                  aria-label={`Mark “${step.label}” as done`}
                />
                Done
              </label>
            )}
            <Button type="button" variant="outline" size="sm" onClick={() => onNavigate(step.view)}>
              Open <ChevronRight className="size-3.5" />
            </Button>
          </li>
        ))}
      </ul>
    </section>
  )
}
