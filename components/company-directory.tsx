'use client'

import { useEffect, useMemo, useState } from 'react'
import { Building2, ExternalLink, FileUp, MapPin, Phone, Plus, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CopyEmail } from '@/components/copy-email'
import { CsvImport } from '@/components/csv-import'
import { ListPicker, type ListSummary } from '@/components/list-picker'

type Company = {
  /** saved_leads row id — contact_enrichment.lead_id references this. */
  id: string
  lead_id: string
  company?: string | null
  industry?: string | null
  location?: string | null
  website?: string | null
  phone?: string | null
  emails?: string[] | null
  status?: string | null
}

/** Stored person contacts; lead_id here is the saved_leads row id. */
type PersonContact = {
  lead_id: string
  contact_name: string | null
}

export function CompanyDirectory({ companies, contacts = [], onDiscover, onOpenCompany, loading = false, lists, onAddToList, addingToListId = '', workspaceId = null, onImportComplete }: {
  companies: Company[]
  contacts?: PersonContact[]
  onDiscover: () => void
  onOpenCompany: (leadId: string) => void
  loading?: boolean
  /** The user's lists, when the parent has loaded them — enables "Add to list" on each card. */
  lists?: ListSummary[]
  onAddToList?: (listId: string, leadId: string) => void
  addingToListId?: string
  /** Workspace id for the CSV import (Phase 1 §3.5) — enables "Import CSV". */
  workspaceId?: string | null
  /** Called after a CSV import completes so the parent can reload companies. */
  onImportComplete?: () => void
}) {
  const [query, setQuery] = useState('')
  const [showImport, setShowImport] = useState(false)
  // Phase 3 §3.6: filter prospects by a custom field (Phase 1 filter pattern).
  const [fieldDefs, setFieldDefs] = useState<{ id: string; name: string; field_type: string; options: string[] }[]>([])
  const [fieldValues, setFieldValues] = useState<{ definition_id: string; entity_id: string; value: string | null }[]>([])
  const [fieldFilter, setFieldFilter] = useState<{ definitionId: string; value: string }>({ definitionId: '', value: '' })
  useEffect(() => {
    if (!workspaceId) return
    const params = new URLSearchParams({ workspaceId, entity: 'prospect', values: 'all' })
    fetch(`/api/crm/custom-fields?${params}`, { cache: 'no-store' })
      .then(async (response) => {
        const body = await response.json()
        if (response.ok) { setFieldDefs(body.definitions ?? []); setFieldValues(body.values ?? []) }
      })
      .catch(() => undefined)
  }, [workspaceId])
  const fieldValueOptions = useMemo(() => [...new Set(fieldValues
    .filter((row) => row.definition_id === fieldFilter.definitionId && row.value?.trim())
    .map((row) => row.value!.trim()))].sort(), [fieldValues, fieldFilter.definitionId])
  const filtered = useMemo(() => companies.filter((company) => {
    if (!`${company.company ?? ''} ${company.industry ?? ''} ${company.location ?? ''}`.toLowerCase().includes(query.trim().toLowerCase())) return false
    if (!fieldFilter.definitionId || !fieldFilter.value) return true
    return fieldValues.some((row) => row.definition_id === fieldFilter.definitionId && row.entity_id === company.lead_id && row.value?.trim().toLowerCase() === fieldFilter.value.toLowerCase())
  }), [companies, query, fieldFilter, fieldValues])
  // Primary named contact per company, from the stored contact row (seeded
  // from the dataset's contact_person when the prospect was saved).
  const contactNameByLead = useMemo(() => new Map(
    contacts.filter((contact) => contact.contact_name?.trim()).map((contact) => [contact.lead_id, (contact.contact_name as string).trim()] as const),
  ), [contacts])

  return <div className="space-y-6">
    <header className="rounded-3xl bg-gradient-to-r from-emerald-600 via-teal-600 to-cyan-600 p-6 text-white shadow-lg shadow-emerald-900/10 sm:p-8">
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-100">CRM accounts</p>
      <h2 className="mt-2 text-3xl font-semibold tracking-tight">Companies</h2>
      <p className="mt-2 text-sm text-emerald-100">Manage the businesses your team has added to the CRM. People and their contact details live in Contacts.</p>
    </header>
    <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
      <label className="relative block w-full max-w-lg">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <span className="sr-only">Search companies</span>
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search company, industry, or location" className="h-10 w-full rounded-lg border border-input bg-background pl-9 pr-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" />
      </label>
      <span className="flex items-center gap-3">
        <span className="text-xs text-muted-foreground">{filtered.length} {filtered.length === 1 ? 'company' : 'companies'} in CRM</span>
        {workspaceId && <Button size="sm" variant="outline" onClick={() => setShowImport((current) => !current)}><FileUp data-icon="inline-start" />Import CSV</Button>}
      </span>
    </div>
    {fieldDefs.length > 0 && <div className="flex flex-wrap items-end gap-2">
      <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">Filter by custom field
        <select className="h-10 rounded-lg border border-input bg-background px-3 text-sm text-foreground" value={fieldFilter.definitionId}
          onChange={(event) => setFieldFilter({ definitionId: event.target.value, value: '' })}>
          <option value="">No custom-field filter</option>
          {fieldDefs.map((definition) => <option key={definition.id} value={definition.id}>{definition.name}</option>)}
        </select>
      </label>
      {fieldFilter.definitionId && <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">Value
        <select className="h-10 rounded-lg border border-input bg-background px-3 text-sm text-foreground" value={fieldFilter.value}
          onChange={(event) => setFieldFilter((current) => ({ ...current, value: event.target.value }))}>
          <option value="">Any value</option>
          {fieldValueOptions.map((option) => <option key={option} value={option}>{option}</option>)}
        </select>
      </label>}
    </div>}
    {showImport && workspaceId && <CsvImport workspaceId={workspaceId} onImported={() => { setShowImport(false); onImportComplete?.() }} />}
    {loading && companies.length === 0 ? <div className="space-y-3" aria-label="Loading companies"><p className="text-sm text-muted-foreground">Loading companies…</p><div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((index) => <div key={index} className="h-32 animate-pulse rounded-2xl bg-muted" />)}</div></div> : filtered.length === 0 ? <section className="rounded-2xl border border-dashed border-emerald-200 bg-emerald-50/60 px-6 py-14 text-center dark:border-emerald-950 dark:bg-emerald-950/20">
      <Building2 className="mx-auto size-9 text-emerald-600" />
      <h3 className="mt-3 font-semibold">{companies.length ? 'No matching companies' : 'Your company list is ready to grow'}</h3>
      <p className="mt-1 text-sm text-muted-foreground">{companies.length ? 'Try another search.' : 'Add a prospect to create a company record and start managing its CRM details.'}</p>
      {!companies.length && <Button className="mt-4 bg-emerald-600 text-white hover:bg-emerald-700" onClick={onDiscover}><Plus data-icon="inline-start" />Find companies</Button>}
    </section> : <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {filtered.map((company, index) => {
        const colors = ['border-sky-100 bg-sky-50/70 dark:border-sky-950 dark:bg-sky-950/20', 'border-emerald-100 bg-emerald-50/70 dark:border-emerald-950 dark:bg-emerald-950/20', 'border-violet-100 bg-violet-50/70 dark:border-violet-950 dark:bg-violet-950/20']
        const contactName = contactNameByLead.get(company.id)
        return <article key={company.lead_id} className={`rounded-2xl border p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md ${colors[index % colors.length]}`}>
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white text-emerald-700 shadow-sm dark:bg-slate-900 dark:text-emerald-200"><Building2 className="size-5" /></span>
            <div className="min-w-0 flex-1"><h3 className="truncate font-semibold">{company.company || 'Unnamed company'}</h3><p className="mt-1 text-xs text-muted-foreground">{company.industry || 'Business'}{company.location ? ` · ${company.location}` : ''}</p>{contactName && <p className="mt-1 truncate text-xs text-muted-foreground">Contact: <span className="font-medium text-foreground">{contactName}</span></p>}</div>
          </div>
          <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-xs text-muted-foreground">
            {company.phone && <a href={`tel:${company.phone}`} className="inline-flex items-center gap-1.5 hover:text-foreground"><Phone className="size-3.5" />{company.phone}</a>}
            {company.emails?.length ? <CopyEmail email={company.emails[0]} /> : <span>No email listed</span>}
            {company.location && <span className="inline-flex items-center gap-1.5"><MapPin className="size-3.5" />{company.location}</span>}
            {company.website && <a href={company.website} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-primary hover:underline"><ExternalLink className="size-3.5" />Website</a>}
          </div>
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-4"><Button size="sm" variant="outline" className="border-emerald-200 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-900 dark:text-emerald-200 dark:hover:bg-emerald-950" onClick={() => onOpenCompany(company.lead_id)}>Open company record</Button>{lists && onAddToList && <ListPicker lists={lists} onAdd={(listId) => onAddToList(listId, company.lead_id)} busy={addingToListId === company.lead_id} />}</div>
        </article>
      })}
    </div>}
  </div>
}
