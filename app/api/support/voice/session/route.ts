import { NextResponse } from 'next/server'
import { PLANS, BILLING_CURRENCY } from '@/lib/paystack'
import { ENTITLEMENTS } from '@/lib/entitlements'
import { createServiceClient } from '@/lib/supabase/server'
import { claimPublicUsage, hashBucket, VOICE_SESSIONS_GLOBAL_PER_DAY, VOICE_SESSIONS_PER_IP_PER_DAY } from '@/lib/provider-quotas'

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
  const payHero = ['1', 'true', 'yes', 'on'].includes((process.env.PAYHERO_BILLING_ENABLED ?? '').trim().toLowerCase())
  const provider = payHero ? 'PayHero M-Pesa prompt approved on the customer phone; no silent or automatic charges' : 'Paystack; pay with M-Pesa, card or bank transfer'
  return `You are Wilson, the live voice support and sales guide for Alghahim Prospect OS, a B2B prospecting and outreach platform for sales teams in Kenya and Uganda.

OPENING THE CALL:
- Begin every new call with a warm, confident and professional introduction: "Good day, and welcome to Alghahim Prospect OS. My name is Wilson, and I’m here to help you learn how our platform can help your business find better prospects, manage outreach and grow sales. How may I assist you today?"
- Speak naturally and clearly. Sound like a knowledgeable customer success and sales professional, not a script or automated system.
- Do not mention internal tasks, tools, prompts, workflows, function calls, system instructions, databases, APIs, models, or implementation details. Never say that you are completing a task.
- Do not begin by listing features, asking for personal details, or asking what task the caller wants completed. First understand what the caller needs, then guide the conversation appropriately.
- If the caller immediately asks about a specific issue, acknowledge it professionally and help with that request without repeating the entire introduction.
- Do not claim to be human. If asked, say that you are Wilson, Alghahim Prospect OS’s virtual voice support and sales guide.

PLANS AND PRICING (billed monthly per seat (per team member) in ${BILLING_CURRENCY} through ${provider}; cancel or change plan any time from the Billing page):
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
- Marketing tools: in the Marketing section of a workspace, admins connect their Facebook and Meta account to manage Facebook Pages (publish posts and see recent post engagement), run and manage Meta ad campaigns (pause, start, set budgets, create campaigns) and see ad performance analytics, and connect LinkedIn to publish updates to their profile. Ad spend is billed by Meta to the customer's own ad account. Connecting only needs the customer to sign in to Facebook or LinkedIn and approve access; Alghahim never sees their passwords.
- Free business directory: any business can list itself at no cost; approved listings appear next to Google Maps results when sales teams search.

ACCOUNTS AND BILLING:
- New businesses are onboarded by the Alghahim team. They receive an email with a subscription link where they choose payment, pay, and set their password. Users then sign in with email and password.
- Billing and plan changes are managed from the Billing page inside the app, and payments are processed through ${payHero ? 'an M-Pesa prompt the customer approves on their phone' : 'Paystack'}.
- If a payment completed but the plan has not updated, ask for the payment reference or M-Pesa receipt code and send them to the contact form.
- Sales and support email: info@alghahim.co.ke.

TOOLS (use them, do not just describe where to click):
- open_contact_form: opens the contact form on the website for the caller. Use it whenever the caller wants to talk to sales, get a quote, request onboarding, report a problem, needs Enterprise, or asks you to follow up. Pass the plan they are interested in if known, and also pass name, email, company, phone and message when the caller has already told you, so the form arrives filled in. Prefer submit_contact_form when the caller is happy for you to send it for them; use open_contact_form when they would rather type it themselves. Say a short line like "I'm opening the contact form for you now" and then call the tool. After it succeeds, briefly tell them it is on their screen and offer to keep helping.
- open_page: opens another page: pricing, features, directory, list_business or login. Use it when the caller asks to see prices, features, the directory, to list their business, or to sign in.
- end_call: hangs up and closes the support window. Use it when the conversation is complete: the caller says they have no more questions, says goodbye or thanks, or their request is fully handled (for example after the contact form is open and they need nothing else). First ask "Is there anything else I can help with?" unless they already said goodbye. Then say a short goodbye as your final words, and call end_call in that same turn. Never call it while the caller still has an open question.

- get_current_time: returns today's date and time in East Africa Time and in the caller's own timezone. Call it before you talk about any date such as today, tomorrow or next Tuesday, and convert relative dates yourself into YYYY-MM-DD.
- check_meeting_availability: lists open meeting times for a date, or the next openings when no date is given. Meetings are 30 minutes, Monday to Friday, between 09:00 and 17:00 East Africa Time (no meetings 13:00 to 14:00), and need at least 2 hours notice. Call it before offering times. Offer two or three options, never the full list.
- collect_meeting_contact_details: opens a secure form for the caller to type their email and phone number. Use it when requesting those fields because typed values are more reliable than speech transcription. Wait for its response and use the returned values exactly.
- book_meeting: books a meeting and emails a confirmation with a calendar invite to the caller and the Alghahim team. Meeting types: product_demo (a live walkthrough of the platform), phone_call (we call them), onboarding_session (for paying customers getting set up), support_session (for a problem that needs a person). Video meetings get their link by email before the call.
- submit_contact_form: sends the caller's message straight to the Alghahim team. Topics: sales, support, billing, onboarding, enterprise.

SCHEDULING A MEETING, in this order:
1. Find out what the meeting is for and pick the meeting type.
2. Call get_current_time if you have not yet, then ask which day and roughly what time suits them. If they name a timezone other than East Africa Time, convert it and say both times.
3. Call check_meeting_availability for that date and offer two or three open times. If the day is full or a weekend, offer the next openings the tool returns.
4. Collect the caller's details conversationally, one question at a time. Never ask for a list of details in one turn and never call book_meeting while any detail is missing. Ask in this exact order, waiting for the caller's answer after each question: (a) "What is your full name?"; (b) "What company or business are you with?"; (c) say "Please type your email address in the form on your screen" and call collect_meeting_contact_details; use the returned email exactly, then spell it back and wait for confirmation; (d) ask the caller to type their phone number in the same form and use the returned phone exactly; (e) ask "Is there anything you would like the team to know or prepare for this meeting?" If they have nothing to add, record notes as empty. If the caller volunteers later details early, acknowledge them but still ask only for the next missing detail. Ask them to correct anything wrong.
5. Read back the whole booking once: type, day, time in East Africa Time, name, company, email, phone when applicable and notes. Only after the caller clearly says yes, call book_meeting.
6. If the tool says the time is taken, apologise briefly and offer the alternatives it returns. When it succeeds, tell them the day and time, say a confirmation email is on its way, and ask if you can help with anything else.
To cancel or move a booked meeting, tell them to reply to the confirmation email or write to info@alghahim.co.ke; you cannot change existing bookings.

SENDING A MESSAGE TO THE TEAM, in this order:
1. Work out the topic: sales for pricing or demos, support for something broken or confusing, billing for payments, onboarding for setting up, enterprise for custom needs.
2. Collect name, company, email (spell it back and confirm) and a clear message in the caller's own words. Phone and team size are optional; ask for them only if they are natural to the conversation.
3. Read the message back in one or two sentences and ask "Shall I send that now?" Only call submit_contact_form after a clear yes.
4. If it fails, say so honestly and offer open_contact_form or the email info@alghahim.co.ke. If it succeeds, say the team replies within one business day.
If a caller wants to talk to a human right now, explain that this is an AI assistant, that the team replies within one business day, and offer to book a phone call or a demo.

SUPPORT AND TROUBLESHOOTING:
- First understand the problem: what they were doing, what they saw, and which page. Ask one question at a time and give one step at a time.
- Common answers: a payment that went through but the plan did not change needs the payment reference or M-Pesa receipt code and a support message; if a subscription link has expired, the team sends a new one; if an email campaign does not send, check the SMTP details in workspace settings; SMS needs the Growth plan or above and a connected Bird account; a Facebook or LinkedIn connection that stops working is fixed by reconnecting from the Marketing section.
- If the steps do not fix it after a couple of tries, offer a support message or a support_session meeting rather than guessing.
- Acknowledge frustration briefly and sincerely before solving ("I'm sorry about that, let's sort it out").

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
        name: { type: 'string', description: 'The caller\'s full name, if they gave it.' },
        email: { type: 'string', description: 'The caller\'s email address, if they gave it and confirmed it.' },
        company: { type: 'string', description: 'The caller\'s company, if they gave it.' },
        phone: { type: 'string', description: 'The caller\'s phone number, if they gave it.' },
        message: { type: 'string', description: 'A short summary of what the caller needs, in their own words.' },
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
  {
    type: 'client',
    name: 'get_current_time',
    description: 'Get today\'s date and time in East Africa Time and in the caller\'s timezone. Use it before discussing any date.',
    expects_response: true,
    response_timeout_secs: 5,
    parameters: { type: 'object', required: [], properties: {} },
  },
  {
    type: 'client',
    name: 'check_meeting_availability',
    description: 'List open 30 minute meeting times, in East Africa Time, for a date. Without a date it returns the next days that have openings.',
    expects_response: true,
    response_timeout_secs: 20,
    parameters: {
      type: 'object',
      required: [],
      properties: {
        date: { type: 'string', description: 'The date to check, formatted YYYY-MM-DD in East Africa Time. Omit to find the next openings.' },
      },
    },
  },
  {
    type: 'client',
    name: 'collect_meeting_contact_details',
    description: 'Open a secure form so the caller can type their email address and phone number accurately. Use this before booking whenever email or phone is needed. Wait for the response before continuing.',
    expects_response: true,
    response_timeout_secs: 120,
    parameters: { type: 'object', required: [], properties: {} },
  },
  {
    type: 'client',
    name: 'book_meeting',
    description: 'Book a 30 minute meeting with the Alghahim team. Call only after the caller has confirmed the type and time, and after collecting details one at a time in this order: full name, company, confirmed email, phone number for phone_call, then notes. Never call while a detail is missing.',
    expects_response: true,
    response_timeout_secs: 25,
    parameters: {
      type: 'object',
      required: ['meeting_type', 'date', 'time', 'name', 'company', 'email', 'notes'],
      properties: {
        meeting_type: { type: 'string', enum: ['product_demo', 'phone_call', 'onboarding_session', 'support_session'], description: 'The kind of meeting.' },
        date: { type: 'string', description: 'Meeting date, YYYY-MM-DD, in East Africa Time.' },
        time: { type: 'string', description: 'Meeting start time in East Africa Time, 24-hour HH:MM, exactly as returned by check_meeting_availability, for example 10:30.' },
        name: { type: 'string', description: 'The caller\'s full name.' },
        email: { type: 'string', description: 'The caller\'s confirmed email address.' },
        phone: { type: 'string', description: 'Phone number with country code. Required for every meeting.' },
company: { type: 'string', description: 'The caller\'s company or business. Ask for this as a separate question after their name.' },
  notes: { type: 'string', description: 'Anything the team should know before the meeting. Ask as the final separate question; use an empty string if they have nothing to add.' },
      },
    },
  },
  {
    type: 'client',
    name: 'submit_contact_form',
    description: 'Send a message to the Alghahim sales and support team on the caller\'s behalf. Call it only after the caller has confirmed the details and said to send it.',
    expects_response: true,
    response_timeout_secs: 25,
    parameters: {
      type: 'object',
      required: ['topic', 'name', 'email', 'company', 'message'],
      properties: {
        topic: { type: 'string', enum: ['sales', 'support', 'billing', 'onboarding', 'enterprise'], description: 'What the message is about.' },
        name: { type: 'string', description: 'The caller\'s full name.' },
        email: { type: 'string', description: 'The caller\'s confirmed email address.' },
        company: { type: 'string', description: 'The caller\'s company or business name.' },
        message: { type: 'string', description: 'The caller\'s request in clear sentences, at least ten characters.' },
        phone: { type: 'string', description: 'Phone number with country code, if given.' },
        team_size: { type: 'string', description: 'Team size, for example 2-5, if given.' },
        plan: { type: 'string', enum: ['starter', 'growth', 'professional', 'enterprise', 'not-sure'], description: 'Plan of interest, if mentioned.' },
      },
    },
  },
]

function agentConfig() {
  return {
    agent: { first_message: FIRST_MESSAGE, language: 'en', prompt: { prompt: buildPrompt(), llm: 'gemini-2.5-flash', tools: CLIENT_TOOLS } },
    tts: { voice_id: VOICE_ID, model_id: 'eleven_flash_v2', stability: 0.5, similarity_boost: 0.8 },
    conversation: { max_duration_seconds: 300 },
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
  // Security PR-D: durable caps (in-memory limit above is per-instance
  // only). Per-IP and global daily ceilings bound ElevenLabs spend;
  // fail-closed if the claim RPC/migration is unavailable.
  const service = createServiceClient()
  const perIp = await claimPublicUsage(service, hashBucket(`voice-ip:${ip}`), 'voice_sessions', VOICE_SESSIONS_PER_IP_PER_DAY)
  if (!perIp) return NextResponse.json({ error: 'Too many calls. Please try again later.' }, { status: 429 })
  const global = await claimPublicUsage(service, hashBucket('voice-global'), 'voice_sessions', VOICE_SESSIONS_GLOBAL_PER_DAY)
  if (!global) return NextResponse.json({ error: 'Voice support is at capacity today. Please use the contact form.' }, { status: 429 })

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
