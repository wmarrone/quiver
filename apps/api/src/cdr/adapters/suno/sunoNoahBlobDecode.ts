import Bzip2 from 'compressjs/lib/Bzip2'
import { NOAH_ES_CAPTURE_STRING_CAP_BYTES } from '../noahEs/noahEsLimits'

/** Strip optional UTF-8 BOM. */
function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
}

function countLeaves(value: unknown): number {
  if (value == null || typeof value !== 'object') return 1
  if (Array.isArray(value)) {
    return value.reduce((sum, item) => sum + countLeaves(item), 0)
  }
  return Object.values(value).reduce((sum, v) => sum + countLeaves(v), 0)
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Deep-merge Noah normalized roots: fill missing keys; when both sides have a key,
 * keep the subtree with more leaf nodes.
 */
export function mergeNoahNormalized(
  parts: Array<{ data: Record<string, unknown> }>,
): Record<string, unknown> | null {
  let merged: Record<string, unknown> | null = null
  for (const { data } of parts) {
    if (!isPlainObject(data) || Object.keys(data).length === 0) continue
    merged = merged == null ? { ...data } : mergeNoahRecord(merged, data)
  }
  return merged
}

export function mergeNoahRecord(
  a: Record<string, unknown>,
  b: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...a }
  for (const [key, bVal] of Object.entries(b)) {
    const aVal = out[key]
    if (aVal === undefined || aVal === null) {
      out[key] = bVal
      continue
    }
    if (isPlainObject(aVal) && isPlainObject(bVal)) {
      out[key] = mergeNoahRecord(aVal, bVal)
      continue
    }
    if (countLeaves(bVal) > countLeaves(aVal)) {
      out[key] = bVal
    }
  }
  return out
}

/**
 * After base64 decode, detect XCEED compression wrapper (`<compression …/>` + BZh payload).
 * Returns decompressed bytes as UTF-8 XML/text, or null if not a compression wrapper.
 */
export function decompressXceedWrappedBlob(base64: string): string | null {
  let raw: Buffer
  try {
    raw = Buffer.from(base64, 'base64')
  } catch {
    return null
  }
  if (raw.length < 16) return null

  const headerEnd = raw.indexOf('/>')
  if (headerEnd < 0) return null

  const header = raw.subarray(0, headerEnd + 2).toString('utf8')
  if (!header.includes('<compression') || !header.includes('compression_version')) {
    return null
  }

  const compressed = raw.subarray(headerEnd + 2)
  if (compressed.length < 4 || compressed.length > NOAH_ES_CAPTURE_STRING_CAP_BYTES) return null

  try {
    const chunks: number[] = []
    let written = 0
    const output = {
      writeByte(byte: number) {
        if (written >= NOAH_ES_CAPTURE_STRING_CAP_BYTES) {
          throw new Error('noah blob exceeds capture cap')
        }
        chunks.push(byte & 0xff)
        written++
      },
    }
    // compressjs inflates through writeByte. Throwing at the cap stops the
    // walk; the published type only lists the input buffer.
    const decompress = Bzip2.decompressFile as (
      input: number[],
      output?: { writeByte: (byte: number) => void },
    ) => void
    decompress(Array.from(compressed), output)
    return Buffer.from(chunks).toString('utf8')
  } catch {
    return null
  }
}

/**
 * Decode a Suno `privateBlob` base64 field: XCEED wrapper, plain XML, or XML + inner base64.
 */
export function decodePrivateBlobBase64(base64: string): string | null {
  const xceed = decompressXceedWrappedBlob(base64)
  if (xceed != null && xceed.length > 0) return stripBom(xceed)

  try {
    const plain = stripBom(Buffer.from(base64, 'base64').toString('utf8'))
    if (plain.includes('<') && plain.includes('>')) return plain
  } catch {
    return null
  }
  return null
}
