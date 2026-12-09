'use client'

import { MailCheck } from 'lucide-react'
import { SmtpSettings } from '@/components/smtp-settings'
import { AccountConnections } from '@/components/account-connections'

export function EmailIntegrationWorkspace({ workspaceId, onNotice, onError }: {
  workspaceId: string | null
  onNotice: (message: string) => void
  onError: (message: string) => void
}) {
  if (!workspaceId) {
    return <section className="rounded-lg border border-border bg-card p-6">
      <MailCheck className="size-5 text-primary" />
      <h2 className="mt-3 text-lg font-semibold">Email integration</h2>
      <p className="mt-1 text-sm text-muted-foreground">Select or create a workspace before connecting its email delivery.</p>
    </section>
  }

  return <div className="space-y-5">
    <div>
      <p className="text-xs font-semibold uppercase tracking-[0.12em] text-primary">Connected tools</p>
      <h2 className="mt-1 text-2xl font-semibold tracking-tight">Email integration</h2>
      <p className="mt-1 text-sm text-muted-foreground">Connect your personal Google or Outlook account, or configure workspace SMTP delivery.</p>
    </div>
    <AccountConnections workspaceId={workspaceId} area="email" />
    <SmtpSettings workspaceId={workspaceId} onNotice={onNotice} onError={onError} />
  </div>
}
