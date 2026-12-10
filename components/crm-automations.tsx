'use client'

import { type FormEvent, useCallback, useEffect, useState } from 'react'
import { Loader2, Play, Plus, Trash2, Workflow } from 'lucide-react'
import { Button } from '@/components/ui/button'

type Rule = {
  id: string
  name: string
  trigger_event: string
  action_type: string
  config: { taskTitle?: string; dueInDays?: number }
  enabled: boolean
  created_at: string
}

export function CrmAutomations({ workspaceId }: { workspaceId: string | null }) {
  const [rules, setRules] = useState<Rule[]>([])
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [form, setForm] = useState({ name: '', taskTitle: 'Review new support request', dueInDays: 1 })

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
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Automations could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [workspaceId])

  useEffect(() => { void loadRules() }, [loadRules])

  async function saveRule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!workspaceId) return
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const response = await fetch('/api/crm/automations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId, ...form }),
      })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'Automation could not be created.')
      setForm({ name: '', taskTitle: 'Review new support request', dueInDays: 1 })
      setNotice('Automation created. It runs when a new support ticket is opened.')
      setRules((current) => [body.rule, ...current])
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Automation could not be created.')
    } finally {
      setSaving(false)
    }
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
      setNotice(action === 'delete' ? 'Automation deleted.' : `Automation ${body.rule.enabled ? 'enabled' : 'paused'}.`)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Automation could not be updated.')
    } finally {
      setBusyId('')
    }
  }

  return <div className="space-y-6">
    <header className="rounded-3xl bg-gradient-to-r from-violet-700 via-indigo-600 to-blue-600 p-6 text-white shadow-lg shadow-indigo-900/10 sm:p-8">
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-indigo-100">CRM operations</p>
      <h2 className="mt-2 text-3xl font-semibold tracking-tight">Automations</h2>
      <p className="mt-2 max-w-2xl text-sm text-indigo-100">Create controlled follow-up rules that turn new support tickets into assigned team tasks—without sending messages automatically.</p>
    </header>
    {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">{error}</p>}
    {notice && <p role="status" className="rounded-lg border border-primary/30 bg-primary/5 px-4 py-3 text-sm text-primary">{notice}</p>}

    <form onSubmit={saveRule} className="grid gap-3 rounded-2xl border border-border bg-card p-5 md:grid-cols-2">
      <div className="md:col-span-2"><h3 className="font-semibold">New follow-up rule</h3><p className="mt-1 text-sm text-muted-foreground">Trigger: support ticket created. Action: create a task assigned to the ticket creator.</p></div>
      <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">Rule name
        <input required maxLength={100} className="h-10 rounded-lg border border-input bg-background px-3 text-sm text-foreground" placeholder="e.g. Respond to support tickets" value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} />
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">Task title
        <input required maxLength={160} className="h-10 rounded-lg border border-input bg-background px-3 text-sm text-foreground" value={form.taskTitle} onChange={(event) => setForm((current) => ({ ...current, taskTitle: event.target.value }))} />
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground md:max-w-xs">Task due in days
        <input type="number" min={0} max={30} className="h-10 rounded-lg border border-input bg-background px-3 text-sm text-foreground" value={form.dueInDays} onChange={(event) => setForm((current) => ({ ...current, dueInDays: Number(event.target.value) }))} />
      </label>
      <div className="flex items-end"><Button type="submit" disabled={saving || rules.length >= 20}>{saving ? <Loader2 className="animate-spin" data-icon="inline-start" /> : <Plus data-icon="inline-start" />}{saving ? 'Saving…' : 'Create automation'}</Button></div>
    </form>

    <section className="overflow-hidden rounded-2xl border border-border bg-card">
      <div className="flex items-center justify-between border-b border-border px-5 py-4"><div><h3 className="font-semibold">Workspace rules</h3><p className="mt-1 text-xs text-muted-foreground">{rules.filter((rule) => rule.enabled).length} enabled · {rules.length}/20 total</p></div><Button size="sm" variant="outline" disabled={loading} onClick={() => void loadRules()}><Workflow className="size-4" />Refresh</Button></div>
      {loading ? <p className="px-5 py-10 text-center text-sm text-muted-foreground">Loading automations…</p>
        : rules.length === 0 ? <div className="px-5 py-12 text-center"><Workflow className="mx-auto size-8 text-muted-foreground/60" /><p className="mt-3 font-medium">No rules yet</p><p className="mt-1 text-sm text-muted-foreground">Create a rule to make sure new support tickets get a follow-up.</p></div>
          : <div className="divide-y divide-border">{rules.map((rule) => <article key={rule.id} className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
            <div className="flex min-w-0 items-start gap-3"><span className={`mt-0.5 grid size-9 shrink-0 place-items-center rounded-lg ${rule.enabled ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'}`}><Play className="size-4" /></span><div className="min-w-0"><p className="font-medium">{rule.name}</p><p className="mt-1 text-xs text-muted-foreground">When a ticket is created → create “{rule.config.taskTitle || 'Follow-up'}” task{rule.config.dueInDays === 0 ? ' today' : ` in ${rule.config.dueInDays ?? 1} day(s)`}</p><p className="mt-1 text-[10px] uppercase tracking-wide text-muted-foreground">{rule.enabled ? 'Enabled' : 'Paused'} · Created {new Date(rule.created_at).toLocaleDateString()}</p></div></div>
            <div className="flex gap-2"><Button size="sm" variant="outline" disabled={busyId === rule.id} onClick={() => void updateRule(rule, 'toggle')}>{busyId === rule.id ? 'Saving…' : rule.enabled ? 'Pause' : 'Enable'}</Button><Button size="sm" variant="ghost" disabled={busyId === rule.id} aria-label={`Delete ${rule.name}`} onClick={() => void updateRule(rule, 'delete')}><Trash2 className="size-4 text-destructive" /></Button></div>
          </article>)}</div>}
    </section>
  </div>
}
