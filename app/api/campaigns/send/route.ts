import { NextResponse } from 'next/server'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { processDueEnrollments } from '@/lib/campaign-sender'

export const maxDuration = 60

export async function POST(request: Request) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 })
  const body = await request.json().catch(() => ({}))
  const campaignId = typeof body.campaignId === 'string' ? body.campaignId : ''
  if (!campaignId) return NextResponse.json({ error: 'Campaign id is required.' }, { status: 400 })
  const { data: campaign } = await supabase.from('campaigns').select('id, status').eq('id', campaignId).eq('user_id', user.id).maybeSingle()
  if (!campaign) return NextResponse.json({ error: 'Campaign not found.' }, { status: 404 })
  if (campaign.status !== 'active') return NextResponse.json({ error: 'Activate the campaign before sending.' }, { status: 409 })
  try { return NextResponse.json(await processDueEnrollments(createServiceClient(), { userId: user.id, campaignId })) } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : 'Unable to send campaign.' }, { status: 500 }) }
}
