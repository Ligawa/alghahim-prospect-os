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

  const escapeXml = (value: string) => value.replace(/[<>&'\"]/g, (character) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '\"': '&quot;' })[character] ?? character)
  const message = String(body.message ?? 'Hello, this is Alghahim calling to discuss a software solutions services partnership. Please stay on the line so we can connect you with our team.')
  const twiml = `<Response><Say voice="alice" language="en-US">${escapeXml(message)}</Say><Pause length="1"/><Say voice="alice" language="en-US">Thank you for your time. Goodbye.</Say></Response>`

  try {
    const call = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Calls.json`, { method: 'POST', headers: { Authorization: twilioAuthHeader(), 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ To: to, From: from, Twiml: twiml }) })
    const result = await call.json()
    if (!call.ok) return NextResponse.json({ error: result.message ?? 'Twilio could not start the call.', code: result.code }, { status: call.status === 401 ? 502 : 502 })
    return NextResponse.json({ callSid: result.sid, status: result.status })
  } catch {
    return NextResponse.json({ error: 'Unable to reach Twilio.' }, { status: 502 })
  }
}
