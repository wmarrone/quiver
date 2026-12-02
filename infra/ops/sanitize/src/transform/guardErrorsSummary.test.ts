import { describe, expect, it } from 'vitest'
import { errorsSummaryKeyOk, guardErrorsSummary } from './guardErrorsSummary.js'

describe('errors_summary_counts (Appendix A.6)', () => {
  it('nulls strings and keeps nested number maps', () => {
    expect(
      guardErrorsSummary({
        records_seen_by_kind: { visit: 4 },
        noah_es: { stopReason: 'jane doe', fieldsOmitted: { a: 2 } },
        retry: true,
      }),
    ).toEqual({
      records_seen_by_kind: { visit: 4 },
      noah_es: { stopReason: null, fieldsOmitted: { a: 2 } },
      retry: true,
    })
  })

  it('removes keys that are not short identifiers or that contain six digits', () => {
    expect(
      guardErrorsSummary({
        records_seen_by_kind: { visit: 4, 'jane doe': 3, id1234567: 1 },
        retry: true,
      }),
    ).toEqual({ records_seen_by_kind: { visit: 4 }, retry: true })
    expect(errorsSummaryKeyOk('visit')).toBe(true)
    expect(errorsSummaryKeyOk('a'.repeat(64))).toBe(true)
    expect(errorsSummaryKeyOk('a'.repeat(65))).toBe(false)
    expect(errorsSummaryKeyOk('id12345')).toBe(true)
    expect(errorsSummaryKeyOk('123456')).toBe(false)
    expect(errorsSummaryKeyOk('')).toBe(false)
    expect(
      guardErrorsSummary({ counts: [1, 2], label: 'text', n: 1.5, flag: false, empty: null }),
    ).toEqual({
      counts: null,
      label: null,
      n: 1.5,
      flag: false,
      empty: null,
    })
    expect(guardErrorsSummary('text')).toBeNull()
    expect(guardErrorsSummary(4)).toBe(4)
    expect(guardErrorsSummary(Number.NaN)).toBeNull()
    expect(guardErrorsSummary(null)).toBeNull()
    expect(guardErrorsSummary(undefined)).toBeNull()
    expect(guardErrorsSummary(1n)).toBeNull()
    expect(guardErrorsSummary([])).toBeNull()
  })

  it('guards QVR-247 time_budget interrupted_reason and auth kind_errors fields (BH247P-4)', () => {
    expect(
      guardErrorsSummary({
        interrupted_reason: 'time_budget',
        kind_errors: [
          {
            kind: 'patient',
            error: 'Suno auth error (HTTP 401)',
            httpStatus: 401,
            isAuthError: true,
          },
        ],
        records_seen_by_kind: { patient: 3, visit: 2 },
      }),
    ).toEqual({
      interrupted_reason: null,
      kind_errors: null,
      records_seen_by_kind: { patient: 3, visit: 2 },
    })

    expect(
      guardErrorsSummary({
        auth_detail: {
          httpStatus: 401,
          isAuthError: true,
          error: 'Suno auth error (HTTP 401)',
        },
      }),
    ).toEqual({
      auth_detail: {
        httpStatus: 401,
        isAuthError: true,
        error: null,
      },
    })

    expect(errorsSummaryKeyOk('interrupted_reason')).toBe(true)
    expect(errorsSummaryKeyOk('httpStatus')).toBe(true)
    expect(errorsSummaryKeyOk('isAuthError')).toBe(true)
  })
})
