import type { ImportBatchResponse, ImportChangedField } from '@quiver/types'

/** Integer cents digit string → dollar display (`123456` → `1234.56`). */
export function centsToDollarDisplay(cents: string): string {
  const neg = cents.startsWith('-')
  const abs = neg ? cents.slice(1) : cents
  if (!/^\d+$/.test(abs)) return cents
  const padded = abs.padStart(3, '0')
  const whole = padded.slice(0, -2)
  const frac = padded.slice(-2)
  return `${neg ? '-' : ''}${whole}.${frac}`
}

function displayNormalized(field: string, normalized: string): string {
  if (field === 'purchaseCost' || field === 'currentValue') {
    return centsToDollarDisplay(normalized)
  }
  return normalized
}

/**
 * After dry-run, write normalized values into draft cells for fields that changed.
 * Badges continue to show `changedFields[].original`.
 */
export function mergeNormalizedIntoDraftRows(
  draftRows: Record<string, string>[],
  result: ImportBatchResponse,
): Record<string, string>[] {
  return draftRows.map((row, rowIndex) => {
    const rr = result.rows.find((r) => r.rowIndex === rowIndex)
    if (rr == null || rr.changedFields.length === 0) return row
    const next = { ...row }
    for (const ch of rr.changedFields as ImportChangedField[]) {
      next[ch.field] = displayNormalized(ch.field, ch.normalized)
    }
    // phoneExt may be promoted without a phone change badge pair — also apply from normalized
    const n = rr.normalized
    if (n != null && typeof n.phone === 'string' && n.phone.length > 0) {
      next.phone = n.phone
    }
    if (n != null && typeof n.phoneExt === 'string' && n.phoneExt.length > 0) {
      next.phoneExt = n.phoneExt
    }
    if (n != null && typeof n.country === 'string' && n.country.length > 0) {
      // Only surface defaulted US when it actually changed / was provided
      const countryChanged = rr.changedFields.some((c) => c.field === 'country')
      if (countryChanged) next.country = n.country
    }
    return next
  })
}
