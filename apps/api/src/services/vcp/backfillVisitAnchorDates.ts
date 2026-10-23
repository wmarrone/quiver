import type { DataSource } from 'typeorm'
import { CdrVisit } from '../../entities/CdrVisit'
import { Location } from '../../entities/Location'
import { visitAnchorDateForRow } from '../cdr/visitAnchorDate'

export type BackfillVisitAnchorDatesOptions = {
  orgIds?: readonly number[]
  /**
   * When set, only visits at these locations are updated. An empty list updates
   * nothing. Visits with a null location_id are not part of a location-scoped run.
   * Omit to keep the org-wide behavior.
   */
  locationIds?: readonly number[]
  /** Checked before each visit write. A lost background lease stops the next row. */
  throwIfLostLease?: () => void
  /**
   * When false, fill only NULL dates with the UTC calendar date of the stamp.
   * When true, rewrite active rows from stamp provenance: CSV owns the date
   * only when `csv_source_updated_at` equals `shared_fields_source_updated_at`.
   */
  force?: boolean
}

type VisitDateRow = {
  id: string
  locationId: number | null
  scheduledAt: Date | null
  startedAt: Date | null
  visitAnchorDate: Date | string | null
  csvSourceUpdatedAt: Date | null
  sharedFieldsSourceUpdatedAt: Date | null
}

const PAGE = 500

/**
 * Fill `cdr_visit.visit_anchor_date`. The default matches the migration fill
 * (UTC DATE of the stamp) and is correct for the file-feed majority. `force`
 * re-derives from the same provenance rule as ingest.
 */
export async function backfillVisitAnchorDates(
  dataSource: DataSource,
  opts: BackfillVisitAnchorDatesOptions = {},
): Promise<number> {
  if (opts.locationIds != null && opts.locationIds.length === 0) return 0
  opts.throwIfLostLease?.()
  if (opts.force === true) {
    return backfillForced(dataSource, opts.orgIds, opts.locationIds, opts.throwIfLostLease)
  }
  return backfillNulls(dataSource, opts.orgIds, opts.locationIds)
}

function locationClause(locationIds: readonly number[] | undefined): {
  sql: string
  binds: unknown[]
} {
  if (locationIds == null) return { sql: '', binds: [] }
  return { sql: 'AND location_id IN (?)', binds: [locationIds] }
}

async function backfillNulls(
  dataSource: DataSource,
  orgIds: readonly number[] | undefined,
  locationIds: readonly number[] | undefined,
): Promise<number> {
  const orgClause = orgIds != null && orgIds.length > 0 ? 'AND org_id IN (?)' : ''
  const loc = locationClause(locationIds)
  const binds: unknown[] = []
  if (orgClause.length > 0) binds.push(orgIds)
  binds.push(...loc.binds)
  const result: { affectedRows?: number } = await dataSource.query(
    `
    UPDATE cdr_visit
      SET visit_anchor_date = DATE(COALESCE(scheduled_at, started_at))
      WHERE deactivated_at IS NULL
        AND visit_anchor_date IS NULL
        AND COALESCE(scheduled_at, started_at) IS NOT NULL
        ${orgClause}
        ${loc.sql}
    `,
    binds,
  )
  return Number(result.affectedRows ?? 0) || 0
}

async function backfillForced(
  dataSource: DataSource,
  orgIds: readonly number[] | undefined,
  locationIds: readonly number[] | undefined,
  throwIfLostLease?: () => void,
): Promise<number> {
  const orgClause = orgIds != null && orgIds.length > 0 ? 'AND org_id IN (?)' : ''
  const loc = locationClause(locationIds)
  const baseBinds: unknown[] = []
  if (orgClause.length > 0) baseBinds.push(orgIds)
  baseBinds.push(...loc.binds)

  let updated = 0
  let lastId = '0'
  const tzByLocation = new Map<number, string | null>()

  for (;;) {
    throwIfLostLease?.()
    const rows = await dataSource.query<VisitDateRow[]>(
      `
      SELECT id, location_id AS locationId, scheduled_at AS scheduledAt,
        started_at AS startedAt, visit_anchor_date AS visitAnchorDate,
        csv_source_updated_at AS csvSourceUpdatedAt,
        shared_fields_source_updated_at AS sharedFieldsSourceUpdatedAt
      FROM cdr_visit
      WHERE id > ?
        AND deactivated_at IS NULL
        AND COALESCE(scheduled_at, started_at) IS NOT NULL
        ${orgClause}
        ${loc.sql}
      ORDER BY id ASC
      LIMIT ${PAGE}
      `,
      [lastId, ...baseBinds],
    )
    if (rows.length === 0) break
    lastId = String(rows[rows.length - 1]!.id)

    const missingLocationIds = [
      ...new Set(
        rows
          .map((row) => (row.locationId == null ? null : Number(row.locationId)))
          .filter((id): id is number => id != null && !tzByLocation.has(id)),
      ),
    ]
    if (missingLocationIds.length > 0) {
      const locations = await dataSource.getRepository(Location).find({
        where: missingLocationIds.map((id) => ({ id })),
        select: ['id', 'timeZone'],
      })
      const found = new Set(locations.map((loc) => loc.id))
      for (const loc of locations) tzByLocation.set(loc.id, loc.timeZone)
      for (const id of missingLocationIds) {
        if (!found.has(id)) tzByLocation.set(id, null)
      }
    }

    for (const row of rows) {
      const next = visitAnchorDateForRow(
        {
          scheduledAt: coerceDate(row.scheduledAt),
          startedAt: coerceDate(row.startedAt),
          csvSourceUpdatedAt: coerceDate(row.csvSourceUpdatedAt),
          sharedFieldsSourceUpdatedAt: coerceDate(row.sharedFieldsSourceUpdatedAt),
        },
        row.locationId == null ? null : tzByLocation.get(Number(row.locationId)),
      )
      if (next == null || next === civilDateText(row.visitAnchorDate)) continue
      throwIfLostLease?.()
      await dataSource
        .getRepository(CdrVisit)
        .update({ id: String(row.id) }, { visitAnchorDate: next })
      updated++
    }
  }

  return updated
}

function civilDateText(value: Date | string | null): string | null {
  if (value == null) return null
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  return value.slice(0, 10)
}

function coerceDate(value: Date | string | null): Date | null {
  if (value == null) return null
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}
