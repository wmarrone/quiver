import { isLocationType } from '@quiver/types'
import type { LocationType } from '@quiver/types'

function isPlainObject(x: unknown): x is Record<string, unknown> {
  return x !== null && typeof x === 'object' && !Array.isArray(x)
}

const NAME_MAX = 255

export type CreateLocationParsed = {
  name: string
  type: LocationType
  addressLine1: string | null
  addressLine2: string | null
  city: string | null
  state: string | null
  postalCode: string | null
  country: string
  phone: string | null
}

export function parseCreateLocationBody(
  body: unknown,
): { ok: true; value: CreateLocationParsed } | { ok: false; message: string } {
  if (!isPlainObject(body)) {
    return { ok: false, message: 'Request body must be a JSON object' }
  }
  if ('orgId' in body || 'org_id' in body) {
    return { ok: false, message: 'orgId is set by the server from organization context' }
  }
  if (typeof body.name !== 'string' || body.name.trim().length === 0) {
    return { ok: false, message: 'name is required' }
  }
  const name = body.name.trim()
  if (name.length > NAME_MAX) {
    return { ok: false, message: 'name is too long' }
  }
  if (typeof body.type !== 'string' || !isLocationType(body.type)) {
    return { ok: false, message: 'type must be physical or virtual' }
  }
  const type = body.type
  const addressLine1 = optNullableString(body, 'addressLine1')
  if (addressLine1 === 'bad') {
    return { ok: false, message: 'addressLine1 must be a string or null' }
  }
  const addressLine2 = optNullableString(body, 'addressLine2')
  if (addressLine2 === 'bad') {
    return { ok: false, message: 'addressLine2 must be a string or null' }
  }
  const city = optNullableString(body, 'city')
  if (city === 'bad') {
    return { ok: false, message: 'city must be a string or null' }
  }
  const state = optNullableString(body, 'state')
  if (state === 'bad') {
    return { ok: false, message: 'state must be a string or null' }
  }
  const postalCode = optNullableString(body, 'postalCode')
  if (postalCode === 'bad') {
    return { ok: false, message: 'postalCode must be a string or null' }
  }
  const phone = optNullableString(body, 'phone')
  if (phone === 'bad') {
    return { ok: false, message: 'phone must be a string or null' }
  }
  let country = 'US'
  if (body.country != null) {
    if (typeof body.country !== 'string' || body.country.length !== 2) {
      return { ok: false, message: 'country must be a two-letter ISO code' }
    }
    country = body.country.toUpperCase()
  }
  return {
    ok: true,
    value: {
      name,
      type,
      addressLine1: addressLine1 === 'omit' ? null : addressLine1,
      addressLine2: addressLine2 === 'omit' ? null : addressLine2,
      city: city === 'omit' ? null : city,
      state: state === 'omit' ? null : state,
      postalCode: postalCode === 'omit' ? null : postalCode,
      country,
      phone: phone === 'omit' ? null : phone,
    },
  }
}

function optNullableString(
  body: Record<string, unknown>,
  key: string,
): string | null | 'omit' | 'bad' {
  if (!(key in body)) {
    return 'omit'
  }
  const v = body[key]
  if (v === null) {
    return null
  }
  if (typeof v !== 'string') {
    return 'bad'
  }
  return v
}

export type PatchLocationParsed = Partial<CreateLocationParsed>

export function parsePatchLocationBody(
  body: unknown,
): { ok: true; value: PatchLocationParsed } | { ok: false; message: string } {
  if (!isPlainObject(body)) {
    return { ok: false, message: 'Request body must be a JSON object' }
  }
  if ('orgId' in body || 'org_id' in body) {
    return { ok: false, message: 'orgId cannot be changed via this API' }
  }
  const out: PatchLocationParsed = {}
  if ('name' in body) {
    if (typeof body.name !== 'string' || body.name.trim().length === 0) {
      return { ok: false, message: 'name must be a non-empty string' }
    }
    if (body.name.trim().length > NAME_MAX) {
      return { ok: false, message: 'name is too long' }
    }
    out.name = body.name.trim()
  }
  if ('type' in body) {
    if (typeof body.type !== 'string' || !isLocationType(body.type)) {
      return { ok: false, message: 'type must be physical or virtual' }
    }
    out.type = body.type
  }
  for (const [k, prop] of [
    ['addressLine1', 'addressLine1'],
    ['addressLine2', 'addressLine2'],
    ['city', 'city'],
    ['state', 'state'],
    ['postalCode', 'postalCode'],
    ['phone', 'phone'],
  ] as const) {
    if (k in body) {
      const v = optNullableString(body, k)
      if (v === 'bad') {
        return { ok: false, message: `${prop} must be a string or null` }
      }
      if (v !== 'omit') {
        ;(out as Record<string, unknown>)[prop] = v
      }
    }
  }
  if ('country' in body) {
    if (typeof body.country !== 'string' || body.country.length !== 2) {
      return { ok: false, message: 'country must be a two-letter ISO code' }
    }
    out.country = body.country.toUpperCase()
  }
  if (Object.keys(out).length === 0) {
    return { ok: false, message: 'At least one field is required' }
  }
  return { ok: true, value: out }
}
