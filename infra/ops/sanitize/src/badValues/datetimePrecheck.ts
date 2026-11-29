/**
 * SQL predicate for a DATETIME or TIMESTAMP column. It selects every row that
 * `classifyDatetime` could call unreadable, and some rows it will not.
 *
 * MySQL stores an unreadable date only as a zero date or a date with a zero part
 * ("0000-00-00", "2020-00-10", "2020-10-00"). The driver turns any of these into an invalid
 * JavaScript Date. A date with a zero year but a real month and day is selected too, because
 * the driver's reading of it is not something this predicate should depend on. The caller
 * still classifies each selected row in code, so the TypeScript function remains the oracle and
 * this predicate only has to be a superset. The integration test proves the superset.
 */
export function unreadableDatetimeSql(columnSql: string): string {
  return (
    `${columnSql} IS NOT NULL AND ` +
    `(YEAR(${columnSql}) = 0 OR MONTH(${columnSql}) = 0 OR DAYOFMONTH(${columnSql}) = 0)`
  )
}
