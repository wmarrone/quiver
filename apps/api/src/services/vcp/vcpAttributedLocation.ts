/**
 * Sentinel location_id for CDR rows with a null location.
 * Keeps sum(locations incl. unattributed) == practice total.
 */
export const UNATTRIBUTED_LOCATION_ID = 0

/** Map a nullable CDR location_id to the attribution key (null → unattributed). */
export function attributedLocationId(raw: number | null | undefined): number {
  if (raw == null || !Number.isFinite(Number(raw))) {
    return UNATTRIBUTED_LOCATION_ID
  }
  const n = Number(raw)
  return n === 0 ? UNATTRIBUTED_LOCATION_ID : n
}

/** SQL expression: COALESCE(nullable_location_expr, 0) for grouping/select. */
export function attributedLocationSql(expression: string): string {
  return `COALESCE(${expression}, ${UNATTRIBUTED_LOCATION_ID})`
}
