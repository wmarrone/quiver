import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { kpiHistoryQuery } from '@quiver/types'
import { historyMonths } from '../kpiHistoryReadService'
import {
  decodeKpiHistoryCursor,
  encodeKpiHistoryCursor,
  kpiHistoryMacMaterial,
  signKpiHistoryMac,
  verifyKpiHistoryCursor,
  type KpiHistoryMacInput,
} from '../kpiHistoryCursor'

const secret = 'test-session-secret'

function macInput(
  monthKeys: readonly string[],
  patch: Partial<KpiHistoryMacInput> = {},
): KpiHistoryMacInput {
  return {
    userId: 7,
    effectiveOrgId: 4,
    nodes: ['practice:north'],
    kpiIds: ['vcp.revenue-cents'],
    months: 13,
    endMonth: '',
    includeCurrentMonth: false,
    includeBreakdown: false,
    domain: '',
    kpiClass: '',
    pageSize: '',
    monthKeys,
    breakdownNodeIds: [],
    ...patch,
  }
}

describe('kpi history cursor', () => {
  const keys = ['2026-01', '2026-02']

  it('round-trips an offset and rejects a plain hash', () => {
    const material = kpiHistoryMacMaterial(macInput(keys))
    const mac = signKpiHistoryMac(secret, material)
    const token = encodeKpiHistoryCursor(3, mac)
    expect(token).toMatch(/^[A-Za-z0-9_-]{1,256}$/)
    expect(token).toHaveLength(48)
    expect(verifyKpiHistoryCursor(secret, token, material)).toBe(3)
    expect(verifyKpiHistoryCursor('other-secret', token, material)).toBeNull()
    const plain = createHash('sha256').update(material).digest()
    const forged = encodeKpiHistoryCursor(3, plain)
    expect(verifyKpiHistoryCursor(secret, forged, material)).toBeNull()
    expect(decodeKpiHistoryCursor('not-a-cursor')).toBeNull()
    expect(decodeKpiHistoryCursor('a'.repeat(10))).toBeNull()
    const withBreakdown = kpiHistoryMacMaterial(macInput(keys, { includeBreakdown: true }))
    expect(verifyKpiHistoryCursor(secret, token, withBreakdown)).toBeNull()
  })

  it('rejects a cursor signed for a different user, org, or breakdown list', () => {
    const material = kpiHistoryMacMaterial(macInput(keys))
    const token = encodeKpiHistoryCursor(2, signKpiHistoryMac(secret, material))
    expect(verifyKpiHistoryCursor(secret, token, material)).toBe(2)
    expect(
      verifyKpiHistoryCursor(secret, token, kpiHistoryMacMaterial(macInput(keys, { userId: 8 }))),
    ).toBeNull()
    expect(
      verifyKpiHistoryCursor(
        secret,
        token,
        kpiHistoryMacMaterial(macInput(keys, { effectiveOrgId: 5 })),
      ),
    ).toBeNull()
    expect(
      verifyKpiHistoryCursor(
        secret,
        token,
        kpiHistoryMacMaterial(macInput(keys, { breakdownNodeIds: ['loc:one'] })),
      ),
    ).toBeNull()
  })

  it('treats a node permutation as a different MAC and a kpi id permutation as the same', () => {
    const material = kpiHistoryMacMaterial(
      macInput(keys, {
        nodes: ['practice:a', 'practice:b'],
        kpiIds: ['vcp.ha-units', 'vcp.revenue-cents'],
      }),
    )
    const token = encodeKpiHistoryCursor(1, signKpiHistoryMac(secret, material))
    const swappedNodes = kpiHistoryMacMaterial(
      macInput(keys, {
        nodes: ['practice:b', 'practice:a'],
        kpiIds: ['vcp.ha-units', 'vcp.revenue-cents'],
      }),
    )
    expect(verifyKpiHistoryCursor(secret, token, swappedNodes)).toBeNull()
    const swappedIds = kpiHistoryMacMaterial(
      macInput(keys, {
        nodes: ['practice:a', 'practice:b'],
        kpiIds: ['vcp.revenue-cents', 'vcp.ha-units'],
      }),
    )
    expect(verifyKpiHistoryCursor(secret, token, swappedIds)).toBe(1)
  })

  it('accepts a stable month window and rejects a rolled open month', () => {
    const january = historyMonths({
      count: 13,
      includeCurrent: true,
      asOf: new Date('2026-01-15T18:00:00.000Z'),
    }).map((month) => month.key)
    const february = historyMonths({
      count: 13,
      includeCurrent: true,
      asOf: new Date('2026-02-15T18:00:00.000Z'),
    }).map((month) => month.key)
    expect(january).not.toEqual(february)
    const material = kpiHistoryMacMaterial(macInput(january, { includeCurrentMonth: true }))
    const token = encodeKpiHistoryCursor(1, signKpiHistoryMac(secret, material))
    expect(
      verifyKpiHistoryCursor(
        secret,
        token,
        kpiHistoryMacMaterial(macInput(january, { includeCurrentMonth: true })),
      ),
    ).toBe(1)
    expect(
      verifyKpiHistoryCursor(
        secret,
        token,
        kpiHistoryMacMaterial(macInput(february, { includeCurrentMonth: true })),
      ),
    ).toBeNull()
  })

  it('clamps pageSize above 4,000 and rejects 0', () => {
    expect(kpiHistoryQuery.parse({ pageSize: '4001' }).pageSize).toBe(4000)
    expect(kpiHistoryQuery.parse({ pageSize: '12' }).pageSize).toBe(12)
    expect(kpiHistoryQuery.safeParse({ pageSize: '0' }).success).toBe(false)
    expect(kpiHistoryQuery.safeParse({ pageSize: '1.5' }).success).toBe(false)
    expect(kpiHistoryQuery.safeParse({ pageSize: 'nope' }).success).toBe(false)
  })
})
