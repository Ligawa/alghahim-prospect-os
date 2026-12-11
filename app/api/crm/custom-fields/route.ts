import { NextResponse } from 'next/server'
import { authorizeWorkspace } from '@/lib/workspace-authorization'
import { crmWorkspaceError } from '@/lib/crm-access'
import {
  CUSTOM_FIELD_ENTITIES,
  parseOptions,
  validateCustomFieldDefinition,
  validateCustomFieldValue,
  type CustomFieldDefinition,
} from '@/lib/custom-fields'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function setupError(error: { code?: string }) {
  const missing = error.code === '42P01' || error.code === 'PGRST205'
  return NextResponse.json({
    error: missing
      ? 'Custom fields are not set up yet. Apply the Phase 3 migration (202612110002), then reload.'
      : 'Custom fields could not be saved. Please try again.',
  }, { status: missing ? 503 : 500 })
}

async function authorize(workspaceId: string) {
  const auth = await authorizeWorkspace(workspaceId)
  if ('response' in auth) return { response: auth.response } as const
  const moduleError = await crmWorkspaceError(auth.service, workspaceId)
  if (moduleError) return { response: moduleError } as const
  return { auth } as const
}

function shapeDefinition(row: Record<string, unknown>): CustomFieldDefinition {
  return {
    id: String(row.id),
    workspace_id: String(row.workspace_id),
    entity: row.entity as CustomFieldDefinition['entity'],
    name: String(row.name),
    field_type: row.field_type as CustomFieldDefinition['field_type'],
    options: parseOptions(row.options),
    created_at: typeof row.created_at === 'string' ? row.created_at : undefined,
  }
}

/**
 * Definitions for an entity, plus values: for one record (`entityId`)
 * or every value in the workspace entity (`values=all`, for filtering).
 */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams
  const workspaceId = params.get('workspaceId')?.trim() ?? ''
  const entity = params.get('entity')?.trim() ?? ''
  const entityId = params.get('entityId')?.trim() ?? ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })
  if (!(CUSTOM_FIELD_ENTITIES as readonly string[]).includes(entity)) {
    return NextResponse.json({ error: 'Choose prospect, company or deal.' }, { status: 400 })
  }
  const authorized = await authorize(workspaceId)
  if ('response' in authorized) return authorized.response
  const service = authorized.auth.service

  const { data: definitions, error } = await service
    .from('custom_field_definitions')
    .select('id, workspace_id, entity, name, field_type, options, created_at')
    .eq('workspace_id', workspaceId)
    .eq('entity', entity)
    .order('created_at', { ascending: true })
  if (error) return setupError(error)
  const shaped = (definitions ?? []).map((row) => shapeDefinition(row as Record<string, unknown>))

  let values: { definition_id: string; entity_id: string; value: string | null }[] = []
  if (shaped.length && (entityId || params.get('values') === 'all')) {
    let query = service
      .from('custom_field_values')
      .select('definition_id, entity_id, value')
      .eq('workspace_id', workspaceId)
      .in('definition_id', shaped.map((definition) => definition.id))
    if (entityId) query = query.eq('entity_id', entityId)
    const { data, error: valuesError } = await query.limit(5000)
    if (valuesError) return setupError(valuesError)
    values = data ?? []
  }
  return NextResponse.json({ definitions: shaped, values })
}

/** Create a definition. The 20-per-entity limit is enforced here. */
export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null)
  if (!isRecord(body)) return NextResponse.json({ error: 'Field details are required.' }, { status: 400 })
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId.trim() : ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })
  const authorized = await authorize(workspaceId)
  if ('response' in authorized) return authorized.response
  const service = authorized.auth.service

  const { data: existing, error: countError } = await service
    .from('custom_field_definitions')
    .select('id, name')
    .eq('workspace_id', workspaceId)
    .eq('entity', String(body.entity ?? ''))
  if (countError) return setupError(countError)

  const validationError = validateCustomFieldDefinition({
    entity: body.entity,
    name: body.name,
    fieldType: body.fieldType,
    options: body.options,
    existingCount: (existing ?? []).length,
  })
  if (validationError) return NextResponse.json({ error: validationError }, { status: 400 })
  const name = String(body.name).trim()
  if ((existing ?? []).some((row) => String(row.name).toLowerCase() === name.toLowerCase())) {
    return NextResponse.json({ error: `A field called "${name}" already exists for this entity.` }, { status: 409 })
  }

  const { data, error } = await service
    .from('custom_field_definitions')
    .insert({
      workspace_id: workspaceId,
      entity: body.entity,
      name,
      field_type: body.fieldType,
      options: body.fieldType === 'select' ? parseOptions(body.options) : [],
      created_by: authorized.auth.user.id,
    })
    .select('id, workspace_id, entity, name, field_type, options, created_at')
    .single()
  if (error) return setupError(error)
  return NextResponse.json({ definition: shapeDefinition(data as Record<string, unknown>) }, { status: 201 })
}

/** Set (or clear, with an empty value) one record's custom-field value. */
export async function PATCH(request: Request) {
  const body: unknown = await request.json().catch(() => null)
  if (!isRecord(body)) return NextResponse.json({ error: 'Value details are required.' }, { status: 400 })
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId.trim() : ''
  const definitionId = typeof body.definitionId === 'string' ? body.definitionId.trim() : ''
  const entityId = typeof body.entityId === 'string' ? body.entityId.trim() : ''
  if (!workspaceId || !definitionId || !entityId) {
    return NextResponse.json({ error: 'Workspace, field and record ids are required.' }, { status: 400 })
  }
  const authorized = await authorize(workspaceId)
  if ('response' in authorized) return authorized.response
  const service = authorized.auth.service

  const { data: definitionRow, error: definitionError } = await service
    .from('custom_field_definitions')
    .select('id, workspace_id, entity, name, field_type, options, created_at')
    .eq('workspace_id', workspaceId)
    .eq('id', definitionId)
    .maybeSingle()
  if (definitionError) return setupError(definitionError)
  if (!definitionRow) return NextResponse.json({ error: 'Custom field not found in this workspace.' }, { status: 404 })
  const definition = shapeDefinition(definitionRow as Record<string, unknown>)

  const { value, error: valueError } = validateCustomFieldValue(definition, body.value)
  if (valueError) return NextResponse.json({ error: valueError }, { status: 400 })

  const { data, error } = await service
    .from('custom_field_values')
    .upsert(
      { definition_id: definitionId, workspace_id: workspaceId, entity_id: entityId, value, updated_at: new Date().toISOString() },
      { onConflict: 'definition_id,entity_id' },
    )
    .select('definition_id, entity_id, value')
    .single()
  if (error) return setupError(error)
  return NextResponse.json({ value: data })
}

/** Delete a definition (its values cascade). Records themselves are untouched. */
export async function DELETE(request: Request) {
  const body: unknown = await request.json().catch(() => null)
  if (!isRecord(body)) return NextResponse.json({ error: 'Field details are required.' }, { status: 400 })
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId.trim() : ''
  const definitionId = typeof body.definitionId === 'string' ? body.definitionId.trim() : ''
  if (!workspaceId || !definitionId) return NextResponse.json({ error: 'Workspace and field ids are required.' }, { status: 400 })
  const authorized = await authorize(workspaceId)
  if ('response' in authorized) return authorized.response

  const { data, error } = await authorized.auth.service
    .from('custom_field_definitions')
    .delete()
    .eq('workspace_id', workspaceId)
    .eq('id', definitionId)
    .select('id')
    .maybeSingle()
  if (error) return setupError(error)
  if (!data) return NextResponse.json({ error: 'Custom field not found in this workspace.' }, { status: 404 })
  return NextResponse.json({ deleted: true })
}
