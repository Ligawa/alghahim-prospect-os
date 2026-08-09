import { google } from '@ai-sdk/google'
import { generateText } from 'ai'
import { NextResponse } from 'next/server'

export async function POST(request: Request) {
  try {
    const body = await request.json()
    const leads = Array.isArray(body.leads) ? body.leads.slice(0, 25) : []
    const { text } = await generateText({
      model: google('gemini-3.6-flash'),
      temperature: 0.3,
      system: 'You are a marketing operations strategist. Return concise, actionable daily intelligence with three headings: TODAY, TRENDS, NEXT MOVES. Do not claim real-time facts unless present in the supplied data. Highlight what the team can do today.',
      prompt: `Create a daily marketing team briefing for ${new Date().toISOString().slice(0, 10)}. Current prospect data: ${JSON.stringify(leads)}. Include prioritization logic, outreach actions, and a realistic team cadence.`,
    })
    return NextResponse.json({ briefing: text, model: 'gemini-3.6-flash' })
  } catch (error) {
    console.error('[v0] briefing generation failed', error)
    return NextResponse.json({ error: 'Briefing generation is temporarily unavailable.' }, { status: 500 })
  }
}
