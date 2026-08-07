import type { ColumnMapping, ImportFieldConfig } from '@/components/import/types'

function normalizeHeader(h: string): string {
  return h
    .trim()
    .toLowerCase()
    .replace(/[_\-./]+/g, ' ')
    .replace(/\s+/g, ' ')
}

/**
 * Match paste headers to field aliases (case-insensitive).
 * First unused field that matches key or any alias wins.
 */
export function autoMapColumns(headers: string[], fields: ImportFieldConfig[]): ColumnMapping {
  const used = new Set<string>()
  return headers.map((header) => {
    const norm = normalizeHeader(header)
    if (norm.length === 0) return null

    for (const field of fields) {
      if (used.has(field.key)) continue
      const candidates = [field.key, field.label, ...field.aliases].map(normalizeHeader)
      if (candidates.includes(norm)) {
        used.add(field.key)
        return field.key
      }
    }
    return null
  })
}

/** Apply column mapping to produce field-keyed rows. */
export function applyColumnMapping(
  headers: string[],
  rows: Record<string, string>[],
  mapping: ColumnMapping,
): Record<string, string>[] {
  return rows.map((raw) => {
    const out: Record<string, string> = {}
    for (let i = 0; i < headers.length; i++) {
      const fieldKey = mapping[i]
      if (fieldKey == null) continue
      const header = headers[i]!
      const value = raw[header] ?? ''
      // Later columns for the same field overwrite earlier ones.
      out[fieldKey] = value
    }
    return out
  })
}
