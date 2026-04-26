import { describe, expect, it } from 'vitest'
import { parseCreateLocationBody, parsePatchLocationBody } from '../../schemas/locations'

describe('locations schemas', () => {
  it('parseCreateLocationBody accepts physical', () => {
    const r = parseCreateLocationBody({ name: 'HQ', type: 'physical' })
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value.type).toBe('physical')
      expect(r.value.country).toBe('US')
    }
  })

  it('parseCreateLocationBody rejects invalid type', () => {
    const r = parseCreateLocationBody({ name: 'HQ', type: 'warehouse' })
    expect(r.ok).toBe(false)
  })

  it('parseCreateLocationBody rejects orgId', () => {
    const r = parseCreateLocationBody({ name: 'HQ', type: 'virtual', orgId: 9 })
    expect(r.ok).toBe(false)
  })

  it('parsePatchLocationBody rejects org_id', () => {
    const r = parsePatchLocationBody({ org_id: 1, name: 'N' })
    expect(r.ok).toBe(false)
  })
})
