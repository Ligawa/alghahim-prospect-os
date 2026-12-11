import { describe, expect, it } from 'vitest'
import {
  CUSTOM_FIELD_LIMIT_PER_ENTITY,
  coerceCustomFieldFilter,
  customFieldValueOptions,
  filterEntityIdsByCustomField,
  validateCustomFieldDefinition,
  validateCustomFieldValue,
} from '@/lib/custom-fields'

describe('custom field definitions (§3.6)', () => {
  it('accepts a select field like "Decision maker role"', () => {
    expect(validateCustomFieldDefinition({
      entity: 'prospect', name: 'Decision maker role', fieldType: 'select',
      options: ['Owner', 'Manager', 'Finance'], existingCount: 0,
    })).toBeNull()
  })

  it('refuses the 21st field for one entity (§9 Q8)', () => {
    const error = validateCustomFieldDefinition({
      entity: 'prospect', name: 'One too many', fieldType: 'text',
      existingCount: CUSTOM_FIELD_LIMIT_PER_ENTITY,
    })
    expect(error).toMatch(/at most 20 custom fields/)
    expect(validateCustomFieldDefinition({
      entity: 'deal', name: 'Fine on another entity', fieldType: 'text', existingCount: 19,
    })).toBeNull()
  })

  it('select needs at least two unique options', () => {
    expect(validateCustomFieldDefinition({ entity: 'company', name: 'Size', fieldType: 'select', options: ['Small'], existingCount: 0 }))
      .toMatch(/at least two options/)
    expect(validateCustomFieldDefinition({ entity: 'company', name: 'Size', fieldType: 'select', options: ['Small', 'small'], existingCount: 0 }))
      .toMatch(/unique/)
  })
})

describe('custom field values', () => {
  const role = { name: 'Decision maker role', field_type: 'select' as const, options: ['Owner', 'Manager'] }

  it('stores the canonical select option, rejects unknown ones', () => {
    expect(validateCustomFieldValue(role, 'owner')).toEqual({ value: 'Owner', error: null })
    expect(validateCustomFieldValue(role, 'Janitor').error).toMatch(/Choose one of the options/)
  })

  it('number and date values are typed; empty clears', () => {
    expect(validateCustomFieldValue({ name: 'Fleet size', field_type: 'number', options: [] }, '12')).toEqual({ value: '12', error: null })
    expect(validateCustomFieldValue({ name: 'Fleet size', field_type: 'number', options: [] }, 'many').error).toMatch(/must be a number/)
    expect(validateCustomFieldValue({ name: 'Renewal', field_type: 'date', options: [] }, '2027-01-15')).toEqual({ value: '2027-01-15', error: null })
    expect(validateCustomFieldValue({ name: 'Renewal', field_type: 'date', options: [] }, 'next year').error).toMatch(/must be a date/)
    expect(validateCustomFieldValue(role, '')).toEqual({ value: null, error: null })
  })
})

describe('custom field filtering (Phase 1 filter pattern)', () => {
  const values = [
    { definition_id: 'def-role', entity_id: 'lead-1', value: 'Owner' },
    { definition_id: 'def-role', entity_id: 'lead-2', value: 'Manager' },
    { definition_id: 'def-role', entity_id: 'lead-3', value: 'owner' },
    { definition_id: 'def-other', entity_id: 'lead-4', value: 'Owner' },
    { definition_id: 'def-role', entity_id: 'lead-5', value: null },
  ]

  it('filters prospects by the field value, case-insensitively', () => {
    const filter = coerceCustomFieldFilter('def-role', 'Owner')
    expect(filter).not.toBeNull()
    expect(filterEntityIdsByCustomField(values, filter!)).toEqual(['lead-1', 'lead-3'])
  })

  it('value options come from values in use', () => {
    expect(customFieldValueOptions(values, 'def-role')).toEqual(['Manager', 'owner', 'Owner'])
  })

  it('untrusted filter input is coerced away when incomplete', () => {
    expect(coerceCustomFieldFilter('', 'Owner')).toBeNull()
    expect(coerceCustomFieldFilter('def-role', '  ')).toBeNull()
    expect(coerceCustomFieldFilter(null, null)).toBeNull()
  })
})
