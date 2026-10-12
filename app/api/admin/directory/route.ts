import { NextResponse } from 'next/server'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { recordAuditEvent } from '@/lib/audit'
import { leadRowFromListing, type BusinessListing } from '@/lib/directory'

async function requireSuperAdmin() {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const { data: admin } = await supabase.from('app_admin_roles').select('role').eq('user_id', user.id).eq('role', 'super_admin').maybeSingle()
  return admin ? user : null
}

export async function GET() {
  const user = await requireSuperAdmin()
  if (!user) return NextResponse.json({ error: 'Super Admin access required.' }, { status: 403 })
  const service = createServiceClient()
  const { data, error } = await service
    .from('business_listings')
    .select('id, business_name, category, description, town, country, address, phone, email, website, contact_name, status, lead_id, created_at')
    .order('created_at', { ascending: false })
    .limit(200)
  if (error) return NextResponse.json({ error: 'Unable to load directory listings.' }, { status: 500 })
  return NextResponse.json({ listings: data ?? [] })
}

export async function PATCH(request: Request) {
  const user = await requireSuperAdmin()
  if (!user) return NextResponse.json({ error: 'Super Admin access required.' }, { status: 403 })
  const body = await request.json().catch(() => ({}))
  const id = String(body.id ?? '')
  const status = String(body.status ?? '')
  if (!id || !['approved', 'rejected'].includes(status)) return NextResponse.json({ error: 'A listing and a decision are required.' }, { status: 400 })

  const service = createServiceClient()
  const { data: listing, error: loadError } = await service
    .from('business_listings')
    .select('id, business_name, category, description, town, country, address, phone, email, website, contact_name, status, lead_id, created_at')
    .eq('id', id)
    .maybeSingle<BusinessListing>()
  if (loadError || !listing) return NextResponse.json({ error: 'Listing not found.' }, { status: 404 })

  let leadId = listing.lead_id
  if (status === 'approved') {
    const { data: lead, error: leadError } = await service.from('leads').upsert(leadRowFromListing(listing), { onConflict: 'place_id' }).select('id').single()
    if (leadError || !lead) {
      console.error('[v0] directory lead upsert failed', leadError)
      return NextResponse.json({ error: 'Unable to publish this listing to lead search.' }, { status: 500 })
    }
    leadId = lead.id
  }

  const { error } = await service
    .from('business_listings')
    .update({ status, lead_id: leadId, reviewed_by: user.id, reviewed_at: new Date().toISOString() })
    .eq('id', id)
  if (error) return NextResponse.json({ error: 'Unable to update this listing.' }, { status: 500 })

  await recordAuditEvent(service, { actorId: user.id, eventType: status === 'approved' ? 'directory_listing_approved' : 'directory_listing_rejected', metadata: { listingId: id, businessName: listing.business_name } })
  return NextResponse.json({ ok: true })
}
