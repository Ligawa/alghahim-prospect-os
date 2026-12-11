/**
 * Custom fields (Phase 3 plan §3.6): typed fields on prospects,
 * companies and deals, shown and edited on detail pages and usable as
 * a filter. Limit: 20 fields per entity per workspace (§9 Q8),
 * enforced in the API and checked here.
 *
 * Entity ids are text (migration 202612110002): prospect and deal
 * values key by the saved prospect's lead_id (deals live in
 * lead_outcomes keyed the same way); company values key by lead_id too,
 * matching crm_companies.source_lead_id, so one prospect page can show
 * all three without a second id lookup.
 *
 * Filtering reuses the Phase 1 dataset-filter pattern
 * (lib/dataset-filters.ts): a typed filter value, parsed/coerced from
 * untrusted input, then rows narrowed by a pure matcher.
 */

export const CUSTOM_FIELD_ENTITIES = ['prospect', 'company', 'deal'] as const
export type CustomFieldEntity = (typeof CUSTOM_FIELD_ENTITIES)[number]
export const CUSTOM_FIELD_TYPES = ['text', 'number', 'date', 'select'] as const
export type CustomFieldType = (typeof CUSTOM_FIELD_TYPES)[number]
export const CUSTOM_FIELD_LIMIT_PER_ENTITY = 20

export type CustomFieldDefinition = {
  id: string
  workspace_id: string
  entity: CustomFieldEntity
  name: string
  field_type: CustomFieldType
  options: string[]
  created_at?: string
}

export type CustomFieldValue = {
  definition_id: string
  entity_id: string
  value: string | null
}

export function parseOptions(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((option): option is string => typeof option === 'string' && option.trim().length > 0)
    .map((option) => option.trim())
}

/** Validate a new definition. Returns an error message, or null when valid. */
export function validateCustomFieldDefinition(input: {
  entity: unknown
  name: unknown
  fieldType: unknown
  options?: unknown
  existingCount: number
}): string | null {
  if (typeof input.entity !== 'string' || !(CUSTOM_FIELD_ENTITIES as readonly string[]).includes(input.entity)) {
    return 'Choose prospect, company or deal.'
  }
  if (typeof input.name !== 'string' || input.name.trim().length < 1 || input.name.trim().length > 80) {
    return 'Field name must be between 1 and 80 characters.'
  }
  if (typeof input.fieldType !== 'string' || !(CUSTOM_FIELD_TYPES as readonly string[]).includes(input.fieldType)) {
    return 'Choose text, number, date or select.'
  }
  if (input.fieldType === 'select') {
    const options = parseOptions(input.options)
    if (options.length < 2) return 'A select field needs at least two options.'
    if (options.length > 50) return 'A select field can have at most 50 options.'
    if (new Set(options.map((option) => option.toLowerCase())).size !== options.length) {
      return 'Select options must be unique.'
    }
  }
  if (input.existingCount >= CUSTOM_FIELD_LIMIT_PER_ENTITY) {
    return `A workspace can have at most ${CUSTOM_FIELD_LIMIT_PER_ENTITY} custom fields per entity. Delete one before adding another.`
  }
  return null
}

/** Validate/coerce a value for a definition. Empty clears the value. */
export function validateCustomFieldValue(
  definition: Pick<CustomFieldDefinition, 'field_type' | 'options' | 'name'>,
  value: unknown,
): { value: string | null; error: string | null } {
  if (value === null || value === undefined || (typeof value === 'string' && value.trim() === '')) {
    return { value: null, error: null }
  }
  const text = String(value).trim()
  if (text.length > 500) return { value: null, error: `Keep "${definition.name}" to 500 characters or fewer.` }
  switch (definition.field_type) {
    case 'number':
      if (!Number.isFinite(Number(text))) return { value: null, error: `"${definition.name}" must be a number.` }
      return { value: String(Number(text)), error: null }
    case 'date':
      if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || Number.isNaN(Date.parse(text))) {
        return { value: null, error: `"${definition.name}" must be a date (YYYY-MM-DD).` }
      }
      return { value: text, error: null }
    case 'select': {
      const match = parseOptions(definition.options).find((option) => option.toLowerCase() === text.toLowerCase())
      if (!match) return { value: null, error: `Choose one of the options for "${definition.name}".` }
      return { value: match, error: null }
    }
    default:
      return { value: text, error: null }
  }
}

export type CustomFieldFilter = { definitionId: string; value: string }

/** Coerce an untrusted filter (query params / saved search), Phase 1 style. */
export function coerceCustomFieldFilter(definitionId: unknown, value: unknown): CustomFieldFilter | null {
  if (typeof definitionId !== 'string' || !definitionId.trim()) return null
  if (typeof value !== 'string' || !value.trim()) return null
  return { definitionId: definitionId.trim(), value: value.trim().slice(0, 100) }
}

/**
 * Narrow entity ids by a custom-field filter. Text/select match
 * case-insensitively (exact for select options, substring otherwise is
 * the caller's choice via `exact`); number/date match exactly.
 */
export function filterEntityIdsByCustomField(
  values: CustomFieldValue[],
  filter: CustomFieldFilter,
  exact = true,
): string[] {
  const wanted = filter.value.toLowerCase()
  return values
    .filter((row) => row.definition_id === filter.definitionId && row.value !== null)
    .filter((row) => exact
      ? row.value!.trim().toLowerCase() === wanted
      : row.value!.toLowerCase().includes(wanted))
    .map((row) => row.entity_id)
}

/** Distinct values in use for a definition — the filter dropdown options. */
export function customFieldValueOptions(values: CustomFieldValue[], definitionId: string): string[] {
  return [...new Set(values
    .filter((row) => row.definition_id === definitionId && row.value?.trim())
    .map((row) => row.value!.trim()))].sort((a, b) => a.localeCompare(b))
}
