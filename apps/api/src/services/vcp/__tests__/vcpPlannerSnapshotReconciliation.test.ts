import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { DEFINITION_VERSION } from '@quiver/definitions'
import type { VcpActualsHorizon, VcpPlannerActualsResponse } from '@quiver/types'
import { UNATTRIBUTED_LOCATION_ID } from '../vcpAttributedLocation'
import { VcpPlannerActualsService } from '../vcpPlannerActualsService'
import type { VcpOrgRollupService } from '../vcpOrgRollupService'
import {
  PLANNER_SNAPSHOT_COMPUTATION_VERSION,
  getActualsFromSnapshot,
  writeOrgPlannerMetricSnapshot,
} from '../vcpPlannerMetricSnapshot'
import type { RptOrgPlannerMetricSnapshot } from '../../../entities/RptOrgPlannerMetricSnapshot'

/**
 * End-to-end reconciliation: the nightly snapshot (gather → persist → read →
 * assemble) must produce exactly the same actuals the live path computes from
 * the same data, at practice scope and at every location scope.
 *
 * The fixture deliberately spans two real locations plus the unattributed
 * bucket, and the mock DataSource honours the `location_id IN (?)` predicate
 * that location-scoped raw queries add. Without both of those, a metric that
 * forgets to filter (or filters on an out-of-scope SQL alias) still reconciles,
 * because "all locations" and "the only location" are the same set.
 */
describe('VCP planner snapshot ↔ live reconciliation', () => {
  const ORG_ID = 10
  const ORG_SLUG = 'practice-a'
  /** High ids so a location bind can't be confused with a year/month/constant. */
  const LOC_A = 8101
  const LOC_B = 8202
  const UNATTRIBUTED = UNATTRIBUTED_LOCATION_ID
  const LOCATION_IDS = [LOC_A, LOC_B, UNATTRIBUTED]
  const asOf = new Date('2026-06-04T00:00:00.000Z')

  const locRank = (locationId: number): number => LOCATION_IDS.indexOf(locationId) + 1

  /** Months covering T3, T12, and the decline query's prior-month shift. */
  const FIXTURE_UTC_MONTHS = Array.from({ length: 18 }, (_, i) => {
    const date = new Date(Date.UTC(2025, 2 + i, 1))
    return { year: date.getUTCFullYear(), month: date.getUTCMonth() }
  })
  const FIXTURE_CALENDAR_MONTHS = FIXTURE_UTC_MONTHS.map(({ year, month }) => ({
    year,
    month: month + 1,
  }))

  function perLocation<T>(build: (locationId: number) => T): T[] {
    return LOCATION_IDS.map(build)
  }

  // Ratios differ per location (not just magnitudes) so a query that leaks
  // another location's rows shifts derived rates instead of cancelling out.
  const ATP_ROWS = [
    {
      locationId: LOC_A,
      totalCents: 400000,
      invoiceCount: 2,
      privateTotalCents: 150000,
      privateInvoiceCount: 1,
    },
    {
      locationId: LOC_B,
      totalCents: 1800000,
      invoiceCount: 6,
      privateTotalCents: 750000,
      privateInvoiceCount: 3,
    },
    {
      locationId: UNATTRIBUTED,
      totalCents: 200000,
      invoiceCount: 2,
      privateTotalCents: 90000,
      privateInvoiceCount: 1,
    },
  ]

  const UNIT_ROWS = [
    { locationId: LOC_A, totalUnits: 50, tpaUnits: 10 },
    { locationId: LOC_B, totalUnits: 150, tpaUnits: 60 },
    { locationId: UNATTRIBUTED, totalUnits: 20, tpaUnits: 2 },
  ]

  const VISIT_TIME_ROWS = [
    {
      locationId: LOC_A,
      existingMinutes: 50,
      existingPatients: 1,
      newHelpedMinutes: 105,
      newHelpedPatients: 1,
      newNotHelpedMinutes: 45,
      newNotHelpedPatients: 1,
      tpaHelpedMinutes: 210,
      tpaHelpedPatients: 1,
    },
    {
      locationId: LOC_B,
      existingMinutes: 240,
      existingPatients: 4,
      newHelpedMinutes: 300,
      newHelpedPatients: 2,
      newNotHelpedMinutes: 120,
      newNotHelpedPatients: 3,
      tpaHelpedMinutes: 400,
      tpaHelpedPatients: 2,
    },
    {
      locationId: UNATTRIBUTED,
      existingMinutes: 30,
      existingPatients: 1,
      newHelpedMinutes: 60,
      newHelpedPatients: 1,
      newNotHelpedMinutes: 15,
      newNotHelpedPatients: 1,
      tpaHelpedMinutes: 90,
      tpaHelpedPatients: 1,
    },
  ]

  /** Whole hours per location so per-scope rounding stays additive. */
  const USED_MINUTES_ROWS = [
    { year: 2026, month: 5, locationId: LOC_A, totalMinutes: 3600 },
    { year: 2026, month: 5, locationId: LOC_B, totalMinutes: 10800 },
    { year: 2026, month: 5, locationId: UNATTRIBUTED, totalMinutes: 1200 },
  ]

  const REPURCHASE_ROWS = [
    { locationId: LOC_A, repurchaseOppCount: 4, repurchasedCount: 1 },
    { locationId: LOC_B, repurchaseOppCount: 10, repurchasedCount: 6 },
    { locationId: UNATTRIBUTED, repurchaseOppCount: 2, repurchasedCount: 0 },
  ]

  const TNS_ROWS = [
    { locationId: LOC_A, tnsCount: 2 },
    { locationId: LOC_B, tnsCount: 7 },
    { locationId: UNATTRIBUTED, tnsCount: 1 },
  ]

  const TEST_APPT_ROWS = [
    {
      locationId: LOC_A,
      scheduledCount: 10,
      keptCount: 6,
      noShowCount: 2,
      canceledCount: 1,
    },
    {
      locationId: LOC_B,
      scheduledCount: 18,
      keptCount: 12,
      noShowCount: 3,
      canceledCount: 2,
    },
    {
      locationId: UNATTRIBUTED,
      scheduledCount: 4,
      keptCount: 2,
      noShowCount: 1,
      canceledCount: 0,
    },
  ]

  const OPPORTUNISTIC_ROWS = [
    { locationId: LOC_A, opportunisticCount: 3, opportunisticClosedCount: 1 },
    { locationId: LOC_B, opportunisticCount: 8, opportunisticClosedCount: 4 },
    { locationId: UNATTRIBUTED, opportunisticCount: 2, opportunisticClosedCount: 0 },
  ]

  const CLOSE_RATE_ROWS = [
    { locationId: LOC_A, newPatientCount: 8, closedCount: 3 },
    { locationId: LOC_B, newPatientCount: 24, closedCount: 12 },
    { locationId: UNATTRIBUTED, newPatientCount: 8, closedCount: 1 },
  ]

  const CHANNEL_TOTALS_ROWS = [
    {
      locationId: LOC_A,
      newPatientTpaCount: 2,
      newPatientPrivateCount: 6,
      bookedTpaSoldPrivateCount: 1,
      bookedPrivateSoldTpaCount: 0,
      bookedTpaClosedCount: 1,
    },
    {
      locationId: LOC_B,
      newPatientTpaCount: 8,
      newPatientPrivateCount: 16,
      bookedTpaSoldPrivateCount: 3,
      bookedPrivateSoldTpaCount: 2,
      bookedTpaClosedCount: 6,
    },
    {
      locationId: UNATTRIBUTED,
      newPatientTpaCount: 1,
      newPatientPrivateCount: 7,
      bookedTpaSoldPrivateCount: 0,
      bookedPrivateSoldTpaCount: 1,
      bookedTpaClosedCount: 0,
    },
  ]

  const REVENUE_ROWS = FIXTURE_CALENDAR_MONTHS.flatMap(({ year, month }) =>
    perLocation((locationId) => ({
      year,
      month,
      locationId,
      totalCents: 10000 * locRank(locationId) + month * 100 + (year - 2025) * 50,
    })),
  )

  const CHANNEL_MONTH_ROWS = FIXTURE_CALENDAR_MONTHS.flatMap(({ year, month }) =>
    perLocation((locationId) => ({
      year,
      month,
      locationId,
      privateCount: locRank(locationId) + (month % 3),
      tpaCount: locRank(locationId),
    })),
  )

  const COHORT_ROWS = FIXTURE_CALENDAR_MONTHS.flatMap(({ year, month }) =>
    perLocation((locationId) => [
      {
        year,
        month,
        locationId,
        cohortType: 'new_patient',
        count: locRank(locationId) + (month % 4),
      },
      { year, month, locationId, cohortType: 'repurchase', count: locRank(locationId) },
    ]).flat(),
  )

  /** Distinct cohort members per (location, month) = new_patient + repurchase. */
  const OPPORTUNITY_ROWS = FIXTURE_CALENDAR_MONTHS.flatMap(({ year, month }) =>
    perLocation((locationId) => ({
      year,
      month,
      locationId,
      count: COHORT_ROWS.filter(
        (row) => row.year === year && row.month === month && row.locationId === locationId,
      ).reduce((sum, row) => sum + row.count, 0),
    })),
  )

  const ACTIVE_DATABASE_ROWS = FIXTURE_UTC_MONTHS.flatMap(({ year, month }) =>
    perLocation((locationId) => ({
      year,
      month,
      locationId,
      count: 100 * locRank(locationId) + month + (year - 2025),
    })),
  )

  const DECLINE_ROWS = FIXTURE_UTC_MONTHS.flatMap(({ year, month }) =>
    perLocation((locationId) => ({
      year,
      month,
      locationId,
      fellOutCount: 5 * locRank(locationId) + (month % 5),
    })),
  )

  /** Hours exist only for real locations; the unattributed bucket has none. */
  const HOURS_ROWS = FIXTURE_CALENDAR_MONTHS.flatMap(({ year, month }) => [
    { orgId: ORG_ID, locationId: LOC_A, year, month, hours: '10.00' },
    { orgId: ORG_ID, locationId: LOC_B, year, month, hours: '30.00' },
  ])

  /** `locationId: null` exercises the unattributed sentinel mapping. */
  const SCHEDULED_EVENT_COUNTS: Array<{ locationId: number | null; count: number }> = [
    { locationId: LOC_A, count: 2 },
    { locationId: LOC_B, count: 5 },
    { locationId: null, count: 1 },
  ]

  function scheduledEventRows(monthStart: Date): unknown[] {
    const rows: Array<{ patientId: number; scheduledAt: Date; locationId: number | null }> = []
    let patientId = 1
    for (const { locationId, count } of SCHEDULED_EVENT_COUNTS) {
      for (let i = 0; i < count; i++) {
        rows.push({
          patientId: patientId++,
          scheduledAt: new Date(monthStart.getTime() + 86_400_000),
          locationId,
        })
      }
    }
    return rows
  }

  /**
   * Which location id set a raw query was scoped to, or null for practice scope.
   * The location bind is the last `LOCATION_IDS` member / array — some queries
   * append a constant (e.g. NEW_PATIENT_WINDOW_DAYS) after it.
   */
  function scopedLocations(sql: string, binds: readonly unknown[]): number[] | null {
    if (!sql.includes('location_id IN (?)') && !sql.includes('location_id = ?')) return null
    for (let i = binds.length - 1; i >= 0; i--) {
      const bind = binds[i]
      if (
        Array.isArray(bind) &&
        bind.length > 0 &&
        bind.every((v): v is number => typeof v === 'number' && LOCATION_IDS.includes(v))
      ) {
        return bind
      }
      if (typeof bind === 'number' && LOCATION_IDS.includes(bind)) return [bind]
    }
    return null
  }

  function scoped<T extends { locationId: number }>(
    rows: readonly T[],
    scope: number[] | null,
  ): T[] {
    return scope == null ? [...rows] : rows.filter((row) => scope.includes(row.locationId))
  }

  /**
   * Collapse the in-scope rows the way a practice-shaped (non location-grouped)
   * query would: sum every numeric column within each `groupBy` bucket.
   */
  function aggregate(
    rows: ReadonlyArray<Record<string, unknown>>,
    scope: number[] | null,
    groupBy: readonly string[] = [],
  ): Array<Record<string, unknown>> {
    const byKey = new Map<string, Record<string, unknown>>()
    for (const row of rows) {
      if (scope != null && !scope.includes(row.locationId as number)) continue
      const key = groupBy.map((field) => String(row[field])).join('|')
      let cell = byKey.get(key)
      if (cell == null) {
        cell = Object.fromEntries(groupBy.map((field) => [field, row[field]]))
        byKey.set(key, cell)
      }
      for (const [field, value] of Object.entries(row)) {
        if (field === 'locationId' || groupBy.includes(field)) continue
        cell[field] = ((cell[field] as number | undefined) ?? 0) + Number(value)
      }
    }
    return [...byKey.values()]
  }

  const groupsByLocation = (sql: string): boolean =>
    sql.includes('AS locationId') || sql.includes('location_id AS locationId')

  function query(sql: string, binds: readonly unknown[] = []): Promise<unknown[]> {
    if (sql.includes('rpt_org_cohort_recompute_lock')) {
      return Promise.resolve([
        {
          holder: 'snapshot-test',
          expiresAt: new Date('2099-01-01T00:00:00.000Z'),
          dbNow: new Date('2026-01-01T00:00:00.000Z'),
        },
      ])
    }
    const scope = scopedLocations(sql, binds)

    if (sql.includes('SELECT patientId, scheduledAt, locationId')) {
      const monthStart = binds.find((bind): bind is Date => bind instanceof Date)
      return Promise.resolve(monthStart == null ? [] : scheduledEventRows(monthStart))
    }
    if (sql.includes('WITH snapshots')) {
      // Active-DB location/month series (also the decline prior-active window).
      return Promise.resolve(scoped(ACTIVE_DATABASE_ROWS, scope))
    }
    if (sql.includes('WITH transitions')) {
      return Promise.resolve(scoped(DECLINE_ROWS, scope))
    }
    if (sql.includes('patient_totals')) {
      return Promise.resolve(VISIT_TIME_ROWS)
    }
    if (sql.includes('AS totalMinutes')) {
      return Promise.resolve(USED_MINUTES_ROWS)
    }
    if (sql.includes('window_repurchase_opps')) {
      return Promise.resolve(
        groupsByLocation(sql) ? scoped(REPURCHASE_ROWS, scope) : aggregate(REPURCHASE_ROWS, scope),
      )
    }
    if (sql.includes('window_opps') && sql.includes('sold_opps')) {
      return Promise.resolve(
        groupsByLocation(sql) ? scoped(TNS_ROWS, scope) : aggregate(TNS_ROWS, scope),
      )
    }
    if (sql.includes('AS scheduledCount')) {
      return Promise.resolve(
        groupsByLocation(sql) ? scoped(TEST_APPT_ROWS, scope) : aggregate(TEST_APPT_ROWS, scope),
      )
    }
    if (sql.includes('AS opportunisticCount') || sql.includes('AS opportunisticOppCount')) {
      if (groupsByLocation(sql)) {
        return Promise.resolve(scoped(OPPORTUNISTIC_ROWS, scope))
      }
      const scopedRows =
        scope == null
          ? OPPORTUNISTIC_ROWS
          : OPPORTUNISTIC_ROWS.filter((row) => scope.includes(row.locationId))
      const opportunisticOppCount = scopedRows.reduce((sum, row) => sum + row.opportunisticCount, 0)
      const opportunisticOppClosedCount = scopedRows.reduce(
        (sum, row) => sum + row.opportunisticClosedCount,
        0,
      )
      return Promise.resolve([{ opportunisticOppCount, opportunisticOppClosedCount }])
    }
    if (sql.includes('newPatientTpaCount')) {
      return Promise.resolve(
        groupsByLocation(sql)
          ? scoped(CHANNEL_TOTALS_ROWS, scope)
          : aggregate(CHANNEL_TOTALS_ROWS, scope),
      )
    }
    if (sql.includes('AS privateCount')) {
      return Promise.resolve(
        groupsByLocation(sql)
          ? scoped(CHANNEL_MONTH_ROWS, scope)
          : aggregate(CHANNEL_MONTH_ROWS, scope, ['year', 'month']),
      )
    }
    if (sql.includes('closed_new_patients') || sql.includes('AS newPatientCount')) {
      return Promise.resolve(
        groupsByLocation(sql) ? scoped(CLOSE_RATE_ROWS, scope) : aggregate(CLOSE_RATE_ROWS, scope),
      )
    }
    if (sql.includes('cohort_type AS cohortType')) {
      return Promise.resolve(
        groupsByLocation(sql)
          ? scoped(COHORT_ROWS, scope)
          : aggregate(COHORT_ROWS, scope, ['year', 'month', 'cohortType']),
      )
    }
    if (sql.includes('COUNT(DISTINCT patient_id) AS count')) {
      return Promise.resolve(
        groupsByLocation(sql)
          ? scoped(OPPORTUNITY_ROWS, scope)
          : aggregate(OPPORTUNITY_ROWS, scope, ['year', 'month']),
      )
    }
    if (sql.includes('SELECT DISTINCT invoice.org_id AS orgId')) {
      return Promise.resolve([{ orgId: ORG_ID, patientId: 9001 }])
    }
    if (sql.includes('cand.patient_id = ev.patient_id')) {
      return Promise.resolve([
        {
          orgId: ORG_ID,
          patientId: 9001,
          testDate: '2026-01-15',
          locationId: LOC_A,
          bookedChannel: 'private',
          opportunistic: 0,
          rn: 1,
        },
        {
          orgId: ORG_ID,
          patientId: 9002,
          testDate: '2026-01-15',
          locationId: LOC_A,
          bookedChannel: 'private',
          opportunistic: 0,
          rn: 1,
        },
      ])
    }
    if (sql.includes('AS returnedOn')) {
      return Promise.resolve([
        {
          orgId: ORG_ID,
          patientId: 9001,
          lineId: '1',
          issuedOn: '2026-01-20',
          returnedOn: '2026-03-10',
          exchangedOn: null,
          managedCare: 0,
        },
        {
          orgId: ORG_ID,
          patientId: 9002,
          lineId: '2',
          issuedOn: '2026-01-20',
          returnedOn: null,
          exchangedOn: '2026-03-10',
          managedCare: 0,
        },
      ])
    }
    if (sql.includes('AS haidQty')) {
      return Promise.resolve(
        ATP_ROWS.flatMap((row) => {
          const tpaCents = row.totalCents - row.privateTotalCents
          const tpaCount = row.invoiceCount - row.privateInvoiceCount
          const out: Array<Record<string, number>> = []
          if (row.privateInvoiceCount > 0) {
            out.push({
              locationId: row.locationId,
              haidQty: 1,
              netCents: row.privateTotalCents / row.privateInvoiceCount,
              dq: row.privateInvoiceCount,
              managedCare: 0,
            })
          }
          if (tpaCount > 0) {
            out.push({
              locationId: row.locationId,
              haidQty: 1,
              netCents: tpaCents / tpaCount,
              dq: tpaCount,
              managedCare: 1,
            })
          }
          return out
        }).concat([
          {
            locationId: LOC_A,
            haidQty: 2,
            netCents: 18_000,
            dq: 1,
            managedCare: 0,
          },
        ]),
      )
    }
    if (sql.includes('adj.line_item_id AS lineId')) {
      expect(sql).toContain('cdr_adjustment_type_mapping')
      expect(sql).not.toContain('adjustment_type IN')
      return Promise.resolve([
        { invoiceId: 'fee-a', lineId: null, postedOn: '2026-04-20', cents: -4000 },
        { invoiceId: 'fee-b', lineId: 'fit-c', postedOn: '2026-04-18', cents: -10000 },
      ])
    }
    if (sql.includes('AS preTaxCents') && !sql.includes('fee_role')) {
      return Promise.resolve([
        { id: 'fit-a', invoiceId: 'fee-a', preTaxCents: 65000 },
        { id: 'fit-b', invoiceId: 'fee-a', preTaxCents: 65000 },
        { id: 'add-a', invoiceId: 'fee-a', preTaxCents: 30000 },
        { id: 'fit-c', invoiceId: 'fee-b', preTaxCents: 450000 },
        { id: 'fit-d', invoiceId: 'fee-u', preTaxCents: 50000 },
      ])
    }
    if (sql.includes('AS privateCents')) {
      expect(sql).toContain('cdr_adjustment_type_mapping')
      expect(sql).not.toContain('adjustment_type IN')
      return Promise.resolve([
        {
          year: 2026,
          month: 3,
          locationId: LOC_A,
          cents: -500,
          privateCents: -300,
          tpaCents: -200,
          nullLinks: 1,
        },
      ])
    }
    return Promise.resolve([])
  }

  function makeInvoiceOrLineQb() {
    const aliases: string[] = []
    const qb: Record<string, unknown> = {}
    const chain = () => qb
    for (const method of [
      'select',
      'addSelect',
      'where',
      'andWhere',
      'innerJoin',
      'leftJoin',
      'groupBy',
      'addGroupBy',
      'setParameter',
    ]) {
      qb[method] = vi.fn((..._args: unknown[]) => {
        if ((method === 'select' || method === 'addSelect') && typeof _args[1] === 'string') {
          aliases.push(_args[1])
        }
        return chain()
      })
    }
    // These metrics always group by location in SQL and narrow in memory, so the
    // mock returns every location regardless of scope.
    const clauses: string[] = []
    qb.andWhere = vi.fn((sql: unknown) => {
      if (typeof sql === 'string') clauses.push(sql)
      return chain()
    })
    qb.getRawMany = vi.fn(async () => {
      if (clauses.some((sql) => sql.includes('returned_at'))) {
        return [
          {
            year: 2026,
            month: 3,
            locationId: LOC_A,
            netCents: 0,
            tpaNetCents: 0,
            units: -1,
            tpaUnits: 0,
          },
        ]
      }
      if (aliases.includes('feeRole')) {
        return [
          {
            locationId: LOC_A,
            lineId: 'fit-a',
            invoiceId: 'fee-a',
            preTaxCents: 65000,
            deliveredOn: '2026-04-15',
            feeRole: 'tpa_fitting_fee',
          },
          {
            locationId: LOC_A,
            lineId: 'fit-b',
            invoiceId: 'fee-a',
            preTaxCents: 65000,
            deliveredOn: '2026-04-16',
            feeRole: 'tpa_fitting_fee',
          },
          {
            locationId: LOC_A,
            lineId: 'add-a',
            invoiceId: 'fee-a',
            preTaxCents: 30000,
            deliveredOn: '2026-05-01',
            feeRole: 'tpa_addl',
          },
          {
            locationId: LOC_B,
            lineId: 'fit-c',
            invoiceId: 'fee-b',
            preTaxCents: 450000,
            deliveredOn: '2026-04-15',
            feeRole: 'tpa_fitting_fee',
          },
          {
            locationId: UNATTRIBUTED,
            lineId: 'fit-d',
            invoiceId: 'fee-u',
            preTaxCents: 50000,
            deliveredOn: '2026-04-15',
            feeRole: 'tpa_fitting_fee',
          },
        ]
      }
      if (aliases.includes('netCents')) {
        return [
          ...REVENUE_ROWS.map((row) => ({
            ...row,
            netCents: row.totalCents,
            tpaNetCents: 0,
            units: 0,
            tpaUnits: 0,
          })),
          // One hearing-aid pair delivered across April and May.
          {
            year: 2026,
            month: 4,
            locationId: LOC_A,
            netCents: 0,
            tpaNetCents: 0,
            units: 1,
            tpaUnits: 0,
          },
          {
            year: 2026,
            month: 5,
            locationId: LOC_A,
            netCents: 0,
            tpaNetCents: 0,
            units: 1,
            tpaUnits: 0,
          },
        ]
      }
      if (aliases.includes('year')) return REVENUE_ROWS
      if (aliases.includes('totalUnits')) return UNIT_ROWS
      return []
    })
    return qb
  }

  /** Unwrap a TypeORM `In([...])` operator to its list; null for anything else. */
  function inValues(value: unknown): unknown[] | null {
    if (value == null || typeof value !== 'object') return null
    const op = value as { _type?: string; type?: string; _value?: unknown; value?: unknown }
    if ((op._type ?? op.type) !== 'in') return null
    const list = op._value ?? op.value
    return Array.isArray(list) ? list : [list]
  }

  /** Unwrap TypeORM `Not(In([...]))` to the keep-list of location ids. */
  function extractNotInValues(value: unknown): number[] | null {
    if (value == null || typeof value !== 'object') return null
    const outer = value as { _type?: string; type?: string; _value?: unknown; value?: unknown }
    if ((outer._type ?? outer.type) !== 'not') return null
    const list = inValues(outer._value ?? outer.value)
    return list == null ? null : (list as number[])
  }

  /** Match plain scalars and `In(...)`; other operators (IsNull, Not) are ignored. */
  function matchesWhere(
    row: Record<string, unknown>,
    where: Record<string, unknown> = {},
  ): boolean {
    for (const [field, expected] of Object.entries(where)) {
      const list = inValues(expected)
      if (list != null) {
        if (!list.includes(row[field])) return false
        continue
      }
      if (expected != null && typeof expected === 'object') continue
      if (row[field] !== expected) return false
    }
    return true
  }

  let snapshotRows: RptOrgPlannerMetricSnapshot[]
  let dataSource: unknown
  let rollupService: { resolvePracticeOrgs: ReturnType<typeof vi.fn> }

  const priorLazy = process.env.VCP_PLANNER_LAZY_MATERIALIZE
  beforeEach(() => {
    // Read-only mode (the precompute/snapshot mode): both paths skip
    // materialization so they observe identical mocked query results.
    process.env.VCP_PLANNER_LAZY_MATERIALIZE = 'false'
    snapshotRows = []
    let nextId = 1
    rollupService = { resolvePracticeOrgs: vi.fn() }
    rollupService.resolvePracticeOrgs.mockResolvedValue({
      orgIds: [ORG_ID],
      orgSlugs: [ORG_SLUG],
    })

    const snapshotRepo = {
      find: async ({ where }: { where: Record<string, unknown> }) => {
        const orgFilter = inValues(where.orgId) ?? [where.orgId]
        const locFilter = inValues(where.locationId) ?? [where.locationId]
        return snapshotRows.filter(
          (row) =>
            orgFilter.includes(row.orgId) &&
            locFilter.includes(row.locationId) &&
            row.horizon === where.horizon,
        )
      },
      findOne: async ({ where }: { where: Record<string, unknown> }) => {
        const locFilter = inValues(where.locationId) ?? [where.locationId]
        return (
          snapshotRows.find(
            (row) =>
              row.orgId === where.orgId &&
              locFilter.includes(row.locationId) &&
              row.horizon === where.horizon,
          ) ?? null
        )
      },
      create: (data: Partial<RptOrgPlannerMetricSnapshot>) =>
        ({ ...data }) as RptOrgPlannerMetricSnapshot,
      save: async (row: RptOrgPlannerMetricSnapshot) => {
        // Simulate the JSON column round-trip so precision/shape drift is caught.
        row.primitives = JSON.parse(JSON.stringify(row.primitives))
        if (row.id == null) {
          row.id = String(nextId++)
          snapshotRows.push(row)
        }
        return row
      },
      delete: async (where: Record<string, unknown>) => {
        const keep = extractNotInValues(where.locationId)
        snapshotRows = snapshotRows.filter((row) => {
          if (row.orgId !== where.orgId || row.horizon !== where.horizon) return true
          if (keep == null) return false
          return keep.includes(row.locationId)
        })
        return { affected: 1 }
      },
    }

    const locations = [
      { id: LOC_A, orgId: ORG_ID },
      { id: LOC_B, orgId: ORG_ID },
    ]

    dataSource = {
      query: vi.fn((sql: string, binds?: unknown[]) => query(sql, binds ?? [])),
      transaction: vi.fn(async (fn: (m: unknown) => Promise<unknown>) =>
        fn({
          query: (sql: string, binds?: unknown[]) => query(sql, binds ?? []),
          getRepository: () => snapshotRepo,
        }),
      ),
      getRepository: (entity: { name?: string }) => {
        switch (entity.name) {
          case 'CdrInvoice':
          case 'CdrLineItem':
          case 'CdrVisit':
            return { createQueryBuilder: () => makeInvoiceOrLineQb() }
          case 'Location':
            return {
              find: vi.fn(async ({ where }: { where?: Record<string, unknown> } = {}) =>
                locations.filter((row) => matchesWhere(row, where)),
              ),
              findOne: vi.fn(
                async ({ where }: { where?: Record<string, unknown> } = {}) =>
                  locations.find((row) => matchesWhere(row, where)) ?? null,
              ),
            }
          case 'RptLocationMonthlyHours':
            return {
              find: vi.fn(async ({ where }: { where?: Record<string, unknown> } = {}) =>
                HOURS_ROWS.filter((row) => matchesWhere(row, where)),
              ),
            }
          case 'RptProviderLocationAssignment':
            return { find: vi.fn().mockResolvedValue([]) }
          case 'RptOrgMonthlyCohortMaterialized':
            return {
              find: vi.fn().mockResolvedValue(
                FIXTURE_CALENDAR_MONTHS.map(({ year, month }) => ({
                  orgId: ORG_ID,
                  year,
                  month,
                })),
              ),
              findOne: vi.fn().mockResolvedValue({ computedAt: asOf }),
              save: vi.fn(async (row: unknown) => row),
              create: vi.fn((row: unknown) => row),
            }
          case 'RptOrgMonthlyCohortMember':
            return { delete: vi.fn().mockResolvedValue(undefined) }
          case 'RptOrgPlannerMetricSnapshot':
            return snapshotRepo
          default:
            throw new Error(`Unexpected entity ${entity.name}`)
        }
      },
    }
  })

  afterEach(() => {
    if (priorLazy == null) {
      delete process.env.VCP_PLANNER_LAZY_MATERIALIZE
    } else {
      process.env.VCP_PLANNER_LAZY_MATERIALIZE = priorLazy
    }
  })

  const ADDITIVE_FIELDS = [
    'revenueCents',
    'totalUnitCountActual',
    'tpaUnitCountActual',
    'activeDatabaseCountActual',
    'hoursAvailableActual',
    'usedProviderHoursActual',
    'patientOppScheduledCountActual',
    'patientOpportunityCountActual',
    'newPatientTpaCountActual',
    'newPatientPrivateCountActual',
    'bookedTpaSoldPrivateCountActual',
    'bookedPrivateSoldTpaCountActual',
    'patientTestedNotSoldCountActual',
    'existingPatientsSeenActual',
    'testApptScheduledCountActual',
    'testApptKeptCountActual',
    'testApptNoShowCountActual',
    'testApptCanceledCountActual',
    'opportunisticOppCountActual',
    'opportunisticOppClosedCountActual',
    'patientOppScheduledCompletedCountActual',
  ] as const

  async function liveActualsRaw(
    horizon: VcpActualsHorizon,
    opts: {
      locationIds?: number[]
      scopeKind?: 'practice' | 'location' | 'operating_unit' | 'tag'
      scopeSlug?: string
    } = {},
  ): Promise<VcpPlannerActualsResponse> {
    const service = new VcpPlannerActualsService(
      dataSource as never,
      rollupService as unknown as VcpOrgRollupService,
    )
    return service.getActuals(ORG_ID, horizon, {
      asOf,
      locationIds: opts.locationIds,
      scopeKind: opts.scopeKind,
      scopeSlug: opts.scopeSlug,
    })
  }

  async function liveActuals(
    horizon: VcpActualsHorizon,
    locationIds?: number[],
  ): Promise<VcpPlannerActualsResponse> {
    const result = await liveActualsRaw(horizon, { locationIds })
    // Snapshot-first tags live fallback with `source`/`scope`; strip for equality
    // with assemble-from-primitives (which does not set those).
    const { source: _source, scope: _scope, ...withoutSource } = result
    return withoutSource
  }

  async function snapshotActuals(
    horizon: VcpActualsHorizon,
    locationIds?: number[],
  ): Promise<VcpPlannerActualsResponse | null> {
    const result = await getActualsFromSnapshot(
      dataSource as never,
      [ORG_ID],
      horizon,
      [ORG_SLUG],
      {
        asOf,
        locationIds,
      },
    )
    return result.ok ? result.actuals : null
  }

  for (const horizon of ['T3', 'T12'] as const) {
    it(`practice snapshot equals live actuals (${horizon})`, async () => {
      const live = await liveActuals(horizon)
      await writeOrgPlannerMetricSnapshot(dataSource as never, ORG_ID, asOf, undefined, {
        holder: 'snapshot-test',
      })
      const snapshot = await snapshotActuals(horizon)
      expect(snapshot).not.toBeNull()
      expect(snapshot).toEqual(live)
      for (const key of [
        'repurchasedCountActual',
        'opportunisticCloseRateActual',
        'testApptNoShowRateActual',
        'testApptCancelRateActual',
      ] as const) {
        expect(live).toHaveProperty(key)
        expect(snapshot).toHaveProperty(key)
        expect(snapshot![key]).toEqual(live[key])
      }
      // Pair (+2) and the March return (−1). Fit fee includes the no-line split and the line concession.
      expect(live.totalUnitCountActual).toBe(1)
      expect(live.tpaFitFeeActual).toBe(1542)
      expect(live.tpaAddlRevenueActual).toBe(73)
    })

    for (const [label, locationId] of [
      ['location A', LOC_A],
      ['location B', LOC_B],
      ['the unattributed bucket', UNATTRIBUTED],
    ] as const) {
      it(`${label} snapshot equals live actuals (${horizon})`, async () => {
        const live = await liveActuals(horizon, [locationId])
        await writeOrgPlannerMetricSnapshot(dataSource as never, ORG_ID, asOf, undefined, {
          holder: 'snapshot-test',
        })
        const snapshot = await snapshotActuals(horizon, [locationId])
        expect(snapshot).not.toBeNull()
        expect(snapshot).toEqual(live)
      })
    }

    it(`two-location operating-unit snapshot equals live actuals (${horizon})`, async () => {
      const ouIds = [LOC_A, LOC_B]
      const live = await liveActuals(horizon, ouIds)
      await writeOrgPlannerMetricSnapshot(dataSource as never, ORG_ID, asOf, undefined, {
        holder: 'snapshot-test',
      })
      const snapshot = await snapshotActuals(horizon, ouIds)
      expect(snapshot).not.toBeNull()
      expect(snapshot).toEqual(live)
    })

    it(`live per-location actuals sum to the practice total (${horizon})`, async () => {
      const practice = await liveActuals(horizon)
      const locations = await Promise.all(LOCATION_IDS.map((id) => liveActuals(horizon, [id])))

      // Averages and rates are not additive, so only the count/amount metrics
      // are checked — but every one of them must account for all three buckets.
      for (const field of ADDITIVE_FIELDS) {
        const summed = locations.reduce((sum, actuals) => sum + Number(actuals[field] ?? 0), 0)
        expect({ field, value: summed }).toEqual({ field, value: Number(practice[field] ?? 0) })
      }

      for (const fact of ['newPatientCount', 'repurchaseOppCount'] as const) {
        const summed = locations.reduce((sum, actuals) => sum + Number(actuals.facts[fact] ?? 0), 0)
        expect({ fact, value: summed }).toEqual({
          fact,
          value: Number(practice.facts[fact] ?? 0),
        })
      }
    })

    it(`two-location operating-unit rollup equals the sum of its members (${horizon})`, async () => {
      const unit = await liveActuals(horizon, [LOC_A, LOC_B])
      const locA = await liveActuals(horizon, [LOC_A])
      const locB = await liveActuals(horizon, [LOC_B])

      for (const field of ADDITIVE_FIELDS) {
        const summed = Number(locA[field] ?? 0) + Number(locB[field] ?? 0)
        expect({ field, value: Number(unit[field] ?? 0) }).toEqual({ field, value: summed })
      }
    })

    it(`operating-unit plus unattributed equals the practice total (${horizon})`, async () => {
      const practice = await liveActuals(horizon)
      const unit = await liveActuals(horizon, [LOC_A, LOC_B])
      const unattributed = await liveActuals(horizon, [UNATTRIBUTED])

      for (const field of ADDITIVE_FIELDS) {
        const summed = Number(unit[field] ?? 0) + Number(unattributed[field] ?? 0)
        expect({ field, value: summed }).toEqual({ field, value: Number(practice[field] ?? 0) })
      }
    })
  }

  it('rejects a locationId outside the practice rollup', async () => {
    await expect(liveActuals('T3', [4242])).rejects.toThrow(/not part of this practice rollup/)
  })

  it('attaches operating-unit scope metadata that excludes unattributed', async () => {
    const result = await liveActualsRaw('T3', {
      locationIds: [LOC_A, LOC_B],
      scopeKind: 'operating_unit',
      scopeSlug: 'midwest',
    })
    expect(result.scope).toEqual({
      kind: 'operating_unit',
      locationCount: 2,
      excludesUnattributed: true,
      slug: 'midwest',
    })
  })

  it('attaches practice scope metadata that includes unattributed', async () => {
    const result = await liveActualsRaw('T3')
    expect(result.scope).toEqual({
      kind: 'practice',
      locationCount: 0,
      excludesUnattributed: false,
    })
  })

  it('overlays scope metadata on snapshot hits for operating-unit sets', async () => {
    await writeOrgPlannerMetricSnapshot(dataSource as never, ORG_ID, asOf, undefined, {
      holder: 'snapshot-test',
    })
    const result = await liveActualsRaw('T3', {
      locationIds: [LOC_A, LOC_B],
      scopeKind: 'operating_unit',
      scopeSlug: 'midwest',
    })
    expect(result.source).toBe('snapshot')
    expect(result.scope).toMatchObject({
      kind: 'operating_unit',
      locationCount: 2,
      excludesUnattributed: true,
      slug: 'midwest',
    })
  })

  it('misses the snapshot path when one member slice of a set is stale', async () => {
    await writeOrgPlannerMetricSnapshot(dataSource as never, ORG_ID, asOf, undefined, {
      holder: 'snapshot-test',
    })
    const locB = snapshotRows.find((r) => r.locationId === LOC_B && r.horizon === 'T3')
    expect(locB).toBeDefined()
    locB!.computedAt = new Date(asOf.getTime() - 48 * 60 * 60 * 1000)

    const snapshot = await getActualsFromSnapshot(dataSource as never, [ORG_ID], 'T3', [ORG_SLUG], {
      asOf,
      locationIds: [LOC_A, LOC_B],
    })
    expect(snapshot).toEqual({ ok: false, missReason: 'stale' })

    // Live path still computes the set.
    const live = await liveActuals('T3', [LOC_A, LOC_B])
    expect(live.revenueCents).toBeGreaterThan(0)
  })

  it('misses with versionMismatch when definition_version is not the deployed constant', async () => {
    await writeOrgPlannerMetricSnapshot(dataSource as never, ORG_ID, asOf, undefined, {
      holder: 'snapshot-test',
    })
    for (const row of snapshotRows) row.definitionVersion = 0

    const snapshot = await getActualsFromSnapshot(dataSource as never, [ORG_ID], 'T3', [ORG_SLUG], {
      asOf,
    })
    expect(snapshot).toEqual({ ok: false, missReason: 'versionMismatch' })
  })

  it('misses with versionMismatch when the snapshot was computed before the calendar-date axis', async () => {
    await writeOrgPlannerMetricSnapshot(dataSource as never, ORG_ID, asOf, undefined, {
      holder: 'snapshot-test',
    })
    for (const row of snapshotRows) row.computationVersion = 0

    const snapshot = await getActualsFromSnapshot(dataSource as never, [ORG_ID], 'T3', [ORG_SLUG], {
      asOf,
    })
    expect(snapshot).toEqual({ ok: false, missReason: 'versionMismatch' })
  })

  it('misses with schemaMismatch when primitives lack new counter fields', async () => {
    await writeOrgPlannerMetricSnapshot(dataSource as never, ORG_ID, asOf, undefined, {
      holder: 'snapshot-test',
    })
    const row = snapshotRows.find((r) => r.locationId === -1 && r.horizon === 'T3')
    expect(row).toBeDefined()
    const legacy = { ...row!.primitives }
    delete (legacy as { testApptScheduledCount?: number }).testApptScheduledCount
    delete (legacy as { testApptKeptCount?: number }).testApptKeptCount
    delete (legacy as { testApptNoShowCount?: number }).testApptNoShowCount
    delete (legacy as { testApptCanceledCount?: number }).testApptCanceledCount
    delete (legacy as { opportunisticOppCount?: number }).opportunisticOppCount
    delete (legacy as { opportunisticOppClosedCount?: number }).opportunisticOppClosedCount
    row!.primitives = legacy

    const snapshot = await getActualsFromSnapshot(dataSource as never, [ORG_ID], 'T3', [ORG_SLUG], {
      asOf,
    })
    expect(snapshot).toEqual({ ok: false, missReason: 'schemaMismatch' })
  })

  it('misses with stale when the snapshot is older than the freshness window', async () => {
    await writeOrgPlannerMetricSnapshot(dataSource as never, ORG_ID, asOf, undefined, {
      holder: 'snapshot-test',
    })
    const staleAsOf = new Date(asOf.getTime() + 48 * 60 * 60 * 1000)
    const snapshot = await getActualsFromSnapshot(dataSource as never, [ORG_ID], 'T3', [ORG_SLUG], {
      asOf: staleAsOf,
    })
    expect(snapshot).toEqual({ ok: false, missReason: 'stale' })
  })

  it('misses with missing when a rollup org has no snapshot slice', async () => {
    await writeOrgPlannerMetricSnapshot(dataSource as never, ORG_ID, asOf, undefined, {
      holder: 'snapshot-test',
    })
    const snapshot = await getActualsFromSnapshot(
      dataSource as never,
      [ORG_ID, 999],
      'T3',
      [ORG_SLUG, 'practice-b'],
      { asOf },
    )
    expect(snapshot).toEqual({ ok: false, missReason: 'missing' })
  })

  it('deletes orphaned location slices on rewrite', async () => {
    await writeOrgPlannerMetricSnapshot(dataSource as never, ORG_ID, asOf, undefined, {
      holder: 'snapshot-test',
    })
    const orphanLocationId = 999
    const practiceRow = snapshotRows.find((r) => r.locationId === -1 && r.horizon === 'T3')
    expect(practiceRow).toBeDefined()
    snapshotRows.push({
      id: 'orphan',
      orgId: ORG_ID,
      locationId: orphanLocationId,
      horizon: 'T3',
      primitives: practiceRow!.primitives,
      computationVersion: PLANNER_SNAPSHOT_COMPUTATION_VERSION,
      definitionVersion: DEFINITION_VERSION,
      computedAt: asOf,
      createdAt: asOf,
      updatedAt: asOf,
    } as RptOrgPlannerMetricSnapshot)

    // Before rewrite, a fresh orphan would still be readable.
    const before = await snapshotActuals('T3', [orphanLocationId])
    expect(before).not.toBeNull()

    await writeOrgPlannerMetricSnapshot(dataSource as never, ORG_ID, asOf, undefined, {
      holder: 'snapshot-test',
    })
    const after = await snapshotActuals('T3', [orphanLocationId])
    expect(after).toBeNull()
    expect(snapshotRows.some((r) => r.locationId === orphanLocationId)).toBe(false)
  })
})
