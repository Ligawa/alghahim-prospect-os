'use client'
import { useState } from 'react'
import useSWR from 'swr'
import { Button } from '@/components/ui/button'
import { Notice, Panel, Skeleton, fetcher } from '@/components/admin/ui'
type Code = { id: string; code: string; discount_percent: number; max_uses: number | null; uses_count: number; expires_at: string | null; active: boolean }
export function PromoCodes() {
  const { data, error, isLoading, mutate } = useSWR<{ codes: Code[] }>('/api/admin/promo-codes', fetcher)
  const [discount, setDiscount] = useState('20'); const [maxUses, setMaxUses] = useState(''); const [expires, setExpires] = useState(''); const [custom, setCustom] = useState('')
  const [busy, setBusy] = useState(false); const [problem, setProblem] = useState('')
  async function create() {
    setBusy(true); setProblem('')
    const r = await fetch('/api/admin/promo-codes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: custom, discountPercent: Number(discount), maxUses: maxUses || null, expiresAt: expires || null }) })
    const b = await r.json().catch(() => ({})); setBusy(false)
    if (!r.ok) { setProblem(b.error ?? 'Could not create code.'); return }
    setCustom(''); await mutate()
  }
  async function toggle(c: Code) {
    await fetch('/api/admin/promo-codes', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: c.id, active: !c.active }) }); await mutate()
  }
  const input = 'h-10 rounded-lg border border-border bg-background px-3 text-sm'
  return <Panel title="Promo codes" description="Generate unique discount codes. Customers redeem them at signup or in Billing checkout; the discount is validated server-side and applied to the M-Pesa amount.">
    <div className="flex flex-col gap-4">
      {error && <Notice tone="danger">{error.message}</Notice>}{problem && <Notice tone="danger">{problem}</Notice>}
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-xs font-medium">Custom code (optional)<input value={custom} onChange={e => setCustom(e.target.value.toUpperCase())} placeholder="Auto-generate" className={`${input} mt-1 block uppercase`} /></label>
        <label className="text-xs font-medium">% off<input type="number" min={1} max={90} value={discount} onChange={e => setDiscount(e.target.value)} className={`${input} mt-1 block w-24`} /></label>
        <label className="text-xs font-medium">Max uses<input type="number" min={1} value={maxUses} onChange={e => setMaxUses(e.target.value)} placeholder="Unlimited" className={`${input} mt-1 block w-28`} /></label>
        <label className="text-xs font-medium">Expires<input type="date" value={expires} onChange={e => setExpires(e.target.value)} className={`${input} mt-1 block`} /></label>
        <Button onClick={create} disabled={busy}>{busy ? 'Generating…' : 'Generate promo code'}</Button>
      </div>
      {isLoading ? <Skeleton className="h-24" /> : !data?.codes.length ? <p className="text-sm text-muted-foreground">No promo codes yet.</p> :
      <ul className="divide-y divide-border text-sm">{data.codes.map(c => <li key={c.id} className="flex flex-wrap items-center gap-3 py-2.5">
        <code className="font-semibold">{c.code}</code><span>{c.discount_percent}% off</span>
        <span className="text-muted-foreground">{c.uses_count}{c.max_uses ? ` / ${c.max_uses}` : ''} used{c.expires_at ? ` · expires ${new Date(c.expires_at).toLocaleDateString()}` : ''}</span>
        <span className={c.active ? 'text-primary' : 'text-muted-foreground'}>{c.active ? 'Active' : 'Inactive'}</span>
        <Button size="sm" variant="outline" className="ml-auto" onClick={() => toggle(c)}>{c.active ? 'Deactivate' : 'Activate'}</Button>
      </li>)}</ul>}
    </div>
  </Panel>
}
