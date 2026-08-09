import { google } from '@ai-sdk/google'
import { generateText } from 'ai'
import { NextResponse } from 'next/server'

export async function POST(request: Request) {
  try {
    const body = await request.json()
    const company = String(body.company ?? '').trim()
    const industry = String(body.industry ?? '').trim()
    const location = String(body.location ?? '').trim()
    const website = String(body.website ?? '').trim()
    const reason = String(body.reason ?? '').trim()
    if (!company || !reason) return NextResponse.json({ error: 'Company and opportunity context are required.' }, { status: 400 })
    const { text } = await generateText({
      model: google('gemini-2.5-flash'),
      temperature: 0.4,
      system: 'You write concise, ethical B2B outreach. Never invent facts, guarantees, or personal details. Return exactly two sections: SUBJECT: and BODY:. Keep the body under 180 words and include one clear, low-pressure CTA.',
      prompt: `Draft a personalized first-touch email for ${company}. Industry: ${industry || 'unknown'}. Location: ${location || 'unknown'}. Website: ${website || 'not listed'}. Why this may be a fit: ${reason}. Our team helps businesses find qualified growth opportunities and improve their marketing pipeline.`,
    })
    const subject = text.match(/SUBJECT:\s*(.+)/i)?.[1]?.trim() ?? 'A practical growth idea for your team'
    const draftBody = text.replace(/SUBJECT:\s*.+\n?/i, '').replace(/BODY:\s*/i, '').trim()
    return NextResponse.json({ subject, body: draftBody, model: 'gemini-2.5-flash' })
  } catch (error) {
    console.error('[v0] draft generation failed', error)
    return NextResponse.json({ error: 'Draft generation is temporarily unavailable.' }, { status: 500 })
  }
}
