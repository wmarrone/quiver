import { describe, expect, it } from 'vitest'
import {
  createOrgFromScenarioRequestSchema,
  createOrgRequestSchema,
  ehrBindingFormSchema,
  orgEditFormSchema,
} from '../schemas/orgs.js'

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

describe('createOrgFromScenarioRequestSchema', () => {
  it('accepts a practice with parentOrgSlug', () => {
    const r = createOrgFromScenarioRequestSchema.safeParse({
      scenarioId: 'owned_clinic',
      org: { name: 'Clinic', type: 2 },
      accessFamilies: { clinical: true, financial: true, operational: true },
      parentOrgSlug: 'arrownet',
    })
    expect(r.success).toBe(true)
  })

  it('rejects related owning_network (use parentOrgSlug)', () => {
    const r = createOrgFromScenarioRequestSchema.safeParse({
      scenarioId: 'owned_clinic',
      org: { name: 'Clinic', type: 2 },
      related: [{ role: 'owning_network', orgSlug: 'arrownet' }],
    })
    expect(r.success).toBe(false)
  })

  it('rejects investor clinical or operational families', () => {
    const r = createOrgFromScenarioRequestSchema.safeParse({
      scenarioId: 'investor',
      org: { name: 'Fund', type: 7 },
      accessFamilies: { clinical: true, financial: true, operational: false },
    })
    expect(r.success).toBe(false)
  })

  it('rejects support clinical without HIPAA BA', () => {
    const r = createOrgFromScenarioRequestSchema.safeParse({
      scenarioId: 'partner_vendor',
      org: { name: 'RCM Co', type: 5 },
      accessFamilies: { clinical: true, financial: false, operational: true },
    })
    expect(r.success).toBe(false)
  })

  it('rejects support clinical with HIPAA BA but no support_client edge', () => {
    const r = createOrgFromScenarioRequestSchema.safeParse({
      scenarioId: 'partner_vendor',
      org: { name: 'RCM Co', type: 5 },
      accessFamilies: { clinical: true, financial: false, operational: true },
      isHipaaBa: true,
    })
    expect(r.success).toBe(false)
    if (!r.success) {
      const issue = r.error.issues.find((i) => i.path[0] === 'related')
      expect(issue?.message).toContain('at least one client organization')
    }
  })

  it('accepts support clinical with HIPAA BA', () => {
    const r = createOrgFromScenarioRequestSchema.safeParse({
      scenarioId: 'partner_vendor',
      org: { name: 'RCM Co', type: 5 },
      accessFamilies: { clinical: true, financial: false, operational: true },
      isHipaaBa: true,
      related: [{ role: 'support_client', create: { name: 'Client Net', type: 1 } }],
    })
    expect(r.success).toBe(true)
  })

  it('rejects advanced Support Service clinical without HIPAA BA', () => {
    const r = createOrgFromScenarioRequestSchema.safeParse({
      scenarioId: 'advanced',
      org: { name: 'RCM Co', type: 5 },
      accessFamilies: { clinical: true, financial: false, operational: true },
    })
    expect(r.success).toBe(false)
  })

  it('accepts advanced Support Service clinical with HIPAA BA', () => {
    const r = createOrgFromScenarioRequestSchema.safeParse({
      scenarioId: 'advanced',
      org: { name: 'RCM Co', type: 5 },
      accessFamilies: { clinical: true, financial: false, operational: true },
      isHipaaBa: true,
      related: [{ role: 'support_client', create: { name: 'Client Net', type: 1 } }],
    })
    expect(r.success).toBe(true)
  })
})
