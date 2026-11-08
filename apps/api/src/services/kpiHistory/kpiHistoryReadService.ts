import { DEFINITION_VERSION, DEFINITIONS, KPI_HISTORY_GROUPS } from '@quiver/definitions'
import {
  kpiHistoryResponse,
  type KpiCell,
  type KpiHistoryResponse,
  type KpiNote,
} from '@quiver/types'
import { In, IsNull, type DataSource } from 'typeorm'
import { listKpiHistoryBreakdown } from './kpiHistoryBreakdown'
import { Location } from '../../entities/Location'
import {
  KPI_HISTORY_PRACTICE_SLICE_LOCATION_ID,
  RptOrgLocationMonthlyKpiSnapshot,
  type MonthlyKpiPrimitives,
} from '../../entities/RptOrgLocationMonthlyKpiSnapshot'
import { FinancialMonthToDateService } from '../financial/financialMonthToDateService'
import { referenceWallMonth } from '../vcp/vcpTrailingWindow'
import { evaluateMonthlyKpis, type KpiHistoryCell, type KpiNullReason } from './evaluateMonthlyKpis'
import type { KpiScopeHit } from './kpiHistoryScopeService'
import { overlayLiveQueue } from './overlayLiveQueue'
import { KPI_HISTORY_COMPUTATION_VERSION } from './kpiHistoryVersions'

const MAX_MONTHS = 240

export type HistoryMonth = { year: number; month: number; key: string; open: boolean }

function pad(month: number): string {
  return String(month).padStart(2, '0')
}

export function monthKey(year: number, month: number): string {
  return `${year}-${pad(month)}`
}

function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const index = year * 12 + (month - 1) + delta
  return { year: Math.floor(index / 12), month: (index % 12) + 1 }
}

export function historyMonths(input: {
  count: number
  end?: { year: number; month: number }
  includeCurrent: boolean
  asOf?: Date
}): HistoryMonth[] {
  const wall = referenceWallMonth(input.asOf)
  const completed = shiftMonth(wall.year, wall.month, -1)
  const end = input.end ?? completed
  const rows: HistoryMonth[] = []
  for (let i = input.count - 1; i >= 0; i -= 1) {
    const point = shiftMonth(end.year, end.month, -i)
    rows.push({ ...point, key: monthKey(point.year, point.month), open: false })
  }
  if (input.includeCurrent) {
    rows.push({ ...wall, key: monthKey(wall.year, wall.month), open: true })
  }
  return rows
}

function blank(reason: KpiNullReason): KpiHistoryCell {
  return { value: null, nullReason: reason }
}

function asCell(cell: KpiHistoryCell): KpiCell {
  if (cell.value == null) return { value: null, nullReason: cell.nullReason ?? 'no_data' }
  return { value: cell.value }
}

function mixed(rows: readonly RptOrgLocationMonthlyKpiSnapshot[]): boolean {
  const computation = new Set(rows.map((row) => row.computationVersion))
  const definition = new Set(rows.map((row) => row.definitionVersion))
  return computation.size > 1 || definition.size > 1
}

function cellsForMonth(
  rows: readonly RptOrgLocationMonthlyKpiSnapshot[],
  month: HistoryMonth,
): Record<string, KpiHistoryCell> {
  if (rows.length === 0) {
    return Object.fromEntries(KPI_HISTORY_GROUPS.map((group) => [group.id, blank('no_data')]))
  }
  if (mixed(rows)) {
    return Object.fromEntries(
      KPI_HISTORY_GROUPS.map((group) => [group.id, blank('mixed_versions_pending_recompute')]),
    )
  }
  return evaluateMonthlyKpis(
    rows.map((row) => row.primitives),
    { year: month.year, month: month.month, openMonth: month.open },
  )
}

function yoyFor(
  latest: Record<string, KpiHistoryCell>,
  prior: Record<string, KpiHistoryCell>,
): KpiHistoryResponse['scope']['yoy'] {
  const yoy: KpiHistoryResponse['scope']['yoy'] = {}
  for (const group of KPI_HISTORY_GROUPS) {
    const unit = DEFINITIONS.find((entry) => entry.id === group.id)?.unit
    const kind = unit === 'percent' ? 'percentagePoints' : 'relativeChange'
    const left = latest[group.id]
    const right = prior[group.id]
    if (left?.value == null) {
      yoy[group.id] = { kind, value: null, nullReason: left?.nullReason ?? 'no_data' }
      continue
    }
    if (right?.value == null) {
      yoy[group.id] = { kind, value: null, nullReason: right?.nullReason ?? 'no_data' }
      continue
    }
    if (kind === 'relativeChange' && right.value === 0) {
      yoy[group.id] = { kind, value: null, nullReason: 'no_data' }
      continue
    }
    const value =
      kind === 'percentagePoints'
        ? left.value - right.value
        : (left.value - right.value) / Math.abs(right.value)
    yoy[group.id] = { kind, value }
  }
  return yoy
}

function notesFor(kind: KpiScopeHit['kind']): Record<string, KpiNote> | undefined {
  if (kind === 'operatingUnit' || kind === 'grantedLocations') {
    return { 'vcp.active-database': 'sum_of_locations' }
  }
  if (kind === 'practiceGroup' || kind === 'organization') {
    return { 'vcp.active-database': 'sum_of_practices' }
  }
  return undefined
}

async function rowsFor(
  dataSource: DataSource,
  scope: KpiScopeHit,
  months: readonly HistoryMonth[],
): Promise<RptOrgLocationMonthlyKpiSnapshot[]> {
  if (scope.practiceIds.length === 0 || months.length === 0) return []
  const locationIds = scope.locationIds ?? [KPI_HISTORY_PRACTICE_SLICE_LOCATION_ID]
  return dataSource.getRepository(RptOrgLocationMonthlyKpiSnapshot).find({
    where: {
      orgId: In(scope.practiceIds),
      locationId: In(locationIds),
      year: In(months.map((month) => month.year)),
      month: In([...new Set(months.map((month) => month.month))]),
    },
  })
}

function matching(
  rows: readonly RptOrgLocationMonthlyKpiSnapshot[],
  month: HistoryMonth,
): RptOrgLocationMonthlyKpiSnapshot[] {
  return rows.filter((row) => row.year === month.year && row.month === month.month)
}

export async function readKpiHistory(
  dataSource: DataSource,
  scope: KpiScopeHit,
  input: {
    count: number
    end?: { year: number; month: number }
    includeCurrent: boolean
    kpiId?: string
    homeOrgId: number
    includeBreakdown?: boolean
    asOf?: Date
  },
): Promise<KpiHistoryResponse> {
  const count = Math.min(Math.max(input.count, 1), MAX_MONTHS)
  const displayed = historyMonths({
    count,
    end: input.end,
    includeCurrent: input.includeCurrent,
    asOf: input.asOf,
  })
  const latestCompleted = [...displayed].reverse().find((month) => !month.open) ?? displayed[0]
  const prior =
    latestCompleted == null ? null : shiftMonth(latestCompleted.year, latestCompleted.month, -12)
  const priorMonth =
    prior == null ? null : { ...prior, key: monthKey(prior.year, prior.month), open: false }
  const loadedMonths = priorMonth == null ? displayed : [...displayed, priorMonth]
  const stored = await rowsFor(dataSource, scope, loadedMonths)
  const byMonth = displayed.map((month) => cellsForMonth(matching(stored, month), month))
  if (input.includeCurrent && byMonth.length > 0) {
    const open = byMonth[byMonth.length - 1]
    if (open != null) {
      byMonth[byMonth.length - 1] = await overlayOpenMonth(dataSource, scope, open, input.homeOrgId)
    }
  }
  const latestCells = byMonth[displayed.findIndex((month) => month === latestCompleted)] ?? {}
  const priorCells =
    priorMonth == null ? {} : cellsForMonth(matching(stored, priorMonth), priorMonth)
  const ids = input.kpiId == null ? KPI_HISTORY_GROUPS.map((group) => group.id) : [input.kpiId]
  const values: Record<string, KpiHistoryResponse['scope']['values'][string]> = {}
  const yoy = yoyFor(latestCells, priorCells)
  const yoyPicked: typeof yoy = {}
  for (const id of ids) {
    values[id] = byMonth.map((cells) => asCell(cells[id] ?? blank('no_data')))
    const change = yoy[id]
    if (change != null) yoyPicked[id] = change
  }
  const earliest = await earliestStoredMonth(dataSource, scope)
  const open = displayed.find((month) => month.open)
  const current =
    open == null ? [] : stored.filter((row) => row.year === open.year && row.month === open.month)
  const breakdown = input.includeBreakdown
    ? await breakdownScopes(dataSource, scope, input)
    : undefined
  const response = {
    months: displayed.map((month) => month.key),
    scope: {
      kind: scope.kind,
      slug: scope.slug,
      label: scope.label,
      earliestMonth: earliest,
      values,
      yoy: yoyPicked,
      ...(notesFor(scope.kind) == null ? {} : { notes: notesFor(scope.kind) }),
      ...(scope.includedPracticeCount == null
        ? {}
        : { includedPracticeCount: scope.includedPracticeCount }),
    },
    ...(breakdown == null ? {} : { breakdown }),
    ...(input.includeCurrent
      ? {
          currentMonthComputedAt: current.reduce<string | null>((found, row) => {
            const iso = row.computedAt.toISOString()
            return found == null || iso > found ? iso : found
          }, null),
        }
      : {}),
  }
  return kpiHistoryResponse.parse(response)
}

async function earliestStoredMonth(
  dataSource: DataSource,
  scope: KpiScopeHit,
): Promise<string | null> {
  if (scope.practiceIds.length === 0) return null
  const locationIds = scope.locationIds ?? [KPI_HISTORY_PRACTICE_SLICE_LOCATION_ID]
  const rows = await dataSource.query<Array<{ year: unknown; month: unknown }>>(
    `SELECT year, month
       FROM rpt_org_location_monthly_kpi_snapshot
      WHERE org_id IN (?)
        AND location_id IN (?)
      ORDER BY year ASC, month ASC
      LIMIT 1`,
    [scope.practiceIds, locationIds],
  )
  const year = Number(rows[0]?.year)
  const month = Number(rows[0]?.month)
  if (!Number.isInteger(year) || !Number.isInteger(month)) return null
  return monthKey(year, month)
}

async function overlayLocationIds(
  dataSource: DataSource,
  scope: KpiScopeHit,
  practiceId: number,
): Promise<number[]> {
  const includeZero =
    scope.kind === 'practice' ||
    scope.kind === 'practiceGroup' ||
    scope.kind === 'organization' ||
    scope.kind === 'unattributed' ||
    (scope.locationIds?.includes(0) ?? false)
  const restricted = scope.locationIds?.filter((id) => id > 0) ?? null
  const rows =
    restricted == null
      ? await dataSource.getRepository(Location).find({
          where: { orgId: practiceId, deactivatedAt: IsNull() },
          select: ['id'],
        })
      : await dataSource.getRepository(Location).find({
          where: { id: In(restricted), orgId: practiceId },
          select: ['id'],
        })
  const ids = rows.map((row) => row.id)
  if (includeZero) ids.push(0)
  return ids
}

async function breakdownScopes(
  dataSource: DataSource,
  scope: KpiScopeHit,
  input: {
    count: number
    end?: { year: number; month: number }
    includeCurrent: boolean
    kpiId?: string
    homeOrgId: number
    asOf?: Date
  },
): Promise<KpiHistoryResponse['breakdown']> {
  const children = await listKpiHistoryBreakdown(dataSource, scope)
  if (children == null) return undefined
  const scopes = []
  for (const child of children) {
    const body = await readKpiHistory(dataSource, child, { ...input, includeBreakdown: false })
    scopes.push(body.scope)
  }
  return scopes
}

async function overlayOpenMonth(
  dataSource: DataSource,
  scope: KpiScopeHit,
  cells: Record<string, KpiHistoryCell>,
  homeOrgId: number,
): Promise<Record<string, KpiHistoryCell>> {
  const service = new FinancialMonthToDateService(dataSource)
  const view =
    scope.kind === 'practiceGroup' || scope.kind === 'organization' ? 'portfolio' : 'practice'
  const forecasts = []
  for (const practiceId of scope.practiceIds) {
    const locationIds = await overlayLocationIds(dataSource, scope, practiceId)
    if (locationIds.length === 0) continue
    forecasts.push(
      await service.getForecast(practiceId, view, {
        homeOrgId,
        locationIds,
      }),
    )
  }
  return overlayLiveQueue(cells, forecasts)
}

export function versionsMatch(row: {
  computationVersion: number
  definitionVersion: number
}): boolean {
  return (
    row.computationVersion === KPI_HISTORY_COMPUTATION_VERSION &&
    row.definitionVersion === DEFINITION_VERSION
  )
}

export type { MonthlyKpiPrimitives }
