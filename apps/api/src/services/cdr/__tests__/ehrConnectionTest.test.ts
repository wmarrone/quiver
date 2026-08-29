import { describe, expect, it } from 'vitest'
import {
  classifyPracticeBinding,
  formatMismatchError,
  formatProbeSummary,
  formatUnboundLastTestError,
  parseUnboundPracticeFromError,
  staffPatientWarning,
} from '../ehrConnectionTest'

const okProbes = {
  clinic: { ok: true },
  staff: { ok: true },
  patient: { ok: true },
}

describe('ehrConnectionTest helpers', () => {
  it('classifyPracticeBinding treats blank org id as unbound and trims', () => {
    expect(classifyPracticeBinding('1333', null)).toBe('unbound')
    expect(classifyPracticeBinding('1333', '  ')).toBe('unbound')
    expect(classifyPracticeBinding('1333', '1333 ')).toBe('match')
    expect(classifyPracticeBinding('1333', '9999')).toBe('mismatch')
  })

  it('round-trips unbound last-test error into a practice card', () => {
    const error = formatUnboundLastTestError({
      id: '1333',
      name: 'Hub Hearing',
      timezone: 'us/central',
    })
    expect(error).toBe(
      'Suno practice 1333 — Hub Hearing (us/central). Enter this id as the org EHR practice id, then Test connection again.',
    )
    expect(parseUnboundPracticeFromError(error)).toEqual({
      id: '1333',
      name: 'Hub Hearing',
      timezone: 'us/central',
    })
  })

  it('keeps a parenthetical practice name when parsing timezone', () => {
    const error = formatUnboundLastTestError({
      id: '1333',
      name: 'Hub Hearing (Main)',
      timezone: 'us/central',
    })
    expect(parseUnboundPracticeFromError(error)).toEqual({
      id: '1333',
      name: 'Hub Hearing (Main)',
      timezone: 'us/central',
    })
  })

  it('parses timezone-only and id-only unbound lines', () => {
    expect(
      parseUnboundPracticeFromError(
        formatUnboundLastTestError({ id: '1333', timezone: 'us/central' }),
      ),
    ).toEqual({ id: '1333', timezone: 'us/central' })
    expect(parseUnboundPracticeFromError(formatUnboundLastTestError({ id: '1333' }))).toEqual({
      id: '1333',
    })
  })

  it('formatProbeSummary and mismatch include both ids without inventing a write', () => {
    expect(formatProbeSummary(okProbes)).toBe('Clinics: ok Staff: ok Patients: ok')
    expect(
      formatMismatchError({ id: '1333', name: 'Hub Hearing' }, '9999', okProbes),
    ).toContain('1333')
    expect(
      formatMismatchError({ id: '1333', name: 'Hub Hearing' }, '9999', okProbes),
    ).toContain('9999')
  })

  it('staffPatientWarning is null when both diagnostics succeeded', () => {
    expect(staffPatientWarning(okProbes)).toBeNull()
    expect(
      staffPatientWarning({
        ...okProbes,
        staff: { ok: false, error: 'Suno returned 403 GET https://example.test/v1/staff/ (limit=1)' },
      }),
    ).toMatch(/Staff:/)
  })
})
