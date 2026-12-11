'use client'

import { useMemo, useState } from 'react'
import { Building2, ExternalLink, Mail, Phone, Search, ShieldCheck, UserRound } from 'lucide-react'

type ContactRecord = {
  /** contact_enrichment.lead_id = saved_leads row id, not leads.id. */
  lead_id: string
  contact_name: string | null
  job_title: string | null
  email: string | null
  phone: string | null
  email_verified: boolean
  source: string | null
}

type Company = { id: string; lead_id: string; company?: string | null }

export function ContactDirectory({
  contacts,
  companies,
  onDiscover,
  onOpenProspect,
}: {
  contacts: ContactRecord[]
  companies: Company[]
  onDiscover: () => void
  onOpenProspect: (leadId: string) => void
}) {
  const [query, setQuery] = useState('')
  // Contacts join to companies by the saved_leads row id; opening a
  // prospect still needs leads.id, so keep both in the map value.
  const companyBySavedRowId = useMemo(() => new Map(companies.map((company) => [company.id, company])), [companies])
  const filtered = useMemo(() => contacts.filter((contact) =>
    `${contact.contact_name ?? ''} ${contact.job_title ?? ''} ${contact.email ?? ''} ${contact.phone ?? ''} ${companyBySavedRowId.get(contact.lead_id)?.company ?? ''}`
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  ), [companyBySavedRowId, contacts, query])

  return <div className="space-y-5">
    <div>
      <p className="text-xs font-semibold uppercase tracking-[0.12em] text-primary">CRM directory</p>
      <h2 className="mt-1 text-2xl font-semibold tracking-tight">Contacts</h2>
      <p className="mt-1 text-sm text-muted-foreground">People attached to your saved companies, with their roles and contact details.</p>
    </div>
    <label className="relative block max-w-lg">
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <span className="sr-only">Search contacts</span>
      <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search name, title, email, or company" className="h-10 w-full rounded-md border border-input bg-background pl-9 pr-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" />
    </label>
    {filtered.length === 0 ? <section className="rounded-lg border border-border bg-card px-6 py-12 text-center">
      <UserRound className="mx-auto size-8 text-muted-foreground/60" />
      <h3 className="mt-3 text-sm font-semibold">{contacts.length ? 'No matching people' : 'No people contacts saved yet'}</h3>
      <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">{contacts.length ? 'Try another name, role, email, or company.' : 'Contacts are individual people—not company records. Open a prospect to add a person and their details.'}</p>
      {!contacts.length && <button type="button" onClick={onDiscover} className="mt-4 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:opacity-90">Find prospects</button>}
    </section> : <section className="overflow-hidden rounded-lg border border-border bg-card">
      <div className="flex items-center justify-between border-b border-border px-4 py-3"><h3 className="text-sm font-semibold">People in your CRM</h3><span className="text-xs text-muted-foreground">{filtered.length} {filtered.length === 1 ? 'contact' : 'contacts'}</span></div>
      <div className="divide-y divide-border">
        {filtered.map((contact) => <article key={contact.lead_id} className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center">
          <div className="grid size-10 shrink-0 place-items-center rounded-full bg-primary/10 text-primary"><UserRound className="size-4" /></div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{contact.contact_name || 'Unnamed contact'}</p>
            <p className="mt-1 truncate text-xs text-muted-foreground">{contact.job_title || 'Contact'} · {companyBySavedRowId.get(contact.lead_id)?.company || 'Company'}</p>
          </div>
          <div className="flex min-w-0 flex-col gap-1 text-xs">
            {contact.email && <a href={`mailto:${contact.email}`} className="flex items-center gap-2 truncate text-primary hover:underline"><Mail className="size-3.5 shrink-0" />{contact.email}</a>}
            {contact.phone && <a href={`tel:${contact.phone}`} className="flex items-center gap-2 text-muted-foreground hover:text-foreground"><Phone className="size-3.5 shrink-0" />{contact.phone}</a>}
            {contact.email && <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">{contact.email_verified ? <ShieldCheck className="size-3 text-emerald-600" /> : null}{contact.email_verified ? 'Email verified' : 'Email not verified'}</span>}
          </div>
          <button type="button" onClick={() => { const company = companyBySavedRowId.get(contact.lead_id); if (company) onOpenProspect(company.lead_id) }} className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-border px-3 py-2 text-xs font-medium hover:bg-muted"><Building2 className="size-3.5" />Open company<ExternalLink className="size-3" /></button>
        </article>)}
      </div>
    </section>}
  </div>
}
