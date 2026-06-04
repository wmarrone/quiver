import { createOrgRequestSchema, patchOrgRequestSchema } from '@quiver/types'
import { describe, expect, it } from 'vitest'
import { parseBody } from '../../util/zodBody'

describe('org request schemas (API)', () => {
  it('createOrgRequestSchema accepts minimal valid body', () => {
    const r = parseBody({ name: ' Acme ', type: 2 }, createOrgRequestSchema)
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value).toEqual({ name: 'Acme', type: 2 })
    }
  })

  it('rejects unknown org type', () => {
    const r = parseBody({ name: 'A', type: 99 }, createOrgRequestSchema)
    expect(r.ok).toBe(false)
  })

  it('rejects unknown keys on create', () => {
    const r = parseBody({ name: 'A', type: 2, foo: 1 } as never, createOrgRequestSchema)
    expect(r.ok).toBe(false)
  })

  it('rejects platform org type on create', () => {
    const r = parseBody({ name: 'A', type: 0 }, createOrgRequestSchema)
    expect(r.ok).toBe(false)
  })

  it('accepts optional ehrSystem and ehrPracticeId', () => {
    const r = parseBody(
      { name: 'Clinic', type: 2, ehrSystem: 1, ehrPracticeId: '1333' },
      createOrgRequestSchema,
    )
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value).toEqual({ name: 'Clinic', type: 2, ehrSystem: 1, ehrPracticeId: '1333' })
    }
  })

  it('rejects invalid ehrSystem code', () => {
    const r = parseBody({ name: 'Clinic', type: 2, ehrSystem: 99 }, createOrgRequestSchema)
    expect(r.ok).toBe(false)
  })
})

describe('patchOrgRequestSchema', () => {
  it('allows deactivatedAt null for reactivation', () => {
    const r = parseBody({ deactivatedAt: null }, patchOrgRequestSchema)
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value).toEqual({ deactivatedAt: null })
    }
  })

  it('rejects non-null deactivatedAt', () => {
    const r = parseBody({ deactivatedAt: '2020-01-01' }, patchOrgRequestSchema)
    expect(r.ok).toBe(false)
  })

  it('rejects empty patch', () => {
    const r = parseBody({}, patchOrgRequestSchema)
    expect(r.ok).toBe(false)
  })

  it('allows clearing ehr with nulls', () => {
    const r = parseBody({ ehrSystem: null, ehrPracticeId: null }, patchOrgRequestSchema)
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value).toEqual({ ehrSystem: null, ehrPracticeId: null })
    }
  })
})
