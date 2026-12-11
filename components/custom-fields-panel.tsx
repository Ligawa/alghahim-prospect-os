'use client'

import { useCallback, useEffect, useState } from 'react'
import { Loader2, Plus, SlidersHorizontal, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'

type Entity = 'prospect' | 'company' | 'deal'
type Definition = { id: string; entity: Entity; name: string; field_type: 'text' | 'number' | 'date' | 'select'; options: string[] }
type Value = { definition_id: string; entity_id: string; value: string | null }

const inputClass = 'h-10 rounded-lg border border-input bg-background px-3 text-sm text-foreground'
const ENTITY_LABELS: Record<Entity, string> = { prospect: 'Prospect', company: 'Company', deal: 'Deal' }

/**
 * Custom fields on a detail page (§3.6): definitions for the entity,
 * this record's values editable inline, add-field form with the
 * 20-per-entity limit surfaced by the API.
 */
export function CustomFieldsPanel({ workspaceId, entity, entityId }: { workspaceId: string | null; entity: Entity; entityId: string }) {
  const [definitions, setDefinitions] = useState<Definition[]>([])
  const [values, setValues] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [savingId, setSavingId] = useState('')
  const [showAdd, setShowAdd] = useState(false)
  const [draft, setDraft] = useState({ name: '', fieldType: 'text', options: '' })

  const load = useCallback(async () => {
    if (!workspaceId || !entityId) { setLoading(false); return }
    setLoading(true)
    try {
      const params = new URLSearchParams({ workspaceId, entity, entityId })
      const response = await fetch(`/api/crm/custom-fields?${params}`, { cache: 'no-store' })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'Custom fields could not be loaded.')
      setDefinitions(body.definitions ?? [])
      setValues(Object.fromEntries(((body.values ?? []) as Value[]).map((row) => [row.definition_id, row.value ?? ''])))
      setError('')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Custom fields could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [workspaceId, entity, entityId])

  useEffect(() => { void load() }, [load])

  async function saveValue(definition: Definition, value: string) {
    if (!workspaceId) return
    setSavingId(definition.id)
    setError('')
    setNotice('')
    try {
      const response = await fetch('/api/crm/custom-fields', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId, definitionId: definition.id, entityId, value }),
      })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'Value could not be saved.')
      setValues((current) => ({ ...current, [definition.id]: body.value?.value ?? '' }))
      setNotice(`"${definition.name}" saved.`)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Value could not be saved.')
    } finally {
      setSavingId('')
    }
  }

  async function addField() {
    if (!workspaceId) return
    setSavingId('new')
    setError('')
    setNotice('')
    try {
      const response = await fetch('/api/crm/custom-fields', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceId,
          entity,
          name: draft.name,
          fieldType: draft.fieldType,
          options: draft.fieldType === 'select' ? draft.options.split(',').map((option) => option.trim()).filter(Boolean) : [],
        }),
      })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'Field could not be created.')
      setDefinitions((current) => [...current, body.definition])
      setDraft({ name: '', fieldType: 'text', options: '' })
      setShowAdd(false)
      setNotice(`Custom field "${body.definition.name}" added to ${ENTITY_LABELS[entity].toLowerCase()}s.`)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Field could not be created.')
    } finally {
      setSavingId('')
    }
  }

  async function deleteField(definition: Definition) {
    if (!workspaceId) return
    setSavingId(definition.id)
    try {
      const response = await fetch('/api/crm/custom-fields', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId, definitionId: definition.id }),
      })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'Field could not be deleted.')
      setDefinitions((current) => current.filter((item) => item.id !== definition.id))
      setNotice(`Custom field "${definition.name}" deleted. Records themselves are untouched.`)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Field could not be deleted.')
    } finally {
      setSavingId('')
    }
  }

  if (!workspaceId || !entityId) return null

  return <section className="rounded-2xl border border-border bg-card p-5" aria-label={`${ENTITY_LABELS[entity]} custom fields`}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2">
        <SlidersHorizontal className="size-5 text-primary" />
        <h3 className="font-semibold">{ENTITY_LABELS[entity]} custom fields</h3>
        <span className="text-xs text-muted-foreground">{definitions.length}/20</span>
      </div>
      <Button size="sm" variant="outline" onClick={() => setShowAdd((current) => !current)}><Plus className="size-4" />Add field</Button>
    </div>
    {error && <p role="alert" className="mt-3 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">{error}</p>}
    {notice && <p role="status" className="mt-3 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-sm text-primary">{notice}</p>}
    {showAdd && <div className="mt-4 flex flex-wrap items-end gap-2 rounded-xl border border-border p-3">
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">Field name
        <input className={inputClass} maxLength={80} placeholder="e.g. Decision maker role" value={draft.name} onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))} />
      </label>
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">Type
        <select className={inputClass} value={draft.fieldType} onChange={(event) => setDraft((current) => ({ ...current, fieldType: event.target.value }))}>
          <option value="text">Text</option><option value="number">Number</option>
          <option value="date">Date</option><option value="select">Select</option>
        </select>
      </label>
      {draft.fieldType === 'select' && <label className="flex flex-col gap-1 text-xs text-muted-foreground">Options (comma separated)
        <input className={`${inputClass} min-w-64`} placeholder="Owner, Manager, Finance" value={draft.options} onChange={(event) => setDraft((current) => ({ ...current, options: event.target.value }))} />
      </label>}
      <Button size="sm" disabled={savingId === 'new' || !draft.name.trim()} onClick={() => void addField()}>
        {savingId === 'new' ? <Loader2 className="animate-spin" /> : null}Create field
      </Button>
    </div>}
    {loading ? <p className="mt-4 text-sm text-muted-foreground">Loading custom fields…</p>
      : definitions.length === 0 ? <p className="mt-4 text-sm text-muted-foreground">No custom fields yet for {ENTITY_LABELS[entity].toLowerCase()}s. Add one — for example “Decision maker role” — and it can be set here and used as a filter.</p>
        : <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {definitions.map((definition) => <div key={definition.id} className="flex items-end gap-2">
            <label className="flex flex-1 flex-col gap-1 text-xs font-medium text-muted-foreground">{definition.name}
              {definition.field_type === 'select'
                ? <select className={inputClass} value={values[definition.id] ?? ''} disabled={savingId === definition.id}
                    onChange={(event) => { setValues((current) => ({ ...current, [definition.id]: event.target.value })); void saveValue(definition, event.target.value) }}>
                    <option value="">Not set</option>
                    {definition.options.map((option) => <option key={option} value={option}>{option}</option>)}
                  </select>
                : <input className={inputClass}
                    type={definition.field_type === 'number' ? 'number' : definition.field_type === 'date' ? 'date' : 'text'}
                    value={values[definition.id] ?? ''}
                    disabled={savingId === definition.id}
                    onChange={(event) => setValues((current) => ({ ...current, [definition.id]: event.target.value }))}
                    onBlur={(event) => void saveValue(definition, event.target.value)} />}
            </label>
            <Button size="sm" variant="ghost" aria-label={`Delete field ${definition.name}`} disabled={savingId === definition.id} onClick={() => void deleteField(definition)}>
              <Trash2 className="size-4 text-destructive" />
            </Button>
          </div>)}
        </div>}
  </section>
}
