import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { normalizeCompanyDomain, parseHunterDecisionMakers } from '@/lib/hunter'

export const runtime = 'nodejs'

const HUNTER_API_URL = 'https://api.hunter.io/v2/domain-search'
const HUNTER_TIMEOUT_MS = 12000

export async function POST(request: Request) {
  try {
    const body: unknown = await request.json().catch(() => null)
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: 'A saved prospect is required.' }, { status: 400 })
    }

    const leadId = 'leadId' in body && typeof body.leadId === 'string' ? body.leadId.trim() : ''
    if (!leadId || leadId.length > 120) return NextResponse.json({ error: 'A valid prospect is required.' }, { status: 400 })

    const supabase = await createServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Sign in to find decision-makers.' }, { status: 401 })

    let savedLeadResult = await supabase.from('saved_leads').select('lead_id, company, website').eq('user_id', user.id).eq('lead_id', leadId).maybeSingle()
    if (savedLeadResult.error) throw savedLeadResult.error
    if (!savedLeadResult.data) {
      savedLeadResult = await supabase.from('saved_leads').select('lead_id, company, website').eq('user_id', user.id).eq('place_id', leadId).maybeSingle()
      if (savedLeadResult.error) throw savedLeadResult.error
    }
    const savedLead = savedLeadResult.data
    if (!savedLead) return NextResponse.json({ error: 'Save this prospect to your pipeline before searching for contacts.' }, { status: 404 })

    const apiKey = process.env.HUNTER_API_KEY
    if (!apiKey) return NextResponse.json({ error: 'Hunter contact search is not configured. Add HUNTER_API_KEY to the server environment.' }, { status: 503 })

    const domain = normalizeCompanyDomain(typeof savedLead.website === 'string' ? savedLead.website : '')
    const company = typeof savedLead.company === 'string' ? savedLead.company.trim().slice(0, 100) : ''
    if (!domain && !company) return NextResponse.json({ error: 'This prospect has no website or company name to search.' }, { status: 400 })

    const { data: existing, error: existingError } = await supabase
      .from('contact_enrichment')
      .select('contact_name, job_title, email, phone, email_verified')
      .eq('lead_id', savedLead.lead_id)
      .eq('user_id', user.id)
      .maybeSingle()
    if (existingError) throw existingError

    const params = new URLSearchParams({ decision_maker: 'true', limit: '10' })
    if (domain) params.set('domain', domain)
    else params.set('company', company)

    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), HUNTER_TIMEOUT_MS)
    let response: Response
    try {
      response = await fetch(`${HUNTER_API_URL}?${params.toString()}`, {
        headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
        cache: 'no-store',
        signal: controller.signal,
      })
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        return NextResponse.json({ error: 'Hunter contact search timed out. Please try again.' }, { status: 504 })
      }
      console.error('[hunter] decision-maker request failed', error)
      return NextResponse.json({ error: 'Hunter contact search is temporarily unavailable.' }, { status: 502 })
    } finally {
      clearTimeout(timeout)
    }

    if (!response.ok) {
      if (response.status === 429) return NextResponse.json({ error: 'Hunter rate limit or credit limit reached.' }, { status: 429 })
      if (response.status === 401 || response.status === 403) {
        return NextResponse.json({ error: 'Hunter rejected the API key or this endpoint is not available on the current plan.' }, { status: 502 })
      }
      console.error('[hunter] decision-maker request returned an error', response.status)
      return NextResponse.json({ error: 'Hunter could not complete this contact search.' }, { status: 502 })
    }

    const payload: unknown = await response.json().catch(() => null)
    if (!payload || typeof payload !== 'object') {
      return NextResponse.json({ error: 'Hunter returned an unexpected response.' }, { status: 502 })
    }

    return NextResponse.json({
      ...parseHunterDecisionMakers(payload),
      leadId: savedLead.lead_id,
      existingContact: existing ? {
        contactName: existing.contact_name,
        jobTitle: existing.job_title,
        email: existing.email,
        phone: existing.phone,
        emailVerified: Boolean(existing.email_verified),
      } : null,
    })
  } catch (error) {
    console.error('[hunter] decision-maker lookup failed', error)
    return NextResponse.json({ error: 'Unable to search for decision-makers.' }, { status: 500 })
  }
}
