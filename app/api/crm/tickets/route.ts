import { NextResponse } from 'next/server'
import { emitWorkflowEvent } from '@/lib/workflows'
import { authorizeWorkspace } from '@/lib/workspace-authorization'
import { ensureTicketNumbers, insertTicketWithNumber, parseTicketNumber } from '@/lib/ticket-number'

const TICKET_STATUSES = new Set(['open', 'in_progress', 'waiting', 'resolved'])
const TICKET_PRIORITIES = new Set(['low', 'normal', 'high', 'urgent'])

type JsonRecord = Record<string, unknown>

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function crmModuleError(error: { code?: string }) {
  const missingSchema = error.code === '42P01' || error.code === '42703' || error.code === 'PGRST204' || error.code === 'PGRST205'
  return NextResponse.json({
    error: missingSchema
      ? 'CRM support tables are not set up. Apply the CRM foundation migration, then reload.'
      : 'Support tickets could not be loaded. Please try again.',
  }, { status: missingSchema ? 503 : 500 })
}

export async function GET(request: Request) {
  const workspaceId = new URL(request.url).searchParams.get('workspaceId')?.trim() ?? ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })

  const auth = await authorizeWorkspace(workspaceId)
  if ('response' in auth) return auth.response

  const { data: workspace, error: workspaceError } = await auth.service
    .from('workspaces')
    .select('crm_enabled')
    .eq('id', workspaceId)
    .maybeSingle()
  if (workspaceError) return crmModuleError(workspaceError)
  if (!workspace || workspace.crm_enabled === false) {
    return NextResponse.json({ error: 'Enable CRM for this workspace to manage support tickets.' }, { status: 403 })
  }

  const baseColumns = 'id, company_id, contact_id, title, description, status, priority, owner_id, created_by, created_at, updated_at, crm_companies(name), crm_contacts(name)'
  const first = await auth.service
    .from('crm_tickets')
    .select(`${baseColumns}, requester_name, requester_email, category, source, ticket_number`)
    .eq('workspace_id', workspaceId)
    .order('updated_at', { ascending: false })
    .limit(250)
  if (first.error && (first.error.code === '42703' || first.error.code === 'PGRST204')) {
    // Pre-migration 202612110008: ticket_number does not exist yet; the
    // number is parsed from the description footer instead.
    const withRequester = await auth.service
      .from('crm_tickets')
      .select(`${baseColumns}, requester_name, requester_email, category, source`)
      .eq('workspace_id', workspaceId)
      .order('updated_at', { ascending: false })
      .limit(250)
    if (!withRequester.error) {
      return NextResponse.json({
        tickets: await ensureTicketNumbers(auth.service, (withRequester.data ?? []).map((ticket: Record<string, unknown>) => ({
          ...ticket,
          id: ticket.id as string,
          ticket_number: parseTicketNumber(ticket.description as string | null),
        }))),
      })
    }
    // Pre-migration 202612110007: requester columns do not exist yet.
    const fallback = await auth.service
      .from('crm_tickets')
      .select(baseColumns)
      .eq('workspace_id', workspaceId)
      .order('updated_at', { ascending: false })
      .limit(250)
    if (fallback.error) return crmModuleError(fallback.error)
    return NextResponse.json({
      tickets: await ensureTicketNumbers(auth.service, (fallback.data ?? []).map((ticket: Record<string, unknown>) => ({
        ...ticket,
        id: ticket.id as string,
        ticket_number: parseTicketNumber(ticket.description as string | null),
      }))),
    })
  }
  const { data, error } = first
  if (error) return crmModuleError(error)

  // Old tickets predate numbering: backfill + persist so the queue
  // always shows a TKT number (Wilson, 11 Dec 2026).
  return NextResponse.json({
    tickets: await ensureTicketNumbers(auth.service, (data ?? []).map((ticket: Record<string, unknown>) => ({
      ...ticket,
      id: ticket.id as string,
      ticket_number: (ticket.ticket_number as string | null) ?? parseTicketNumber(ticket.description as string | null),
    }))),
  })
}

export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null)
  if (!isRecord(body)) return NextResponse.json({ error: 'Ticket details are required.' }, { status: 400 })

  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId.trim() : ''
  const companyLeadId = typeof body.companyLeadId === 'string' ? body.companyLeadId.trim() : ''
  const title = typeof body.title === 'string' ? body.title.trim() : ''
  const description = typeof body.description === 'string' ? body.description.trim() : ''
  const contactId = typeof body.contactId === 'string' && body.contactId ? body.contactId : null
  const priority = typeof body.priority === 'string' ? body.priority : 'normal'

  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })
  if (!companyLeadId) return NextResponse.json({ error: 'Choose a company for this ticket.' }, { status: 400 })
  if (title.length < 1 || title.length > 200) return NextResponse.json({ error: 'Ticket title must be between 1 and 200 characters.' }, { status: 400 })
  if (description.length > 5000) return NextResponse.json({ error: 'Ticket description must be 5,000 characters or fewer.' }, { status: 400 })
  if (!TICKET_PRIORITIES.has(priority)) return NextResponse.json({ error: 'Choose a valid ticket priority.' }, { status: 400 })

  const auth = await authorizeWorkspace(workspaceId, { write: true })
  if ('response' in auth) return auth.response

  const { data: workspace, error: workspaceError } = await auth.service
    .from('workspaces')
    .select('crm_enabled')
    .eq('id', workspaceId)
    .maybeSingle()
  if (workspaceError) return crmModuleError(workspaceError)
  if (!workspace || workspace.crm_enabled === false) {
    return NextResponse.json({ error: 'Enable CRM for this workspace to manage support tickets.' }, { status: 403 })
  }

  const { data: members, error: membersError } = await auth.service
    .from('workspace_members')
    .select('user_id')
    .eq('workspace_id', workspaceId)
  if (membersError) return NextResponse.json({ error: 'Workspace companies could not be verified.' }, { status: 500 })
  const memberIds = (members ?? []).map((member) => member.user_id)
  if (!memberIds.length) return NextResponse.json({ error: 'Workspace has no active members.' }, { status: 403 })

  const { data: savedLead, error: savedLeadError } = await auth.service
    .from('saved_leads')
    .select('lead_id, company, industry, location, website, phone, emails')
    .in('user_id', memberIds)
    .eq('lead_id', companyLeadId)
    .limit(1)
    .maybeSingle()
  if (savedLeadError) return NextResponse.json({ error: 'Company could not be verified in this workspace.' }, { status: 500 })
  if (!savedLead) return NextResponse.json({ error: 'Choose a company saved to this workspace CRM.' }, { status: 404 })

  const { data: company, error: companyError } = await auth.service
    .from('crm_companies')
    .upsert({
      workspace_id: workspaceId,
      source_lead_id: savedLead.lead_id,
      name: savedLead.company,
      industry: savedLead.industry,
      location: savedLead.location,
      website: savedLead.website,
      phone: savedLead.phone,
      emails: savedLead.emails ?? [],
      owner_id: auth.user.id,
      created_by: auth.user.id,
    }, { onConflict: 'workspace_id,source_lead_id' })
    .select('id')
    .single()
  if (companyError) return crmModuleError(companyError)

  const { ticket: inserted, ticketNumber, error } = await insertTicketWithNumber(auth.service, {
      workspace_id: workspaceId,
      company_id: company.id,
      contact_id: contactId,
      title,
      description: description || null,
      priority,
      status: 'open',
      owner_id: auth.user.id,
      created_by: auth.user.id,
    })
  if (error || !inserted) return crmModuleError(error ?? {})
  const ticket = { ...inserted, company_id: company.id, contact_id: contactId, title, description, priority, status: 'open', owner_id: auth.user.id, created_by: auth.user.id, ticket_number: ticketNumber }

  const automationWarnings: string[] = []
  const { error: activityError } = await auth.service.from('crm_activities').insert({
    workspace_id: workspaceId,
    company_id: company.id,
    contact_id: contactId,
    ticket_id: ticket.id,
    event_type: 'ticket_created',
    summary: `Ticket created: ${title}`,
    created_by: auth.user.id,
  })

  if (activityError) {
    console.error('[crm-tickets] created ticket activity could not be recorded', activityError)
    automationWarnings.push('The ticket was saved, but its activity event could not be recorded.')
  }
  // Phase 3 §3.1: ticket rules run through the workflow evaluator so
  // conditions and the run log cover them like every other trigger.
  const workflowResults = await emitWorkflowEvent(auth.service, {
    trigger: 'ticket_created',
    workspaceId,
    userId: auth.user.id,
    facts: { company: title },
  })
  for (const result of workflowResults) {
    if (result.status === 'failed') {
      automationWarnings.push(`Ticket saved, but automation \u201c${result.ruleName}\u201d could not run: ${result.detail}`)
    }
  }

  return NextResponse.json({ ticket, warnings: automationWarnings }, { status: 201 })
}

export async function PATCH(request: Request) {
  const body: unknown = await request.json().catch(() => null)
  if (!isRecord(body)) return NextResponse.json({ error: 'Ticket update details are required.' }, { status: 400 })
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId.trim() : ''
  const ticketId = typeof body.ticketId === 'string' ? body.ticketId.trim() : ''
  const status = typeof body.status === 'string' ? body.status : ''

  if (!workspaceId || !ticketId) return NextResponse.json({ error: 'Workspace and ticket ids are required.' }, { status: 400 })
  if (!TICKET_STATUSES.has(status)) return NextResponse.json({ error: 'Choose a valid ticket status.' }, { status: 400 })

  const auth = await authorizeWorkspace(workspaceId, { write: true })
  if ('response' in auth) return auth.response

  const { data: workspace, error: workspaceError } = await auth.service
    .from('workspaces')
    .select('crm_enabled')
    .eq('id', workspaceId)
    .maybeSingle()
  if (workspaceError) return crmModuleError(workspaceError)
  if (!workspace || workspace.crm_enabled === false) {
    return NextResponse.json({ error: 'Enable CRM for this workspace to manage support tickets.' }, { status: 403 })
  }

  const { data: ticket, error } = await auth.service
    .from('crm_tickets')
    .update({ status, updated_at: new Date().toISOString() })
    .eq('workspace_id', workspaceId)
    .eq('id', ticketId)
    .select('id, company_id, contact_id, title, description, status, priority, owner_id, created_by, created_at, updated_at')
    .maybeSingle()
  if (error) return crmModuleError(error)
  if (!ticket) return NextResponse.json({ error: 'Ticket not found in this workspace.' }, { status: 404 })

  const { error: activityError } = await auth.service.from('crm_activities').insert({
    workspace_id: workspaceId,
    company_id: ticket.company_id,
    contact_id: ticket.contact_id,
    ticket_id: ticket.id,
    event_type: 'ticket_status_changed',
    summary: `Ticket status changed to ${status.replaceAll('_', ' ')}: ${ticket.title}`,
    created_by: auth.user.id,
  })
  if (activityError) console.error('[crm-tickets] status change activity could not be recorded', activityError)

  return NextResponse.json({ ticket, warnings: activityError ? ['Ticket updated, but its activity event could not be recorded.'] : [] })
}
