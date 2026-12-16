'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { WhatsAppInbox } from '@/components/whatsapp-inbox'

type Workspace = { id: string; name: string }

export default function WhatsAppPage() {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([])
  const [workspaceId, setWorkspaceId] = useState('')

  useEffect(() => {
    fetch('/api/workspaces').then((r) => r.json()).then((body) => {
      const items = body.workspaces ?? []
      setWorkspaces(items)
      if (items[0]) setWorkspaceId(items[0].id)
    }).catch(() => {})
  }, [])

  return (
    <main className="min-h-screen bg-background text-foreground">
      <header className="flex items-center justify-between border-b border-border bg-card px-5 py-4 md:px-10">
        <div>
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-primary">Prospect OS</p>
          <h1 className="text-xl font-semibold">WhatsApp inbox</h1>
        </div>
        <Link href="/" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" />Back to workspace
        </Link>
      </header>
      <div className="mx-auto max-w-5xl p-5 md:p-10">
        {workspaces.length > 1 && (
          <label className="mb-5 flex max-w-sm flex-col gap-2 text-sm font-medium">
            Workspace
            <select className="h-10 rounded-lg border border-input bg-background px-3" value={workspaceId} onChange={(e) => setWorkspaceId(e.target.value)}>
              {workspaces.map((workspace) => <option key={workspace.id} value={workspace.id}>{workspace.name}</option>)}
            </select>
          </label>
        )}
        {workspaceId
          ? <WhatsAppInbox workspaceId={workspaceId} />
          : <p className="text-sm text-muted-foreground">Loading your workspace…</p>}
      </div>
    </main>
  )
}
