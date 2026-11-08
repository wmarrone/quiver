import { describe, expect, it } from 'vitest'
import { DEFINITIONS } from '../catalog'
import { KPI_HISTORY_GROUPS, kpiHistoryGroup } from '../kpiHistoryGroups'
import { kpiAlignmentNotice } from '../kpiAlignmentNotice'

describe('kpi history groups', () => {
  const kpiIds = DEFINITIONS.filter((entry) => entry.kind === 'kpi').map((entry) => entry.id)

  it('covers every catalog KPI once', () => {
    const grouped = KPI_HISTORY_GROUPS.map((row) => row.id)
    expect(grouped).toHaveLength(57)
    expect(new Set(grouped).size).toBe(57)
    expect([...grouped].sort()).toEqual([...kpiIds].sort())
  })

  it('splits leading and lagging at the catalog counts', () => {
    const leading = KPI_HISTORY_GROUPS.filter((row) => row.kpiClass === 'leading')
    const lagging = KPI_HISTORY_GROUPS.filter((row) => row.kpiClass === 'lagging')
    expect(leading).toHaveLength(37)
    expect(lagging).toHaveLength(20)
  })

  it('uses eight domains and a machine pooling kind', () => {
    const domains = new Set(KPI_HISTORY_GROUPS.map((row) => row.domain))
    expect(domains.size).toBe(8)
    for (const row of KPI_HISTORY_GROUPS) {
      expect(['sum', 'ratio', 'residual', 'liveQueue', 'practiceDistinct']).toContain(
        row.poolingRule.kind,
      )
      expect(row.poolingRule.notes.length).toBeGreaterThan(0)
    }
  })

  it('pins the pooling kinds the evaluator branches on', () => {
    expect(kpiHistoryGroup('vcp.active-database')?.poolingRule.kind).toBe('practiceDistinct')
    expect(kpiHistoryGroup('vcp.existing-seen-rate')?.poolingRule.kind).toBe('residual')
    expect(kpiHistoryGroup('financial.billing-queue')?.poolingRule.kind).toBe('liveQueue')
    expect(kpiHistoryGroup('vcp.decline-rate')?.lowerIsBetter).toBe(true)
    expect(kpiHistoryGroup('vcp.minutes-existing')?.lowerIsBetter).toBe(true)
  })

  it('derives the alignment sentence from the catalog graph', () => {
    expect(kpiAlignmentNotice('vcp.revenue-cents')).toBe('Not yet reflected in reported numbers.')
    expect(kpiAlignmentNotice('vcp.hours-available')).toBeNull()
  })
})
