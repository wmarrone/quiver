const PART = /^([A-Za-z0-9_]*)((?:\[\d+\])*)$/
const SEGMENT = /^[A-Za-z0-9_]+$/

export function pathSegmentOk(segment: string): boolean {
  return SEGMENT.test(segment)
}

export function splitPathSegments(path: string): string[] {
  const segments: string[] = []
  for (const part of path.split('.')) {
    const match = PART.exec(part)
    if (!match) {
      segments.push(part)
      continue
    }
    pushMatchedPart(match[1] || '', match[2] || '', part, segments)
  }
  return segments
}

function pushMatchedPart(key: string, brackets: string, part: string, segments: string[]): void {
  if (key.length > 0) segments.push(key)
  else if (brackets.length === 0) segments.push(part)
  const indexes = brackets.match(/\d+/g)
  if (indexes) {
    for (const index of indexes) segments.push(index)
  }
}

export function guardPathValue(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const segments = splitPathSegments(value)
  if (segments.some((segment) => !pathSegmentOk(segment))) return null
  return value
}

export function guardPlainPathSegments(value: unknown): unknown {
  if (value == null) return null
  if (Array.isArray(value)) return value.map((item) => guardPathValue(item))
  if (typeof value === 'string') return guardPathValue(value)
  return null
}
