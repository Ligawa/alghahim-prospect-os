'use client'

import { useMemo, useState } from 'react'
import { ArrowUpRight, Building2, ChevronDown, Globe2, MapPin, Search, SlidersHorizontal, Sparkles, Target, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'

type Lead = {
  company: string
  industry: string
  location: string
  score: number
  reason: string
  gap: string
  website: string
  initials: string
}

const leads: Lead[] = [
  { company: 'Nile Horizon Logistics', industry: 'Logistics & Supply Chain', location: 'Cairo, Egypt', score: 94, reason: 'Growing regional operator with no visible lead capture or CRM workflow.', gap: 'No lead capture', website: 'nilehorizon.example', initials: 'NH' },
  { company: 'Atlas Build Group', industry: 'Construction', location: 'Nairobi, Kenya', score: 88, reason: 'High-intent service business with an outdated digital presence.', gap: 'Outdated website', website: 'atlasbuild.example', initials: 'AB' },
  { company: 'Kora Health Network', industry: 'Healthcare', location: 'Accra, Ghana', score: 82, reason: 'Multi-location provider with strong demand signals and limited online conversion paths.', gap: 'Low conversion', website: 'korahealth.example', initials: 'KH' },
  { company: 'Sahara Foods Co.', industry: 'Food & Beverage', location: 'Casablanca, Morocco', score: 76, reason: 'Established brand expanding into new markets with a fragmented web presence.', gap: 'Digital gaps', website: 'saharafoods.example', initials: 'SF' },
]

const filters = ['All industries', 'Construction', 'Healthcare', 'Logistics', 'Food & Beverage']

export function MediaManager() {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState(filters[0])
  const [saved, setSaved] = useState<string[]>([])
  const visible = useMemo(() => leads.filter((lead) => {
    const matchesQuery = `${lead.company} ${lead.industry} ${lead.location}`.toLowerCase().includes(query.toLowerCase())
    const matchesFilter = filter === filters[0] || lead.industry === filter
    return matchesQuery && matchesFilter
  }), [filter, query])

  function toggleSaved(company: string) {
    setSaved((current) => current.includes(company) ? current.filter((item) => item !== company) : [...current, company])
  }

  return (
    <main className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-4 lg:px-8">
          <div className="flex items-center gap-3">
            <img src="https://hebbkx1anhila5yf.public.blob.vercel-storage.com/ChatGPT%20Image%20Aug%209%2C%202026%2C%2008_26_10%20PM-hu1LsQhV2u1mVZEbcWvPqozB8FYaZg.png" alt="Alghahim Prospect" className="h-10 w-auto max-w-48 object-contain" />
            <nav className="hidden items-center gap-1 border-l border-border pl-4 text-sm md:flex"><Button variant="secondary" size="sm">Discover</Button><Button variant="ghost" size="sm">Saved leads</Button><Button variant="ghost" size="sm">Lists</Button></nav>
          </div>
          <Button variant="outline" size="sm"><Users data-icon="inline-start" /> My workspace</Button>
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-5 py-8 lg:px-8">
        <section className="grid gap-6 rounded-3xl border border-border bg-card p-6 shadow-sm md:grid-cols-[1fr_auto] md:p-8">
          <div><div className="mb-3 inline-flex items-center gap-2 rounded-full bg-accent px-3 py-1 font-mono text-xs uppercase tracking-[0.18em] text-primary"><Sparkles data-icon="inline-start" /> Prospect intelligence</div><h1 className="max-w-2xl text-balance text-4xl font-semibold tracking-tight md:text-5xl">Find the companies that need what you sell.</h1><p className="mt-4 max-w-xl text-pretty leading-6 text-muted-foreground">Discover relevant businesses, understand their digital presence, and prioritize your next best prospects.</p></div>
          <div className="flex items-end"><Button><Search data-icon="inline-start" /> Start a new search</Button></div>
        </section>

        <section className="mt-8 grid gap-4 sm:grid-cols-3"><Stat icon={Building2} label="Businesses discovered" value="12,480" /><Stat icon={Target} label="High-fit prospects" value="1,284" /><Stat icon={Globe2} label="Markets covered" value="38" /></section>

        <section className="mt-10"><div className="flex flex-col justify-between gap-4 md:flex-row md:items-end"><div><p className="font-mono text-xs uppercase tracking-[0.2em] text-primary">Your opportunity queue</p><h2 className="mt-2 text-2xl font-semibold tracking-tight">Recommended prospects</h2><p className="mt-1 text-sm text-muted-foreground">Companies ranked by fit, need, and likelihood to become a customer.</p></div><Button variant="outline" size="sm"><SlidersHorizontal data-icon="inline-start" /> Refine results</Button></div>
          <div className="mt-6 flex flex-col gap-3 md:flex-row"><label className="relative flex-1"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><span className="sr-only">Search companies</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search companies, industries, or locations" className="h-10 w-full rounded-lg border border-input bg-card pl-9 pr-4 text-sm outline-none ring-offset-background focus-visible:ring-2 focus-visible:ring-ring" /></label><label className="relative"><span className="sr-only">Filter industry</span><select value={filter} onChange={(event) => setFilter(event.target.value)} className="h-10 w-full appearance-none rounded-lg border border-input bg-card px-4 pr-9 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring md:w-52">{filters.map((item) => <option key={item}>{item}</option>)}</select><ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /></label></div>
          <div className="mt-5 overflow-hidden rounded-2xl border border-border bg-card"><div className="hidden grid-cols-[2fr_1.4fr_1.3fr_0.8fr_auto] gap-4 border-b border-border bg-muted/40 px-5 py-3 font-mono text-xs uppercase tracking-wider text-muted-foreground md:grid"><span>Company</span><span>Industry</span><span>Location</span><span>Lead score</span><span /></div>{visible.map((lead) => <LeadRow key={lead.company} lead={lead} saved={saved.includes(lead.company)} onSave={() => toggleSaved(lead.company)} />)}{visible.length === 0 && <div className="p-10 text-center text-sm text-muted-foreground">No prospects match your search.</div>}</div></section>
      </div>
    </main>
  )
}

function Stat({ icon: Icon, label, value }: { icon: typeof Building2; label: string; value: string }) { return <div className="flex items-center gap-4 rounded-2xl border border-border bg-card p-5"><span className="flex size-10 items-center justify-center rounded-xl bg-accent text-primary"><Icon /></span><div><p className="text-2xl font-semibold tracking-tight">{value}</p><p className="text-sm text-muted-foreground">{label}</p></div></div> }

function LeadRow({ lead, saved, onSave }: { lead: Lead; saved: boolean; onSave: () => void }) { return <article className="grid gap-4 border-b border-border px-5 py-5 last:border-0 md:grid-cols-[2fr_1.4fr_1.3fr_0.8fr_auto] md:items-center"><div className="flex items-center gap-3"><span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary font-semibold text-primary-foreground">{lead.initials}</span><div className="min-w-0"><h3 className="truncate font-medium">{lead.company}</h3><p className="mt-1 truncate text-sm text-muted-foreground">{lead.reason}</p></div></div><div><p className="text-sm">{lead.industry}</p><span className="mt-1 inline-flex rounded-full bg-accent px-2 py-0.5 text-xs text-primary">{lead.gap}</span></div><div className="flex items-center gap-2 text-sm text-muted-foreground"><MapPin className="size-4" />{lead.location}</div><div><span className="text-xl font-semibold text-primary">{lead.score}</span><span className="ml-1 text-xs text-muted-foreground">/100</span></div><div className="flex gap-2 md:justify-end"><Button variant={saved ? 'secondary' : 'outline'} size="sm" onClick={onSave}>{saved ? 'Saved' : 'Save'}</Button><Button size="icon" variant="ghost" aria-label={`View ${lead.company}`}><ArrowUpRight data-icon="inline-start" /></Button></div></article> }
