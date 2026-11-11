import { DEFINITION_VERSION, DEFINITIONS, KPI_HISTORY_GROUPS } from '@quiver/definitions'
import {
  ADJUSTMENT_BUCKET_KEYS,
  emptyAdjustmentBuckets,
  historyRevenueBucketKey,
  kpiHistoryResponse,
  plannerBucketScalarKey,
  type AdjustmentBuckets,
  type KpiCell,
  type KpiHistoryResponse,
  type KpiNote,
} from '@quiver/types'
import { Brackets, In, IsNull, type DataSource } from 'typeorm'
import { queryOtherTypeCount } from '../metrics/priceConcessions'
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

type KpiSlice = { orgId: number; locationId: number }

export function explicitSlices(scope: KpiScopeHit): KpiSlice[] {
  if (scope.slices != null) return scope.slices
  const locationIds = scope.locationIds ?? [KPI_HISTORY_PRACTICE_SLICE_LOCATION_ID]
  const slices: KpiSlice[] = []
  for (const orgId of scope.practiceIds) {
    for (const locationId of locationIds) slices.push({ orgId, locationId })
  }
  return slices
}

export function groupSlices(slices: readonly KpiSlice[]): Map<number, number[]> {
  const groups = new Map<number, number[]>()
  for (const slice of slices) {
    const list = groups.get(slice.orgId) ?? []
    if (!list.includes(slice.locationId)) list.push(slice.locationId)
    groups.set(slice.orgId, list)
  }
  return groups
}

function sameLocationSet(groups: Map<number, number[]>): boolean {
  let signature: string | null = null
  for (const ids of groups.values()) {
    const next = [...ids].sort((left, right) => left - right).join(',')
    if (signature == null) signature = next
    else if (signature !== next) return false
  }
  return true
}

function notesFor(scope: KpiScopeHit): Record<string, KpiNote> | undefined {
  if (scope.slices != null) return notesFromSlices(scope.slices, scope.kind)
  if (scope.kind === 'operatingUnit' || scope.kind === 'grantedLocations') {
    return { 'vcp.active-database': 'sum_of_locations' }
  }
  if (scope.kind === 'practiceGroup' || scope.kind === 'organization') {
    return { 'vcp.active-database': 'sum_of_practices' }
  }
  return undefined
}

function notesFromSlices(
  slices: readonly KpiSlice[],
  kind: KpiScopeHit['kind'],
): Record<string, KpiNote> | undefined {
  const locationRows = slices.filter((slice) => slice.locationId > 0)
  const practiceTotals = new Set(
    slices.filter((slice) => slice.locationId < 0).map((slice) => slice.orgId),
  )
  if (
    kind === 'operatingUnit' ||
    kind === 'grantedLocations' ||
    (locationRows.length > 0 && (locationRows.length > 1 || practiceTotals.size > 0))
  ) {
    return { 'vcp.active-database': 'sum_of_locations' }
  }
  if (kind === 'organization' || kind === 'practiceGroup' || practiceTotals.size > 1) {
    return { 'vcp.active-database': 'sum_of_practices' }
  }
  return undefined
}

async function rowsFor(
  dataSource: DataSource,
  scope: KpiScopeHit,
  months: readonly HistoryMonth[],
): Promise<RptOrgLocationMonthlyKpiSnapshot[]> {
  const slices = explicitSlices(scope)
  if (slices.length === 0 || months.length === 0) return []
  const groups = groupSlices(slices)
  const years = months.map((month) => month.year)
  const monthNums = [...new Set(months.map((month) => month.month))]
  const repo = dataSource.getRepository(RptOrgLocationMonthlyKpiSnapshot)
  if (sameLocationSet(groups)) {
    const locationIds = [...groups.values()][0] ?? []
    return repo.find({
      where: {
        orgId: In([...groups.keys()]),
        locationId: In(locationIds),
        year: In(years),
        month: In(monthNums),
      },
    })
  }
  const qb = repo.createQueryBuilder('snap')
  qb.where('snap.year IN (:...years)', { years })
  qb.andWhere('snap.month IN (:...months)', { months: monthNums })
  qb.andWhere(
    new Brackets((sub) => {
      let index = 0
      for (const [orgId, locationIds] of groups) {
        const clause = `snap.orgId = :org${index} AND snap.locationId IN (:...locs${index})`
        const params = { [`org${index}`]: orgId, [`locs${index}`]: locationIds }
        if (index === 0) sub.where(clause, params)
        else sub.orWhere(clause, params)
        index += 1
      }
    }),
  )
  return qb.getMany()
}

function matching(
  rows: readonly RptOrgLocationMonthlyKpiSnapshot[],
  month: HistoryMonth,
): RptOrgLocationMonthlyKpiSnapshot[] {
  return rows.filter((row) => row.year === month.year && row.month === month.month)
}

const PENDING_BREAKDOWN = {
  value: null,
  nullReason: 'concession_mapping_recompute_pending' as const,
}

const EMPTY_BREAKDOWN = {
  value: null,
  nullReason: 'no_data' as const,
}

type BreakdownFigure = 'revenue' | 'atp' | 'atpPrivate' | 'tpaFit' | 'tpaAddl'

function bucketsFromPrimitives(
  primitives: MonthlyKpiPrimitives,
  figure: BreakdownFigure,
): AdjustmentBuckets {
  const buckets = emptyAdjustmentBuckets()
  for (const bucket of ADJUSTMENT_BUCKET_KEYS) {
    const key =
      figure === 'revenue'
        ? historyRevenueBucketKey(bucket)
        : plannerBucketScalarKey(figure, bucket)
    buckets[bucket] = primitives[key] ?? 0
  }
  return buckets
}

function breakdownCell(
  rows: readonly RptOrgLocationMonthlyKpiSnapshot[],
  revisions: ReadonlyMap<number, number>,
  figure: BreakdownFigure,
): AdjustmentBuckets | typeof PENDING_BREAKDOWN | typeof EMPTY_BREAKDOWN {
  if (rows.length === 0) return EMPTY_BREAKDOWN
  const stale = rows.some(
    (row) => (row.concessionMappingRevision ?? 0) !== (revisions.get(row.orgId) ?? 0),
  )
  if (stale) return PENDING_BREAKDOWN
  const summed = emptyAdjustmentBuckets()
  for (const row of rows) {
    const part = bucketsFromPrimitives(row.primitives, figure)
    for (const bucket of ADJUSTMENT_BUCKET_KEYS) summed[bucket] += part[bucket]
  }
  return summed
}

async function mappingRevisions(
  dataSource: DataSource,
  orgIds: readonly number[],
): Promise<Map<number, number>> {
  const out = new Map<number, number>()
  if (orgIds.length === 0) return out
  const rows = (await dataSource.query(
    `
    SELECT org_id AS orgId, current_revision AS currentRevision
      FROM cdr_concession_mapping_revision
     WHERE org_id IN (${orgIds.map(() => '?').join(', ')})
    `,
    [...orgIds],
  )) as Array<{ orgId?: number | string; currentRevision?: number | string }>
  for (const row of rows) {
    if (row.currentRevision == null || row.orgId == null) continue
    out.set(Number(row.orgId), Number(row.currentRevision))
  }
  return out
}

async function adjustmentSections(
  dataSource: DataSource,
  scope: KpiScopeHit,
  stored: readonly RptOrgLocationMonthlyKpiSnapshot[],
  displayed: readonly HistoryMonth[],
): Promise<KpiHistoryResponse['adjustments']> {
  const revisions = await mappingRevisions(dataSource, scope.practiceIds)
  const section = (figure: BreakdownFigure) =>
    displayed.map((month) => breakdownCell(matching(stored, month), revisions, figure))
  return {
    otherTypeCount: await queryOtherTypeCount(dataSource, scope.practiceIds),
    priceConcession: section('revenue'),
    revenue: section('revenue'),
    atp: section('atp'),
    privateAtp: section('atpPrivate'),
    tpaFit: section('tpaFit'),
    tpaAddl: section('tpaAddl'),
  } as KpiHistoryResponse['adjustments']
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
    /** Direct children, or one row per selected node when more than one is pooled. */
    breakdownScopes?: readonly KpiScopeHit[]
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
  const breakdown =
    input.breakdownScopes != null
      ? await readBreakdown(dataSource, input.breakdownScopes, input)
      : input.includeBreakdown
        ? await breakdownScopes(dataSource, scope, input)
        : undefined
  const response = {
    months: displayed.map((month) => month.key),
    scope: {
      kind: scope.kind,
      nodeId: scope.nodeId ?? `${scope.kind}:${scope.slug ?? ''}`,
      slug: scope.slug,
      label: scope.label,
      earliestMonth: earliest,
      values,
      yoy: yoyPicked,
      ...(notesFor(scope) == null ? {} : { notes: notesFor(scope) }),
      ...(scope.includedPracticeCount == null
        ? {}
        : { includedPracticeCount: scope.includedPracticeCount }),
    },
    ...(breakdown == null ? {} : { breakdown }),
    adjustments: await adjustmentSections(dataSource, scope, stored, displayed),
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
  const groups = [...groupSlices(explicitSlices(scope)).entries()]
  if (groups.length === 0) return null
  const clauses: string[] = []
  const params: unknown[] = []
  for (const [orgId, locationIds] of groups) {
    clauses.push('(org_id = ? AND location_id IN (?))')
    params.push(orgId, locationIds)
  }
  const rows = await dataSource.query<Array<{ year: unknown; month: unknown }>>(
    `SELECT year, month
       FROM rpt_org_location_monthly_kpi_snapshot
      WHERE ${clauses.join(' OR ')}
      ORDER BY year ASC, month ASC
      LIMIT 1`,
    params,
  )
  const year = Number(rows[0]?.year)
  const month = Number(rows[0]?.month)
  if (!Number.isInteger(year) || !Number.isInteger(month)) return null
  return monthKey(year, month)
}

async function readBreakdown(
  dataSource: DataSource,
  parts: readonly KpiScopeHit[],
  input: {
    count: number
    end?: { year: number; month: number }
    includeCurrent: boolean
    kpiId?: string
    homeOrgId: number
    asOf?: Date
  },
): Promise<KpiHistoryResponse['breakdown']> {
  const scopes = []
  for (const child of parts) {
    const body = await readKpiHistory(dataSource, child, {
      count: input.count,
      end: input.end,
      includeCurrent: input.includeCurrent,
      kpiId: input.kpiId,
      homeOrgId: input.homeOrgId,
      asOf: input.asOf,
      includeBreakdown: false,
    })
    scopes.push(body.scope)
  }
  return scopes
}

async function overlayFromSlices(
  dataSource: DataSource,
  slices: readonly { orgId: number; locationId: number }[],
  practiceId: number,
): Promise<number[]> {
  const mine = slices.filter((slice) => slice.orgId === practiceId)
  const positives = mine.filter((slice) => slice.locationId > 0).map((slice) => slice.locationId)
  const practiceTotal = mine.some((slice) => slice.locationId < 0)
  const wantsZero = practiceTotal || mine.some((slice) => slice.locationId === 0)
  if (!practiceTotal) {
    return wantsZero ? [...positives, 0] : positives
  }
  const rows = await dataSource.getRepository(Location).find({
    where: { orgId: practiceId, deactivatedAt: IsNull() },
    select: ['id'],
  })
  const ids = rows.map((row) => row.id)
  if (wantsZero) ids.push(0)
  return ids
}

async function overlayLocationIds(
  dataSource: DataSource,
  scope: KpiScopeHit,
  practiceId: number,
): Promise<number[]> {
  if (scope.slices != null) return overlayFromSlices(dataSource, scope.slices, practiceId)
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
