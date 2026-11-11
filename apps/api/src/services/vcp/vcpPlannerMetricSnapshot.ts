import { In, Not, type DataSource, type Repository } from 'typeorm'
import { DEFINITION_VERSION } from '@quiver/definitions'
import {
  PLANNER_ADJUSTMENT_BUCKET_SCALAR_KEYS,
  REVENUE_ADJUSTMENT_BUCKET_SERIES_KEYS,
} from '@quiver/types'
import {
  VCP_ACTUALS_HORIZONS,
  type VcpActualsHorizon,
  type VcpPlannerActualsResponse,
} from '@quiver/types'
import {
  PRACTICE_SLICE_LOCATION_ID,
  RptOrgPlannerMetricSnapshot,
} from '../../entities/RptOrgPlannerMetricSnapshot'
import {
  assemblePlannerActuals,
  gatherPlannerPrimitives,
  mergePrimitives,
  monthKeysForWindow,
  type PlannerPrimitives,
} from './vcpPlannerPrimitives'
import { trailingMonthWindow } from './vcpTrailingWindow'
import { assertCohortFence } from '../rpt/cohortRecomputeLock'

/** Snapshot rows older than this (relative to read `asOf`) fall back to live. */
const SNAPSHOT_MAX_AGE_MS = 36 * 60 * 60 * 1000

/**
 * Bump when metric definitions change without a primitives-shape change.
 * Rows written at an older version are a miss for up to {@link SNAPSHOT_MAX_AGE_MS}.
 * Version 2: nightly line items now carry type_code / subtype_code. Version 1
 * slices counted HAID and FEE as zero. Run migration 1745645100102 before
 * precompute on this version, or the zero slice is stored at version 2.
 */
export const PLANNER_SNAPSHOT_COMPUTATION_VERSION = 4

function snapshotVersionsMatch(row: {
  computationVersion: number
  definitionVersion: number | null
}): boolean {
  return (
    row.computationVersion === PLANNER_SNAPSHOT_COMPUTATION_VERSION &&
    row.definitionVersion === DEFINITION_VERSION
  )
}

/**
 * Additive counters introduced after the first snapshot schema. A fresh row that
 * lacks any of these is a schema miss (fall back to live) rather than a silent
 * zero — coalescing would report wrong numbers for up to {@link SNAPSHOT_MAX_AGE_MS}.
 */
const REQUIRED_PRIMITIVE_COUNTER_KEYS = [
  'testApptScheduledCount',
  'testApptKeptCount',
  'testApptNoShowCount',
  'testApptCanceledCount',
  'opportunisticOppCount',
  'opportunisticOppClosedCount',
  'atpWeightedCents',
  'atpShareSum',
  'atpPrivateWeightedCents',
  'atpPrivateShareSum',
  'closeReversalNewCount',
  'closeReversalOpportunisticCount',
  'closeReversalRepurchaseCount',
  'closeReversalBookedTpaCount',
  'closeReversalBookedTpaBilledPrivateCount',
  'closeReversalBookedPrivateBilledTpaCount',
  'adjustmentNullLinkCount',
  ...PLANNER_ADJUSTMENT_BUCKET_SCALAR_KEYS,
] as const satisfies readonly (keyof PlannerPrimitives)[]

export type SnapshotMissReason =
  | 'missing'
  | 'stale'
  | 'monthKeysMismatch'
  | 'schemaMismatch'
  | 'versionMismatch'
  | 'mappingRevisionMismatch'

function primitivesSchemaMatches(primitives: PlannerPrimitives): boolean {
  for (const key of REQUIRED_PRIMITIVE_COUNTER_KEYS) {
    if (typeof primitives[key] !== 'number' || !Number.isFinite(primitives[key])) {
      return false
    }
  }
  // Monthly used-minutes series was added after the first snapshot schema.
  if (
    !Array.isArray(primitives.usedMinutesSeries) ||
    primitives.usedMinutesSeries.length !== primitives.monthKeys.length
  ) {
    return false
  }
  for (const key of REVENUE_ADJUSTMENT_BUCKET_SERIES_KEYS) {
    const series = primitives[key]
    if (!Array.isArray(series) || series.length !== primitives.monthKeys.length) return false
  }
  return true
}

export type SnapshotActualsHit = {
  ok: true
  actuals: VcpPlannerActualsResponse
}

export type SnapshotActualsMiss = {
  ok: false
  missReason: SnapshotMissReason
}

export type SnapshotActualsResult = SnapshotActualsHit | SnapshotActualsMiss

/**
 * Compute and upsert planner primitive slices for one org for every horizon.
 * Writes one practice slice (location -1) plus one slice per location, then
 * deletes location rows that are no longer in the gather set (orphans).
 * Read-only w.r.t. hours/cohorts, so run it after the nightly fills complete.
 * Idempotent.
 *
 * Returns the number of slice rows written (upserts only; deletes not counted).
 */
export async function writeOrgPlannerMetricSnapshot(
  dataSource: DataSource,
  orgId: number,
  computedAt = new Date(),
  throwIfLostLease?: () => void,
  fence?: { holder: string },
  options?: { mappingRevision?: number | null },
): Promise<number> {
  const repo = dataSource.getRepository(RptOrgPlannerMetricSnapshot)
  const persist = async (
    work: (store: Repository<RptOrgPlannerMetricSnapshot>) => Promise<unknown>,
  ): Promise<void> => {
    if (fence == null) {
      await work(repo)
      return
    }
    await dataSource.transaction(async (manager) => {
      await assertCohortFence((sql, params) => manager.query(sql, params), orgId, fence.holder)
      await work(manager.getRepository(RptOrgPlannerMetricSnapshot))
    })
  }
  let written = 0

  for (const horizon of VCP_ACTUALS_HORIZONS) {
    throwIfLostLease?.()
    const window = trailingMonthWindow(horizon, computedAt)
    const { practice, byLocation } = await gatherPlannerPrimitives(dataSource, {
      orgIds: [orgId],
      window,
    })

    const slices: Array<{ locationId: number; primitives: PlannerPrimitives }> = [
      { locationId: PRACTICE_SLICE_LOCATION_ID, primitives: practice },
      ...[...byLocation.entries()].map(([locationId, primitives]) => ({ locationId, primitives })),
    ]

    for (const slice of slices) {
      const existing = await repo.findOne({
        where: { orgId, locationId: slice.locationId, horizon },
      })
      throwIfLostLease?.()
      if (existing != null) {
        existing.primitives = slice.primitives
        existing.computedAt = computedAt
        existing.computationVersion = PLANNER_SNAPSHOT_COMPUTATION_VERSION
        existing.definitionVersion = DEFINITION_VERSION
        if (options?.mappingRevision !== undefined) {
          existing.concessionMappingRevision = options.mappingRevision
        }
        await persist((store) => store.save(existing))
      } else {
        await persist((store) =>
          store.save(
            store.create({
              orgId,
              locationId: slice.locationId,
              horizon,
              primitives: slice.primitives,
              computedAt,
              computationVersion: PLANNER_SNAPSHOT_COMPUTATION_VERSION,
              definitionVersion: DEFINITION_VERSION,
              ...(options?.mappingRevision === undefined
                ? {}
                : { concessionMappingRevision: options.mappingRevision }),
            }),
          ),
        )
      }
      written++
    }

    const keepIds = [PRACTICE_SLICE_LOCATION_ID, ...byLocation.keys()]
    throwIfLostLease?.()
    await persist((store) =>
      store.delete({
        orgId,
        horizon,
        locationId: Not(In(keepIds)),
      }),
    )
  }

  return written
}

export type SnapshotActualsOptions = {
  /**
   * Location slices to merge. Omit for practice-slice path (-1).
   * A single id loads one slice; multiple ids require every member slice
   * fresh and month-key aligned, then fold with mergePrimitives.
   */
  locationIds?: number[]
  asOf?: Date
}

function storedMappingRevision(row: RptOrgPlannerMetricSnapshot): number {
  return row.concessionMappingRevision ?? 0
}

function classifyMiss(
  rows: readonly RptOrgPlannerMetricSnapshot[],
  orgIds: readonly number[],
  asOf: Date,
  expectedMonthKeys: readonly string[],
  mappingRevisionByOrg: ReadonlyMap<number, number> = new Map(),
): SnapshotMissReason {
  if (rows.length === 0) {
    return 'missing'
  }

  const isFresh = (row: RptOrgPlannerMetricSnapshot): boolean =>
    asOf.getTime() - row.computedAt.getTime() <= SNAPSHOT_MAX_AGE_MS
  const monthKeysMatch = (primitives: PlannerPrimitives): boolean =>
    primitives.monthKeys.length === expectedMonthKeys.length &&
    primitives.monthKeys.every((key, i) => key === expectedMonthKeys[i])

  // Prefer the most specific reason among rows we have for the requested orgs.
  let sawStale = false
  let sawMonthKeysMismatch = false
  let sawSchemaMismatch = false
  let sawVersionMismatch = false
  let sawMappingRevisionMismatch = false
  const byOrg = new Map<number, RptOrgPlannerMetricSnapshot>()
  for (const row of rows) {
    byOrg.set(row.orgId, row)
  }
  for (const orgId of orgIds) {
    const row = byOrg.get(orgId)
    if (row == null) {
      return 'missing'
    }
    if (!snapshotVersionsMatch(row)) {
      sawVersionMismatch = true
      continue
    }
    if (storedMappingRevision(row) !== (mappingRevisionByOrg.get(row.orgId) ?? 0)) {
      sawMappingRevisionMismatch = true
      continue
    }
    if (!isFresh(row)) {
      sawStale = true
      continue
    }
    if (!monthKeysMatch(row.primitives)) {
      sawMonthKeysMismatch = true
      continue
    }
    if (!primitivesSchemaMatches(row.primitives)) {
      sawSchemaMismatch = true
    }
  }
  if (sawVersionMismatch) return 'versionMismatch'
  if (sawMappingRevisionMismatch) return 'mappingRevisionMismatch'
  if (sawStale) return 'stale'
  if (sawMonthKeysMismatch) return 'monthKeysMismatch'
  if (sawSchemaMismatch) return 'schemaMismatch'
  return 'missing'
}

/**
 * Build a planner actuals response from snapshot primitives. Returns a miss
 * (so the caller falls back to the live path) when coverage is incomplete or
 * stale:
 *   - practice scope requires a fresh practice slice for every rollup org, and
 *   - location-set scope requires a fresh slice for every requested location id
 *     (merged with mergePrimitives).
 */
export async function getActualsFromSnapshot(
  dataSource: DataSource,
  orgIds: readonly number[],
  horizon: VcpActualsHorizon,
  practiceOrgSlugs: string[],
  opts: SnapshotActualsOptions = {},
): Promise<SnapshotActualsResult> {
  if (orgIds.length === 0) {
    return { ok: false, missReason: 'missing' }
  }
  const asOf = opts.asOf ?? new Date()
  const window = trailingMonthWindow(horizon, asOf)
  const expectedMonthKeys = monthKeysForWindow(window)
  const repo = dataSource.getRepository(RptOrgPlannerMetricSnapshot)

  const isFresh = (row: RptOrgPlannerMetricSnapshot): boolean =>
    asOf.getTime() - row.computedAt.getTime() <= SNAPSHOT_MAX_AGE_MS

  const monthKeysMatch = (primitives: PlannerPrimitives): boolean =>
    primitives.monthKeys.length === expectedMonthKeys.length &&
    primitives.monthKeys.every((key, i) => key === expectedMonthKeys[i])

  const locationScoped = opts.locationIds != null
  const targetLocationIds = locationScoped ? opts.locationIds! : [PRACTICE_SLICE_LOCATION_ID]

  if (locationScoped && targetLocationIds.length === 0) {
    return { ok: false, missReason: 'missing' }
  }

  const mappingRevisionByOrg = await currentMappingRevisions(dataSource, orgIds)
  const mappingRevisionMatches = (row: RptOrgPlannerMetricSnapshot): boolean =>
    storedMappingRevision(row) === (mappingRevisionByOrg.get(row.orgId) ?? 0)

  const rows = await repo.find({
    where: {
      orgId: In([...orgIds]),
      locationId: In([...targetLocationIds]),
      horizon,
    },
  })

  // Location-set scope: require a fresh, aligned slice for EVERY requested id.
  if (locationScoped) {
    const usableByLocation = new Map<number, RptOrgPlannerMetricSnapshot>()
    for (const row of rows) {
      if (
        !snapshotVersionsMatch(row) ||
        !mappingRevisionMatches(row) ||
        !isFresh(row) ||
        !monthKeysMatch(row.primitives) ||
        !primitivesSchemaMatches(row.primitives)
      ) {
        continue
      }
      // Prefer the freshest row when multiple orgs somehow share a location id.
      const prev = usableByLocation.get(row.locationId)
      if (prev == null || row.computedAt > prev.computedAt) {
        usableByLocation.set(row.locationId, row)
      }
    }
    if (usableByLocation.size !== targetLocationIds.length) {
      const orgIdsPresent = [...new Set(rows.map((r) => r.orgId))]
      return {
        ok: false,
        missReason: classifyMiss(
          rows,
          orgIdsPresent.length > 0 ? orgIdsPresent : orgIds,
          asOf,
          expectedMonthKeys,
          mappingRevisionByOrg,
        ),
      }
    }

    let merged = usableByLocation.get(targetLocationIds[0]!)!.primitives
    let freshest = usableByLocation.get(targetLocationIds[0]!)!.computedAt
    for (let i = 1; i < targetLocationIds.length; i++) {
      const row = usableByLocation.get(targetLocationIds[i]!)!
      merged = mergePrimitives(merged, row.primitives)
      if (row.computedAt > freshest) freshest = row.computedAt
    }

    return {
      ok: true,
      actuals: assemblePlannerActuals(merged, {
        horizon,
        computedAt: freshest.toISOString(),
        window,
        practiceOrgCount: orgIds.length,
        practiceOrgSlugs,
      }),
    }
  }

  // Practice scope: require a fresh, aligned practice slice for EVERY rollup org.
  const byOrg = new Map<number, RptOrgPlannerMetricSnapshot>()
  for (const row of rows) {
    if (
      !snapshotVersionsMatch(row) ||
      !mappingRevisionMatches(row) ||
      !isFresh(row) ||
      !monthKeysMatch(row.primitives) ||
      !primitivesSchemaMatches(row.primitives)
    ) {
      continue
    }
    byOrg.set(row.orgId, row)
  }
  if (byOrg.size !== orgIds.length) {
    return {
      ok: false,
      missReason: classifyMiss(rows, orgIds, asOf, expectedMonthKeys, mappingRevisionByOrg),
    }
  }

  let merged = byOrg.get(orgIds[0]!)!.primitives
  let freshest = byOrg.get(orgIds[0]!)!.computedAt
  for (let i = 1; i < orgIds.length; i++) {
    const row = byOrg.get(orgIds[i]!)!
    merged = mergePrimitives(merged, row.primitives)
    if (row.computedAt > freshest) freshest = row.computedAt
  }

  return {
    ok: true,
    actuals: assemblePlannerActuals(merged, {
      horizon,
      computedAt: freshest.toISOString(),
      window,
      practiceOrgCount: orgIds.length,
      practiceOrgSlugs,
    }),
  }
}

export type LocationSliceKey = `${number}:${number}`

export function locationSliceKey(orgId: number, locationId: number): LocationSliceKey {
  return `${orgId}:${locationId}`
}

export type LocationSlicesSnapshotHit = {
  ok: true
  slices: Map<LocationSliceKey, PlannerPrimitives>
}

export type LocationSlicesSnapshotResult = LocationSlicesSnapshotHit | SnapshotActualsMiss

export type LocationSlicesSnapshotOptions = {
  /** Location slices that must be present and fresh. */
  neededKeys: readonly LocationSliceKey[]
  /** Unattributed (`location_id = 0`) slices — absent is OK; present must be fresh. */
  optionalKeys?: readonly LocationSliceKey[]
}

/**
 * Read per-location snapshot slices (`location_id >= 0`) for the rollup orgs.
 * Required keys are all-or-nothing; optional keys may be absent (empty bucket).
 */
export async function getLocationPrimitiveSlicesFromSnapshot(
  dataSource: DataSource,
  orgIds: readonly number[],
  horizon: VcpActualsHorizon,
  opts: LocationSlicesSnapshotOptions,
  asOf: Date = new Date(),
): Promise<LocationSlicesSnapshotResult> {
  const neededKeys = opts.neededKeys
  const optionalKeys = opts.optionalKeys ?? []
  if (orgIds.length === 0 || (neededKeys.length === 0 && optionalKeys.length === 0)) {
    return { ok: false, missReason: 'missing' }
  }

  const window = trailingMonthWindow(horizon, asOf)
  const expectedMonthKeys = monthKeysForWindow(window)
  const repo = dataSource.getRepository(RptOrgPlannerMetricSnapshot)

  const rows = await repo.find({
    where: {
      orgId: In([...orgIds]),
      horizon,
    },
  })

  const mappingRevisionByOrg = await currentMappingRevisions(dataSource, orgIds)
  const locationRows = rows.filter((row) => row.locationId >= 0)
  const isFresh = (row: RptOrgPlannerMetricSnapshot): boolean =>
    asOf.getTime() - row.computedAt.getTime() <= SNAPSHOT_MAX_AGE_MS
  const monthKeysMatch = (primitives: PlannerPrimitives): boolean =>
    primitives.monthKeys.length === expectedMonthKeys.length &&
    primitives.monthKeys.every((key, i) => key === expectedMonthKeys[i])

  const slices = new Map<LocationSliceKey, PlannerPrimitives>()
  const requiredSet = new Set(neededKeys)
  const optionalSet = new Set(optionalKeys)

  const validateRow = (row: RptOrgPlannerMetricSnapshot): boolean =>
    snapshotVersionsMatch(row) &&
    storedMappingRevision(row) === (mappingRevisionByOrg.get(row.orgId) ?? 0) &&
    isFresh(row) &&
    monthKeysMatch(row.primitives) &&
    primitivesSchemaMatches(row.primitives)

  for (const row of locationRows) {
    const key = locationSliceKey(row.orgId, row.locationId)
    if (!requiredSet.has(key) && !optionalSet.has(key)) continue
    if (!validateRow(row)) {
      return {
        ok: false,
        missReason: classifyMiss(
          locationRows,
          orgIds,
          asOf,
          expectedMonthKeys,
          mappingRevisionByOrg,
        ),
      }
    }
    slices.set(key, row.primitives)
  }

  for (const key of neededKeys) {
    if (!slices.has(key)) {
      return {
        ok: false,
        missReason: classifyMiss(
          locationRows,
          orgIds,
          asOf,
          expectedMonthKeys,
          mappingRevisionByOrg,
        ),
      }
    }
  }

  return { ok: true, slices }
}

async function currentMappingRevisions(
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
  )) as Array<{ orgId: number | string; currentRevision: number | string }>
  for (const row of rows) {
    const orgId = Number(row.orgId)
    const revision = Number(row.currentRevision)
    if (Number.isInteger(orgId) && Number.isFinite(revision)) out.set(orgId, revision)
  }
  return out
}
