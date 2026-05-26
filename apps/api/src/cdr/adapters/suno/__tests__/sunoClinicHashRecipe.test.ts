import { describe, expect, it } from 'vitest'
import { hashSunoClinicV1Payload } from '../sunoClinicHashRecipe'

describe('sunoClinicHashRecipe', () => {
  it('is stable for identical clinic payloads', () => {
    const payload = {
      id: 1,
      name: 'Main',
      city: 'Austin',
      is_active: true,
    }
    const a = hashSunoClinicV1Payload(payload)
    const b = hashSunoClinicV1Payload(payload)
    expect(a.hex).toBe(b.hex)
  })
})
