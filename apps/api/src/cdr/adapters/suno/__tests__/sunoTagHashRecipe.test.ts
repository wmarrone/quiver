import { describe, expect, it } from 'vitest'
import { hashSunoTagV1Payload } from '../sunoTagHashRecipe'
import { projectCdrTagFromSunoV1 } from '../sunoTagProjections'

describe('sunoTagHashRecipe', () => {
  it('includes is_active so toggling it changes the hash', () => {
    const base = { id: 1, name: 'VIP', type: 'Patient', verified: true, is_active: true }
    const active = hashSunoTagV1Payload(base)
    const inactive = hashSunoTagV1Payload({ ...base, is_active: false })
    expect(active.hex).not.toBe(inactive.hex)
    expect(active.hashInput).toEqual(expect.objectContaining({ is_active: true }))
  })

  it('is stable for an identical replay', () => {
    const payload = { id: 1, name: 'VIP', type: 'Patient', is_active: false }
    expect(hashSunoTagV1Payload(payload).hex).toBe(hashSunoTagV1Payload(payload).hex)
  })
})

describe('projectCdrTagFromSunoV1', () => {
  it('sets deactivated_at when is_active is false', () => {
    const projected = projectCdrTagFromSunoV1({
      id: 9,
      name: 'Closed tag',
      type: 'Patient',
      is_active: false,
      updated_at: '2026-01-01T00:00:00Z',
    })
    expect(projected.deactivatedAt).toBeInstanceOf(Date)
    expect(projected.ehrId).toBe('9')
  })

  it('clears deactivated_at when is_active is true', () => {
    const projected = projectCdrTagFromSunoV1({
      id: 9,
      name: 'Open tag',
      is_active: true,
    })
    expect(projected.deactivatedAt).toBeNull()
  })
})
