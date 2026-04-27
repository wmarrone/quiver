type KeyPresentMode = 'ifKeyInSource' | 'ifValueChanged'

/**
 * Applies a subset of fields from `source` to `target` and returns the keys that were
 * written to `changed`. Used to build audit `changed[]` for PATCH bodies.
 */
export function applyPatchFields<T extends object, K extends keyof T & string>(
  target: T,
  source: Partial<Record<K, T[K] | undefined>>,
  fields: readonly K[],
  mode: KeyPresentMode,
  changed: string[],
): void {
  for (const k of fields) {
    if (mode === 'ifKeyInSource') {
      if (k in (source as object)) {
        ;(target as Record<string, unknown>)[k] = source[k] as unknown
        changed.push(k)
      }
    } else {
      if (source[k] !== undefined && source[k] !== (target as Record<string, unknown>)[k]) {
        ;(target as Record<string, unknown>)[k] = source[k] as T[K]
        changed.push(k)
      }
    }
  }
}
