import { NextRequest, NextResponse } from 'next/server'

function twilioAuthHeader() {
  const credentials = `${process.env.TWILIO_ACCOUNT_SID}:${process.env.TWILIO_AUTH_TOKEN}`
  return `Basic ${Buffer.from(credentials).toString('base64')}`
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const to = String(body.to ?? '').trim()
  const taskId = String(body.taskId ?? '').trim()
  if (!taskId || !/^\+[1-9]\d{7,14}$/.test(to)) return NextResponse.json({ error: 'Enter a valid prospect phone number in international format, for example +254700000000.' }, { status: 400 })
  const accountSid = process.env.TWILIO_ACCOUNT_SID
  const authToken = process.env.TWILIO_AUTH_TOKEN
  const from = process.env.TWILIO_PHONE_NUMBER
  if (!accountSid || !authToken || !from) return NextResponse.json({ error: 'Twilio is not configured. Add TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_PHONE_NUMBER.' }, { status: 503 })

  const configuredOrigin = process.env.V0_RUNTIME_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : '')
  const requestOrigin = request.nextUrl.origin
  const publicOrigin = configuredOrigin || (!/localhost|127\.0\.0\.1/.test(requestOrigin) ? requestOrigin : '')
  if (!publicOrigin || !/^https:\/\//.test(publicOrigin)) return NextResponse.json({ error: 'Twilio needs a public HTTPS callback URL. Configure V0_RUNTIME_URL, VERCEL_PROJECT_PRODUCTION_URL, or VERCEL_URL for this deployment.' }, { status: 503 })
  try {
    const call = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Calls.json`, { method: 'POST', headers: { Authorization: twilioAuthHeader(), 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ To: to, From: from, Url: `${publicOrigin}/api/twilio/voice?taskId=${encodeURIComponent(taskId)}` }) })
    const result = await call.json()
    if (!call.ok) return NextResponse.json({ error: result.message ?? 'Twilio could not start the call.', code: result.code }, { status: call.status === 401 ? 502 : 502 })
    return NextResponse.json({ callSid: result.sid, status: result.status })
  } catch {
    return NextResponse.json({ error: 'Unable to reach Twilio.' }, { status: 502 })
  }
}
