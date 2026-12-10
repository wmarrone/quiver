import { describe, expect, it } from 'vitest'
import { isExcludedVisitStatus, normalizeVisitStatus } from '../visitStatus'

describe('visitStatus shared CDR helpers (Bob code R1 SF-2)', () => {
  it('normalizeVisitStatus trims and lowercases nullable values consistently', () => {
    expect(normalizeVisitStatus(null)).toBe('')
    expect(normalizeVisitStatus(undefined)).toBe('')
    expect(normalizeVisitStatus('   ')).toBe('')
    expect(normalizeVisitStatus('  Completed ')).toBe('completed')
    expect(normalizeVisitStatus('No_Show')).toBe('no_show')
  })

  it('isExcludedVisitStatus excludes canceled, no_show, rescheduled, and draft only', () => {
    for (const status of [
      'canceled',
      'no_show',
      'rescheduled',
      'draft',
      ' CANCELED ',
      'No_Show',
      'Rescheduled',
      'DRAFT',
    ]) {
      expect(isExcludedVisitStatus(status), `expected excluded: ${status}`).toBe(true)
    }

    for (const status of [
      null,
      undefined,
      '',
      '   ',
      'confirmed',
      'unconfirmed',
      'arrived',
      'ready',
      'completed',
    ]) {
      expect(isExcludedVisitStatus(status), `expected included: ${String(status)}`).toBe(false)
    }
  })
})
