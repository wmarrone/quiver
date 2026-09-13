import { describe, expect, it } from 'vitest'
import {
  MISSING_ORG_NAME,
  formatEhrBindingLabel,
  formatOrgNameWithEhrBinding,
  requireSunoEhrSystem,
  truncateOrgNameWithEhrBinding,
} from '../ehrSystems.js'

describe('requireSunoEhrSystem', () => {
  it('returns suno from the live catalog', () => {
    expect(requireSunoEhrSystem().key).toBe('suno')
    expect(requireSunoEhrSystem().code).toBe(1)
  })
})

describe('formatEhrBindingLabel', () => {
  it('returns vendor and practice id when both are set', () => {
    expect(formatEhrBindingLabel(1, '1333')).toBe('Suno 1333')
  })

  it('returns vendor only when practice id is missing', () => {
    expect(formatEhrBindingLabel(1, null)).toBe('Suno')
    expect(formatEhrBindingLabel(1, '  ')).toBe('Suno')
  })

  it('returns practice id only when vendor is missing', () => {
    expect(formatEhrBindingLabel(null, '1333')).toBe('1333')
  })

  it('returns null when both are unset', () => {
    expect(formatEhrBindingLabel(null, null)).toBeNull()
    expect(formatEhrBindingLabel(undefined, undefined)).toBeNull()
  })
})

describe('formatOrgNameWithEhrBinding', () => {
  it('appends binding in parentheses when bound', () => {
    expect(formatOrgNameWithEhrBinding({ name: 'Acme Hearing', ehrSystem: 1, ehrPracticeId: '1333' })).toBe(
      'Acme Hearing (Suno 1333)',
    )
  })

  it('returns the legal name when unbound', () => {
    expect(formatOrgNameWithEhrBinding({ name: 'Acme Hearing', ehrSystem: null, ehrPracticeId: null })).toBe(
      'Acme Hearing',
    )
  })

  it('returns em dash when org is missing or nameless and unbound', () => {
    expect(formatOrgNameWithEhrBinding(null)).toBe(MISSING_ORG_NAME)
    expect(formatOrgNameWithEhrBinding({ name: '  ', ehrSystem: null, ehrPracticeId: null })).toBe(
      MISSING_ORG_NAME,
    )
  })

  it('returns binding alone when name is empty but bound', () => {
    expect(formatOrgNameWithEhrBinding({ name: '', ehrSystem: 1, ehrPracticeId: '1333' })).toBe(
      'Suno 1333',
    )
  })
})

describe('truncateOrgNameWithEhrBinding', () => {
  it('keeps the practice id when the legal name is truncated', () => {
    const label = truncateOrgNameWithEhrBinding(
      {
        name: 'Acme Hearing Center of the Midwest',
        ehrSystem: 1,
        ehrPracticeId: '1333',
      },
      28,
    )
    expect(label.endsWith('(Suno 1333)')).toBe(true)
    expect(label.includes('…')).toBe(true)
    expect(label.length).toBeLessThanOrEqual(28)
  })

  it('returns the full formatted name when it fits', () => {
    expect(
      truncateOrgNameWithEhrBinding({ name: 'Acme', ehrSystem: 1, ehrPracticeId: '9' }, 28),
    ).toBe('Acme (Suno 9)')
  })
})
