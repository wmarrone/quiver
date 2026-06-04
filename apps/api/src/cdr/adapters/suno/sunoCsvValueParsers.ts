/** Parses Suno line-items report currency cells to integer cents. */
export function parseSunoCsvMoneyToCents(raw: string): number | null {
  const trimmed = raw.trim()
  if (trimmed.length === 0) return null
  let normalized = trimmed.replace(/,/g, '')
  const negative = normalized.startsWith('-')
  if (negative) normalized = normalized.slice(1)
  normalized = normalized.replace(/^\$/, '')
  const value = Number.parseFloat(normalized)
  if (!Number.isFinite(value)) return null
  const cents = Math.round(value * 100)
  return negative ? -cents : cents
}

/** Parses `MM/DD/YYYY` to UTC midnight ISO date (`YYYY-MM-DD`). */
export function parseSunoCsvDateToIso(raw: string): string | null {
  const trimmed = raw.trim()
  if (trimmed.length === 0) return null
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed)
  if (isoMatch != null) {
    const year = Number.parseInt(isoMatch[1]!, 10)
    const month = Number.parseInt(isoMatch[2]!, 10)
    const day = Number.parseInt(isoMatch[3]!, 10)
    if (month < 1 || month > 12 || day < 1 || day > 31) return null
    const iso = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
    const d = new Date(`${iso}T00:00:00.000Z`)
    if (Number.isNaN(d.getTime())) return null
    return iso
  }
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(trimmed)
  if (match == null) return null
  const month = Number.parseInt(match[1]!, 10)
  const day = Number.parseInt(match[2]!, 10)
  const year = Number.parseInt(match[3]!, 10)
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  const iso = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  const d = new Date(`${iso}T00:00:00.000Z`)
  if (Number.isNaN(d.getTime())) return null
  return iso
}

/** Parses `MM/DD/YYYY` to a Date at UTC midnight. */
export function parseSunoCsvDateToUtcDate(raw: string): Date | null {
  const iso = parseSunoCsvDateToIso(raw)
  if (iso == null) return null
  return new Date(`${iso}T00:00:00.000Z`)
}

export function parseSunoCsvBoolean(raw: string): boolean | null {
  const trimmed = raw.trim().toLowerCase()
  if (trimmed === 'true') return true
  if (trimmed === 'false') return false
  return null
}
