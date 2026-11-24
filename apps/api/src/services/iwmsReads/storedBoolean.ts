/**
 * MySQL `tinyint(1)` can arrive as `0` or `1` when a column is not declared `boolean`.
 * `null` stays `null`. `Boolean(null)` is `false` and would erase an unknown mortgage.
 */
export function storedBoolean(value: boolean | number | null | undefined): boolean | null {
  if (value == null) return null
  return value === true || value === 1
}
