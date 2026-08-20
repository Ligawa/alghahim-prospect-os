import { google } from '@ai-sdk/google'
import { generateText } from 'ai'
import { NextResponse } from 'next/server'

export async function POST(request: Request) {
  try {
    const body = await request.json()
    const workspace = body.workspace && typeof body.workspace === 'object' ? body.workspace : {}
    const compact = (value: unknown) => JSON.stringify(value).slice(0, 12000)
    const leads = Array.isArray(body.leads) ? body.leads.slice(0, 15) : []
    const tasks = Array.isArray(body.tasks) ? body.tasks.slice(0, 15) : []
    const drafts = Array.isArray(body.drafts) ? body.drafts.slice(0, 10) : []
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 25000)
    const { text } = await generateText({
      model: google('gemini-2.5-flash'),
      temperature: 0.2,
      abortSignal: controller.signal,
      system: 'You are a marketing operations strategist. Return ONLY valid JSON, with no Markdown, no asterisks, and no headings. Shape: {"title":string,"summary":string,"actionItems":[{"title":string,"description":string,"priority":"high"|"medium"|"low","dueDate":"YYYY-MM-DD"|null,"leadId":string|null,"action":"draft"|"follow_up"|"enrich"|"review","contact":"email"|"phone"|"none"}],"sections":[{"title":string,"items":[{"text":string,"leadId":string|null,"action":"draft"|"follow_up"|"enrich"|"review","contact":"email"|"phone"|"none"}]}]}. Use only supplied facts. Never invent contact details, performance numbers, or company claims. Only recommend outreach when the supplied lead has a real email or phone; otherwise use action enrich and contact none. Keep each item concise and practical.',
      prompt: `Create the daily briefing for ${new Date().toISOString().slice(0, 10)} using this company workspace context and live CRM data. Workspace: ${compact(workspace)}. Prospects: ${compact(leads)}. Open tasks: ${compact(tasks)}. Existing drafts: ${compact(drafts)}. Prioritize real records and explain what the team should do today.`,
    })
    let briefing: { title: string; summary: string; actionItems?: Array<{ title: string; description: string; priority: string; dueDate: string | null; leadId: string | null; action: string; contact: string }>; sections: Array<{ title: string; items: Array<{ text: string; leadId: string | null; action: string; contact: string }> }> }
    try { briefing = JSON.parse(text.replace(/```(?:json)?/gi, '').replace(/```/g, '').trim()) } catch { return NextResponse.json({ error: 'The briefing could not be formatted. Please try again.' }, { status: 502 }) }
    const validLeadIds = new Set(leads.map((lead: { id?: string }) => lead.id).filter(Boolean))
    const clean = { ...briefing, title: String(briefing.title ?? 'Daily briefing').replace(/[*#_`]/g, ''), summary: String(briefing.summary ?? 'Review the highest-priority work in your pipeline today.').replace(/[*#_`]/g, ''), actionItems: (Array.isArray(briefing.actionItems) ? briefing.actionItems : []).filter((item) => !item.leadId || validLeadIds.has(item.leadId)).slice(0, 12).map((item) => ({ ...item, title: String(item.title ?? 'Review this opportunity').replace(/[*#_`]/g, ''), description: String(item.description ?? '').replace(/[*#_`]/g, '') })), sections: (Array.isArray(briefing.sections) ? briefing.sections : []).map((section) => ({ ...section, title: String(section.title ?? 'Priority actions').replace(/[*#_`]/g, ''), items: (Array.isArray(section.items) ? section.items : []).map((item) => ({ ...item, text: String(item.text ?? '').replace(/[*#_`]/g, '') })) })) }
    clearTimeout(timeout)
    return NextResponse.json({ briefing: clean, model: 'gemini-2.5-flash' })
  } catch (error) {
    clearTimeout(timeout)
    console.error('[v0] briefing generation failed', error)
    return NextResponse.json({ error: 'Briefing generation is temporarily unavailable.' }, { status: 500 })
  }
}
