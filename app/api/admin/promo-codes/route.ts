import { NextResponse } from 'next/server'
import { requireAdminApi } from '@/lib/admin-auth'
import { generatePromoCode, normalizePromoCode } from '@/lib/promo-codes'

export async function GET() {
  const admin = await requireAdminApi('billing')
  if ('error' in admin) return admin.error
  const { data, error } = await admin.service.from('promo_codes').select('*').order('created_at', { ascending: false })
  if (error) return NextResponse.json({ error: 'Promo codes table not found — apply migration 202612110015_promo_codes.sql.', codes: [] }, { status: 503 })
  return NextResponse.json({ codes: data ?? [] })
}
export async function POST(request: Request) {
  const admin = await requireAdminApi('billing')
  if ('error' in admin) return admin.error
  const body = await request.json().catch(() => ({}))
  const discount = Number(body.discountPercent)
  if (!Number.isInteger(discount) || discount < 1 || discount > 90) return NextResponse.json({ error: 'Discount must be a whole percent between 1 and 90.' }, { status: 400 })
  const maxUses = body.maxUses === null || body.maxUses === '' || body.maxUses === undefined ? null : Number(body.maxUses)
  if (maxUses !== null && (!Number.isInteger(maxUses) || maxUses < 1)) return NextResponse.json({ error: 'Max uses must be a positive whole number.' }, { status: 400 })
  const expiresAt = body.expiresAt ? new Date(String(body.expiresAt)) : null
  if (expiresAt && Number.isNaN(expiresAt.getTime())) return NextResponse.json({ error: 'Expiry date is not valid.' }, { status: 400 })
  const code = normalizePromoCode(body.code) || generatePromoCode(body.prefix)
  const { data, error } = await admin.service.from('promo_codes').insert({ code, discount_percent: discount, max_uses: maxUses, expires_at: expiresAt?.toISOString() ?? null, active: body.active !== false, created_by: admin.user.id }).select('*').single()
  if (error) return NextResponse.json({ error: error.code === '23505' ? `Code ${code} already exists — generate another.` : error.message }, { status: 400 })
  return NextResponse.json({ code: data })
}
export async function PATCH(request: Request) {
  const admin = await requireAdminApi('billing')
  if ('error' in admin) return admin.error
  const body = await request.json().catch(() => ({}))
  if (!body.id || typeof body.active !== 'boolean') return NextResponse.json({ error: 'Code id and active state required.' }, { status: 400 })
  const { data, error } = await admin.service.from('promo_codes').update({ active: body.active, updated_at: new Date().toISOString() }).eq('id', body.id).select('*').single()
  if (error) return NextResponse.json({ error: error.message }, { status: 400 })
  return NextResponse.json({ code: data })
}
