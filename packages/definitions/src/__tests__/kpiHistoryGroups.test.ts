import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  kpiDirectionSchema,
  kpiHistoryClassSchema,
  kpiHistoryDomainSchema,
  kpiPoolingKindSchema,
} from '@quiver/types'
import { describe, expect, it } from 'vitest'
import { DEFINITIONS } from '../catalog'
import { computationFingerprint } from '../definitionFingerprint'
import { KPI_HISTORY_GROUPS, KPI_HISTORY_OMITTED, kpiHistoryGroup } from '../kpiHistoryGroups'
import { kpiAlignmentNotice } from '../kpiAlignmentNotice'

describe('kpi history groups', () => {
  const kpiIds = DEFINITIONS.filter((entry) => entry.kind === 'kpi').map((entry) => entry.id)

  it('covers every catalog KPI once, except the ones it names as omitted', () => {
    const grouped = KPI_HISTORY_GROUPS.map((row) => row.id)
    const omitted = Object.keys(KPI_HISTORY_OMITTED)
    for (const id of omitted) {
      expect(kpiIds, `${id} must be a real catalog KPI`).toContain(id)
      expect(grouped).not.toContain(id)
    }
    expect(grouped).toHaveLength(58)
    expect(new Set(grouped).size).toBe(58)
    expect([...grouped].sort()).toEqual(kpiIds.filter((id) => !omitted.includes(id)).sort())
  })

  it('keeps the omission list, currently empty', () => {
    expect(KPI_HISTORY_OMITTED).toEqual({})
    expect(kpiHistoryGroup('vcp.revenue-cents')).toBeDefined()
  })

  it('splits leading and lagging at the catalog counts', () => {
    const leading = KPI_HISTORY_GROUPS.filter((row) => row.kpiClass === 'leading')
    const lagging = KPI_HISTORY_GROUPS.filter((row) => row.kpiClass === 'lagging')
    expect(leading).toHaveLength(38)
    expect(lagging).toHaveLength(20)
  })

  it('uses eight domains and a machine pooling kind', () => {
    const domains = new Set(KPI_HISTORY_GROUPS.map((row) => row.domain))
    expect(domains.size).toBe(8)
    for (const row of KPI_HISTORY_GROUPS) {
      expect(['sum', 'ratio', 'liveQueue', 'practiceDistinct']).toContain(row.poolingRule.kind)
      expect(row.poolingRule.notes.length).toBeGreaterThan(0)
    }
  })

  it('pins the pooling kinds the evaluator branches on', () => {
    expect(kpiHistoryGroup('vcp.active-database')?.poolingRule.kind).toBe('practiceDistinct')
    expect(kpiHistoryGroup('vcp.existing-seen-rate')?.poolingRule.kind).toBe('ratio')
    expect(kpiHistoryGroup('vcp.existing-seen-rate')?.poolingRule.notes).toMatch(/pooled counts/)
    expect(kpiHistoryGroup('financial.billing-queue')?.poolingRule.kind).toBe('liveQueue')
    expect(kpiHistoryGroup('vcp.decline-rate')?.lowerIsBetter).toBe(true)
    expect(kpiHistoryGroup('vcp.minutes-existing')?.lowerIsBetter).toBe(true)
  })

  it('uses the same domain, class, direction, and pooling enums as the wire schema', () => {
    expect(new Set(KPI_HISTORY_GROUPS.map((row) => row.domain))).toEqual(
      new Set(kpiHistoryDomainSchema.options),
    )
    expect(new Set(KPI_HISTORY_GROUPS.map((row) => row.kpiClass))).toEqual(
      new Set(kpiHistoryClassSchema.options),
    )
    expect(new Set(KPI_HISTORY_GROUPS.map((row) => row.direction))).toEqual(
      new Set(kpiDirectionSchema.options),
    )
    expect(new Set(KPI_HISTORY_GROUPS.map((row) => row.poolingRule.kind))).toEqual(
      new Set(kpiPoolingKindSchema.options),
    )
  })

  it('pins neutral and lower-is-better to the named ids', () => {
    expect(
      KPI_HISTORY_GROUPS.filter((row) => row.direction === 'neutral').map((row) => row.id),
    ).toEqual([
      'vcp.existing-seen-rate',
      'financial.upcoming-opportunity-visits',
      'financial.upcoming-invoiced',
      'financial.billing-queue',
    ])
    const lower = [
      'vcp.decline-rate',
      'vcp.test-appt-no-show',
      'vcp.test-appt-canceled',
      'vcp.test-appt-no-show-rate',
      'vcp.test-appt-cancel-rate',
      'vcp.tested-not-sold-count',
      'vcp.minutes-existing',
      'vcp.minutes-new-helped',
      'vcp.minutes-new-not-helped',
      'vcp.minutes-tpa-helped',
    ]
    expect(
      KPI_HISTORY_GROUPS.filter((row) => row.direction === 'lowerIsBetter').map((row) => row.id),
    ).toEqual(lower)
    expect(KPI_HISTORY_GROUPS.filter((row) => row.lowerIsBetter).map((row) => row.id)).toEqual(
      lower,
    )
    for (const row of KPI_HISTORY_GROUPS) {
      expect(row.lowerIsBetter).toBe(row.direction === 'lowerIsBetter')
    }
  })

  it('leaves the computation fingerprint on the committed baseline', () => {
    const baseline = JSON.parse(
      readFileSync(join(__dirname, '../../baselines/definition-hashes.json'), 'utf8'),
    ) as { fingerprint: string }
    expect(computationFingerprint()).toBe(baseline.fingerprint)
  })

  it('derives the alignment sentence from the catalog graph', () => {
    expect(kpiAlignmentNotice('vcp.revenue-cents')).toBeNull()
    expect(kpiAlignmentNotice('vcp.hours-available')).toBeNull()
    expect(
      kpiAlignmentNotice('vcp.revenue-cents', [
        {
          id: 'vcp.revenue-cents',
          plainLanguage: 'Not yet reflected in reported numbers.',
          inputs: [],
        },
      ]),
    ).toBe('Not yet reflected in reported numbers.')
  })
})
