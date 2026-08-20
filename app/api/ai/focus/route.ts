import { google } from '@ai-sdk/google'
import { generateText } from 'ai'
import { NextResponse } from 'next/server'

export async function POST(request: Request) {
  try {
    const body = await request.json()
    const compact = (value: unknown) => JSON.stringify(value).slice(0, 10000)
    const { text } = await generateText({
      model: google('gemini-3.6-flash'),
      temperature: 0.25,
      system: 'You are the operating brain of a prospecting workspace. Return only valid JSON with shape {"eyebrow":string,"title":string,"summary":string,"actions":[{"label":string,"detail":string,"view":"Prospects"|"Tasks"|"Outreach"|"Briefings"|"Team"|"Reports"}]} and no Markdown. Personalize every sentence from the supplied workspace, role, recent searches, work areas, and tasks. Never invent facts or numbers. Give 2-3 concise actions that are immediately useful for this user.',
      prompt: `Create a personalized Overview focus for today. Workspace context: ${compact(body.workspace)}. Current user: ${compact(body.user)}. Recent searches and work areas: ${compact(body.recentSearches)}. Pending and current tasks: ${compact(body.tasks)}. CRM metrics: ${compact(body.metrics)}.`,
    })
    const parsed = JSON.parse(text.replace(/```(?:json)?/gi, '').replace(/```/g, '').trim())
    return NextResponse.json({ focus: { eyebrow: String(parsed.eyebrow ?? 'Workspace intelligence'), title: String(parsed.title ?? 'Review the work closest to conversion'), summary: String(parsed.summary ?? 'Use the current workspace activity and task queue to choose your next action.'), actions: Array.isArray(parsed.actions) ? parsed.actions.slice(0, 3) : [] }, model: 'gemini-3.6-flash' })
  } catch (error) {
    console.error('[v0] focus generation failed', error)
    return NextResponse.json({ error: 'Personalized focus is temporarily unavailable.' }, { status: 502 })
  }
}
