'use client'

import { useMemo, useState } from 'react'
import { Building2, ExternalLink, Mail, MapPin, Phone, Search } from 'lucide-react'

type ContactRecord = {
  lead_id: string
  company?: string | null
  industry?: string | null
  location?: string | null
  phone?: string | null
  website?: string | null
  emails?: string[] | null
  contact_links?: string[] | null
}

export function ContactDirectory({ contacts, onDiscover }: { contacts: ContactRecord[]; onDiscover: () => void }) {
  const [query, setQuery] = useState('')
  const filtered = useMemo(() => contacts.filter((contact) =>
    `${contact.company ?? ''} ${contact.industry ?? ''} ${contact.location ?? ''} ${(contact.emails ?? []).join(' ')}`
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  ), [contacts, query])

  return <div className="space-y-5">
    <div>
      <p className="text-xs font-semibold uppercase tracking-[0.12em] text-primary">CRM directory</p>
      <h2 className="mt-1 text-2xl font-semibold tracking-tight">Contacts</h2>
      <p className="mt-1 text-sm text-muted-foreground">Reach the people and businesses you have saved from prospecting.</p>
    </div>
    <label className="relative block max-w-lg">
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <span className="sr-only">Search contacts</span>
      <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search company, email, or location" className="h-10 w-full rounded-md border border-input bg-background pl-9 pr-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" />
    </label>
    {filtered.length === 0 ? <section className="rounded-lg border border-border bg-card px-6 py-12 text-center">
      <Building2 className="mx-auto size-8 text-muted-foreground/60" />
      <h3 className="mt-3 text-sm font-semibold">{contacts.length ? 'No matching contacts' : 'Your contact list is ready to grow'}</h3>
      <p className="mt-1 text-sm text-muted-foreground">{contacts.length ? 'Try another company name, email, or location.' : 'Save prospects to build a searchable list of business contact channels.'}</p>
      {!contacts.length && <button type="button" onClick={onDiscover} className="mt-4 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:opacity-90">Find prospects</button>}
    </section> : <section className="overflow-hidden rounded-lg border border-border bg-card">
      <div className="flex items-center justify-between border-b border-border px-4 py-3"><h3 className="text-sm font-semibold">Saved business contacts</h3><span className="text-xs text-muted-foreground">{filtered.length} records</span></div>
      <div className="divide-y divide-border">
        {filtered.map((contact) => <article key={contact.lead_id} className="grid gap-3 px-4 py-4 md:grid-cols-[minmax(180px,1fr)_minmax(180px,1fr)_minmax(150px,.8fr)]">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{contact.company || 'Business'}</p>
            <p className="mt-1 truncate text-xs text-muted-foreground">{contact.industry || 'Business'}{contact.location ? ` · ${contact.location}` : ''}</p>
          </div>
          <div className="min-w-0 space-y-1.5">
            {contact.emails?.length ? contact.emails.slice(0, 3).map((email) => <a key={email} href={`mailto:${email}`} className="flex min-w-0 items-center gap-2 truncate text-xs text-primary hover:underline"><Mail className="size-3.5 shrink-0" /><span className="truncate">{email}</span></a>) : <p className="text-xs text-muted-foreground">No email found</p>}
            {contact.phone && <a href={`tel:${contact.phone}`} className="flex items-center gap-2 text-xs text-muted-foreground hover:text-foreground"><Phone className="size-3.5" />{contact.phone}</a>}
          </div>
          <div className="flex flex-wrap items-start gap-x-3 gap-y-1.5 text-xs">
            {contact.website && <a href={contact.website} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline"><ExternalLink className="size-3.5" />Website</a>}
            {contact.contact_links?.slice(0, 2).map((link) => <a key={link} href={link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline"><ExternalLink className="size-3.5" />Contact link</a>)}
            {contact.location && <span className="inline-flex items-center gap-1 text-muted-foreground"><MapPin className="size-3.5" />{contact.location}</span>}
          </div>
        </article>)}
      </div>
    </section>}
  </div>
}
