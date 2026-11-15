import { createHmac, timingSafeEqual } from 'node:crypto'

const CURSOR_DOMAIN = 'quiver.kpi-history.cursor.v1'

export type KpiHistoryMacInput = {
  userId: number
  effectiveOrgId: number
  /** Request order. Empty when the caller omitted nodes. */
  nodes: readonly string[]
  /** Caller ids. Sorted here so request order does not change the MAC. */
  kpiIds: readonly string[]
  months: number
  endMonth: string
  includeCurrentMonth: boolean
  includeBreakdown: boolean
  domain: string
  kpiClass: string
  /** Decimal cell budget, or empty when the caller did not send pageSize. */
  pageSize: string
  monthKeys: readonly string[]
  /** Resolved breakdown node ids, in tree order. Empty when breakdown is off. */
  breakdownNodeIds: readonly string[]
}

/** Purpose-separated key. The session secret is not the HMAC key. */
export function kpiHistoryCursorKey(sessionSecret: string): Buffer {
  return createHmac('sha256', sessionSecret).update(CURSOR_DOMAIN).digest()
}

function u32(value: number): Buffer {
  const buf = Buffer.alloc(4)
  buf.writeUInt32BE(value)
  return buf
}

function lengthPrefixed(bytes: Buffer): Buffer {
  return Buffer.concat([u32(bytes.length), bytes])
}

function lengthPrefixedString(value: string): Buffer {
  return lengthPrefixed(Buffer.from(value, 'utf8'))
}

function lengthPrefixedList(values: readonly string[]): Buffer {
  return Buffer.concat([u32(values.length), ...values.map(lengthPrefixedString)])
}

/** Length-prefixed v1 material. No delimiter that can appear inside a node id. */
export function kpiHistoryMacMaterial(input: KpiHistoryMacInput): Buffer {
  const kpiIds = [...input.kpiIds].sort()
  return Buffer.concat([
    lengthPrefixedString('v1'),
    lengthPrefixedString(String(input.userId)),
    lengthPrefixedString(String(input.effectiveOrgId)),
    lengthPrefixedList(input.nodes),
    lengthPrefixedList(kpiIds),
    lengthPrefixedString(String(input.months)),
    lengthPrefixedString(input.endMonth),
    lengthPrefixedString(input.includeCurrentMonth ? 'true' : 'false'),
    lengthPrefixedString(input.includeBreakdown ? 'true' : 'false'),
    lengthPrefixedString(input.domain),
    lengthPrefixedString(input.kpiClass),
    lengthPrefixedString(input.pageSize),
    lengthPrefixedList(input.monthKeys),
    lengthPrefixedList(input.breakdownNodeIds),
  ])
}

export function signKpiHistoryMac(sessionSecret: string, material: Buffer): Buffer {
  return createHmac('sha256', kpiHistoryCursorKey(sessionSecret)).update(material).digest()
}

/** 4-byte offset plus the 32-byte MAC, base64url, no padding. */
export function encodeKpiHistoryCursor(offset: number, mac: Buffer): string {
  return Buffer.concat([u32(offset), mac]).toString('base64url')
}

export function decodeKpiHistoryCursor(token: string): { offset: number; mac: Buffer } | null {
  const raw = Buffer.from(token, 'base64url')
  if (raw.length !== 36) return null
  return { offset: raw.readUInt32BE(0), mac: raw.subarray(4) }
}

/** Offset when the MAC matches. Null when the token or the MAC does not. */
export function verifyKpiHistoryCursor(
  sessionSecret: string,
  token: string,
  material: Buffer,
): number | null {
  const decoded = decodeKpiHistoryCursor(token)
  if (decoded == null) return null
  const expected = signKpiHistoryMac(sessionSecret, material)
  if (expected.length !== decoded.mac.length) return null
  if (!timingSafeEqual(expected, decoded.mac)) return null
  return decoded.offset
}
