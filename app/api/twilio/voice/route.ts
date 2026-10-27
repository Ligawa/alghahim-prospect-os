import { NextRequest, NextResponse } from 'next/server'

const xml = (value: string) => value.replace(/[<>&'\"]/g, (character) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '\"': '&quot;' })[character] ?? character)
const response = (twiml: string) => new NextResponse(`<Response>${twiml}</Response>`, { headers: { 'Content-Type': 'text/xml; charset=utf-8' } })

export async function POST(request: NextRequest) {
  const form = await request.formData()
  const speech = String(form.get('SpeechResult') ?? '').trim()
  const count = Number(form.get('CallStatus') ? 0 : 1)
  const publicOrigin = process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : request.nextUrl.origin
  if (!speech) {
    return response(`<Gather input="speech" action="${publicOrigin}/api/twilio/voice" method="POST" speechTimeout="auto" language="en-US"><Say voice="alice">Hello, this is Alghahim. We are calling to discuss a software solutions services partnership. Is now a good time to talk?</Say></Gather><Say voice="alice">I did not hear a response. We will try again later. Goodbye.</Say>`)
  }
  const normalized = speech.toLowerCase()
  const reply = normalized.includes('yes') || normalized.includes('good') || normalized.includes('okay') || normalized.includes('sure')
    ? 'Great. We help organizations improve their operations with practical software solutions and implementation support. What is the biggest technology challenge your team is facing right now?'
    : normalized.includes('no') || normalized.includes('busy') || normalized.includes('later')
      ? 'Understood. What day and time would work better for a short follow-up call?'
      : 'Thank you for sharing that. Our solutions team can review your needs and suggest a practical next step. Would you be open to a short follow-up conversation?'
  return response(`<Gather input="speech" action="${publicOrigin}/api/twilio/voice" method="POST" speechTimeout="auto" language="en-US"><Say voice="alice">${xml(reply)}</Say></Gather><Say voice="alice">Thank you for your time. Goodbye.</Say>`)
}
