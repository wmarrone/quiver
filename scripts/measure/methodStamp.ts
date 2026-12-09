import { createHash } from 'node:crypto'

export type MethodStampInput = {
  measureDirCommit: string
  driverCommit: string
  scopeRules: string
  node: string
  packageManager: string
  lockfile: string
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => sortValue(item))
  if (value != null && typeof value === 'object') {
    const source = value as Record<string, unknown>
    const sorted: Record<string, unknown> = {}
    for (const key of Object.keys(source).sort()) sorted[key] = sortValue(source[key])
    return sorted
  }
  return value
}

/** Recursively sorted keys, no whitespace. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortValue(value))
}

export function methodStamp(input: MethodStampInput): string {
  return createHash('sha256').update(canonicalJson(input)).digest('hex')
}

export function sha256Bytes(bytes: Buffer | string): string {
  return createHash('sha256').update(bytes).digest('hex')
}
