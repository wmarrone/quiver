import { In, IsNull, type DataSource } from 'typeorm'
import { Location } from '../../entities/Location'
import { UNATTRIBUTED_LOCATION_ID } from '../vcp/vcpAttributedLocation'
import type { VcpOrgRollupService } from '../vcp/vcpOrgRollupService'
import {
  civilDateThroughAsOf,
  civilDateUpcoming,
  currentMonthWindow,
  FINANCIAL_FALLBACK_TIME_ZONE,
  resolveFinancialTimeZone,
  type LocationMonthWindow,
} from './locationMonthWindow'

export type FinancialLocationMeta = {
  id: number
  slug: string | null
  name: string
  unattributed: boolean
  /** Null for the Unattributed bucket. */
  orgId: number | null
  operatingUnitId: number | null
  timeZone: string
  /** Location-TZ instant month. Visits and stuck appointments. */
  window: LocationMonthWindow
  /** UTC-midnight calendar dates through as-of in this location's wall month. */
  civilThroughAsOf: LocationMonthWindow
  /** UTC-midnight calendar dates after as-of, still this wall month. */
  civilUpcoming: LocationMonthWindow
}

export type FinancialWindowKind = 'instant' | 'civilThroughAsOf' | 'civilUpcoming'

export function locationWindowForKind(
  loc: FinancialLocationMeta,
  kind: FinancialWindowKind = 'instant',
): LocationMonthWindow {
  if (kind === 'civilThroughAsOf') return loc.civilThroughAsOf
  if (kind === 'civilUpcoming') return loc.civilUpcoming
  return loc.window
}

export type FinancialCatalog = {
  orgIds: number[]
  locationIds: number[]
  locations: FinancialLocationMeta[]
  windowById: Map<number, LocationMonthWindow>
  union: { startInclusive: Date; endExclusive: Date }
}

export function buildFinancialLocationMeta(
  id: number,
  slug: string | null,
  name: string,
  unattributed: boolean,
  orgId: number | null,
  operatingUnitId: number | null,
  timeZone: string,
  asOf: Date,
): FinancialLocationMeta {
  return {
    id,
    slug,
    name,
    unattributed,
    orgId,
    operatingUnitId,
    timeZone,
    window: { ...currentMonthWindow(asOf, timeZone), locationId: id },
    civilThroughAsOf: { ...civilDateThroughAsOf(asOf, timeZone), locationId: id },
    civilUpcoming: { ...civilDateUpcoming(asOf, timeZone), locationId: id },
  }
}

export class FinancialDashboardLocationNotInScopeError extends Error {
  readonly locationId: number

  constructor(locationId: number) {
    super(`Location ${locationId} is not part of this practice rollup`)
    this.name = 'FinancialDashboardLocationNotInScopeError'
    this.locationId = locationId
  }
}

function unionWindow(windows: Iterable<LocationMonthWindow>): {
  startInclusive: Date
  endExclusive: Date
} | null {
  let start: number | null = null
  let end: number | null = null
  for (const w of windows) {
    const s = w.startInclusive.getTime()
    const e = w.endExclusive.getTime()
    start = start == null ? s : Math.min(start, s)
    end = end == null ? e : Math.max(end, e)
  }
  if (start == null || end == null) return null
  return { startInclusive: new Date(start), endExclusive: new Date(end) }
}

export async function assertFinancialLocationsInScope(
  dataSource: DataSource,
  locationIds: number[],
  orgIds: number[],
): Promise<void> {
  const toCheck = locationIds.filter((id) => id !== UNATTRIBUTED_LOCATION_ID)
  if (toCheck.length === 0) return
  const matches = await dataSource.getRepository(Location).find({
    where: { id: In(toCheck), orgId: In(orgIds) },
    select: ['id'],
  })
  const found = new Set(matches.map((row) => row.id))
  const missing = toCheck.find((id) => !found.has(id))
  if (missing != null) {
    throw new FinancialDashboardLocationNotInScopeError(missing)
  }
}

export async function loadFinancialCatalog(
  dataSource: DataSource,
  rollupService: VcpOrgRollupService,
  focusOrgId: number,
  asOf: Date,
  requestedLocationIds?: number[],
  homeOrgId = focusOrgId,
): Promise<FinancialCatalog> {
  const rollup = await rollupService.resolvePracticeOrgs(focusOrgId, homeOrgId)
  const fallback = currentMonthWindow(asOf, FINANCIAL_FALLBACK_TIME_ZONE)
  if (rollup.orgIds.length === 0) {
    return {
      orgIds: [],
      locationIds: [],
      locations: [],
      windowById: new Map(),
      union: fallback,
    }
  }

  if (requestedLocationIds != null) {
    await assertFinancialLocationsInScope(dataSource, requestedLocationIds, rollup.orgIds)
  }

  const locs = await dataSource.getRepository(Location).find({
    where: { orgId: In(rollup.orgIds), deactivatedAt: IsNull() },
    select: ['id', 'slug', 'name', 'timeZone', 'orgId', 'operatingUnitId'],
    order: { name: 'ASC', id: 'ASC' },
  })

  const requested = requestedLocationIds != null ? new Set(requestedLocationIds) : null
  const inScope = requested == null ? locs : locs.filter((l) => requested.has(l.id))
  const includeUnattributed = requested == null || requested.has(UNATTRIBUTED_LOCATION_ID)

  const locations: FinancialLocationMeta[] = []
  for (const loc of inScope) {
    const timeZone = resolveFinancialTimeZone(loc.timeZone)
    locations.push(
      buildFinancialLocationMeta(
        loc.id,
        loc.slug,
        loc.name,
        false,
        loc.orgId,
        loc.operatingUnitId ?? null,
        timeZone,
        asOf,
      ),
    )
  }
  if (includeUnattributed) {
    locations.push(
      buildFinancialLocationMeta(
        UNATTRIBUTED_LOCATION_ID,
        null,
        'Unattributed',
        true,
        null,
        null,
        FINANCIAL_FALLBACK_TIME_ZONE,
        asOf,
      ),
    )
  }

  const windowById = new Map(locations.map((l) => [l.id, l.window]))
  return {
    orgIds: rollup.orgIds,
    locationIds: locations.map((l) => l.id),
    locations,
    windowById,
    union: unionWindow(windowById.values()) ?? fallback,
  }
}

/**
 * Page heading year/month. When every attributed location shares a wall month,
 * use that (a Pacific-only practice around UTC month-start is still August).
 * Mixed time zones fall back to America/Chicago so the title stays one month.
 */
export function catalogHeadingYearMonth(
  catalog: FinancialCatalog,
  fallback: { year: number; month: number },
): { year: number; month: number } {
  const attributed = catalog.locations.filter((l) => !l.unattributed)
  if (attributed.length === 0) return { year: fallback.year, month: fallback.month }
  const first = attributed[0]
  if (first == null) return { year: fallback.year, month: fallback.month }
  const same = attributed.every(
    (l) => l.window.year === first.window.year && l.window.month === first.window.month,
  )
  if (!same) return { year: fallback.year, month: fallback.month }
  return { year: first.window.year, month: first.window.month }
}
