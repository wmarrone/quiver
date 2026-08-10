import type { ParsedTsv } from '@/components/import/types'

/** Split a single TSV/CSV line, respecting double-quoted cells. */
function splitDelimitedLine(line: string, delimiter: '\t' | ','): string[] {
  const cells: string[] = []
  let cur = ''
  let inQuotes = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        cur += ch
      }
      continue
    }
    if (ch === '"') {
      inQuotes = true
      continue
    }
    if (ch === delimiter) {
      cells.push(cur)
      cur = ''
      continue
    }
    cur += ch
  }
  cells.push(cur)
  return cells
}

function detectDelimiter(headerLine: string): '\t' | ',' {
  const tabs = (headerLine.match(/\t/g) ?? []).length
  if (tabs > 0) return '\t'
  return ','
}

/**
 * Parse clipboard TSV (or simple CSV) into headers + row objects keyed by header.
 * Blank trailing lines are ignored. Duplicate headers get a numeric suffix.
 */
export function parseTsv(text: string): ParsedTsv {
  const normalized = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  const lines = normalized.split('\n').filter((l, idx, arr) => {
    if (l.trim().length > 0) return true
    // keep empty lines only when they are not trailing
    return idx < arr.length - 1 && arr.slice(idx + 1).some((x) => x.trim().length > 0)
  })

  if (lines.length === 0) {
    return { headers: [], rows: [] }
  }

  const delimiter = detectDelimiter(lines[0]!)
  const rawHeaders = splitDelimitedLine(lines[0]!, delimiter).map((h) => h.trim())
  const seen = new Map<string, number>()
  const headers = rawHeaders.map((h) => {
    const base = h.length > 0 ? h : 'column'
    const n = seen.get(base) ?? 0
    seen.set(base, n + 1)
    return n === 0 ? base : `${base}_${n + 1}`
  })

  const rows: Record<string, string>[] = []
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i]!
    if (line.trim().length === 0) continue
    const cells = splitDelimitedLine(line, delimiter)
    const row: Record<string, string> = {}
    for (let c = 0; c < headers.length; c++) {
      row[headers[c]!] = (cells[c] ?? '').trim()
    }
    rows.push(row)
  }

  return { headers, rows }
}

/** Build a downloadable TSV template from field configs (header row only). */
export function buildTemplateTsv(labels: string[]): string {
  return `${labels.join('\t')}\n`
}

export function downloadTextFile(filename: string, content: string, mime = 'text/tab-separated-values') {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}
