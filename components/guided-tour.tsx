'use client'

import { useEffect, useState } from 'react'
import { ArrowLeft, ArrowRight, CircleHelp, X } from 'lucide-react'
import { Button } from '@/components/ui/button'

type TourStep = { title: string; description: string; action: string }
const steps: TourStep[] = [
  { title: 'Start with Overview', description: 'See your pipeline health, open work, overdue tasks, and the fastest next action.', action: 'Overview' },
  { title: 'Find prospects', description: 'Search by business type and location, then save the companies that fit your offer.', action: 'Prospects' },
  { title: 'Create outreach', description: 'Open Outreach to create AI-assisted email drafts for saved prospects.', action: 'Outreach' },
  { title: 'Turn ideas into tasks', description: 'Use Briefings and Tasks to assign calls, emails, research, enrichment, and follow-ups.', action: 'Tasks' },
  { title: 'Measure progress', description: 'Use Team and Reports to understand workload, completion, activity, and pipeline gaps.', action: 'Reports' },
]

export function GuidedTour({ onNavigate, onHelp }: { onNavigate: (view: TourStep['action']) => void; onHelp?: boolean }) {
  const [open, setOpen] = useState(false)
  const [step, setStep] = useState(0)
  useEffect(() => { if (window.localStorage.getItem('prospect-os-tour-complete') !== 'true') setOpen(true) }, [])
  function close(completed = false) { setOpen(false); if (completed) window.localStorage.setItem('prospect-os-tour-complete', 'true') }
  function goTo(view: TourStep['action']) { close(); onNavigate(view) }
  if (!open) return <Button variant="outline" size="sm" onClick={() => { setStep(0); setOpen(true) }}><CircleHelp className="mr-2 size-4" />How it works</Button>
  const current = steps[step]
  return <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-foreground/30 p-4" role="dialog" aria-modal="true" aria-labelledby="guided-tour-title"><div className="my-auto max-h-[calc(100vh-2rem)] w-full max-w-lg overflow-y-auto rounded-3xl border border-border bg-card p-6 shadow-2xl"><div className="flex items-start justify-between gap-4"><div><p className="font-mono text-xs uppercase tracking-[0.2em] text-primary">Quick start · {step + 1}/{steps.length}</p><h2 id="guided-tour-title" className="mt-2 text-2xl font-semibold text-balance">{current.title}</h2></div><button type="button" onClick={() => close()} aria-label="Close tour" className="rounded-lg p-2 text-muted-foreground hover:bg-muted"><X className="size-4" /></button></div><p className="mt-4 text-sm leading-6 text-muted-foreground">{current.description}</p><button type="button" onClick={() => goTo(current.action)} className="mt-5 w-full rounded-2xl border border-primary/20 bg-primary/5 p-4 text-left text-sm font-medium text-primary hover:bg-primary/10">Go to {current.action}</button><div className="mt-6 flex items-center justify-between gap-3"><Button variant="ghost" onClick={() => step > 0 ? setStep(step - 1) : close()}><ArrowLeft className="mr-2 size-4" />{step > 0 ? 'Back' : 'Skip'}</Button><div className="flex gap-1.5" aria-label={`Step ${step + 1} of ${steps.length}`}>{steps.map((item, index) => <span key={item.title} className={`size-2 rounded-full ${index === step ? 'bg-primary' : 'bg-muted-foreground/30'}`} />)}</div>{step < steps.length - 1 ? <Button onClick={() => setStep(step + 1)}>Next<ArrowRight className="ml-2 size-4" /></Button> : <Button onClick={() => close(true)}>Finish</Button>}</div></div></div>
}
