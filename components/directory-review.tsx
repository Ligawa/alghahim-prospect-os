'use client'

import useSWR from 'swr'
import { useState } from 'react'
import { Check, Store, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { BusinessListing } from '@/lib/directory'

const fetcher = async (url: string) => {
  const response = await fetch(url, { cache: 'no-store' })
  const body = await response.json()
  if (!response.ok) throw new Error(body.error ?? 'Unable to load directory listings.')
  return body as { listings: BusinessListing[] }
}

const statusTone: Record<BusinessListing['status'], string> = {
  pending: 'bg-accent/15 text-accent-foreground',
  approved: 'bg-primary/10 text-primary',
  rejected: 'bg-muted text-muted-foreground',
}

export function DirectoryReview() {
  const { data, error, isLoading, mutate } = useSWR('/api/admin/directory', fetcher)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const listings = data?.listings ?? []
  const pending = listings.filter((listing) => listing.status === 'pending')

  async function decide(id: string, status: 'approved' | 'rejected') {
    setBusyId(id)
    setMessage('')
    try {
      const response = await fetch('/api/admin/directory', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, status }) })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body.error ?? 'Unable to update listing.')
      setMessage(status === 'approved' ? 'Listing published to the directory and lead search.' : 'Listing rejected.')
      await mutate()
    } catch (decisionError) {
      setMessage(decisionError instanceof Error ? decisionError.message : 'Unable to update listing.')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <section aria-labelledby="directory-review-heading" className="rounded-2xl border border-border bg-card p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Store aria-hidden="true" className="size-5 text-primary" />
          <h3 id="directory-review-heading" className="text-lg font-semibold">Business directory</h3>
        </div>
        <p className="text-sm text-muted-foreground">{pending.length} awaiting review</p>
      </div>
      {message && <p role="status" className="mt-4 rounded-lg bg-primary/5 px-3 py-2 text-sm text-primary">{message}</p>}
      {error && <p role="alert" className="mt-4 text-sm text-destructive">{error.message}</p>}
      {isLoading ? (
        <p className="mt-6 text-sm text-muted-foreground">Loading listings...</p>
      ) : listings.length === 0 ? (
        <p className="mt-6 text-sm text-muted-foreground">No businesses have submitted a listing yet. Share the /directory/join page to start collecting profiles.</p>
      ) : (
        <ul className="mt-6 divide-y divide-border">
          {listings.map((listing) => (
            <li key={listing.id} className="flex flex-col gap-3 py-4 md:flex-row md:items-start md:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium">{listing.business_name}</p>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium capitalize ${statusTone[listing.status]}`}>{listing.status}</span>
                </div>
                <p className="mt-1 text-sm text-muted-foreground">{listing.category} · {listing.town}, {listing.country}</p>
                <p className="mt-1 break-all text-sm text-muted-foreground">{listing.contact_name} · {listing.email}{listing.phone ? ` · ${listing.phone}` : ''}</p>
                {listing.description && <p className="mt-2 max-w-2xl text-sm leading-relaxed">{listing.description}</p>}
              </div>
              {listing.status !== 'approved' && (
                <div className="flex shrink-0 gap-2">
                  <Button size="sm" onClick={() => decide(listing.id, 'approved')} disabled={busyId === listing.id}>
                    <Check aria-hidden="true" className="size-4" /> Approve
                  </Button>
                  {listing.status === 'pending' && (
                    <Button size="sm" variant="outline" onClick={() => decide(listing.id, 'rejected')} disabled={busyId === listing.id}>
                      <X aria-hidden="true" className="size-4" /> Reject
                    </Button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
