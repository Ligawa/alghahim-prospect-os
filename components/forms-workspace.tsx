'use client'

import { useCallback, useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, Copy, Loader2, Plus, Save, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'

/**
 * Form builder UI (§3.3): add/remove/reorder fields, required flags,
 * thank-you text, notification email, live preview, submissions list.
 * Name + email are mandatory and the consent checkbox
 * ("I agree to be contacted about this enquiry") cannot be removed —
 * the API enforces both. Forms are created switched OFF (§9 Q11);
 * switching one on is deliberate.
 */

type Field = { key: string; label: string; type: string; required: boolean; options?: string[] }
type FormRow = {
  id: string; name: string; slug: string; fields: Field[]; headline: string | null
  description: string | null; thank_you_text: string; notification_email: string | null
  consent_text: string; enabled: boolean
}
type Submission = {
  id: string; values: Record<string, string>; visitor_email: string | null
  prospect_lead_id: string | null; created_at: string
}

const CONSENT_TEXT = 'I agree to be contacted about this enquiry'
const FIELD_TYPES = [
  { value: 'short_text', label: 'Short text' }, { value: 'email', label: 'Email' },
  { value: 'phone', label: 'Phone' }, { value: 'long_text', label: 'Long text' },
  { value: 'single_select', label: 'Single select' },
]
const inputClass = 'h-10 rounded-lg border border-input bg-background px-3 text-sm text-foreground'

const defaultFields = (): Field[] => [
  { key: 'name', label: 'Your name', type: 'short_text', required: true },
  { key: 'email', label: 'Email address', type: 'email', required: true },
  { key: 'phone', label: 'Phone number', type: 'phone', required: false },
  { key: 'message', label: 'How can we help?', type: 'long_text', required: false },
]

function slugify(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64)
}

export function FormsWorkspace({ workspaceId }: { workspaceId: string | null }) {
  const [forms, setForms] = useState<FormRow[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [submissions, setSubmissions] = useState<Submission[]>([])
  const [form, setForm] = useState({
    name: '', slug: '', headline: '', description: '',
    thankYouText: 'Thank you. We will be in touch.', notificationEmail: '',
  })
  const [fields, setFields] = useState<Field[]>(defaultFields())
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const selected = forms.find((item) => item.id === selectedId) ?? null

  const load = useCallback(async (formId?: string | null) => {
    if (!workspaceId) return
    setLoading(true)
    try {
      const query = formId ? `?workspaceId=${workspaceId}&formId=${formId}` : `?workspaceId=${workspaceId}`
      const response = await fetch(`/api/crm/forms${query}`, { cache: 'no-store' })
      const body = await response.json().catch(() => null)
      if (!response.ok) throw new Error(body?.error ?? 'Forms could not be loaded.')
      setForms(body.forms ?? [])
      setSubmissions(body.submissions ?? [])
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Forms could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [workspaceId])

  useEffect(() => { void load() }, [load])

  function startNew() {
    setSelectedId(null)
    setSubmissions([])
    setForm({ name: '', slug: '', headline: '', description: '', thankYouText: 'Thank you. We will be in touch.', notificationEmail: '' })
    setFields(defaultFields())
    setMessage(''); setError('')
  }

  function edit(item: FormRow) {
    setSelectedId(item.id)
    setForm({
      name: item.name, slug: item.slug, headline: item.headline ?? '', description: item.description ?? '',
      thankYouText: item.thank_you_text, notificationEmail: item.notification_email ?? '',
    })
    setFields(item.fields)
    setMessage(''); setError('')
    void load(item.id)
  }

  function moveField(index: number, direction: -1 | 1) {
    const target = index + direction
    if (target < 0 || target >= fields.length) return
    const next = [...fields]
    ;[next[index], next[target]] = [next[target], next[index]]
    setFields(next)
  }

  function addField() {
    const taken = new Set(fields.map((field) => field.key))
    let key = 'field'
    let suffix = fields.length + 1
    while (taken.has(key)) key = `field_${suffix++}`
    setFields([...fields, { key, label: 'New field', type: 'short_text', required: false }])
  }

  async function save(event: React.FormEvent) {
    event.preventDefault()
    if (!workspaceId) return
    setBusy(true); setError(''); setMessage('')
    try {
      const payload = {
        workspaceId, name: form.name, slug: form.slug || slugify(form.name), fields,
        headline: form.headline, description: form.description,
        thankYouText: form.thankYouText, notificationEmail: form.notificationEmail,
        consentText: CONSENT_TEXT, consentEnabled: true,
      }
      const response = await fetch('/api/crm/forms', {
        method: selected ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(selected ? { ...payload, formId: selected.id } : payload),
      })
      const body = await response.json().catch(() => null)
      if (!response.ok) throw new Error(body?.error ?? 'Form could not be saved.')
      setSelectedId(body.form.id)
      setMessage(selected
        ? 'Form saved.'
        : `Form created switched OFF. Public link: /f/${body.form.slug} — switch it on below when compliance is settled.`)
      await load(body.form.id)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Form could not be saved.')
    } finally {
      setBusy(false)
    }
  }

  async function toggleEnabled(item: FormRow) {
    if (!workspaceId) return
    const response = await fetch('/api/crm/forms', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspaceId, formId: item.id, enabled: !item.enabled }),
    })
    const body = await response.json().catch(() => null)
    if (!response.ok) { setError(body?.error ?? 'Form could not be updated.'); return }
    setMessage(body.form.enabled ? `Form is live at /f/${body.form.slug}` : 'Form switched off; the public page now shows "not available".')
    await load(selectedId)
  }

  async function remove(item: FormRow) {
    if (!workspaceId || !window.confirm(`Delete form "${item.name}" and its submissions?`)) return
    const response = await fetch('/api/crm/forms', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspaceId, formId: item.id }),
    })
    if (!response.ok) { setError('Form could not be deleted.'); return }
    startNew()
    await load()
  }

  if (!workspaceId) return <p className="p-6 text-sm text-muted-foreground">Select a workspace first.</p>
  if (loading && forms.length === 0) return <div className="flex justify-center p-10"><Loader2 className="animate-spin" /></div>

  return (
    <div className="grid gap-6 p-4 sm:p-6">
      <header className="flex flex-wrap items-start gap-3">
        <div className="flex-1">
          <h2 className="text-xl font-semibold">Forms &amp; landing pages</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            One fixed landing template (workspace name, headline, description, form) at /f/&lt;link&gt;.
            Submissions create or link a prospect by email — never a duplicate. Forms ship switched off
            until the privacy/compliance items are settled.
          </p>
        </div>
        <Button onClick={startNew}><Plus /> New form</Button>
      </header>

      {forms.length > 0 && (
        <ul className="grid gap-2">
          {forms.map((item) => (
            <li key={item.id} className={`flex flex-wrap items-center gap-3 rounded-xl border bg-card p-3 text-sm ${item.id === selectedId ? 'ring-1 ring-primary/40' : ''}`}>
              <button type="button" className="font-medium hover:underline" onClick={() => edit(item)}>{item.name}</button>
              <span className="text-muted-foreground">/f/{item.slug}</span>
              <button type="button" aria-label="Copy form link" onClick={() => void navigator.clipboard.writeText(`${window.location.origin}/f/${item.slug}`)}>
                <Copy className="size-4" />
              </button>
              <span className={`rounded-full px-2 py-0.5 text-xs ${item.enabled ? 'bg-primary/10 text-primary' : 'bg-muted'}`}>
                {item.enabled ? 'Live' : 'Switched off'}
              </span>
              <span className="ml-auto flex gap-2">
                <Button size="sm" variant="outline" onClick={() => void toggleEnabled(item)}>{item.enabled ? 'Switch off' : 'Switch on'}</Button>
                <Button size="sm" variant="destructive" onClick={() => void remove(item)}><Trash2 className="size-4" /></Button>
              </span>
            </li>
          ))}
        </ul>
      )}

      <div className="grid gap-6 xl:grid-cols-2">
        <form onSubmit={save} className="grid content-start gap-4 rounded-2xl border bg-card p-5 shadow-sm">
          <h3 className="font-semibold">{selected ? `Edit "${selected.name}"` : 'Build a form'}</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="grid gap-1.5 text-sm font-medium">Form name
              <input required className={inputClass} value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value, slug: selected ? form.slug : slugify(event.target.value) })} />
            </label>
            <label className="grid gap-1.5 text-sm font-medium">Public link (/f/…)
              <input required className={inputClass} value={form.slug}
                onChange={(event) => setForm({ ...form, slug: event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-') })} />
            </label>
            <label className="grid gap-1.5 text-sm font-medium">Landing headline
              <input className={inputClass} value={form.headline} onChange={(event) => setForm({ ...form, headline: event.target.value })} />
            </label>
            <label className="grid gap-1.5 text-sm font-medium">Notification email
              <input type="email" className={inputClass} placeholder="Defaults to your email" value={form.notificationEmail}
                onChange={(event) => setForm({ ...form, notificationEmail: event.target.value })} />
            </label>
          </div>
          <label className="grid gap-1.5 text-sm font-medium">Landing description
            <textarea className="min-h-16 rounded-lg border border-input bg-background px-3 py-2 text-sm" value={form.description}
              onChange={(event) => setForm({ ...form, description: event.target.value })} />
          </label>

          <fieldset className="grid gap-2">
            <legend className="text-sm font-medium">Fields (name + email are mandatory)</legend>
            {fields.map((field, index) => {
              const mandatory = field.key === 'name' || field.key === 'email'
              return (
                <div key={field.key} className="flex flex-wrap items-center gap-2 rounded-lg border p-2">
                  <input aria-label="Field label" className={`${inputClass} flex-1`} value={field.label}
                    onChange={(event) => setFields(fields.map((item, i) => i === index ? { ...item, label: event.target.value } : item))} />
                  <select aria-label="Field type" className={inputClass} value={field.type} disabled={field.key === 'email'}
                    onChange={(event) => setFields(fields.map((item, i) => i === index
                      ? { ...item, type: event.target.value, options: event.target.value === 'single_select' ? item.options ?? ['Option 1', 'Option 2'] : undefined }
                      : item))}>
                    {FIELD_TYPES.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
                  </select>
                  <label className="flex items-center gap-1 text-xs">
                    <input type="checkbox" checked={field.required} disabled={mandatory}
                      onChange={(event) => setFields(fields.map((item, i) => i === index ? { ...item, required: event.target.checked } : item))} />
                    Required
                  </label>
                  <button type="button" aria-label="Move field up" onClick={() => moveField(index, -1)}><ArrowUp className="size-4" /></button>
                  <button type="button" aria-label="Move field down" onClick={() => moveField(index, 1)}><ArrowDown className="size-4" /></button>
                  {!mandatory && (
                    <button type="button" aria-label="Remove field" onClick={() => setFields(fields.filter((_, i) => i !== index))}>
                      <Trash2 className="size-4" />
                    </button>
                  )}
                  {field.type === 'single_select' && (
                    <input aria-label="Options, comma separated" className={`${inputClass} w-full`} placeholder="Options, comma separated"
                      value={(field.options ?? []).join(', ')}
                      onChange={(event) => setFields(fields.map((item, i) => i === index
                        ? { ...item, options: event.target.value.split(',').map((option) => option.trim()).filter(Boolean) }
                        : item))} />
                  )}
                </div>
              )
            })}
            <div><Button type="button" variant="outline" size="sm" onClick={addField}><Plus /> Add field</Button></div>
          </fieldset>

          <label className="flex items-start gap-2 rounded-lg bg-muted/60 p-3 text-sm">
            <input type="checkbox" checked disabled className="mt-0.5" />
            <span>{CONSENT_TEXT} <span className="text-muted-foreground">(mandatory — a form cannot be saved without it)</span></span>
          </label>
          <label className="grid gap-1.5 text-sm font-medium">Thank-you text
            <input className={inputClass} value={form.thankYouText} onChange={(event) => setForm({ ...form, thankYouText: event.target.value })} />
          </label>
          {error && <p className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
          {message && <p className="rounded-lg bg-primary/10 p-3 text-sm">{message}</p>}
          <div><Button type="submit" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <Save />} {selected ? 'Save form' : 'Create form (switched off)'}</Button></div>
        </form>

        <div className="grid content-start gap-6">
          <section className="rounded-2xl border bg-card p-5 shadow-sm" aria-label="Live preview">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">Live preview — landing template</p>
            <h3 className="mt-2 text-2xl font-semibold">{form.headline || form.name || 'Your headline'}</h3>
            {form.description && <p className="mt-1 text-sm text-muted-foreground">{form.description}</p>}
            <div className="mt-4 grid gap-3">
              {fields.map((field) => (
                <label key={field.key} className="grid gap-1.5 text-sm font-medium">
                  {field.label}{field.required ? ' *' : ''}
                  {field.type === 'long_text' ? (
                    <textarea disabled className="min-h-16 rounded-lg border border-input bg-background px-3 py-2 text-sm" />
                  ) : field.type === 'single_select' ? (
                    <select disabled className={inputClass}>
                      <option>Choose…</option>
                      {(field.options ?? []).map((option) => <option key={option}>{option}</option>)}
                    </select>
                  ) : (
                    <input disabled type={field.type === 'email' ? 'email' : 'text'} className={inputClass} />
                  )}
                </label>
              ))}
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" disabled className="mt-0.5" />
                <span>{CONSENT_TEXT}</span>
              </label>
              <Button type="button" disabled>Send enquiry</Button>
              <p className="text-xs text-muted-foreground">After sending: “{form.thankYouText}”</p>
            </div>
          </section>

          <section className="rounded-2xl border bg-card p-5 shadow-sm">
            <h3 className="font-semibold">Submissions{selected ? ` — ${selected.name}` : ''}</h3>
            {!selected ? (
              <p className="mt-2 text-sm text-muted-foreground">Select a form above to see its submissions.</p>
            ) : submissions.length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">No submissions yet.</p>
            ) : (
              <ul className="mt-3 divide-y">
                {submissions.map((submission) => (
                  <li key={submission.id} className="py-3 text-sm">
                    <p className="font-medium">{submission.values.name ?? submission.visitor_email} · {submission.visitor_email}</p>
                    <p className="text-xs text-muted-foreground">
                      {new Date(submission.created_at).toLocaleString()}
                      {submission.prospect_lead_id ? ' · linked to prospect' : ''}
                    </p>
                    <p className="mt-1 text-muted-foreground">
                      {Object.entries(submission.values)
                        .filter(([key]) => !['name', 'email', 'consent'].includes(key))
                        .map(([key, value]) => `${key}: ${value}`)
                        .join(' · ')}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
