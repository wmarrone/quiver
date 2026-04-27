function isPlainObject(x: unknown): x is Record<string, unknown> {
  return x !== null && typeof x === 'object' && !Array.isArray(x)
}

/** Trimmed, lowercased; validates a practical subset of RFC 5322. */
const EMAIL_MAX = 255
const EMAIL_RE =
  /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase()
}

export function isValidEmail(normalized: string): boolean {
  if (normalized.length === 0 || normalized.length > EMAIL_MAX) {
    return false
  }
  return EMAIL_RE.test(normalized)
}

export type CreateUserParsed = {
  email: string
  isAdmin: boolean
  locationIds: number[]
}

export function parseCreateUserBody(
  body: unknown,
): { ok: true; value: CreateUserParsed } | { ok: false; message: string } {
  if (!isPlainObject(body)) {
    return { ok: false, message: 'Request body must be a JSON object' }
  }
  if ('orgId' in body || 'org_id' in body) {
    return { ok: false, message: 'orgId must not appear in the body; use organization context' }
  }
  if ('cognitoSub' in body || 'cognito_sub' in body) {
    return { ok: false, message: 'cognitoSub cannot be set via this API' }
  }
  if (typeof body.email !== 'string') {
    return { ok: false, message: 'email is required' }
  }
  const email = normalizeEmail(body.email)
  if (!isValidEmail(email)) {
    return { ok: false, message: 'email is not a valid address' }
  }
  const isAdmin =
    body.isAdmin === true
      ? true
      : body.isAdmin === false
        ? false
        : body.isAdmin == null
          ? false
          : null
  if (isAdmin === null) {
    return { ok: false, message: 'isAdmin must be a boolean' }
  }
  const locRaw = body.locationIds
  if (locRaw == null) {
    return { ok: true, value: { email, isAdmin, locationIds: [] } }
  }
  if (!Array.isArray(locRaw)) {
    return { ok: false, message: 'locationIds must be an array' }
  }
  const locationIds: number[] = []
  for (const x of locRaw) {
    if (typeof x !== 'number' || !Number.isInteger(x) || x <= 0) {
      return { ok: false, message: 'locationIds must be an array of positive integers' }
    }
    locationIds.push(x)
  }
  return { ok: true, value: { email, isAdmin, locationIds } }
}

export type PatchUserParsed = {
  email?: string
  firstName?: string
  lastName?: string
  isAdmin?: boolean
  locationIds?: number[]
}

export function parsePatchUserBody(
  body: unknown,
): { ok: true; value: PatchUserParsed } | { ok: false; message: string } {
  if (!isPlainObject(body)) {
    return { ok: false, message: 'Request body must be a JSON object' }
  }
  if ('cognitoSub' in body || 'cognito_sub' in body) {
    return { ok: false, message: 'cognitoSub cannot be changed via this API' }
  }
  if ('orgId' in body || 'org_id' in body) {
    return { ok: false, message: 'orgId cannot be changed via this API' }
  }
  const out: PatchUserParsed = {}
  const NAME_MAX = 100
  if ('firstName' in body) {
    if (typeof body.firstName !== 'string') {
      return { ok: false, message: 'firstName must be a string' }
    }
    const t = body.firstName.trim()
    if (t.length === 0) {
      return { ok: false, message: 'firstName must not be empty' }
    }
    if (t.length > NAME_MAX) {
      return { ok: false, message: 'firstName is too long' }
    }
    out.firstName = t
  }
  if ('lastName' in body) {
    if (typeof body.lastName !== 'string') {
      return { ok: false, message: 'lastName must be a string' }
    }
    const t = body.lastName.trim()
    if (t.length === 0) {
      return { ok: false, message: 'lastName must not be empty' }
    }
    if (t.length > NAME_MAX) {
      return { ok: false, message: 'lastName is too long' }
    }
    out.lastName = t
  }
  if ('email' in body) {
    if (typeof body.email !== 'string') {
      return { ok: false, message: 'email must be a string' }
    }
    const email = normalizeEmail(body.email)
    if (!isValidEmail(email)) {
      return { ok: false, message: 'email is not a valid address' }
    }
    out.email = email
  }
  if ('isAdmin' in body) {
    if (body.isAdmin !== true && body.isAdmin !== false) {
      return { ok: false, message: 'isAdmin must be a boolean' }
    }
    out.isAdmin = body.isAdmin
  }
  if ('locationIds' in body) {
    const locRaw = body.locationIds
    if (!Array.isArray(locRaw)) {
      return { ok: false, message: 'locationIds must be an array' }
    }
    const locationIds: number[] = []
    for (const x of locRaw) {
      if (typeof x !== 'number' || !Number.isInteger(x) || x <= 0) {
        return { ok: false, message: 'locationIds must be an array of positive integers' }
      }
      locationIds.push(x)
    }
    out.locationIds = locationIds
  }
  if (Object.keys(out).length === 0) {
    return {
      ok: false,
      message: 'At least one of email, firstName, lastName, isAdmin, or locationIds is required',
    }
  }
  return { ok: true, value: out }
}
