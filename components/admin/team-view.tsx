'use client'
import { useState } from 'react'
import useSWR from 'swr'
import { ShieldCheck } from 'lucide-react'
import { EmptyState, Notice, PageHeader, Panel, Skeleton, fetcher } from '@/components/admin/ui'

type Member = { user_id: string; email: string; role: string; created_at: string }
const ROLE_LABELS: Record<string, string> = {
  owner: 'Owner / Super Admin — everything',
  admin_manager: 'Admin Manager — users, workspaces, requests, analytics',
  billing_manager: 'Billing Manager — billing, pilots, analytics, exports',
  support: 'Support — requests and users (read/manage)',
}
export function TeamView() {
  const { data, error, isLoading, mutate } = useSWR<{ members: Member[]; owner: string }>('/api/admin/team', fetcher)
  const [email, setEmail] = useState('')
  const [role, setRole] = useState('support')
  const [notice, setNotice] = useState('')
  async function add() {
    const response = await fetch('/api/admin/team', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, role }) })
    const body = await response.json().catch(() => ({}))
    setNotice(response.ok ? `${email} added as ${role}.` : body.error ?? 'Could not add member.')
    if (response.ok) { setEmail(''); mutate() }
  }
  async function remove(userId: string) {
    await fetch('/api/admin/team', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userId }) })
    mutate()
  }
  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Platform console" title="Admin team" description="info@alghahim.co.ke is the owner/super-admin. Add team members with scoped roles to help manage the system." />
      {error && <Notice tone="danger">{error.message}</Notice>}
      <Panel title="Add team member" icon={ShieldCheck} description="They must already have a Prospect OS account with this email.">
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-sm">Email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="h-10 min-w-64 rounded-lg border border-border bg-background px-3" placeholder="teammate@example.com" /></label>
          <label className="flex flex-col gap-1 text-sm">Role<select value={role} onChange={(e) => setRole(e.target.value)} className="h-10 rounded-lg border border-border bg-background px-3">
            <option value="admin_manager">Admin Manager</option><option value="billing_manager">Billing Manager</option><option value="support">Support</option>
          </select></label>
          <button type="button" disabled={!email} onClick={add} className="h-10 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground disabled:opacity-50">Add member</button>
        </div>
        {notice && <p role="status" className="mt-3 text-sm text-muted-foreground">{notice}</p>}
        <ul className="mt-4 flex flex-col gap-1 text-xs text-muted-foreground">{Object.entries(ROLE_LABELS).map(([key, label]) => <li key={key}><strong>{key}</strong> — {label}</li>)}</ul>
      </Panel>
      <Panel title="Current team">
        {isLoading || !data ? <Skeleton className="h-32" /> : (
          <ul className="divide-y divide-border text-sm">
            <li className="flex items-center justify-between py-3"><span className="font-medium">{data.owner}</span><span className="text-muted-foreground">Owner / Super Admin</span></li>
            {data.members.length === 0 ? <EmptyState>No team members yet.</EmptyState> : data.members.map((member) => (
              <li key={member.user_id} className="flex items-center justify-between py-3">
                <span>{member.email} <span className="text-muted-foreground">· {member.role}</span></span>
                <button type="button" onClick={() => remove(member.user_id)} className="rounded-lg border border-border px-3 py-1.5 text-xs hover:bg-muted">Remove</button>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  )
}
