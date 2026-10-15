import { NextResponse } from 'next/server'

const VOICE_ID = 'sbU5Lr0lSToBioLWYl9h'
const MODEL_ID = 'eleven_multilingual_v2'

function supportReply(message: string) {
  const text = message.toLowerCase()
  if (text.includes('price') || text.includes('plan') || text.includes('billing')) return 'I can help with plans and billing. Open the Billing page to compare your package, usage and payment status, or contact our sales team for help choosing a plan.'
  if (text.includes('paystack') || text.includes('payment')) return 'For Paystack payments, use the subscription link sent to your email. If payment completed but your plan has not updated, please contact support with the payment reference.'
  if (text.includes('prospect') || text.includes('lead') || text.includes('search')) return 'Use Prospect Search to find businesses from Google Maps and the Alghahim directory. You can save matching businesses into your pipeline and enrich their contact details.'
  if (text.includes('campaign') || text.includes('sms') || text.includes('email')) return 'You can create campaigns from a workspace. SMS availability and monthly limits depend on your plan, while email campaigns use the workspace email settings.'
  if (text.includes('password') || text.includes('login') || text.includes('sign in')) return 'You can sign in with your email and password. If you received a subscription link, finish setting your password there before signing in.'
  return 'I am Wilson from Alghahim support. I can help with your workspace, prospect search, campaigns, plans and billing. Tell me a little more about what you need.'
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null)
  const message = typeof body?.message === 'string' ? body.message.trim().slice(0, 500) : ''
  if (!message) return NextResponse.json({ error: 'A message is required.' }, { status: 400 })
  if (!process.env.ELEVENLABS_API_KEY) return NextResponse.json({ error: 'Voice support is not configured.' }, { status: 503 })

  const reply = supportReply(message)
  const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${VOICE_ID}`, {
    method: 'POST',
    headers: {
      accept: 'audio/mpeg',
      'content-type': 'application/json',
      'xi-api-key': process.env.ELEVENLABS_API_KEY,
    },
    body: JSON.stringify({ text: reply, model_id: MODEL_ID, voice_settings: { stability: 0.5, similarity_boost: 0.8 } }),
  })
  if (!response.ok) return NextResponse.json({ error: 'Wilson could not respond right now.' }, { status: 502 })
  return new Response(response.body, { headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store', 'X-Support-Reply': encodeURIComponent(reply) } })
}

export async function GET() {
  return NextResponse.json({ configured: Boolean(process.env.ELEVENLABS_API_KEY), voice: 'Wilson Voice 1' })
}
