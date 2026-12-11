'use client'

import { useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Mail, Pause, Play, Plus, Send, Trash2 } from 'lucide-react'

type SequenceStep = { id: string; step_order: number; step_type: 'email' | 'task' | 'call'; delay_days: number; subject: string | null; body: string | null; task_text: string | null; template_id: string | null; variant_b_subject: string | null; variant_b_body: string | null }
type Enrollment = { id: string; lead_id: string; status: string; current_step: number; next_send_at: string | null; company: string | null }
type SequenceEvent = { eventType: string; step: number | null; channel: string | null; reason: string | null; failure: boolean; createdAt: string }
type SequenceDetail = { id: string; name: string; description: string | null; status: string; steps: SequenceStep[]; enrollments: Enrollment[]; recentEvents: SequenceEvent[]; stats: { total: number; active: number; completed: number; paused: number; replied: number; unsubscribed: number; sends: number; opens: number; clicks: number; replies: number } }
type SequenceSummary = { id: string; name: string; description: string | null; status: string; createdAt: string; updatedAt: string; stepCount: number; enrollmentCount: number }
type Template = { id: string; name: string; subject: string; body: string }
type ListSummary = { id: string; name: string }

const STEP_LABELS: Record<SequenceStep['step_type'], string> = { email: 'Email', task: 'Task', call: 'Call' }

export function SequencesWorkspace({ workspaceId }: { workspaceId: string | null }) {
  const [sequences, setSequences] = useState<SequenceSummary[]>([])
  const [templates, setTemplates] = useState<Template[]>([])
  const [lists, setLists] = useState<ListSummary[]>([])
  const [selected, setSelected] = useState<SequenceDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [showCreate, setShowCreate] = useState(false)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [showTemplate, setShowTemplate] = useState(false)
  const [templateName, setTemplateName] = useState('')
  const [templateSubject, setTemplateSubject] = useState('')
  const [templateBody, setTemplateBody] = useState('')
  const [stepType, setStepType] = useState<'email' | 'task' | 'call'>('email')
  const [stepDelay, setStepDelay] = useState(0)
  const [stepSubject, setStepSubject] = useState('')
  const [stepBody, setStepBody] = useState('')
  const [stepTask, setStepTask] = useState('')
  const [stepTemplate, setStepTemplate] = useState('')
  const [enrollList, setEnrollList] = useState('')

  const load = useCallback(async () => {
    if (!workspaceId) { setLoading(false); return }
    setLoading(true)
    setError('')
    try {
      const [seqRes, tplRes, listRes] = await Promise.all([
        fetch(`/api/sequences?workspaceId=${encodeURIComponent(workspaceId)}`, { cache: 'no-store' }),
        fetch(`/api/templates?workspaceId=${encodeURIComponent(workspaceId)}`, { cache: 'no-store' }),
        fetch(`/api/lists?workspaceId=${encodeURIComponent(workspaceId)}`, { cache: 'no-store' }),
      ])
      const seqBody = await seqRes.json()
      const tplBody = await tplRes.json()
      const listBody = await listRes.json()
      if (!seqRes.ok) throw new Error(seqBody.error ?? 'Sequences could not be loaded.')
      setSequences(seqBody.sequences ?? [])
      if (tplRes.ok) setTemplates(tplBody.templates ?? [])
      else setError(tplBody.error ?? 'Templates could not be loaded.')
      if (listRes.ok) setLists(listBody.lists ?? [])
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Sequences could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [workspaceId])

  useEffect(() => { void load() }, [load])

  async function openSequence(id: string, noticeAfter?: string) {
    if (!workspaceId) return
    setBusy(true); setError(''); if (!noticeAfter) setNotice('')
    try {
      const response = await fetch(`/api/sequences/${encodeURIComponent(id)}?workspaceId=${encodeURIComponent(workspaceId)}`, { cache: 'no-store' })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'Sequence could not be opened.')
      // The detail endpoint returns { sequence, steps, enrollments, summary }.
      // Aggregate the per-step summary into the stats shown on this page.
      const enrollments = (body.enrollments ?? []) as Enrollment[]
      const summary = (body.summary ?? {}) as Record<string, { sent?: number; opened?: number; clicked?: number; replied?: number }>
      const stats = { total: enrollments.length, active: 0, completed: 0, paused: 0, replied: 0, unsubscribed: 0, sends: 0, opens: 0, clicks: 0, replies: 0 }
      for (const enrollment of enrollments) {
        if (enrollment.status === 'active') stats.active++
        else if (enrollment.status === 'completed') stats.completed++
        else if (enrollment.status === 'paused') stats.paused++
        else if (enrollment.status === 'replied') stats.replied++
        else if (enrollment.status === 'unsubscribed') stats.unsubscribed++
      }
      for (const stepSummary of Object.values(summary)) {
        stats.sends += stepSummary.sent ?? 0
        stats.opens += stepSummary.opened ?? 0
        stats.clicks += stepSummary.clicked ?? 0
        stats.replies += stepSummary.replied ?? 0
      }
      setSelected({ ...(body.sequence as Omit<SequenceDetail, 'steps' | 'enrollments' | 'recentEvents' | 'stats'>), steps: (body.steps ?? []) as SequenceStep[], enrollments, recentEvents: (body.recentEvents ?? []) as SequenceEvent[], stats })
      // Set the notice AFTER the refresh: openSequence used to clear the
      // run-result banner sendNow had just set (11 Dec 2026 live test).
      if (noticeAfter) setNotice(noticeAfter)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Sequence could not be opened.')
    } finally {
      setBusy(false)
    }
  }

  async function createSequence() {
    if (!workspaceId) return
    setBusy(true); setError(''); setNotice('')
    try {
      const response = await fetch('/api/sequences', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: name.trim(), description: description.trim() || null, workspaceId }) })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'Sequence could not be created.')
      setName(''); setDescription(''); setShowCreate(false)
      setNotice(`Sequence "${body.sequence.name}" created. Add steps before enrolling anyone.`)
      await load()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Sequence could not be created.')
    } finally {
      setBusy(false)
    }
  }

  async function createTemplate() {
    if (!workspaceId) return
    setBusy(true); setError(''); setNotice('')
    try {
      const response = await fetch('/api/templates', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: templateName.trim(), subject: templateSubject.trim(), body: templateBody.trim(), workspaceId }) })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'Template could not be created.')
      setTemplateName(''); setTemplateSubject(''); setTemplateBody(''); setShowTemplate(false)
      setNotice(`Template "${body.template.name}" saved.`)
      await load()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Template could not be created.')
    } finally {
      setBusy(false)
    }
  }

  async function updateStatus(status: 'active' | 'paused' | 'draft') {
    if (!selected || !workspaceId) return
    setBusy(true); setError(''); setNotice('')
    try {
      const response = await fetch(`/api/sequences/${encodeURIComponent(selected.id)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status, workspaceId }) })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'Sequence could not be updated.')
      await openSequence(selected.id, status === 'active' ? 'Sequence activated. Press "Send due steps now" to run due steps (weekdays 08:00–17:00 EAT).' : `Sequence ${status}.`)
      await load()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Sequence could not be updated.')
    } finally {
      setBusy(false)
    }
  }

  async function deleteSequence() {
    if (!selected || !workspaceId || !window.confirm(`Delete "${selected.name}"? Its steps and enrollments go with it. Prospects are not deleted.`)) return
    setBusy(true); setError('')
    try {
      const response = await fetch(`/api/sequences/${encodeURIComponent(selected.id)}?workspaceId=${encodeURIComponent(workspaceId)}`, { method: 'DELETE' })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'Sequence could not be deleted.')
      setSelected(null); setNotice('Sequence deleted.')
      await load()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Sequence could not be deleted.')
    } finally {
      setBusy(false)
    }
  }

  async function addStep() {
    if (!selected || !workspaceId) return
    setBusy(true); setError(''); setNotice('')
    try {
      const response = await fetch(`/api/sequences/${encodeURIComponent(selected.id)}/steps`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stepType, delayDays: stepDelay, subject: stepSubject.trim() || null, body: stepBody.trim() || null, taskText: stepTask.trim() || null, templateId: stepTemplate || null, workspaceId }) })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'Step could not be added.')
      setStepSubject(''); setStepBody(''); setStepTask(''); setStepTemplate('')
      await openSequence(selected.id, 'Step added.')
      await load()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Step could not be added.')
    } finally {
      setBusy(false)
    }
  }

  async function enrollFromList() {
    if (!selected || !workspaceId || !enrollList) return
    setBusy(true); setError(''); setNotice('')
    try {
      const response = await fetch(`/api/sequences/${encodeURIComponent(selected.id)}/enroll`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ listId: enrollList, workspaceId }) })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'Prospects could not be enrolled.')
      await openSequence(selected.id, `${body.enrolled} prospect(s) enrolled${body.alreadyEnrolled ? `, ${body.alreadyEnrolled} already enrolled` : ''}.${body.note ? ` ${body.note}` : ''}`)
      await load()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Prospects could not be enrolled.')
    } finally {
      setBusy(false)
    }
  }

  async function toggleEnrollment(enrollment: Enrollment) {
    if (!selected || !workspaceId) return
    const nextStatus = enrollment.status === 'paused' ? 'active' : 'paused'
    setBusy(true); setError('')
    try {
      const response = await fetch(`/api/sequences/${encodeURIComponent(selected.id)}/enrollments/${encodeURIComponent(enrollment.id)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: nextStatus, workspaceId }) })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'Enrollment could not be updated.')
      await openSequence(selected.id, `${enrollment.company ?? 'Prospect'} ${nextStatus === 'paused' ? 'paused — no further steps will send' : 'resumed'}.`)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Enrollment could not be updated.')
    } finally {
      setBusy(false)
    }
  }

  async function sendNow() {
    if (!selected || !workspaceId) return
    setBusy(true); setError(''); setNotice('')
    try {
      const response = await fetch(`/api/sequences/${encodeURIComponent(selected.id)}/send`, { method: 'POST' })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'Sequence could not be sent.')
      const runNotice = `Send run finished: ${body.processed ?? 0} due, ${body.sent ?? 0} sent, ${body.skipped ?? 0} skipped${body.failed ? `, ${body.failed} failed (not advanced — they will retry next run; check workspace SMTP settings)` : ''}.${body.capReached ? ' Daily cap of 50 reached — the rest wait for tomorrow.' : ''}${body.outsideSendingHours ? ' Outside sending hours (weekdays 08:00–17:00 EAT) — nothing sent.' : ''} Skip and failure reasons are listed under Recent activity.`
      await openSequence(selected.id, runNotice)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Sequence could not be sent.')
    } finally {
      setBusy(false)
    }
  }

  if (!workspaceId) return <p className="text-sm text-muted-foreground">Loading your workspace…</p>
  if (loading) return <p className="text-sm text-muted-foreground">Loading sequences…</p>

  return (
    <div className="space-y-5">
      <div>
        <p className="font-mono text-xs uppercase tracking-[0.2em] text-primary">Engagement</p>
        <h2 className="mt-2 text-2xl font-semibold tracking-tight">Sequences</h2>
        <p className="mt-1 text-sm text-muted-foreground">Follow-up steps you run yourself with “Send due steps now”. Emails send on weekdays, 08:00–17:00 EAT, at most 50 sequence emails a day. A prospect with no email still gets the task and call steps. Reply detection is not built yet — pause an enrollment by hand when a prospect replies.</p>
      </div>
      {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">{error}</p>}
      {notice && <p role="status" className="rounded-lg border border-primary/30 bg-primary/5 px-4 py-3 text-sm text-primary">{notice}</p>}

      {!selected && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={() => setShowCreate((value) => !value)}><Plus data-icon="inline-start" /> New sequence</Button>
            <Button variant="outline" onClick={() => setShowTemplate((value) => !value)}><Mail data-icon="inline-start" /> New template</Button>
          </div>
          {showCreate && (
            <div className="grid gap-3 rounded-2xl border border-border bg-card p-4">
              <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">Name<input className="h-10 rounded-lg border border-border bg-background px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring" value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Nairobi schools — first touch" /></label>
              <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">Description<textarea className="min-h-16 rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring" value={description} onChange={(event) => setDescription(event.target.value)} placeholder="What this sequence is for" /></label>
              <div><Button onClick={() => void createSequence()} disabled={busy || !name.trim()}>Create sequence</Button></div>
            </div>
          )}
          {showTemplate && (
            <div className="grid gap-3 rounded-2xl border border-border bg-card p-4">
              <p className="text-sm font-medium">New email template</p>
              <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">Name<input className="h-10 rounded-lg border border-border bg-background px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring" value={templateName} onChange={(event) => setTemplateName(event.target.value)} placeholder="e.g. First touch — schools" /></label>
              <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">Subject<input className="h-10 rounded-lg border border-border bg-background px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring" value={templateSubject} onChange={(event) => setTemplateSubject(event.target.value)} placeholder="Use {{business_name}} and {{contact_name}} where needed" /></label>
              <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">Body<textarea className="min-h-24 rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring" value={templateBody} onChange={(event) => setTemplateBody(event.target.value)} placeholder="Hi {{contact_name}}, …" /></label>
              <div><Button onClick={() => void createTemplate()} disabled={busy || !templateName.trim()}>Save template</Button></div>
            </div>
          )}
          {sequences.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-border p-6 text-sm text-muted-foreground">No sequences yet. Create one, add steps, then enrol a list of prospects.</p>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {sequences.map((sequence) => (
                <button key={sequence.id} onClick={() => void openSequence(sequence.id)} className="rounded-2xl border border-border bg-card p-5 text-left hover:border-primary/40">
                  <div className="flex items-start justify-between gap-3"><h3 className="font-semibold">{sequence.name}</h3><span className="rounded-full bg-muted px-2 py-1 text-xs font-medium">{sequence.status}</span></div>
                  {sequence.description && <p className="mt-1 text-sm text-muted-foreground">{sequence.description}</p>}
                  <p className="mt-3 text-xs text-muted-foreground">{sequence.stepCount} step(s) · {sequence.enrollmentCount} enrolled</p>
                </button>
              ))}
            </div>
          )}
          {(
            <div className="rounded-2xl border border-border bg-card p-5">
              <h3 className="font-semibold">Templates</h3>
              {templates.length === 0 && <p className="mt-2 text-sm text-muted-foreground">No templates yet. Use “New template” above to create one — it will appear here and in the step editor.</p>}
              <ul className="mt-3 space-y-2 text-sm">
                {templates.map((template) => <li key={template.id} className="flex items-center justify-between gap-3 border-t border-border pt-2 first:border-t-0 first:pt-0"><span><span className="font-medium">{template.name}</span>{template.subject && <span className="text-muted-foreground"> — {template.subject}</span>}</span></li>)}
              </ul>
              <p className="mt-3 text-xs text-muted-foreground">Templates are yours only for now — sharing them across the workspace is still an open decision.</p>
            </div>
          )}
        </>
      )}

      {selected && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" onClick={() => setSelected(null)}>← All sequences</Button>
            <span className="flex-1" />
            {selected.status !== 'active' && <Button onClick={() => void updateStatus('active')} disabled={busy || selected.steps.length === 0}><Play data-icon="inline-start" /> Activate</Button>}
            {selected.status === 'active' && <Button variant="outline" onClick={() => void updateStatus('paused')} disabled={busy}><Pause data-icon="inline-start" /> Pause</Button>}
            <Button variant="outline" onClick={() => void sendNow()} disabled={busy || selected.status !== 'active'}><Send data-icon="inline-start" /> Send due steps now</Button>
            <Button variant="outline" onClick={() => void deleteSequence()} disabled={busy}><Trash2 data-icon="inline-start" /> Delete</Button>
          </div>
          <div>
            <h3 className="text-xl font-semibold">{selected.name}</h3>
            {selected.description && <p className="mt-1 text-sm text-muted-foreground">{selected.description}</p>}
            <p className="mt-2 text-sm text-muted-foreground">Status: <span className="font-medium text-foreground">{selected.status}</span> · {selected.stats.total} enrolled · {selected.stats.active} active · {selected.stats.paused} paused · {selected.stats.replied} replied · {selected.stats.sends} sent · {selected.stats.opens} opened · {selected.stats.clicks} clicked</p>
          </div>
          <div className="rounded-2xl border border-border bg-card p-5">
            <h4 className="font-semibold">Steps</h4>
            {selected.steps.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">No steps yet — add the first one below.</p> : (
              <ol className="mt-3 space-y-3">
                {selected.steps.map((step) => (
                  <li key={step.id} className="rounded-xl border border-border p-4">
                    <p className="text-sm font-medium">Step {step.step_order} · {STEP_LABELS[step.step_type]} · {step.delay_days === 0 ? 'immediately' : `after ${step.delay_days} day(s)`}</p>
                    {step.subject && <p className="mt-1 text-sm">Subject: {step.subject}</p>}
                    {step.body && <p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">{step.body}</p>}
                    {step.task_text && <p className="mt-1 text-sm text-muted-foreground">Task: {step.task_text}</p>}
                    {step.template_id && <p className="mt-1 text-xs text-muted-foreground">Uses a saved template</p>}
                  </li>
                ))}
              </ol>
            )}
            <div className="mt-4 grid gap-3 border-t border-border pt-4">
              <p className="text-sm font-medium">Add a step</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">Type<select className="h-10 rounded-lg border border-border bg-background px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring" value={stepType} onChange={(event) => setStepType(event.target.value as typeof stepType)}><option value="email">Email</option><option value="task">Task</option><option value="call">Call</option></select></label>
                <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">Wait (days)<input type="number" min={0} max={365} className="h-10 rounded-lg border border-border bg-background px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring" value={stepDelay} onChange={(event) => setStepDelay(Math.max(0, Number(event.target.value) || 0))} /></label>
              </div>
              {stepType === 'email' && (
                <>
                  <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">Template (optional)<select className="h-10 rounded-lg border border-border bg-background px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring" value={stepTemplate} onChange={(event) => setStepTemplate(event.target.value)}><option value="">Write the email here instead</option>{templates.map((template) => <option key={template.id} value={template.id}>{template.name}</option>)}</select></label>
                  {!stepTemplate && (
                    <>
                      <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">Subject<input className="h-10 rounded-lg border border-border bg-background px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring" value={stepSubject} onChange={(event) => setStepSubject(event.target.value)} placeholder="Use {{business_name}} and {{contact_name}}" /></label>
                      <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">Body<textarea className="min-h-24 rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring" value={stepBody} onChange={(event) => setStepBody(event.target.value)} placeholder="Hi {{contact_name}}, …" /></label>
                    </>
                  )}
                  <p className="text-xs text-muted-foreground">A/B testing splits enrollments 50/50 automatically when a variant B subject and body are set on the step (via the API for now).</p>
                </>
              )}
              {stepType !== 'email' && (
                <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">{stepType === 'task' ? 'Task' : 'Call notes'}<textarea className="min-h-20 rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring" value={stepTask} onChange={(event) => setStepTask(event.target.value)} placeholder={stepType === 'task' ? 'e.g. Call to confirm the demo time' : 'e.g. Call to follow up on the email'} /></label>
              )}
              <div><Button onClick={() => void addStep()} disabled={busy}>Add step</Button></div>
            </div>
          </div>
          <div className="rounded-2xl border border-border bg-card p-5">
            <h4 className="font-semibold">Enrol prospects</h4>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <select className="h-10 min-w-56 rounded-lg border border-border bg-background px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring" value={enrollList} onChange={(event) => setEnrollList(event.target.value)}>
                <option value="">Choose a list…</option>
                {lists.map((list) => <option key={list.id} value={list.id}>{list.name}</option>)}
              </select>
              <Button onClick={() => void enrollFromList()} disabled={busy || !enrollList}>Enrol list</Button>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">Enrolling the same prospect twice is blocked. Prospects without an email still enrol — their email steps are skipped and their task/call steps still run.</p>
          </div>
          <div className="rounded-2xl border border-border bg-card p-5">
            <h4 className="font-semibold">Recent activity</h4>
            {selected.recentEvents.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">Nothing yet — run due steps to see sends, skips and failures here with their reasons.</p> : (
              <ul className="mt-3 space-y-2 text-sm">
                {selected.recentEvents.map((event, index) => (
                  <li key={`${event.createdAt}-${index}`} className="flex flex-wrap items-baseline justify-between gap-3 border-t border-border pt-2 first:border-t-0 first:pt-0">
                    <span><span className="font-medium">{event.eventType.replaceAll('_', ' ')}</span>{event.step ? <span className="text-muted-foreground"> · step {event.step}</span> : null}{event.channel ? <span className="text-muted-foreground"> · {event.channel}</span> : null}{event.reason ? <span className={event.failure ? 'text-destructive' : 'text-muted-foreground'}> — {event.reason}{event.failure ? ' (failed, will retry next run)' : ''}</span> : null}</span>
                    <span className="text-xs text-muted-foreground">{new Date(event.createdAt).toLocaleString()}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="rounded-2xl border border-border bg-card p-5">
            <h4 className="font-semibold">Enrollments ({selected.enrollments.length})</h4>
            {selected.enrollments.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">Nobody enrolled yet.</p> : (
              <ul className="mt-3 space-y-2">
                {selected.enrollments.map((enrollment) => (
                  <li key={enrollment.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-2 text-sm first:border-t-0 first:pt-0">
                    <span><span className="font-medium">{enrollment.company ?? enrollment.lead_id}</span> <span className="text-muted-foreground">· step {enrollment.current_step} · {enrollment.status}{enrollment.next_send_at ? ` · next ${new Date(enrollment.next_send_at).toLocaleDateString()}` : ''}</span></span>
                    {(enrollment.status === 'active' || enrollment.status === 'paused') && <Button size="sm" variant="outline" onClick={() => void toggleEnrollment(enrollment)} disabled={busy}>{enrollment.status === 'paused' ? 'Resume' : 'Pause'}</Button>}
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-3 text-xs text-muted-foreground">Pause an enrollment by hand when a prospect replies — automatic reply detection is not built yet.</p>
          </div>
        </div>
      )}
    </div>
  )
}
