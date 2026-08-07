import type { ZodTypeAny, z } from 'zod'

/** Default messages when `.strict()` rejects a known legacy / forbidden key. */
export const userCreateBodyLegacyKeys: Record<string, string> = {
  orgId: 'orgId must not appear in the body; use organization context',
  org_id: 'orgId must not appear in the body; use organization context',
  cognitoSub: 'cognitoSub cannot be set via this API',
  cognito_sub: 'cognitoSub cannot be set via this API',
}

export const userPatchBodyLegacyKeys: Record<string, string> = {
  orgId: 'orgId cannot be changed via this API',
  org_id: 'orgId cannot be changed via this API',
  cognitoSub: 'cognitoSub cannot be changed via this API',
  cognito_sub: 'cognitoSub cannot be changed via this API',
}

export const locationCreateBodyLegacyKeys: Record<string, string> = {
  orgId: 'orgId is set by the server from organization context',
  org_id: 'orgId is set by the server from organization context',
}

export const locationPatchBodyLegacyKeys: Record<string, string> = {
  orgId: 'orgId cannot be changed via this API',
  org_id: 'orgId cannot be changed via this API',
}

export const contactCreateBodyLegacyKeys: Record<string, string> = {
  orgId: 'orgId is set by the server from organization context',
  org_id: 'orgId is set by the server from organization context',
}

export const contactPatchBodyLegacyKeys: Record<string, string> = {
  orgId: 'orgId cannot be changed via this API',
  org_id: 'orgId cannot be changed via this API',
}

export const vendorCreateBodyLegacyKeys: Record<string, string> = {
  orgId: 'orgId is set by the server from organization context',
  org_id: 'orgId is set by the server from organization context',
}

export const vendorPatchBodyLegacyKeys: Record<string, string> = {
  orgId: 'orgId cannot be changed via this API',
  org_id: 'orgId cannot be changed via this API',
}

export const orgProfilePatchBodyLegacyKeys: Record<string, string> = {
  orgId: 'orgId cannot be changed via this API',
  org_id: 'orgId cannot be changed via this API',
}

export const equipmentCreateBodyLegacyKeys: Record<string, string> = {
  orgId: 'orgId is set by the server from organization context',
  org_id: 'orgId is set by the server from organization context',
  purchaseCost: 'use purchaseCostCents (integer USD cents string)',
  currentValue: 'use currentValueCents (integer USD cents string)',
}

export const equipmentPatchBodyLegacyKeys: Record<string, string> = {
  orgId: 'orgId cannot be changed via this API',
  org_id: 'orgId cannot be changed via this API',
  purchaseCost: 'use purchaseCostCents (integer USD cents string)',
  currentValue: 'use currentValueCents (integer USD cents string)',
}

export const documentCreateBodyLegacyKeys: Record<string, string> = {
  orgId: 'orgId is set by the server from organization context',
  org_id: 'orgId is set by the server from organization context',
}

export const documentPatchBodyLegacyKeys: Record<string, string> = {
  orgId: 'orgId cannot be changed via this API',
  org_id: 'orgId cannot be changed via this API',
}

export const vendorContractCreateBodyLegacyKeys: Record<string, string> = {
  orgId: 'orgId is set by the server from organization context',
  org_id: 'orgId is set by the server from organization context',
  amount: 'use amountCents (integer USD cents string)',
}

export const vendorContractPatchBodyLegacyKeys: Record<string, string> = {
  orgId: 'orgId cannot be changed via this API',
  org_id: 'orgId cannot be changed via this API',
  amount: 'use amountCents (integer USD cents string)',
}

export const opsLicenseCreateBodyLegacyKeys: Record<string, string> = {
  orgId: 'orgId is set by the server from organization context',
  org_id: 'orgId is set by the server from organization context',
}

export const opsLicensePatchBodyLegacyKeys: Record<string, string> = {
  orgId: 'orgId cannot be changed via this API',
  org_id: 'orgId cannot be changed via this API',
}

function isPlainObject(x: unknown): x is Record<string, unknown> {
  return x !== null && typeof x === 'object' && !Array.isArray(x)
}

export type ParseBodyOptions = {
  /** Merged on top of `baseLegacyKeys` (if any) for `unrecognized_keys` issues. */
  legacyKeyMessages?: Record<string, string>
  /** If set, merged with per-route `legacyKeyMessages` so callers can set defaults. */
  baseLegacyKeys?: Record<string, string>
}

/**
 * `safeParse` with stable `{ ok, value } | { ok, false, message }` for controllers, plus
 * friendlier `unrecognized_keys` messages (Plan-01 forbidden body keys).
 */
export function parseBody<S extends ZodTypeAny>(
  body: unknown,
  schema: S,
  options: ParseBodyOptions = {},
): { ok: true; value: z.output<S> } | { ok: false; message: string } {
  if (!isPlainObject(body)) {
    return { ok: false, message: 'Request body must be a JSON object' }
  }
  const legacy: Record<string, string> = {
    ...options.baseLegacyKeys,
    ...options.legacyKeyMessages,
  }
  const r = schema.safeParse(body)
  if (r.success) {
    return { ok: true, value: r.data as z.output<S> }
  }
  const issue = r.error.issues[0]!
  if (issue.code === 'unrecognized_keys' && 'keys' in issue && issue.keys[0] != null) {
    const k = issue.keys[0] as string
    const friendly = legacy[k] ?? `Request contains unsupported field: ${k}`
    return { ok: false, message: friendly }
  }
  const path = issue.path.length > 0 ? `${issue.path.join('.')}: ` : ''
  return { ok: false, message: `${path}${issue.message}` }
}

/**
 * Querystring validation (no legacy-key remapping; unknown keys on `q` are ignored by the schema’s object shape).
 */
export function parseQuery<S extends ZodTypeAny>(
  q: unknown,
  schema: S,
): { ok: true; value: z.output<S> } | { ok: false; message: string } {
  if (q == null || typeof q !== 'object' || Array.isArray(q)) {
    return { ok: false, message: 'Invalid query' }
  }
  const r = schema.safeParse(q)
  if (r.success) {
    return { ok: true, value: r.data as z.output<S> }
  }
  const issue = r.error.issues[0]!
  const path = issue.path.length > 0 ? `${issue.path.join('.')}: ` : ''
  return { ok: false, message: `${path}${issue.message}` }
}
