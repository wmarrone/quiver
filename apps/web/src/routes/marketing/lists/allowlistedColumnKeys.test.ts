import { describe, expect, it } from 'vitest'
import { MARKETING_SUPPORT_LIST_DENIED_COLUMN_KEYS } from '@quiver/types'
import { allowlistedColumnKeys } from './allowlistedColumnKeys'

describe('allowlistedColumnKeys', () => {
  it('keeps closed-union keys and drops unknown or denied strings', () => {
    const kept = allowlistedColumnKeys([
      'patient.slug',
      'ehr_id',
      'patient.email',
      'notes',
      'patient.secondary_phone',
    ])
    expect(kept).toEqual(['patient.slug', 'patient.email'])
    for (const denied of MARKETING_SUPPORT_LIST_DENIED_COLUMN_KEYS) {
      expect(allowlistedColumnKeys([denied])).toEqual([])
    }
  })
})
