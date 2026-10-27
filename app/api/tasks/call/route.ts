import { getToken } from '@vercel/connect'
import { NextRequest, NextResponse } from 'next/server'

const CONNECTOR_UID = 'twilio/automated-calling'

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const to = String(body.to ?? '').trim()
  const taskId = String(body.taskId ?? '').trim()
  if (!taskId || !/^\+[1-9]\d{7,14}$/.test(to)) return NextResponse.json({ error: 'Enter a valid prospect phone number in international format, for example +254700000000.' }, { status: 400 })
  try {
    const token = await getToken(CONNECTOR_UID, { subject: { type: 'app' }, scopes: ['calls:write'] })
    const response = await fetch('https://api.twilio.com/2010-04-01/Accounts.json', { headers: { Authorization: `Bearer ${token}` } })
    if (!response.ok) return NextResponse.json({ error: 'Twilio authorization is unavailable. Reconnect the Automated calling connector.' }, { status: 502 })
    const account = await response.json()
    const accountSid = account.accounts?.[0]?.sid
    if (!accountSid) return NextResponse.json({ error: 'Twilio did not return an account.' }, { status: 502 })
    const call = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Calls.json`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ To: to, From: String(body.from ?? ''), Url: String(body.url ?? 'https://demo.twilio.com/docs/voice.xml') }) })
    const result = await call.json()
    if (!call.ok) return NextResponse.json({ error: result.message ?? 'Twilio could not start the call.' }, { status: 502 })
    return NextResponse.json({ callSid: result.sid, status: result.status })
  } catch {
    return NextResponse.json({ error: 'Connect authorization is required before placing calls.' }, { status: 401 })
  }
}
