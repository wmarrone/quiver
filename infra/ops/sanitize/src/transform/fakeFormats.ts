import { d, h } from '../hmac.js'
import { fakeFormats } from '../map/mapSchema.js'

export type FakeFormat = (typeof fakeFormats)[number]

export type Digest = (pepper: string, parts: readonly string[]) => string

const FAKE_FORMAT_SET = new Set<string>(fakeFormats)

export function isFakeFormat(value: string): value is FakeFormat {
  return FAKE_FORMAT_SET.has(value)
}

export const FAKE_FORMAT_REGEX: Record<FakeFormat, RegExp> = {
  guid: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
  email: /^f[0-9a-f]{16}@example\.invalid$/,
  email_org_domain: /^u[0-9a-f]{16}@([0-9a-f]{24}\.example\.com|example\.invalid)$/,
  phone: /^\+1555555[0-9]{4}$/,
  phone_ext: /^[0-9]{3}$/,
  name_part: /^N[0-9a-f]{8}$/,
  short_label: /^S[0-9a-f]{3}$/,
  name_full: /^N[0-9a-f]{8} N[0-9a-f]{8}$/,
  address: /^[0-9]{3} Fake St [0-9a-f]{4}$/,
  city: /^Fake City [0-9a-f]{4}$/,
  free_text: /^\[redacted [0-9a-f]{8}\]$/,
  ip: /^192\.0\.2\.(25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9]?[0-9])$/,
  opaque: /^[0-9a-f]{8,32}$/,
  serial: /^SN[0-9a-f]{10}$/,
  tax_id: /^00-000[0-9]{4}$/,
  url: /^https:\/\/example\.invalid\/[0-9a-f]{16}$/,
}

export interface RenderFakeInput {
  format: FakeFormat
  pepper: string
  table: string
  column: string
  value: string
  counter?: number
  maxLength?: number | null
  unique?: boolean
  emailDomain?: string
  digest?: Digest
}

interface RenderCtx {
  pepper: string
  parts: readonly string[]
  digest?: Digest
  maxLength: number | null
  unique: boolean
  emailDomain?: string
}

/** Column maximum capped at 32, at least 8, or 16 when the caller says unique. */
export function opaqueWidth(maxLength: number | null | undefined, unique: boolean): number {
  const floor = unique ? 16 : 8
  const width = maxLength == null ? 32 : maxLength
  if (width < floor) return floor
  if (width > 32) return 32
  return width
}

export function fakeMessageParts(
  table: string,
  column: string,
  value: string,
  counter?: number,
): string[] {
  const parts = [table, column, value]
  if (counter !== undefined) parts.push(String(counter))
  return parts
}

function hexPrefix(ctx: RenderCtx, n: number): string {
  if (ctx.digest) return ctx.digest(ctx.pepper, ctx.parts).slice(0, n)
  return h(ctx.pepper, ctx.parts, n)
}

function decimalDigits(ctx: RenderCtx, k: number): string {
  if (ctx.digest) {
    const value = Number.parseInt(ctx.digest(ctx.pepper, ctx.parts).slice(0, 8), 16)
    return String(value % 10 ** k).padStart(k, '0')
  }
  return d(ctx.pepper, ctx.parts, k)
}

function renderGuid(ctx: RenderCtx): string {
  const hex = hexPrefix(ctx, 32)
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`
}

function renderEmail(ctx: RenderCtx): string {
  return `f${hexPrefix(ctx, 16)}@example.invalid`
}

function renderEmailOrgDomain(ctx: RenderCtx): string {
  const host = ctx.emailDomain && ctx.emailDomain.length > 0 ? ctx.emailDomain : 'example.invalid'
  return `u${hexPrefix(ctx, 16)}@${host}`
}

function renderPhone(ctx: RenderCtx): string {
  return `+1555555${decimalDigits(ctx, 4)}`
}

function renderPhoneExt(ctx: RenderCtx): string {
  return decimalDigits(ctx, 3)
}

function renderNamePart(ctx: RenderCtx): string {
  return `N${hexPrefix(ctx, 8)}`
}

function renderShortLabel(ctx: RenderCtx): string {
  return `S${hexPrefix(ctx, 3)}`
}

function renderNameFull(ctx: RenderCtx): string {
  const hex = hexPrefix(ctx, 16)
  return `N${hex.slice(0, 8)} N${hex.slice(8, 16)}`
}

function renderAddress(ctx: RenderCtx): string {
  return `${decimalDigits(ctx, 3)} Fake St ${hexPrefix(ctx, 4)}`
}

function renderCity(ctx: RenderCtx): string {
  return `Fake City ${hexPrefix(ctx, 4)}`
}

function renderFreeText(ctx: RenderCtx): string {
  return `[redacted ${hexPrefix(ctx, 8)}]`
}

function renderIp(ctx: RenderCtx): string {
  const octet = Number.parseInt(hexPrefix(ctx, 8), 16) % 256
  return `192.0.2.${String(octet)}`
}

function renderOpaque(ctx: RenderCtx): string {
  return hexPrefix(ctx, opaqueWidth(ctx.maxLength, ctx.unique))
}

function renderSerial(ctx: RenderCtx): string {
  return `SN${hexPrefix(ctx, 10)}`
}

function renderTaxId(ctx: RenderCtx): string {
  return `00-000${decimalDigits(ctx, 4)}`
}

function renderUrl(ctx: RenderCtx): string {
  return `https://example.invalid/${hexPrefix(ctx, 16)}`
}

const RENDERERS: Record<FakeFormat, (ctx: RenderCtx) => string> = {
  guid: renderGuid,
  email: renderEmail,
  email_org_domain: renderEmailOrgDomain,
  phone: renderPhone,
  phone_ext: renderPhoneExt,
  name_part: renderNamePart,
  short_label: renderShortLabel,
  name_full: renderNameFull,
  address: renderAddress,
  city: renderCity,
  free_text: renderFreeText,
  ip: renderIp,
  opaque: renderOpaque,
  serial: renderSerial,
  tax_id: renderTaxId,
  url: renderUrl,
}

export function renderFake(input: RenderFakeInput): string {
  if (!isFakeFormat(input.format)) throw new Error('unknown fake_format')
  const render = RENDERERS[input.format]
  return render({
    pepper: input.pepper,
    parts: fakeMessageParts(input.table, input.column, input.value, input.counter),
    digest: input.digest,
    maxLength: input.maxLength ?? null,
    unique: input.unique === true,
    emailDomain: input.emailDomain,
  })
}
