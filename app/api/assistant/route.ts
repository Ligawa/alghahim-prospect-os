import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { convertToModelMessages, streamText, type UIMessage } from 'ai'
import { createServerClient } from '@/lib/supabase/server'

export const maxDuration = 30

export async function POST(request: Request) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return new Response('Unauthorized', { status: 401 })

  const { messages }: { messages: UIMessage[] } = await request.json()
  const [tasks, leads, outcomes, campaigns] = await Promise.all([
    supabase.from('tasks').select('title, status, priority, due_at').or(`assigned_to.eq.${user.id},created_by.eq.${user.id}`).not('status', 'in', '(done,completed)').limit(20),
    supabase.from('saved_leads').select('company, industry, location, status').eq('user_id', user.id).limit(100),
    supabase.from('lead_outcomes').select('stage, deal_value, next_action, next_action_at').eq('user_id', user.id).limit(100),
    supabase.from('campaigns').select('name, status').eq('user_id', user.id).limit(20),
  ])

  const failedQuery = [tasks, leads, outcomes, campaigns].find(query => query.error)
  if (failedQuery?.error) return Response.json({ error: 'Unable to load workspace context.' }, { status: 500 })
  const apiKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY
  if (!apiKey) return Response.json({ error: 'Gemini is not configured.' }, { status: 503 })
  const context = JSON.stringify({ tasks: tasks.data ?? [], leads: leads.data ?? [], outcomes: outcomes.data ?? [], campaigns: campaigns.data ?? [] })
  const google = createGoogleGenerativeAI({ apiKey })
  try {
    const result = streamText({
      model: google(process.env.GEMINI_MODEL ?? 'gemini-3.8-flash'),
      system: `You are the Prospect OS revenue operations assistant. Answer from the workspace snapshot below. Be concise, specific, and action-oriented. Format replies as readable Markdown: use short paragraphs, headings, and bullet lists when useful; use **bold** only for important labels. Never return raw JSON, markdown tables, or excessive symbols. Never invent records, metrics, people, or events. If information is missing, say so. When recommending work, prioritize overdue tasks, qualified opportunities, replies, and consent-safe outreach. Workspace snapshot: ${context}`,
      messages: await convertToModelMessages(messages),
    })
    return result.toUIMessageStreamResponse({ originalMessages: messages })
  } catch (error) {
    console.error('[v0] Assistant request failed:', error)
    return Response.json({ error: 'The Gemini assistant could not respond.' }, { status: 502 })
  }
}
