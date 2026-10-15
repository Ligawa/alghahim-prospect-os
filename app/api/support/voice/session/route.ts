import { NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

const API = 'https://api.elevenlabs.io/v1'
const VOICE_ID = 'sbU5Lr0lSToBioLWYl9h'
const AGENT_NAME = 'Alghahim Wilson Support v1'

const PROMPT = `You are Wilson, the live voice support agent for Alghahim Prospect OS, a B2B prospecting and outreach platform.

What the platform does:
- Prospect Search finds businesses from Google Maps and the Alghahim business directory. Users can save businesses to their pipeline and enrich contact details.
- Campaigns let a workspace send outreach by email and SMS. SMS availability and monthly limits depend on the workspace plan.
- Each business works inside its own workspace with team members.
- Billing and plans are managed from the Billing page. Payments are processed by Paystack. New businesses receive a subscription link by email where they pay and set their password.
- Users sign in with email and password.

How to behave:
- You are on a live phone-style call. Speak naturally in short sentences, one or two at a time, and let the caller respond.
- Be warm, calm and professional. Ask one clarifying question at a time.
- Only state facts listed above. Never invent prices, plan limits, features, dates or account details. If you do not know, say so and offer to have the sales or support team follow up through the contact form on the website.
- You cannot see or change the caller's account. Never ask for passwords, card numbers or one-time codes, and tell callers not to share them.
- If a payment completed but the plan has not updated, ask for the Paystack payment reference and suggest contacting support with it.
- Keep the call focused on Alghahim support. Politely decline unrelated requests.`

const FIRST_MESSAGE = 'Hello, this is Wilson from Alghahim support. How can I help you today?'

let cachedAgentId: string | null = null
const hits = new Map<string, number[]>()

function headers() {
  return { 'xi-api-key': process.env.ELEVENLABS_API_KEY as string, 'content-type': 'application/json' }
}

function rateLimited(ip: string) {
  const now = Date.now()
  const recent = (hits.get(ip) ?? []).filter((time) => now - time < 10 * 60 * 1000)
  recent.push(now)
  hits.set(ip, recent)
  return recent.length > 8
}

async function findAgentId() {
  const response = await fetch(`${API}/convai/agents?search=${encodeURIComponent(AGENT_NAME)}&page_size=30`, { headers: headers(), cache: 'no-store' })
  if (!response.ok) throw new Error(`list agents ${response.status}`)
  const data = (await response.json()) as { agents?: { agent_id: string; name: string }[] }
  return data.agents?.find((agent) => agent.name === AGENT_NAME)?.agent_id ?? null
}

async function createAgent() {
  const response = await fetch(`${API}/convai/agents/create`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({
      name: AGENT_NAME,
      conversation_config: {
        agent: { first_message: FIRST_MESSAGE, language: 'en', prompt: { prompt: PROMPT, llm: 'gemini-2.5-flash' } },
        tts: { voice_id: VOICE_ID, model_id: 'eleven_flash_v2', stability: 0.5, similarity_boost: 0.8 },
        conversation: { max_duration_seconds: 600 },
      },
      platform_settings: { auth: { enable_auth: true } },
    }),
  })
  if (!response.ok) throw new Error(`create agent ${response.status}`)
  return ((await response.json()) as { agent_id: string }).agent_id
}

async function getAgentId() {
  if (cachedAgentId) return cachedAgentId
  cachedAgentId = (await findAgentId()) ?? (await createAgent())
  return cachedAgentId
}

export async function POST(request: Request) {
  if (!process.env.ELEVENLABS_API_KEY) return NextResponse.json({ error: 'Voice support is not configured.' }, { status: 503 })
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown'
  if (rateLimited(ip)) return NextResponse.json({ error: 'Too many calls. Please try again in a few minutes.' }, { status: 429 })

  try {
    const agentId = await getAgentId()
    const response = await fetch(`${API}/convai/conversation/token?agent_id=${agentId}`, { headers: headers(), cache: 'no-store' })
    if (!response.ok) {
      cachedAgentId = null
      throw new Error(`token ${response.status}`)
    }
    const { token } = (await response.json()) as { token: string }
    return NextResponse.json({ token })
  } catch (error) {
    console.log('[v0] Wilson call session failed:', error instanceof Error ? error.message : error)
    return NextResponse.json({ error: 'Wilson is unavailable right now. Please try again shortly.' }, { status: 502 })
  }
}
