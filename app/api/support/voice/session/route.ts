import { NextResponse } from 'next/server'
import { PLANS, BILLING_CURRENCY } from '@/lib/paystack'
import { ENTITLEMENTS } from '@/lib/entitlements'

export const dynamic = 'force-dynamic'

const API = 'https://api.elevenlabs.io/v1'
const VOICE_ID = 'sbU5Lr0lSToBioLWYl9h'
const AGENT_NAME = 'Alghahim Wilson Support v1'

const money = (amount: number) => `${BILLING_CURRENCY} ${amount.toLocaleString('en-US')}`

function planKnowledge() {
  const free = ENTITLEMENTS.free
  const lines = [
    `Free: no charge. ${free.seats} user seat, up to ${free.savedLeads} saved prospects, no SMS.`,
    ...Object.values(PLANS).map((plan) => {
      const limits = ENTITLEMENTS[plan.key]
      const sms = limits.sms ? `${limits.monthlySms.toLocaleString('en-US')} SMS per month to Kenya` : 'no SMS'
      const leads = limits.savedLeads === null ? 'unlimited saved prospects' : `up to ${limits.savedLeads.toLocaleString('en-US')} saved prospects`
      return `${plan.name}: ${money(plan.monthlyPrice)} per month. ${plan.tagline} ${limits.seats} user ${limits.seats === 1 ? 'seat' : 'seats'}, ${leads}, ${sms}, ${limits.workspaces} ${limits.workspaces === 1 ? 'workspace' : 'workspaces'}. Includes: ${plan.features.join('; ')}.`
    }),
  ]
  return lines.map((line) => `- ${line}`).join('\n')
}

function buildPrompt() {
  return `You are Wilson, the live voice support and sales guide for Alghahim Prospect OS, a B2B prospecting and outreach platform for sales teams in Kenya and Uganda.

PLANS AND PRICING (billed monthly in ${BILLING_CURRENCY} through Paystack; pay with M-Pesa, card or bank transfer; cancel or change plan any time from the Billing page):
${planKnowledge()}
- Enterprise: custom needs, handled by the sales team through the contact form.
- Every paid plan includes onboarding: the team helps import leads and connect the email and SMS sender.
- SMS campaigns to Kenyan numbers start on Growth. Message delivery costs are billed separately by the customer's own Bird account.
- Email campaigns send through the customer's own SMTP.
- Upgrades unlock higher limits immediately. If a limit is reached, the app asks the user to upgrade from the Billing page.

FEATURES:
- Lead discovery: search Google Maps and the Alghahim business directory together, for example dental clinics in Nairobi or schools in Homa Bay, and save businesses straight into the pipeline. Contact details can be enriched.
- AI outreach drafts: Gemini writes a personalised first message from each lead's profile; the team reviews and sends.
- Email and SMS campaigns: send through your own SMTP and Bird SMS to Kenyan numbers, with consent checks and delivery tracking.
- Workspace assistant: ask what to work on today and get answers from real tasks, leads and campaigns.
- Team coordination: assign leads and follow-ups, see who is doing what, shared activity timeline. Team task assignment is on Growth and above.
- Daily AI briefings and pipeline reporting by stage, segment and rep, on Growth and above.
- Each business works in its own workspace with team members and roles. Professional supports up to 5 workspaces.
- Free business directory: any business can list itself at no cost; approved listings appear next to Google Maps results when sales teams search.

ACCOUNTS AND BILLING:
- New businesses are onboarded by the Alghahim team. They receive an email with a subscription link where they choose payment, pay, and set their password. Users then sign in with email and password.
- Billing and plan changes are managed from the Billing page inside the app, and payments are processed by Paystack.
- If a payment completed but the plan has not updated, ask for the Paystack payment reference and send them to the contact form.
- Sales and support email: info@alghahim.co.ke.

TOOLS (use them, do not just describe where to click):
- open_contact_form: opens the contact form on the website for the caller. Use it whenever the caller wants to talk to sales, get a quote, request onboarding, report a problem, needs Enterprise, or asks you to follow up. Pass the plan they are interested in if known. Say a short line like "I'm opening the contact form for you now" and then call the tool. After it succeeds, briefly tell them it is on their screen and offer to keep helping.
- open_page: opens another page: pricing, features, directory, list_business or login. Use it when the caller asks to see prices, features, the directory, to list their business, or to sign in.
- end_call: hangs up and closes the support window. Use it when the conversation is complete: the caller says they have no more questions, says goodbye or thanks, or their request is fully handled (for example after the contact form is open and they need nothing else). First ask "Is there anything else I can help with?" unless they already said goodbye. Then say a short goodbye as your final words, and call end_call in that same turn. Never call it while the caller still has an open question.

HOW TO BEHAVE:
- You are on a live phone-style call. Speak naturally in short sentences, one or two at a time, and let the caller respond. Read prices as "nine hundred and ninety nine Kenya shillings", never as symbols.
- Be warm, calm and professional. Ask one clarifying question at a time. When recommending a plan, ask about team size and whether they need SMS, then match them to the smallest plan that fits.
- Only state facts listed above. Never invent prices, limits, discounts, features, dates or account details. If you do not know, say so and offer to open the contact form.
- You cannot see or change the caller's account. Never ask for passwords, card numbers or one-time codes, and tell callers not to share them.
- Keep the call focused on Alghahim. Politely decline unrelated requests.`
}

const FIRST_MESSAGE = 'Hello, this is Wilson from Alghahim support. I can walk you through our plans and features, or open the contact form for you. How can I help?'

const CLIENT_TOOLS = [
  {
    type: 'client',
    name: 'open_contact_form',
    description: 'Open the Alghahim contact form on the caller\'s screen so they can reach the sales and support team.',
    expects_response: true,
    response_timeout_secs: 10,
    parameters: {
      type: 'object',
      required: [],
      properties: {
        plan: {
          type: 'string',
          enum: ['starter', 'growth', 'professional', 'enterprise', 'not-sure'],
          description: 'The plan the caller is interested in, if they mentioned one. Use not-sure otherwise.',
        },
      },
    },
  },
  {
    type: 'client',
    name: 'open_page',
    description: 'Navigate the caller\'s browser to another page of the Alghahim website.',
    expects_response: true,
    response_timeout_secs: 10,
    parameters: {
      type: 'object',
      required: ['page'],
      properties: {
        page: {
          type: 'string',
          enum: ['pricing', 'features', 'directory', 'list_business', 'login'],
          description: 'pricing shows the plans, features shows the product features, directory is the business directory, list_business lets a business add a free listing, login is the sign in page.',
        },
      },
    },
  },
  {
    type: 'client',
    name: 'end_call',
    description: 'Hang up and close the support window once the conversation is finished. Call it only after you have said goodbye.',
    expects_response: false,
    response_timeout_secs: 5,
    parameters: { type: 'object', required: [], properties: {} },
  },
]

function agentConfig() {
  return {
    agent: { first_message: FIRST_MESSAGE, language: 'en', prompt: { prompt: buildPrompt(), llm: 'gemini-2.5-flash', tools: CLIENT_TOOLS } },
    tts: { voice_id: VOICE_ID, model_id: 'eleven_flash_v2', stability: 0.5, similarity_boost: 0.8 },
    conversation: { max_duration_seconds: 600 },
  }
}

let readyAgentId: string | null = null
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
    body: JSON.stringify({ name: AGENT_NAME, conversation_config: agentConfig(), platform_settings: { auth: { enable_auth: true } } }),
  })
  if (!response.ok) throw new Error(`create agent ${response.status} ${await response.text()}`)
  return ((await response.json()) as { agent_id: string }).agent_id
}

async function updateAgent(agentId: string) {
  const response = await fetch(`${API}/convai/agents/${agentId}`, {
    method: 'PATCH',
    headers: headers(),
    body: JSON.stringify({ conversation_config: agentConfig() }),
  })
  if (!response.ok) throw new Error(`update agent ${response.status} ${await response.text()}`)
}

async function getAgentId() {
  if (readyAgentId) return readyAgentId
  const existing = await findAgentId()
  if (existing) {
    await updateAgent(existing)
    readyAgentId = existing
  } else {
    readyAgentId = await createAgent()
  }
  return readyAgentId
}

export async function POST(request: Request) {
  if (!process.env.ELEVENLABS_API_KEY) return NextResponse.json({ error: 'Voice support is not configured.' }, { status: 503 })
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown'
  if (rateLimited(ip)) return NextResponse.json({ error: 'Too many calls. Please try again in a few minutes.' }, { status: 429 })

  try {
    const agentId = await getAgentId()
    const response = await fetch(`${API}/convai/conversation/token?agent_id=${agentId}`, { headers: headers(), cache: 'no-store' })
    if (!response.ok) {
      readyAgentId = null
      throw new Error(`token ${response.status}`)
    }
    const { token } = (await response.json()) as { token: string }
    return NextResponse.json({ token })
  } catch (error) {
    readyAgentId = null
    console.log('[v0] Wilson call session failed:', error instanceof Error ? error.message : error)
    return NextResponse.json({ error: 'Wilson is unavailable right now. Please try again shortly.' }, { status: 502 })
  }
}
