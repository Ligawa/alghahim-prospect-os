'use client'

import { type FormEvent, useCallback, useEffect, useState } from 'react'
import { History, Loader2, Play, Plus, Trash2, Workflow } from 'lucide-react'
import { Button } from '@/components/ui/button'

type Action = { type: string; taskTitle?: string; dueInDays?: number; message?: string; sequenceId?: string; stage?: string; assigneeId?: string }
type Condition = { field: string; operator: string; value?: string }
type Rule = {
  id: string
  name: string
  trigger_event: string
  action_type: string
  config: { taskTitle?: string; dueInDays?: number }
  actions?: Action[]
  conditions?: Condition[]
  enabled: boolean
  created_at: string
}
type Run = { id: string; trigger_event: string; action_type: string; status: string; detail: { message?: string }; error: string | null; created_at: string }
type SequenceOption = { id: string; name: string; status: string }
type MemberOption = { user_id: string; display_name?: string; email?: string }

const TRIGGERS: { value: string; label: string; first: boolean }[] = [
  { value: 'prospect_stage_changed', label: 'Prospect stage changed', first: true },
  { value: 'sequence_replied', label: 'Sequence reply received', first: true },
  { value: 'form_submitted', label: 'Form submitted', first: true },
  { value: 'ticket_created', label: 'Support ticket created', first: true },
  { value: 'sequence_completed', label: 'Sequence completed', first: false },
  { value: 'task_completed', label: 'Task completed', first: false },
  { value: 'deal_won', label: 'Deal won', first: false },
  { value: 'deal_lost', label: 'Deal lost', first: false },
  { value: 'chat_started', label: 'Website chat started', first: false },
  { value: 'chat_missed', label: 'Website chat missed', first: false },
]
const ACTIONS: { value: string; label: string }[] = [
  { value: 'create_task', label: 'Create a task' },
  { value: 'send_internal_notification', label: 'Notify the owner (internal task)' },
  { value: 'enrol_in_sequence', label: 'Enrol in a sequence (sends nothing by itself)' },
  { value: 'pause_enrolment', label: 'Pause the sequence enrolment' },
  { value: 'update_stage', label: 'Move to a pipeline stage' },
  { value: 'assign_owner', label: 'Assign an owner' },
  { value: 'create_deal', label: 'Create / update the deal' },
]
const CONDITION_FIELDS = [
  { value: 'stage', label: 'Stage is' },
  { value: 'score', label: 'Lead score' },
  { value: 'has_email', label: 'Has email' },
  { value: 'has_phone', label: 'Has phone' },
  { value: 'has_website', label: 'Has website' },
  { value: 'has_named_contact', label: 'Has named contact' },
  { value: 'deal_value', label: 'Deal value' },
  { value: 'company', label: 'Company contains' },
  { value: 'industry', label: 'Industry contains' },
  { value: 'location', label: 'Location contains' },
]
const STAGES = ['new', 'contacted', 'qualified', 'proposal', 'negotiation', 'won', 'lost']
const inputClass = 'h-10 rounded-lg border border-input bg-background px-3 text-sm text-foreground'

function triggerLabel(value: string) { return TRIGGERS.find((trigger) => trigger.value === value)?.label ?? value.replaceAll('_', ' ') }
function actionLabel(value: string) { return ACTIONS.find((action) => action.value === value)?.label ?? value.replaceAll('_', ' ') }

const STARTERS: { name: string; triggerEvent: string; conditions: Condition[]; actions: Action[]; note: string }[] = [
  {
    name: 'Stage changed to Contacted → follow-up task',
    triggerEvent: 'prospect_stage_changed',
    conditions: [{ field: 'stage', operator: 'eq', value: 'contacted' }],
    actions: [{ type: 'create_task', taskTitle: 'Follow up in 3 days', dueInDays: 3 }],
    note: 'When a prospect moves to Contacted, create a follow-up task.',
  },
  {
    name: 'Sequence reply → pause enrolment and notify owner',
    triggerEvent: 'sequence_replied',
    conditions: [],
    actions: [
      { type: 'pause_enrolment' },
      { type: 'send_internal_notification', message: 'A prospect replied to a sequence — enrolment paused, reply needs a human.' },
    ],
    note: 'When a sequence reply arrives, pause the enrolment and notify the owner.',
  },
  {
    name: 'Form submitted → task and enrol in sequence',
    triggerEvent: 'form_submitted',
    conditions: [],
    actions: [
      { type: 'create_task', taskTitle: 'Respond to the new form enquiry', dueInDays: 0 },
      { type: 'enrol_in_sequence', sequenceId: '' },
    ],
    note: 'When a form is submitted, create a task and enrol the prospect (choose the sequence in the builder).',
  },
]

export function CrmAutomations({ workspaceId }: { workspaceId: string | null }) {
  const [rules, setRules] = useState<Rule[]>([])
  const [phase3Ready, setPhase3Ready] = useState(true)
  const [sequences, setSequences] = useState<SequenceOption[]>([])
  const [members, setMembers] = useState<MemberOption[]>([])
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [runsFor, setRunsFor] = useState('')
  const [runs, setRuns] = useState<Run[]>([])
  const [runsError, setRunsError] = useState('')
  const [form, setForm] = useState<{ name: string; triggerEvent: string; enabled: boolean; conditions: Condition[]; actions: Action[] }>({
    name: '',
    triggerEvent: 'prospect_stage_changed',
    enabled: true,
    conditions: [],
    actions: [{ type: 'create_task', taskTitle: 'Follow up in 3 days', dueInDays: 3 }],
  })

  const loadRules = useCallback(async () => {
    if (!workspaceId) {
      setLoading(false)
      setError('Select a workspace to configure CRM automations.')
      return
    }
    setLoading(true)
    setError('')
    try {
      const response = await fetch(`/api/crm/automations?workspaceId=${encodeURIComponent(workspaceId)}`, { cache: 'no-store' })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'Automations could not be loaded.')
      setRules(body.rules ?? [])
      setPhase3Ready(body.phase3Ready !== false)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Automations could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [workspaceId])

  useEffect(() => { void loadRules() }, [loadRules])
  useEffect(() => {
    if (!workspaceId) return
    fetch(`/api/sequences?workspaceId=${encodeURIComponent(workspaceId)}`, { cache: 'no-store' })
      .then(async (response) => { const body = await response.json(); if (response.ok) setSequences(body.sequences ?? []) })
      .catch(() => undefined)
    fetch('/api/dashboard', { cache: 'no-store' })
      .then(async (response) => { const body = await response.json(); if (response.ok) setMembers(body.members ?? []) })
      .catch(() => undefined)
  }, [workspaceId])

  function setTrigger(triggerEvent: string) {
    const first = TRIGGERS.find((trigger) => trigger.value === triggerEvent)?.first ?? false
    setForm((current) => ({ ...current, triggerEvent, enabled: first }))
  }

  async function createRule(payload: { name: string; triggerEvent: string; conditions: Condition[]; actions: Action[]; enabled: boolean }) {
    if (!workspaceId) return
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const response = await fetch('/api/crm/automations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId, ...payload }),
      })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'Automation could not be created.')
      setRules((current) => [body.rule, ...current])
      setNotice(`Rule created${body.rule.enabled ? ' and enabled' : ' (disabled — enable it when ready)'}. It runs only when its trigger fires; creating it sent nothing.`)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Automation could not be created.')
    } finally {
      setSaving(false)
    }
  }

  async function saveRule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    await createRule(form)
    setForm((current) => ({ ...current, name: '' }))
  }

  async function updateRule(rule: Rule, action: 'toggle' | 'delete') {
    if (!workspaceId) return
    setBusyId(rule.id)
    setError('')
    setNotice('')
    try {
      const response = await fetch('/api/crm/automations', {
        method: action === 'delete' ? 'DELETE' : 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId, ruleId: rule.id, enabled: !rule.enabled }),
      })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'Automation could not be updated.')
      setRules((current) => action === 'delete' ? current.filter((item) => item.id !== rule.id) : current.map((item) => item.id === rule.id ? body.rule : item))
      setNotice(action === 'delete' ? 'Automation deleted.' : `Automation ${body.rule.enabled ? 'enabled' : 'paused'}. A paused rule does nothing when its trigger fires.`)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Automation could not be updated.')
    } finally {
      setBusyId('')
    }
  }

  async function toggleRuns(rule: Rule) {
    if (!workspaceId) return
    if (runsFor === rule.id) { setRunsFor(''); return }
    setRunsFor(rule.id)
    setRuns([])
    setRunsError('')
    try {
      const response = await fetch(`/api/crm/automations?workspaceId=${encodeURIComponent(workspaceId)}&ruleId=${encodeURIComponent(rule.id)}`, { cache: 'no-store' })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'The run log could not be loaded.')
      setRuns(body.runs ?? [])
    } catch (reason) {
      setRunsError(reason instanceof Error ? reason.message : 'The run log could not be loaded.')
    }
  }

  function updateAction(index: number, patch: Partial<Action>) {
    setForm((current) => ({ ...current, actions: current.actions.map((action, i) => i === index ? { ...action, ...patch } : action) }))
  }
  function updateCondition(index: number, patch: Partial<Condition>) {
    setForm((current) => ({ ...current, conditions: current.conditions.map((condition, i) => i === index ? { ...condition, ...patch } : condition) }))
  }

  return <div className="space-y-6">
    <header className="rounded-3xl bg-gradient-to-r from-orange-800 via-orange-700 to-amber-700 p-6 text-white shadow-lg shadow-orange-900/10 sm:p-8">
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-orange-100">CRM operations</p>
      <h2 className="mt-2 text-3xl font-semibold tracking-tight">Workflows &amp; automations</h2>
      <p className="mt-2 max-w-2xl text-sm text-orange-100">Rules that react to facts — a stage change, a sequence reply, a form submission — by creating tasks, notifying the owner, or enrolling a prospect in a sequence. Rules never email a prospect directly; sequence sending stays manual.</p>
    </header>
    {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">{error}</p>}
    {notice && <p role="status" className="rounded-lg border border-primary/30 bg-primary/5 px-4 py-3 text-sm text-primary">{notice}</p>}
    {!phase3Ready && <p role="status" className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">Workflow rules need the Phase 3 migration applied before new triggers can be saved. Existing support-ticket rules keep working.</p>}

    <section className="rounded-2xl border border-border bg-card p-5">
      <h3 className="font-semibold">Starter rules</h3>
      <p className="mt-1 text-sm text-muted-foreground">The three approved first workflows. Creating one sends nothing — it runs when its trigger fires.</p>
      <div className="mt-4 grid gap-3 md:grid-cols-3">
        {STARTERS.map((starter) => <article key={starter.name} className="flex flex-col rounded-xl border border-border p-4">
          <p className="text-sm font-medium">{starter.name}</p>
          <p className="mt-1 flex-1 text-xs text-muted-foreground">{starter.note}</p>
          <Button size="sm" variant="outline" className="mt-3 self-start" disabled={saving || rules.length >= 20}
            onClick={() => {
              if (starter.triggerEvent === 'form_submitted') {
                setForm({ name: starter.name, triggerEvent: starter.triggerEvent, enabled: true, conditions: starter.conditions, actions: starter.actions })
                setNotice('Starter loaded in the builder below — choose the sequence, then create the rule.')
              } else {
                void createRule({ name: starter.name, triggerEvent: starter.triggerEvent, conditions: starter.conditions, actions: starter.actions, enabled: true })
              }
            }}>
            {starter.triggerEvent === 'form_submitted' ? 'Load in builder' : 'Create enabled'}
          </Button>
        </article>)}
      </div>
    </section>

    <form onSubmit={saveRule} className="space-y-4 rounded-2xl border border-border bg-card p-5">
      <div><h3 className="font-semibold">Rule builder</h3><p className="mt-1 text-sm text-muted-foreground">Trigger → optional conditions → one or more actions, run in order. Every action is written to the run log before it runs.</p></div>
      <div className="grid gap-3 md:grid-cols-2">
        <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">Rule name
          <input required maxLength={100} className={inputClass} placeholder="e.g. Contacted → follow up" value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">When this happens (trigger)
          <select className={inputClass} value={form.triggerEvent} onChange={(event) => setTrigger(event.target.value)}>
            {TRIGGERS.map((trigger) => <option key={trigger.value} value={trigger.value}>{trigger.label}{trigger.first ? '' : ' (starts disabled)'}</option>)}
          </select>
        </label>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={form.enabled} onChange={(event) => setForm((current) => ({ ...current, enabled: event.target.checked }))} />
        Enabled — first triggers start enabled; other triggers start disabled until you turn them on.
      </label>

      <fieldset className="space-y-2">
        <legend className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Only if (conditions, all must hold)</legend>
        {form.conditions.map((condition, index) => <div key={index} className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">Field
            <select className={inputClass} value={condition.field} onChange={(event) => updateCondition(index, { field: event.target.value })}>
              {CONDITION_FIELDS.map((field) => <option key={field.value} value={field.value}>{field.label}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">Comparison
            <select className={inputClass} value={condition.operator} onChange={(event) => updateCondition(index, { operator: event.target.value })}>
              <option value="eq">is</option><option value="neq">is not</option>
              <option value="gt">above</option><option value="gte">at least</option>
              <option value="lt">below</option><option value="lte">at most</option>
              <option value="contains">contains</option>
              <option value="is_true">yes</option><option value="is_false">no</option>
            </select>
          </label>
          {!['is_true', 'is_false'].includes(condition.operator) && <label className="flex flex-col gap-1 text-xs text-muted-foreground">Value
            {condition.field === 'stage'
              ? <select className={inputClass} value={condition.value ?? 'contacted'} onChange={(event) => updateCondition(index, { value: event.target.value })}>{STAGES.map((stage) => <option key={stage} value={stage}>{stage}</option>)}</select>
              : <input className={inputClass} value={condition.value ?? ''} onChange={(event) => updateCondition(index, { value: event.target.value })} placeholder={condition.field === 'score' ? '50' : 'Value'} />}
          </label>}
          <Button type="button" size="sm" variant="ghost" aria-label="Remove condition" onClick={() => setForm((current) => ({ ...current, conditions: current.conditions.filter((_, i) => i !== index) }))}><Trash2 className="size-4 text-destructive" /></Button>
        </div>)}
        {form.conditions.length < 5 && <Button type="button" size="sm" variant="outline" onClick={() => setForm((current) => ({ ...current, conditions: [...current.conditions, { field: 'score', operator: 'gt', value: '50' }] }))}><Plus className="size-4" />Add condition</Button>}
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Then do this (actions, in order)</legend>
        {form.actions.map((action, index) => <div key={index} className="flex flex-wrap items-end gap-2 rounded-xl border border-border p-3">
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">Action {index + 1}
            <select className={inputClass} value={action.type} onChange={(event) => updateAction(index, { type: event.target.value, taskTitle: action.taskTitle ?? 'Follow up', dueInDays: action.dueInDays ?? 3, stage: action.stage ?? 'qualified' })}>
              {ACTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
          {action.type === 'create_task' && <>
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">Task title
              <input required maxLength={160} className={inputClass} value={action.taskTitle ?? ''} onChange={(event) => updateAction(index, { taskTitle: event.target.value })} />
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">Due in days
              <input type="number" min={0} max={30} className={inputClass} value={action.dueInDays ?? 3} onChange={(event) => updateAction(index, { dueInDays: Number(event.target.value) })} />
            </label>
          </>}
          {action.type === 'send_internal_notification' && <label className="flex flex-col gap-1 text-xs text-muted-foreground">Notification text
            <input maxLength={300} className={`${inputClass} min-w-64`} value={action.message ?? ''} onChange={(event) => updateAction(index, { message: event.target.value })} placeholder="What the owner should know" />
          </label>}
          {action.type === 'enrol_in_sequence' && <label className="flex flex-col gap-1 text-xs text-muted-foreground">Sequence
            <select required className={inputClass} value={action.sequenceId ?? ''} onChange={(event) => updateAction(index, { sequenceId: event.target.value })}>
              <option value="">Choose a sequence…</option>
              {sequences.map((sequence) => <option key={sequence.id} value={sequence.id}>{sequence.name} ({sequence.status})</option>)}
            </select>
          </label>}
          {(action.type === 'update_stage' || action.type === 'create_deal') && <label className="flex flex-col gap-1 text-xs text-muted-foreground">Stage
            <select className={inputClass} value={action.stage ?? 'qualified'} onChange={(event) => updateAction(index, { stage: event.target.value })}>
              {STAGES.map((stage) => <option key={stage} value={stage}>{stage}</option>)}
            </select>
          </label>}
          {action.type === 'assign_owner' && <label className="flex flex-col gap-1 text-xs text-muted-foreground">Assign to
            <select required className={inputClass} value={action.assigneeId ?? ''} onChange={(event) => updateAction(index, { assigneeId: event.target.value })}>
              <option value="">Choose a teammate…</option>
              {members.map((member) => <option key={member.user_id} value={member.user_id}>{member.display_name || member.email || member.user_id}</option>)}
            </select>
          </label>}
          {form.actions.length > 1 && <Button type="button" size="sm" variant="ghost" aria-label="Remove action" onClick={() => setForm((current) => ({ ...current, actions: current.actions.filter((_, i) => i !== index) }))}><Trash2 className="size-4 text-destructive" /></Button>}
        </div>)}
        {form.actions.length < 5 && <Button type="button" size="sm" variant="outline" onClick={() => setForm((current) => ({ ...current, actions: [...current.actions, { type: 'send_internal_notification', message: '' }] }))}><Plus className="size-4" />Add action</Button>}
      </fieldset>

      <Button type="submit" disabled={saving || rules.length >= 20}>{saving ? <Loader2 className="animate-spin" data-icon="inline-start" /> : <Plus data-icon="inline-start" />}{saving ? 'Saving…' : 'Create rule'}</Button>
    </form>

    <section className="overflow-hidden rounded-2xl border border-border bg-card">
      <div className="flex items-center justify-between border-b border-border px-5 py-4"><div><h3 className="font-semibold">Workspace rules</h3><p className="mt-1 text-xs text-muted-foreground">{rules.filter((rule) => rule.enabled).length} enabled · {rules.length}/20 total</p></div><Button size="sm" variant="outline" disabled={loading} onClick={() => void loadRules()}><Workflow className="size-4" />Refresh</Button></div>
      {loading ? <p className="px-5 py-10 text-center text-sm text-muted-foreground">Loading automations…</p>
        : rules.length === 0 ? <div className="px-5 py-12 text-center"><Workflow className="mx-auto size-8 text-muted-foreground/60" /><p className="mt-3 font-medium">No rules yet</p><p className="mt-1 text-sm text-muted-foreground">Create a starter rule above, or build your own.</p></div>
          : <div className="divide-y divide-border">{rules.map((rule) => <article key={rule.id} className="px-5 py-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex min-w-0 items-start gap-3"><span className={`mt-0.5 grid size-9 shrink-0 place-items-center rounded-lg ${rule.enabled ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'}`}><Play className="size-4" /></span><div className="min-w-0"><p className="font-medium">{rule.name}</p>
                <p className="mt-1 text-xs text-muted-foreground">When: {triggerLabel(rule.trigger_event)}{rule.conditions?.length ? ` · only if ${rule.conditions.map((condition) => `${condition.field.replaceAll('_', ' ')} ${condition.operator} ${condition.value ?? ''}`).join(' and ')}` : ''}</p>
                <p className="mt-1 text-xs text-muted-foreground">Then: {(rule.actions?.length ? rule.actions : [{ type: rule.action_type }]).map((action) => actionLabel(action.type)).join(' → ')}</p>
                <p className="mt-1 text-[10px] uppercase tracking-wide text-muted-foreground">{rule.enabled ? 'Enabled' : 'Paused'} · Created {new Date(rule.created_at).toLocaleDateString()}</p></div></div>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => void toggleRuns(rule)}><History className="size-4" />{runsFor === rule.id ? 'Hide runs' : 'Run log'}</Button>
                <Button size="sm" variant="outline" disabled={busyId === rule.id} onClick={() => void updateRule(rule, 'toggle')}>{busyId === rule.id ? 'Saving…' : rule.enabled ? 'Pause' : 'Enable'}</Button>
                <Button size="sm" variant="ghost" disabled={busyId === rule.id} aria-label={`Delete ${rule.name}`} onClick={() => void updateRule(rule, 'delete')}><Trash2 className="size-4 text-destructive" /></Button>
              </div>
            </div>
            {runsFor === rule.id && <div className="mt-3 rounded-xl bg-muted/50 p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Last 50 runs</p>
              {runsError ? <p className="mt-2 text-sm text-destructive">{runsError}</p>
                : runs.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">No runs yet. The rule has not fired (or its conditions were never met).</p>
                  : <ul className="mt-2 space-y-1 text-sm">{runs.map((run) => <li key={run.id} className="flex flex-wrap gap-x-3 gap-y-0.5">
                    <span className="text-muted-foreground">{new Date(run.created_at).toLocaleString()}</span>
                    <span className={run.status === 'failed' ? 'font-medium text-destructive' : run.status === 'skipped' ? 'text-muted-foreground' : 'font-medium text-primary'}>{run.status}</span>
                    <span>{actionLabel(run.action_type)}</span>
                    <span className="text-muted-foreground">{run.error ?? run.detail?.message ?? ''}</span>
                  </li>)}</ul>}
            </div>}
          </article>)}</div>}
    </section>
  </div>
}
