import { describe, expect, it } from 'vitest'
import { closeReversalsFromFacts, countCloseReversals } from '../closeReversal'
import { sqlRankedHearingTestEvents } from '../../vcp/vcpHearingTestEvents'

const window = {
  startDateInclusive: '2026-03-01',
  endDateExclusive: '2026-04-01',
  salesThroughDateExclusive: '2026-04-02',
}

const event = {
  orgId: 1,
  patientId: 9,
  testDate: '2026-01-15',
  locationId: 4,
  bookedChannel: 'tpa' as const,
  opportunistic: false,
  patientType: 'new' as const,
}

describe('closeReversalsFromFacts', () => {
  it('does not reverse a partial return while another window line is still out', () => {
    const rows = closeReversalsFromFacts(
      [event],
      [line('a', '2026-01-20', '2026-03-10', null), line('b', '2026-01-21', null, null)],
      window,
    )
    expect(rows).toEqual([])
  })

  it('reverses in the month of the return that completes it, not the test month', () => {
    const rows = closeReversalsFromFacts(
      [event],
      [line('a', '2026-01-20', '2026-03-10', null)],
      window,
    )
    expect(rows).toEqual([
      expect.objectContaining({
        locationId: 4,
        returnYear: 2026,
        returnMonth: 3,
        patientType: 'new',
        bookedChannel: 'tpa',
      }),
    ])
  })

  it('does not reverse an exchange whose replacement is inside the sale window', () => {
    const rows = closeReversalsFromFacts(
      [event],
      [line('a', '2026-01-20', null, '2026-03-10'), line('b', '2026-03-12', null, null)],
      window,
    )
    expect(rows).toEqual([])
  })

  it('reverses an exchange when the replacement is outside the sale window', () => {
    const rows = closeReversalsFromFacts(
      [event],
      [line('a', '2026-01-20', null, '2026-03-10'), line('b', '2026-05-01', null, null)],
      window,
    )
    expect(rows).toHaveLength(1)
  })

  it('does not add a repurchase reversal to tested-not-sold', () => {
    const rows = closeReversalsFromFacts(
      [{ ...event, patientType: 'repurchase', bookedChannel: 'private' }],
      [line('a', '2026-01-20', '2026-03-10', null)],
      window,
    )
    expect(rows[0]?.patientType).toBe('repurchase')
    expect(countCloseReversals(rows)[0]?.closeReversalRepurchaseCount).toBe(1)
    expect(countCloseReversals(rows)[0]?.closeReversalNewCount).toBe(0)
  })

  it('does not change the test month when the return is outside the reporting window', () => {
    const rows = closeReversalsFromFacts(
      [event],
      [line('a', '2026-01-20', '2026-02-10', null)],
      window,
    )
    expect(rows).toEqual([])
  })

  it('counts a booked-TPA sale billed private on the cross counter', () => {
    const rows = closeReversalsFromFacts(
      [event],
      [line('a', '2026-01-20', '2026-03-10', null)],
      window,
    )
    expect(countCloseReversals(rows)[0]).toMatchObject({
      closeReversalNewCount: 1,
      closeReversalBookedTpaCount: 1,
      closeReversalBookedTpaBilledPrivateCount: 1,
      closeReversalBookedPrivateBilledTpaCount: 0,
    })
  })

  it('does not reverse a later test that was never the new-patient close', () => {
    const rows = closeReversalsFromFacts(
      [
        { ...event, testDate: '2025-01-15', rank: 1 },
        { ...event, testDate: '2026-01-15', rank: 2, patientType: 'new' },
      ],
      [line('a', '2026-01-20', '2026-03-10', null)],
      window,
    )
    expect(rows).toEqual([])
  })

  it('reverses once when two tests share one sale window', () => {
    const rows = closeReversalsFromFacts(
      [event, { ...event, testDate: '2026-01-20', rank: 2, patientType: 'new' }],
      [line('a', '2026-01-21', '2026-03-10', null)],
      window,
    )
    expect(rows).toHaveLength(1)
    expect(rows[0]?.patientType).toBe('new')
  })

  it('classifies a first test and a later repurchase test separately', () => {
    const rows = closeReversalsFromFacts(
      [
        { ...event, testDate: '2025-11-01', rank: 1 },
        { ...event, testDate: '2026-02-01', rank: 2, patientType: 'repurchase' },
      ],
      [
        line('old', '2025-11-10', '2026-03-10', null),
        line('next', '2026-02-10', '2026-03-12', null),
      ],
      window,
    )
    expect(rows.map((row) => row.patientType).sort()).toEqual(['new', 'repurchase'])
  })

  it('counts a booked-private sale billed TPA on the other cross counter', () => {
    const rows = closeReversalsFromFacts(
      [{ ...event, bookedChannel: 'private' }],
      [{ ...line('a', '2026-01-20', '2026-03-10', null), managedCare: true }],
      window,
    )
    expect(countCloseReversals(rows)[0]).toMatchObject({
      closeReversalBookedTpaCount: 0,
      closeReversalBookedTpaBilledPrivateCount: 0,
      closeReversalBookedPrivateBilledTpaCount: 1,
    })
  })
})

describe('sqlRankedHearingTestEvents', () => {
  it('ranks inside the hearing-test union, before any later join', () => {
    const sql = sqlRankedHearingTestEvents()
    expect(sql.trimStart().startsWith('SELECT hearing_tests.*')).toBe(true)
    expect(sql).toContain('ROW_NUMBER() OVER (PARTITION BY org_id, patient_id')
    expect(sql.indexOf('ROW_NUMBER()')).toBeLessThan(sql.indexOf(') hearing_tests'))
    expect(sql).not.toContain('cand')
  })
})

function line(
  lineId: string,
  issuedOn: string,
  returnedOn: string | null,
  exchangedOn: string | null,
) {
  return {
    orgId: 1,
    patientId: 9,
    lineId,
    issuedOn,
    returnedOn,
    exchangedOn,
    managedCare: false,
  }
}
