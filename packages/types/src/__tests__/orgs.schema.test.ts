import { describe, expect, it } from 'vitest'
import { createOrgRequestSchema, orgEditFormSchema } from '../schemas/orgs.js'

describe('createOrgRequestSchema (API, strict)', () => {
  it('accepts minimal valid body', () => {
    const r = createOrgRequestSchema.safeParse({ name: 'Acme', type: 2 })
    expect(r.success).toBe(true)
  })

  it('rejects empty name', () => {
    const r = createOrgRequestSchema.safeParse({ name: '   ', type: 2 })
    expect(r.success).toBe(false)
  })

  it('rejects invalid type', () => {
    const r = createOrgRequestSchema.safeParse({ name: 'Acme', type: 99 })
    expect(r.success).toBe(false)
  })

  it('rejects platform org type (reserved for migration)', () => {
    const r = createOrgRequestSchema.safeParse({ name: 'Acme', type: 0 })
    expect(r.success).toBe(false)
  })

  it('rejects unknown keys', () => {
    const r = createOrgRequestSchema.safeParse({ name: 'Acme', type: 2, extra: 1 })
    expect(r.success).toBe(false)
  })
})

describe('orgEditFormSchema', () => {
  it('accepts valid slug', () => {
    const r = orgEditFormSchema.safeParse({
      name: 'Acme',
      type: 2,
      slug: 'acme1',
      isHipaaCe: false,
      ehrPracticeId: '',
      isPracticeGroup: false,
    })
    expect(r.success).toBe(true)
  })

  it('rejects invalid slug chars', () => {
    const r = orgEditFormSchema.safeParse({
      name: 'Acme',
      type: 2,
      slug: 'bad_slug',
      isHipaaCe: false,
    })
    expect(r.success).toBe(false)
  })
})
