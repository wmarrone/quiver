const SENSITIVE: readonly RegExp[] = [
  /[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/,
  /Bearer\s+\S+/i,
  /(?:sk_|eyJ)\S*/,
  /https?:\/\/\S*\?\S*/i,
  /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/,
  /\d{6,}/,
]

export function firstErrorLine(value: string): string {
  const breakAt = value.search(/\r?\n/)
  if (breakAt === -1) return value
  return value.slice(0, breakAt)
}

export function lineStillSensitive(line: string): boolean {
  return SENSITIVE.some((rule) => rule.test(line))
}

export function applyErrorRedactions(line: string): string {
  let next = line
  for (const rule of SENSITIVE) {
    const flags = rule.flags.includes('i') ? 'gi' : 'g'
    next = next.replace(new RegExp(rule.source, flags), '[redacted]')
  }
  return next
}

export function finishRedactedLine(line: string): string | null {
  if (line.length === 0 || lineStillSensitive(line)) return null
  if (line.length > 200) return line.slice(0, 200)
  return line
}

export function redactErrorLine(value: string | null): string | null {
  if (value == null) return null
  const first = firstErrorLine(value)
  if (first.trim() === '') return null
  return finishRedactedLine(applyErrorRedactions(first))
}
