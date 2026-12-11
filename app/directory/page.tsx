import type { Metadata } from 'next'
import Link from 'next/link'
import { Globe, MapPin, Phone, Plus, Search } from 'lucide-react'
import { SiteHeader } from '@/components/marketing/site-header'
import { SiteFooter } from '@/components/marketing/site-footer'
import { redirect } from 'next/navigation'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { DIRECTORY_CATEGORIES, PUBLIC_LISTING_COLUMNS, sanitizeSearchTerm } from '@/lib/directory'

export const metadata: Metadata = {
  title: 'Business directory | Alghahim Prospect OS',
  description: 'Browse verified businesses across Kenya and East Africa that have listed themselves on Alghahim Prospect OS.',
  robots: { index: false, follow: false },
}

type PublicListing = { id: string; business_name: string; category: string; description: string; town: string; country: string; address: string | null; phone: string | null; website: string | null }

async function getListings(q: string, category: string) {
  const service = createServiceClient()
  let query = service.from('business_listings').select(PUBLIC_LISTING_COLUMNS).eq('status', 'approved').order('created_at', { ascending: false }).limit(60)
  const term = sanitizeSearchTerm(q)
  if (term) query = query.or(`business_name.ilike.%${term}%,description.ilike.%${term}%,town.ilike.%${term}%`)
  if ((DIRECTORY_CATEGORIES as readonly string[]).includes(category)) query = query.eq('category', category)
  const { data, error } = await query
  if (error) console.error('[v0] public directory load failed', error)
  return (data ?? []) as PublicListing[]
}

export default async function DirectoryPage({ searchParams }: { searchParams: Promise<{ q?: string; category?: string }> }) {
  // Business details are the product (Wilson, 11 Dec 2026): browsing
  // requires a signed-in account. The proxy already redirects signed-out
  // visitors; this check keeps the page locked even if routing changes.
  const authClient = await createServerClient()
  const { data: { user } } = await authClient.auth.getUser()
  if (!user) redirect('/login?next=/directory')
  const { q = '', category = '' } = await searchParams
  const listings = await getListings(q, category)
  const filtered = Boolean(q || category)

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <SiteHeader />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-16 sm:px-6">
        <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
          <div className="max-w-2xl">
            <p className="text-sm font-medium text-primary">Business directory</p>
            <h1 className="mt-2 text-balance text-4xl font-semibold tracking-tight">Businesses open to new partners</h1>
            <p className="mt-4 text-pretty leading-relaxed text-muted-foreground">Every business here added its own profile and agreed to be contacted.</p>
          </div>
          <Link href="/directory/join" className="inline-flex h-11 shrink-0 items-center gap-2 self-start rounded-md bg-primary px-5 text-sm font-medium text-primary-foreground shadow-sm hover:opacity-90 md:self-auto">
            <Plus aria-hidden="true" className="size-4" />
            List your business
          </Link>
        </div>

        <form role="search" className="mt-10 flex flex-col gap-3 sm:flex-row">
          <label htmlFor="q" className="sr-only">Search businesses</label>
          <div className="relative flex-1">
            <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <input id="q" name="q" defaultValue={q} placeholder="Search by name or town" className="h-11 w-full rounded-md border border-input bg-card pl-9 pr-3 text-sm outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/20" />
          </div>
          <label htmlFor="category" className="sr-only">Category</label>
          <select id="category" name="category" defaultValue={category} className="h-11 rounded-md border border-input bg-card px-3 text-sm sm:w-64">
            <option value="">All categories</option>
            {DIRECTORY_CATEGORIES.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
          <button type="submit" className="h-11 rounded-md border border-border bg-card px-5 text-sm font-medium hover:bg-muted">Search</button>
        </form>

        {listings.length === 0 ? (
          <div className="mt-10 flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border bg-card px-6 py-16 text-center">
            <h2 className="text-lg font-semibold">{filtered ? 'No businesses match that search' : 'The directory is just getting started'}</h2>
            <p className="max-w-md text-sm leading-relaxed text-muted-foreground">{filtered ? 'Try a different name, town or category.' : 'Be one of the first businesses listed and get found by sales teams across East Africa.'}</p>
            <Link href="/directory/join" className="mt-2 text-sm font-medium text-primary hover:underline">Add your business</Link>
          </div>
        ) : (
          <ul className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {listings.map((listing) => (
              <li key={listing.id} className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-6">
                <div>
                  <p className="text-xs font-medium text-primary">{listing.category}</p>
                  <h2 className="mt-1 text-lg font-semibold leading-snug">{listing.business_name}</h2>
                  {listing.description && <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-muted-foreground">{listing.description}</p>}
                </div>
                <dl className="mt-auto flex flex-col gap-2 text-sm">
                  <div className="flex items-start gap-2">
                    <dt><MapPin aria-label="Location" className="mt-0.5 size-4 text-muted-foreground" /></dt>
                    <dd>{listing.address ? `${listing.address}, ` : ''}{listing.town}, {listing.country}</dd>
                  </div>
                  {listing.phone && (
                    <div className="flex items-center gap-2">
                      <dt><Phone aria-label="Phone" className="size-4 text-muted-foreground" /></dt>
                      <dd><a href={`tel:${listing.phone.replace(/\s/g, '')}`} className="hover:text-primary">{listing.phone}</a></dd>
                    </div>
                  )}
                  {listing.website && (
                    <div className="flex items-center gap-2">
                      <dt><Globe aria-label="Website" className="size-4 text-muted-foreground" /></dt>
                      <dd className="min-w-0"><a href={listing.website} target="_blank" rel="noopener noreferrer nofollow" className="block truncate hover:text-primary">{listing.website.replace(/^https?:\/\//, '').replace(/\/$/, '')}</a></dd>
                    </div>
                  )}
                </dl>
              </li>
            ))}
          </ul>
        )}
      </main>
      <SiteFooter />
    </div>
  )
}
