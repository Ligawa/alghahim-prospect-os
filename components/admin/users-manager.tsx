'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import useSWR from 'swr'
import { Search, ShieldCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge, EmptyState, Notice, PageHeader, ROLE_LABELS, Skeleton, fetcher, fmtDate, inputClass, postJson, timeAgo } from '@/components/admin/ui'

type UserRow = {
  id: string; email: string | null; full_name: string | null; company_name: string | null; phone?: string | null; created_at: string; last_sign_in_at: string | null
  confirmed: boolean; suspended: boolean; super_admin: boolean; approval_status: string; account_status?: string; deleted_at?: string | null; is_owner?: boolean; memberships: { workspace_id: string; workspace_name: string; role: string }[]
}

const FILTERS = [['all', 'All'], ['admins', 'Super admins'], ['suspended', 'Suspended'], ['inactive', 'Inactive/deleted'], ['no-workspace', 'No workspace'], ['unconfirmed', 'Unconfirmed']] as const

export function UsersManager() {
  const { data, error, isLoading, mutate } = useSWR<{ users: UserRow[]; currentUserId: string; currentUserRole?: string }>('/api/admin/users', fetcher)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>('all')
  const [message, setMessage] = useState<{ tone: 'primary' | 'danger'; text: string } | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<UserRow | null>(null)
  const [confirmEmail, setConfirmEmail] = useState('')
  const isOwner = data?.currentUserRole === 'owner'

  const rows = useMemo(() => {
    const term = query.trim().toLowerCase()
    return (data?.users ?? []).filter((user) => {
      if (filter === 'admins' && !user.super_admin) return false
      if (filter === 'suspended' && !user.suspended) return false
      if (filter === 'inactive' && user.account_status !== 'inactive') return false
      if (filter === 'no-workspace' && user.memberships.length > 0) return false
      if (filter === 'unconfirmed' && user.confirmed) return false
      return !term || [user.email ?? '', user.full_name ?? '', user.company_name ?? '', ...user.memberships.map((membership) => membership.workspace_name)].some((value) => value.toLowerCase().includes(term))
    })
  }, [data, query, filter])

  async function act(userId: string, action: string, success: string, extra: Record<string, string> = {}) {
    setBusyId(userId)
    setMessage(null)
    try {
      await postJson('/api/admin/users', { userId, action, ...extra })
      await mutate()
      setMessage({ tone: 'primary', text: success })
    } catch (caught) {
      setMessage({ tone: 'danger', text: caught instanceof Error ? caught.message : 'Action failed.' })
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Platform" title="Users" description="Every account on the platform with its workspace memberships. Suspend access, manage Super Admins, or (owner only) delete a user." />
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input className={`${inputClass} pl-9`} placeholder="Search by name, email, company or workspace" aria-label="Search users" value={query} onChange={(event) => setQuery(event.target.value)} />
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter users">
          {FILTERS.map(([value, label]) => (
            <button key={value} aria-pressed={filter === value} onClick={() => setFilter(value)} className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${filter === value ? 'border-primary bg-primary text-primary-foreground' : 'border-border text-muted-foreground hover:bg-muted'}`}>{label}</button>
          ))}
        </div>
      </div>
      {error && <Notice tone="danger">{error.message}</Notice>}
      {message && <Notice tone={message.tone}>{message.text}</Notice>}

      {isLoading ? <Skeleton className="h-64" /> : rows.length === 0 ? <EmptyState>No users match your filters.</EmptyState> : (
        <ul className="flex flex-col gap-3">
          {rows.map((user) => {
            const self = user.id === data?.currentUserId
            return (
              <li key={user.id} className="rounded-2xl border border-border bg-card p-4">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate font-semibold">{user.full_name || user.email}</p>
                      {user.super_admin && <Badge tone="primary"><ShieldCheck className="mr-1 size-3" />Super admin</Badge>}
                      {user.account_status === 'inactive' ? <Badge tone="danger">Inactive/deleted</Badge> : user.suspended && <Badge tone="danger">Suspended</Badge>}{user.approval_status === 'pending' && <Badge tone="warning">Awaiting approval</Badge>}{user.approval_status === 'approved' && <Badge tone="primary">Approved</Badge>}
                      {!user.confirmed && <Badge tone="warning">Unconfirmed</Badge>}
                      {self && <Badge>You</Badge>}
                    </div>
                    <p className="truncate text-sm text-muted-foreground">{user.email}{user.company_name ? ` · ${user.company_name}` : ''}{user.phone ? ` · ${user.phone}` : ''}</p>
                    <p className="mt-1 text-xs text-muted-foreground">Joined {fmtDate(user.created_at)} · last sign-in {timeAgo(user.last_sign_in_at)}</p>
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {user.memberships.length === 0 ? <span className="text-xs text-muted-foreground">Not in any workspace</span> : user.memberships.map((membership) => (
                        <Link key={membership.workspace_id} href={`/admin/workspaces/${membership.workspace_id}`} className="rounded-full border border-border px-2.5 py-1 text-xs hover:bg-muted">{membership.workspace_name} · {ROLE_LABELS[membership.role] ?? membership.role}</Link>
                      ))}
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-2">{user.approval_status === 'pending' && <Button size="sm" disabled={busyId === user.id} onClick={() => void act(user.id, 'approve', 'Account approved. The user can now sign in and use the services.')}>Approve access</Button>}
                    {user.suspended
                      ? <Button size="sm" variant="outline" disabled={busyId === user.id} onClick={() => void act(user.id, 'unsuspend', 'Account restored.')}>Restore access</Button>
                      : <Button size="sm" variant="outline" disabled={busyId === user.id || self} onClick={() => { if (window.confirm(`Suspend ${user.email}? They will be signed out and unable to sign in.`)) void act(user.id, 'suspend', 'Account suspended.') }}>Suspend</Button>}
                    {user.super_admin
                      ? <Button size="sm" variant="outline" disabled={busyId === user.id || self} onClick={() => { if (window.confirm(`Remove Super Admin access from ${user.email}?`)) void act(user.id, 'revoke_super_admin', 'Super Admin access removed.') }}>Remove admin</Button>
                      : <Button size="sm" variant="outline" disabled={busyId === user.id || user.account_status === 'inactive'} onClick={() => { if (window.confirm(`Make ${user.email} a Super Admin? They will have full control of the platform.`)) void act(user.id, 'grant_super_admin', 'Super Admin access granted.') }}>Make admin</Button>}
                    {isOwner && user.account_status !== 'inactive' && (
                      <Button size="sm" variant="destructive" disabled={busyId === user.id || self || user.is_owner} title={self ? 'You cannot delete your own account' : user.is_owner ? 'The platform owner account cannot be deleted' : undefined} onClick={() => { setDeleteTarget(user); setConfirmEmail('') }}>Delete</Button>
                    )}
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
      )}
      <p className="text-xs text-muted-foreground">{rows.length} of {data?.users.length ?? 0} accounts</p>
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4" role="presentation" onClick={() => setDeleteTarget(null)}>
          <div role="dialog" aria-modal="true" aria-labelledby="delete-user-title" className="w-full max-w-md rounded-2xl border border-border bg-card p-5 shadow-lg" onClick={(event) => event.stopPropagation()}>
            <h2 id="delete-user-title" className="font-semibold text-destructive">Delete user</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Soft-delete <strong className="text-foreground">{deleteTarget.email}</strong>? Their account becomes inactive and they cannot sign in
              (&ldquo;account is inactive, contact admin&rdquo;). Workspace memberships and admin roles are removed.
              Billing and audit records are preserved. This is owner-only and cannot be undone from here.
            </p>
            <label className="mt-4 flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
              Type {deleteTarget.email} to confirm
              <input autoFocus className={inputClass} value={confirmEmail} onChange={(event) => setConfirmEmail(event.target.value)} placeholder={deleteTarget.email ?? ''} />
            </label>
            <div className="mt-5 flex justify-end gap-2">
              <Button size="sm" variant="outline" disabled={busyId === deleteTarget.id} onClick={() => setDeleteTarget(null)}>Cancel</Button>
              <Button size="sm" variant="destructive" disabled={busyId === deleteTarget.id || confirmEmail.trim().toLowerCase() !== (deleteTarget.email ?? '').toLowerCase()}
                onClick={() => { const target = deleteTarget; setDeleteTarget(null); void act(target.id, 'delete_user', 'User deleted. The account is inactive; billing and audit records are preserved.', { confirmEmail }) }}>
                Delete user
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
