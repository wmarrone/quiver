/** A finite number, or an array of finite numbers. Nothing else belongs in a numeric object. */
export function finiteNumberOrArray(value: unknown): boolean {
  if (typeof value === 'number') return Number.isFinite(value)
  if (!Array.isArray(value)) return false
  return value.every((item) => typeof item === 'number' && Number.isFinite(item))
}

/**
 * `value` is the object at `objectPath`. A child with its own map entry is left to that entry.
 * Every other child must be a finite number or an array of finite numbers. The message names
 * the path and never the stored value.
 */
/** A non-numeric child is dropped. The object itself still has to be an object. */
export function checkNumericObject(
  value: unknown,
  table: string,
  objectPath: string,
  childCovered: (key: string) => boolean,
  onDrop?: (key: string) => void,
): asserts value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`numeric object expected ${table}.${objectPath}`)
  }
  const record = value as Record<string, unknown>
  for (const [key, child] of Object.entries(record)) {
    if (childCovered(key)) continue
    if (finiteNumberOrArray(child)) continue
    delete record[key]
    onDrop?.(key)
  }
}

/** The value at `objectPath` inside a column document. The column itself returns `doc`. */
export function valueAtColumnPath(doc: unknown, column: string, objectPath: string): unknown {
  if (objectPath === column) return doc
  if (!objectPath.startsWith(`${column}.`)) return undefined
  let current = doc
  for (const part of objectPath.slice(column.length + 1).split('.')) {
    if (current === null || typeof current !== 'object' || Array.isArray(current)) return undefined
    if (!Object.prototype.hasOwnProperty.call(current, part)) return undefined
    current = (current as Record<string, unknown>)[part]
  }
  return current
}
