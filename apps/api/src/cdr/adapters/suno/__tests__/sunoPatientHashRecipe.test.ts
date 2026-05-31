import { describe, expect, it } from 'vitest'
import {
  buildSunoPatientV1HashInput,
  canonicalizeJson,
  hashSunoPatientV1Payload,
} from '../sunoPatientHashRecipe'

describe('hashSunoPatientV1Payload', () => {
  it('returns stable hex for the same demographics', () => {
    const a = {
      id: 1,
      first_name: 'Jane',
      last_name: 'Doe',
      emergency_contact_first_name: 'Bob',
      emergency_contact_last_name: 'Smith',
    }
    const b = {
      id: 1,
      first_name: 'Jane',
      last_name: 'Doe',
      emergency_contact_first_name: 'Alice',
      emergency_contact_last_name: 'Jones',
    }
    expect(hashSunoPatientV1Payload(a).hex).toBe(hashSunoPatientV1Payload(b).hex)
  })

  it('changes when a hashed field changes', () => {
    const a = { id: 1, first_name: 'Jane', last_name: 'Doe' }
    const b = { id: 1, first_name: 'Janet', last_name: 'Doe' }
    expect(hashSunoPatientV1Payload(a).hex).not.toBe(hashSunoPatientV1Payload(b).hex)
  })
})

describe('canonicalizeJson', () => {
  it('sorts object keys deterministically', () => {
    const a = canonicalizeJson({ z: 1, a: { y: 2, b: 3 } })
    expect(JSON.stringify(a)).toBe(JSON.stringify({ a: { b: 3, y: 2 }, z: 1 }))
  })
})

describe('buildSunoPatientV1HashInput', () => {
  it('returns null for non-objects', () => {
    expect(buildSunoPatientV1HashInput(null)).toBeNull()
  })
})
