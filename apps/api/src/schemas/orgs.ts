import { ORG_TYPE_BY_CODE } from '@quiver/types'
import type { CreateOrgRequest, PatchOrgRequest } from '@quiver/types'

const SLUG_MAX = 24
const SLUG_RE = /^[a-z0-9]+$/i

function isPlainObject(x: unknown): x is Record<string, unknown> {
  return x !== null && typeof x === 'object' && !Array.isArray(x)
}

function validOrgTypeCode(n: number): boolean {
  return ORG_TYPE_BY_CODE.has(n)
}

export function parseCreateOrgBody(
  body: unknown,
): { ok: true; value: CreateOrgRequest } | { ok: false; message: string } {
  if (!isPlainObject(body)) {
    return { ok: false, message: 'Request body must be a JSON object' }
  }
  const name = body.name
  if (typeof name !== 'string' || name.trim().length === 0) {
    return { ok: false, message: 'name is required' }
  }
  if (name.length > 255) {
    return { ok: false, message: 'name is too long' }
  }
  if (body.type == null || typeof body.type !== 'number' || !Number.isInteger(body.type)) {
    return { ok: false, message: 'type must be an integer' }
  }
  if (!validOrgTypeCode(body.type)) {
    return { ok: false, message: 'type is not a valid organization type' }
  }
  if (body.slug != null) {
    if (typeof body.slug !== 'string') {
      return { ok: false, message: 'slug must be a string' }
    }
    if (body.slug.length > SLUG_MAX || !SLUG_RE.test(body.slug)) {
      return { ok: false, message: 'slug must be 1–24 alphanumeric characters' }
    }
  }
  if (body.isHipaaCe != null && typeof body.isHipaaCe !== 'boolean') {
    return { ok: false, message: 'isHipaaCe must be a boolean' }
  }
  const out: CreateOrgRequest = {
    name: name.trim(),
    type: body.type,
    ...(body.slug != null ? { slug: body.slug } : {}),
    ...(body.isHipaaCe != null ? { isHipaaCe: body.isHipaaCe } : {}),
  }
  return { ok: true, value: out }
}

export function parsePatchOrgBody(
  body: unknown,
): { ok: true; value: PatchOrgRequest } | { ok: false; message: string } {
  if (!isPlainObject(body)) {
    return { ok: false, message: 'Request body must be a JSON object' }
  }
  const out: PatchOrgRequest = {}
  if ('name' in body) {
    if (body.name == null) {
      return { ok: false, message: 'name cannot be null' }
    }
    if (typeof body.name !== 'string' || body.name.trim().length === 0) {
      return { ok: false, message: 'name must be a non-empty string' }
    }
    if (body.name.length > 255) {
      return { ok: false, message: 'name is too long' }
    }
    out.name = body.name.trim()
  }
  if ('type' in body) {
    if (body.type == null || typeof body.type !== 'number' || !Number.isInteger(body.type)) {
      return { ok: false, message: 'type must be an integer' }
    }
    if (!validOrgTypeCode(body.type)) {
      return { ok: false, message: 'type is not a valid organization type' }
    }
    out.type = body.type
  }
  if ('slug' in body) {
    if (body.slug == null) {
      return { ok: false, message: 'slug cannot be null' }
    }
    if (typeof body.slug !== 'string' || body.slug.length > SLUG_MAX || !SLUG_RE.test(body.slug)) {
      return { ok: false, message: 'slug must be 1–24 alphanumeric characters' }
    }
    out.slug = body.slug
  }
  if ('isHipaaCe' in body) {
    if (body.isHipaaCe == null || typeof body.isHipaaCe !== 'boolean') {
      return { ok: false, message: 'isHipaaCe must be a boolean' }
    }
    out.isHipaaCe = body.isHipaaCe
  }
  if ('deactivatedAt' in body) {
    if (body.deactivatedAt !== null) {
      return { ok: false, message: 'deactivatedAt can only be set to null (reactivation)' }
    }
    out.deactivatedAt = null
  }
  return { ok: true, value: out }
}
