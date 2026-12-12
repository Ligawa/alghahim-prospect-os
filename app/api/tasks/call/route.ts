import { NextRequest, NextResponse } from 'next/server'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { claimProviderUsage } from '@/lib/provider-quotas'

function twilioAuthHeader() {
  const credentials = `${process.env.TWILIO_ACCOUNT_SID}:${process.env.TWILIO_AUTH_TOKEN}`
  return `Basic ${Buffer.from(credentials).toString('base64')}`
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const to = String(body.to ?? '').trim()
  const taskId = String(body.taskId ?? '').trim()
  if (!taskId || !/^\+[1-9]\d{7,14}$/.test(to)) return NextResponse.json({ error: 'Enter a valid prospect phone number in international format, for example +254700000000.' }, { status: 400 })

  // Security PR-D: authenticated, task-owned, quota-claimed. This
  // route previously placed paid Twilio calls with no auth at all.
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 })
  const service = createServiceClient()
  const { data: task } = await service.from('tasks').select('id, workspace_id, created_by, assigned_to').eq('id', taskId).maybeSingle()
  if (!task) return NextResponse.json({ error: 'Task not found.' }, { status: 404 })
  let workspaceId = typeof task.workspace_id === 'string' ? task.workspace_id : ''
  if (workspaceId) {
    const { data: membership } = await service.from('workspace_members').select('role').eq('workspace_id', workspaceId).eq('user_id', user.id).maybeSingle()
    if (!membership) return NextResponse.json({ error: 'You do not have access to this task.' }, { status: 403 })
  } else if (task.created_by !== user.id && task.assigned_to !== user.id) {
    return NextResponse.json({ error: 'You do not have access to this task.' }, { status: 403 })
  } else {
    const { data: membership } = await service.from('workspace_members').select('workspace_id').eq('user_id', user.id).limit(1).maybeSingle()
    workspaceId = membership?.workspace_id ?? ''
    if (!workspaceId) return NextResponse.json({ error: 'Select a workspace first.' }, { status: 400 })
  }

  const accountSid = process.env.TWILIO_ACCOUNT_SID
  const authToken = process.env.TWILIO_AUTH_TOKEN
  const from = process.env.TWILIO_PHONE_NUMBER
  if (!accountSid || !authToken || !from) return NextResponse.json({ error: 'Twilio is not configured. Add TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_PHONE_NUMBER.' }, { status: 503 })

  const configuredOrigin = process.env.V0_RUNTIME_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : '')
  const requestOrigin = request.nextUrl.origin
  const publicOrigin = configuredOrigin || (!/localhost|127\.0\.0\.1/.test(requestOrigin) ? requestOrigin : '')
  if (!publicOrigin || !/^https:\/\//.test(publicOrigin)) return NextResponse.json({ error: 'Twilio needs a public HTTPS callback URL. Configure V0_RUNTIME_URL, VERCEL_PROJECT_PRODUCTION_URL, or VERCEL_URL for this deployment.' }, { status: 503 })

  const claim = await claimProviderUsage(service, workspaceId, 'twilio')
  if (!claim.allowed) return claim.response

  try {
    const call = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Calls.json`, {
      method: 'POST',
      headers: { Authorization: twilioAuthHeader(), 'Content-Type': 'application/x-www-form-urlencoded' },
      // TimeLimit caps a single call at 5 minutes of paid minutes.
      body: new URLSearchParams({ To: to, From: from, Url: `${publicOrigin}/api/twilio/voice?taskId=${encodeURIComponent(taskId)}`, TimeLimit: '300' }),
      signal: AbortSignal.timeout(15000),
    })
    const result = await call.json().catch(() => ({}))
    if (!call.ok) return NextResponse.json({ error: result.message ?? 'Twilio could not start the call.', code: result.code }, { status: 502 })
    return NextResponse.json({ callSid: result.sid, status: result.status })
  } catch {
    return NextResponse.json({ error: 'Unable to reach Twilio.' }, { status: 502 })
  }
}
