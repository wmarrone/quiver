import { describe, expect, it } from 'vitest'
import {
  NONCLINICAL_SCOPES,
  NONCLINICAL_SCOPE_BY_CODE,
  NONCLINICAL_SCOPE_BY_KEY,
  isNonclinicalScopeKey,
} from '../index.js'

describe('nonclinical scopes', () => {
  it('round-trips none/practice/units', () => {
    expect(NONCLINICAL_SCOPES.map((t) => t.key)).toEqual(['none', 'practice', 'units'])
    for (const t of NONCLINICAL_SCOPES) {
      expect(NONCLINICAL_SCOPE_BY_CODE.get(t.code)?.key).toBe(t.key)
      expect(NONCLINICAL_SCOPE_BY_KEY.get(t.key)?.code).toBe(t.code)
      expect(isNonclinicalScopeKey(t.key)).toBe(true)
    }
    expect(isNonclinicalScopeKey('unrestricted')).toBe(false)
  })
})
