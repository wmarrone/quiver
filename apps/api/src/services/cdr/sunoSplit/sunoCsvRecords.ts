/**
 * Quote-aware CSV record reader that keeps the original record text so we can
 * copy rows without re-serializing.
 */

export type SunoCsvRecord = {
  /** Record text without the line terminator. */
  raw: string
  fields: string[]
}

export function parseSunoCsvRecord(raw: string): SunoCsvRecord {
  const fields: string[] = []
  let current = ''
  let inQuotes = false
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]!
    if (inQuotes) {
      if (ch === '"') {
        if (raw[i + 1] === '"') {
          current += '"'
          i += 1
        } else {
          inQuotes = false
        }
      } else {
        current += ch
      }
      continue
    }
    if (ch === '"') {
      inQuotes = true
      continue
    }
    if (ch === ',') {
      fields.push(current)
      current = ''
      continue
    }
    current += ch
  }
  fields.push(current)
  return { raw, fields }
}
