'use client'

import { useState } from 'react'
import { ArrowUpRight, Building2, Globe2, Loader2, MapPin, Search, Sparkles, Star, Target, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'

type Lead = {
  id: string
  company: string
  industry: string
  location: string
  rating: number | null
  reviewsCount: number
  website: string
  mapsUrl: string
  initials: string
  reason: string
  gap: string
}

const logoSource = 'https://hebbkx1anhila5yf.public.blob.vercel-storage.com/ChatGPT%20Image%20Aug%209%2C%202026%2C%2008_26_10%20PM-hu1LsQhV2u1mVZEbcWvPqozB8FYaZg.png'

export function MediaManager() {
  const [query, setQuery] = useState('digital marketing agencies')
  const [location, setLocation] = useState('Cairo, Egypt')
  const [leads, setLeads] = useState<Lead[]>([])
  const [saved, setSaved] = useState<string[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [searched, setSearched] = useState(false)

  async function searchPlaces(event?: React.FormEvent) {
    event?.preventDefault()
    setLoading(true)
    setError('')
    try {
      const response = await fetch(`/api/places/search?query=${encodeURIComponent(query)}&location=${encodeURIComponent(location)}`)
      const data = await response.json()
      if (!response.ok) throw new Error(data.error ?? 'Search failed.')
      setLeads(data.places)
      setSearched(true)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Search failed. Please try again.')
      setLeads([])
    } finally { setLoading(false) }
  }

  function toggleSaved(id: string) { setSaved((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]) }

  return <main className="min-h-screen bg-background text-foreground">
    <header className="border-b border-border bg-card"><div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-4 lg:px-8"><div className="flex items-center gap-3"><img src={logoSource} alt="Alghahim Prospect" className="h-10 w-auto max-w-48 object-contain" /><nav className="hidden items-center gap-1 border-l border-border pl-4 text-sm md:flex"><Button variant="secondary" size="sm">Discover</Button><Button variant="ghost" size="sm">Saved leads</Button><Button variant="ghost" size="sm">Lists</Button></nav></div><Button variant="outline" size="sm"><Users data-icon="inline-start" /> My workspace</Button></div></header>
    <div className="mx-auto max-w-7xl px-5 py-8 lg:px-8"><section className="rounded-3xl border border-border bg-card p-6 shadow-sm md:p-8"><div className="mb-3 inline-flex items-center gap-2 rounded-full bg-accent px-3 py-1 font-mono text-xs uppercase tracking-[0.18em] text-primary"><Sparkles data-icon="inline-start" /> Prospect intelligence</div><h1 className="max-w-3xl text-balance text-4xl font-semibold tracking-tight md:text-5xl">Find the companies that need what you sell.</h1><p className="mt-4 max-w-2xl text-pretty leading-6 text-muted-foreground">Search Google Places to discover real businesses, qualify their opportunity, and build your next outreach list.</p><form onSubmit={searchPlaces} className="mt-7 grid gap-3 md:grid-cols-[1.4fr_1fr_auto]"><label className="relative"><span className="sr-only">Business type or keyword</span><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Business type or keyword" className="h-12 w-full rounded-lg border border-input bg-background pl-9 pr-4 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" /></label><label className="relative"><span className="sr-only">City, region, or country</span><MapPin className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><input value={location} onChange={(event) => setLocation(event.target.value)} placeholder="City, region, or country" className="h-12 w-full rounded-lg border border-input bg-background pl-9 pr-4 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" /></label><Button type="submit" className="h-12" disabled={loading}>{loading ? <Loader2 className="animate-spin" data-icon="inline-start" /> : <Search data-icon="inline-start" />} {loading ? 'Searching' : 'Find businesses'}</Button></form>{error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}</section>
    <section className="mt-8 grid gap-4 sm:grid-cols-3"><Stat icon={Building2} label="Businesses found" value={searched ? leads.length.toLocaleString() : '—'} /><Stat icon={Target} label="Saved prospects" value={saved.length.toString()} /><Stat icon={Globe2} label="Data source" value="Google Places" /></section>
    <section className="mt-10"><div className="flex flex-col gap-2 md:flex-row md:items-end md:justify-between"><div><p className="font-mono text-xs uppercase tracking-[0.2em] text-primary">Live discovery</p><h2 className="mt-2 text-2xl font-semibold tracking-tight">Businesses near {location || 'your market'}</h2><p className="mt-1 text-sm text-muted-foreground">Qualify real local businesses before your next campaign.</p></div>{searched && <p className="text-sm text-muted-foreground">{leads.length} results</p>}</div><div className="mt-6 overflow-hidden rounded-2xl border border-border bg-card">{!searched && <div className="p-12 text-center"><Search className="mx-auto size-8 text-primary" /><h3 className="mt-4 font-medium">Start with a market search</h3><p className="mt-2 text-sm text-muted-foreground">Enter what you sell and where you want to find prospects.</p></div>}{searched && !loading && leads.length === 0 && <div className="p-12 text-center text-sm text-muted-foreground">No businesses found. Try a broader keyword or nearby city.</div>}{leads.map((lead) => <LeadRow key={lead.id} lead={lead} saved={saved.includes(lead.id)} onSave={() => toggleSaved(lead.id)} />)}</div></section></div></main>
}

function Stat({ icon: Icon, label, value }: { icon: typeof Building2; label: string; value: string }) { return <div className="flex items-center gap-4 rounded-2xl border border-border bg-card p-5"><span className="flex size-10 items-center justify-center rounded-xl bg-accent text-primary"><Icon /></span><div><p className="text-2xl font-semibold tracking-tight">{value}</p><p className="text-sm text-muted-foreground">{label}</p></div></div> }
function LeadRow({ lead, saved, onSave }: { lead: Lead; saved: boolean; onSave: () => void }) { return <article className="grid gap-4 border-b border-border px-5 py-5 last:border-0 md:grid-cols-[2fr_1.3fr_1.5fr_auto] md:items-center"><div className="flex items-center gap-3"><span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary font-semibold text-primary-foreground">{lead.initials}</span><div className="min-w-0"><h3 className="truncate font-medium">{lead.company}</h3><p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{lead.reason}</p></div></div><div><p className="text-sm capitalize">{lead.industry}</p><span className="mt-1 inline-flex rounded-full bg-accent px-2 py-0.5 text-xs text-primary">{lead.gap}</span></div><div className="flex items-start gap-2 text-sm text-muted-foreground"><MapPin className="mt-0.5 size-4 shrink-0" /><span>{lead.location}</span></div><div className="flex items-center gap-2 md:justify-end"><span className="inline-flex items-center gap-1 text-sm text-muted-foreground">{lead.rating ? <><Star className="size-4 fill-current text-primary" /> {lead.rating} ({lead.reviewsCount})</> : 'Unrated'}</span>{lead.website && <Button asChild size="icon" variant="ghost"><a href={lead.website} target="_blank" rel="noreferrer" aria-label={`Open ${lead.company} website`}><Globe2 data-icon="inline-start" /></a></Button>}{lead.mapsUrl && <Button asChild size="icon" variant="ghost"><a href={lead.mapsUrl} target="_blank" rel="noreferrer" aria-label={`Open ${lead.company} in Google Maps`}><ArrowUpRight data-icon="inline-start" /></a></Button>}<Button variant={saved ? 'secondary' : 'outline'} size="sm" onClick={onSave}>{saved ? 'Saved' : 'Save'}</Button></div></article> }
