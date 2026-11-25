/**
 * Display string for a stored catalog code that is not in the current vocabulary.
 * The code is a non-sensitive type number, not a patient or account identifier.
 */
export function unknownCatalogTypeLabel(code: number): string {
  return `Unknown (code ${code})`
}

export function readCatalogCode<K extends string>(
  code: number | null,
  byCode: ReadonlyMap<number, { readonly key: K }>,
): { key: K | null; unknownLabel: string | null } {
  if (code == null) return { key: null, unknownLabel: null }
  const found = byCode.get(code)
  if (found == null) return { key: null, unknownLabel: unknownCatalogTypeLabel(code) }
  return { key: found.key, unknownLabel: null }
}

/** Audit value for a stored code: the catalog key, or the unknown label when the code is not in the catalog. */
export function catalogAuditValue<K extends string>(
  code: number | null,
  byCode: ReadonlyMap<number, { readonly key: K }>,
): string | null {
  if (code == null) return null
  const read = readCatalogCode(code, byCode)
  return read.key ?? read.unknownLabel
}
