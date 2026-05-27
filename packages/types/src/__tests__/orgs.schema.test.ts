import { describe, expect, it } from 'vitest'
import { createOrgRequestSchema, ehrBindingFormSchema, orgEditFormSchema } from '../schemas/orgs.js'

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

describe('ehrBindingFormSchema', () => {
  it('requires practice id when EHR system is set', () => {
    const r = ehrBindingFormSchema.safeParse({ ehrSystem: 1, ehrPracticeId: '  ' })
    expect(r.success).toBe(false)
  })

  it('accepts Suno binding', () => {
    const r = ehrBindingFormSchema.safeParse({ ehrSystem: 1, ehrPracticeId: 'practice-1' })
    expect(r.success).toBe(true)
  })
})
