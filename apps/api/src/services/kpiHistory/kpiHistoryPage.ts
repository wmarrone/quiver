import { DEFINITION_VERSION } from '@quiver/definitions'
import {
  KPI_HISTORY_PAGE_CELL_CAP,
  kpiHistoryResponse,
  type KpiHistoryQuery,
  type KpiHistoryResponse,
  type KpiHistoryScope,
} from '@quiver/types'
import type { DataSource } from 'typeorm'
import type { Principal } from '../../types/principal'
import { encodeKpiHistoryCursor, signKpiHistoryMac } from './kpiHistoryCursor'
import { earliestStoredMonth, readKpiHistory } from './kpiHistoryReadService'
import type { KpiScopeHit } from './kpiHistoryScopeService'
import { KPI_HISTORY_COMPUTATION_VERSION } from './kpiHistoryVersions'

export const KPI_HISTORY_ASSISTANT_MAX_CELLS = KPI_HISTORY_PAGE_CELL_CAP
export const KPI_HISTORY_ASSISTANT_MAX_CHARS = 140_000
/**
 * Largest scope count kept on one page. With the cap raised so it did not
 * bind, the AC10b fixture's full breakdown was 64 scopes, 2282 ms, 1031
 * cells, and 54781 characters. That page finished inside the 8 second
 * compose timeout, so the cap is that measured page.
 */
export const KPI_HISTORY_ASSISTANT_MAX_SCOPES_PER_PAGE = 64

const ADJUSTMENT_SECTIONS = ['revenue', 'atp', 'privateAtp', 'tpaFit', 'tpaAddl'] as const
type AdjustmentSection = (typeof ADJUSTMENT_SECTIONS)[number]
const CURSOR_PLACEHOLDER = 'a'.repeat(48)

export type KpiHistoryUnit =
  | { kind: 'kpi'; scopeIndex: number; kpiId: string }
  | { kind: 'adjustment'; section: AdjustmentSection }

export type KpiHistoryReadResult =
  | { ok: true; body: KpiHistoryResponse }
  | {
      ok: false
      code: 'invalid_scope' | 'unknown_kpi' | 'invalid_end_month' | 'not_found' | 'internal'
    }

export function listKpiHistoryUnits(
  kpiIds: readonly string[],
  breakdownCount: number,
): KpiHistoryUnit[] {
  const units: KpiHistoryUnit[] = []
  for (const kpiId of kpiIds) units.push({ kind: 'kpi', scopeIndex: -1, kpiId })
  for (const section of ADJUSTMENT_SECTIONS) units.push({ kind: 'adjustment', section })
  for (let scopeIndex = 0; scopeIndex < breakdownCount; scopeIndex += 1) {
    for (const kpiId of kpiIds) units.push({ kind: 'kpi', scopeIndex, kpiId })
  }
  return units
}

export function kpiHistoryUnitCells(unit: KpiHistoryUnit, monthCount: number): number {
  if (unit.kind === 'kpi') return monthCount + 1
  return unit.section === 'revenue' ? 4 * monthCount + 1 : 4 * monthCount
}

function unitScope(unit: KpiHistoryUnit): number {
  return unit.kind === 'adjustment' ? -1 : unit.scopeIndex
}

/** Longest prefix from `offset` inside the cell budget and the scope cap. At least one unit. */
export function chooseKpiHistoryPrefix(input: {
  units: readonly KpiHistoryUnit[]
  offset: number
  cellBudget: number
  scopeCap: number
  monthCount: number
}): KpiHistoryUnit[] {
  const prefix: KpiHistoryUnit[] = []
  let cells = 0
  const scopes = new Set<number>()
  for (let index = input.offset; index < input.units.length; index += 1) {
    const unit = input.units[index]
    if (unit == null) break
    const nextCells = cells + kpiHistoryUnitCells(unit, input.monthCount)
    const nextScopes = new Set(scopes)
    nextScopes.add(unitScope(unit))
    if (prefix.length > 0 && (nextCells > input.cellBudget || nextScopes.size > input.scopeCap)) {
      break
    }
    prefix.push(unit)
    cells = nextCells
    scopes.add(unitScope(unit))
  }
  return prefix
}

function adjustmentCellCount(cell: unknown): number {
  if (cell != null && typeof cell === 'object' && 'value' in cell) return 1
  return 4
}

/** Cells on an assembled page: month values, year-over-year, and adjustment numbers. */
export function countedKpiHistoryCells(body: KpiHistoryResponse): number {
  let cells = 0
  for (const scope of [body.scope, ...(body.breakdown ?? [])]) {
    for (const series of Object.values(scope.values)) cells += series.length
    cells += Object.keys(scope.yoy).length
  }
  const adjustments = body.adjustments
  if (adjustments == null) return cells
  for (const section of ADJUSTMENT_SECTIONS) {
    const series = adjustments[section]
    if (series == null) continue
    for (const cell of series) cells += adjustmentCellCount(cell)
  }
  if (adjustments.otherTypeCount != null) cells += 1
  return cells
}

function kpiIdsOn(units: readonly KpiHistoryUnit[], scopeIndex: number): string[] {
  const ids: string[] = []
  for (const unit of units) {
    if (unit.kind === 'kpi' && unit.scopeIndex === scopeIndex) ids.push(unit.kpiId)
  }
  return ids
}

function pickScope(scope: KpiHistoryScope, ids: readonly string[]): KpiHistoryScope {
  const values: KpiHistoryScope['values'] = {}
  const yoy: KpiHistoryScope['yoy'] = {}
  const notes: NonNullable<KpiHistoryScope['notes']> = {}
  for (const id of ids) {
    const series = scope.values[id]
    if (series != null) values[id] = series
    const change = scope.yoy[id]
    if (change != null) yoy[id] = change
    const note = scope.notes?.[id]
    if (note != null) notes[id] = note
  }
  return {
    kind: scope.kind,
    nodeId: scope.nodeId,
    slug: scope.slug,
    label: scope.label,
    earliestMonth: scope.earliestMonth,
    values,
    yoy,
    ...(Object.keys(notes).length === 0 ? {} : { notes }),
    ...(scope.includedPracticeCount == null
      ? {}
      : { includedPracticeCount: scope.includedPracticeCount }),
  }
}

async function emptyHeader(dataSource: DataSource, scope: KpiScopeHit): Promise<KpiHistoryScope> {
  return {
    kind: scope.kind,
    nodeId: scope.nodeId ?? `${scope.kind}:${scope.slug ?? ''}`,
    slug: scope.slug,
    label: scope.label,
    earliestMonth: await earliestStoredMonth(dataSource, scope),
    values: {},
    yoy: {},
    ...(scope.includedPracticeCount == null
      ? {}
      : { includedPracticeCount: scope.includedPracticeCount }),
  }
}

function pickAdjustments(
  full: KpiHistoryResponse['adjustments'],
  sections: ReadonlySet<AdjustmentSection>,
): KpiHistoryResponse['adjustments'] | undefined {
  if (full == null || sections.size === 0) return undefined
  const picked: NonNullable<KpiHistoryResponse['adjustments']> = {}
  for (const section of ADJUSTMENT_SECTIONS) {
    if (!sections.has(section)) continue
    const series = full[section]
    if (series != null) picked[section] = series
  }
  if (sections.has('revenue') && full.otherTypeCount != null) {
    picked.otherTypeCount = full.otherTypeCount
  }
  return picked
}

function usesPrimary(units: readonly KpiHistoryUnit[]): boolean {
  return units.some((unit) => unit.kind === 'adjustment' || unit.scopeIndex < 0)
}

async function composePage(input: {
  dataSource: DataSource
  scope: KpiScopeHit
  parts: readonly KpiScopeHit[]
  prefix: readonly KpiHistoryUnit[]
  reads: ReadonlyMap<number, KpiHistoryResponse>
  monthKeys: readonly string[]
  includeCurrent: boolean
  totalUnits: number
  offset: number
  nextCursor: string | null
  headerCache: { scope?: KpiHistoryScope }
}): Promise<KpiHistoryResponse> {
  const primaryIds = kpiIdsOn(input.prefix, -1)
  const primaryRead = input.reads.get(-1)
  const scope =
    primaryRead == null
      ? (input.headerCache.scope ??= await emptyHeader(input.dataSource, input.scope))
      : pickScope(primaryRead.scope, primaryIds)
  const sections = new Set<AdjustmentSection>()
  for (const unit of input.prefix) {
    if (unit.kind === 'adjustment') sections.add(unit.section)
  }
  const adjustments = pickAdjustments(primaryRead?.adjustments, sections)
  const breakdownIndexes: number[] = []
  const seen = new Set<number>()
  for (const unit of input.prefix) {
    if (unit.kind !== 'kpi' || unit.scopeIndex < 0 || seen.has(unit.scopeIndex)) continue
    seen.add(unit.scopeIndex)
    breakdownIndexes.push(unit.scopeIndex)
  }
  const breakdown = breakdownIndexes.flatMap((index) => {
    const read = input.reads.get(index)
    if (read == null) return []
    return [pickScope(read.scope, kpiIdsOn(input.prefix, index))]
  })
  const usedPrimary = usesPrimary(input.prefix)
  return kpiHistoryResponse.parse({
    months: [...input.monthKeys],
    scope,
    ...(breakdown.length === 0 ? {} : { breakdown }),
    ...(adjustments == null ? {} : { adjustments }),
    ...(usedPrimary && input.includeCurrent
      ? { currentMonthComputedAt: primaryRead?.currentMonthComputedAt ?? null }
      : {}),
    page: {
      nextCursor: input.nextCursor,
      totalUnits: input.totalUnits,
      returnedUnits: input.prefix.length,
    },
    definitionVersion: DEFINITION_VERSION,
    computationVersion: KPI_HISTORY_COMPUTATION_VERSION,
  })
}

async function readPrefix(input: {
  dataSource: DataSource
  scope: KpiScopeHit
  parts: readonly KpiScopeHit[]
  prefix: readonly KpiHistoryUnit[]
  count: number
  end?: { year: number; month: number }
  includeCurrent: boolean
  homeOrgId: number
  asOf: Date
}): Promise<Map<number, KpiHistoryResponse>> {
  const reads = new Map<number, KpiHistoryResponse>()
  const shared = {
    count: input.count,
    end: input.end,
    includeCurrent: input.includeCurrent,
    homeOrgId: input.homeOrgId,
    asOf: input.asOf,
    includeBreakdown: false as const,
  }
  if (usesPrimary(input.prefix)) {
    reads.set(
      -1,
      await readKpiHistory(input.dataSource, input.scope, {
        ...shared,
        kpiIds: kpiIdsOn(input.prefix, -1),
        includeAdjustments: input.prefix.some((unit) => unit.kind === 'adjustment'),
      }),
    )
  }
  const indexes = [...new Set(kpiIdsOnIndexes(input.prefix))]
  for (const index of indexes) {
    const part = input.parts[index]
    if (part == null) continue
    reads.set(
      index,
      await readKpiHistory(input.dataSource, part, {
        ...shared,
        kpiIds: kpiIdsOn(input.prefix, index),
        includeAdjustments: false,
      }),
    )
  }
  return reads
}

function kpiIdsOnIndexes(units: readonly KpiHistoryUnit[]): number[] {
  const indexes: number[] = []
  for (const unit of units) {
    if (unit.kind === 'kpi' && unit.scopeIndex >= 0) indexes.push(unit.scopeIndex)
  }
  return indexes
}

type PageHistoryInput = {
  dataSource: DataSource
  principal: Principal
  scope: KpiScopeHit
  parts: readonly KpiScopeHit[]
  ids: readonly string[]
  query: KpiHistoryQuery
  monthKeys: readonly string[]
  end?: { year: number; month: number }
  includeCurrent: boolean
  includeBreakdown: boolean
  offset: number
  secret: string | undefined
  material: Buffer
  measure: (body: KpiHistoryResponse) => number
  asOf: Date
}

function composePrefix(
  input: PageHistoryInput,
  reads: ReadonlyMap<number, KpiHistoryResponse>,
  totalUnits: number,
  continuing: (page: readonly KpiHistoryUnit[]) => boolean,
): (page: readonly KpiHistoryUnit[]) => Promise<KpiHistoryResponse> {
  const headerCache: { scope?: KpiHistoryScope } = {}
  return (page) =>
    composePage({
      dataSource: input.dataSource,
      scope: input.scope,
      parts: input.parts,
      prefix: page,
      reads,
      monthKeys: input.monthKeys,
      includeCurrent: input.includeCurrent,
      totalUnits,
      offset: input.offset,
      nextCursor: continuing(page) ? CURSOR_PLACEHOLDER : null,
      headerCache,
    })
}

async function shrinkToCharCap(
  prefix: KpiHistoryUnit[],
  measure: (body: KpiHistoryResponse) => number,
  composed: (page: readonly KpiHistoryUnit[]) => Promise<KpiHistoryResponse>,
): Promise<{ prefix: KpiHistoryUnit[]; body: KpiHistoryResponse }> {
  let page = prefix
  let body = await composed(page)
  while (measure(body) > KPI_HISTORY_ASSISTANT_MAX_CHARS && page.length > 1) {
    page = page.slice(0, -1)
    body = await composed(page)
  }
  return { prefix: page, body }
}

function cursorForPage(
  input: PageHistoryInput,
  fitted: { prefix: readonly KpiHistoryUnit[]; body: KpiHistoryResponse },
  totalUnits: number,
): KpiHistoryReadResult {
  if (input.offset + fitted.prefix.length >= totalUnits) return { ok: true, body: fitted.body }
  if (input.secret == null) return { ok: false, code: 'internal' }
  const nextCursor = encodeKpiHistoryCursor(
    input.offset + fitted.prefix.length,
    signKpiHistoryMac(input.secret, input.material),
  )
  return { ok: true, body: { ...fitted.body, page: { ...fitted.body.page!, nextCursor } } }
}

export async function pageHistory(input: PageHistoryInput): Promise<KpiHistoryReadResult> {
  const units = listKpiHistoryUnits(input.ids, input.includeBreakdown ? input.parts.length : 0)
  if (input.offset >= units.length) return { ok: false, code: 'invalid_scope' }
  const prefix = chooseKpiHistoryPrefix({
    units,
    offset: input.offset,
    cellBudget: input.query.pageSize ?? KPI_HISTORY_ASSISTANT_MAX_CELLS,
    scopeCap: KPI_HISTORY_ASSISTANT_MAX_SCOPES_PER_PAGE,
    monthCount: input.monthKeys.length,
  })
  if (prefix.length === 0) return { ok: false, code: 'invalid_scope' }
  const reads = await readPrefix({
    dataSource: input.dataSource,
    scope: input.scope,
    parts: input.parts,
    prefix,
    count: input.query.months ?? 13,
    end: input.end,
    includeCurrent: input.includeCurrent,
    homeOrgId: input.principal.orgId,
    asOf: input.asOf,
  })
  const continuing = (page: readonly KpiHistoryUnit[]) => input.offset + page.length < units.length
  const fitted = await shrinkToCharCap(
    prefix,
    input.measure,
    composePrefix(input, reads, units.length, continuing),
  )
  return cursorForPage(input, fitted, units.length)
}
