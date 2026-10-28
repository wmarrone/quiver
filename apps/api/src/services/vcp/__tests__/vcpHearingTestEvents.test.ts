import { describe, expect, it, vi } from 'vitest'
import {
  patientIdsInRepurchaseCohortForEvents,
  REPURCHASE_LOOKBACK_YEARS,
  subtractUtcYears,
} from '../vcpHearingTestEvents.js'

describe('subtractUtcYears', () => {
  it('subtracts calendar years in UTC', () => {
    const testAt = new Date('2026-05-15T14:30:00.000Z')
    expect(subtractUtcYears(testAt, REPURCHASE_LOOKBACK_YEARS).toISOString()).toBe(
      '2022-05-15T00:00:00.000Z',
    )
  })
})

describe('patientIdsInRepurchaseCohortForEvents', () => {
  it('keeps a prior purchase returned on or after the test day, and an exchanged line', async () => {
    const query = vi.fn().mockResolvedValue([{ issuedAt: null }])
    await patientIdsInRepurchaseCohortForEvents(
      { query } as never,
      [7],
      [{ patientId: 3, testDate: '2026-05-15' }],
    )
    const sql = String(query.mock.calls[0]?.[0])
    const binds = query.mock.calls[0]?.[1] as unknown[]
    expect(sql).toContain('line.returned_at IS NULL OR line.returned_at >= ev.test_date')
    expect(sql).not.toContain('exchanged_at')
    expect(binds).toContain('2026-05-15')
    expect(query).toHaveBeenCalledTimes(1)
  })
})
