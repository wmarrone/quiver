import { RELATIONSHIP_CONTEXT_BY_CODE } from '@quiver/types'
import type { CreateOrgRelationshipRequest, PatchOrgRelationshipRequest } from '@quiver/types'

function isPlainObject(x: unknown): x is Record<string, unknown> {
  return x !== null && typeof x === 'object' && !Array.isArray(x)
}

export function parseCreateOrgRelationshipBody(
  body: unknown,
): { ok: true; value: CreateOrgRelationshipRequest } | { ok: false; message: string } {
  if (!isPlainObject(body)) {
    return { ok: false, message: 'Request body must be a JSON object' }
  }
  if (
    body.sourceOrgId == null ||
    typeof body.sourceOrgId !== 'number' ||
    !Number.isInteger(body.sourceOrgId) ||
    body.sourceOrgId < 1
  ) {
    return { ok: false, message: 'sourceOrgId must be a positive integer' }
  }
  if (
    body.targetOrgId == null ||
    typeof body.targetOrgId !== 'number' ||
    !Number.isInteger(body.targetOrgId) ||
    body.targetOrgId < 1
  ) {
    return { ok: false, message: 'targetOrgId must be a positive integer' }
  }
  if (body.context == null || typeof body.context !== 'number' || !Number.isInteger(body.context)) {
    return { ok: false, message: 'context must be an integer' }
  }
  if (!RELATIONSHIP_CONTEXT_BY_CODE.has(body.context)) {
    return { ok: false, message: 'context is not a valid relationship context' }
  }
  if (body.isHipaaBa != null && typeof body.isHipaaBa !== 'boolean') {
    return { ok: false, message: 'isHipaaBa must be a boolean' }
  }
  if (body.metadata != null) {
    if (body.metadata === null) {
      // allow explicit null
    } else if (typeof body.metadata !== 'object' || Array.isArray(body.metadata)) {
      return { ok: false, message: 'metadata must be a JSON object' }
    }
  }
  const out: CreateOrgRelationshipRequest = {
    sourceOrgId: body.sourceOrgId,
    targetOrgId: body.targetOrgId,
    context: body.context,
  }
  if (body.isHipaaBa != null) {
    out.isHipaaBa = body.isHipaaBa
  }
  if (body.metadata !== undefined) {
    out.metadata = body.metadata as Record<string, unknown> | null
  }
  return { ok: true, value: out }
}

export function parsePatchOrgRelationshipBody(
  body: unknown,
): { ok: true; value: PatchOrgRelationshipRequest } | { ok: false; message: string } {
  if (!isPlainObject(body)) {
    return { ok: false, message: 'Request body must be a JSON object' }
  }
  const out: PatchOrgRelationshipRequest = {}
  if ('isHipaaBa' in body) {
    if (body.isHipaaBa !== true && body.isHipaaBa !== false) {
      return { ok: false, message: 'isHipaaBa must be a boolean' }
    }
    out.isHipaaBa = body.isHipaaBa
  }
  if ('metadata' in body) {
    if (body.metadata === null) {
      out.metadata = null
    } else if (typeof body.metadata === 'object' && !Array.isArray(body.metadata)) {
      out.metadata = body.metadata as Record<string, unknown>
    } else {
      return { ok: false, message: 'metadata must be a JSON object or null' }
    }
  }
  if (Object.keys(out).length === 0) {
    return { ok: false, message: 'At least one of isHipaaBa or metadata is required' }
  }
  return { ok: true, value: out }
}

export function parseOrgRelationshipListQuery(
  q: Record<string, unknown>,
):
  | { ok: true; value: { sourceOrgId?: number; targetOrgId?: number; context?: number } }
  | { ok: false; message: string } {
  const out: { sourceOrgId?: number; targetOrgId?: number; context?: number } = {}
  if (q.source != null && q.source !== '') {
    const n = Number(q.source)
    if (!Number.isInteger(n) || n < 1) {
      return { ok: false, message: 'source must be a positive integer' }
    }
    out.sourceOrgId = n
  }
  if (q.target != null && q.target !== '') {
    const n = Number(q.target)
    if (!Number.isInteger(n) || n < 1) {
      return { ok: false, message: 'target must be a positive integer' }
    }
    out.targetOrgId = n
  }
  if (q.context != null && q.context !== '') {
    const n = Number(q.context)
    if (!Number.isInteger(n)) {
      return { ok: false, message: 'context must be an integer' }
    }
    if (!RELATIONSHIP_CONTEXT_BY_CODE.has(n)) {
      return { ok: false, message: 'context is not a valid relationship context' }
    }
    out.context = n
  }
  return { ok: true, value: out }
}
