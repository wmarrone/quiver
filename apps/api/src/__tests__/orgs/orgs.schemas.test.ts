import { describe, expect, it } from 'vitest'
import { parseCreateOrgBody, parsePatchOrgBody } from '../../schemas/orgs'

describe('parseCreateOrgBody', () => {
  it('accepts minimal valid body', () => {
    const r = parseCreateOrgBody({ name: ' Acme ', type: 2 })
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value).toEqual({ name: 'Acme', type: 2 })
    }
  })

  it('rejects unknown org type', () => {
    const r = parseCreateOrgBody({ name: 'A', type: 99 })
    expect(r.ok).toBe(false)
  })
})

describe('parsePatchOrgBody', () => {
  it('allows deactivatedAt null for reactivation', () => {
    const r = parsePatchOrgBody({ deactivatedAt: null })
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value).toEqual({ deactivatedAt: null })
    }
  })

  it('rejects non-null deactivatedAt', () => {
    const r = parsePatchOrgBody({ deactivatedAt: '2020-01-01' })
    expect(r.ok).toBe(false)
  })
})
