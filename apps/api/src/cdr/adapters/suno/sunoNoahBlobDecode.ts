import Bzip2 from 'compressjs/lib/Bzip2'
import type { NoahParseRejection } from '@quiver/types'
import {
  NOAH_ES_BASE64_CAP_CHARS,
  NOAH_ES_INFLATE_OUTPUT_CAP_BYTES,
  NOAH_ES_INFLATE_RATIO_CAP,
} from '../noahEs/noahEsLimits'
import { loggedParseRejection, type LoggedNoahParseRejection } from '../noahEs/noahParseRejection'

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

export type Bzip2Inflate = (compressed: Uint8Array, writeByte: (byte: number) => void) => void

function defaultInflate(compressed: Uint8Array, writeByte: (byte: number) => void): void {
  const decompress = Bzip2.decompressFile as unknown as (
    input: Uint8Array,
    output?: { writeByte: (byte: number) => void },
  ) => void
  decompress(compressed, { writeByte })
}

export type XceedDecodeResult =
  | { status: 'not_wrapped' }
  | { status: 'decoded'; xml: string }
  | LoggedNoahParseRejection

function base64Rejection(base64: string): LoggedNoahParseRejection | null {
  if (base64.length > NOAH_ES_BASE64_CAP_CHARS) {
    return loggedParseRejection('base64_over_cap', base64.length, base64)
  }
  return null
}

/**
 * After base64 decode, detect XCEED compression wrapper (`<compression …/>` + BZh payload).
 * Returns decompressed UTF-8, a rejection, or not_wrapped when this is not an XCEED blob.
 * `inflate` is the bzip2 byte source. Tests pass a counter so the cap can be hit exactly.
 */
export function decompressXceedWrappedBlob(
  base64: string,
  inflate: Bzip2Inflate = defaultInflate,
): XceedDecodeResult {
  const over = base64Rejection(base64)
  if (over != null) return over

  let raw: Buffer
  try {
    raw = Buffer.from(base64, 'base64')
  } catch {
    return { status: 'not_wrapped' }
  }
  if (raw.length < 16) return { status: 'not_wrapped' }

  const headerEnd = raw.indexOf('/>')
  if (headerEnd < 0) return { status: 'not_wrapped' }

  const header = raw.subarray(0, headerEnd + 2).toString('utf8')
  if (!header.includes('<compression') || !header.includes('compression_version')) {
    return { status: 'not_wrapped' }
  }

  const compressed = raw.subarray(headerEnd + 2)
  if (compressed.length < 4) return { status: 'not_wrapped' }

  const ratioLimit = NOAH_ES_INFLATE_RATIO_CAP * compressed.length
  const limit = Math.min(NOAH_ES_INFLATE_OUTPUT_CAP_BYTES, ratioLimit)
  const reason: NoahParseRejection['reason'] =
    ratioLimit < NOAH_ES_INFLATE_OUTPUT_CAP_BYTES ? 'inflate_ratio' : 'inflate_output_cap'
  const output = Buffer.alloc(limit)
  let written = 0
  let aborted = false
  try {
    inflate(new Uint8Array(compressed), (byte) => {
      if (written >= limit) {
        aborted = true
        throw new Error('noah inflate cap')
      }
      output[written] = byte & 0xff
      written += 1
    })
  } catch {
    if (aborted) {
      return loggedParseRejection(reason, written, base64)
    }
    return loggedParseRejection('malformed', written, base64)
  }
  return { status: 'decoded', xml: output.subarray(0, written).toString('utf8') }
}

export type PrivateBlobDecode =
  | { status: 'decoded'; xml: string }
  | { status: 'not_decoded' }
  | LoggedNoahParseRejection

/**
 * Decode a Suno `privateBlob` base64 field: XCEED wrapper, plain XML, or neither.
 */
export function decodePrivateBlobBase64(
  base64: string,
  inflate: Bzip2Inflate = defaultInflate,
): PrivateBlobDecode {
  const over = base64Rejection(base64)
  if (over != null) return over

  const xceed = decompressXceedWrappedBlob(base64, inflate)
  if (xceed.status === 'parse_rejected') return xceed
  if (xceed.status === 'decoded' && xceed.xml.length > 0) {
    return { status: 'decoded', xml: stripBom(xceed.xml) }
  }

  try {
    const plain = stripBom(Buffer.from(base64, 'base64').toString('utf8'))
    if (plain.includes('<') && plain.includes('>')) return { status: 'decoded', xml: plain }
  } catch {
    return { status: 'not_decoded' }
  }
  return { status: 'not_decoded' }
}
