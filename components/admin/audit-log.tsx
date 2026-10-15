'use client'

import { useState } from 'react'
import Link from 'next/link'
import useSWR from 'swr'
import { RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { EmptyState, Notice, PageHeader, Skeleton, fetcher, fmtDate, timeAgo } from '@/components/admin/ui'

type AuditEvent = { id: string; workspace_id: string | null; workspace_name: string | null; actor_email: string | null; event_type: string; metadata: Record<string, unknown> | null; created_at: string }
type AuditResponse = { events: AuditEvent[]; eventTypes: string[]; workspaces: { id: string; name: string }[] }

const label = (type: string) => type.replace(/_/g, ' ').replace(/^./, (character) => character.toUpperCase())
const selectClass = 'h-10 rounded-xl border border-input bg-background px-3 text-sm'

export function AuditLog() {
  const [workspaceId, setWorkspaceId] = useState('')
  const [eventType, setEventType] = useState('')
  const [limit, setLimit] = useState(100)
  const query = new URLSearchParams({ limit: String(limit), ...(workspaceId && { workspaceId }), ...(eventType && { eventType }) }).toString()
  const { data, error, isLoading, isValidating, mutate } = useSWR<AuditResponse>(`/api/admin/audit?${query}`, fetcher, { keepPreviousData: true })

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Operations" title="Audit log" description="A record of sensitive actions taken by workspace members and platform administrators." actions={<Button variant="outline" size="sm" onClick={() => void mutate()} disabled={isValidating}><RefreshCw className={`size-4 ${isValidating ? 'animate-spin' : ''}`} />Refresh</Button>} />
      <div className="flex flex-col gap-3 sm:flex-row">
        <select aria-label="Filter by workspace" className={selectClass} value={workspaceId} onChange={(event) => setWorkspaceId(event.target.value)}>
          <option value="">All workspaces</option>
          {data?.workspaces.map((workspace) => <option key={workspace.id} value={workspace.id}>{workspace.name}</option>)}
        </select>
        <select aria-label="Filter by event type" className={selectClass} value={eventType} onChange={(event) => setEventType(event.target.value)}>
          <option value="">All event types</option>
          {data?.eventTypes.map((type) => <option key={type} value={type}>{label(type)}</option>)}
        </select>
      </div>
      {error && <Notice tone="danger">{error.message}</Notice>}
      {isLoading ? <Skeleton className="h-64" /> : !data || data.events.length === 0 ? <EmptyState>No audit events match these filters.</EmptyState> : (
        <>
          <ol className="flex flex-col divide-y divide-border rounded-2xl border border-border bg-card">
            {data.events.map((event) => (
              <li key={event.id} className="flex flex-col gap-2 p-4">
                <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                  <p className="font-medium">{label(event.event_type)}</p>
                  <p className="text-xs text-muted-foreground" title={fmtDate(event.created_at, true)}>{timeAgo(event.created_at)} · {fmtDate(event.created_at, true)}</p>
                </div>
                <p className="text-sm text-muted-foreground">
                  By {event.actor_email ?? 'system'}
                  {event.workspace_id && <> in <Link href={`/admin/workspaces/${event.workspace_id}`} className="font-medium text-foreground hover:text-primary hover:underline">{event.workspace_name}</Link></>}
                </p>
                {event.metadata && Object.keys(event.metadata).length > 0 && (
                  <details className="text-xs text-muted-foreground">
                    <summary className="cursor-pointer select-none hover:text-foreground">Details</summary>
                    <pre className="mt-2 overflow-x-auto rounded-xl bg-muted/60 p-3 font-mono">{JSON.stringify(event.metadata, null, 2)}</pre>
                  </details>
                )}
              </li>
            ))}
          </ol>
          {data.events.length >= limit && limit < 500 && <Button variant="outline" className="self-center" onClick={() => setLimit((current) => Math.min(current + 100, 500))}>Load more</Button>}
        </>
      )}
    </div>
  )
}
