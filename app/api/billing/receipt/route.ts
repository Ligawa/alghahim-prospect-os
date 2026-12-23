import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { PLANS, fromSubunit, isPlanKey } from '@/lib/billing-plans'
import { maskPhone } from '@/lib/payhero'
import { receiptFileName, receiptHtml, receiptPdf, type ReceiptData } from '@/lib/receipt'

/**
 * Beautiful payment receipt (Billing history). Default: print-ready A4
 * HTML. ?format=pdf downloads the PDF for future reference.
 */
export async function GET(request: Request) {
  const url = new URL(request.url)
  const reference = url.searchParams.get('reference') ?? ''
  if (!reference) return new Response('reference is required.', { status: 400 })

  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return new Response('Sign in required.', { status: 401 })

  const service = createServiceClient()
  const { data: transaction } = await service.from('billing_transactions').select('*').eq('reference', reference).maybeSingle()
  if (!transaction) return new Response('Receipt not found.', { status: 404 })
  const { data: membership } = await service.from('workspace_members').select('role').eq('workspace_id', transaction.workspace_id).eq('user_id', user.id).maybeSingle()
  if (!membership) return new Response('You are not a member of this workspace.', { status: 403 })
  if (transaction.status !== 'success') return new Response('Receipt is available after a successful payment.', { status: 409 })

  const { data: workspace } = await service.from('workspaces').select('name').eq('id', transaction.workspace_id).maybeSingle()
  const date = (value: string | null | undefined) => (value ? new Date(value).toLocaleDateString('en-KE', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Nairobi' }) : '—')
  const data: ReceiptData = {
    workspaceName: workspace?.name ?? 'Prospect OS workspace',
    planName: isPlanKey(transaction.plan) ? PLANS[transaction.plan as keyof typeof PLANS].name : transaction.plan,
    seats: transaction.seats ?? null,
    amountKes: fromSubunit(transaction.amount),
    baseAmountKes: transaction.base_amount ? fromSubunit(transaction.base_amount) : null,
    discountPercent: transaction.discount_percent ?? null,
    foundingOffer: Boolean(transaction.founding_offer),
    adminTest: transaction.purpose === 'admin_test_payment',
    mpesaReceipt: transaction.mpesa_receipt ?? null,
    phoneMasked: maskPhone(transaction.phone_number),
    reference: transaction.reference,
    paidOn: date(transaction.activated_at ?? transaction.created_at),
    paidUntil: date(transaction.period_end),
    providerLabel: transaction.provider === 'payhero' ? 'M-Pesa' : transaction.provider === 'lomi' ? 'Card / mobile money' : 'Card',
  }

  if (url.searchParams.get('format') === 'pdf') {
    return new Response(new Uint8Array(receiptPdf(data)), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${receiptFileName(data)}"`,
        'Cache-Control': 'no-store',
      },
    })
  }
  return new Response(receiptHtml(data), { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Security-Policy': "sandbox", 'X-Content-Type-Options': 'nosniff' } })
}
