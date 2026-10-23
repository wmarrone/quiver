import { DEVICE_TYPE_CODES } from '@quiver/definitions'

/**
 * Production Delivered predicates. `queryDeliveredTotals` binds these strings
 * into the month-to-date SUM. There is no second JS classifier on the request path.
 *
 * Device → delivered_at; completed visit service → scheduled_at; unverified → issued_at.
 * Do not add ended_at or visit_anchor_at.
 */
export const DELIVERED_SQL = {
  device: `(line.typeCode IN (:...deviceCodes) AND line.deliveredAt IS NOT NULL)`,
  service: `(
      (line.typeCode IS NULL OR line.typeCode NOT IN (:...deviceCodes))
      AND invoice.visitId IS NOT NULL
      AND visit.status = 'completed'
      AND visit.scheduledAt IS NOT NULL
    )`,
  unverified: `(
      (line.typeCode IS NULL OR line.typeCode NOT IN (:...deviceCodes))
      AND invoice.visitId IS NULL
      AND invoice.issuedAt IS NOT NULL
    )`,
} as const

export const FINANCIAL_DELIVERED_SQL_FORBIDDEN = [
  'ended_at',
  'endedAt',
  'visit_anchor',
  'visitAnchor',
] as const

export function assertDeliveredSqlOmitsCloseOutColumns(sql: string): void {
  const lower = sql.toLowerCase()
  for (const needle of FINANCIAL_DELIVERED_SQL_FORBIDDEN) {
    if (lower.includes(needle.toLowerCase())) {
      throw new Error(`Delivered SQL must not reference ${needle}`)
    }
  }
}

export function financialDeliveredCandidateSql(args: {
  deviceWindow: { sql: string }
  serviceWindow: { sql: string }
  unverifiedWindow: { sql: string }
}): string {
  const sql = `(
    (${DELIVERED_SQL.device} AND ${args.deviceWindow.sql})
    OR (${DELIVERED_SQL.service} AND ${args.serviceWindow.sql})
    OR (${DELIVERED_SQL.unverified} AND ${args.unverifiedWindow.sql})
  )`
  assertDeliveredSqlOmitsCloseOutColumns(sql)
  return sql
}

/**
 * Instant that places a delivered line on the calendar.
 * Used in SELECT / GROUP BY as raw SQL, so identifiers must be real column
 * names — TypeORM does not rewrite property paths inside a CASE in the field list.
 */
export function financialDeliveredInstantSql(): string {
  const sql = `CASE
    WHEN (line.type_code IN (:...deviceCodes) AND line.delivered_at IS NOT NULL)
      THEN line.delivered_at
    WHEN (
      (line.type_code IS NULL OR line.type_code NOT IN (:...deviceCodes))
      AND invoice.visit_id IS NOT NULL
      AND visit.status = 'completed'
      AND visit.scheduled_at IS NOT NULL
    ) THEN visit.scheduled_at
    WHEN (
      (line.type_code IS NULL OR line.type_code NOT IN (:...deviceCodes))
      AND invoice.visit_id IS NULL
      AND invoice.issued_at IS NOT NULL
    ) THEN invoice.issued_at
    ELSE NULL
  END`
  assertDeliveredSqlOmitsCloseOutColumns(sql)
  return sql
}

export function financialDeliveredUnverifiedCaseSql(unverifiedWindow: { sql: string }): string {
  const sql = `CASE
    WHEN ${DELIVERED_SQL.unverified} AND ${unverifiedWindow.sql}
    THEN CAST(line.totalAmountCents AS SIGNED)
    ELSE 0
  END`
  assertDeliveredSqlOmitsCloseOutColumns(sql)
  return sql
}

/**
 * UTC calendar date vs location-TZ day for the mixed delivered fold.
 * Device and unverified are UTC calendar dates; completed-visit services are instants.
 */
export function financialDeliveredDayModeSql(): string {
  const sql = `CASE
    WHEN (line.type_code IN (:...deviceCodes) AND line.delivered_at IS NOT NULL)
      THEN 'civil'
    WHEN (
      (line.type_code IS NULL OR line.type_code NOT IN (:...deviceCodes))
      AND invoice.visit_id IS NOT NULL
      AND visit.status = 'completed'
      AND visit.scheduled_at IS NOT NULL
    ) THEN 'instant'
    ELSE 'civil'
  END`
  assertDeliveredSqlOmitsCloseOutColumns(sql)
  return sql
}

/** Same list the delivered query binds as `:deviceCodes`. */
export const FINANCIAL_DELIVERED_DEVICE_CODES = [...DEVICE_TYPE_CODES]
