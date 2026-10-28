import { describe, expect, it } from 'vitest'
import { recomputeRptPatientCohortsRequestSchema } from '../rptPatientCohorts.js'

describe('recomputeRptPatientCohortsRequestSchema', () => {
  it('accepts YYYY-MM from/to', () => {
    const parsed = recomputeRptPatientCohortsRequestSchema.safeParse({
      from: '2025-07',
      to: '2026-06',
    })
    expect(parsed.success).toBe(true)
  })

  it('accepts empty body to rebuild from earliest data through current month', () => {
    const parsed = recomputeRptPatientCohortsRequestSchema.safeParse({})
    expect(parsed.success).toBe(true)
  })

  it('accepts partial range overrides', () => {
    const parsed = recomputeRptPatientCohortsRequestSchema.safeParse({ to: '2026-06' })
    expect(parsed.success).toBe(true)
  })

  it('rejects invalid month format', () => {
    const parsed = recomputeRptPatientCohortsRequestSchema.safeParse({
      from: '2025-7',
      to: '2026-06',
    })
    expect(parsed.success).toBe(false)
  })

  it('accepts and ignores version', () => {
    expect(recomputeRptPatientCohortsRequestSchema.safeParse({ version: 1 }).success).toBe(true)
    expect(recomputeRptPatientCohortsRequestSchema.safeParse({ version: 'nope' }).success).toBe(
      true,
    )
  })

  it('rejects extra fields', () => {
    const parsed = recomputeRptPatientCohortsRequestSchema.safeParse({
      from: '2025-07',
      to: '2026-06',
      orgSlug: 'acme',
    })
    expect(parsed.success).toBe(false)
  })
})
