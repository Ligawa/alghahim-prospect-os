'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { WhatsAppInbox } from '@/components/whatsapp-inbox'
import { AppShell } from '@/components/app-shell'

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
    <AppShell activeView="WhatsApp" title="WhatsApp inbox">
      <div className="mx-auto max-w-[1600px] p-3 md:p-5">
        <Link href="/" className="mb-5 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" />Back to workspace
        </Link>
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
    </AppShell>
  )
}
