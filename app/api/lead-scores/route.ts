import { NextResponse } from 'next/server'
import { authorizeWorkspace } from '@/lib/workspace-authorization'
import { scoreProspect, type LeadScoreFacts } from '@/lib/lead-score'

/**
 * Top scored prospects (plan §3.3): the score is computed live from facts
 * the system already holds — email, website, named contact, phone, and
 * sequence opens / clicks / replies — and the breakdown is shown with
 * every score so the number is never unexplained.
 */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams
  const workspaceId = params.get('workspaceId')?.trim() ?? ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })
  const limit = Math.min(100, Math.max(1, Number(params.get('limit') ?? 25) || 25))

  const auth = await authorizeWorkspace(workspaceId)
  if ('response' in auth) return auth.response

  try {
    const [{ data: savedLeads }, { data: contacts }, { data: events }] = await Promise.all([
      auth.service.from('saved_leads').select('id, lead_id, company, website, phone, emails').eq('user_id', auth.user.id).limit(500),
      auth.service.from('contact_enrichment').select('lead_id, contact_name, email, phone').eq('user_id', auth.user.id),
      auth.service.from('sequence_events').select('lead_id, event_type').in('event_type', ['opened', 'clicked', 'replied']).eq('user_id', auth.user.id).limit(2000),
    ])
    const contactByLead = new Map(((contacts ?? []) as { lead_id: string; contact_name: string | null; email: string | null; phone: string | null }[]).map((row) => [row.lead_id, row]))
    const engaged = new Map<string, Set<string>>()
    for (const event of (events ?? []) as { lead_id: string; event_type: string }[]) {
      if (!engaged.has(event.lead_id)) engaged.set(event.lead_id, new Set())
      engaged.get(event.lead_id)?.add(event.event_type)
    }
    const scores = ((savedLeads ?? []) as { id: string; lead_id: string; company?: string | null; website?: string | null; phone?: string | null; emails?: string[] | null }[]).map((lead) => {
      // contact_enrichment.lead_id is the saved_leads row id.
      const contact = contactByLead.get(lead.id)
      const seen = engaged.get(lead.lead_id) ?? new Set<string>()
      const facts: LeadScoreFacts = {
        hasEmail: Boolean((lead.emails ?? []).length || contact?.email),
        hasWebsite: Boolean(lead.website),
        hasNamedContact: Boolean(contact?.contact_name?.trim()),
        hasPhone: Boolean(lead.phone || contact?.phone),
        openedSequenceEmail: seen.has('opened'),
        clickedSequenceEmail: seen.has('clicked'),
        repliedToSequenceEmail: seen.has('replied'),
      }
      const { score, breakdown } = scoreProspect(facts)
      return { leadId: lead.lead_id, company: lead.company ?? null, score, breakdown }
    })
    scores.sort((a, b) => b.score - a.score)
    return NextResponse.json({ scores: scores.slice(0, limit) })
  } catch (reason) {
    console.error('[lead-scores] failed to compute scores', reason)
    return NextResponse.json({ error: 'Lead scores could not be computed.' }, { status: 500 })
  }
}
