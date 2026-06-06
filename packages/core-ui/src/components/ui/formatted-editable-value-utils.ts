export function defaultFormatEditValue(value: number | null): string {
  return value === null ? '' : String(value)
}

export function defaultParseEditValue(raw: string): number | null {
  if (raw.trim() === '') return null
  const n = parseFloat(raw)
  return Number.isFinite(n) ? n : null
}
