import { google } from '@ai-sdk/google'
import { generateText } from 'ai'
import { NextResponse } from 'next/server'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { getWorkspaceEntitlements, upgradeRequired } from '@/lib/entitlements'
import { claimProviderUsage } from '@/lib/provider-quotas'

export async function POST(request: Request) {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 25000)
  try {
    const body = await request.json()
    const workspace = body.workspace && typeof body.workspace === 'object' ? body.workspace : {}
    const workspaceId = typeof workspace.id === 'string' ? workspace.id : ''
    const supabase = await createServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 })
    if (!workspaceId) return NextResponse.json({ error: 'Select a workspace first.' }, { status: 400 })
    const service = createServiceClient()
    const { data: membership } = await service.from('workspace_members').select('role').eq('workspace_id', workspaceId).eq('user_id', user.id).maybeSingle()
    if (!membership) return NextResponse.json({ error: 'You are not a member of this workspace.' }, { status: 403 })
    if (!(await getWorkspaceEntitlements(service, workspaceId)).briefings) return upgradeRequired('Daily AI briefings are available on Growth and Professional.')
    const claim = await claimProviderUsage(service, workspaceId, 'ai')
    if (!claim.allowed) return claim.response
    const compact = (value: unknown) => JSON.stringify(value ?? null).slice(0, 6000)
    const leads = Array.isArray(body.leads) ? body.leads.slice(0, 15) : []
    const tasks = Array.isArray(body.tasks) ? body.tasks.slice(0, 15) : []
    const drafts = Array.isArray(body.drafts) ? body.drafts.slice(0, 10) : []
    const { text } = await generateText({
      model: google('gemini-3.6-flash'),
      temperature: 0.2,
      maxOutputTokens: 2000,
      abortSignal: controller.signal,
      system: 'You are a marketing operations strategist. Return ONLY valid JSON, with no Markdown, no asterisks, and no headings. Shape: {"title":string,"summary":string,"actionItems":[{"title":string,"description":string,"priority":"high"|"medium"|"low","dueDate":"YYYY-MM-DD"|null,"leadId":string|null,"action":"draft"|"follow_up"|"enrich"|"review","contact":"email"|"phone"|"none"}],"sections":[{"title":string,"items":[{"text":string,"leadId":string|null,"action":"draft"|"follow_up"|"enrich"|"review","contact":"email"|"phone"|"none"}]}]}. Use only supplied facts. Never invent contact details, performance numbers, or company claims. Only recommend outreach when the supplied lead has a real email or phone; otherwise use action enrich and contact none. Keep each item concise and practical.',
      prompt: `Create the daily briefing for ${new Date().toISOString().slice(0, 10)} using this company workspace context and live CRM data. Workspace: ${compact(workspace)}. Prospects: ${compact(leads)}. Open tasks: ${compact(tasks)}. Existing drafts: ${compact(drafts)}. Prioritize real records and explain what the team should do today.`,
    })
    let briefing: { title: string; summary: string; actionItems?: Array<{ title: string; description: string; priority: string; dueDate: string | null; leadId: string | null; action: string; contact: string }>; sections: Array<{ title: string; items: Array<{ text: string; leadId: string | null; action: string; contact: string }> }> }
    try { briefing = JSON.parse(text.replace(/```(?:json)?/gi, '').replace(/```/g, '').trim()) } catch { return NextResponse.json({ error: 'The briefing could not be formatted. Please try again.' }, { status: 502 }) }
    const validLeadIds = new Set(leads.map((lead: { id?: string }) => lead.id).filter(Boolean))
    const clean = { ...briefing, title: String(briefing.title ?? 'Daily briefing').replace(/[*#_`]/g, ''), summary: String(briefing.summary ?? 'Review the highest-priority work in your pipeline today.').replace(/[*#_`]/g, ''), actionItems: (Array.isArray(briefing.actionItems) ? briefing.actionItems : []).filter((item) => !item.leadId || validLeadIds.has(item.leadId)).slice(0, 12).map((item) => ({ ...item, title: String(item.title ?? 'Review this opportunity').replace(/[*#_`]/g, ''), description: String(item.description ?? '').replace(/[*#_`]/g, '') })), sections: (Array.isArray(briefing.sections) ? briefing.sections : []).map((section) => ({ ...section, title: String(section.title ?? 'Priority actions').replace(/[*#_`]/g, ''), items: (Array.isArray(section.items) ? section.items : []).map((item) => ({ ...item, text: String(item.text ?? '').replace(/[*#_`]/g, '') })) })) }
    clearTimeout(timeout)
    return NextResponse.json({ briefing: clean, model: 'gemini-3.6-flash' })
  } catch (error) {
    clearTimeout(timeout)
    console.error('[v0] briefing generation failed', error)
    return NextResponse.json({ error: 'Briefing generation is temporarily unavailable.' }, { status: 500 })
  }
}
