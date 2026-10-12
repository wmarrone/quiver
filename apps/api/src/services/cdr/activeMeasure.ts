/** A measure is an input to REM, Bullseye, and ASI only while it is active. */
export function activeMeasureSql(alias = 'measure'): string {
  return `${alias}.deactivatedAt IS NULL`
}
