import { describe, expect, it } from 'vitest'
import {
  assignVariant,
  firstSendAt,
  isAlreadyEnrolled,
  isInsideSendingHours,
  nextSendAtAfterStep,
  normalizeSequenceName,
  splitEnrolments,
  substituteTemplateVariables,
  validateSequenceName,
  validateStep,
  validateSteps,
} from '@/lib/sequences'

describe('validateSequenceName', () => {
  it('requires a name', () => {
    expect(validateSequenceName('')).toBe('A name is required.')
    expect(validateSequenceName('   ')).toBe('A name is required.')
  })

  it('rejects names over 100 characters', () => {
    expect(validateSequenceName('x'.repeat(101))).toBe('Keep the name to 100 characters or fewer.')
  })

  it('accepts a normal name', () => {
    expect(validateSequenceName('Nairobi schools — first touch')).toBeNull()
  })
})

describe('normalizeSequenceName', () => {
  it('trims surrounding whitespace', () => {
    expect(normalizeSequenceName('  Nairobi schools  ')).toBe('Nairobi schools')
  })
})

describe('validateStep', () => {
  it('rejects an unknown step type', () => {
    expect(validateStep({ stepType: 'sms', delayDays: 0, subject: null, body: null, taskText: null, templateId: null, variantBSubject: null, variantBBody: null } as never, 0)).toBe('Step 1: choose email, task or call.')
  })

  it('requires a subject and body for an email step without a template', () => {
    expect(validateStep({ stepType: 'email', delayDays: 0, subject: '', body: 'Hello', taskText: null, templateId: null, variantBSubject: null, variantBBody: null }, 0)).toBe('Step 1: an email step needs a subject (or a template).')
    expect(validateStep({ stepType: 'email', delayDays: 0, subject: 'Hi', body: '', taskText: null, templateId: null, variantBSubject: null, variantBBody: null }, 0)).toBe('Step 1: an email step needs a body (or a template).')
  })

  it('accepts an email step that uses a template', () => {
    expect(validateStep({ stepType: 'email', delayDays: 2, subject: null, body: null, taskText: null, templateId: 'template-1', variantBSubject: null, variantBBody: null }, 0)).toBeNull()
  })

  it('requires text for task and call steps', () => {
    expect(validateStep({ stepType: 'task', delayDays: 0, subject: null, body: null, taskText: '  ', templateId: null, variantBSubject: null, variantBBody: null }, 0)).toBe('Step 1: a task step needs the task text.')
    expect(validateStep({ stepType: 'call', delayDays: 0, subject: null, body: null, taskText: 'Call to confirm the demo', templateId: null, variantBSubject: null, variantBBody: null }, 0)).toBeNull()
  })

  it('rejects a negative or non-whole delay', () => {
    expect(validateStep({ stepType: 'email', delayDays: -1, subject: 'A', body: 'B', taskText: null, templateId: null, variantBSubject: null, variantBBody: null }, 0)).toBe('Step 1: delay must be a whole number of days, zero or more.')
    expect(validateStep({ stepType: 'email', delayDays: 1.5, subject: 'A', body: 'B', taskText: null, templateId: null, variantBSubject: null, variantBBody: null }, 0)).toBe('Step 1: delay must be a whole number of days, zero or more.')
  })

  it('numbers the step in the message', () => {
    expect(validateStep({ stepType: 'email', delayDays: 0, subject: '', body: '', taskText: null, templateId: null, variantBSubject: null, variantBBody: null }, 2)).toBe('Step 3: an email step needs a subject (or a template).')
  })
})

describe('validateSteps', () => {
  it('requires at least one step', () => {
    expect(validateSteps([])).toBe('Add at least one step.')
  })

  it('accepts a valid step list', () => {
    expect(validateSteps([{ stepType: 'email', delayDays: 0, subject: 'Hi', body: 'Hello', taskText: null, templateId: null, variantBSubject: null, variantBBody: null }])).toBeNull()
  })
})

describe('splitEnrolments and isAlreadyEnrolled', () => {
  it('blocks a prospect already enrolled', () => {
    const result = splitEnrolments(['lead-1', 'lead-2'], ['lead-2', 'lead-3'])
    expect(result.alreadyEnrolled).toEqual(['lead-2'])
    expect(result.toEnrol).toEqual(['lead-3'])
  })

  it('dedupes the requested list', () => {
    const result = splitEnrolments([], ['lead-1', 'lead-1', 'lead-2'])
    expect(result.toEnrol).toEqual(['lead-1', 'lead-2'])
  })

  it('reports enrolment membership', () => {
    expect(isAlreadyEnrolled(['lead-1'], 'lead-1')).toBe(true)
    expect(isAlreadyEnrolled(['lead-1'], 'lead-2')).toBe(false)
  })
})

describe('assignVariant', () => {
  it('splits deterministically and roughly evenly', () => {
    const variants = Array.from({ length: 100 }, (_, index) => assignVariant(`enrollment-${index}`))
    expect(variants.filter((variant) => variant === 'A').length).toBeGreaterThan(30)
    expect(variants.filter((variant) => variant === 'B').length).toBeGreaterThan(30)
    expect(assignVariant('enrollment-7')).toBe(assignVariant('enrollment-7'))
  })
})

describe('substituteTemplateVariables', () => {
  it('replaces business, contact and sender placeholders', () => {
    expect(substituteTemplateVariables('Hi {{contact_name}} from {{business_name}} — {{sender_name}}', { businessName: 'Acorn', contactName: 'Anne', senderName: 'Wilson' })).toBe('Hi Anne from Acorn — Wilson')
  })

  it('leaves unknown placeholders alone', () => {
    expect(substituteTemplateVariables('Hi {{name}}', { businessName: 'Acorn', contactName: 'Anne' })).toBe('Hi {{name}}')
  })

  it('empties a missing contact name', () => {
    expect(substituteTemplateVariables('Hi {{contact_name}}', { businessName: 'Acorn', contactName: null })).toBe('Hi ')
  })
})

describe('isInsideSendingHours', () => {
  it('accepts a weekday morning in Nairobi', () => {
    // Monday 2026-12-14 10:00 EAT = 07:00 UTC
    expect(isInsideSendingHours(new Date('2026-12-14T07:00:00Z'))).toBe(true)
  })

  it('rejects a weekday evening in Nairobi', () => {
    // Monday 2026-12-14 18:00 EAT = 15:00 UTC
    expect(isInsideSendingHours(new Date('2026-12-14T15:00:00Z'))).toBe(false)
  })

  it('rejects Saturday even at midday', () => {
    // Saturday 2026-12-19 12:00 EAT = 09:00 UTC
    expect(isInsideSendingHours(new Date('2026-12-19T09:00:00Z'))).toBe(false)
  })

  it('rejects Sunday', () => {
    // Sunday 2026-12-20 10:00 EAT = 07:00 UTC
    expect(isInsideSendingHours(new Date('2026-12-20T07:00:00Z'))).toBe(false)
  })

  it('accepts exactly 08:00 and rejects exactly 17:00', () => {
    expect(isInsideSendingHours(new Date('2026-12-14T05:00:00Z'))).toBe(true)
    expect(isInsideSendingHours(new Date('2026-12-14T14:00:00Z'))).toBe(false)
  })
})

describe('firstSendAt and nextSendAtAfterStep', () => {
  it('schedules the first step after its delay', () => {
    const now = new Date('2026-12-11T06:00:00Z')
    expect(firstSendAt(now, 2)).toBe(new Date('2026-12-13T06:00:00Z').toISOString())
  })

  it('schedules the next step after the current step delay', () => {
    const now = new Date('2026-12-11T06:00:00Z')
    expect(nextSendAtAfterStep(now, 3)).toBe(new Date('2026-12-14T06:00:00Z').toISOString())
  })

  it('never schedules before now for a zero delay', () => {
    const now = new Date('2026-12-11T06:00:00Z')
    expect(new Date(firstSendAt(now, 0)).getTime()).toBe(now.getTime())
  })
})
