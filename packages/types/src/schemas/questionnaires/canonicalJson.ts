/**
 * RFC 8785 JSON Canonicalization Scheme, plus NFC on every string.
 * Object keys sort by UTF-16 code unit. Arrays keep their order.
 * Non-finite numbers throw. -0 serializes as 0. Absent keys are omitted.
 * Explicit null stays null. Numbers use Number.prototype.toString.
 */

export class CanonicalJsonError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CanonicalJsonError'
  }
}

function compareUtf16(left: string, right: string): number {
  const length = Math.min(left.length, right.length)
  for (let i = 0; i < length; i += 1) {
    const diff = left.charCodeAt(i) - right.charCodeAt(i)
    if (diff !== 0) return diff
  }
  return left.length - right.length
}

function serializeNumber(value: number): string {
  if (!Number.isFinite(value)) {
    throw new CanonicalJsonError('non-finite number')
  }
  if (Object.is(value, -0)) return '0'
  return value.toString()
}

function hex4(code: number): string {
  return code.toString(16).padStart(4, '0')
}

function rejectLoneSurrogates(value: string): void {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    const high = code >= 0xd800 && code <= 0xdbff
    const low = code >= 0xdc00 && code <= 0xdfff
    if (low) throw new CanonicalJsonError('lone surrogate')
    if (!high) continue
    const next = value.charCodeAt(index + 1)
    if (!(next >= 0xdc00 && next <= 0xdfff)) throw new CanonicalJsonError('lone surrogate')
    index += 1
  }
}

/** JSON string escaping. Solidus stays unescaped, matching RFC 8785. */
export function canonicalJsonString(value: string): string {
  rejectLoneSurrogates(value)
  const text = value.normalize('NFC')
  let out = '"'
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0
    if (char === '"') out += '\\"'
    else if (char === '\\') out += '\\\\'
    else if (char === '\b') out += '\\b'
    else if (char === '\f') out += '\\f'
    else if (char === '\n') out += '\\n'
    else if (char === '\r') out += '\\r'
    else if (char === '\t') out += '\\t'
    else if (code < 0x20) out += `\\u${hex4(code)}`
    else out += char
  }
  return `${out}"`
}

function serialize(value: unknown): string {
  if (value === undefined) {
    throw new CanonicalJsonError('undefined is not canonical JSON')
  }
  if (value === null) return 'null'
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  if (typeof value === 'number') return serializeNumber(value)
  if (typeof value === 'string') return canonicalJsonString(value)
  if (Array.isArray(value)) {
    return `[${value.map((entry) => serialize(entry)).join(',')}]`
  }
  if (typeof value === 'object') {
    if (Object.getPrototypeOf(value) !== Object.prototype) {
      throw new CanonicalJsonError('value cannot be canonicalized')
    }
    const record = value as Record<string, unknown>
    const keys = Object.keys(record).filter((key) => record[key] !== undefined)
    const seen = new Set<string>()
    for (const key of keys) {
      const normalized = key.normalize('NFC')
      if (seen.has(normalized)) throw new CanonicalJsonError('duplicate key')
      seen.add(normalized)
    }
    keys.sort((left, right) => compareUtf16(left.normalize('NFC'), right.normalize('NFC')))
    return `{${keys.map((key) => `${canonicalJsonString(key)}:${serialize(record[key])}`).join(',')}}`
  }
  throw new CanonicalJsonError('value cannot be canonicalized')
}

export function canonicalizeJson(value: unknown): string {
  return serialize(value)
}
