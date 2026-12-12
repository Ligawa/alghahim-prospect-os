import { google } from '@ai-sdk/google'
import { generateText } from 'ai'
import { NextResponse } from 'next/server'
import { authorizeWorkspace } from '@/lib/workspace-authorization'
import { claimProviderUsage, providerCacheKey, readProviderCache, writeProviderCache } from '@/lib/provider-quotas'

const MAX_FIELD = 500
const field = (value: unknown) => String(value ?? '').trim().slice(0, MAX_FIELD)

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}))
    const company = field(body.company)
    const industry = field(body.industry)
    const location = field(body.location)
    const website = field(body.website)
    const reason = field(body.reason)
    const workspaceId = field(body.workspaceId)
    if (!company || !reason) return NextResponse.json({ error: 'Company and opportunity context are required.' }, { status: 400 })
    if (!workspaceId) return NextResponse.json({ error: 'Select a workspace first.' }, { status: 400 })
    const auth = await authorizeWorkspace(workspaceId, { write: true })
    if ('response' in auth) return auth.response

    // Identical draft inputs are served from cache: no quota, no credits.
    const cacheKey = providerCacheKey('ai-draft', [company, industry, location, website, reason].join('|'))
    const cached = await readProviderCache<{ subject: string; body: string }>(auth.service, cacheKey)
    if (cached) return NextResponse.json({ ...cached, model: 'gemini-3.6-flash', cached: true })

    const claim = await claimProviderUsage(auth.service, workspaceId, 'ai')
    if (!claim.allowed) return claim.response

    const { text } = await generateText({
      model: google('gemini-3.6-flash'),
      temperature: 0.4,
      maxOutputTokens: 600,
      abortSignal: AbortSignal.timeout(30000),
      system: 'You write concise, ethical B2B outreach. Never invent facts, guarantees, or personal details. Return exactly two sections: SUBJECT: and BODY:. Keep the body under 180 words and include one clear, low-pressure CTA.',
      prompt: `Draft a personalized first-touch email for ${company}. Industry: ${industry || 'unknown'}. Location: ${location || 'unknown'}. Website: ${website || 'not listed'}. Why this may be a fit: ${reason}. Our team helps businesses find qualified growth opportunities and improve their marketing pipeline.`,
    })
    const subject = text.match(/SUBJECT:\s*(.+)/i)?.[1]?.trim() ?? 'A practical growth idea for your team'
    const draftBody = text.replace(/SUBJECT:\s*.+\n?/i, '').replace(/BODY:\s*/i, '').trim()
    await writeProviderCache(auth.service, cacheKey, 'ai-draft', { subject, body: draftBody }, 7)
    return NextResponse.json({ subject, body: draftBody, model: 'gemini-3.6-flash' })
  } catch (error) {
    console.error('[v0] draft generation failed', error)
    return NextResponse.json({ error: 'Draft generation is temporarily unavailable.' }, { status: 500 })
  }
}
