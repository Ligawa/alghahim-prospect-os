import { NextResponse } from 'next/server'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { BirdError, birdConfigured, sendBirdSms } from '@/lib/bird'
import { normalizeKenyanMobile } from '@/lib/phone'
import { recordAuditEvent } from '@/lib/audit'
import { countMonthlySms, getWorkspaceEntitlements, upgradeRequired } from '@/lib/entitlements'

async function authorize(workspaceId: string) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { response: NextResponse.json({ error: 'Sign in required.' }, { status: 401 }) }
  const service = createServiceClient()
  const { data: membership } = await service.from('workspace_members').select('role').eq('workspace_id', workspaceId).eq('user_id', user.id).maybeSingle()
  if (!membership || membership.role !== 'workspace_admin') return { response: NextResponse.json({ error: 'Only the Workspace Owner/Admin can manage SMS settings.' }, { status: 403 }) }
  return { user, service }
}

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const auth = await authorize(id)
  if ('response' in auth) return auth.response
  const since = new Date(Date.now() - 30 * 86400000).toISOString()
  const { count } = await auth.service.from('sms_messages').select('id', { count: 'exact', head: true }).eq('workspace_id', id).gte('created_at', since)
  const { data: recent } = await auth.service.from('sms_messages').select('id, recipient, status, error, created_at').eq('workspace_id', id).order('created_at', { ascending: false }).limit(5)
  return NextResponse.json({ configured: birdConfigured(), sentLast30Days: count ?? 0, recent: recent ?? [] })
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const auth = await authorize(id)
  if ('response' in auth) return auth.response
  const plan = await getWorkspaceEntitlements(auth.service, id)
  if (!plan.sms) return upgradeRequired('SMS sending is available on Growth and Professional.')
  if ((await countMonthlySms(auth.service, id)) >= plan.monthlySms) return upgradeRequired(`${plan.label} includes ${plan.monthlySms.toLocaleString()} SMS per month and this workspace has used them all.`)
  const body = await request.json().catch(() => ({}))
  const phone = normalizeKenyanMobile(String(body.recipient ?? ''))
  if (!phone.ok) return NextResponse.json({ error: phone.reason }, { status: 400 })
  if (!birdConfigured()) return NextResponse.json({ error: 'Bird SMS is not configured yet. Add BIRD_ACCESS_KEY, BIRD_WORKSPACE_ID and BIRD_CHANNEL_ID.' }, { status: 400 })
  const text = 'Prospect OS test message: Bird SMS delivery to Kenya is working.'
  try {
    const result = await sendBirdSms(phone.e164, text)
    await auth.service.from('sms_messages').insert({ workspace_id: id, user_id: auth.user.id, recipient: phone.e164, body: text, provider_message_id: result.id, status: result.status })
    await recordAuditEvent(auth.service, { workspaceId: id, actorId: auth.user.id, eventType: 'sms_test_sent', metadata: { recipient: phone.e164 } })
    return NextResponse.json({ ok: true, status: result.status })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'SMS test failed.'
    await auth.service.from('sms_messages').insert({ workspace_id: id, user_id: auth.user.id, recipient: phone.e164, body: text, status: 'sending_failed', error: message })
    return NextResponse.json({ error: message }, { status: error instanceof BirdError && error.status === 429 ? 429 : 502 })
  }
}
