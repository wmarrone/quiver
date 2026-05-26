import { describe, expect, it } from 'vitest'
import { hashSunoEhrUserV1Payload } from '../sunoEhrUserHashRecipe'

describe('sunoEhrUserHashRecipe', () => {
  it('is stable for identical user payloads', () => {
    const payload = {
      id: 9,
      first_name: 'Jane',
      last_name: 'Audiologist',
      is_provider: true,
    }
    const a = hashSunoEhrUserV1Payload(payload)
    const b = hashSunoEhrUserV1Payload(payload)
    expect(a.hex).toBe(b.hex)
  })
})
