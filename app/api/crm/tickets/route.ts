import { NextResponse } from 'next/server'
import { authorizeWorkspace } from '@/lib/workspace-authorization'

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

  const { data, error } = await auth.service
    .from('crm_tickets')
    .select('id, company_id, contact_id, title, description, status, priority, owner_id, created_by, created_at, updated_at, crm_companies(name), crm_contacts(name)')
    .eq('workspace_id', workspaceId)
    .order('updated_at', { ascending: false })
    .limit(250)
  if (error) return crmModuleError(error)

  return NextResponse.json({ tickets: data ?? [] })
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

  const { data: ticket, error } = await auth.service
    .from('crm_tickets')
    .insert({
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
    .select('id, company_id, contact_id, title, description, status, priority, owner_id, created_by, created_at, updated_at')
    .single()
  if (error) return crmModuleError(error)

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
  const { data: rules, error: rulesError } = await auth.service
    .from('crm_automation_rules')
    .select('id, name, config')
    .eq('workspace_id', workspaceId)
    .eq('enabled', true)
    .eq('trigger_event', 'ticket_created')
  if (rulesError && !['42P01', 'PGRST205'].includes(rulesError.code ?? '')) {
    console.error('[crm-tickets] automation rules could not be loaded', rulesError)
    automationWarnings.push('The ticket was saved, but follow-up rules could not run.')
  } else if (rulesError) {
    automationWarnings.push('Apply the CRM automation migration to enable follow-up rules.')
  }

  for (const rule of rules ?? []) {
    const config = isRecord(rule.config) ? rule.config : {}
    const taskTitle = typeof config.taskTitle === 'string' ? config.taskTitle.trim() : ''
    const dueInDays = Number(config.dueInDays ?? 1)
    if (!taskTitle || !Number.isInteger(dueInDays) || dueInDays < 0 || dueInDays > 30) {
      automationWarnings.push(`Automation “${rule.name}” has invalid settings and was skipped.`)
      continue
    }

    const dueAt = new Date(Date.now() + dueInDays * 86400000).toISOString()
    const { error: taskError } = await auth.service.from('tasks').insert({
      title: `${taskTitle}: ${title}`.slice(0, 200),
      description: `Follow-up created by automation for support ticket ${ticket.id}.`,
      status: 'todo',
      priority: priority === 'urgent' || priority === 'high' ? 'high' : 'medium',
      due_at: dueAt,
      task_type: 'follow_up',
      workspace_id: workspaceId,
      metadata: { automationRuleId: rule.id, ticketId: ticket.id },
      created_by: auth.user.id,
      assigned_to: auth.user.id,
    })
    if (taskError) {
      console.error('[crm-tickets] automation task could not be created', { ruleId: rule.id, ticketId: ticket.id, error: taskError })
      automationWarnings.push(`Ticket saved, but automation “${rule.name}” could not create a follow-up task.`)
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
