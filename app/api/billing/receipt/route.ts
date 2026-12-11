import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { PLANS, fromSubunit, isPlanKey } from '@/lib/billing-plans'

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] as string)
}

/** Printable receipt for a successful payment (Billing tab history). */
export async function GET(request: Request) {
  const reference = new URL(request.url).searchParams.get('reference') ?? ''
  if (!reference) return new Response('reference is required.', { status: 400 })

  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return new Response('Sign in required.', { status: 401 })

  const service = createServiceClient()
  const full = await service.from('billing_transactions').select('*').eq('reference', reference).maybeSingle()
  const transaction = full.data
  if (!transaction) return new Response('Receipt not found.', { status: 404 })
  const { data: membership } = await service.from('workspace_members').select('role').eq('workspace_id', transaction.workspace_id).eq('user_id', user.id).maybeSingle()
  if (!membership) return new Response('You are not a member of this workspace.', { status: 403 })
  if (transaction.status !== 'success') return new Response('Receipt is available after a successful payment.', { status: 409 })

  const { data: workspace } = await service.from('workspaces').select('name').eq('id', transaction.workspace_id).maybeSingle()
  const planName = isPlanKey(transaction.plan) ? PLANS[transaction.plan as keyof typeof PLANS].name : transaction.plan
  const amount = fromSubunit(transaction.amount)
  const date = (value: string | null | undefined) => (value ? new Date(value).toLocaleDateString('en-KE', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Nairobi' }) : '—')
  const rows: [string, string][] = [
    ['Workspace', workspace?.name ?? 'Prospect OS workspace'],
    ['Plan', `${planName} (per workspace, monthly)`],
    ['Amount paid', `KES ${amount.toLocaleString('en-KE')}`],
    ['Payment method', transaction.provider === 'payhero' ? 'M-Pesa via PayHero' : 'Paystack'],
    ...(transaction.mpesa_receipt ? [['M-Pesa receipt', String(transaction.mpesa_receipt)] as [string, string]] : []),
    ['Reference', transaction.reference],
    ['Paid on', date(transaction.activated_at ?? transaction.created_at)],
    ['Paid until', date(transaction.period_end)],
  ]
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Prospect OS receipt</title><style>body{font-family:system-ui,sans-serif;margin:40px;color:#111}h1{font-size:22px}table{border-collapse:collapse;margin-top:20px}td{padding:8px 24px 8px 0;border-bottom:1px solid #ddd}td:first-child{color:#555}@media print{button{display:none}}</style></head><body><p>Alghahim Africa Ltd · info@alghahim.co.ke · alghahim.co.ke</p><h1>Prospect OS payment receipt</h1><table>${rows.map(([label, value]) => `<tr><td>${escapeHtml(label)}</td><td>${escapeHtml(value)}</td></tr>`).join('')}</table><p><button onclick="window.print()">Print / save PDF</button></p></body></html>`
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } })
}
