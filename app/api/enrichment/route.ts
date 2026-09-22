import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'

export async function POST(request: Request) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 })
  const body = await request.json()
  if (!body.leadId) return NextResponse.json({ error: 'Lead id is required.' }, { status: 400 })
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : null
  const hasConsent = body.consent === true
  if (body.emailVerified && (!email || !hasConsent)) return NextResponse.json({ error: 'Verified outreach requires a valid email and recorded consent.' }, { status: 400 })
  const { data, error } = await supabase.from('contact_enrichment').upsert({ lead_id: body.leadId, user_id: user.id, contact_name: body.contactName ?? null, job_title: body.jobTitle ?? null, email, email_verified: Boolean(body.emailVerified && hasConsent), phone: body.phone ?? null, source: body.source ?? 'manual', verified_at: body.emailVerified && hasConsent ? new Date().toISOString() : null, updated_at: new Date().toISOString() }, { onConflict: 'lead_id' }).select('lead_id, contact_name, job_title, email, email_verified, phone, source, verified_at').single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ contact: data })
}
